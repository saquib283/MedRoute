/**
 * Afzal Healthcare — Patient Messages API Endpoint
 * GET /api/v1/patient/messages — Fetch message history with coordinator
 * POST /api/v1/patient/messages — Send a message to the coordinator
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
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

    // Retrieve complete conversation history across coordinator reassignments
    const messages = await prisma.message.findMany({
      where: {
        OR: [
          { senderId: authUser!.userId },
          { receiverId: authUser!.userId },
        ],
      },
      orderBy: { createdAt: 'asc' },
    });

    // Mark received messages as read
    await prisma.message.updateMany({
      where: {
        receiverId: authUser!.userId,
        isRead: false,
      },
      data: { isRead: true },
    });

    return apiSuccess({ messages, manager: managerUser });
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

    const body = await request.json();
    const messageBody = typeof body?.message === 'string' ? body.message.trim() : '';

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
