/**
 * Afzal Healthcare — /api/v1/admin/appointments
 * Platform-wide appointment listing with enhanced filters and cancel/reschedule.
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, getClientIP } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog, AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import {
  isDoctorAvailableOnDate,
  isValidAppointmentTransition,
} from '@/lib/validation/booking-helpers';
import {
  cancelGoogleMeetEvent,
  rescheduleGoogleMeetEvent,
} from '@/lib/services/google-meet.service';
import { z } from 'zod';

const updateApptSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'RESCHEDULED']).optional(),
  cancellationReason: z.string().optional(),
  scheduledAt: z.string().optional(), // ISO date string for reschedule
  clinicalNotes: z.string().max(10000).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') || '';
    const type = searchParams.get('type') || '';
    const search = searchParams.get('search') || '';
    const hospitalId = searchParams.get('hospitalId') || '';
    const dateFrom = searchParams.get('dateFrom') || '';
    const dateTo = searchParams.get('dateTo') || '';
    const rawPage = parseInt(searchParams.get('page') || '1', 10);
    const rawLimit = parseInt(searchParams.get('limit') || '20', 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 20;

    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    if (type) where.appointmentType = type;
    if (hospitalId) where.hospitalId = hospitalId;
    if (search) {
      where.OR = [
        { patient: { user: { fullName: { contains: search } } } },
        { doctor: { fullName: { contains: search } } },
      ];
    }
    if (dateFrom || dateTo) {
      const scheduledAt: Record<string, Date> = {};
      if (dateFrom) scheduledAt.gte = new Date(dateFrom);
      if (dateTo) scheduledAt.lte = new Date(dateTo);
      where.scheduledAt = scheduledAt;
    }

    const [appointments, total] = await Promise.all([
      prisma.appointment.findMany({
        where,
        include: {
          patient: { select: { id: true, user: { select: { fullName: true } } } },
          doctor: { select: { fullName: true } },
          hospital: { select: { name: true, city: true } },
        },
        orderBy: { scheduledAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.appointment.count({ where }),
    ]);

    const sanitizedAppointments = appointments.map((appt) => {
      const { googleCalendarEventId, ...rest } = appt;
      return {
        ...rest,
        hasGoogleCalendarEvent: Boolean(googleCalendarEventId),
      };
    });

    return apiSuccess({ appointments: sanitizedAppointments, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (err) {
    console.error('[Admin Appointments GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch appointments', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const result = updateApptSchema.safeParse(parsedBody.data);
    if (!result.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, result.error.issues[0].message, 400);
    }

    const { id, ...updateData } = result.data;

    const existing = await prisma.appointment.findUnique({
      where: { id },
      include: {
        case: { select: { status: true } },
        patient: { select: { userId: true, user: { select: { email: true } } } },
        doctor: { select: { userId: true, availableDays: true, user: { select: { email: true } } } },
      },
    });
    if (!existing) {
      return apiError(ERROR_CODES.APPOINTMENT_NOT_FOUND, 'Appointment not found', 404);
    }

    if (existing.status === 'CANCELLED') {
      return apiError(ERROR_CODES.APPOINTMENT_ALREADY_CANCELLED, 'Appointment already cancelled', 400);
    }

    if (existing.status === 'COMPLETED') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Cannot modify a completed appointment', 400);
    }

    if (existing.case?.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.CASE_ALREADY_CLOSED,
        'Cannot update an appointment on a closed case',
        400
      );
    }

    if (
      updateData.status &&
      !isValidAppointmentTransition(existing.status, updateData.status)
    ) {
      return apiError(
        ERROR_CODES.INVALID_STATUS_TRANSITION,
        `Invalid appointment status transition from ${existing.status} to ${updateData.status}`,
        400
      );
    }

    // Handle cancel
    const trimmedReason = updateData.cancellationReason?.trim();
    if (updateData.status === 'CANCELLED' && !trimmedReason) {
      return apiError(ERROR_CODES.CANCELLATION_REASON_REQUIRED, 'Cancellation reason required', 400);
    }

    if (updateData.status === 'RESCHEDULED' && !updateData.scheduledAt) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'A new scheduledAt date is required when rescheduling an appointment',
        400
      );
    }

    const data: Record<string, unknown> = {};
    if (updateData.status) data.status = updateData.status;
    if (trimmedReason) data.cancellationReason = trimmedReason;
    let parsedScheduledDate: Date | undefined;
    if (updateData.scheduledAt) {
      const scheduledDate = new Date(updateData.scheduledAt);
      if (Number.isNaN(scheduledDate.getTime())) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid scheduled date', 400);
      }
      if (scheduledDate.getTime() <= Date.now()) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Rescheduled date must be in the future', 400);
      }
      if (
        existing.doctor?.availableDays &&
        !isDoctorAvailableOnDate(existing.doctor.availableDays, scheduledDate)
      ) {
        return apiError(
          ERROR_CODES.SLOT_UNAVAILABLE,
          'Doctor is not available on the selected day (IST)',
          400
        );
      }
      if (typeof prisma.appointment.findFirst === 'function') {
        const windowStart = new Date(scheduledDate.getTime() - 30 * 60 * 1000);
        const windowEnd = new Date(scheduledDate.getTime() + 30 * 60 * 1000);
        const conflict = await prisma.appointment.findFirst({
          where: {
            id: { not: id },
            status: { not: 'CANCELLED' },
            scheduledAt: { gt: windowStart, lt: windowEnd },
            OR: [{ doctorId: existing.doctorId }, { patientId: existing.patientId }],
          },
          select: { id: true, doctorId: true },
        });
        if (conflict) {
          return apiError(
            ERROR_CODES.SLOT_UNAVAILABLE,
            conflict.doctorId === existing.doctorId
              ? 'Doctor already has an appointment within 30 minutes of this time'
              : 'Patient already has an appointment within 30 minutes of this time',
            409
          );
        }
      }
      parsedScheduledDate = scheduledDate;
      data.scheduledAt = scheduledDate;
    }
    if (updateData.clinicalNotes !== undefined) data.clinicalNotes = updateData.clinicalNotes;

    if (existing.googleCalendarEventId) {
      if (updateData.status === 'CANCELLED') {
        const cancelResult = await cancelGoogleMeetEvent(existing.googleCalendarEventId);
        if (cancelResult.status === 'synced') {
          data.googleCalendarEventId = null;
        }
      } else if (parsedScheduledDate) {
        await rescheduleGoogleMeetEvent({
          eventId: existing.googleCalendarEventId,
          scheduledAt: parsedScheduledDate,
          attendeeEmails: [existing.patient?.user?.email, existing.doctor?.user?.email],
        });
      }
    }

    const appointment = await prisma.appointment.update({
      where: { id },
      data,
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: updateData.status === 'CANCELLED' ? AUDIT_ACTIONS.DELETE : AUDIT_ACTIONS.UPDATE,
      entityType: 'Appointment',
      entityId: id,
      oldValue: { status: existing.status, scheduledAt: existing.scheduledAt },
      newValue: updateData,
      ipAddress: getClientIP(request),
    });

    const statusChanged = Boolean(updateData.status && updateData.status !== existing.status);
    if (
      (statusChanged || parsedScheduledDate) &&
      typeof prisma.notification?.createMany === 'function'
    ) {
      const recipientIds = Array.from(
        new Set(
          [existing.patient?.userId, existing.doctor?.userId].filter(
            (uid): uid is string => Boolean(uid && uid !== authUser!.userId)
          )
        )
      );
      if (recipientIds.length > 0) {
        try {
          const title =
            updateData.status === 'CANCELLED'
              ? 'Appointment Cancelled'
              : updateData.status === 'RESCHEDULED' || parsedScheduledDate
              ? 'Appointment Rescheduled'
              : `Appointment ${appointment.status.replace(/_/g, ' ')}`;
          const body =
            updateData.status === 'CANCELLED'
              ? `Your appointment has been cancelled. Reason: ${trimmedReason}`
              : `Your appointment status is now ${appointment.status}${
                  parsedScheduledDate ? ` for ${parsedScheduledDate.toISOString()}` : ''
                }.`;
          await prisma.notification.createMany({
            data: recipientIds.map((recipientId) => ({
              userId: recipientId,
              channel: 'IN_APP',
              title,
              body,
              triggerEvent:
                updateData.status === 'CANCELLED'
                  ? 'APPOINTMENT_CANCELLED'
                  : 'APPOINTMENT_UPDATED',
            })),
          });
        } catch {
          // Non-fatal: notification failure must not break appointment update
        }
      }
    }

    return apiSuccess({ appointment });
  } catch (err) {
    console.error('[Admin Appointments PUT Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update appointment', 500);
  }
}
