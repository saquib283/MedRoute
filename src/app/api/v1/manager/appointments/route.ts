import { NextRequest, NextResponse } from 'next/server';
import { AppointmentMode, AppointmentStatus, AppointmentType } from '@prisma/client';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import {
  isDoctorAvailableOnDate,
  isSafeHttpUrl,
  isValidAppointmentTransition,
} from '@/lib/validation/booking-helpers';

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
  interpreterLanguage: optionalInterpreterLanguageSchema,
  scheduledAt: z
    .string()
    .transform((val) => new Date(val))
    .refine((d) => !isNaN(d.getTime()), 'Invalid date')
    .optional(),
  cancellationReason: z.string().optional(),
  clinicalNotes: z.string().max(10000).optional(),
});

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

      return NextResponse.json({ hospitals, doctors, patients });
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

    return NextResponse.json({ appointments });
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

    const body = await request.json();
    const parsed = createAppointmentSchema.safeParse(body);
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
      include: { patient: { select: { assignedManagerId: true, userId: true } } },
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
        select: { id: true, hospitalId: true, isActive: true, availableDays: true, userId: true },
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

      const created = await tx.appointment.create({
        data: {
          caseId,
          patientId,
          hospitalId,
          doctorId,
          appointmentType,
          mode: mode ?? AppointmentMode.IN_PERSON,
          meetingUrl: meetingUrl ?? null,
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

    const appointment = txResult.created!;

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
            body: `A ${appointmentType.replace(/_/g, ' ').toLowerCase()} has been scheduled for ${scheduledAt.toISOString()}.`,
            triggerEvent: 'APPOINTMENT_BOOKED',
          })),
        });
      } catch {
        // Non-fatal: notification error must not fail booking
      }
    }

    return NextResponse.json({ success: true, appointment });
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

    const body = await request.json();
    const parsed = updateAppointmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid parameters', details: parsed.error.issues }, { status: 400 });
    }

    const {
      appointmentId,
      status,
      mode,
      meetingUrl,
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
        patient: { select: { userId: true } },
        doctor: { select: { userId: true, availableDays: true } },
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

    const updatedAppointment = await prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        ...(status !== undefined && { status }),
        ...(mode !== undefined && { mode }),
        ...(meetingUrl !== undefined && { meetingUrl }),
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

    return NextResponse.json({ success: true, appointment: updatedAppointment });
  } catch (err) {
    console.error('Failed to reschedule or cancel appointment:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
