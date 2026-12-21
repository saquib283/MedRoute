import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import {
  roundCurrencyAmount,
  syncCaseInvoiceTotals,
  syncCaseSettleBillSteps,
} from '@/lib/services/billing.service';
import { z } from 'zod';

const recordPaymentSchema = z.object({
  amount: z.number().positive(),
  paymentMethod: z.enum(['CASH', 'BANK_TRANSFER', 'CARD', 'UPI', 'INTERNATIONAL_WIRE']),
  referenceNo: z.string().optional(),
  paidAt: z.string(),
  notes: z.string().optional(),
});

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

    const parsed = recordPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, parsed.error.issues[0].message, 400);
    }

    const { amount, paymentMethod, referenceNo, paidAt, notes } = parsed.data;
    const roundedAmount = roundCurrencyAmount(amount);
    if (!Number.isFinite(roundedAmount) || roundedAmount <= 0) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Payment amount must be greater than zero', 400);
    }
    const paidAtDate = new Date(paidAt);
    if (Number.isNaN(paidAtDate.getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid payment date', 400);
    }

    const txResult = await prisma.$transaction(async (tx) => {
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

      if (['PAID', 'CANCELLED', 'REFUNDED'].includes(invoice.status)) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Cannot record payment on ${invoice.status} invoice`,
          status: 400,
        };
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
          referenceNo,
          paidAt: paidAtDate,
          notes,
          recordedBy: authUser!.userId,
        },
      });

      await syncCaseInvoiceTotals(tx, invoice.caseId);
      await syncCaseSettleBillSteps(tx, invoice.caseId);

      return {
        ok: true as const,
        payment: created,
        appliedAmount,
        newStatus,
        previousStatus: invoice.status,
      };
    });

    if (!txResult.ok) {
      return apiError(txResult.code, txResult.message, txResult.status);
    }

    void createAuditLog({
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
        referenceNo: referenceNo ?? null,
      },
      ipAddress: getClientIP(request),
      route: `/api/v1/manager/invoices/${invoiceId}/payments`,
    });

    return apiSuccess({ payment: txResult.payment }, undefined, 201);
  } catch (err) {
    console.error('Failed to record payment:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to record payment', 500);
  }
}
