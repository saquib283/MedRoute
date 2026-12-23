import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { BASE_CURRENCY, DEFAULT_EXCHANGE_RATES } from '@/lib/currency/currencies';
import { resolveScopedHospitalContext } from '@/lib/hospital/hospital-scope';
import {
  convertCurrencyAmount,
  roundCurrencyAmount,
} from '@/lib/services/billing.service';

const HOSPITAL_LINE_ITEM_CATEGORIES = new Set([
  'PROCEDURE',
  'ROOM',
  'TREATMENT',
  'ICU',
  'SURGERY',
  'DIAGNOSTICS',
  'MEDICATION',
  'CONSULTATION',
]);

async function loadBaseExchangeRates(): Promise<Record<string, number>> {
  const rates: Record<string, number> = { ...DEFAULT_EXCHANGE_RATES, [BASE_CURRENCY]: 1 };
  try {
    if (typeof prisma?.exchangeRate?.findMany === 'function') {
      const dbRates = await prisma.exchangeRate.findMany({
        select: { toCurrency: true, rate: true },
      });
      if (Array.isArray(dbRates)) {
        for (const row of dbRates) {
          const code = row.toCurrency?.toUpperCase();
          const numRate = Number(row.rate);
          if (code && Number.isFinite(numRate) && numRate > 0) {
            rates[code] = code === BASE_CURRENCY ? 1 : numRate;
          }
        }
      }
    }
  } catch (err) {
    console.warn('[Hospital Finance FX] Falling back to DEFAULT_EXCHANGE_RATES:', err);
  }
  return rates;
}

export async function GET(request: NextRequest) {
  try {
    const requestedHospitalId = new URL(request.url).searchParams.get('hospitalId');
    const { context, error } = await resolveScopedHospitalContext(request, {
      explicitHospitalId: requestedHospitalId,
      requireActive: true,
    });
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
        currency: true,
        commissionRate: true,
        commissionAmount: true,
        status: true,
        issuedAt: true,
        lineItems: {
          select: {
            category: true,
            totalPrice: true,
          },
        },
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
              paymentReference: true,
              paidAt: true,
            },
          })
        : [];
    const settlementByInvoiceId = new Map(settlements.map((s) => [s.invoiceId, s]));

    const defaultCommissionRate =
      hospital.commissionRate !== null &&
      hospital.commissionRate !== undefined &&
      Number.isFinite(Number(hospital.commissionRate))
        ? Number(hospital.commissionRate)
        : 10;

    const ledger = invoices.map((inv) => {
      const settlement = settlementByInvoiceId.get(inv.id);
      const currency = (settlement?.currency || inv.currency || 'INR').toUpperCase();

      let grossAmount: number;
      let effectiveRate: number;
      let commissionAmount: number;
      let netPayableToHospital: number;

      if (settlement) {
        grossAmount = roundCurrencyAmount(Number(settlement.grossAmount));
        effectiveRate = Number(settlement.commissionRate);
        commissionAmount = roundCurrencyAmount(Number(settlement.commissionAmount));
        netPayableToHospital = roundCurrencyAmount(Number(settlement.netPayable));
      } else {
        const hospitalItemsTotal = (inv.lineItems ?? []).reduce((sum, item) => {
          const cat = (item.category || '').toUpperCase();
          return HOSPITAL_LINE_ITEM_CATEGORIES.has(cat) ? sum + Number(item.totalPrice) : sum;
        }, 0);
        grossAmount = roundCurrencyAmount(hospitalItemsTotal);
        effectiveRate =
          inv.commissionRate !== null &&
          inv.commissionRate !== undefined &&
          Number.isFinite(Number(inv.commissionRate))
            ? Number(inv.commissionRate)
            : defaultCommissionRate;
        const rawSubtotal =
          inv.subtotal !== null && inv.subtotal !== undefined ? Number(inv.subtotal) : null;
        const isPureHospitalInvoice =
          grossAmount > 0 && rawSubtotal !== null && Math.abs(rawSubtotal - grossAmount) < 0.01;
        commissionAmount = roundCurrencyAmount(
          grossAmount <= 0
            ? 0
            : isPureHospitalInvoice &&
                inv.commissionAmount !== null &&
                inv.commissionAmount !== undefined
              ? Math.min(grossAmount, Math.max(0, Number(inv.commissionAmount)))
              : grossAmount * (effectiveRate / 100)
        );
        netPayableToHospital = roundCurrencyAmount(Math.max(0, grossAmount - commissionAmount));
      }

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
        paidAt: settlement?.paidAt ?? null,
        paymentReference: settlement?.paymentReference ?? null,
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
      const baseRates = await loadBaseExchangeRates();
      totalGross = roundCurrencyAmount(
        ledger.reduce(
          (sum, item) => sum + convertCurrencyAmount(item.grossAmount, item.currency, 'INR', baseRates),
          0
        )
      );
      totalCommission = roundCurrencyAmount(
        ledger.reduce(
          (sum, item) =>
            sum + convertCurrencyAmount(item.commissionAmount, item.currency, 'INR', baseRates),
          0
        )
      );
      totalNetHospital = roundCurrencyAmount(
        ledger.reduce(
          (sum, item) =>
            sum + convertCurrencyAmount(item.netPayableToHospital, item.currency, 'INR', baseRates),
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
