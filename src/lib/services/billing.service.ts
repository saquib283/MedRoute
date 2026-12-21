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

export function roundCurrencyAmount(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Load exchange rates (1 INR = X target) from DB ExchangeRate table,
 * applying per-currency markupPercent (or global forexMarkupPercent) consistently
 * with /api/v1/currency/rates, and falling back to DEFAULT_EXCHANGE_RATES.
 */
export async function loadExchangeRates(): Promise<Record<string, number>> {
  const rates: Record<string, number> = { ...DEFAULT_EXCHANGE_RATES, [BASE_CURRENCY]: 1 };
  try {
    let globalMarkup = 0;
    if (typeof prisma?.systemConfig?.findUnique === 'function') {
      const markupConfig = await prisma.systemConfig.findUnique({
        where: { key: 'forexMarkupPercent' },
      });
      const parsedGlobal = markupConfig?.value ? parseFloat(markupConfig.value) : 0;
      if (Number.isFinite(parsedGlobal) && parsedGlobal > 0) {
        globalMarkup = parsedGlobal;
      }
    }

    if (typeof prisma?.exchangeRate?.findMany === 'function') {
      const dbRates = await prisma.exchangeRate.findMany({
        select: { toCurrency: true, rate: true, markupPercent: true },
      });
      if (Array.isArray(dbRates)) {
        for (const row of dbRates) {
          const code = row.toCurrency?.toUpperCase();
          const numRate = Number(row.rate);
          if (code && Number.isFinite(numRate) && numRate > 0) {
            if (code === BASE_CURRENCY) {
              rates[code] = 1;
              continue;
            }
            const rawMarkup =
              row.markupPercent !== null && row.markupPercent !== undefined
                ? Number(row.markupPercent)
                : globalMarkup;
            const markup = Number.isFinite(rawMarkup) && rawMarkup > 0 ? rawMarkup : 0;
            rates[code] = markup > 0 ? numRate * (1 + markup / 100) : numRate;
          }
        }
      }
    }
  } catch (err) {
    console.warn('[FX] Falling back to DEFAULT_EXCHANGE_RATES:', err);
  }
  return rates;
}

/**
 * Convert an amount between currencies using an INR-pivoted rates map (1 INR = X target).
 */
export function convertCurrencyAmount(
  amount: number,
  fromCurrency: string | null | undefined,
  toCurrency: string,
  rates: Record<string, number> = DEFAULT_EXCHANGE_RATES
): number {
  if (!Number.isFinite(amount) || amount === 0) return 0;
  const from = (fromCurrency || BASE_CURRENCY).toUpperCase();
  const to = (toCurrency || BASE_CURRENCY).toUpperCase();
  if (from === to) return amount;

  const fromRate =
    from === BASE_CURRENCY ? 1 : rates[from] || DEFAULT_EXCHANGE_RATES[from] || 1;
  const toRate =
    to === BASE_CURRENCY ? 1 : rates[to] || DEFAULT_EXCHANGE_RATES[to] || 1;

  const amountInInr = fromRate > 0 ? amount / fromRate : amount;
  return amountInInr * toRate;
}

/**
 * Recompute and persist Case.totalBilledAmount and Case.totalPaidAmount from non-cancelled invoices.
 */
export async function syncCaseInvoiceTotals(
  client: {
    invoice: {
      findMany: (args: Prisma.InvoiceFindManyArgs) => Promise<Array<{ totalAmount: Prisma.Decimal | number; paidAmount: Prisma.Decimal | number }>>;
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
    where: { caseId, status: { not: 'CANCELLED' } },
    select: { totalAmount: true, paidAmount: true },
  });
  const totalBilled = roundCurrencyAmount(
    caseInvoices.reduce((sum, inv) => sum + Number(inv.totalAmount), 0)
  );
  const totalPaid = roundCurrencyAmount(
    caseInvoices.reduce((sum, inv) => sum + Number(inv.paidAmount), 0)
  );
  await client.case.update({
    where: { id: caseId },
    data: {
      totalBilledAmount: totalBilled,
      totalPaidAmount: totalPaid,
    },
  });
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

export function isDirectPatientPaymentSimulationEnabled(): boolean {
  return process.env.ALLOW_DIRECT_PATIENT_PAY_SIMULATION === 'true';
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
 * for everyone except ADMIN viewers.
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
  actor: { userId: string; role: string; ipAddress?: string };
}

export interface PayPatientBillParams {
  billId: unknown;
  amount: unknown;
  paymentMethod: unknown;
  referenceNo?: unknown;
  actor: { userId: string; role: string; ipAddress?: string };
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

const updateMedicalBillSchema = z.object({
  billId: z.string().trim().min(1, 'billId is required'),
  paymentAmount: z.number().positive().optional(),
  paidAmount: z.number().min(0).optional(),
  status: z.enum(BILL_STATUSES).optional(),
  dueDate: optionalNullableDate,
  notes: optionalNullableString,
  hospitalId: optionalNullableId,
});

const payPatientBillSchema = z.object({
  billId: z.string().trim().min(1, 'billId is required'),
  amount: z.number().positive('Payment amount must be greater than zero'),
  paymentMethod: z.enum(PATIENT_PAYMENT_METHODS),
  referenceNo: z.string().trim().max(120).optional(),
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
          { balanceDue: { gt: 0.01 } },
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

    const isCancelledWithoutReactivation =
      bill.status === 'CANCELLED' &&
      (data.status === undefined || data.status === 'CANCELLED');

    if (
      isCancelledWithoutReactivation &&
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

    const rawNextPaid =
      data.paymentAmount !== undefined
        ? currentPaid + data.paymentAmount
        : data.paidAmount !== undefined
        ? data.paidAmount
        : currentPaid;

    if (rawNextPaid < 0 || rawNextPaid > totalAmount + 0.005) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Paid amount cannot exceed total invoice amount',
        status: 400,
      };
    }

    const nextPaid = Math.min(totalAmount, roundCurrencyAmount(rawNextPaid));
    const effectiveRequestedStatus =
      data.status ??
      (bill.status === 'CANCELLED' || bill.status === 'OVERDUE'
        ? bill.status
        : undefined);
    const nextStatus = deriveBillStatus(totalAmount, nextPaid, effectiveRequestedStatus);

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

    const updated = await tx.medicalBill.update({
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
      txResult.nextPaid > txResult.currentPaid || txResult.nextStatus === 'PAID'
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
    const externalReference = data.referenceNo?.trim() || null;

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
    const nextPaid = Math.min(totalAmount, roundCurrencyAmount(currentPaid + roundedPayment));
    const nextStatus = deriveBillStatus(totalAmount, nextPaid);
    const currency = bill.currency || 'USD';
    const refSegment = data.referenceNo ? ` Ref: ${data.referenceNo}` : '';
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
    route: '/api/v1/patient/billing/pay',
  });

  return { ok: true, status: 200, data: { bill: txResult.updated } };
}
