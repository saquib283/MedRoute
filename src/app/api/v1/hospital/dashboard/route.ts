import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import {
  buildHospitalReferralWhere,
  resolveScopedHospitalContext,
  sanitizeHospitalCaseForViewer,
  sanitizeVisaAssistanceForHospital,
} from '@/lib/hospital/hospital-scope';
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
        totalAmount: true,
        currency: true,
        commissionAmount: true,
        commissionRate: true,
      },
    });

    const defaultCommRate = Number(hospital.commissionRate || 10);
    const totalsByCurrency: Record<
      string,
      { totalInvoices: number; grossAmount: number; commissionAmount: number }
    > = {};

    const invoiceEntries = invoices.map((inv) => {
      const currency = (inv.currency || 'INR').toUpperCase();
      const grossAmount = roundCurrencyAmount(Number(inv.totalAmount));
      const invRate = Number(inv.commissionRate ?? defaultCommRate);
      const commissionAmount = roundCurrencyAmount(
        inv.commissionAmount !== null && inv.commissionAmount !== undefined
          ? Number(inv.commissionAmount)
          : Number(inv.totalAmount) * (invRate / 100)
      );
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
      const fxRates = await loadExchangeRates();
      grossHospitalBilled = roundCurrencyAmount(
        invoiceEntries.reduce(
          (sum, entry) =>
            sum + convertCurrencyAmount(entry.grossAmount, entry.currency, 'INR', fxRates),
          0
        )
      );
      commissionDue = roundCurrencyAmount(
        invoiceEntries.reduce(
          (sum, entry) =>
            sum + convertCurrencyAmount(entry.commissionAmount, entry.currency, 'INR', fxRates),
          0
        )
      );
    }

    const admittedInpatients = rawReferredCases.filter(
      (c) =>
        c.status === 'IN_TREATMENT' &&
        c.hospitalQuotes.some((q) => q.status === 'ACCEPTED_BY_PATIENT')
    ).length;

    return apiSuccess({
      hospital,
      stats: {
        totalQuotes: quotes.length,
        acceptedQuotes: quotes.filter((q) => q.status === 'ACCEPTED_BY_PATIENT').length,
        pendingQuotes: quotes.filter((q) => q.status === 'SUBMITTED').length,
        activeInpatients: admittedInpatients,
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
