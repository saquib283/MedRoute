import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiSuccess, apiError } from '@/lib/api/response';
import { resolveScopedHotelContext } from '@/lib/hotel/hotel-scope';
import {
  convertCurrencyAmount,
  loadExchangeRates,
  roundCurrencyAmount,
} from '@/lib/services/billing.service';

export async function GET(request: NextRequest) {
  try {
    const requestedHotelId = new URL(request.url).searchParams.get('hotelId');
    const { context, error } = await resolveScopedHotelContext(request, requestedHotelId);
    if (error || !context) return error!;

    const { authUser, hotelId } = context;

    const [hotel, bookings, settlements] = await Promise.all([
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

    if (authUser.role === 'HOTEL' && hotel.isActive === false) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Partner hotel account is inactive; contact Afzal Administration',
        403
      );
    }

    let totalGrossUsd = 0;
    let totalCommissionUsd = 0;
    let completedGrossUsd = 0;
    let completedCommissionUsd = 0;
    let activeStayCount = 0;

    const ledgerBookings = bookings.map((b) => {
      const gross = Number(b.totalAmountUsd);
      const commission = Number(b.commissionAmountUsd);
      const net = roundCurrencyAmount(gross - commission);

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
    const totalSettledByCurrency: Record<string, number> = {};
    const pendingByCurrency: Record<string, number> = {};
    const approvedByCurrency: Record<string, number> = {};
    const disputedByCurrency: Record<string, number> = {};
    const statusBreakdown: Record<
      'PENDING' | 'APPROVED' | 'PROCESSED' | 'DISPUTED',
      {
        count: number;
        grossByCurrency: Record<string, number>;
        commissionByCurrency: Record<string, number>;
        netPayableByCurrency: Record<string, number>;
      }
    > = {
      PENDING: { count: 0, grossByCurrency: {}, commissionByCurrency: {}, netPayableByCurrency: {} },
      APPROVED: { count: 0, grossByCurrency: {}, commissionByCurrency: {}, netPayableByCurrency: {} },
      PROCESSED: { count: 0, grossByCurrency: {}, commissionByCurrency: {}, netPayableByCurrency: {} },
      DISPUTED: { count: 0, grossByCurrency: {}, commissionByCurrency: {}, netPayableByCurrency: {} },
    };
    const processedEntries: Array<{ currency: string; netPayable: number }> = [];

    for (const s of settlements) {
      const code = (s.currency || 'INR').toUpperCase();
      const grossAmt = Number(s.grossAmount);
      const commAmt = Number(s.commissionAmount);
      const netAmt = Number(s.netPayable);

      if (
        s.status === 'PENDING' ||
        s.status === 'APPROVED' ||
        s.status === 'PROCESSED' ||
        s.status === 'DISPUTED'
      ) {
        const bucket = statusBreakdown[s.status];
        bucket.count += 1;
        bucket.grossByCurrency[code] = roundCurrencyAmount(
          (bucket.grossByCurrency[code] || 0) + grossAmt
        );
        bucket.commissionByCurrency[code] = roundCurrencyAmount(
          (bucket.commissionByCurrency[code] || 0) + commAmt
        );
        bucket.netPayableByCurrency[code] = roundCurrencyAmount(
          (bucket.netPayableByCurrency[code] || 0) + netAmt
        );
      }

      if (s.status === 'PENDING') {
        pendingByCurrency[code] = roundCurrencyAmount((pendingByCurrency[code] || 0) + netAmt);
        continue;
      }
      if (s.status === 'APPROVED') {
        approvedByCurrency[code] = roundCurrencyAmount((approvedByCurrency[code] || 0) + netAmt);
        continue;
      }
      if (s.status === 'DISPUTED') {
        disputedByCurrency[code] = roundCurrencyAmount((disputedByCurrency[code] || 0) + netAmt);
        continue;
      }
      if (s.status !== 'PROCESSED') continue;

      if (!totalsByCurrency[code]) {
        totalsByCurrency[code] = { gross: 0, commission: 0, netPayable: 0, count: 0 };
      }
      totalsByCurrency[code].gross = roundCurrencyAmount(totalsByCurrency[code].gross + grossAmt);
      totalsByCurrency[code].commission = roundCurrencyAmount(
        totalsByCurrency[code].commission + commAmt
      );
      totalsByCurrency[code].netPayable = roundCurrencyAmount(
        totalsByCurrency[code].netPayable + netAmt
      );
      totalsByCurrency[code].count += 1;
      totalSettledByCurrency[code] = totalsByCurrency[code].netPayable;
      processedEntries.push({ currency: code, netPayable: netAmt });
    }

    let totalSettledInr = 0;
    let totalSettledUsd = 0;
    if (processedEntries.length > 0) {
      const fxRates = await loadExchangeRates(prisma, { useBaseRates: true });
      totalSettledInr = roundCurrencyAmount(
        processedEntries.reduce(
          (sum, entry) => sum + convertCurrencyAmount(entry.netPayable, entry.currency, 'INR', fxRates),
          0
        )
      );
      totalSettledUsd = roundCurrencyAmount(
        processedEntries.reduce(
          (sum, entry) => sum + convertCurrencyAmount(entry.netPayable, entry.currency, 'USD', fxRates),
          0
        )
      );
    }

    const { isActive: _isActive, ...hotelPublic } = hotel;
    void _isActive;

    return apiSuccess({
      hotel: {
        ...hotelPublic,
        nightlyRateUsd: Number(hotel.nightlyRateUsd),
        commissionPercent: Number(hotel.commissionPercent),
      },
      summary: {
        totalBookings: bookings.length,
        activeStayCount,
        totalGrossUsd: roundCurrencyAmount(totalGrossUsd),
        totalCommissionUsd: roundCurrencyAmount(totalCommissionUsd),
        totalNetPayoutUsd: roundCurrencyAmount(totalGrossUsd - totalCommissionUsd),
        completedGrossUsd: roundCurrencyAmount(completedGrossUsd),
        completedNetUsd: roundCurrencyAmount(completedGrossUsd - completedCommissionUsd),
        totalSettledInr,
        totalSettledUsd,
        totalSettledByCurrency,
        pendingByCurrency,
        approvedByCurrency,
        disputedByCurrency,
        statusBreakdown,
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
