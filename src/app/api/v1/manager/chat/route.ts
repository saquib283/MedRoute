import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';

const sendMessageSchema = z.object({
  patientUserId: z.string().min(1),
  body: z.string().trim().min(1, 'Message cannot be empty').max(5000, 'Message cannot exceed 5000 characters'),
});

const DEFAULT_THREAD_LIMIT = 50;
const MAX_THREAD_LIMIT = 100;
const DEFAULT_HISTORY_LIMIT = 100;
const MAX_HISTORY_LIMIT = 200;

function parseBoundedInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

interface PaginatedThreadRow {
  patient_user_id: string;
  full_name: string;
  email: string;
  last_message: string | null;
  last_message_time: Date | string | null;
}

interface UnreadCountRow {
  peer_id: string;
  unread_count: bigint | number;
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    const userId = authUser!.userId;
    const userRole = authUser!.role;

    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized role' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const patientUserId = searchParams.get('patientUserId');

    // Scenario A: Get paginated conversation history with a specific patient
    if (patientUserId) {
      const historyLimit = parseBoundedInt(
        searchParams.get('limit'),
        DEFAULT_HISTORY_LIMIT,
        1,
        MAX_HISTORY_LIMIT
      );
      const beforeRaw = searchParams.get('before');
      const beforeIdRaw = searchParams.get('beforeId');
      const beforeId = beforeIdRaw && beforeIdRaw.trim() ? beforeIdRaw.trim() : null;
      let beforeDate: Date | null = null;
      if (beforeRaw) {
        beforeDate = new Date(beforeRaw);
        if (Number.isNaN(beforeDate.getTime())) {
          return NextResponse.json({ error: 'Invalid before cursor timestamp' }, { status: 400 });
        }
      }

      const patient = await prisma.patient.findFirst({
        where:
          userRole === 'ADMIN'
            ? { userId: patientUserId }
            : {
                userId: patientUserId,
                OR: [
                  { assignedManagerId: userId },
                  { cases: { some: { managerId: userId } } },
                ],
              },
        select: { id: true },
      });

      if (!patient) {
        return NextResponse.json({ error: 'Patient not found or unauthorized' }, { status: 404 });
      }

      // Mark incoming messages as read
      await prisma.message.updateMany({
        where: {
          senderId: patientUserId,
          ...(userRole === 'ADMIN'
            ? { receiver: { role: { in: ['MANAGER', 'ADMIN'] } } }
            : { receiverId: userId }),
          isRead: false,
        },
        data: {
          isRead: true,
        },
      });

      // Fetch bounded coordinator conversation history in descending order, then reverse for chronological display
      const rawMessages = await prisma.message.findMany({
        where: {
          AND: [
            {
              OR: [
                { senderId: patientUserId, receiver: { role: { in: ['MANAGER', 'ADMIN'] } } },
                { receiverId: patientUserId, sender: { role: { in: ['MANAGER', 'ADMIN'] } } },
              ],
            },
            ...(beforeDate
              ? [
                  beforeId
                    ? {
                        OR: [
                          { createdAt: { lt: beforeDate } },
                          { createdAt: beforeDate, id: { lt: beforeId } },
                        ],
                      }
                    : { createdAt: { lt: beforeDate } },
                ]
              : []),
          ],
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: historyLimit + 1,
      });

      const hasMore = rawMessages.length > historyLimit;
      const messages = rawMessages.slice(0, historyLimit).reverse();
      const nextCursor =
        hasMore && messages.length > 0 ? messages[0].createdAt.toISOString() : null;
      const nextCursorId = hasMore && messages.length > 0 ? messages[0].id : null;

      return NextResponse.json({
        messages,
        currentUserId: userId,
        pagination: {
          limit: historyLimit,
          hasMore,
          nextCursor,
          nextCursorId,
        },
      });
    }

    // Scenario B: Get bounded, batched list of active chat threads ordered by latest message DESC (O(1) queries)
    const page = parseBoundedInt(searchParams.get('page'), 1, 1, 10_000);
    const limit = parseBoundedInt(
      searchParams.get('limit'),
      DEFAULT_THREAD_LIMIT,
      1,
      MAX_THREAD_LIMIT
    );
    const offset = (page - 1) * limit;
    const patientWhere =
      userRole === 'ADMIN'
        ? {}
        : {
            OR: [
              { assignedManagerId: userId },
              { cases: { some: { managerId: userId } } },
            ],
          };

    const total = await prisma.patient.count({ where: patientWhere });
    if (total === 0) {
      return NextResponse.json({
        threads: [],
        currentUserId: userId,
        pagination: { page, limit, total, hasMore: false },
      });
    }

    // Order and paginate in SQL by latest message time DESC (falling back to patient updated_at DESC)
    // so a brand-new message from an older patient always surfaces on page 1.
    const threadRows =
      userRole === 'ADMIN'
        ? await prisma.$queryRaw<PaginatedThreadRow[]>`
            WITH scoped_patients AS (
              SELECT p.id AS patient_id, p.user_id, p.updated_at, u.full_name, u.email
              FROM patients p
              INNER JOIN users u ON u.id = p.user_id
            ),
            ranked_messages AS (
              SELECT
                peer_id,
                body,
                created_at,
                ROW_NUMBER() OVER (PARTITION BY peer_id ORDER BY created_at DESC, id DESC) AS rn
              FROM (
                SELECT m.id, m.sender_id AS peer_id, m.body, m.created_at
                FROM messages m
                INNER JOIN users r ON r.id = m.receiver_id
                INNER JOIN scoped_patients sp ON sp.user_id = m.sender_id
                WHERE r.role IN ('MANAGER', 'ADMIN')
                UNION ALL
                SELECT m.id, m.receiver_id AS peer_id, m.body, m.created_at
                FROM messages m
                INNER JOIN users s ON s.id = m.sender_id
                INNER JOIN scoped_patients sp ON sp.user_id = m.receiver_id
                WHERE s.role IN ('MANAGER', 'ADMIN')
              ) scoped
            )
            SELECT
              sp.user_id AS patient_user_id,
              sp.full_name,
              sp.email,
              rm.body AS last_message,
              rm.created_at AS last_message_time
            FROM scoped_patients sp
            LEFT JOIN ranked_messages rm ON rm.peer_id = sp.user_id AND rm.rn = 1
            ORDER BY
              (rm.created_at IS NULL) ASC,
              rm.created_at DESC,
              sp.updated_at DESC,
              sp.patient_id DESC
            LIMIT ${limit} OFFSET ${offset}
          `
        : await prisma.$queryRaw<PaginatedThreadRow[]>`
            WITH scoped_patients AS (
              SELECT p.id AS patient_id, p.user_id, p.updated_at, u.full_name, u.email
              FROM patients p
              INNER JOIN users u ON u.id = p.user_id
              WHERE p.assigned_manager_id = ${userId}
                 OR EXISTS (
                   SELECT 1 FROM cases c
                   WHERE c.patient_id = p.id AND c.manager_id = ${userId}
                 )
            ),
            ranked_messages AS (
              SELECT
                peer_id,
                body,
                created_at,
                ROW_NUMBER() OVER (PARTITION BY peer_id ORDER BY created_at DESC, id DESC) AS rn
              FROM (
                SELECT m.id, m.sender_id AS peer_id, m.body, m.created_at
                FROM messages m
                INNER JOIN users r ON r.id = m.receiver_id
                INNER JOIN scoped_patients sp ON sp.user_id = m.sender_id
                WHERE r.role IN ('MANAGER', 'ADMIN')
                UNION ALL
                SELECT m.id, m.receiver_id AS peer_id, m.body, m.created_at
                FROM messages m
                INNER JOIN users s ON s.id = m.sender_id
                INNER JOIN scoped_patients sp ON sp.user_id = m.receiver_id
                WHERE s.role IN ('MANAGER', 'ADMIN')
              ) scoped
            )
            SELECT
              sp.user_id AS patient_user_id,
              sp.full_name,
              sp.email,
              rm.body AS last_message,
              rm.created_at AS last_message_time
            FROM scoped_patients sp
            LEFT JOIN ranked_messages rm ON rm.peer_id = sp.user_id AND rm.rn = 1
            ORDER BY
              (rm.created_at IS NULL) ASC,
              rm.created_at DESC,
              sp.updated_at DESC,
              sp.patient_id DESC
            LIMIT ${limit} OFFSET ${offset}
          `;

    if (threadRows.length === 0) {
      return NextResponse.json({
        threads: [],
        currentUserId: userId,
        pagination: { page, limit, total, hasMore: false },
      });
    }

    const patientUserIds = threadRows.map((row) => row.patient_user_id);

    const unreadMap =
      userRole === 'ADMIN'
        ? await prisma
            .$queryRaw<UnreadCountRow[]>`
              SELECT m.sender_id AS peer_id, COUNT(*) AS unread_count
              FROM messages m
              INNER JOIN users r ON r.id = m.receiver_id
              WHERE m.sender_id IN (${Prisma.join(patientUserIds)})
                AND m.is_read = false
                AND r.role IN ('MANAGER', 'ADMIN')
              GROUP BY m.sender_id
            `
            .then((rows) => {
              const map = new Map<string, number>();
              for (const row of rows) {
                map.set(row.peer_id, Number(row.unread_count));
              }
              return map;
            })
        : await prisma.message
            .groupBy({
              by: ['senderId'],
              where: {
                senderId: { in: patientUserIds },
                receiverId: userId,
                isRead: false,
              },
              _count: { _all: true },
            })
            .then((rows) => {
              const map = new Map<string, number>();
              for (const row of rows) {
                map.set(row.senderId, row._count._all);
              }
              return map;
            });

    const threads = threadRows.map((row) => ({
      patientUserId: row.patient_user_id,
      fullName: row.full_name,
      email: row.email,
      lastMessage: row.last_message ?? null,
      lastMessageTime: row.last_message_time ? new Date(row.last_message_time) : null,
      unreadCount: unreadMap.get(row.patient_user_id) ?? 0,
    }));

    return NextResponse.json({
      threads,
      currentUserId: userId,
      pagination: {
        page,
        limit,
        total,
        hasMore: page * limit < total,
      },
    });
  } catch (err) {
    console.error('Failed to load chat threads:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    const userId = authUser!.userId;
    const userRole = authUser!.role;

    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized role' }, { status: 403 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    const parsed = sendMessageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid parameters', details: parsed.error.issues }, { status: 400 });
    }

    const { patientUserId, body: messageText } = parsed.data;

    const patient = await prisma.patient.findFirst({
      where:
        userRole === 'ADMIN'
          ? { userId: patientUserId }
          : {
              userId: patientUserId,
              OR: [
                { assignedManagerId: userId },
                { cases: { some: { managerId: userId } } },
              ],
            },
    });

    if (!patient) {
      return NextResponse.json({ error: 'Patient not found or unauthorized' }, { status: 404 });
    }

    const message = await prisma.message.create({
      data: {
        senderId: userId,
        receiverId: patientUserId,
        body: messageText,
        isRead: false,
      },
    });

    if (typeof prisma?.notification?.create === 'function') {
      try {
        await prisma.notification.create({
          data: {
            userId: patientUserId,
            channel: 'IN_APP',
            title: 'New Message from Care Coordinator',
            body: 'Your care coordinator sent you a new message. Open Messages to reply.',
            triggerEvent: 'MESSAGE_RECEIVED',
          },
        });
      } catch (notifyErr) {
        console.error('Failed to create patient message notification:', notifyErr);
      }
    }

    return NextResponse.json({ success: true, message });
  } catch (err) {
    console.error('Failed to dispatch coordination message:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
