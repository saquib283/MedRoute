/**
 * Afzal Healthcare — Patient Messages API Endpoint
 * GET /api/v1/patient/messages — Fetch message history with coordinator
 * POST /api/v1/patient/messages — Send a message to the coordinator
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';

const DEFAULT_HISTORY_LIMIT = 100;
const MAX_HISTORY_LIMIT = 200;

function parseBoundedInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const limit = parseBoundedInt(searchParams.get('limit'), DEFAULT_HISTORY_LIMIT, 1, MAX_HISTORY_LIMIT);
    const beforeRaw = searchParams.get('before');
    const beforeIdRaw = searchParams.get('beforeId');
    const beforeId = beforeIdRaw && beforeIdRaw.trim() ? beforeIdRaw.trim() : null;
    let beforeDate: Date | null = null;
    if (beforeRaw) {
      beforeDate = new Date(beforeRaw);
      if (Number.isNaN(beforeDate.getTime())) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid before cursor timestamp', 400);
      }
    }

    // Locate patient and retrieve manager user ID
    const patient = await prisma.patient.findFirst({
      where: { userId: authUser!.userId },
    });

    if (!patient) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'Patient profile not found', 404);
    }

    let coordinatorId = patient.assignedManagerId;
    if (!coordinatorId && typeof prisma?.case?.findFirst === 'function') {
      const activeCase = await prisma.case.findFirst({
        where: {
          patientId: patient.id,
          status: { not: 'CLOSED' },
          managerId: { not: null },
        },
        orderBy: { createdAt: 'desc' },
        select: { managerId: true },
      });
      coordinatorId = activeCase?.managerId ?? null;
    }

    const managerUser = coordinatorId
      ? await prisma.user.findUnique({
          where: { id: coordinatorId },
          select: { id: true, fullName: true, email: true },
        })
      : null;

    // Retrieve bounded conversation history across coordinator reassignments
    const rawMessages = await prisma.message.findMany({
      where: {
        AND: [
          {
            OR: [
              { senderId: authUser!.userId },
              { receiverId: authUser!.userId },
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
      take: limit + 1,
    });

    const hasMore = rawMessages.length > limit;
    const messages = rawMessages.slice(0, limit).reverse();
    const nextCursor = hasMore && messages.length > 0 ? messages[0].createdAt.toISOString() : null;
    const nextCursorId = hasMore && messages.length > 0 ? messages[0].id : null;

    // Mark received messages as read
    await prisma.message.updateMany({
      where: {
        receiverId: authUser!.userId,
        isRead: false,
      },
      data: { isRead: true },
    });

    return apiSuccess({
      messages,
      manager: managerUser,
      pagination: {
        limit,
        hasMore,
        nextCursor,
        nextCursorId,
      },
    });
  } catch (err) {
    console.error('[Patient Messages GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch messages', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const parsedBody = await parseJsonBody(request, 'Invalid JSON body');
    if (!parsedBody.ok) return parsedBody.response;
    const body = parsedBody.data;
    const messageBody = typeof body.message === 'string' ? body.message.trim() : '';

    if (!messageBody) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Message content cannot be empty', 400);
    }

    if (messageBody.length > 5000) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Message content cannot exceed 5000 characters', 400);
    }

    // Locate patient and retrieve manager ID (falling back to active case coordinator)
    const patient = await prisma.patient.findFirst({
      where: { userId: authUser!.userId },
    });

    if (!patient) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'Patient profile not found', 404);
    }

    let receiverId = patient.assignedManagerId;
    if (!receiverId && typeof prisma?.case?.findFirst === 'function') {
      const activeCase = await prisma.case.findFirst({
        where: {
          patientId: patient.id,
          status: { not: 'CLOSED' },
          managerId: { not: null },
        },
        orderBy: { createdAt: 'desc' },
        select: { managerId: true },
      });
      receiverId = activeCase?.managerId ?? null;
    }

    if (!receiverId) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'No coordinator assigned to your account. You cannot send messages yet.',
        400
      );
    }

    const receiverUser = await prisma.user.findUnique({
      where: { id: receiverId },
      select: { id: true, isActive: true },
    });
    if (!receiverUser || !receiverUser.isActive) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Your assigned coordinator account is currently unavailable. Please contact support.',
        400
      );
    }

    // Create the message
    const newMessage = await prisma.message.create({
      data: {
        senderId: authUser!.userId,
        receiverId,
        body: messageBody,
        isRead: false,
      },
    });

    if (typeof prisma?.notification?.create === 'function') {
      try {
        await prisma.notification.create({
          data: {
            userId: receiverId,
            channel: 'IN_APP',
            title: 'New Patient Message',
            body: 'A patient sent you a new message in coordination chat.',
            triggerEvent: 'MESSAGE_RECEIVED',
          },
        });
      } catch (notifyErr) {
        console.error('[Patient Messages Notification Error]', notifyErr);
      }
    }

    return apiSuccess({ message: newMessage });
  } catch (err) {
    console.error('[Patient Messages POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to send message', 500);
  }
}
