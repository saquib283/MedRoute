import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { parseIstDateTimeInputToIso } from '@/lib/validation/booking-helpers';
import {
  TRANSFER_DESTINATION_TYPES,
  TRANSFER_ROUTING_REASONS,
} from '@/lib/constants';
import {
  dispatchTransferNotifications,
  resolveDefaultPickupDestination,
  suggestVehicleForRouting,
  syncTransferBookingToTravelLogistics,
} from '@/lib/services/transfer-sync.service';
import type { TravelLogisticsPayload } from '@/lib/validation/lifecycle-schemas';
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
  hotelBookingId: nullableTrimmedString,
  assignedReceiverId: nullableTrimmedString,
  selfAssign: z.boolean().optional(),
  transferType: z.enum(['AIRPORT_PICKUP', 'AIRPORT_DROP', 'HOSPITAL_TRANSFER', 'HOTEL_TRANSFER']),
  destinationType: z.enum(TRANSFER_DESTINATION_TYPES).nullable().optional(),
  routingReason: z.enum(TRANSFER_ROUTING_REASONS).nullable().optional(),
  isUrgent: z.boolean().optional(),
  scheduledAt: z.string().trim().min(1),
  pickupLocation: z.string().trim().min(1),
  dropLocation: z.string().trim().min(1),
  flightNumber: nullableTrimmedString,
  terminalInfo: nullableTrimmedString,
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
  transferType: z
    .enum(['AIRPORT_PICKUP', 'AIRPORT_DROP', 'HOSPITAL_TRANSFER', 'HOTEL_TRANSFER'])
    .optional(),
  appointmentId: nullableTrimmedString,
  hotelBookingId: nullableTrimmedString,
  assignedReceiverId: nullableTrimmedString,
  selfAssign: z.boolean().optional(),
  redirectToHospital: z.boolean().optional(),
  destinationType: z.enum(TRANSFER_DESTINATION_TYPES).nullable().optional(),
  routingReason: z.enum(TRANSFER_ROUTING_REASONS).nullable().optional(),
  isUrgent: z.boolean().optional(),
  scheduledAt: z.string().trim().min(1).optional(),
  pickupLocation: z.string().trim().min(1).optional(),
  dropLocation: z.string().trim().min(1).optional(),
  flightNumber: nullableTrimmedString,
  terminalInfo: nullableTrimmedString,
  vehicleType: nullableTrimmedString,
  driverName: nullableTrimmedString,
  driverPhone: nullableTrimmedString,
  estimatedCost: z.number().finite().nonnegative().nullable().optional(),
  actualCost: z.number().finite().nonnegative().nullable().optional(),
  passengerCount: z.number().int().positive().optional(),
  specialRequests: nullableTrimmedString,
  notes: nullableTrimmedString,
});

/** Strip passport/attendant fields before returning travelLogistics snapshot in transfer listings */
function projectArrivalSnapshot(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const l = raw as TravelLogisticsPayload;
  return {
    arrivalAirline: l.arrivalAirline ?? null,
    arrivalFlightNo: l.arrivalFlightNo ?? null,
    arrivalAt: l.arrivalAt ?? null,
    arrivalAirport: l.arrivalAirport ?? null,
    airportPickupRequired: l.airportPickupRequired ?? true,
    pickupConfirmed: Boolean(l.pickupConfirmed),
    pickupDestinationPreference: l.pickupDestinationPreference ?? null,
    pickupUrgentRequested: Boolean(l.pickupUrgentRequested),
    pickupRoutingReason: l.pickupRoutingReason ?? null,
    pickupPreferenceNotes: l.pickupPreferenceNotes ?? null,
    wheelchairSsrCode: l.wheelchairSsrCode ?? null,
    companionCount: Array.isArray(l.attendants) ? l.attendants.length : 0,
  };
}

function getWindowBounds(windowParam: string | null, now: Date): { gte?: Date; lt?: Date } | null {
  if (!windowParam || windowParam === 'all') return null;
  const start = new Date(now);
  if (windowParam === 'today') {
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { gte: start, lt: end };
  }
  if (windowParam === '48h') {
    start.setHours(start.getHours() - 2);
    const end = new Date(now.getTime() + 48 * 60 * 60 * 1000);
    return { gte: start, lt: end };
  }
  if (windowParam === '7d') {
    start.setHours(start.getHours() - 2);
    const end = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    return { gte: start, lt: end };
  }
  return null;
}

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
    const windowParam = searchParams.get('window');
    const urgentOnly = searchParams.get('urgent') === 'true';
    const unassignedOnly = searchParams.get('unassigned') === 'true';
    const destinationType = searchParams.get('destinationType');
    const transferType = searchParams.get('transferType');
    const includePendingArrivals = searchParams.get('includePendingArrivals') === '1';

    const scopeCaseFilter =
      userRole === 'MANAGER'
        ? {
            OR: [{ managerId: userId }, { patient: { assignedManagerId: userId } }],
          }
        : undefined;

    const where: Record<string, unknown> = {};
    if (caseId) where.caseId = caseId;
    if (scopeCaseFilter) where.case = scopeCaseFilter;
    if (urgentOnly) {
      where.OR = [{ isUrgent: true }, { destinationType: 'HOSPITAL_DIRECT' }];
    }
    if (unassignedOnly) {
      where.assignedReceiverId = null;
      where.driverName = null;
      where.status = 'SCHEDULED';
    }
    if (destinationType && destinationType !== 'ALL') {
      where.destinationType = destinationType;
    }
    if (transferType && transferType !== 'ALL') {
      where.transferType = transferType;
    }
    const now = new Date();
    const bounds = getWindowBounds(windowParam, now);
    if (bounds) {
      where.scheduledAt = bounds;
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
            hospital: { select: { id: true, name: true, city: true } },
            doctor: { select: { id: true, fullName: true } },
          },
        },
        hotelBooking: {
          select: {
            id: true,
            bookingNo: true,
            status: true,
            checkInDate: true,
            hotel: { select: { id: true, name: true, city: true, address: true } },
          },
        },
        assignedReceiver: {
          select: { id: true, fullName: true, phone: true },
        },
        case: {
          select: {
            id: true,
            status: true,
            isUrgent: true,
            arrivalDate: true,
            travelLogistics: true,
            hospital: { select: { id: true, name: true, city: true } },
            primaryDoctor: { select: { id: true, fullName: true } },
            hotelBookings: {
              where: { status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } },
              select: {
                id: true,
                bookingNo: true,
                status: true,
                checkInDate: true,
                hotel: { select: { id: true, name: true, city: true, address: true } },
              },
              orderBy: { checkInDate: 'asc' },
              take: 3,
            },
            patient: {
              select: {
                user: { select: { fullName: true, phone: true } },
              },
            },
          },
        },
      },
      orderBy: [{ isUrgent: 'desc' }, { scheduledAt: 'asc' }],
    });

    const sanitizedTransfers = transfers.map((tr) => ({
      ...tr,
      case: {
        ...tr.case,
        travelLogistics: projectArrivalSnapshot(tr.case.travelLogistics),
      },
    }));

    let pendingFlightArrivals: Array<Record<string, unknown>> = [];
    if (includePendingArrivals && typeof prisma.case?.findMany === 'function') {
      const candidateCases = await prisma.case.findMany({
        where: {
          status: { not: 'CLOSED' },
          arrivalDate: { not: null },
          ...(scopeCaseFilter ?? {}),
          transferBookings: {
            none: {
              transferType: 'AIRPORT_PICKUP',
              status: { not: 'CANCELLED' },
            },
          },
        },
        select: {
          id: true,
          status: true,
          isUrgent: true,
          arrivalDate: true,
          travelLogistics: true,
          hospital: { select: { id: true, name: true, city: true } },
          primaryDoctor: { select: { id: true, fullName: true } },
          hotelBookings: {
            where: { status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } },
            select: {
              id: true,
              bookingNo: true,
              status: true,
              checkInDate: true,
              hotel: { select: { id: true, name: true, city: true, address: true } },
            },
            orderBy: { checkInDate: 'asc' },
            take: 3,
          },
          patient: {
            select: {
              user: { select: { fullName: true, phone: true } },
            },
          },
        },
        orderBy: { arrivalDate: 'asc' },
        take: 25,
      });

      pendingFlightArrivals = candidateCases
        .map((c) => {
          const snapshot = projectArrivalSnapshot(c.travelLogistics);
          if (snapshot && snapshot.airportPickupRequired === false) return null;
          const suggested = resolveDefaultPickupDestination({
            logistics: (c.travelLogistics ?? null) as TravelLogisticsPayload | null,
            hospital: c.hospital,
            hotelBookings: c.hotelBookings,
            caseIsUrgent: c.isUrgent,
          });
          return {
            caseId: c.id,
            patientName: c.patient.user.fullName,
            patientPhone: c.patient.user.phone,
            arrivalAt: snapshot?.arrivalAt || c.arrivalDate?.toISOString() || null,
            arrivalAirport: snapshot?.arrivalAirport || null,
            arrivalAirline: snapshot?.arrivalAirline || null,
            arrivalFlightNo: snapshot?.arrivalFlightNo || null,
            wheelchairSsrCode: snapshot?.wheelchairSsrCode || null,
            companionCount: snapshot?.companionCount ?? 0,
            pickupPreferenceNotes: snapshot?.pickupPreferenceNotes || null,
            caseIsUrgent: c.isUrgent,
            hospital: c.hospital,
            primaryDoctor: c.primaryDoctor,
            hotelBookings: c.hotelBookings,
            suggestedDestination: suggested,
          };
        })
        .filter((row): row is NonNullable<typeof row> => Boolean(row));
    }

    let caseOptions: Array<Record<string, unknown>> = [];
    if (includePendingArrivals && typeof prisma.case?.findMany === 'function') {
      const openCases = await prisma.case.findMany({
        where: {
          status: { not: 'CLOSED' },
          ...(scopeCaseFilter ?? {}),
        },
        select: {
          id: true,
          status: true,
          hospital: { select: { id: true, name: true, city: true } },
          hotelBookings: {
            where: { status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } },
            select: {
              id: true,
              bookingNo: true,
              status: true,
              checkInDate: true,
              hotel: { select: { id: true, name: true, city: true, address: true } },
            },
            orderBy: { checkInDate: 'asc' },
            take: 3,
          },
          patient: { select: { user: { select: { fullName: true } } } },
        },
        orderBy: { lastUpdatedAt: 'desc' },
        take: 100,
      });
      caseOptions = openCases;
    }

    return apiSuccess({
      transfers: sanitizedTransfers,
      pendingFlightArrivals,
      caseOptions,
      currentUserId: userId,
    });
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
        hospitalId: true,
        isUrgent: true,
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

    if (parsed.data.hotelBookingId) {
      const booking = await prisma.hotelBooking.findUnique({
        where: { id: parsed.data.hotelBookingId },
        select: { id: true, caseId: true },
      });
      if (!booking || booking.caseId !== caseId) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          'Selected stay booking does not belong to this case',
          400
        );
      }
    }

    const resolvedReceiverId: string | null = parsed.data.selfAssign
      ? userId
      : parsed.data.assignedReceiverId ?? null;
    let receiverInfo: { id: string; fullName: string; phone: string | null } | null = null;
    if (resolvedReceiverId) {
      const receiverUser = await prisma.user.findUnique({
        where: { id: resolvedReceiverId },
        select: { id: true, fullName: true, phone: true, role: true, isActive: true },
      });
      if (
        !receiverUser ||
        !receiverUser.isActive ||
        (receiverUser.role !== 'MANAGER' && receiverUser.role !== 'ADMIN')
      ) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          'Assigned receiver must be an active coordinator or administrator',
          400
        );
      }
      receiverInfo = {
        id: receiverUser.id,
        fullName: receiverUser.fullName,
        phone: receiverUser.phone,
      };
    }

    const isUrgent = Boolean(parsed.data.isUrgent);
    const resolvedDestinationType =
      parsed.data.destinationType ??
      (parsed.data.transferType === 'AIRPORT_DROP'
        ? 'AIRPORT'
        : parsed.data.transferType === 'HOSPITAL_TRANSFER'
        ? 'HOSPITAL_DIRECT'
        : parsed.data.transferType === 'HOTEL_TRANSFER'
        ? 'HOTEL'
        : parsed.data.hotelBookingId
        ? 'HOTEL'
        : null);
    const resolvedVehicleType = suggestVehicleForRouting({
      isUrgent,
      routingReason: parsed.data.routingReason ?? null,
      currentVehicleType: parsed.data.vehicleType ?? null,
    });

    const transfer = await prisma.transferBooking.create({
      data: {
        caseId: parsed.data.caseId,
        appointmentId: parsed.data.appointmentId ?? null,
        hotelBookingId: parsed.data.hotelBookingId ?? null,
        assignedReceiverId: resolvedReceiverId,
        transferType: parsed.data.transferType,
        destinationType: resolvedDestinationType,
        routingReason: parsed.data.routingReason ?? null,
        isUrgent,
        scheduledAt: scheduledDate,
        pickupLocation: parsed.data.pickupLocation,
        dropLocation: parsed.data.dropLocation,
        flightNumber: parsed.data.flightNumber ?? null,
        terminalInfo: parsed.data.terminalInfo ?? null,
        vehicleType: resolvedVehicleType,
        driverName: parsed.data.driverName ?? null,
        driverPhone: parsed.data.driverPhone ?? null,
        estimatedCost: parsed.data.estimatedCost ?? null,
        passengerCount: parsed.data.passengerCount,
        specialRequests: parsed.data.specialRequests ?? null,
        notes: parsed.data.notes ?? null,
      },
      include: {
        assignedReceiver: { select: { id: true, fullName: true, phone: true } },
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
        destinationType: transfer.destinationType,
        isUrgent: transfer.isUrgent,
        assignedReceiverId: transfer.assignedReceiverId,
        status: transfer.status,
        scheduledAt: scheduledDate.toISOString(),
        passengerCount: transfer.passengerCount,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/manager/transfers',
    });

    try {
      await syncTransferBookingToTravelLogistics({
        transfer,
        receiver: receiverInfo,
      });
    } catch (syncErr) {
      console.warn('[TransferBooking -> TravelLogistics Sync Error]', syncErr);
    }

    await dispatchTransferNotifications({
      event: 'CREATED',
      actorUserId: userId,
      caseId: transfer.caseId,
      transferType: transfer.transferType,
      destinationType: transfer.destinationType,
      pickupLocation: transfer.pickupLocation,
      dropLocation: transfer.dropLocation,
      flightNumber: transfer.flightNumber,
      isUrgent: transfer.isUrgent,
      receiverName: receiverInfo?.fullName ?? null,
      driverName: transfer.driverName,
      status: transfer.status,
      hotelBookingId: transfer.hotelBookingId,
    });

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
        assignedReceiver: { select: { id: true, fullName: true, phone: true } },
        case: {
          select: {
            id: true,
            status: true,
            managerId: true,
            hospital: { select: { id: true, name: true, city: true } },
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
      if (parsed.data.status === 'IN_PROGRESS' && !existing.pickedUpAt) {
        updateData.pickedUpAt = new Date();
      }
      if (parsed.data.status === 'COMPLETED') {
        updateData.completedAt = existing.completedAt ?? new Date();
      } else if (existing.status === 'COMPLETED') {
        updateData.completedAt = null;
      }
    }

    if (parsed.data.transferType !== undefined) updateData.transferType = parsed.data.transferType;
    if (parsed.data.pickupLocation !== undefined) {
      updateData.pickupLocation = parsed.data.pickupLocation;
    }
    if (parsed.data.dropLocation !== undefined) {
      updateData.dropLocation = parsed.data.dropLocation;
    }
    if (parsed.data.scheduledAt !== undefined) {
      const isoScheduled = parseIstDateTimeInputToIso(parsed.data.scheduledAt);
      const parsedDate = isoScheduled ? new Date(isoScheduled) : new Date(NaN);
      if (Number.isNaN(parsedDate.getTime())) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid scheduledAt date', 400);
      }
      updateData.scheduledAt = parsedDate;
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

    if (parsed.data.hotelBookingId !== undefined) {
      if (parsed.data.hotelBookingId) {
        const booking = await prisma.hotelBooking.findUnique({
          where: { id: parsed.data.hotelBookingId },
          select: { id: true, caseId: true },
        });
        if (!booking || booking.caseId !== existing.case.id) {
          return apiError(
            ERROR_CODES.BAD_REQUEST,
            'Selected stay booking does not belong to this case',
            400
          );
        }
      }
      updateData.hotelBookingId = parsed.data.hotelBookingId;
    }

    let receiverInfo = existing.assignedReceiver;
    if (parsed.data.selfAssign === true || parsed.data.assignedReceiverId !== undefined) {
      const targetReceiverId =
        parsed.data.selfAssign === true ? userId : parsed.data.assignedReceiverId ?? null;
      if (targetReceiverId) {
        const receiverUser = await prisma.user.findUnique({
          where: { id: targetReceiverId },
          select: { id: true, fullName: true, phone: true, role: true, isActive: true },
        });
        if (
          !receiverUser ||
          !receiverUser.isActive ||
          (receiverUser.role !== 'MANAGER' && receiverUser.role !== 'ADMIN')
        ) {
          return apiError(
            ERROR_CODES.BAD_REQUEST,
            'Assigned receiver must be an active coordinator or administrator',
            400
          );
        }
        updateData.assignedReceiverId = receiverUser.id;
        receiverInfo = {
          id: receiverUser.id,
          fullName: receiverUser.fullName,
          phone: receiverUser.phone,
        };
      } else {
        updateData.assignedReceiverId = null;
        receiverInfo = null;
      }
    }

    // 1-click redirect shortcut: Guest House / Hotel -> Direct to Hospital / Doctor
    if (parsed.data.redirectToHospital === true) {
      if (!existing.case.hospital?.name) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          'Assign a hospital to this case before redirecting directly to the hospital',
          400
        );
      }
      const hospitalLabel = `${existing.case.hospital.name}${
        existing.case.hospital.city ? ` (${existing.case.hospital.city})` : ''
      }`;
      updateData.destinationType = 'HOSPITAL_DIRECT';
      if (parsed.data.dropLocation === undefined) {
        updateData.dropLocation = hospitalLabel;
      }
      updateData.hotelBookingId = null;
      const nextUrgent = parsed.data.isUrgent ?? existing.isUrgent;
      updateData.isUrgent = nextUrgent;
      updateData.routingReason =
        parsed.data.routingReason ??
        (nextUrgent ? 'CLINICAL_URGENCY' : 'COORDINATOR_DECISION');
      if (parsed.data.vehicleType === undefined) {
        const suggested = suggestVehicleForRouting({
          isUrgent: nextUrgent,
          routingReason: updateData.routingReason as string,
          currentVehicleType: existing.vehicleType,
        });
        if (suggested) updateData.vehicleType = suggested;
      }
    } else {
      if (parsed.data.destinationType !== undefined) {
        updateData.destinationType = parsed.data.destinationType;
      }
      if (parsed.data.routingReason !== undefined) {
        updateData.routingReason = parsed.data.routingReason;
      }
      if (parsed.data.isUrgent !== undefined) {
        updateData.isUrgent = parsed.data.isUrgent;
      }
      const nextUrgent = parsed.data.isUrgent ?? existing.isUrgent;
      const nextRoutingReason = parsed.data.routingReason ?? existing.routingReason;
      const urgencyOrReasonChanged =
        (parsed.data.isUrgent !== undefined && parsed.data.isUrgent !== existing.isUrgent) ||
        (parsed.data.routingReason !== undefined &&
          parsed.data.routingReason !== existing.routingReason);
      if (urgencyOrReasonChanged && parsed.data.vehicleType === undefined) {
        const suggested = suggestVehicleForRouting({
          isUrgent: nextUrgent,
          routingReason: nextRoutingReason,
          currentVehicleType: existing.vehicleType,
        });
        if (suggested) updateData.vehicleType = suggested;
      }
    }

    if (parsed.data.flightNumber !== undefined) updateData.flightNumber = parsed.data.flightNumber;
    if (parsed.data.terminalInfo !== undefined) updateData.terminalInfo = parsed.data.terminalInfo;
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
      include: {
        assignedReceiver: { select: { id: true, fullName: true, phone: true } },
      },
    });

    const redirectedToHospital =
      updated.destinationType === 'HOSPITAL_DIRECT' &&
      existing.destinationType !== 'HOSPITAL_DIRECT';

    await createAuditLog({
      actorId: userId,
      action: AUDIT_ACTIONS.UPDATE,
      entityType: 'TransferBooking',
      entityId: updated.id,
      oldValue: {
        status: existing.status,
        destinationType: existing.destinationType,
        dropLocation: existing.dropLocation,
        assignedReceiverId: existing.assignedReceiverId,
        isUrgent: existing.isUrgent,
        completedAt: existing.completedAt,
      },
      newValue: {
        status: updated.status,
        destinationType: updated.destinationType,
        dropLocation: updated.dropLocation,
        assignedReceiverId: updated.assignedReceiverId,
        isUrgent: updated.isUrgent,
        completedAt: updated.completedAt,
        driverAssigned: Boolean(updated.driverName),
        ...(redirectedToHospital ? { redirectedToHospital: true } : {}),
        ...(parsed.data.actualCost !== undefined ? { actualCostUpdated: true } : {}),
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/manager/transfers',
    });

    try {
      await syncTransferBookingToTravelLogistics({
        transfer: updated,
        receiver: receiverInfo,
        flightNumberExplicitlySet: parsed.data.flightNumber !== undefined,
        specialRequestsExplicitlySet: parsed.data.specialRequests !== undefined,
      });
    } catch (syncErr) {
      console.warn('[TransferBooking Update -> TravelLogistics Sync Error]', syncErr);
    }

    const statusChanged =
      parsed.data.status !== undefined && parsed.data.status !== existing.status;
    const driverChanged =
      (parsed.data.driverName !== undefined && parsed.data.driverName !== existing.driverName) ||
      (parsed.data.driverPhone !== undefined && parsed.data.driverPhone !== existing.driverPhone) ||
      updated.assignedReceiverId !== existing.assignedReceiverId;

    const notificationEvent = redirectedToHospital
      ? 'REDIRECTED_TO_HOSPITAL'
      : statusChanged && updated.status === 'IN_PROGRESS'
      ? 'EN_ROUTE'
      : statusChanged && updated.status === 'COMPLETED'
      ? 'COMPLETED'
      : 'UPDATED';

    await dispatchTransferNotifications({
      event: notificationEvent,
      actorUserId: userId,
      caseId: updated.caseId,
      transferType: updated.transferType,
      destinationType: updated.destinationType,
      pickupLocation: updated.pickupLocation,
      dropLocation: updated.dropLocation,
      flightNumber: updated.flightNumber,
      isUrgent: updated.isUrgent,
      receiverName: receiverInfo?.fullName ?? null,
      driverName: updated.driverName,
      status: updated.status,
      hotelBookingId: updated.hotelBookingId,
      previousHotelBookingId:
        existing.hotelBookingId && existing.hotelBookingId !== updated.hotelBookingId
          ? existing.hotelBookingId
          : null,
      notifyDriverOrStatusChange: statusChanged || driverChanged,
    });

    return apiSuccess({ transfer: updated });
  } catch (err) {
    console.error('Failed to update transfer:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Internal Server Error', 500);
  }
}
