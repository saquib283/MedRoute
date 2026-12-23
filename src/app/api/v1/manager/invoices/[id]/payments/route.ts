import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import {
  roundCurrencyAmount,
  syncCaseInvoiceTotals,
  syncCaseSettleBillSteps,
} from '@/lib/services/billing.service';

const DECIMAL_12_2_MAX = 9_999_999_999.99;
const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9._:-]{1,120}$/;

const recordPaymentSchema = z.object({
  amount: z.coerce
    .number()
    .finite('Payment amount must be finite')
    .min(0.01, 'Payment amount must be at least 0.01')
    .max(DECIMAL_12_2_MAX, `Payment amount cannot exceed ${DECIMAL_12_2_MAX}`),
  paymentMethod: z.enum(['CASH', 'BANK_TRANSFER', 'CARD', 'UPI', 'INTERNATIONAL_WIRE']),
  referenceNo: z.string().max(120).optional(),
  paidAt: z.string().trim().min(1, 'paidAt is required'),
  notes: z.string().trim().max(2000).optional(),
  idempotencyKey: z
    .string()
    .trim()
    .regex(IDEMPOTENCY_KEY_REGEX, 'Invalid idempotencyKey format')
    .optional(),
});

function sanitizeReference(value: string): string {
  return Array.from(value)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join('')
    .trim();
}

function isPrismaUniqueError(err: unknown): { isP2002: boolean; target: string } {
  if (typeof err !== 'object' || err === null || !('code' in err)) {
    return { isP2002: false, target: '' };
  }
  const e = err as { code?: unknown; meta?: { target?: unknown } };
  if (e.code !== 'P2002') return { isP2002: false, target: '' };
  const target = Array.isArray(e.meta?.target)
    ? e.meta.target.join(',')
    : typeof e.meta?.target === 'string'
      ? e.meta.target
      : '';
  return { isP2002: true, target };
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'MANAGER' && authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Coordinator or Admin access required', 403);
    }

    const { id: invoiceId } = await params;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Request body must be a JSON object', 400);
    }

    const parsed = recordPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid payment payload',
        400
      );
    }

    const {
      amount,
      paymentMethod,
      referenceNo,
      paidAt,
      notes,
      idempotencyKey: bodyIdempotencyKey,
    } = parsed.data;

    const headerIdempotencyKey = request.headers.get('idempotency-key')?.trim() || undefined;
    if (headerIdempotencyKey && !IDEMPOTENCY_KEY_REGEX.test(headerIdempotencyKey)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid Idempotency-Key header format', 400);
    }
    const idempotencyKey = headerIdempotencyKey || bodyIdempotencyKey || null;
    const sanitizedReferenceNo = referenceNo ? sanitizeReference(referenceNo) : '';
    const effectiveReferenceNo = sanitizedReferenceNo || null;

    const roundedAmount = roundCurrencyAmount(amount);
    if (!Number.isFinite(roundedAmount) || roundedAmount < 0.01) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Payment amount must be at least 0.01', 400);
    }

    const paidAtDate = new Date(paidAt);
    if (Number.isNaN(paidAtDate.getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid payment date', 400);
    }

    const txResult = await prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const existingByKey = await tx.payment.findUnique({
          where: { idempotencyKey },
        });
        if (existingByKey) {
          if (
            existingByKey.invoiceId !== invoiceId ||
            Math.abs(Number(existingByKey.amount) - roundedAmount) > 0.005 ||
            existingByKey.paymentMethod !== paymentMethod
          ) {
            return {
              ok: false as const,
              code: ERROR_CODES.CONFLICT,
              message: 'Idempotency key has already been used for a different payment',
              status: 409,
            };
          }
          return {
            ok: true as const,
            deduplicated: true as const,
            payment: existingByKey,
            appliedAmount: Number(existingByKey.amount),
            newStatus: null,
            previousStatus: null,
          };
        }
      }

      const invoice = await tx.invoice.findUnique({
        where: { id: invoiceId },
        include: {
          case: {
            select: {
              status: true,
              managerId: true,
              patient: { select: { assignedManagerId: true } },
            },
          },
        },
      });
      if (!invoice) {
        return {
          ok: false as const,
          code: ERROR_CODES.NOT_FOUND,
          message: 'Invoice not found',
          status: 404,
        };
      }

      if (
        authUser!.role === 'MANAGER' &&
        invoice.case.managerId !== authUser!.userId &&
        invoice.case.patient?.assignedManagerId !== authUser!.userId
      ) {
        return {
          ok: false as const,
          code: ERROR_CODES.FORBIDDEN,
          message: 'You can only record payments for assigned cases',
          status: 403,
        };
      }

      if (invoice.case.status === 'CLOSED') {
        return {
          ok: false as const,
          code: ERROR_CODES.CASE_ALREADY_CLOSED,
          message: 'Cannot record payment on a closed case',
          status: 400,
        };
      }

      if (['DRAFT', 'PAID', 'CANCELLED', 'REFUNDED'].includes(invoice.status)) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Cannot record payment on ${invoice.status} invoice`,
          status: 400,
        };
      }

      if (effectiveReferenceNo) {
        const dupRef = await tx.payment.findFirst({
          where: {
            invoiceId,
            referenceNo: effectiveReferenceNo,
          },
          select: { id: true },
        });
        if (dupRef) {
          return {
            ok: false as const,
            code: ERROR_CODES.CONFLICT,
            message: 'A payment with this reference number is already recorded on this invoice',
            status: 409,
          };
        }
      }

      const balanceDue = roundCurrencyAmount(Number(invoice.balanceDue));
      if (roundedAmount > balanceDue + 0.01) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Payment exceeds balance due (${balanceDue.toFixed(2)})`,
          status: 400,
        };
      }

      const existingPaid = Number(invoice.paidAmount);
      const appliedAmount = roundCurrencyAmount(Math.min(roundedAmount, balanceDue));
      const newPaidAmount = roundCurrencyAmount(existingPaid + appliedAmount);
      const newBalanceDue = Math.max(
        0,
        roundCurrencyAmount(Number(invoice.totalAmount) - newPaidAmount)
      );
      const newStatus = newBalanceDue <= 0.01 ? 'PAID' : 'PARTIALLY_PAID';

      const updateResult = await tx.invoice.updateMany({
        where: {
          id: invoiceId,
          paidAmount: invoice.paidAmount,
          status: invoice.status,
        },
        data: {
          paidAmount: newPaidAmount,
          balanceDue: newStatus === 'PAID' ? 0 : newBalanceDue,
          status: newStatus,
        },
      });
      if (updateResult.count === 0) {
        return {
          ok: false as const,
          code: ERROR_CODES.CONFLICT,
          message: 'Invoice payment state changed concurrently. Please refresh and retry.',
          status: 409,
        };
      }

      const created = await tx.payment.create({
        data: {
          invoiceId,
          amount: appliedAmount,
          paymentMethod,
          referenceNo: effectiveReferenceNo,
          idempotencyKey,
          isSimulated: false,
          paidAt: paidAtDate,
          notes: notes || null,
          recordedBy: authUser!.userId,
        },
      });

      await syncCaseInvoiceTotals(tx, invoice.caseId);
      await syncCaseSettleBillSteps(tx, invoice.caseId);

      return {
        ok: true as const,
        deduplicated: false as const,
        payment: created,
        appliedAmount,
        newStatus,
        previousStatus: invoice.status,
      };
    });

    if (!txResult.ok) {
      return apiError(txResult.code, txResult.message, txResult.status);
    }

    if (txResult.deduplicated) {
      return apiSuccess({ payment: txResult.payment, deduplicated: true }, undefined, 200);
    }

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.SETTLE_BILL,
      entityType: 'Invoice',
      entityId: invoiceId,
      oldValue: { status: txResult.previousStatus },
      newValue: {
        status: txResult.newStatus,
        paymentId: txResult.payment.id,
        amount: txResult.appliedAmount,
        paymentMethod,
        referenceNo: effectiveReferenceNo,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || 'Unknown',
      requestMethod: 'POST',
      route: `/api/v1/manager/invoices/${invoiceId}/payments`,
    });

    return apiSuccess({ payment: txResult.payment }, undefined, 201);
  } catch (err) {
    const unique = isPrismaUniqueError(err);
    if (unique.isP2002 && unique.target.includes('idempotency')) {
      return apiError(
        ERROR_CODES.CONFLICT,
        'Duplicate payment request with the same idempotencyKey',
        409
      );
    }
    console.error('Failed to record payment:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to record payment', 500);
  }
}
