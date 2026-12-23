/**
 * Afzal Healthcare — GET / PUT /api/v1/doctor/appointments
 * Fetch and update appointments specifically assigned to the doctor.
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import {
  isDoctorAvailableOnDate,
  isValidAppointmentTransition,
} from '@/lib/validation/booking-helpers';
import { rescheduleGoogleMeetEvent } from '@/lib/services/google-meet.service';
import { z } from 'zod';

const updateAppointmentSchema = z.object({
  status: z.enum(['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'RESCHEDULED']),
  scheduledAt: z.string().optional(),
  clinicalNotes: z.string().max(10000).optional(),
});

async function requireActiveDoctor(request: NextRequest) {
  const { user: authUser, error } = requireAuth(request);
  if (error) return { authUser: null, doctorProfile: null, error };
  if (authUser!.role !== 'DOCTOR') {
    return {
      authUser: null,
      doctorProfile: null,
      error: apiError(ERROR_CODES.FORBIDDEN, 'Doctor access required', 403),
    };
  }

  const doctorProfile = await prisma.doctor.findUnique({
    where: { userId: authUser!.userId },
  });

  if (!doctorProfile || !doctorProfile.isActive) {
    return {
      authUser: null,
      doctorProfile: null,
      error: apiError(ERROR_CODES.USER_NOT_FOUND, 'Active doctor profile not found', 404),
    };
  }

  return { authUser, doctorProfile, error: null };
}

export async function GET(request: NextRequest) {
  try {
    const { doctorProfile, error } = await requireActiveDoctor(request);
    if (error) return error;

    const { searchParams } = new URL(request.url);
    const filter = searchParams.get('filter') || 'all'; // all, upcoming, past

    let dateFilter = {};
    if (filter === 'upcoming') {
      dateFilter = { gte: new Date() };
    } else if (filter === 'past') {
      dateFilter = { lt: new Date() };
    }

    const appointments = await prisma.appointment.findMany({
      where: {
        doctorId: doctorProfile.id,
        ...(filter !== 'all' ? { scheduledAt: dateFilter } : {}),
      },
      include: {
        patient: {
          select: {
            user: { select: { fullName: true } },
            nationality: true,
          },
        },
        case: {
          select: { id: true, isUrgent: true, status: true },
        },
        hospital: {
          select: { name: true, city: true },
        },
      },
      orderBy: { scheduledAt: filter === 'past' ? 'desc' : 'asc' },
    });

    return apiSuccess({
      appointments: appointments.map(({ googleCalendarEventId: _omit, ...rest }) => {
        void _omit;
        return rest;
      }),
    });
  } catch (err) {
    console.error('[Doctor Appointments GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch appointments', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { authUser, doctorProfile, error } = await requireActiveDoctor(request);
    if (error) return error;

    const { searchParams } = new URL(request.url);
    const appointmentId = searchParams.get('id');
    if (!appointmentId) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Appointment ID is required', 400);
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid request body', 400);
    }

    if ((body as { status?: unknown }).status === 'CANCELLED') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Only case coordinators or administrators can cancel appointments',
        403
      );
    }

    const result = updateAppointmentSchema.safeParse(body);
    if (!result.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, result.error.issues[0].message, 400);
    }

    // Verify appointment belongs to this doctor
    const existing = await prisma.appointment.findFirst({
      where: { id: appointmentId, doctorId: doctorProfile.id },
      include: {
        case: { select: { status: true } },
        patient: { select: { userId: true, user: { select: { email: true } } } },
      },
    });

    if (!existing) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Appointment not found or not assigned to you', 404);
    }

    if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `Cannot modify a ${existing.status} appointment`,
        400
      );
    }

    if (existing.case?.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.CASE_ALREADY_CLOSED,
        'Cannot update an appointment on a closed case',
        400
      );
    }

    if (!isValidAppointmentTransition(existing.status, result.data.status)) {
      return apiError(
        ERROR_CODES.INVALID_STATUS_TRANSITION,
        `Invalid appointment status transition from ${existing.status} to ${result.data.status}`,
        400
      );
    }

    if (
      result.data.status === 'RESCHEDULED' &&
      existing.status !== 'RESCHEDULED' &&
      !result.data.scheduledAt
    ) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'A new scheduledAt date is required when rescheduling an appointment',
        400
      );
    }

    let nextScheduledAt: Date | undefined;
    if (result.data.scheduledAt !== undefined) {
      const parsedDate = new Date(result.data.scheduledAt);
      if (Number.isNaN(parsedDate.getTime())) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid scheduled date', 400);
      }
      if (parsedDate.getTime() <= Date.now()) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Rescheduled date must be in the future', 400);
      }
      if (!isDoctorAvailableOnDate(doctorProfile.availableDays, parsedDate)) {
        return apiError(
          ERROR_CODES.SLOT_UNAVAILABLE,
          'You are not marked available on the selected day (IST)',
          400
        );
      }
      if (typeof prisma.appointment.findFirst === 'function') {
        const windowStart = new Date(parsedDate.getTime() - 30 * 60 * 1000);
        const windowEnd = new Date(parsedDate.getTime() + 30 * 60 * 1000);
        const conflict = await prisma.appointment.findFirst({
          where: {
            id: { not: appointmentId },
            status: { not: 'CANCELLED' },
            scheduledAt: { gt: windowStart, lt: windowEnd },
            OR: [{ doctorId: doctorProfile.id }, { patientId: existing.patientId }],
          },
          select: { id: true, doctorId: true },
        });
        if (conflict) {
          return apiError(
            ERROR_CODES.SLOT_UNAVAILABLE,
            conflict.doctorId === doctorProfile.id
              ? 'You already have an appointment within 30 minutes of this time'
              : 'Patient already has an appointment within 30 minutes of this time',
            409
          );
        }
      }
      nextScheduledAt = parsedDate;
    }

    if (nextScheduledAt && existing.googleCalendarEventId) {
      await rescheduleGoogleMeetEvent({
        eventId: existing.googleCalendarEventId,
        scheduledAt: nextScheduledAt,
        attendeeEmails: [existing.patient?.user?.email, authUser!.email],
      });
    }

    const updated = await prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        status: result.data.status,
        ...(nextScheduledAt ? { scheduledAt: nextScheduledAt } : {}),
        clinicalNotes:
          result.data.clinicalNotes !== undefined
            ? result.data.clinicalNotes
            : existing.clinicalNotes,
      },
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action:
        result.data.status !== existing.status
          ? AUDIT_ACTIONS.STATUS_CHANGE
          : AUDIT_ACTIONS.UPDATE,
      entityType: 'Appointment',
      entityId: appointmentId,
      oldValue: {
        status: existing.status,
        scheduledAt: existing.scheduledAt,
        clinicalNotes: existing.clinicalNotes,
      },
      newValue: {
        status: updated.status,
        scheduledAt: updated.scheduledAt,
        clinicalNotes: updated.clinicalNotes,
      },
      ipAddress: getClientIP(request),
    });

    const patientUserId = existing.patient?.userId;
    if (
      patientUserId &&
      patientUserId !== authUser!.userId &&
      (result.data.status !== existing.status || nextScheduledAt) &&
      typeof prisma.notification?.create === 'function'
    ) {
      try {
        await prisma.notification.create({
          data: {
            userId: patientUserId,
            channel: 'IN_APP',
            title:
              updated.status === 'COMPLETED'
                ? 'Consultation Completed'
                : updated.status === 'RESCHEDULED' || nextScheduledAt
                ? 'Appointment Rescheduled'
                : `Appointment ${updated.status.replace(/_/g, ' ')}`,
            body: `Your appointment with ${doctorProfile.fullName} is now ${updated.status}${
              nextScheduledAt ? ` for ${nextScheduledAt.toISOString()}` : ''
            }.`,
            triggerEvent: 'APPOINTMENT_UPDATED',
          },
        });
      } catch {
        // Non-fatal: notification failure must not break appointment update
      }
    }

    const { googleCalendarEventId: _omitEventId, ...safeUpdated } = updated;
    void _omitEventId;
    return apiSuccess({ appointment: safeUpdated });
  } catch (err) {
    console.error('[Doctor Appointments PUT Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update appointment', 500);
  }
}
