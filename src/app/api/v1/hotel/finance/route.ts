import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiSuccess, apiError } from '@/lib/api/response';
import { resolveScopedHotelContext, roundUsd } from '@/lib/hotel/hotel-scope';

export async function GET(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHotelContext(request);
    if (error || !context) return error!;

    const { hotelId } = context;

    const [hotel, bookings, settlements] = await Promise.all([
      prisma.hotel.findUnique({
        where: { id: hotelId },
        select: {
          id: true,
          name: true,
          city: true,
          nightlyRateUsd: true,
          commissionPercent: true,
        },
      }),
      prisma.hotelBooking.findMany({
        where: { hotelId },
        select: {
          id: true,
          bookingNo: true,
          roomType: true,
          checkInDate: true,
          checkOutDate: true,
          numNights: true,
          numGuests: true,
          totalAmountUsd: true,
          commissionAmountUsd: true,
          status: true,
          createdAt: true,
          patient: {
            select: {
              nationality: true,
              user: { select: { fullName: true } },
            },
          },
        },
        orderBy: [{ checkInDate: 'desc' }, { createdAt: 'desc' }],
      }),
      prisma.partnerSettlement.findMany({
        where: {
          partnerType: 'HOTEL',
          partnerId: hotelId,
        },
        select: {
          id: true,
          settlementNumber: true,
          partnerType: true,
          partnerId: true,
          partnerName: true,
          grossAmount: true,
          commissionRate: true,
          commissionAmount: true,
          netPayable: true,
          currency: true,
          status: true,
          paymentReference: true,
          paidAt: true,
          notes: true,
          createdAt: true,
          updatedAt: true,
          invoice: {
            select: {
              invoiceNumber: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    if (!hotel) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Partner hotel not found', 404);
    }

    let totalGrossUsd = 0;
    let totalCommissionUsd = 0;
    let completedGrossUsd = 0;
    let completedCommissionUsd = 0;
    let activeStayCount = 0;

    const ledgerBookings = bookings.map((b) => {
      const gross = Number(b.totalAmountUsd);
      const commission = Number(b.commissionAmountUsd);
      const net = roundUsd(gross - commission);

      if (b.status !== 'CANCELLED') {
        totalGrossUsd += gross;
        totalCommissionUsd += commission;
      }
      if (b.status === 'COMPLETED') {
        completedGrossUsd += gross;
        completedCommissionUsd += commission;
      }
      if (b.status === 'CONFIRMED' || b.status === 'CHECKED_IN') {
        activeStayCount += 1;
      }

      return {
        ...b,
        totalAmountUsd: gross,
        commissionAmountUsd: commission,
        netPartnerPayoutUsd: net,
      };
    });

    const totalsByCurrency: Record<
      string,
      { gross: number; commission: number; netPayable: number; count: number }
    > = {};
    for (const s of settlements) {
      if (s.status !== 'PROCESSED') continue;
      const code = (s.currency || 'INR').toUpperCase();
      if (!totalsByCurrency[code]) {
        totalsByCurrency[code] = { gross: 0, commission: 0, netPayable: 0, count: 0 };
      }
      totalsByCurrency[code].gross = roundUsd(totalsByCurrency[code].gross + Number(s.grossAmount));
      totalsByCurrency[code].commission = roundUsd(
        totalsByCurrency[code].commission + Number(s.commissionAmount)
      );
      totalsByCurrency[code].netPayable = roundUsd(
        totalsByCurrency[code].netPayable + Number(s.netPayable)
      );
      totalsByCurrency[code].count += 1;
    }

    const totalSettledInr = totalsByCurrency.INR?.netPayable ?? 0;

    return apiSuccess({
      hotel: {
        ...hotel,
        nightlyRateUsd: Number(hotel.nightlyRateUsd),
        commissionPercent: Number(hotel.commissionPercent),
      },
      summary: {
        totalBookings: bookings.length,
        activeStayCount,
        totalGrossUsd: roundUsd(totalGrossUsd),
        totalCommissionUsd: roundUsd(totalCommissionUsd),
        totalNetPayoutUsd: roundUsd(totalGrossUsd - totalCommissionUsd),
        completedGrossUsd: roundUsd(completedGrossUsd),
        completedNetUsd: roundUsd(completedGrossUsd - completedCommissionUsd),
        totalSettledInr: roundUsd(totalSettledInr),
        totalsByCurrency,
        settlementCount: settlements.length,
      },
      bookings: ledgerBookings,
      settlements: settlements.map((s) => {
        const { invoice, ...rest } = s;
        return {
          ...rest,
          invoiceRef: invoice?.invoiceNumber ?? null,
          grossAmount: Number(s.grossAmount),
          commissionRate: Number(s.commissionRate),
          commissionAmount: Number(s.commissionAmount),
          netPayable: Number(s.netPayable),
        };
      }),
    });
  } catch (err) {
    console.error('[Hotel Finance GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch hotel commission & payout ledger', 500);
  }
}
