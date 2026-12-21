import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { resolveScopedHospitalContext } from '@/lib/hospital/hospital-scope';
import {
  convertCurrencyAmount,
  loadExchangeRates,
  roundCurrencyAmount,
} from '@/lib/services/billing.service';

export async function GET(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHospitalContext(request);
    if (error || !context) return error!;

    const { hospitalId, hospital } = context;

    const invoices = await prisma.invoice.findMany({
      where: {
        hospitalId,
        status: { notIn: ['DRAFT', 'CANCELLED', 'REFUNDED'] },
      },
      select: {
        id: true,
        invoiceNumber: true,
        subtotal: true,
        totalAmount: true,
        currency: true,
        commissionRate: true,
        commissionAmount: true,
        status: true,
        issuedAt: true,
        case: {
          select: {
            patient: {
              select: {
                nationality: true,
                user: { select: { fullName: true } },
              },
            },
          },
        },
        payments: {
          select: { paidAt: true },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const invoiceIds = invoices.map((inv) => inv.id);
    const settlements =
      invoiceIds.length > 0
        ? await prisma.partnerSettlement.findMany({
            where: {
              partnerType: 'HOSPITAL',
              partnerId: hospitalId,
              invoiceId: { in: invoiceIds },
            },
            select: {
              invoiceId: true,
              status: true,
              grossAmount: true,
              commissionRate: true,
              commissionAmount: true,
              netPayable: true,
              currency: true,
              paidAt: true,
            },
          })
        : [];
    const settlementByInvoiceId = new Map(settlements.map((s) => [s.invoiceId, s]));

    const defaultCommissionRate = Number(hospital.commissionRate || 10);

    const ledger = invoices.map((inv) => {
      const settlement = settlementByInvoiceId.get(inv.id);
      const currency = (inv.currency || settlement?.currency || 'INR').toUpperCase();
      const grossAmount = roundCurrencyAmount(Number(inv.totalAmount));
      const commissionBase =
        inv.subtotal !== null && inv.subtotal !== undefined
          ? Number(inv.subtotal)
          : grossAmount;
      const effectiveRate = Number(
        settlement?.commissionRate ?? inv.commissionRate ?? defaultCommissionRate
      );
      const commissionAmount = roundCurrencyAmount(
        settlement?.commissionAmount !== null && settlement?.commissionAmount !== undefined
          ? Number(settlement.commissionAmount)
          : inv.commissionAmount !== null && inv.commissionAmount !== undefined
            ? Number(inv.commissionAmount)
            : commissionBase * (effectiveRate / 100)
      );
      const netPayableToHospital = roundCurrencyAmount(
        settlement?.netPayable !== null && settlement?.netPayable !== undefined
          ? Number(settlement.netPayable)
          : grossAmount - commissionAmount
      );
      const settlementStatus = settlement?.status ?? 'UNSETTLED';

      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        patientName: inv.case?.patient?.user?.fullName || 'International Patient',
        patientNationality: inv.case?.patient?.nationality || 'International',
        grossAmount,
        currency,
        commissionRate: effectiveRate,
        commissionAmount,
        netPayableToHospital,
        status: inv.status,
        issuedAt: inv.issuedAt,
        paidAt: settlement?.paidAt || inv.payments?.[0]?.paidAt || null,
        settlementStatus,
      };
    });

    const totalsByCurrency: Record<
      string,
      { totalInvoices: number; totalGross: number; totalCommission: number; totalNetHospital: number }
    > = {};
    for (const item of ledger) {
      const cur = (item.currency || 'INR').toUpperCase();
      if (!totalsByCurrency[cur]) {
        totalsByCurrency[cur] = {
          totalInvoices: 0,
          totalGross: 0,
          totalCommission: 0,
          totalNetHospital: 0,
        };
      }
      totalsByCurrency[cur].totalInvoices += 1;
      totalsByCurrency[cur].totalGross = roundCurrencyAmount(
        totalsByCurrency[cur].totalGross + item.grossAmount
      );
      totalsByCurrency[cur].totalCommission = roundCurrencyAmount(
        totalsByCurrency[cur].totalCommission + item.commissionAmount
      );
      totalsByCurrency[cur].totalNetHospital = roundCurrencyAmount(
        totalsByCurrency[cur].totalNetHospital + item.netPayableToHospital
      );
    }

    const currencyKeys = Object.keys(totalsByCurrency);
    const isMixedCurrency = currencyKeys.length > 1;
    let reportingCurrency = currencyKeys.length === 1 ? currencyKeys[0] : 'INR';
    let totalGross = 0;
    let totalCommission = 0;
    let totalNetHospital = 0;

    if (!isMixedCurrency && currencyKeys.length === 1) {
      const bucket = totalsByCurrency[currencyKeys[0]];
      totalGross = bucket.totalGross;
      totalCommission = bucket.totalCommission;
      totalNetHospital = bucket.totalNetHospital;
    } else if (isMixedCurrency) {
      reportingCurrency = 'INR';
      const fxRates = await loadExchangeRates();
      totalGross = roundCurrencyAmount(
        ledger.reduce(
          (sum, item) => sum + convertCurrencyAmount(item.grossAmount, item.currency, 'INR', fxRates),
          0
        )
      );
      totalCommission = roundCurrencyAmount(
        ledger.reduce(
          (sum, item) => sum + convertCurrencyAmount(item.commissionAmount, item.currency, 'INR', fxRates),
          0
        )
      );
      totalNetHospital = roundCurrencyAmount(
        ledger.reduce(
          (sum, item) =>
            sum + convertCurrencyAmount(item.netPayableToHospital, item.currency, 'INR', fxRates),
          0
        )
      );
    }

    return apiSuccess({
      hospital: {
        name: hospital.name,
        city: hospital.city,
        commissionRate: hospital.commissionRate,
      },
      summary: {
        reportingCurrency,
        isMixedCurrency,
        totalsByCurrency,
        totalInvoices: ledger.length,
        totalGross,
        totalCommission,
        totalNetHospital,
        commissionRate: defaultCommissionRate,
      },
      ledger,
    });
  } catch (err) {
    console.error('Failed to fetch hospital finance ledger:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch finance records', 500);
  }
}
