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
  'TREATMENT',
  'CLINICAL',
  'INPATIENT',
  'ICU',
  'SURGERY',
  'DIAGNOSTICS',
  'MEDICATION',
  'PHARMACY',
  'DRUGS',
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
        OR: [
          { status: { notIn: ['DRAFT', 'CANCELLED', 'REFUNDED'] } },
          {
            status: { in: ['CANCELLED', 'REFUNDED'] },
            settlements: {
              some: {
                partnerType: 'HOSPITAL',
                partnerId: hospitalId,
                status: 'DISPUTED',
              },
            },
          },
        ],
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
      if (item.status === 'CANCELLED' || item.status === 'REFUNDED') {
        continue;
      }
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

    const activeLedger = ledger.filter(
      (item) => item.status !== 'CANCELLED' && item.status !== 'REFUNDED'
    );
    const currencyKeys = Object.keys(totalsByCurrency);
    const isMixedCurrency = currencyKeys.length > 1;
    let reportingCurrency = currencyKeys.length === 1 ? currencyKeys[0] : 'INR';
    let totalGross = 0;
    let totalCommission = 0;
    let totalNetHospital = 0;
    let cachedBaseRates: Record<string, number> | null = null;

    if (!isMixedCurrency && currencyKeys.length === 1) {
      const bucket = totalsByCurrency[currencyKeys[0]];
      totalGross = bucket.totalGross;
      totalCommission = bucket.totalCommission;
      totalNetHospital = bucket.totalNetHospital;
    } else if (isMixedCurrency) {
      reportingCurrency = 'INR';
      cachedBaseRates = await loadBaseExchangeRates();
      totalGross = roundCurrencyAmount(
        activeLedger.reduce(
          (sum, item) =>
            sum + convertCurrencyAmount(item.grossAmount, item.currency, 'INR', cachedBaseRates!),
          0
        )
      );
      totalCommission = roundCurrencyAmount(
        activeLedger.reduce(
          (sum, item) =>
            sum +
            convertCurrencyAmount(item.commissionAmount, item.currency, 'INR', cachedBaseRates!),
          0
        )
      );
      totalNetHospital = roundCurrencyAmount(
        activeLedger.reduce(
          (sum, item) =>
            sum +
            convertCurrencyAmount(
              item.netPayableToHospital,
              item.currency,
              'INR',
              cachedBaseRates!
            ),
          0
        )
      );
    }

    const disputedCount = ledger.filter((item) => item.settlementStatus === 'DISPUTED').length;

    const medicalBillTotalsByCurrency: Record<
      string,
      { count: number; totalBilled: number; totalPaid: number; totalOutstanding: number }
    > = {};
    let medicalBillCount = 0;
    let medicalBillReportingCurrency = 'INR';
    let medicalBillTotalBilled = 0;
    let medicalBillTotalPaid = 0;
    let medicalBillTotalOutstanding = 0;

    if (typeof prisma?.medicalBill?.findMany === 'function') {
      const hospitalBills = await prisma.medicalBill.findMany({
        where: {
          hospitalId,
          status: { not: 'CANCELLED' },
        },
        select: {
          totalAmount: true,
          paidAmount: true,
          currency: true,
          status: true,
        },
      });
      for (const bill of hospitalBills) {
        const cur = (bill.currency || 'INR').toUpperCase();
        const billed = roundCurrencyAmount(Number(bill.totalAmount) || 0);
        const paid = roundCurrencyAmount(Number(bill.paidAmount) || 0);
        const outstanding = roundCurrencyAmount(Math.max(0, billed - paid));
        if (!medicalBillTotalsByCurrency[cur]) {
          medicalBillTotalsByCurrency[cur] = {
            count: 0,
            totalBilled: 0,
            totalPaid: 0,
            totalOutstanding: 0,
          };
        }
        medicalBillTotalsByCurrency[cur].count += 1;
        medicalBillTotalsByCurrency[cur].totalBilled = roundCurrencyAmount(
          medicalBillTotalsByCurrency[cur].totalBilled + billed
        );
        medicalBillTotalsByCurrency[cur].totalPaid = roundCurrencyAmount(
          medicalBillTotalsByCurrency[cur].totalPaid + paid
        );
        medicalBillTotalsByCurrency[cur].totalOutstanding = roundCurrencyAmount(
          medicalBillTotalsByCurrency[cur].totalOutstanding + outstanding
        );
        medicalBillCount += 1;
      }

      const billCurrencyKeys = Object.keys(medicalBillTotalsByCurrency);
      if (billCurrencyKeys.length === 1) {
        medicalBillReportingCurrency = billCurrencyKeys[0];
        const bucket = medicalBillTotalsByCurrency[billCurrencyKeys[0]];
        medicalBillTotalBilled = bucket.totalBilled;
        medicalBillTotalPaid = bucket.totalPaid;
        medicalBillTotalOutstanding = bucket.totalOutstanding;
      } else if (billCurrencyKeys.length > 1) {
        medicalBillReportingCurrency = 'INR';
        const rates = cachedBaseRates ?? (await loadBaseExchangeRates());
        for (const [cur, bucket] of Object.entries(medicalBillTotalsByCurrency)) {
          medicalBillTotalBilled = roundCurrencyAmount(
            medicalBillTotalBilled +
              convertCurrencyAmount(bucket.totalBilled, cur, 'INR', rates)
          );
          medicalBillTotalPaid = roundCurrencyAmount(
            medicalBillTotalPaid + convertCurrencyAmount(bucket.totalPaid, cur, 'INR', rates)
          );
          medicalBillTotalOutstanding = roundCurrencyAmount(
            medicalBillTotalOutstanding +
              convertCurrencyAmount(bucket.totalOutstanding, cur, 'INR', rates)
          );
        }
      }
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
        totalInvoices: activeLedger.length,
        disputedCount,
        totalGross,
        totalCommission,
        totalNetHospital,
        commissionRate: defaultCommissionRate,
      },
      medicalBillSummary: {
        reportingCurrency: medicalBillReportingCurrency,
        count: medicalBillCount,
        totalBilled: medicalBillTotalBilled,
        totalPaid: medicalBillTotalPaid,
        totalOutstanding: medicalBillTotalOutstanding,
        totalsByCurrency: medicalBillTotalsByCurrency,
      },
      ledger,
    });
  } catch (err) {
    console.error('Failed to fetch hospital finance ledger:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch finance records', 500);
  }
}
