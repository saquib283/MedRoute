import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiSuccess, apiError } from '@/lib/api/response';
import { maskPassportNumber } from '@/lib/services/phi.service';
import {
  computeHoursRemaining,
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

    const [hotel, bookings, formCRecords] = await Promise.all([
      prisma.hotel.findUnique({
        where: { id: hotelId },
        include: {
          nearHospital: { select: { id: true, name: true, city: true } },
        },
      }),
      prisma.hotelBooking.findMany({
        where: { hotelId },
        include: {
          ...HOTEL_GUEST_BOOKING_INCLUDE,
          case: {
            select: {
              manager: {
                select: {
                  fullName: true,
                  email: true,
                  phone: true,
                },
              },
              transferBookings: {
                where: {
                  transferType: 'AIRPORT_PICKUP',
                  status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
                },
                select: {
                  id: true,
                  status: true,
                  destinationType: true,
                  scheduledAt: true,
                  flightNumber: true,
                  pickedUpAt: true,
                },
                orderBy: { scheduledAt: 'asc' },
                take: 1,
              },
            },
          },
        },
        orderBy: { checkInDate: 'asc' },
      }),
      prisma.formCRegistration.findMany({
        where: {
          OR: [{ hotelId }, { booking: { hotelId } }],
        },
        include: {
          booking: { select: { id: true, bookingNo: true } },
        },
        orderBy: { deadline: 'asc' },
      }),
    ]);

    if (!hotel) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Partner hotel not found', 404);
    }

    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setUTCHours(0, 0, 0, 0);
    const todayEnd = new Date(todayStart);
    todayEnd.setUTCDate(todayEnd.getUTCDate() + 1);

    let pendingCount = 0;
    let confirmedCount = 0;
    let checkedInCount = 0;
    let completedCount = 0;
    let arrivingTodayCount = 0;
    let grossRevenueUsd = 0;
    let commissionAmountUsd = 0;

    for (const b of bookings) {
      if (b.status === 'PENDING') pendingCount += 1;
      else if (b.status === 'CONFIRMED') confirmedCount += 1;
      else if (b.status === 'CHECKED_IN') checkedInCount += 1;
      else if (b.status === 'COMPLETED') completedCount += 1;

      if (
        (b.status === 'PENDING' || b.status === 'CONFIRMED') &&
        b.checkInDate >= todayStart &&
        b.checkInDate < todayEnd
      ) {
        arrivingTodayCount += 1;
      }

      if (b.status !== 'CANCELLED') {
        grossRevenueUsd += Number(b.totalAmountUsd);
        commissionAmountUsd += Number(b.commissionAmountUsd);
      }
    }

    const pendingFormCAlerts = formCRecords
      .filter((r) => r.status === 'PENDING_SUBMISSION' || r.status === 'OVERDUE')
      .map((r) => {
        const hoursRemaining = computeHoursRemaining(r.deadline, now);
        return {
          id: r.id,
          bookingId: r.bookingId,
          bookingNo: r.booking?.bookingNo ?? null,
          guestFullName: r.guestFullName,
          nationality: r.nationality,
          passportNumber: maskPassportNumber(r.passportNumber),
          visaType: r.visaType,
          arrivalDate: r.arrivalDate,
          deadline: r.deadline,
          hoursRemaining,
          isOverdue: r.status === 'OVERDUE' || hoursRemaining < 0,
        };
      });

    const overdueFormCCount = pendingFormCAlerts.filter((a) => a.isOverdue).length;

    const mapHotelBookingWithArrival = (b: (typeof bookings)[number]) => {
      const sanitized = sanitizeHotelBookingForPartner(b as unknown as Record<string, unknown>);
      const transfer = b.case?.transferBookings?.[0] ?? null;
      const arrivalTransfer = transfer
        ? {
            status: transfer.status,
            scheduledAt: transfer.scheduledAt,
            flightNumber: transfer.flightNumber,
            pickedUpAt: transfer.pickedUpAt,
            redirectedToHospital: transfer.destinationType === 'HOSPITAL_DIRECT',
          }
        : null;
      if (sanitized.case && typeof sanitized.case === 'object') {
        sanitized.case = {
          manager: (sanitized.case as { manager?: unknown }).manager ?? null,
        };
      }
      return {
        ...sanitized,
        arrivalTransfer,
      };
    };

    const upcomingArrivals = bookings
      .filter((b) => b.status === 'PENDING' || b.status === 'CONFIRMED')
      .slice(0, 8)
      .map(mapHotelBookingWithArrival);

    const inHouseGuests = bookings
      .filter((b) => b.status === 'CHECKED_IN')
      .map(mapHotelBookingWithArrival);

    return apiSuccess({
      hotel: {
        ...hotel,
        nightlyRateUsd: Number(hotel.nightlyRateUsd),
        commissionPercent: Number(hotel.commissionPercent),
      },
      stats: {
        totalBookings: bookings.length,
        pendingCount,
        confirmedCount,
        checkedInCount,
        completedCount,
        arrivingTodayCount,
        pendingFormCCount: pendingFormCAlerts.length,
        overdueFormCCount,
        grossRevenueUsd: roundUsd(grossRevenueUsd),
        commissionAmountUsd: roundUsd(commissionAmountUsd),
        netPayoutUsd: roundUsd(grossRevenueUsd - commissionAmountUsd),
      },
      upcomingArrivals,
      inHouseGuests,
      urgentFormCAlerts: pendingFormCAlerts.slice(0, 8),
    });
  } catch (err) {
    console.error('[Hotel Dashboard GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to load hotel dashboard', 500);
  }
}
