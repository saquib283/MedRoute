/**
 * Afzal Healthcare — Accommodation Hotel Bookings & Revenue API
 * GET /api/v1/accommodations/bookings — Fetch bookings & partner commission revenue cut summary
 * POST /api/v1/accommodations/bookings — Create hotel booking & calculate commission earnings
 */

import crypto from 'crypto';
import { NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { calculateHotelStayNights } from '@/lib/validation/booking-helpers';
import { getActiveCommissionRule } from '@/lib/finance/commission-engine';
import {
  sanitizeBookingForViewer,
  updateHotelBooking,
} from '@/lib/services/accommodations.service';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser.role === 'DOCTOR' || authUser.role === 'HOTEL' || authUser.role === 'HOSPITAL') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        authUser.role === 'HOTEL'
          ? 'Partner hotels must access bookings via /api/v1/hotel/bookings'
          : authUser.role === 'HOSPITAL'
            ? 'Partner hospitals cannot access patient hotel bookings'
            : 'Doctors cannot access hotel bookings',
        403
      );
    }

    const where: Prisma.HotelBookingWhereInput = {};

    if (authUser.role === 'PATIENT') {
      const patient = await prisma.patient.findUnique({
        where: { userId: authUser.userId },
      });
      if (!patient) return apiError(ERROR_CODES.NOT_FOUND, 'Patient profile not found', 404);
      where.patientId = patient.id;
    } else if (authUser.role === 'MANAGER') {
      where.OR = [
        { patient: { assignedManagerId: authUser.userId } },
        { case: { managerId: authUser.userId } },
      ];
    }

    const bookings = await prisma.hotelBooking.findMany({
      where,
      include: {
        hotel: true,
        case: {
          select: {
            id: true,
            status: true,
          },
        },
        formCRegistrations: {
          select: {
            id: true,
            status: true,
            deadline: true,
            submittedAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
        patient: {
          select: {
            id: true,
            nationality: true,
            user: { select: { fullName: true, email: true, phone: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (authUser.role === 'PATIENT') {
      const sanitized = bookings.map((b) =>
        sanitizeBookingForViewer(b as unknown as Record<string, unknown>, authUser.role)
      );
      return apiSuccess({ bookings: sanitized });
    }

    // Calculate revenue metrics (excluding cancelled bookings); commission fees are ADMIN-only
    let totalGrossRevenue = 0;
    let totalCommissionEarned = 0;

    bookings.forEach((b) => {
      if (b.status !== 'CANCELLED') {
        totalGrossRevenue += Number(b.totalAmountUsd);
        totalCommissionEarned += Number(b.commissionAmountUsd);
      }
    });

    const sanitizedBookings = bookings.map((b) =>
      sanitizeBookingForViewer(b as unknown as Record<string, unknown>, authUser.role)
    );

    return apiSuccess({
      bookings: sanitizedBookings,
      metrics: {
        totalBookings: bookings.length,
        totalGrossRevenue,
        ...(authUser.role === 'ADMIN' ? { totalCommissionEarned } : {}),
      },
    });
  } catch (err) {
    console.error('[Hotel Bookings GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch hotel bookings', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (
      authUser.role !== 'PATIENT' &&
      authUser.role !== 'MANAGER' &&
      authUser.role !== 'ADMIN'
    ) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Only patients, managers, or admins can create hotel bookings',
        403
      );
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const {
      hotelId,
      checkInDate,
      checkOutDate,
      roomType,
      numGuests,
      specialRequests,
      caseId,
      patientId: bodyPatientId,
    } = parsedBody.data;

    if (
      typeof hotelId !== 'string' || !hotelId.trim() ||
      typeof checkInDate !== 'string' || !checkInDate.trim() ||
      typeof checkOutDate !== 'string' || !checkOutDate.trim()
    ) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'hotelId, checkInDate, and checkOutDate are required', 400);
    }

    const cleanRoomType = typeof roomType === 'string' && roomType.trim() ? roomType.trim() : undefined;
    const cleanSpecialRequests = typeof specialRequests === 'string' ? specialRequests : '';
    const cleanCaseId = typeof caseId === 'string' && caseId.trim() ? caseId.trim() : undefined;

    // Verify optional case ownership
    let caseRecord: {
      id: string;
      status: string;
      patientId: string;
      managerId: string | null;
    } | null = null;
    if (cleanCaseId) {
      caseRecord = await prisma.case.findUnique({
        where: { id: cleanCaseId },
        select: { id: true, status: true, patientId: true, managerId: true },
      });
      if (!caseRecord) {
        return apiError(ERROR_CODES.FORBIDDEN, 'Invalid case for patient', 403);
      }
      if (caseRecord.status === 'CLOSED') {
        return apiError(
          ERROR_CODES.CASE_ALREADY_CLOSED,
          'Cannot create hotel bookings for a closed case',
          400
        );
      }
    }

    // Find Patient (derive from caseRecord when ADMIN/MANAGER passes caseId without patientId)
    let patient;
    if (authUser.role === 'MANAGER' || authUser.role === 'ADMIN') {
      const targetPatientId =
        typeof bodyPatientId === 'string' && bodyPatientId.trim()
          ? bodyPatientId.trim()
          : caseRecord?.patientId || '';
      if (!targetPatientId) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          'patientId or caseId is required when booking on behalf of a patient',
          400
        );
      }
      patient = await prisma.patient.findUnique({ where: { id: targetPatientId } });
      if (!patient) {
        return apiError(ERROR_CODES.NOT_FOUND, 'Patient profile not found', 404);
      }
      if (
        authUser.role === 'MANAGER' &&
        patient.assignedManagerId !== authUser.userId &&
        caseRecord?.managerId !== authUser.userId
      ) {
        return apiError(ERROR_CODES.FORBIDDEN, 'Patient is not assigned to you', 403);
      }
    } else {
      patient = await prisma.patient.findUnique({
        where: { userId: authUser.userId },
      });
    }
    if (!patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient profile required for hotel booking', 404);
    }

    if (caseRecord && caseRecord.patientId !== patient.id) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Invalid case for patient', 403);
    }

    // Find Hotel & ensure active
    const hotel = await prisma.hotel.findUnique({
      where: { id: hotelId },
    });
    if (!hotel) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Partner hotel not found', 404);
    }
    if (!hotel.isActive) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Partner hotel is currently inactive', 400);
    }

    // Validate dates & calculate stay nights
    let start: Date;
    let end: Date;
    let numNights: number;
    try {
      const stay = calculateHotelStayNights(checkInDate, checkOutDate);
      start = stay.start;
      end = stay.end;
      numNights = stay.numNights;
    } catch (dateErr) {
      const message =
        dateErr instanceof Error ? dateErr.message : 'Invalid check-in or check-out date';
      return apiError(ERROR_CODES.BAD_REQUEST, message, 400);
    }

    // Validate guest count
    const parsedGuests = Number(numGuests ?? 2);
    if (!Number.isInteger(parsedGuests) || parsedGuests < 1 || parsedGuests > 10) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Number of guests must be between 1 and 10', 400);
    }

    // Prevent duplicate active overlapping stay for the same patient + hotel
    if (typeof prisma.hotelBooking?.findFirst === 'function') {
      const overlapping = await prisma.hotelBooking.findFirst({
        where: {
          patientId: patient.id,
          hotelId: hotel.id,
          status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
          checkInDate: { lt: end },
          checkOutDate: { gt: start },
        },
        select: { id: true, bookingNo: true },
      });
      if (overlapping) {
        return apiError(
          ERROR_CODES.CONFLICT,
          `An active reservation (${overlapping.bookingNo}) already overlaps these dates at ${hotel.name}`,
          409
        );
      }
    }

    // Calculate Price & lock rate snapshot ($ USD)
    const nightlyRateUsd = round2(Number(hotel.nightlyRateUsd));
    const totalAmountUsd = round2(nightlyRateUsd * numNights);
    const hasHotelCommission =
      hotel.commissionPercent !== null &&
      hotel.commissionPercent !== undefined &&
      Number.isFinite(Number(hotel.commissionPercent));
    let resolvedCommissionPercent = hasHotelCommission ? Number(hotel.commissionPercent) : 15;

    if (typeof prisma.commissionRule?.findFirst === 'function') {
      const now = new Date();
      const specificRule = await prisma.commissionRule.findFirst({
        where: {
          category: 'HOTEL_ACCOMMODATION',
          partnerId: hotel.id,
          isActive: true,
          AND: [
            { OR: [{ startDate: null }, { startDate: { lte: now } }] },
            { OR: [{ endDate: null }, { endDate: { gte: now } }] },
          ],
        },
        orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
        select: { ratePercent: true },
      });
      if (specificRule) {
        resolvedCommissionPercent = Number(specificRule.ratePercent);
      } else if (!hasHotelCommission) {
        const activeRule = await getActiveCommissionRule('HOTEL_ACCOMMODATION', hotel.id, 'USD');
        resolvedCommissionPercent = activeRule.ratePercent;
      }
    }

    const commissionPercent = round2(resolvedCommissionPercent);
    const commissionAmountUsd = round2(totalAmountUsd * (commissionPercent / 100));

    const year = new Date().getFullYear();
    let booking = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const bookingNo = `HTL-${year}-${crypto.randomInt(100000, 999999)}`;
      try {
        booking = await prisma.hotelBooking.create({
          data: {
            bookingNo,
            patientId: patient.id,
            hotelId: hotel.id,
            caseId: caseRecord?.id || null,
            checkInDate: start,
            checkOutDate: end,
            roomType: cleanRoomType || 'Deluxe Medical Suite',
            numGuests: parsedGuests,
            numNights,
            nightlyRateUsd,
            commissionPercent,
            totalAmountUsd,
            commissionAmountUsd,
            status: 'CONFIRMED',
            specialRequests: cleanSpecialRequests,
          },
          include: {
            hotel: true,
          },
        });
        break;
      } catch (createErr) {
        const code = (createErr as { code?: string })?.code;
        if (code !== 'P2002' || attempt === 4) {
          throw createErr;
        }
      }
    }

    if (!booking) {
      return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to generate unique booking number', 500);
    }

    await createAuditLog({
      actorId: authUser.userId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'HotelBooking',
      entityId: booking.id,
      newValue: {
        bookingNo: booking.bookingNo,
        hotelId: hotel.id,
        caseId: booking.caseId,
        numNights,
        totalAmountUsd,
        status: booking.status,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/accommodations/bookings',
    });

    if (typeof prisma.notification?.createMany === 'function') {
      const recipientIds = new Set<string>();
      if (patient.userId && patient.userId !== authUser.userId) {
        recipientIds.add(patient.userId);
      }
      const managerUserId = caseRecord?.managerId || patient.assignedManagerId;
      if (managerUserId && managerUserId !== authUser.userId) {
        recipientIds.add(managerUserId);
      }
      if (typeof prisma.user?.findMany === 'function') {
        try {
          const hotelStaff = await prisma.user.findMany({
            where: {
              hotelId: hotel.id,
              role: 'HOTEL',
              isActive: true,
            },
            select: { id: true },
          });
          if (Array.isArray(hotelStaff)) {
            for (const staff of hotelStaff) {
              if (staff.id && staff.id !== authUser.userId) {
                recipientIds.add(staff.id);
              }
            }
          }
        } catch (staffErr) {
          console.warn('[Hotel Booking Staff Lookup Error]', staffErr);
        }
      }
      if (recipientIds.size > 0) {
        try {
          await prisma.notification.createMany({
            data: Array.from(recipientIds).map((userId) => ({
              userId,
              channel: 'IN_APP',
              title: `Hotel Reservation ${booking.bookingNo} Confirmed`,
              body: `${hotel.name} reservation ${booking.bookingNo} has been confirmed for ${numNights} night(s).`,
              triggerEvent: 'HOTEL_BOOKING_CREATED',
            })),
          });
        } catch (notifyErr) {
          console.warn('[Hotel Booking Create Notification Error]', notifyErr);
        }
      }
    }

    return apiSuccess(
      {
        booking: sanitizeBookingForViewer(
          booking as unknown as Record<string, unknown>,
          authUser.role
        ),
      },
      undefined,
      201
    );
  } catch (err) {
    console.error('[Hotel Bookings POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to process hotel accommodation booking', 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser.role === 'HOTEL') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Partner hotels must manage bookings via /api/v1/hotel/bookings',
        403
      );
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const body = parsedBody.data;

    const result = await updateHotelBooking({
      bookingId: body.bookingId,
      status: body.status,
      checkInDate: body.checkInDate,
      checkOutDate: body.checkOutDate,
      roomType: body.roomType,
      numGuests: body.numGuests,
      specialRequests: body.specialRequests,
      notes: body.notes,
      actor: {
        userId: authUser.userId,
        role: authUser.role,
        hotelId: authUser.hotelId,
        ipAddress: getClientIP(request),
      },
    });

    if (!result.ok) {
      return apiError(result.code, result.message, result.status);
    }

    return apiSuccess(result.data);
  } catch (err) {
    console.error('[Hotel Bookings PATCH Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update hotel accommodation booking', 500);
  }
}
