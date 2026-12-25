/**
 * Afzal Healthcare — Medical Billing & Dual Settlement Service
 * Handles manager billing metadata, status derivation, manager/admin invoice updates,
 * patient balance payments, and automatic SETTLE_BILL clinical pathway completion.
 */

import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { BASE_CURRENCY, DEFAULT_EXCHANGE_RATES } from '@/lib/currency/currencies';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import type { ServiceResult } from '@/lib/services/clinical-pathway.service';

function hasOwn<T extends object>(obj: T, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function stripControlChars(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 32 && code !== 127) {
      out += value[i];
    }
  }
  return out.trim();
}

export function scrubInternalMarkers(notes: string): string | null {
  const cleaned = notes
    .replace(/\s*\[idempotency:[^\]]*\]/gi, '')
    .replace(/\s*\[internal[^\]]*\]/gi, '')
    .replace(/\s*\[SIMULATED[^\]]*\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function roundCurrencyAmount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + (value >= 0 ? 1e-9 : -1e-9)) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export interface ExchangeRateDbClient {
  systemConfig?: {
    findUnique?: (args: Prisma.SystemConfigFindUniqueArgs) => Promise<{ value: string } | null>;
  };
  exchangeRate?: {
    findMany?: (
      args?: Prisma.ExchangeRateFindManyArgs
    ) => Promise<Array<{ toCurrency: string; rate: Prisma.Decimal | number; markupPercent: Prisma.Decimal | number | null }>>;
  };
}

export interface LoadExchangeRatesOptions {
  useBaseRates?: boolean;
  failClosed?: boolean;
}

/**
 * Load exchange rates (1 INR = X target) from DB ExchangeRate table,
 * falling back to global forexMarkupPercent when a row's markupPercent is 0 or null.
 * Pass `{ useBaseRates: true }` for accounting/reporting/commission normalization
 * so display spreads never understate revenue or distort flat/min/max fees.
 */
export async function loadExchangeRates(
  dbClient: ExchangeRateDbClient = prisma,
  options: LoadExchangeRatesOptions = {}
): Promise<Record<string, number>> {
  const { useBaseRates = false, failClosed = false } = options;
  const rates: Record<string, number> = { ...DEFAULT_EXCHANGE_RATES, [BASE_CURRENCY]: 1 };

  try {
    let globalMarkup = 0;
    if (!useBaseRates && typeof dbClient?.systemConfig?.findUnique === 'function') {
      const markupConfig = await dbClient.systemConfig.findUnique({
        where: { key: 'forexMarkupPercent' },
      });
      const parsedGlobal = markupConfig?.value ? parseFloat(markupConfig.value) : 0;
      if (Number.isFinite(parsedGlobal) && parsedGlobal > 0 && parsedGlobal <= 25) {
        globalMarkup = parsedGlobal;
      }
    }

    if (typeof dbClient?.exchangeRate?.findMany === 'function') {
      const dbRates = await dbClient.exchangeRate.findMany({
        select: { toCurrency: true, rate: true, markupPercent: true },
      });
      if (Array.isArray(dbRates)) {
        for (const row of dbRates) {
          const code = row.toCurrency?.trim().toUpperCase();
          const numRate = Number(row.rate);
          if (code && Number.isFinite(numRate) && numRate > 0) {
            if (code === BASE_CURRENCY) {
              rates[code] = 1;
              continue;
            }
            if (useBaseRates) {
              rates[code] = numRate;
              continue;
            }
            const rawMarkup =
              row.markupPercent !== null && row.markupPercent !== undefined
                ? Number(row.markupPercent)
                : 0;
            const markup =
              Number.isFinite(rawMarkup) && rawMarkup > 0 ? rawMarkup : globalMarkup;
            rates[code] = markup > 0 ? numRate * (1 + markup / 100) : numRate;
          }
        }
      }
    }
  } catch (err) {
    if (failClosed) {
      throw err;
    }
    console.warn('[FX] Falling back to DEFAULT_EXCHANGE_RATES:', err);
  }
  return rates;
}

/**
 * Convert an amount between currencies using an INR-pivoted rates map (1 INR = X target).
 * Throws explicitly on unknown currency codes rather than silently distorting 1:1 with INR.
 */
export function convertCurrencyAmount(
  amount: number,
  fromCurrency: string | null | undefined,
  toCurrency: string,
  rates: Record<string, number> = DEFAULT_EXCHANGE_RATES
): number {
  if (!Number.isFinite(amount)) {
    throw new Error(`Invalid monetary amount for currency conversion: ${String(amount)}`);
  }
  const from = (fromCurrency || BASE_CURRENCY).trim().toUpperCase();
  const to = (toCurrency || BASE_CURRENCY).trim().toUpperCase();
  if (from === to) return amount;

  const resolveRate = (code: string): number => {
    if (code === BASE_CURRENCY) return 1;
    const candidate = hasOwn(rates, code)
      ? rates[code]
      : hasOwn(DEFAULT_EXCHANGE_RATES, code)
      ? DEFAULT_EXCHANGE_RATES[code]
      : undefined;
    if (candidate === undefined || !Number.isFinite(candidate) || candidate <= 0) {
      throw new Error(`Unsupported or missing exchange rate for currency: ${code}`);
    }
    return candidate;
  };

  const fromRate = resolveRate(from);
  const toRate = resolveRate(to);

  if (amount === 0) return 0;
  const amountInInr = amount / fromRate;
  return amountInInr * toRate;
}

/**
 * Recompute and persist Case.totalBilledAmount and Case.totalPaidAmount in INR
 * from active invoices (excluding DRAFT, CANCELLED, and REFUNDED).
 */
export async function syncCaseInvoiceTotals(
  client: ExchangeRateDbClient & {
    invoice: {
      findMany: (
        args: Prisma.InvoiceFindManyArgs
      ) => Promise<
        Array<{
          totalAmount: Prisma.Decimal | number;
          paidAmount: Prisma.Decimal | number;
          currency?: string | null;
          status?: string;
        }>
      >;
    };
    case: {
      update: (args: Prisma.CaseUpdateArgs) => Promise<unknown>;
    };
  },
  caseId: string
): Promise<void> {
  if (
    typeof client?.invoice?.findMany !== 'function' ||
    typeof client?.case?.update !== 'function'
  ) {
    return;
  }
  const caseInvoices = await client.invoice.findMany({
    where: {
      caseId,
      status: { notIn: ['DRAFT', 'CANCELLED', 'REFUNDED'] },
    },
    select: { totalAmount: true, paidAmount: true, currency: true, status: true },
  });

  const needsFx = caseInvoices.some(
    (inv) => (inv.currency || BASE_CURRENCY).trim().toUpperCase() !== BASE_CURRENCY
  );
  const fxRates = needsFx
    ? await loadExchangeRates(client, { useBaseRates: true })
    : DEFAULT_EXCHANGE_RATES;

  const totalBilled = roundCurrencyAmount(
    caseInvoices.reduce((sum, inv) => {
      const amt = Number(inv.totalAmount) || 0;
      const currency = (inv.currency || BASE_CURRENCY).trim().toUpperCase();
      return sum + convertCurrencyAmount(amt, currency, BASE_CURRENCY, fxRates);
    }, 0)
  );
  const totalPaid = roundCurrencyAmount(
    caseInvoices.reduce((sum, inv) => {
      const amt = Number(inv.paidAmount) || 0;
      const currency = (inv.currency || BASE_CURRENCY).trim().toUpperCase();
      return sum + convertCurrencyAmount(amt, currency, BASE_CURRENCY, fxRates);
    }, 0)
  );
  await client.case.update({
    where: { id: caseId },
    data: {
      totalBilledAmount: totalBilled,
      totalPaidAmount: totalPaid,
    },
  });
}

export interface VerifiedBankDetails {
  beneficiaryName: string;
  bankName: string;
  accountNumber: string;
  ifscOrRoutingCode: string | null;
  swiftCode: string | null;
  iban: string | null;
  branchAddress: string | null;
  currency: string;
}

/**
 * Load verified wire-transfer beneficiary details exclusively from environment configuration.
 * Returns null when required BILLING_BANK_* variables are not configured.
 */
export function getVerifiedBankDetails(): VerifiedBankDetails | null {
  const beneficiaryName = (
    process.env.BILLING_BANK_ACCOUNT_NAME || process.env.BILLING_BANK_BENEFICIARY_NAME
  )?.trim();
  const bankName = process.env.BILLING_BANK_NAME?.trim();
  const accountNumber = process.env.BILLING_BANK_ACCOUNT_NUMBER?.trim();
  if (!beneficiaryName || !bankName || !accountNumber) {
    return null;
  }
  return {
    beneficiaryName,
    bankName,
    accountNumber,
    ifscOrRoutingCode: process.env.BILLING_BANK_IFSC_CODE?.trim() || null,
    swiftCode: process.env.BILLING_BANK_SWIFT_CODE?.trim() || null,
    iban: process.env.BILLING_BANK_IBAN?.trim() || null,
    branchAddress:
      (process.env.BILLING_BANK_BRANCH || process.env.BILLING_BANK_BRANCH_ADDRESS)?.trim() || null,
    currency: (process.env.BILLING_BANK_CURRENCY?.trim() || BASE_CURRENCY).toUpperCase(),
  };
}

export const BILL_STATUSES = [
  'PENDING',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'CANCELLED',
] as const;

export const PATIENT_PAYMENT_METHODS = [
  'CARD',
  'UPI',
  'BANK_TRANSFER',
  'WIRE_TRANSFER',
  'INTERNATIONAL_WIRE',
  'CASH',
  'INSURANCE_DIRECT',
] as const;

export const GATEWAY_VERIFIED_PAYMENT_METHODS = new Set<string>(['CARD', 'UPI']);

export const MANUAL_CLAIM_PAYMENT_METHODS = new Set<string>([
  'BANK_TRANSFER',
  'WIRE_TRANSFER',
  'INTERNATIONAL_WIRE',
  'CASH',
  'INSURANCE_DIRECT',
]);

export const ALLOWED_BILL_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  PENDING: new Set(['PENDING', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED']),
  PARTIALLY_PAID: new Set(['PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED']),
  OVERDUE: new Set(['OVERDUE', 'PARTIALLY_PAID', 'PAID', 'CANCELLED']),
  PAID: new Set(['PAID']),
  CANCELLED: new Set(['CANCELLED']),
};

export function isDirectPatientPaymentSimulationEnabled(): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.ALLOW_DIRECT_PATIENT_PAY_SIMULATION === 'true'
  );
}

export async function notifyPaymentReferenceClaim(params: {
  patientUserId: string;
  managerId?: string | null;
  referenceLabel: string;
  claimReference: string;
  claimedAmount: number;
  currency: string;
  paymentMethod: string;
  externalReference?: string | null;
}): Promise<void> {
  if (typeof prisma?.notification?.create !== 'function') {
    return;
  }

  const refSuffix = params.externalReference ? ` (Ref: ${params.externalReference})` : '';
  const staffRecipients = new Set<string>();

  if (params.managerId) {
    staffRecipients.add(params.managerId);
  } else if (typeof prisma?.user?.findMany === 'function') {
    const admins = await prisma.user.findMany({
      where: { role: 'ADMIN', isActive: true },
      select: { id: true },
      take: 5,
    });
    for (const admin of admins) {
      staffRecipients.add(admin.id);
    }
  }

  const ops: Promise<unknown>[] = [];
  for (const staffId of staffRecipients) {
    ops.push(
      prisma.notification.create({
        data: {
          userId: staffId,
          channel: 'IN_APP',
          title: `Payment Verification Required: ${params.referenceLabel}`,
          body: `Patient submitted a ${params.paymentMethod} payment reference claim (${params.claimReference}) for ${params.currency} ${params.claimedAmount.toFixed(2)}${refSuffix}. Verify receipt before settling.`,
          triggerEvent: 'PAYMENT_REFERENCE_SUBMITTED',
        },
      })
    );
  }

  ops.push(
    prisma.notification.create({
      data: {
        userId: params.patientUserId,
        channel: 'IN_APP',
        title: `Payment Reference Submitted: ${params.referenceLabel}`,
        body: `Your ${params.paymentMethod} payment reference claim (${params.claimReference}) for ${params.currency} ${params.claimedAmount.toFixed(2)}${refSuffix} is PENDING_VERIFICATION. Your balance will update once confirmed by our coordinator.`,
        triggerEvent: 'PAYMENT_REFERENCE_SUBMITTED',
      },
    })
  );

  await Promise.all(ops);
}

/**
 * Strip B2B partner commission margins and settlement payouts from Invoice payloads
 * for everyone except ADMIN viewers, and strip internal/audit fields for PATIENT viewers.
 */
export function sanitizeInvoiceForViewer<T extends Record<string, unknown>>(
  invoice: T,
  role?: string | null
): Record<string, unknown> {
  if (role === 'ADMIN') {
    return invoice;
  }
  const {
    commissionRate: _commissionRate,
    commissionAmount: _commissionAmount,
    hotelCommissionRate: _hotelCommissionRate,
    hotelCommissionAmount: _hotelCommissionAmount,
    facilitationFeeAmount: _facilitationFeeAmount,
    settlements: _settlements,
    ...rest
  } = invoice as T & {
    commissionRate?: unknown;
    commissionAmount?: unknown;
    hotelCommissionRate?: unknown;
    hotelCommissionAmount?: unknown;
    facilitationFeeAmount?: unknown;
    settlements?: unknown;
  };
  void _commissionRate;
  void _commissionAmount;
  void _hotelCommissionRate;
  void _hotelCommissionAmount;
  void _facilitationFeeAmount;
  void _settlements;

  if (role === 'PATIENT') {
    const {
      createdBy: _createdBy,
      requestHash: _requestHash,
      idempotencyKey: _idempotencyKey,
      ...patientSafe
    } = rest as Record<string, unknown> & {
      createdBy?: unknown;
      requestHash?: unknown;
      idempotencyKey?: unknown;
    };
    void _createdBy;
    void _requestHash;
    void _idempotencyKey;

    if (Array.isArray(patientSafe.payments)) {
      patientSafe.payments = patientSafe.payments.map((payment) => {
        if (!payment || typeof payment !== 'object') return payment;
        const {
          recordedBy: _recordedBy,
          idempotencyKey: _payIdempotencyKey,
          notes: paymentNotes,
          ...paymentRest
        } = payment as Record<string, unknown> & {
          recordedBy?: unknown;
          idempotencyKey?: unknown;
          notes?: unknown;
        };
        void _recordedBy;
        void _payIdempotencyKey;
        return {
          ...paymentRest,
          ...(typeof paymentNotes === 'string'
            ? { notes: scrubInternalMarkers(paymentNotes) }
            : paymentNotes !== undefined
              ? { notes: paymentNotes }
              : {}),
        };
      });
    }

    if (typeof patientSafe.notes === 'string') {
      patientSafe.notes = scrubInternalMarkers(patientSafe.notes);
    }

    return patientSafe;
  }

  return rest;
}

/**
 * Strip internal storage/author metadata and internal note markers from MedicalBill payloads for PATIENT viewers.
 */
export function sanitizeMedicalBillForViewer<T extends Record<string, unknown>>(
  bill: T,
  role?: string | null
): Record<string, unknown> {
  if (role !== 'PATIENT') {
    return bill;
  }
  const {
    storageKey: _storageKey,
    createdBy: _createdBy,
    internalNotes: _internalNotes,
    ...rest
  } = bill as T & {
    storageKey?: unknown;
    createdBy?: unknown;
    internalNotes?: unknown;
  };
  void _storageKey;
  void _createdBy;
  void _internalNotes;

  if (typeof rest.notes === 'string') {
    (rest as Record<string, unknown>).notes = scrubInternalMarkers(rest.notes);
  }

  return rest;
}

export interface UpdateMedicalBillParams {
  billId: unknown;
  paymentAmount?: unknown;
  paidAmount?: unknown;
  status?: unknown;
  dueDate?: unknown;
  notes?: unknown;
  hospitalId?: unknown;
  actor: { userId: string; role: string; ipAddress?: string; userAgent?: string };
}

export interface PayPatientBillParams {
  billId: unknown;
  amount: unknown;
  paymentMethod: unknown;
  referenceNo?: unknown;
  actor: { userId: string; role: string; ipAddress?: string; userAgent?: string };
}

export type PatientPaymentServiceResult =
  | {
      ok: true;
      status: 200 | 202;
      data:
        | { bill: unknown }
        | {
            status: 'PENDING_VERIFICATION';
            claimReference: string;
            billId: string;
            billNumber: string;
            claimedAmount: number;
            currency: string;
            paymentMethod: string;
            referenceNo: string | null;
            message: string;
          };
    }
  | { ok: false; code: string; message: string; status: number };

interface BillingTxClient {
  medicalBill?: {
    count: (args: Prisma.MedicalBillCountArgs) => Promise<number>;
  };
  invoice?: {
    count: (args: Prisma.InvoiceCountArgs) => Promise<number>;
  };
  clinicalStep?: {
    updateMany: (args: Prisma.ClinicalStepUpdateManyArgs) => Promise<unknown>;
  };
}

const optionalNullableString = z
  .string()
  .trim()
  .max(5000)
  .nullable()
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    return val.length > 0 ? val : null;
  });

const optionalNullableId = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    return val.length > 0 ? val : null;
  });

const optionalNullableDate = z
  .union([z.string(), z.date()])
  .nullable()
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (val instanceof Date) {
      if (Number.isNaN(val.getTime())) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid dueDate' });
        return z.NEVER;
      }
      return val;
    }
    const trimmed = val.trim();
    if (!trimmed) return null;
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid dueDate' });
      return z.NEVER;
    }
    return parsed;
  });

const updateMedicalBillSchema = z
  .object({
    billId: z.string().trim().min(1, 'billId is required'),
    paymentAmount: z.number().finite().min(0.01, 'paymentAmount must be at least 0.01').optional(),
    paidAmount: z.number().finite().min(0, 'paidAmount cannot be negative').optional(),
    status: z.enum(BILL_STATUSES).optional(),
    dueDate: optionalNullableDate,
    notes: optionalNullableString,
    hospitalId: optionalNullableId,
  })
  .refine(
    (data) => !(data.paymentAmount !== undefined && data.paidAmount !== undefined),
    { message: 'Provide either paymentAmount or paidAmount, not both' }
  );

const payPatientBillSchema = z.object({
  billId: z.string().trim().min(1, 'billId is required'),
  amount: z.number().finite().min(0.01, 'Payment amount must be at least 0.01'),
  paymentMethod: z.enum(PATIENT_PAYMENT_METHODS),
  referenceNo: z
    .string()
    .max(120)
    .transform(stripControlChars)
    .optional(),
});

/**
 * Derive consistent MedicalBill status from totalAmount, paidAmount, and optional requestedStatus.
 */
export function deriveBillStatus(
  totalAmount: number,
  paidAmount: number,
  requestedStatus?: string
): string {
  if (requestedStatus === 'CANCELLED') {
    return 'CANCELLED';
  }
  if (totalAmount > 0 && paidAmount >= totalAmount) {
    return 'PAID';
  }
  if (paidAmount > 0 && paidAmount < totalAmount) {
    return requestedStatus === 'OVERDUE' ? 'OVERDUE' : 'PARTIALLY_PAID';
  }
  return requestedStatus === 'OVERDUE' ? 'OVERDUE' : 'PENDING';
}

/**
 * Auto-complete pending SETTLE_BILL clinical pathway steps only when ALL non-cancelled
 * MedicalBills AND non-DRAFT/CANCELLED/REFUNDED Invoices on the case are settled.
 */
export async function syncCaseSettleBillSteps(
  tx: BillingTxClient,
  caseId: string
): Promise<void> {
  if (typeof tx?.clinicalStep?.updateMany !== 'function') {
    return;
  }

  let paidBills = 0;
  if (typeof tx?.medicalBill?.count === 'function') {
    const unpaidBills = await tx.medicalBill.count({
      where: {
        caseId,
        status: { notIn: ['PAID', 'CANCELLED'] },
      },
    });
    if (unpaidBills !== 0) {
      return;
    }
    paidBills = await tx.medicalBill.count({
      where: {
        caseId,
        status: 'PAID',
      },
    });
  }

  let paidInvoices = 0;
  if (typeof tx?.invoice?.count === 'function') {
    const unpaidInvoices = await tx.invoice.count({
      where: {
        caseId,
        status: { notIn: ['DRAFT', 'CANCELLED', 'REFUNDED'] },
        OR: [
          { status: { not: 'PAID' } },
          { balanceDue: { gte: 0.01 } },
        ],
      },
    });
    if (unpaidInvoices !== 0) {
      return;
    }
    paidInvoices = await tx.invoice.count({
      where: {
        caseId,
        status: 'PAID',
      },
    });
  }

  if (paidBills + paidInvoices > 0) {
    await tx.clinicalStep.updateMany({
      where: {
        caseId,
        actionType: 'SETTLE_BILL',
        status: { not: 'COMPLETED' },
      },
      data: {
        status: 'COMPLETED',
        completedAt: new Date(),
      },
    });
  }
}

/**
 * Fetch open patient cases (scoped for MANAGER, all for ADMIN) and active partner hospitals.
 */
export async function getManagerBillingMetadata(actor: {
  userId: string;
  role: string;
}): Promise<{ cases: unknown[]; hospitals: unknown[] }> {
  const caseWhere: Prisma.CaseWhereInput =
    actor.role === 'MANAGER'
      ? {
          status: { not: 'CLOSED' },
          OR: [
            { managerId: actor.userId },
            { patient: { assignedManagerId: actor.userId } },
          ],
        }
      : { status: { not: 'CLOSED' } };

  const [cases, hospitals] = await Promise.all([
    prisma.case.findMany({
      where: caseWhere,
      select: {
        id: true,
        patientId: true,
        status: true,
        createdAt: true,
        patient: {
          select: {
            id: true,
            user: {
              select: {
                fullName: true,
                email: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.hospital.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        city: true,
      },
      orderBy: { name: 'asc' },
    }),
  ]);

  return { cases, hospitals };
}

/**
 * Update a medical bill (record payment increment, explicit paidAmount, status, dueDate, notes, or hospitalId).
 * Restricted to assigned MANAGER or ADMIN. Reads and validates balance/status atomically inside $transaction.
 */
export async function updateMedicalBill(
  params: UpdateMedicalBillParams
): Promise<ServiceResult<{ bill: unknown }>> {
  const { actor } = params;

  if (actor.role !== 'MANAGER' && actor.role !== 'ADMIN') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Manager or Admin access required',
      status: 403,
    };
  }

  const parsed = updateMedicalBillSchema.safeParse({
    billId: params.billId,
    paymentAmount: params.paymentAmount,
    paidAmount: params.paidAmount,
    status: params.status,
    dueDate: params.dueDate,
    notes: params.notes,
    hospitalId: params.hospitalId,
  });

  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid bill update payload',
      status: 400,
    };
  }

  const data = parsed.data;

  if (data.hospitalId !== undefined && data.hospitalId !== null) {
    const hospital = await prisma.hospital.findUnique({
      where: { id: data.hospitalId },
      select: { id: true },
    });
    if (!hospital) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Hospital not found',
        status: 400,
      };
    }
  }

  const txResult = await prisma.$transaction(async (tx) => {
    const bill = await tx.medicalBill.findUnique({
      where: { id: data.billId },
      include: {
        case: { select: { id: true, managerId: true, status: true } },
        patient: { select: { id: true, assignedManagerId: true } },
      },
    });

    if (!bill) {
      return {
        ok: false as const,
        code: ERROR_CODES.NOT_FOUND,
        message: 'Medical bill not found',
        status: 404,
      };
    }

    const isAuthorized =
      actor.role === 'ADMIN' ||
      bill.case.managerId === actor.userId ||
      bill.patient.assignedManagerId === actor.userId;

    if (!isAuthorized) {
      return {
        ok: false as const,
        code: ERROR_CODES.FORBIDDEN,
        message: 'You are not authorized to update this medical bill',
        status: 403,
      };
    }

    if (actor.role === 'MANAGER' && bill.case.status === 'CLOSED') {
      return {
        ok: false as const,
        code: ERROR_CODES.CASE_ALREADY_CLOSED,
        message: 'Cannot update a medical bill on a closed case',
        status: 400,
      };
    }

    const totalAmount = Number(bill.totalAmount);
    const currentPaid = Number(bill.paidAmount);

    if (
      bill.status === 'CANCELLED' &&
      data.status !== undefined &&
      data.status !== 'CANCELLED'
    ) {
      return {
        ok: false as const,
        code: ERROR_CODES.INVALID_STATUS_TRANSITION,
        message: 'Cannot reactivate a cancelled bill',
        status: 400,
      };
    }

    if (
      bill.status === 'PAID' &&
      data.status !== undefined &&
      data.status !== 'PAID'
    ) {
      return {
        ok: false as const,
        code: ERROR_CODES.INVALID_STATUS_TRANSITION,
        message: 'Cannot change status of a paid bill',
        status: 400,
      };
    }

    if (
      (bill.status === 'PAID' || bill.status === 'CANCELLED') &&
      (data.dueDate !== undefined || data.hospitalId !== undefined)
    ) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: `Cannot modify dueDate or hospitalId on a ${bill.status} bill`,
        status: 400,
      };
    }

    if (data.paymentAmount !== undefined && roundCurrencyAmount(data.paymentAmount) < 0.01) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'paymentAmount must be at least 0.01',
        status: 400,
      };
    }

    if (
      bill.status === 'CANCELLED' &&
      (data.paymentAmount !== undefined ||
        (data.paidAmount !== undefined && Math.abs(data.paidAmount - currentPaid) > 0.005))
    ) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Cannot record payment on a cancelled bill',
        status: 400,
      };
    }

    if (bill.status === 'PAID' && data.paymentAmount !== undefined) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Cannot record payment on an already paid bill',
        status: 400,
      };
    }

    const rawNextPaid =
      data.paymentAmount !== undefined
        ? currentPaid + data.paymentAmount
        : data.paidAmount !== undefined
        ? data.paidAmount
        : currentPaid;

    if (rawNextPaid < currentPaid - 1e-6) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Paid amount cannot be lowered',
        status: 400,
      };
    }

    if (rawNextPaid < 0 || rawNextPaid > totalAmount + 0.005) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Paid amount cannot exceed total invoice amount',
        status: 400,
      };
    }

    const nextPaid = Math.min(totalAmount, roundCurrencyAmount(rawNextPaid));

    if (data.status === 'CANCELLED' && (currentPaid > 0 || nextPaid > 0)) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Cannot cancel a bill with recorded payments',
        status: 400,
      };
    }

    const effectiveRequestedStatus =
      data.status ??
      (bill.status === 'CANCELLED' || bill.status === 'OVERDUE'
        ? bill.status
        : undefined);
    const nextStatus = deriveBillStatus(totalAmount, nextPaid, effectiveRequestedStatus);

    const allowedNext = hasOwn(ALLOWED_BILL_TRANSITIONS, bill.status)
      ? ALLOWED_BILL_TRANSITIONS[bill.status]
      : null;
    if (allowedNext && !allowedNext.has(nextStatus)) {
      return {
        ok: false as const,
        code: ERROR_CODES.INVALID_STATUS_TRANSITION,
        message: `Invalid bill status transition from ${bill.status} to ${nextStatus}`,
        status: 400,
      };
    }

    const updatePayload: Prisma.MedicalBillUncheckedUpdateInput = {
      paidAmount: nextPaid,
      status: nextStatus,
    };

    if (data.dueDate !== undefined) {
      updatePayload.dueDate = data.dueDate;
    }
    if (data.notes !== undefined) {
      updatePayload.notes = data.notes;
    }
    if (data.hospitalId !== undefined) {
      updatePayload.hospitalId = data.hospitalId;
    }

    let updated;
    if (typeof tx.medicalBill.updateMany === 'function') {
      const conditionalUpdate = await tx.medicalBill.updateMany({
        where: {
          id: bill.id,
          paidAmount: bill.paidAmount,
          status: bill.status,
        },
        data: updatePayload,
      });

      if (conditionalUpdate.count === 0) {
        return {
          ok: false as const,
          code: ERROR_CODES.CONFLICT,
          message: 'Medical bill was updated concurrently. Please refresh and try again.',
          status: 409,
        };
      }

      updated = await tx.medicalBill.findUnique({
        where: { id: bill.id },
        include: {
          patient: {
            include: {
              user: { select: { fullName: true, email: true } },
            },
          },
          hospital: {
            select: { id: true, name: true, city: true },
          },
          items: true,
        },
      });
    } else {
      updated = await tx.medicalBill.update({
        where: { id: bill.id },
        data: updatePayload,
        include: {
          patient: {
            include: {
              user: { select: { fullName: true, email: true } },
            },
          },
          hospital: {
            select: { id: true, name: true, city: true },
          },
          items: true,
        },
      });
    }

    if (nextStatus === 'PAID' || nextStatus === 'CANCELLED') {
      await syncCaseSettleBillSteps(tx, bill.caseId);
    }

    return {
      ok: true as const,
      billId: bill.id,
      updated,
      currentPaid,
      nextPaid,
      previousStatus: bill.status,
      nextStatus,
      previousDueDate: bill.dueDate,
      previousHospitalId: bill.hospitalId,
    };
  });

  if (!txResult.ok) {
    return txResult;
  }

  await createAuditLog({
    actorId: actor.userId,
    action:
      txResult.nextPaid > txResult.currentPaid ||
      (txResult.nextStatus === 'PAID' && txResult.previousStatus !== 'PAID')
        ? AUDIT_ACTIONS.SETTLE_BILL
        : AUDIT_ACTIONS.UPDATE_BILL,
    entityType: 'MedicalBill',
    entityId: txResult.billId,
    oldValue: {
      paidAmount: txResult.currentPaid,
      status: txResult.previousStatus,
      dueDate: txResult.previousDueDate,
      hospitalId: txResult.previousHospitalId,
    },
    newValue: {
      paidAmount: txResult.nextPaid,
      status: txResult.nextStatus,
      ...(data.dueDate !== undefined ? { dueDate: data.dueDate } : {}),
      ...(data.hospitalId !== undefined ? { hospitalId: data.hospitalId } : {}),
    },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
    requestMethod: 'PATCH',
    route: '/api/v1/manager/billing',
  });

  return { ok: true, data: { bill: txResult.updated } };
}

/**
 * Handle patient payment submission for a MedicalBill.
 * By default (ALLOW_DIRECT_PATIENT_PAY_SIMULATION !== 'true'):
 * - CARD / UPI are rejected with 402 PAYMENT_VERIFICATION_REQUIRED until a gateway webhook confirms payment.
 * - Offline/manual methods (BANK_TRANSFER, WIRE_TRANSFER, INTERNATIONAL_WIRE, CASH, INSURANCE_DIRECT)
 *   record a PENDING_VERIFICATION payment reference claim via notification + audit log (HTTP 202)
 *   without updating paidAmount, status, or SETTLE_BILL.
 * Only when ALLOW_DIRECT_PATIENT_PAY_SIMULATION === 'true' is direct simulated settlement permitted.
 */
export async function payPatientMedicalBill(
  params: PayPatientBillParams
): Promise<PatientPaymentServiceResult> {
  const { actor } = params;

  if (actor.role !== 'PATIENT') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Patient access required',
      status: 403,
    };
  }

  const parsed = payPatientBillSchema.safeParse({
    billId: params.billId,
    amount: params.amount,
    paymentMethod: params.paymentMethod,
    referenceNo: params.referenceNo,
  });

  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid payment payload',
      status: 400,
    };
  }

  const data = parsed.data;
  const patient = await prisma.patient.findFirst({
    where: { userId: actor.userId },
  });

  if (!patient) {
    return {
      ok: false,
      code: ERROR_CODES.PATIENT_NOT_FOUND,
      message: 'Patient profile not found',
      status: 404,
    };
  }

  if (!isDirectPatientPaymentSimulationEnabled()) {
    const bill = await prisma.medicalBill.findUnique({
      where: { id: data.billId },
      include: {
        case: { select: { id: true, managerId: true } },
        patient: { select: { id: true, assignedManagerId: true } },
      },
    });

    if (!bill) {
      return {
        ok: false,
        code: ERROR_CODES.NOT_FOUND,
        message: 'Medical bill not found',
        status: 404,
      };
    }

    if (bill.patientId !== patient.id) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'You are not authorized to pay this medical bill',
        status: 403,
      };
    }

    if (bill.status === 'CANCELLED' || bill.status === 'PAID') {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: `Cannot pay a bill with status ${bill.status}`,
        status: 400,
      };
    }

    const totalAmount = Number(bill.totalAmount);
    const currentPaid = Number(bill.paidAmount);
    const remainingBalance = Math.max(0, roundCurrencyAmount(totalAmount - currentPaid));

    if (data.amount > remainingBalance + 0.005) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Payment amount exceeds remaining balance',
        status: 400,
      };
    }

    const claimedAmount = roundCurrencyAmount(Math.min(data.amount, remainingBalance));
    if (claimedAmount < 0.01) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Payment amount must be at least 0.01',
        status: 400,
      };
    }
    const currency = bill.currency || 'USD';

    if (GATEWAY_VERIFIED_PAYMENT_METHODS.has(data.paymentMethod)) {
      await createAuditLog({
        actorId: actor.userId,
        action: 'PATIENT_PAYMENT_VERIFICATION_REQUIRED',
        entityType: 'MedicalBill',
        entityId: bill.id,
        newValue: {
          billNumber: bill.billNumber,
          attemptedAmount: claimedAmount,
          currency,
          paymentMethod: data.paymentMethod,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        requestMethod: 'POST',
        route: '/api/v1/patient/billing/pay',
        status: 'DENIED',
      });

      return {
        ok: false,
        code: 'PAYMENT_VERIFICATION_REQUIRED',
        message:
          'Direct online self-settlement is disabled. Card and UPI payments must be verified via a configured payment gateway webhook, or please submit a wire/bank transfer reference for coordinator confirmation.',
        status: 402,
      };
    }

    const claimReference = generateVerificationCode('CLM');
    const externalReference = data.referenceNo ? stripControlChars(data.referenceNo) || null : null;

    await notifyPaymentReferenceClaim({
      patientUserId: actor.userId,
      managerId: bill.case?.managerId || bill.patient?.assignedManagerId || null,
      referenceLabel: bill.billNumber || bill.id,
      claimReference,
      claimedAmount,
      currency,
      paymentMethod: data.paymentMethod,
      externalReference,
    });

    await createAuditLog({
      actorId: actor.userId,
      action: 'PATIENT_PAYMENT_REFERENCE_SUBMITTED',
      entityType: 'MedicalBill',
      entityId: bill.id,
      newValue: {
        status: 'PENDING_VERIFICATION',
        claimReference,
        billNumber: bill.billNumber,
        claimedAmount,
        currency,
        paymentMethod: data.paymentMethod,
        ...(externalReference ? { referenceNo: externalReference } : {}),
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      requestMethod: 'POST',
      route: '/api/v1/patient/billing/pay',
    });

    return {
      ok: true,
      status: 202,
      data: {
        status: 'PENDING_VERIFICATION',
        claimReference,
        billId: bill.id,
        billNumber: bill.billNumber,
        claimedAmount,
        currency,
        paymentMethod: data.paymentMethod,
        referenceNo: externalReference,
        message:
          'Your payment reference has been submitted for verification. Your bill balance will update once our coordinator confirms receipt.',
      },
    };
  }

  const txResult = await prisma.$transaction(async (tx) => {
    const bill = await tx.medicalBill.findUnique({
      where: { id: data.billId },
    });

    if (!bill) {
      return {
        ok: false as const,
        code: ERROR_CODES.NOT_FOUND,
        message: 'Medical bill not found',
        status: 404,
      };
    }

    if (bill.patientId !== patient.id) {
      return {
        ok: false as const,
        code: ERROR_CODES.FORBIDDEN,
        message: 'You are not authorized to pay this medical bill',
        status: 403,
      };
    }

    if (bill.status === 'CANCELLED' || bill.status === 'PAID') {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: `Cannot pay a bill with status ${bill.status}`,
        status: 400,
      };
    }

    const totalAmount = Number(bill.totalAmount);
    const currentPaid = Number(bill.paidAmount);
    const remainingBalance = Math.max(0, roundCurrencyAmount(totalAmount - currentPaid));

    if (data.amount > remainingBalance + 0.005) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Payment amount exceeds remaining balance',
        status: 400,
      };
    }

    const roundedPayment = roundCurrencyAmount(data.amount);
    if (roundedPayment < 0.01) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Payment amount must be at least 0.01',
        status: 400,
      };
    }
    const nextPaid = Math.min(totalAmount, roundCurrencyAmount(currentPaid + roundedPayment));
    const nextStatus = deriveBillStatus(totalAmount, nextPaid);
    const currency = bill.currency || 'USD';
    const cleanRef = data.referenceNo ? stripControlChars(data.referenceNo) : '';
    const refSegment = cleanRef ? ` Ref: ${cleanRef}` : '';
    const receiptNote = `[SIMULATED Paid ${currency} ${roundedPayment.toFixed(2)} via ${data.paymentMethod}${refSegment} at ${new Date().toISOString()}]`;
    const nextNotes = bill.notes ? `${bill.notes}\n${receiptNote}` : receiptNote;

    const conditionalUpdate = await tx.medicalBill.updateMany({
      where: {
        id: bill.id,
        status: bill.status,
        paidAmount: bill.paidAmount,
      },
      data: {
        paidAmount: nextPaid,
        status: nextStatus,
        notes: nextNotes,
      },
    });

    if (conditionalUpdate.count === 0) {
      return {
        ok: false as const,
        code: ERROR_CODES.CONFLICT,
        message: 'Medical bill balance changed concurrently. Please refresh and try again.',
        status: 409,
      };
    }

    const updated = await tx.medicalBill.findUnique({
      where: { id: bill.id },
      include: {
        hospital: {
          select: { id: true, name: true, city: true },
        },
        items: true,
      },
    });

    if (nextStatus === 'PAID') {
      await syncCaseSettleBillSteps(tx, bill.caseId);
    }

    return {
      ok: true as const,
      billId: bill.id,
      updated,
      currentPaid,
      nextPaid,
      previousStatus: bill.status,
      nextStatus,
    };
  });

  if (!txResult.ok) {
    return txResult;
  }

  await createAuditLog({
    actorId: actor.userId,
    action: AUDIT_ACTIONS.SETTLE_BILL,
    entityType: 'MedicalBill',
    entityId: txResult.billId,
    oldValue: { paidAmount: txResult.currentPaid, status: txResult.previousStatus },
    newValue: {
      paidAmount: txResult.nextPaid,
      status: txResult.nextStatus,
      paymentMethod: data.paymentMethod,
      simulated: true,
      ...(data.referenceNo ? { referenceNo: data.referenceNo } : {}),
    },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
    requestMethod: 'POST',
    route: '/api/v1/patient/billing/pay',
  });

  return { ok: true, status: 200, data: { bill: txResult.updated } };
}
