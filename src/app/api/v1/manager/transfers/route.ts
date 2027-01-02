import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { parseIstDateTimeInputToIso } from '@/lib/validation/booking-helpers';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

const nullableTrimmedString = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val.length === 0) return null;
    return val;
  });

const ALLOWED_TRANSFER_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  SCHEDULED: new Set(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']),
  IN_PROGRESS: new Set(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']),
  COMPLETED: new Set(['COMPLETED', 'IN_PROGRESS', 'SCHEDULED']),
  CANCELLED: new Set(['CANCELLED']),
};

const createTransferSchema = z.object({
  caseId: z.string().trim().min(1),
  appointmentId: nullableTrimmedString,
  transferType: z.enum(['AIRPORT_PICKUP', 'AIRPORT_DROP', 'HOSPITAL_TRANSFER', 'HOTEL_TRANSFER']),
  scheduledAt: z.string().trim().min(1),
  pickupLocation: z.string().trim().min(1),
  dropLocation: z.string().trim().min(1),
  vehicleType: nullableTrimmedString,
  driverName: nullableTrimmedString,
  driverPhone: nullableTrimmedString,
  estimatedCost: z.number().finite().nonnegative().nullable().optional(),
  passengerCount: z.number().int().positive().default(1),
  specialRequests: nullableTrimmedString,
  notes: nullableTrimmedString,
});

const updateTransferSchema = z.object({
  status: z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  appointmentId: nullableTrimmedString,
  vehicleType: nullableTrimmedString,
  driverName: nullableTrimmedString,
  driverPhone: nullableTrimmedString,
  estimatedCost: z.number().finite().nonnegative().nullable().optional(),
  actualCost: z.number().finite().nonnegative().nullable().optional(),
  passengerCount: z.number().int().positive().optional(),
  specialRequests: nullableTrimmedString,
  notes: nullableTrimmedString,
});

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Unauthorized', 403);
    }

    const { searchParams } = new URL(request.url);
    const caseId = searchParams.get('caseId');

    const where: Record<string, unknown> = {};
    if (caseId) where.caseId = caseId;
    if (userRole === 'MANAGER') {
      where.case = {
        OR: [
          { managerId: userId },
          { patient: { assignedManagerId: userId } },
        ],
      };
    }

    const transfers = await prisma.transferBooking.findMany({
      where,
      include: {
        appointment: {
          select: {
            id: true,
            appointmentType: true,
            scheduledAt: true,
            status: true,
            hospital: { select: { name: true } },
            doctor: { select: { fullName: true } },
          },
        },
        case: {
          select: {
            id: true,
            patient: {
              select: {
                user: { select: { fullName: true } },
              },
            },
          },
        },
      },
      orderBy: { scheduledAt: 'asc' },
    });

    return apiSuccess({ transfers });
  } catch (err) {
    console.error('Failed to load transfers:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Internal Server Error', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Unauthorized', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const parsed = createTransferSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.VALIDATION_ERROR,
        'Validation error',
        400,
        parsed.error.issues
      );
    }

    const isoScheduled = parseIstDateTimeInputToIso(parsed.data.scheduledAt);
    const scheduledDate = isoScheduled ? new Date(isoScheduled) : new Date(NaN);
    if (Number.isNaN(scheduledDate.getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid scheduledAt date', 400);
    }

    const { caseId } = parsed.data;
    const caseRecord = await prisma.case.findUnique({
      where: { id: caseId },
      select: {
        id: true,
        status: true,
        managerId: true,
        patient: {
          select: {
            userId: true,
            assignedManagerId: true,
          },
        },
      },
    });
    if (!caseRecord) return apiError(ERROR_CODES.NOT_FOUND, 'Case not found', 404);
    if (
      userRole === 'MANAGER' &&
      caseRecord.managerId !== userId &&
      caseRecord.patient?.assignedManagerId !== userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Not authorized', 403);
    }
    if (caseRecord.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.CASE_ALREADY_CLOSED,
        'Cannot book transfer for a closed case',
        400
      );
    }

    if (parsed.data.appointmentId) {
      const appt = await prisma.appointment.findUnique({
        where: { id: parsed.data.appointmentId },
        select: { id: true, caseId: true },
      });
      if (!appt || appt.caseId !== caseId) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          'Selected appointment does not belong to this case',
          400
        );
      }
    }

    const transfer = await prisma.transferBooking.create({
      data: {
        caseId: parsed.data.caseId,
        appointmentId: parsed.data.appointmentId ?? null,
        transferType: parsed.data.transferType,
        scheduledAt: scheduledDate,
        pickupLocation: parsed.data.pickupLocation,
        dropLocation: parsed.data.dropLocation,
        vehicleType: parsed.data.vehicleType ?? null,
        driverName: parsed.data.driverName ?? null,
        driverPhone: parsed.data.driverPhone ?? null,
        estimatedCost: parsed.data.estimatedCost ?? null,
        passengerCount: parsed.data.passengerCount,
        specialRequests: parsed.data.specialRequests ?? null,
        notes: parsed.data.notes ?? null,
      },
    });

    await createAuditLog({
      actorId: userId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'TransferBooking',
      entityId: transfer.id,
      newValue: {
        caseId: transfer.caseId,
        transferType: transfer.transferType,
        status: transfer.status,
        scheduledAt: scheduledDate.toISOString(),
        passengerCount: transfer.passengerCount,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/manager/transfers',
    });

    // Sync AIRPORT_PICKUP bookings back to Case.travelLogistics & ARRANGE_LOGISTICS step
    if (transfer.transferType === 'AIRPORT_PICKUP' && transfer.status !== 'CANCELLED') {
      try {
        const currentCase = await prisma.case.findUnique({
          where: { id: transfer.caseId },
          select: { travelLogistics: true, arrivalDate: true },
        });
        const existingLogistics =
          currentCase?.travelLogistics &&
          typeof currentCase.travelLogistics === 'object' &&
          !Array.isArray(currentCase.travelLogistics)
            ? (currentCase.travelLogistics as Record<string, unknown>)
            : {};
        const driverNoteParts = [
          transfer.driverName ? `Driver: ${transfer.driverName}` : null,
          transfer.driverPhone ? `(${transfer.driverPhone})` : null,
          transfer.vehicleType ? `· ${transfer.vehicleType}` : null,
        ].filter(Boolean);
        const mergedLogistics = {
          ...existingLogistics,
          airportPickupRequired: true,
          pickupConfirmed: true,
          ...(driverNoteParts.length > 0 && !existingLogistics.pickupDriverNotes
            ? { pickupDriverNotes: driverNoteParts.join(' ') }
            : {}),
          updatedAt: new Date().toISOString(),
        };
        await prisma.case.update({
          where: { id: transfer.caseId },
          data: {
            travelLogistics: mergedLogistics as Prisma.InputJsonValue,
            ...(!currentCase?.arrivalDate ? { arrivalDate: scheduledDate } : {}),
          },
        });
        if (typeof prisma.clinicalStep?.updateMany === 'function') {
          await prisma.clinicalStep.updateMany({
            where: {
              caseId: transfer.caseId,
              actionType: 'ARRANGE_LOGISTICS',
              status: { not: 'COMPLETED' },
            },
            data: { status: 'COMPLETED', completedAt: new Date() },
          });
        }
      } catch (syncErr) {
        console.warn('[TransferBooking -> TravelLogistics Sync Error]', syncErr);
      }
    }

    if (
      caseRecord.patient?.userId &&
      caseRecord.patient.userId !== userId &&
      typeof prisma.notification?.createMany === 'function'
    ) {
      try {
        await prisma.notification.createMany({
          data: [
            {
              userId: caseRecord.patient.userId,
              channel: 'IN_APP',
              title: 'Ground Transfer Scheduled',
              body: `Your ${transfer.transferType.replace(/_/g, ' ').toLowerCase()} from ${transfer.pickupLocation} to ${transfer.dropLocation} has been scheduled.`,
              triggerEvent: 'TRANSFER_SCHEDULED',
            },
          ],
        });
      } catch (notifyErr) {
        console.warn('[Transfer Create Notification Error]', notifyErr);
      }
    }

    return apiSuccess({ transfer }, undefined, 201);
  } catch (err) {
    console.error('Failed to create transfer:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Internal Server Error', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Unauthorized', 403);
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id')?.trim();
    if (!id) return apiError(ERROR_CODES.BAD_REQUEST, 'Transfer ID required', 400);

    const existing = await prisma.transferBooking.findUnique({
      where: { id },
      include: {
        case: {
          select: {
            id: true,
            status: true,
            managerId: true,
            patient: { select: { userId: true, assignedManagerId: true } },
          },
        },
      },
    });
    if (!existing) return apiError(ERROR_CODES.NOT_FOUND, 'Transfer not found', 404);
    if (
      userRole === 'MANAGER' &&
      existing.case.managerId !== userId &&
      existing.case.patient?.assignedManagerId !== userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Forbidden', 403);
    }
    if (existing.case.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.CASE_ALREADY_CLOSED,
        'Cannot update transfer on a closed case',
        400
      );
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const parsed = updateTransferSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.VALIDATION_ERROR,
        'Validation error',
        400,
        parsed.error.issues
      );
    }

    const updateData: Record<string, unknown> = {};
    if (parsed.data.status !== undefined) {
      const allowedNext = ALLOWED_TRANSFER_TRANSITIONS[existing.status];
      if (allowedNext && !allowedNext.has(parsed.data.status)) {
        return apiError(
          ERROR_CODES.INVALID_STATUS_TRANSITION,
          `Cannot transition transfer from ${existing.status} to ${parsed.data.status}`,
          400
        );
      }
      updateData.status = parsed.data.status;
      if (parsed.data.status === 'COMPLETED') {
        updateData.completedAt = existing.completedAt ?? new Date();
      } else if (existing.status === 'COMPLETED') {
        updateData.completedAt = null;
      }
    }
    if (parsed.data.appointmentId !== undefined) {
      if (parsed.data.appointmentId) {
        const appt = await prisma.appointment.findUnique({
          where: { id: parsed.data.appointmentId },
          select: { id: true, caseId: true },
        });
        if (!appt || appt.caseId !== existing.case.id) {
          return apiError(
            ERROR_CODES.BAD_REQUEST,
            'Selected appointment does not belong to this case',
            400
          );
        }
      }
      updateData.appointmentId = parsed.data.appointmentId;
    }
    if (parsed.data.vehicleType !== undefined) updateData.vehicleType = parsed.data.vehicleType;
    if (parsed.data.driverName !== undefined) updateData.driverName = parsed.data.driverName;
    if (parsed.data.driverPhone !== undefined) updateData.driverPhone = parsed.data.driverPhone;
    if (parsed.data.estimatedCost !== undefined) updateData.estimatedCost = parsed.data.estimatedCost;
    if (parsed.data.actualCost !== undefined) updateData.actualCost = parsed.data.actualCost;
    if (parsed.data.passengerCount !== undefined) updateData.passengerCount = parsed.data.passengerCount;
    if (parsed.data.specialRequests !== undefined) updateData.specialRequests = parsed.data.specialRequests;
    if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes;

    const updated = await prisma.transferBooking.update({
      where: { id },
      data: updateData,
    });

    await createAuditLog({
      actorId: userId,
      action: AUDIT_ACTIONS.UPDATE,
      entityType: 'TransferBooking',
      entityId: updated.id,
      oldValue: {
        status: existing.status,
        completedAt: existing.completedAt,
      },
      newValue: {
        status: updated.status,
        completedAt: updated.completedAt,
        driverAssigned: Boolean(updated.driverName),
        ...(parsed.data.actualCost !== undefined ? { actualCostUpdated: true } : {}),
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/manager/transfers',
    });

    if (
      existing.case.patient?.userId &&
      existing.case.patient.userId !== userId &&
      typeof prisma.notification?.createMany === 'function'
    ) {
      const statusChanged = parsed.data.status !== undefined && parsed.data.status !== existing.status;
      const driverChanged =
        (parsed.data.driverName !== undefined && parsed.data.driverName !== existing.driverName) ||
        (parsed.data.driverPhone !== undefined && parsed.data.driverPhone !== existing.driverPhone);
      if (statusChanged || driverChanged) {
        try {
          await prisma.notification.createMany({
            data: [
              {
                userId: existing.case.patient.userId,
                channel: 'IN_APP',
                title: 'Ground Transfer Updated',
                body: `Your ${updated.transferType.replace(/_/g, ' ').toLowerCase()} is now ${updated.status.replace(/_/g, ' ').toLowerCase()}${updated.driverName ? ` (Driver: ${updated.driverName})` : ''}.`,
                triggerEvent: 'TRANSFER_UPDATED',
              },
            ],
          });
        } catch (notifyErr) {
          console.warn('[Transfer Update Notification Error]', notifyErr);
        }
      }
    }

    return apiSuccess({ transfer: updated });
  } catch (err) {
    console.error('Failed to update transfer:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Internal Server Error', 500);
  }
}
