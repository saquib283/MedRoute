/**
 * Afzal Healthcare — Patient Appointments API Endpoint
 * GET /api/v1/patient/appointments — List appointments & available metadata
 * POST /api/v1/patient/appointments — Request/book a new consultation
 * PUT /api/v1/patient/appointments — Self-cancel an active appointment with reason
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { bookAppointmentSchema } from '@/lib/validation/schemas';
import { isDoctorAvailableOnDate } from '@/lib/validation/booking-helpers';
import { cancelGoogleMeetEvent } from '@/lib/services/google-meet.service';

interface HospitalOption {
  id: string;
  name: string;
  city: string;
  departments: unknown;
}

interface DoctorOption {
  id: string;
  fullName: string;
  hospitalId: string;
  availableDays: unknown;
}

const patientCancelSchema = z.object({
  appointmentId: z.string().min(1),
  cancellationReason: z.string().trim().min(3, 'Cancellation reason must be at least 3 characters').max(1000),
});

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const fetchMeta = searchParams.get('meta') === 'true';

    // Locate patient
    const patient = await prisma.patient.findFirst({
      where: { userId: authUser!.userId },
      select: { id: true },
    });

    if (!patient) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'Patient profile not found', 404);
    }

    // 1. Fetch patient's appointments
    const appointments = await prisma.appointment.findMany({
      where: { patientId: patient.id },
      include: {
        doctor: {
          select: {
            fullName: true,
            qualification: true,
          },
        },
        hospital: {
          select: {
            name: true,
            city: true,
          },
        },
      },
      orderBy: { scheduledAt: 'asc' },
    });

    // 2. Fetch metadata if requested (to populate dropdowns for new bookings)
    let hospitals: HospitalOption[] = [];
    let doctors: DoctorOption[] = [];
    let activeCaseId: string | null = null;

    if (fetchMeta) {
      hospitals = await prisma.hospital.findMany({
        where: { isActive: true },
        select: { id: true, name: true, city: true, departments: true },
      });

      doctors = await prisma.doctor.findMany({
        where: { isActive: true },
        select: { id: true, fullName: true, hospitalId: true, availableDays: true },
      });

      // Find an active case for booking references
      const activeCase = await prisma.case.findFirst({
        where: { patientId: patient.id, status: { not: 'CLOSED' } },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      activeCaseId = activeCase ? activeCase.id : null;
    }

    return apiSuccess({
      appointments: appointments.map(({ googleCalendarEventId: _omit, ...rest }) => {
        void _omit;
        return rest;
      }),
      metadata: fetchMeta ? { hospitals, doctors, activeCaseId } : undefined,
    });
  } catch (err) {
    console.error('[Patient Appointments GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch appointments', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;
    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient access required', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const body = parsedBody.data;

    // Verify patient profile
    const patient = await prisma.patient.findFirst({
      where: { userId: authUser!.userId },
    });

    if (!patient) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'Patient profile not found', 404);
    }

    // Attach patientId dynamically to payload for schema validation
    const payload = {
      ...body,
      patientId: patient.id,
    };

    const result = bookAppointmentSchema.safeParse(payload);
    if (!result.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, result.error.issues[0].message, 400);
    }

    const {
      caseId,
      hospitalId,
      doctorId,
      appointmentType,
      mode,
      interpreterLanguage,
      scheduledAt,
    } = result.data;

    if (appointmentType === 'SURGERY') {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Surgical procedures must be scheduled by your Case Manager',
        400
      );
    }

    const scheduledDate = new Date(scheduledAt);
    if (isNaN(scheduledDate.getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid scheduled date', 400);
    }

    // Verify case ownership and active status
    const caseRecord = await prisma.case.findUnique({ where: { id: caseId } });
    if (!caseRecord || caseRecord.patientId !== patient.id) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Invalid case for patient', 403);
    }
    if (caseRecord.status === 'CLOSED') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Cannot request an appointment for a closed case', 400);
    }

    // Verify doctor & hospital are active and match
    const [doctor, hospital] = await Promise.all([
      prisma.doctor.findUnique({ where: { id: doctorId } }),
      prisma.hospital.findUnique({ where: { id: hospitalId } }),
    ]);

    if (!doctor || !hospital || !doctor.isActive || !hospital.isActive || doctor.hospitalId !== hospitalId) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Selected doctor or hospital is inactive or mismatched',
        400
      );
    }

    if (!isDoctorAvailableOnDate(doctor.availableDays, scheduledDate)) {
      return apiError(
        ERROR_CODES.SLOT_UNAVAILABLE,
        'Doctor is not available on the selected day',
        400
      );
    }

    const windowStart = new Date(scheduledDate.getTime() - 30 * 60 * 1000);
    const windowEnd = new Date(scheduledDate.getTime() + 30 * 60 * 1000);
    const txResult = await prisma.$transaction(
      async (tx) => {
        const conflictingAppointment = await tx.appointment.findFirst({
          where: {
            status: { not: 'CANCELLED' },
            scheduledAt: { gt: windowStart, lt: windowEnd },
            OR: [{ doctorId }, { patientId: patient.id }],
          },
          select: { id: true, doctorId: true, patientId: true },
        });
        if (conflictingAppointment) {
          return { conflict: conflictingAppointment };
        }

        // Ignore any patient-supplied meetingUrl; only staff/clinicians assign meeting links
        const created = await tx.appointment.create({
          data: {
            caseId,
            patientId: patient.id,
            hospitalId,
            doctorId,
            appointmentType,
            mode: mode ?? 'IN_PERSON',
            meetingUrl: null,
            interpreterLanguage: interpreterLanguage?.trim() ? interpreterLanguage.trim() : null,
            scheduledAt: scheduledDate,
            createdBy: authUser!.userId,
            status: 'SCHEDULED',
          },
          include: {
            doctor: { select: { fullName: true } },
            hospital: { select: { name: true } },
          },
        });
        return { appointment: created };
      },
      { isolationLevel: 'Serializable' }
    );

    if ('conflict' in txResult && txResult.conflict) {
      return apiError(
        ERROR_CODES.SLOT_UNAVAILABLE,
        txResult.conflict.doctorId === doctorId
          ? 'Doctor already has an appointment within 30 minutes of this time'
          : 'You already have an appointment within 30 minutes of this time',
        409
      );
    }

    const appointment = txResult.appointment!;

    const recipientIds = Array.from(
      new Set(
        [caseRecord.managerId || patient.assignedManagerId, doctor.userId].filter(
          (id): id is string => Boolean(id && id !== authUser!.userId)
        )
      )
    );
    if (recipientIds.length > 0) {
      try {
        await prisma.notification.createMany({
          data: recipientIds.map((recipientId) => ({
            userId: recipientId,
            channel: 'IN_APP',
            title: 'New Appointment Requested',
            body: `A ${appointmentType.replace(/_/g, ' ').toLowerCase()} was booked for ${scheduledDate.toISOString()}.`,
            triggerEvent: 'APPOINTMENT_BOOKED',
          })),
        });
      } catch {
        // Non-fatal: notification failure must not break appointment booking
      }
    }

    return apiSuccess({ appointment });
  } catch (err) {
    console.error('[Patient Appointments POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to request appointment', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;
    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient access required', 403);
    }

    const patient = await prisma.patient.findFirst({
      where: { userId: authUser!.userId },
    });
    if (!patient) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'Patient profile not found', 404);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const parsed = patientCancelSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, parsed.error.issues[0].message, 400);
    }

    const { appointmentId, cancellationReason } = parsed.data;

    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        case: { select: { managerId: true } },
        doctor: { select: { userId: true } },
      },
    });

    if (!appointment || appointment.patientId !== patient.id) {
      return apiError(ERROR_CODES.APPOINTMENT_NOT_FOUND, 'Appointment not found', 404);
    }

    if (!['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'].includes(appointment.status)) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Only scheduled, confirmed, or rescheduled appointments can be cancelled',
        400
      );
    }

    let clearGoogleEvent = false;
    if (appointment.googleCalendarEventId) {
      const cancelResult = await cancelGoogleMeetEvent(appointment.googleCalendarEventId);
      if (cancelResult.status === 'synced') {
        clearGoogleEvent = true;
      }
    }

    const updated = await prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        status: 'CANCELLED',
        cancellationReason,
        ...(clearGoogleEvent ? { googleCalendarEventId: null } : {}),
      },
    });

    const recipientIds = Array.from(
      new Set(
        [appointment.case?.managerId || patient.assignedManagerId, appointment.doctor?.userId].filter(
          (id): id is string => Boolean(id && id !== authUser!.userId)
        )
      )
    );
    if (recipientIds.length > 0) {
      try {
        await prisma.notification.createMany({
          data: recipientIds.map((recipientId) => ({
            userId: recipientId,
            channel: 'IN_APP',
            title: 'Appointment Cancelled by Patient',
            body: `Appointment scheduled for ${appointment.scheduledAt.toISOString()} was cancelled. Reason: ${cancellationReason}`,
            triggerEvent: 'APPOINTMENT_CANCELLED',
          })),
        });
      } catch {
        // Non-fatal: notification failure must not break appointment cancellation
      }
    }

    const { googleCalendarEventId: _omitEventId, ...safeUpdated } = updated;
    void _omitEventId;
    return apiSuccess({ appointment: safeUpdated });
  } catch (err) {
    console.error('[Patient Appointments PUT Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to cancel appointment', 500);
  }
}
