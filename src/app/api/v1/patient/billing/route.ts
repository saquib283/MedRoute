/**
 * MediRoute India — Patient Billing API Endpoint
 * GET  /api/v1/patient/billing — Retrieve invoices, normalized summary, totalsByCurrency, bankDetails, pendingClaims, and itemized medical bills
 * POST /api/v1/patient/billing — Submit wire/bank payment claim (default) or record simulated payment against an invoice
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';
import type { PaymentMethod } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createSlidingWindowStore } from '@/lib/api/rate-limit';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import { generateVerificationCode, computeSha256 } from '@/lib/legal/crypto-proof';
import { SUPPORTED_CURRENCIES } from '@/lib/currency/currencies';
import {
  GATEWAY_VERIFIED_PAYMENT_METHODS,
  convertCurrencyAmount,
  isDirectPatientPaymentSimulationEnabled,
  loadExchangeRates,
  notifyPaymentReferenceClaim,
  roundCurrencyAmount,
  sanitizeInvoiceForViewer,
  scrubInternalMarkers,
  syncCaseInvoiceTotals,
  syncCaseSettleBillSteps,
} from '@/lib/services/billing.service';

const BILLING_CLAIM_RATE_WINDOW_MS = 15 * 60 * 1000;
const BILLING_CLAIM_MAX_REQUESTS = 10;
const billingClaimRateLimiter = createSlidingWindowStore();

const ALLOWED_BILLING_PAYMENT_METHODS = [
  'CARD',
  'BANK_TRANSFER',
  'WIRE_TRANSFER',
  'INTERNATIONAL_WIRE',
  'UPI',
  'INSURANCE_DIRECT',
  'CASH',
] as const;

const REFERENCE_REQUIRED_METHODS = new Set<string>([
  'WIRE_TRANSFER',
  'BANK_TRANSFER',
  'INTERNATIONAL_WIRE',
  'INSURANCE_DIRECT',
]);

type BillingPaymentMethodInput = (typeof ALLOWED_BILLING_PAYMENT_METHODS)[number];
const DECIMAL_12_2_MAX = 9_999_999_999.99;

const patientBillingPaymentSchema = z.object({
  invoiceId: z.string().trim().min(1, 'invoiceId is required'),
  amount: z.coerce
    .number()
    .finite('Payment amount must be a finite number')
    .positive('Payment amount must be greater than zero')
    .min(0.01, 'Payment amount must be at least 0.01')
    .max(DECIMAL_12_2_MAX, `Payment amount cannot exceed ${DECIMAL_12_2_MAX}`),
  paymentMethod: z
    .enum(ALLOWED_BILLING_PAYMENT_METHODS)
    .default('INTERNATIONAL_WIRE'),
  notes: z.string().trim().max(2000).optional(),
  referenceNo: z.string().max(120).optional(),
});

function sanitizeReferenceNo(value: string): string {
  return Array.from(value)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join('')
    .trim();
}

function stripInternalMarkers(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  return scrubInternalMarkers(text);
}

function sanitizePatientInvoice(inv: Record<string, unknown>): Record<string, unknown> {
  const viewerClean = sanitizeInvoiceForViewer(inv, 'PATIENT');
  const {
    createdBy: _createdBy,
    idempotencyKey: _idempotencyKey,
    requestHash: _requestHash,
    payments,
    notes,
    ...rest
  } = viewerClean;
  void _createdBy;
  void _idempotencyKey;
  void _requestHash;

  const cleanedPayments = Array.isArray(payments)
    ? payments.map((p) => {
        if (!p || typeof p !== 'object') return p;
        const { recordedBy: _recordedBy, notes: pNotes, ...pRest } = p as Record<string, unknown>;
        void _recordedBy;
        return { ...pRest, notes: stripInternalMarkers(pNotes) };
      })
    : payments;

  return {
    ...rest,
    notes: stripInternalMarkers(notes),
    ...(cleanedPayments !== undefined ? { payments: cleanedPayments } : {}),
  };
}

function sanitizePatientBill(bill: Record<string, unknown>): Record<string, unknown> {
  const { storageKey: _storageKey, createdBy: _createdBy, notes, ...rest } = bill;
  void _storageKey;
  void _createdBy;
  return {
    ...rest,
    notes: stripInternalMarkers(notes),
  };
}

function getConfiguredBankDetails() {
  const bankName = process.env.BILLING_BANK_NAME?.trim();
  const accountName = process.env.BILLING_BANK_ACCOUNT_NAME?.trim();
  const accountNumber = process.env.BILLING_BANK_ACCOUNT_NUMBER?.trim();
  const swiftCode = process.env.BILLING_BANK_SWIFT_CODE?.trim();
  const ifscCode = process.env.BILLING_BANK_IFSC_CODE?.trim();
  const branch = process.env.BILLING_BANK_BRANCH?.trim() || null;
  const currency = process.env.BILLING_BANK_CURRENCY?.trim().toUpperCase() || 'INR';

  if (!bankName || !accountName || !accountNumber || (!swiftCode && !ifscCode)) {
    return null;
  }

  return {
    bankName,
    accountName,
    accountNumber,
    swiftCode: swiftCode || null,
    ifscCode: ifscCode || null,
    branch,
    currency,
  };
}

function toPrismaPaymentMethod(method: BillingPaymentMethodInput): PaymentMethod {
  if (method === 'WIRE_TRANSFER') return 'INTERNATIONAL_WIRE';
  if (method === 'INSURANCE_DIRECT') return 'BANK_TRANSFER';
  return method;
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const patient = await prisma.patient.findUnique({
      where: { userId: authUser!.userId },
      include: {
        cases: {
          include: {
            invoices: {
              where: { status: { not: 'DRAFT' } },
              include: {
                hospital: { select: { name: true, city: true } },
                lineItems: { orderBy: { sortOrder: 'asc' } },
                payments: { orderBy: { paidAt: 'desc' } },
              },
              orderBy: { installmentNumber: 'asc' },
            },
          },
        },
        medicalBills: {
          include: {
            hospital: { select: { id: true, name: true, city: true } },
            items: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient record not found', 404);
    }

    const [fxRates, pendingClaims] = await Promise.all([
      loadExchangeRates(prisma, { useBaseRates: true }),
      prisma.paymentClaim.findMany({
        where: {
          patientId: patient.id,
          status: 'PENDING_VERIFICATION',
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          invoiceId: true,
          medicalBillId: true,
          caseId: true,
          amount: true,
          currency: true,
          paymentMethod: true,
          referenceNo: true,
          notes: true,
          status: true,
          createdAt: true,
          invoice: { select: { invoiceNumber: true } },
          medicalBill: { select: { billNumber: true, title: true } },
        },
      }),
    ]);

    const allInvoices = patient.cases.flatMap((c) => c.invoices);
    const sanitizedInvoices = allInvoices.map((inv) =>
      sanitizePatientInvoice(inv as unknown as Record<string, unknown>)
    );
    const sanitizedBills = patient.medicalBills.map((bill) =>
      sanitizePatientBill(bill as unknown as Record<string, unknown>)
    );

    const activeInvoices = allInvoices.filter(
      (inv) => inv.status !== 'CANCELLED' && inv.status !== 'REFUNDED'
    );
    const activeBills = patient.medicalBills.filter((bill) => bill.status !== 'CANCELLED');

    const preferredCurrency = (patient.preferredCurrency || '').toUpperCase();
    const reportingCurrency =
      preferredCurrency && preferredCurrency in SUPPORTED_CURRENCIES
        ? preferredCurrency
        : (activeInvoices[0]?.currency || activeBills[0]?.currency || 'USD').toUpperCase();

    const totalsByCurrency: Record<
      string,
      {
        billed: number;
        paid: number;
        balanceDue: number;
        invoices: { billed: number; paid: number; balanceDue: number; count: number };
        bills: { billed: number; paid: number; balanceDue: number; count: number };
      }
    > = {};

    const ensureCurrencyBucket = (code: string) => {
      if (!totalsByCurrency[code]) {
        totalsByCurrency[code] = {
          billed: 0,
          paid: 0,
          balanceDue: 0,
          invoices: { billed: 0, paid: 0, balanceDue: 0, count: 0 },
          bills: { billed: 0, paid: 0, balanceDue: 0, count: 0 },
        };
      }
      return totalsByCurrency[code];
    };

    for (const inv of activeInvoices) {
      const code = (inv.currency || 'USD').toUpperCase();
      const bucket = ensureCurrencyBucket(code);
      const t = Number(inv.totalAmount);
      const p = Number(inv.paidAmount);
      const b = Number(inv.balanceDue);
      bucket.invoices.billed = roundCurrencyAmount(bucket.invoices.billed + t);
      bucket.invoices.paid = roundCurrencyAmount(bucket.invoices.paid + p);
      bucket.invoices.balanceDue = roundCurrencyAmount(bucket.invoices.balanceDue + b);
      bucket.invoices.count += 1;
      bucket.billed = roundCurrencyAmount(bucket.billed + t);
      bucket.paid = roundCurrencyAmount(bucket.paid + p);
      bucket.balanceDue = roundCurrencyAmount(bucket.balanceDue + b);
    }

    for (const bill of activeBills) {
      const code = (bill.currency || 'USD').toUpperCase();
      const bucket = ensureCurrencyBucket(code);
      const t = Number(bill.totalAmount);
      const p = Number(bill.paidAmount);
      const b = Math.max(0, roundCurrencyAmount(t - p));
      bucket.bills.billed = roundCurrencyAmount(bucket.bills.billed + t);
      bucket.bills.paid = roundCurrencyAmount(bucket.bills.paid + p);
      bucket.bills.balanceDue = roundCurrencyAmount(bucket.bills.balanceDue + b);
      bucket.bills.count += 1;
      bucket.billed = roundCurrencyAmount(bucket.billed + t);
      bucket.paid = roundCurrencyAmount(bucket.paid + p);
      bucket.balanceDue = roundCurrencyAmount(bucket.balanceDue + b);
    }

    const totalBilled = roundCurrencyAmount(
      activeInvoices.reduce(
        (sum, inv) =>
          sum +
          convertCurrencyAmount(Number(inv.totalAmount), inv.currency, reportingCurrency, fxRates),
        0
      )
    );
    const totalPaid = roundCurrencyAmount(
      activeInvoices.reduce(
        (sum, inv) =>
          sum +
          convertCurrencyAmount(Number(inv.paidAmount), inv.currency, reportingCurrency, fxRates),
        0
      )
    );
    const totalBalanceDue = roundCurrencyAmount(
      activeInvoices.reduce(
        (sum, inv) =>
          sum +
          convertCurrencyAmount(Number(inv.balanceDue), inv.currency, reportingCurrency, fxRates),
        0
      )
    );

    const paidMilestonesCount = activeInvoices.filter((inv) => inv.status === 'PAID').length;
    const totalMilestonesCount = activeInvoices.length;

    const billsTotalBilled = roundCurrencyAmount(
      activeBills.reduce(
        (sum, bill) =>
          sum +
          convertCurrencyAmount(Number(bill.totalAmount), bill.currency, reportingCurrency, fxRates),
        0
      )
    );
    const billsTotalPaid = roundCurrencyAmount(
      activeBills.reduce(
        (sum, bill) =>
          sum +
          convertCurrencyAmount(Number(bill.paidAmount), bill.currency, reportingCurrency, fxRates),
        0
      )
    );
    const billsTotalBalanceDue = roundCurrencyAmount(
      activeBills.reduce(
        (sum, bill) =>
          sum +
          convertCurrencyAmount(
            Math.max(0, Number(bill.totalAmount) - Number(bill.paidAmount)),
            bill.currency,
            reportingCurrency,
            fxRates
          ),
        0
      )
    );
    const paidBillsCount = activeBills.filter((bill) => bill.status === 'PAID').length;
    const totalBillsCount = activeBills.length;
    const combinedTotalCount = totalMilestonesCount + totalBillsCount;
    const combinedPaidCount = paidMilestonesCount + paidBillsCount;

    const bankDetails = getConfiguredBankDetails();

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: 'VIEW_PATIENT_BILLING',
      entityType: 'Patient',
      entityId: patient.id,
      newValue: {
        invoiceCount: sanitizedInvoices.length,
        billCount: sanitizedBills.length,
        pendingClaimsCount: pendingClaims.length,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || 'Unknown',
      requestMethod: 'GET',
      route: '/api/v1/patient/billing',
    });

    return apiSuccess({
      invoices: sanitizedInvoices,
      bills: sanitizedBills,
      pendingClaims,
      bankDetails,
      totalsByCurrency,
      summary: {
        totalBilled,
        totalPaid,
        totalBalanceDue,
        currency: reportingCurrency,
        paidMilestonesCount,
        totalMilestonesCount,
        progressPercent:
          totalMilestonesCount > 0
            ? Math.round((paidMilestonesCount / totalMilestonesCount) * 100)
            : 0,
        billsSummary: {
          totalBilled: billsTotalBilled,
          totalPaid: billsTotalPaid,
          totalBalanceDue: billsTotalBalanceDue,
          currency: reportingCurrency,
          paidBillsCount,
          totalBillsCount,
          progressPercent:
            totalBillsCount > 0 ? Math.round((paidBillsCount / totalBillsCount) * 100) : 0,
        },
        combinedProgressPercent:
          combinedTotalCount > 0 ? Math.round((combinedPaidCount / combinedTotalCount) * 100) : 0,
      },
    });
  } catch (err) {
    console.error('Failed to fetch patient billing ledger:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch billing data', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Only patients can submit patient invoice payments',
        403
      );
    }

    const retryAfterSec = billingClaimRateLimiter.check(
      authUser!.userId,
      BILLING_CLAIM_MAX_REQUESTS,
      BILLING_CLAIM_RATE_WINDOW_MS
    );
    if (retryAfterSec !== null) {
      const res = apiError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many payment submissions. Please try again later.',
        429
      );
      res.headers.set('Retry-After', String(retryAfterSec));
      return res;
    }

    const patient = await prisma.patient.findUnique({
      where: { userId: authUser!.userId },
      select: { id: true },
    });
    if (!patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient record not found', 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON body', 400);
    }
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON body', 400);
    }

    const parsed = patientBillingPaymentSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid payment payload',
        400
      );
    }

    const {
      invoiceId: trimmedInvoiceId,
      amount: paidAmountNumber,
      paymentMethod: normalizedMethod,
      notes,
      referenceNo,
    } = parsed.data;

    const prismaPaymentMethod = toPrismaPaymentMethod(normalizedMethod);
    const trimmedNotes = notes ? notes.trim() : null;
    const sanitizedRef = referenceNo ? sanitizeReferenceNo(referenceNo) : '';
    const extractedRef =
      sanitizedRef ||
      (trimmedNotes && trimmedNotes.startsWith('Ref:')
        ? sanitizeReferenceNo(trimmedNotes.slice(4)) || null
        : null);
    const paymentNote =
      trimmedNotes ||
      (normalizedMethod === 'INSURANCE_DIRECT'
        ? 'Insurance direct settlement submission (pending verification)'
        : 'Online international patient settlement');
    const ipAddress = getClientIP(request);
    const userAgent = request.headers.get('user-agent') || 'Unknown';

    if (!isDirectPatientPaymentSimulationEnabled()) {
      const invoice = await prisma.invoice.findUnique({
        where: { id: trimmedInvoiceId },
        include: {
          case: {
            select: {
              id: true,
              status: true,
              patientId: true,
              managerId: true,
              patient: { select: { assignedManagerId: true } },
            },
          },
        },
      });

      if (!invoice) {
        return apiError(ERROR_CODES.NOT_FOUND, 'Invoice not found', 404);
      }

      if (invoice.case.patientId !== patient.id) {
        return apiError(
          ERROR_CODES.FORBIDDEN,
          'You do not have permission to pay this invoice',
          403
        );
      }

      if (invoice.case.status === 'CLOSED') {
        return apiError(
          ERROR_CODES.CASE_ALREADY_CLOSED,
          'Cannot submit payment on a closed case',
          400
        );
      }

      if (['DRAFT', 'PAID', 'CANCELLED', 'REFUNDED'].includes(invoice.status)) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          `Cannot pay an invoice in ${invoice.status} status`,
          400
        );
      }

      const currentBalanceDue = Number(invoice.balanceDue);
      if (paidAmountNumber > currentBalanceDue + 0.01) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          `Payment amount exceeds remaining balance (${invoice.currency} ${currentBalanceDue.toFixed(2)})`,
          400
        );
      }

      const claimedAmount = roundCurrencyAmount(Math.min(paidAmountNumber, currentBalanceDue));

      if (GATEWAY_VERIFIED_PAYMENT_METHODS.has(normalizedMethod)) {
        await createChainedAuditLog({
          actorId: authUser!.userId,
          action: 'PATIENT_PAYMENT_VERIFICATION_REQUIRED',
          entityType: 'Invoice',
          entityId: invoice.id,
          newValue: {
            invoiceNumber: invoice.invoiceNumber,
            attemptedAmount: claimedAmount,
            currency: invoice.currency,
            paymentMethod: normalizedMethod,
          },
          ipAddress,
          userAgent,
          requestMethod: 'POST',
          route: '/api/v1/patient/billing',
          status: 'DENIED',
        });

        return apiError(
          'PAYMENT_VERIFICATION_REQUIRED',
          'Direct online self-settlement is disabled. Card and UPI payments must be verified via a configured payment gateway webhook, or please submit a wire/bank transfer reference for coordinator confirmation.',
          402
        );
      }

      if (REFERENCE_REQUIRED_METHODS.has(normalizedMethod) && !extractedRef) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          `A non-empty referenceNo (UTR / SWIFT / claim reference) is required for ${normalizedMethod}`,
          400
        );
      }

      const claimReference = generateVerificationCode('CLM');
      const storedReference = extractedRef || claimReference;

      const claimResult = await prisma.$transaction(async (tx) => {
        let existingConflict: 'PAID' | 'PENDING' | null = null;
        if (typeof tx.$queryRaw === 'function') {
          const [lockedClaims, lockedPayments] = await Promise.all([
            tx.$queryRaw<Array<{ id: string; status: string }>>`
              SELECT id, status FROM payment_claims WHERE reference_no = ${storedReference} FOR UPDATE
            `,
            tx.$queryRaw<Array<{ id: string }>>`
              SELECT id FROM payments WHERE reference_no = ${storedReference} FOR UPDATE
            `,
          ]);
          if (Array.isArray(lockedClaims) && Array.isArray(lockedPayments)) {
            if (
              lockedPayments.length > 0 ||
              lockedClaims.some((row) => row.status === 'APPROVED')
            ) {
              existingConflict = 'PAID';
            } else if (lockedClaims.some((row) => row.status === 'PENDING_VERIFICATION')) {
              existingConflict = 'PENDING';
            }
          } else {
            const [existingClaim, existingPayment] = await Promise.all([
              tx.paymentClaim.findFirst({
                where: {
                  referenceNo: storedReference,
                  status: { in: ['PENDING_VERIFICATION', 'APPROVED'] },
                },
                select: { id: true, status: true },
              }),
              tx.payment.findFirst({
                where: { referenceNo: storedReference },
                select: { id: true },
              }),
            ]);
            if (existingPayment || existingClaim?.status === 'APPROVED') {
              existingConflict = 'PAID';
            } else if (existingClaim) {
              existingConflict = 'PENDING';
            }
          }
        } else {
          const [existingClaim, existingPayment] = await Promise.all([
            tx.paymentClaim.findFirst({
              where: {
                referenceNo: storedReference,
                status: { in: ['PENDING_VERIFICATION', 'APPROVED'] },
              },
              select: { id: true, status: true },
            }),
            tx.payment.findFirst({
              where: { referenceNo: storedReference },
              select: { id: true },
            }),
          ]);
          if (existingPayment || existingClaim?.status === 'APPROVED') {
            existingConflict = 'PAID';
          } else if (existingClaim) {
            existingConflict = 'PENDING';
          }
        }

        if (existingConflict) {
          return { ok: false as const, conflict: existingConflict };
        }

        const created = await tx.paymentClaim.create({
          data: {
            invoiceId: invoice.id,
            patientId: patient.id,
            caseId: invoice.caseId,
            amount: claimedAmount,
            currency: (invoice.currency || 'USD').toUpperCase(),
            paymentMethod: normalizedMethod,
            referenceNo: storedReference,
            notes: paymentNote,
            status: 'PENDING_VERIFICATION',
          },
          select: {
            id: true,
            invoiceId: true,
            caseId: true,
            amount: true,
            currency: true,
            paymentMethod: true,
            referenceNo: true,
            notes: true,
            status: true,
            createdAt: true,
          },
        });
        return { ok: true as const, paymentClaim: created };
      });

      if (!claimResult.ok) {
        return apiError(
          ERROR_CODES.CONFLICT,
          claimResult.conflict === 'PAID'
            ? 'This payment reference number has already been verified and applied'
            : 'A pending payment claim with this reference number already exists',
          409
        );
      }

      const paymentClaim = claimResult.paymentClaim;

      await notifyPaymentReferenceClaim({
        patientUserId: authUser!.userId,
        managerId: invoice.case.managerId || invoice.case.patient?.assignedManagerId || null,
        referenceLabel: invoice.invoiceNumber || invoice.id,
        claimReference,
        claimedAmount,
        currency: invoice.currency,
        paymentMethod: normalizedMethod,
        externalReference: storedReference,
      });

      await createChainedAuditLog({
        actorId: authUser!.userId,
        action: 'PATIENT_PAYMENT_REFERENCE_SUBMITTED',
        entityType: 'PaymentClaim',
        entityId: paymentClaim.id,
        newValue: {
          status: 'PENDING_VERIFICATION',
          claimReference,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          claimedAmount,
          currency: invoice.currency,
          paymentMethod: normalizedMethod,
          referenceNo: storedReference,
          notes: paymentNote,
        },
        ipAddress,
        userAgent,
        requestMethod: 'POST',
        route: '/api/v1/patient/billing',
      });

      return apiSuccess(
        {
          status: 'PENDING_VERIFICATION',
          claimReference,
          paymentClaim,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          claimedAmount,
          currency: invoice.currency,
          paymentMethod: normalizedMethod,
          referenceNo: storedReference,
          message:
            'Your payment reference has been submitted for verification. Your invoice balance will update once our finance coordinator confirms receipt.',
        },
        undefined,
        202
      );
    }

    const transactionRef = generateVerificationCode('TXN');
    const signedAt = new Date();
    const geoCountry =
      request.headers.get('cf-ipcountry') || request.headers.get('x-vercel-ip-country') || null;

    const txResult = await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findUnique({
        where: { id: trimmedInvoiceId },
        include: { case: { select: { id: true, status: true, patientId: true } } },
      });

      if (!invoice) {
        return {
          ok: false as const,
          code: ERROR_CODES.NOT_FOUND,
          message: 'Invoice not found',
          status: 404,
        };
      }

      if (invoice.case.patientId !== patient.id) {
        return {
          ok: false as const,
          code: ERROR_CODES.FORBIDDEN,
          message: 'You do not have permission to pay this invoice',
          status: 403,
        };
      }

      if (invoice.case.status === 'CLOSED') {
        return {
          ok: false as const,
          code: ERROR_CODES.CASE_ALREADY_CLOSED,
          message: 'Cannot pay an invoice on a closed case',
          status: 400,
        };
      }

      if (['DRAFT', 'PAID', 'CANCELLED', 'REFUNDED'].includes(invoice.status)) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Cannot pay an invoice in ${invoice.status} status`,
          status: 400,
        };
      }

      const currentBalanceDue = Number(invoice.balanceDue);
      if (paidAmountNumber > currentBalanceDue + 0.01) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Payment amount exceeds remaining balance (${invoice.currency} ${currentBalanceDue.toFixed(2)})`,
          status: 400,
        };
      }

      const cappedPayment = roundCurrencyAmount(Math.min(paidAmountNumber, currentBalanceDue));
      const newPaidTotal = roundCurrencyAmount(Number(invoice.paidAmount) + cappedPayment);
      const newBalanceDue = Math.max(
        0,
        roundCurrencyAmount(Number(invoice.totalAmount) - newPaidTotal)
      );
      const newStatus = newBalanceDue <= 0.01 ? 'PAID' : 'PARTIALLY_PAID';
      const normalizedBalanceDue = newStatus === 'PAID' ? 0 : newBalanceDue;

      const conditionalUpdate = await tx.invoice.updateMany({
        where: {
          id: invoice.id,
          status: invoice.status,
          paidAmount: invoice.paidAmount,
        },
        data: {
          paidAmount: newPaidTotal,
          balanceDue: normalizedBalanceDue,
          status: newStatus,
        },
      });

      if (conditionalUpdate.count === 0) {
        return {
          ok: false as const,
          code: ERROR_CODES.CONFLICT,
          message: 'Invoice balance changed concurrently. Please refresh and try again.',
          status: 409,
        };
      }

      const createdPayment = await tx.payment.create({
        data: {
          invoiceId: invoice.id,
          amount: cappedPayment,
          paymentMethod: prismaPaymentMethod,
          referenceNo: transactionRef,
          isSimulated: true,
          paidAt: signedAt,
          notes: paymentNote,
          recordedBy: authUser!.userId,
        },
      });

      const inv = await tx.invoice.findUnique({ where: { id: invoice.id } });

      await syncCaseInvoiceTotals(tx, invoice.caseId);

      if (newStatus === 'PAID') {
        await syncCaseSettleBillSteps(tx, invoice.caseId);
      }

      const statement = `Simulated payment of ${invoice.currency} ${cappedPayment} settled for invoice ${invoice.invoiceNumber}. Milestone: ${invoice.milestoneName || 'Full Payment'}. Reference: ${transactionRef}.`;
      const documentHash = computeSha256({
        invoiceNumber: invoice.invoiceNumber,
        transactionRef,
        amountPaid: cappedPayment,
        currency: invoice.currency,
        timestamp: signedAt.toISOString(),
        signerEmail: authUser!.email,
        simulated: true,
      });
      const verificationCode = generateVerificationCode('MR-RCPT');

      const proofReceipt = await tx.legalConsent.create({
        data: {
          verificationCode,
          consentType: 'FINANCIAL_TERMS_AGREEMENT',
          caseId: invoice.caseId,
          patientId: invoice.case.patientId,
          entityType: 'Invoice',
          entityId: invoice.id,
          documentHash,
          signerFullName: authUser!.fullName || 'International Patient',
          signerEmail: authUser!.email,
          signerRole: authUser!.role,
          statement,
          ipAddress,
          userAgent,
          geoCountry,
          signedAt,
        },
      });

      return {
        ok: true as const,
        invoice,
        payment: createdPayment,
        updatedInvoice: inv,
        proofReceipt,
        cappedPayment,
        newStatus,
      };
    });

    if (!txResult.ok) {
      return apiError(txResult.code, txResult.message, txResult.status);
    }

    const { invoice, payment, updatedInvoice, proofReceipt, cappedPayment, newStatus } = txResult;

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: 'PATIENT_PAYMENT_PROCESSED',
      entityType: 'Payment',
      entityId: payment.id,
      newValue: {
        invoiceNumber: invoice.invoiceNumber,
        amount: cappedPayment,
        currency: invoice.currency,
        paymentMethod: normalizedMethod,
        newStatus,
        isSimulated: true,
        proofCode: proofReceipt.verificationCode,
      },
      ipAddress,
      userAgent,
      requestMethod: 'POST',
      route: '/api/v1/patient/billing',
    });

    const { recordedBy: _recordedBy, ...safePayment } = payment as Record<string, unknown>;
    void _recordedBy;

    return apiSuccess(
      {
        payment: safePayment,
        invoice: updatedInvoice
          ? sanitizePatientInvoice(updatedInvoice as unknown as Record<string, unknown>)
          : null,
        proofReceipt,
      },
      undefined,
      201
    );
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === 'P2034') {
      return apiError(
        ERROR_CODES.CONFLICT,
        'A payment claim with this reference number is being processed. Please retry.',
        409
      );
    }
    console.error('Failed to process patient payment:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to process payment', 500);
  }
}
