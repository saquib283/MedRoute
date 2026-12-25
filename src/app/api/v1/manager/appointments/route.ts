import { NextRequest, NextResponse } from 'next/server';
import { AppointmentMode, AppointmentStatus, AppointmentType } from '@prisma/client';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import {
  isDoctorAvailableOnDate,
  isSafeHttpUrl,
  isValidAppointmentTransition,
} from '@/lib/validation/booking-helpers';
import {
  MEETING_PROVIDER_GOOGLE_MEET,
  MEETING_PROVIDER_MANUAL,
  cancelGoogleMeetEvent,
  createGoogleMeetEvent,
  isGoogleMeetConfigured,
  isGoogleMeetUrl,
  rescheduleGoogleMeetEvent,
  type GoogleMeetSyncStatus,
} from '@/lib/services/google-meet.service';

const optionalMeetingUrlSchema = z
  .union([
    z
      .string()
      .trim()
      .url('Invalid video meeting URL')
      .max(500)
      .refine((val) => isSafeHttpUrl(val), 'Video meeting URL must use http:// or https://'),
    z.literal(''),
  ])
  .nullable()
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  });

const optionalInterpreterLanguageSchema = z
  .string()
  .max(100)
  .nullable()
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  });

const createAppointmentSchema = z.object({
  caseId: z.string(),
  patientId: z.string(),
  hospitalId: z.string(),
  doctorId: z.string(),
  appointmentType: z.nativeEnum(AppointmentType),
  mode: z.nativeEnum(AppointmentMode).optional(),
  meetingUrl: optionalMeetingUrlSchema,
  autoCreateMeet: z.boolean().optional(),
  interpreterLanguage: optionalInterpreterLanguageSchema,
  scheduledAt: z
    .string()
    .transform((val) => new Date(val))
    .refine((d) => !isNaN(d.getTime()), 'Invalid date'),
});

const updateAppointmentSchema = z.object({
  appointmentId: z.string(),
  status: z.nativeEnum(AppointmentStatus).optional(),
  mode: z.nativeEnum(AppointmentMode).optional(),
  meetingUrl: optionalMeetingUrlSchema,
  generateMeet: z.boolean().optional(),
  interpreterLanguage: optionalInterpreterLanguageSchema,
  scheduledAt: z
    .string()
    .transform((val) => new Date(val))
    .refine((d) => !isNaN(d.getTime()), 'Invalid date')
    .optional(),
  cancellationReason: z.string().optional(),
  clinicalNotes: z.string().max(10000).optional(),
});

function sanitizeManagerAppointment<T extends { googleCalendarEventId?: string | null }>(
  appt: T
): Omit<T, 'googleCalendarEventId'> & { hasGoogleCalendarEvent: boolean } {
  const { googleCalendarEventId, ...rest } = appt;
  return {
    ...rest,
    hasGoogleCalendarEvent: Boolean(googleCalendarEventId),
  };
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;

    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized role' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const meta = searchParams.get('meta') === 'true';

    if (meta) {
      const [hospitals, doctors, patients] = await Promise.all([
        prisma.hospital.findMany({
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            city: true,
          },
          orderBy: { name: 'asc' },
        }),
        prisma.doctor.findMany({
          where: { isActive: true },
          select: {
            id: true,
            hospitalId: true,
            fullName: true,
            specialisation: {
              select: {
                id: true,
                name: true,
              },
            },
          },
          orderBy: { fullName: 'asc' },
        }),
        prisma.patient.findMany({
          where:
            userRole === 'ADMIN'
              ? {}
              : {
                  OR: [
                    { assignedManagerId: userId },
                    { cases: { some: { managerId: userId } } },
                  ],
                },
          select: {
            id: true,
            user: {
              select: {
                fullName: true,
              },
            },
            cases: {
              where:
                userRole === 'ADMIN'
                  ? { status: { not: 'CLOSED' } }
                  : {
                      status: { not: 'CLOSED' },
                      OR: [
                        { managerId: userId },
                        { patient: { assignedManagerId: userId } },
                      ],
                    },
              select: {
                id: true,
                status: true,
              },
            },
          },
        }),
      ]);

      return NextResponse.json({
        hospitals,
        doctors,
        patients,
        googleMeetConfigured: isGoogleMeetConfigured(),
      });
    }

    const appointments = await prisma.appointment.findMany({
      where:
        userRole === 'ADMIN'
          ? {}
          : {
              case: {
                OR: [
                  { managerId: userId },
                  { patient: { assignedManagerId: userId } },
                ],
              },
            },
      include: {
        patient: {
          select: {
            id: true,
            user: {
              select: {
                fullName: true,
              },
            },
          },
        },
        doctor: {
          select: {
            fullName: true,
            specialisation: {
              select: {
                name: true,
              },
            },
          },
        },
        hospital: {
          select: {
            id: true,
            name: true,
            city: true,
          },
        },
      },
      orderBy: {
        scheduledAt: 'desc',
      },
    });

    return NextResponse.json({
      appointments: appointments.map((appt) => sanitizeManagerAppointment(appt)),
      googleMeetConfigured: isGoogleMeetConfigured(),
    });
  } catch (err) {
    console.error('Failed to load appointments roster:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;

    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized role' }, { status: 403 });
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const parsed = createAppointmentSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid parameters', details: parsed.error.issues }, { status: 400 });
    }

    const {
      caseId,
      patientId,
      hospitalId,
      doctorId,
      appointmentType,
      mode,
      meetingUrl,
      autoCreateMeet,
      interpreterLanguage,
      scheduledAt,
    } = parsed.data;

    if (scheduledAt.getTime() <= Date.now()) {
      return NextResponse.json(
        { error: 'Appointment date must be in the future' },
        { status: 400 }
      );
    }

    // Verify manager controls this case
    const caseRecord = await prisma.case.findUnique({
      where: { id: caseId },
      include: {
        patient: {
          select: {
            assignedManagerId: true,
            userId: true,
            user: { select: { email: true } },
          },
        },
      },
    });

    const isAuthorizedForCase =
      Boolean(caseRecord) &&
      (userRole === 'ADMIN' ||
        caseRecord!.managerId === userId ||
        caseRecord!.patient?.assignedManagerId === userId);

    if (!caseRecord || !isAuthorizedForCase) {
      return NextResponse.json({ error: 'Case not found or unauthorized' }, { status: 404 });
    }

    if (caseRecord.patientId !== patientId) {
      return NextResponse.json({ error: 'Case does not belong to the specified patient' }, { status: 400 });
    }

    if (caseRecord.status === 'CLOSED') {
      return NextResponse.json({ error: 'Cannot schedule an appointment for a closed case' }, { status: 400 });
    }

    const [doctor, hospital] = await Promise.all([
      prisma.doctor.findUnique({
        where: { id: doctorId },
        select: {
          id: true,
          hospitalId: true,
          isActive: true,
          availableDays: true,
          userId: true,
          user: { select: { email: true } },
        },
      }),
      prisma.hospital.findUnique({
        where: { id: hospitalId },
        select: { id: true, isActive: true },
      }),
    ]);

    if (!doctor || !hospital || !doctor.isActive || !hospital.isActive || doctor.hospitalId !== hospitalId) {
      return NextResponse.json(
        { error: 'Selected doctor or hospital is inactive or mismatched' },
        { status: 400 }
      );
    }

    if (!isDoctorAvailableOnDate(doctor.availableDays, scheduledAt)) {
      return NextResponse.json(
        { error: 'Doctor is not available on the selected day (IST)' },
        { status: 400 }
      );
    }

    const windowStart = new Date(scheduledAt.getTime() - 30 * 60 * 1000);
    const windowEnd = new Date(scheduledAt.getTime() + 30 * 60 * 1000);

    const txResult = await prisma.$transaction(async (tx) => {
      const conflict = await tx.appointment.findFirst({
        where: {
          status: { not: 'CANCELLED' },
          scheduledAt: { gt: windowStart, lt: windowEnd },
          OR: [{ doctorId }, { patientId }],
        },
        select: { id: true, doctorId: true },
      });
      if (conflict) {
        return { conflict };
      }

      const resolvedMode = mode ?? AppointmentMode.IN_PERSON;
      const manualUrl = meetingUrl ?? null;
      const initialProvider =
        resolvedMode === AppointmentMode.TELECONSULTATION && manualUrl
          ? isGoogleMeetUrl(manualUrl)
            ? MEETING_PROVIDER_GOOGLE_MEET
            : MEETING_PROVIDER_MANUAL
          : null;

      const created = await tx.appointment.create({
        data: {
          caseId,
          patientId,
          hospitalId,
          doctorId,
          appointmentType,
          mode: resolvedMode,
          meetingUrl: manualUrl,
          meetingProvider: initialProvider,
          interpreterLanguage: interpreterLanguage ?? null,
          scheduledAt,
          status: 'SCHEDULED',
          createdBy: userId,
        },
        select: {
          id: true,
          caseId: true,
          patientId: true,
          hospitalId: true,
          doctorId: true,
          appointmentType: true,
          mode: true,
          meetingUrl: true,
          meetingProvider: true,
          googleCalendarEventId: true,
          interpreterLanguage: true,
          scheduledAt: true,
          status: true,
          cancellationReason: true,
          createdAt: true,
          updatedAt: true,
          doctor: {
            select: {
              id: true,
              fullName: true,
              qualification: true,
              specialisation: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
          hospital: {
            select: {
              id: true,
              name: true,
              city: true,
            },
          },
        },
      });
      return { created };
    });

    if ('conflict' in txResult && txResult.conflict) {
      return NextResponse.json(
        {
          error:
            txResult.conflict.doctorId === doctorId
              ? 'Doctor already has an appointment within 30 minutes of this time'
              : 'Patient already has an appointment within 30 minutes of this time',
        },
        { status: 409 }
      );
    }

    let appointment = txResult.created!;
    let meetSync: { status: GoogleMeetSyncStatus | 'manual' | 'skipped'; message?: string } = {
      status: 'skipped',
    };

    if (appointment.mode === AppointmentMode.TELECONSULTATION) {
      if (appointment.meetingUrl) {
        meetSync = { status: 'manual' };
      } else if (autoCreateMeet !== false) {
        const meetResult = await createGoogleMeetEvent({
          appointmentId: appointment.id,
          scheduledAt,
          attendeeEmails: [caseRecord.patient?.user?.email, doctor.user?.email],
        });
        meetSync = { status: meetResult.status, message: meetResult.message };

        if (meetResult.status === 'synced' && meetResult.meetingUrl && meetResult.eventId) {
          appointment = await prisma.appointment.update({
            where: { id: appointment.id },
            data: {
              meetingUrl: meetResult.meetingUrl,
              googleCalendarEventId: meetResult.eventId,
              meetingProvider: MEETING_PROVIDER_GOOGLE_MEET,
            },
            select: {
              id: true,
              caseId: true,
              patientId: true,
              hospitalId: true,
              doctorId: true,
              appointmentType: true,
              mode: true,
              meetingUrl: true,
              meetingProvider: true,
              googleCalendarEventId: true,
              interpreterLanguage: true,
              scheduledAt: true,
              status: true,
              cancellationReason: true,
              createdAt: true,
              updatedAt: true,
              doctor: {
                select: {
                  id: true,
                  fullName: true,
                  qualification: true,
                  specialisation: {
                    select: {
                      id: true,
                      name: true,
                    },
                  },
                },
              },
              hospital: {
                select: {
                  id: true,
                  name: true,
                  city: true,
                },
              },
            },
          });
        }
      }
    }

    await createChainedAuditLog({
      actorId: userId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'Appointment',
      entityId: appointment.id,
      newValue: {
        caseId,
        patientId,
        hospitalId,
        doctorId,
        appointmentType,
        mode: appointment.mode,
        meetingProvider: appointment.meetingProvider,
        scheduledAt: scheduledAt.toISOString(),
        status: appointment.status,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      requestMethod: 'POST',
      route: '/api/v1/manager/appointments',
    });

    const recipientIds = Array.from(
      new Set(
        [caseRecord.patient?.userId, doctor.userId].filter(
          (id): id is string => Boolean(id && id !== userId)
        )
      )
    );
    if (recipientIds.length > 0 && typeof prisma.notification?.createMany === 'function') {
      try {
        await prisma.notification.createMany({
          data: recipientIds.map((recipientId) => ({
            userId: recipientId,
            channel: 'IN_APP',
            title: 'Appointment Scheduled',
            body: `A ${appointmentType.replace(/_/g, ' ').toLowerCase()} has been scheduled for ${scheduledAt.toISOString()}.${appointment.meetingUrl ? ' A video consultation link is ready in your portal.' : ''}`,
            triggerEvent: 'APPOINTMENT_BOOKED',
          })),
        });
      } catch {
        // Non-fatal: notification error must not fail booking
      }
    }

    return NextResponse.json({
      success: true,
      appointment: sanitizeManagerAppointment(appointment),
      meetSync,
    });
  } catch (err) {
    console.error('Failed to schedule appointment:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;

    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized role' }, { status: 403 });
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const parsed = updateAppointmentSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid parameters', details: parsed.error.issues }, { status: 400 });
    }

    const {
      appointmentId,
      status,
      mode,
      meetingUrl,
      generateMeet,
      interpreterLanguage,
      scheduledAt,
      cancellationReason,
      clinicalNotes,
    } = parsed.data;

    if (userRole === 'MANAGER' && clinicalNotes !== undefined) {
      return NextResponse.json(
        { error: 'Only treating doctors or administrators can update clinical consultation notes' },
        { status: 403 }
      );
    }

    // Verify appointment belongs to a case managed by this manager (ADMIN exempt)
    const appointmentRecord = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        case: {
          include: {
            patient: { select: { assignedManagerId: true, userId: true } },
          },
        },
        patient: { select: { userId: true, user: { select: { email: true } } } },
        doctor: { select: { userId: true, availableDays: true, user: { select: { email: true } } } },
      },
    });

    const isAuthorizedForAppointment =
      Boolean(appointmentRecord) &&
      (userRole === 'ADMIN' ||
        appointmentRecord!.case.managerId === userId ||
        appointmentRecord!.case.patient?.assignedManagerId === userId);

    if (!appointmentRecord || !isAuthorizedForAppointment) {
      return NextResponse.json({ error: 'Appointment not found or unauthorized' }, { status: 404 });
    }

    if (appointmentRecord.case.status === 'CLOSED') {
      return NextResponse.json(
        { error: 'Cannot update an appointment on a closed case' },
        { status: 400 }
      );
    }

    if (
      appointmentRecord.status === 'CANCELLED' ||
      appointmentRecord.status === 'COMPLETED'
    ) {
      return NextResponse.json(
        { error: `Cannot modify a ${appointmentRecord.status} appointment` },
        { status: 400 }
      );
    }

    if (
      status !== undefined &&
      !isValidAppointmentTransition(appointmentRecord.status, status)
    ) {
      return NextResponse.json(
        {
          error: `Invalid appointment status transition from ${appointmentRecord.status} to ${status}`,
        },
        { status: 400 }
      );
    }

    const trimmedReason = cancellationReason?.trim();
    if (status === 'CANCELLED' && !trimmedReason) {
      return NextResponse.json(
        { error: 'Cancellation reason is required when cancelling an appointment' },
        { status: 400 }
      );
    }

    if (status === 'RESCHEDULED' && !scheduledAt) {
      return NextResponse.json(
        { error: 'A new scheduledAt date is required when rescheduling an appointment' },
        { status: 400 }
      );
    }

    if (scheduledAt !== undefined) {
      if (scheduledAt.getTime() <= Date.now()) {
        return NextResponse.json(
          { error: 'Rescheduled appointment date must be in the future' },
          { status: 400 }
        );
      }
      if (
        appointmentRecord.doctor?.availableDays &&
        !isDoctorAvailableOnDate(appointmentRecord.doctor.availableDays, scheduledAt)
      ) {
        return NextResponse.json(
          { error: 'Doctor is not available on the selected day (IST)' },
          { status: 400 }
        );
      }
      if (typeof prisma.appointment.findFirst === 'function') {
        const windowStart = new Date(scheduledAt.getTime() - 30 * 60 * 1000);
        const windowEnd = new Date(scheduledAt.getTime() + 30 * 60 * 1000);
        const conflict = await prisma.appointment.findFirst({
          where: {
            id: { not: appointmentId },
            status: { not: 'CANCELLED' },
            scheduledAt: { gt: windowStart, lt: windowEnd },
            OR: [
              { doctorId: appointmentRecord.doctorId },
              { patientId: appointmentRecord.patientId },
            ],
          },
          select: { id: true, doctorId: true },
        });
        if (conflict) {
          return NextResponse.json(
            {
              error:
                conflict.doctorId === appointmentRecord.doctorId
                  ? 'Doctor already has an appointment within 30 minutes of this time'
                  : 'Patient already has an appointment within 30 minutes of this time',
            },
            { status: 409 }
          );
        }
      }
    }

    const nextMode = mode ?? appointmentRecord.mode;
    const nextScheduledAt = scheduledAt ?? appointmentRecord.scheduledAt;
    const existingEventId = appointmentRecord.googleCalendarEventId ?? null;
    const attendeeEmails = [
      appointmentRecord.patient?.user?.email,
      appointmentRecord.doctor?.user?.email,
    ];

    let nextMeetingUrl = meetingUrl;
    let nextMeetingProvider: string | null | undefined;
    let nextGoogleCalendarEventId: string | null | undefined;
    let meetSync: { status: GoogleMeetSyncStatus | 'manual' | 'skipped'; message?: string } = {
      status: 'skipped',
    };

    const switchedToInPerson =
      mode === AppointmentMode.IN_PERSON &&
      appointmentRecord.mode === AppointmentMode.TELECONSULTATION;
    const isCancelling = status === 'CANCELLED';

    if (isCancelling || switchedToInPerson) {
      if (existingEventId) {
        const cancelResult = await cancelGoogleMeetEvent(existingEventId);
        meetSync = { status: cancelResult.status, message: cancelResult.message };
        if (cancelResult.status === 'synced') {
          nextGoogleCalendarEventId = null;
        }
      }
      if (switchedToInPerson) {
        nextMeetingUrl = null;
        nextMeetingProvider = null;
        if (!existingEventId) nextGoogleCalendarEventId = null;
      }
    } else if (nextMode === AppointmentMode.TELECONSULTATION) {
      const hasExplicitManualUrl = typeof meetingUrl === 'string' && meetingUrl.length > 0;
      const shouldCreateMeet =
        generateMeet === true ||
        (!hasExplicitManualUrl &&
          ((mode === AppointmentMode.TELECONSULTATION &&
            appointmentRecord.mode !== AppointmentMode.TELECONSULTATION &&
            !appointmentRecord.meetingUrl) ||
            (status === 'CONFIRMED' &&
              !appointmentRecord.meetingUrl &&
              meetingUrl === undefined)));

      if (hasExplicitManualUrl) {
        if (existingEventId && meetingUrl !== appointmentRecord.meetingUrl) {
          await cancelGoogleMeetEvent(existingEventId);
          nextGoogleCalendarEventId = null;
        }
        nextMeetingProvider = isGoogleMeetUrl(meetingUrl)
          ? MEETING_PROVIDER_GOOGLE_MEET
          : MEETING_PROVIDER_MANUAL;
        meetSync = { status: 'manual' };
      } else if (shouldCreateMeet) {
        const meetResult = await createGoogleMeetEvent({
          appointmentId,
          scheduledAt: nextScheduledAt,
          attendeeEmails,
        });
        meetSync = { status: meetResult.status, message: meetResult.message };

        if (meetResult.status === 'synced' && meetResult.meetingUrl && meetResult.eventId) {
          if (existingEventId && existingEventId !== meetResult.eventId) {
            await cancelGoogleMeetEvent(existingEventId);
          }
          nextMeetingUrl = meetResult.meetingUrl;
          nextGoogleCalendarEventId = meetResult.eventId;
          nextMeetingProvider = MEETING_PROVIDER_GOOGLE_MEET;
        }
      } else if (meetingUrl === null) {
        if (existingEventId) {
          await cancelGoogleMeetEvent(existingEventId);
        }
        nextGoogleCalendarEventId = null;
        nextMeetingProvider = null;
      } else if (scheduledAt !== undefined && existingEventId) {
        const rescheduleResult = await rescheduleGoogleMeetEvent({
          eventId: existingEventId,
          scheduledAt,
          attendeeEmails,
        });
        meetSync = { status: rescheduleResult.status, message: rescheduleResult.message };
      }
    }

    const updatedAppointment = await prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        ...(status !== undefined && { status }),
        ...(mode !== undefined && { mode }),
        ...(nextMeetingUrl !== undefined && { meetingUrl: nextMeetingUrl }),
        ...(nextMeetingProvider !== undefined && { meetingProvider: nextMeetingProvider }),
        ...(nextGoogleCalendarEventId !== undefined && {
          googleCalendarEventId: nextGoogleCalendarEventId,
        }),
        ...(interpreterLanguage !== undefined && { interpreterLanguage }),
        ...(scheduledAt !== undefined && { scheduledAt }),
        ...(trimmedReason !== undefined && { cancellationReason: trimmedReason }),
        ...(userRole === 'ADMIN' && clinicalNotes !== undefined && { clinicalNotes }),
      },
    });

    await createChainedAuditLog({
      actorId: userId,
      action:
        status === 'CANCELLED'
          ? AUDIT_ACTIONS.DELETE
          : status !== undefined && status !== appointmentRecord.status
          ? AUDIT_ACTIONS.STATUS_CHANGE
          : AUDIT_ACTIONS.UPDATE,
      entityType: 'Appointment',
      entityId: appointmentId,
      oldValue: {
        status: appointmentRecord.status,
        scheduledAt: appointmentRecord.scheduledAt,
      },
      newValue: {
        status: updatedAppointment.status,
        scheduledAt: updatedAppointment.scheduledAt,
        ...(trimmedReason ? { cancellationReason: trimmedReason } : {}),
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      requestMethod: 'PUT',
      route: '/api/v1/manager/appointments',
    });

    const statusChanged = status !== undefined && status !== appointmentRecord.status;
    if (
      (statusChanged || scheduledAt !== undefined) &&
      typeof prisma.notification?.createMany === 'function'
    ) {
      const recipientIds = Array.from(
        new Set(
          [
            appointmentRecord.patient?.userId ?? appointmentRecord.case.patient?.userId,
            appointmentRecord.doctor?.userId,
          ].filter((id): id is string => Boolean(id && id !== userId))
        )
      );
      if (recipientIds.length > 0) {
        try {
          const eventTitle =
            status === 'CANCELLED'
              ? 'Appointment Cancelled'
              : status === 'RESCHEDULED' || scheduledAt !== undefined
              ? 'Appointment Rescheduled'
              : `Appointment ${updatedAppointment.status.replace(/_/g, ' ')}`;
          const eventBody =
            status === 'CANCELLED'
              ? `Your appointment has been cancelled. Reason: ${trimmedReason}`
              : `Your appointment status is now ${updatedAppointment.status}${
                  scheduledAt ? ` for ${scheduledAt.toISOString()}` : ''
                }.`;
          await prisma.notification.createMany({
            data: recipientIds.map((recipientId) => ({
              userId: recipientId,
              channel: 'IN_APP',
              title: eventTitle,
              body: eventBody,
              triggerEvent:
                status === 'CANCELLED' ? 'APPOINTMENT_CANCELLED' : 'APPOINTMENT_UPDATED',
            })),
          });
        } catch {
          // Non-fatal: notification failure must not break appointment update
        }
      }
    }

    return NextResponse.json({
      success: true,
      appointment: sanitizeManagerAppointment(updatedAppointment),
      meetSync,
    });
  } catch (err) {
    console.error('Failed to reschedule or cancel appointment:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
