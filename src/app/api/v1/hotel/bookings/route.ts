import { NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiSuccess, apiError } from '@/lib/api/response';
import { getClientIP } from '@/lib/api/auth-helper';
import {
  HOTEL_BOOKING_STATUSES,
  updateHotelBooking,
} from '@/lib/services/accommodations.service';
import {
  HOTEL_GUEST_BOOKING_INCLUDE,
  resolveScopedHotelContext,
  roundUsd,
  sanitizeHotelBookingForPartner,
} from '@/lib/hotel/hotel-scope';

export async function GET(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHotelContext(request);
    if (error || !context) return error!;

    const { hotelId } = context;
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status')?.trim();
    const search = searchParams.get('search')?.trim();

    const where: Prisma.HotelBookingWhereInput = { hotelId };
    if (status && status !== 'ALL') {
      if (!(HOTEL_BOOKING_STATUSES as readonly string[]).includes(status)) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid booking status filter', 400);
      }
      where.status = status;
    }
    if (search) {
      where.OR = [
        { bookingNo: { contains: search } },
        { roomType: { contains: search } },
        { patient: { user: { fullName: { contains: search } } } },
        { patient: { nationality: { contains: search } } },
      ];
    }

    const [hotel, bookings] = await Promise.all([
      prisma.hotel.findUnique({
        where: { id: hotelId },
        select: {
          id: true,
          name: true,
          city: true,
          nightlyRateUsd: true,
          commissionPercent: true,
          isActive: true,
        },
      }),
      prisma.hotelBooking.findMany({
        where,
        include: HOTEL_GUEST_BOOKING_INCLUDE,
        orderBy: [{ checkInDate: 'desc' }, { createdAt: 'desc' }],
      }),
    ]);

    if (!hotel) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Partner hotel not found', 404);
    }

    let grossRevenueUsd = 0;
    let commissionAmountUsd = 0;
    for (const b of bookings) {
      if (b.status !== 'CANCELLED') {
        grossRevenueUsd += Number(b.totalAmountUsd);
        commissionAmountUsd += Number(b.commissionAmountUsd);
      }
    }

    return apiSuccess({
      hotel: {
        ...hotel,
        nightlyRateUsd: Number(hotel.nightlyRateUsd),
        commissionPercent: Number(hotel.commissionPercent),
      },
      bookings: bookings.map((b) =>
        sanitizeHotelBookingForPartner(b as unknown as Record<string, unknown>)
      ),
      metrics: {
        totalBookings: bookings.length,
        grossRevenueUsd: roundUsd(grossRevenueUsd),
        commissionAmountUsd: roundUsd(commissionAmountUsd),
        netPayoutUsd: roundUsd(grossRevenueUsd - commissionAmountUsd),
      },
    });
  } catch (err) {
    console.error('[Hotel Bookings GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch hotel bookings', 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHotelContext(request);
    if (error || !context) return error!;

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }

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
        userId: context.authUser.userId,
        role: context.authUser.role,
        hotelId: context.hotelId,
        ipAddress: getClientIP(request),
      },
    });

    if (!result.ok) {
      return apiError(result.code, result.message, result.status);
    }

    return apiSuccess(result.data);
  } catch (err) {
    console.error('[Hotel Bookings PATCH Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update hotel booking', 500);
  }
}
