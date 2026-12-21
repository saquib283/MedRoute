import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';

const sendMessageSchema = z.object({
  patientUserId: z.string().min(1),
  body: z.string().trim().min(1, 'Message cannot be empty').max(5000, 'Message cannot exceed 5000 characters'),
});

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

    // Scenario A: Get conversation history with a specific patient
    if (patientUserId) {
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

      // Fetch coordinator conversation history for this patient across any coordinator reassignments
      const messages = await prisma.message.findMany({
        where: {
          OR: [
            { senderId: patientUserId, receiver: { role: { in: ['MANAGER', 'ADMIN'] } } },
            { receiverId: patientUserId, sender: { role: { in: ['MANAGER', 'ADMIN'] } } },
          ],
        },
        orderBy: {
          createdAt: 'asc',
        },
      });

      return NextResponse.json({ messages, currentUserId: userId });
    }

    // Scenario B: Get list of active chat threads
    const patients = await prisma.patient.findMany({
      where:
        userRole === 'ADMIN'
          ? {}
          : {
              OR: [
                { assignedManagerId: userId },
                { cases: { some: { managerId: userId } } },
              ],
            },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });

    const threads = await Promise.all(
      patients.map(async (patient) => {
        const lastMessage = await prisma.message.findFirst({
          where: {
            OR: [
              { senderId: patient.userId, receiver: { role: { in: ['MANAGER', 'ADMIN'] } } },
              { receiverId: patient.userId, sender: { role: { in: ['MANAGER', 'ADMIN'] } } },
            ],
          },
          orderBy: {
            createdAt: 'desc',
          },
        });

        const unreadCount = await prisma.message.count({
          where: {
            senderId: patient.userId,
            ...(userRole === 'ADMIN'
              ? { receiver: { role: { in: ['MANAGER', 'ADMIN'] } } }
              : { receiverId: userId }),
            isRead: false,
          },
        });

        return {
          patientUserId: patient.userId,
          fullName: patient.user.fullName,
          email: patient.user.email,
          lastMessage: lastMessage ? lastMessage.body : null,
          lastMessageTime: lastMessage ? lastMessage.createdAt : null,
          unreadCount,
        };
      })
    );

    threads.sort((a, b) => {
      if (!a.lastMessageTime) return 1;
      if (!b.lastMessageTime) return -1;
      return new Date(b.lastMessageTime).getTime() - new Date(a.lastMessageTime).getTime();
    });

    return NextResponse.json({ threads, currentUserId: userId });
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

    const body = await request.json();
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
