import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { BASE_CURRENCY, DEFAULT_EXCHANGE_RATES } from '@/lib/currency/currencies';
import {
  buildHospitalReferralWhere,
  resolveScopedHospitalContext,
  sanitizeHospitalCaseForViewer,
  sanitizeVisaAssistanceForHospital,
} from '@/lib/hospital/hospital-scope';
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
    console.warn('[Hospital Dashboard FX] Falling back to DEFAULT_EXCHANGE_RATES:', err);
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

    // 1. Fetch quotes submitted by this hospital (strictly scoped Case summary)
    const quotes = await prisma.hospitalQuote.findMany({
      where: { hospitalId },
      select: {
        id: true,
        caseId: true,
        hospitalId: true,
        doctorId: true,
        title: true,
        estimatedCost: true,
        currency: true,
        estimatedStayDays: true,
        status: true,
        createdAt: true,
        case: {
          select: {
            id: true,
            patient: {
              select: {
                nationality: true,
                user: { select: { fullName: true } },
              },
            },
          },
        },
        doctor: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // 2. Fetch cases referred or assigned to this hospital only (without coordinator notes / retail totals)
    const rawReferredCases = await prisma.case.findMany({
      where: buildHospitalReferralWhere(hospitalId),
      take: 20,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        isUrgent: true,
        createdAt: true,
        patient: {
          select: {
            nationality: true,
            user: { select: { fullName: true } },
          },
        },
        hospitalQuotes: {
          where: { hospitalId },
          select: { id: true, status: true },
        },
        appointments: {
          where: { hospitalId, status: { not: 'CANCELLED' } },
          select: { id: true, scheduledAt: true, status: true, appointmentType: true },
        },
      },
    });

    const admittedInpatientsCount = await prisma.case.count({
      where: {
        AND: [
          buildHospitalReferralWhere(hospitalId),
          {
            status: 'IN_TREATMENT',
            hospitalQuotes: {
              some: {
                hospitalId,
                status: 'ACCEPTED_BY_PATIENT',
              },
            },
          },
        ],
      },
    });

    const allReferredCases = rawReferredCases.map((c) =>
      sanitizeHospitalCaseForViewer(c as unknown as Record<string, unknown>)
    );

    // 3. Visa assistance letters issued by this hospital
    const rawVisaLetters = await prisma.visaAssistance.findMany({
      where: { hospitalId },
      select: {
        id: true,
        caseId: true,
        hospitalId: true,
        status: true,
        patientFullName: true,
        nationality: true,
        passportNumber: true,
        treatmentDescription: true,
        invitationLetterUrl: true,
        notes: true,
        estimatedDeparture: true,
        attendantDetails: true,
        generatedAt: true,
        createdAt: true,
        case: {
          select: {
            id: true,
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

    const visaLetters = rawVisaLetters.map((v) =>
      sanitizeVisaAssistanceForHospital(v as unknown as Record<string, unknown> & { id: string })
    );

    // 4. Invoices linked to this hospital (excluding drafts, cancelled, and refunded)
    const invoices = await prisma.invoice.findMany({
      where: {
        hospitalId,
        status: { notIn: ['DRAFT', 'CANCELLED', 'REFUNDED'] },
      },
      select: {
        id: true,
        subtotal: true,
        currency: true,
        commissionAmount: true,
        commissionRate: true,
        lineItems: {
          select: {
            category: true,
            totalPrice: true,
          },
        },
      },
    });

    const invoiceIds = invoices.map((inv) => inv.id);
    const settlements =
      invoiceIds.length > 0 && typeof prisma.partnerSettlement?.findMany === 'function'
        ? await prisma.partnerSettlement.findMany({
            where: {
              partnerType: 'HOSPITAL',
              partnerId: hospitalId,
              invoiceId: { in: invoiceIds },
            },
            select: {
              invoiceId: true,
              grossAmount: true,
              commissionRate: true,
              commissionAmount: true,
              currency: true,
            },
          })
        : [];
    const settlementByInvoiceId = new Map(settlements.map((s) => [s.invoiceId, s]));

    const defaultCommRate =
      hospital.commissionRate !== null &&
      hospital.commissionRate !== undefined &&
      Number.isFinite(Number(hospital.commissionRate))
        ? Number(hospital.commissionRate)
        : 10;
    const totalsByCurrency: Record<
      string,
      { totalInvoices: number; grossAmount: number; commissionAmount: number }
    > = {};

    const invoiceEntries = invoices.map((inv) => {
      const settlement = settlementByInvoiceId.get(inv.id);
      const currency = (settlement?.currency || inv.currency || 'INR').toUpperCase();

      let grossAmount: number;
      let commissionAmount: number;

      if (settlement) {
        grossAmount = roundCurrencyAmount(Number(settlement.grossAmount));
        commissionAmount = roundCurrencyAmount(Number(settlement.commissionAmount));
      } else {
        const hospitalItemsTotal = (inv.lineItems ?? []).reduce((sum, item) => {
          const cat = (item.category || '').toUpperCase();
          return HOSPITAL_LINE_ITEM_CATEGORIES.has(cat) ? sum + Number(item.totalPrice) : sum;
        }, 0);
        grossAmount = roundCurrencyAmount(hospitalItemsTotal);
        const invRate =
          inv.commissionRate !== null &&
          inv.commissionRate !== undefined &&
          Number.isFinite(Number(inv.commissionRate))
            ? Number(inv.commissionRate)
            : defaultCommRate;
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
              : grossAmount * (invRate / 100)
        );
      }

      if (!totalsByCurrency[currency]) {
        totalsByCurrency[currency] = {
          totalInvoices: 0,
          grossAmount: 0,
          commissionAmount: 0,
        };
      }
      totalsByCurrency[currency].totalInvoices += 1;
      totalsByCurrency[currency].grossAmount = roundCurrencyAmount(
        totalsByCurrency[currency].grossAmount + grossAmount
      );
      totalsByCurrency[currency].commissionAmount = roundCurrencyAmount(
        totalsByCurrency[currency].commissionAmount + commissionAmount
      );
      return { currency, grossAmount, commissionAmount };
    });

    const currencyKeys = Object.keys(totalsByCurrency);
    const isMixedCurrency = currencyKeys.length > 1;
    let reportingCurrency = currencyKeys.length === 1 ? currencyKeys[0] : 'INR';
    let grossHospitalBilled = 0;
    let commissionDue = 0;

    if (!isMixedCurrency && currencyKeys.length === 1) {
      const bucket = totalsByCurrency[currencyKeys[0]];
      grossHospitalBilled = bucket.grossAmount;
      commissionDue = bucket.commissionAmount;
    } else if (isMixedCurrency) {
      reportingCurrency = 'INR';
      const baseRates = await loadBaseExchangeRates();
      grossHospitalBilled = roundCurrencyAmount(
        invoiceEntries.reduce(
          (sum, entry) =>
            sum + convertCurrencyAmount(entry.grossAmount, entry.currency, 'INR', baseRates),
          0
        )
      );
      commissionDue = roundCurrencyAmount(
        invoiceEntries.reduce(
          (sum, entry) =>
            sum + convertCurrencyAmount(entry.commissionAmount, entry.currency, 'INR', baseRates),
          0
        )
      );
    }

    return apiSuccess({
      hospital,
      stats: {
        totalQuotes: quotes.length,
        acceptedQuotes: quotes.filter((q) => q.status === 'ACCEPTED_BY_PATIENT').length,
        pendingQuotes: quotes.filter((q) => q.status === 'SUBMITTED').length,
        activeInpatients: admittedInpatientsCount,
        visaLettersIssued: visaLetters.length,
        grossHospitalBilled,
        commissionDueToMedroute: commissionDue,
        reportingCurrency,
        isMixedCurrency,
        totalsByCurrency,
        commissionRate: hospital.commissionRate,
      },
      recentQuotes: quotes.slice(0, 5),
      recentReferrals: allReferredCases.slice(0, 6),
      recentVisaLetters: visaLetters.slice(0, 5),
    });
  } catch (err) {
    console.error('Failed to fetch hospital dashboard metrics:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch hospital dashboard data', 500);
  }
}
