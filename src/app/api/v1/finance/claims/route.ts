import { NextRequest } from 'next/server';
import { z } from 'zod';
import { PaymentMethod } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import {
  deriveBillStatus,
  roundCurrencyAmount,
  syncCaseInvoiceTotals,
  syncCaseSettleBillSteps,
} from '@/lib/services/billing.service';

const CLAIM_STATUS_VALUES = ['PENDING_VERIFICATION', 'APPROVED', 'REJECTED'] as const;

const querySchema = z.object({
  status: z.enum(CLAIM_STATUS_VALUES).optional(),
  caseId: z.string().trim().min(1).optional(),
});

const reviewClaimSchema = z
  .object({
    id: z.string().trim().min(1, 'Claim id is required'),
    action: z.enum(['APPROVE', 'REJECT']),
    reviewNotes: z.string().trim().max(2000).optional(),
    paidAt: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === 'REJECT' && (!data.reviewNotes || data.reviewNotes.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'reviewNotes is required when rejecting a payment claim',
        path: ['reviewNotes'],
      });
    }
  });

function mapClaimMethodToPrismaPaymentMethod(method: string): PaymentMethod {
  switch (method.toUpperCase()) {
    case 'CASH':
      return 'CASH';
    case 'CARD':
      return 'CARD';
    case 'UPI':
      return 'UPI';
    case 'WIRE_TRANSFER':
    case 'INTERNATIONAL_WIRE':
      return 'INTERNATIONAL_WIRE';
    case 'INSURANCE_DIRECT':
    case 'BANK_TRANSFER':
    default:
      return 'BANK_TRANSFER';
  }
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'MANAGER' && authUser!.role !== 'ADMIN') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Manager or Admin access required to view payment claims',
        403
      );
    }

    const { searchParams } = new URL(request.url);
    const parsedQuery = querySchema.safeParse({
      status: searchParams.get('status') || undefined,
      caseId: searchParams.get('caseId') || undefined,
    });
    if (!parsedQuery.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsedQuery.error.issues[0]?.message || 'Invalid query parameters',
        400
      );
    }

    const { status, caseId } = parsedQuery.data;

    const baseWhere: Record<string, unknown> = {};
    if (caseId) baseWhere.caseId = caseId;
    if (authUser!.role === 'MANAGER') {
      baseWhere.OR = [
        { case: { managerId: authUser!.userId } },
        { patient: { assignedManagerId: authUser!.userId } },
      ];
    }

    const where: Record<string, unknown> = status ? { ...baseWhere, status } : baseWhere;

    const [claims, statusCounts] = await Promise.all([
      prisma.paymentClaim.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          invoiceId: true,
          medicalBillId: true,
          patientId: true,
          caseId: true,
          amount: true,
          currency: true,
          paymentMethod: true,
          referenceNo: true,
          notes: true,
          status: true,
          reviewedBy: true,
          reviewedAt: true,
          reviewNotes: true,
          createdAt: true,
          updatedAt: true,
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              totalAmount: true,
              paidAmount: true,
              balanceDue: true,
              currency: true,
              status: true,
            },
          },
          medicalBill: {
            select: {
              id: true,
              billNumber: true,
              title: true,
              totalAmount: true,
              paidAmount: true,
              currency: true,
              status: true,
            },
          },
          patient: {
            select: {
              id: true,
              user: { select: { fullName: true, email: true } },
            },
          },
          case: {
            select: {
              id: true,
              status: true,
              managerId: true,
            },
          },
        },
      }),
      prisma.paymentClaim.groupBy({
        by: ['status'],
        where: baseWhere,
        _count: { _all: true },
      }),
    ]);

    const countMap = new Map<string, number>();
    for (const row of statusCounts) {
      countMap.set(row.status, row._count._all);
    }

    const pendingCount = countMap.get('PENDING_VERIFICATION') ?? 0;
    const approvedCount = countMap.get('APPROVED') ?? 0;
    const rejectedCount = countMap.get('REJECTED') ?? 0;

    return apiSuccess({
      claims,
      summary: {
        totalClaims: pendingCount + approvedCount + rejectedCount,
        pendingCount,
        approvedCount,
        rejectedCount,
      },
    });
  } catch (err) {
    console.error('Failed to list payment claims:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch payment claims', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'MANAGER' && authUser!.role !== 'ADMIN') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Manager or Admin access required to review payment claims',
        403
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Request body must be a JSON object', 400);
    }

    const parsed = reviewClaimSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid claim review payload',
        400
      );
    }

    const { id, action, reviewNotes, paidAt } = parsed.data;
    const paidAtDate = paidAt ? new Date(paidAt) : new Date();
    if (Number.isNaN(paidAtDate.getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid paidAt date', 400);
    }
    const reviewedAt = new Date();
    const ipAddress = getClientIP(request);
    const userAgent = request.headers.get('user-agent') || 'Unknown';

    const txResult = await prisma.$transaction(async (tx) => {
      const claim = await tx.paymentClaim.findUnique({
        where: { id },
        include: {
          case: {
            select: {
              id: true,
              status: true,
              managerId: true,
            },
          },
          patient: {
            select: {
              id: true,
              userId: true,
              assignedManagerId: true,
            },
          },
          invoice: {
            select: {
              id: true,
              caseId: true,
              invoiceNumber: true,
              status: true,
              totalAmount: true,
              paidAmount: true,
              balanceDue: true,
              currency: true,
            },
          },
          medicalBill: {
            select: {
              id: true,
              caseId: true,
              billNumber: true,
              title: true,
              status: true,
              totalAmount: true,
              paidAmount: true,
              currency: true,
              notes: true,
            },
          },
        },
      });

      if (!claim) {
        return {
          ok: false as const,
          code: ERROR_CODES.NOT_FOUND,
          message: 'Payment claim not found',
          httpStatus: 404,
        };
      }

      if (
        authUser!.role === 'MANAGER' &&
        claim.case.managerId !== authUser!.userId &&
        claim.patient.assignedManagerId !== authUser!.userId
      ) {
        return {
          ok: false as const,
          code: ERROR_CODES.FORBIDDEN,
          message: 'You are not authorized to review payment claims for this case',
          httpStatus: 403,
        };
      }

      if (claim.status !== 'PENDING_VERIFICATION') {
        return {
          ok: false as const,
          code: ERROR_CODES.CONFLICT,
          message: `Payment claim has already been reviewed (${claim.status})`,
          httpStatus: 409,
        };
      }

      if (action === 'REJECT') {
        const rejectUpdate = await tx.paymentClaim.updateMany({
          where: { id, status: 'PENDING_VERIFICATION' },
          data: {
            status: 'REJECTED',
            reviewedBy: authUser!.userId,
            reviewedAt,
            reviewNotes: reviewNotes || null,
          },
        });
        if (rejectUpdate.count === 0) {
          return {
            ok: false as const,
            code: ERROR_CODES.CONFLICT,
            message: 'Payment claim was modified concurrently. Please refresh and retry.',
            httpStatus: 409,
          };
        }

        const updatedClaim = await tx.paymentClaim.findUnique({ where: { id } });
        return {
          ok: true as const,
          action: 'REJECT' as const,
          claim: updatedClaim!,
          patientUserId: claim.patient.userId,
          referenceLabel: claim.invoice?.invoiceNumber || claim.medicalBill?.billNumber || claim.caseId,
          payment: null,
          invoice: null,
          bill: null,
        };
      }

      // APPROVE flow
      if (!claim.invoiceId && !claim.medicalBillId) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: 'Payment claim is not linked to an invoice or medical bill',
          httpStatus: 400,
        };
      }

      if (claim.case.status === 'CLOSED') {
        return {
          ok: false as const,
          code: ERROR_CODES.CASE_ALREADY_CLOSED,
          message: 'Cannot approve payment claim on a closed case',
          httpStatus: 400,
        };
      }

      const claimAmount = roundCurrencyAmount(Number(claim.amount));
      if (!Number.isFinite(claimAmount) || claimAmount < 0.01) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: 'Claim amount must be at least 0.01',
          httpStatus: 400,
        };
      }

      if (claim.invoice) {
        const invoice = claim.invoice;
        if (['DRAFT', 'PAID', 'CANCELLED', 'REFUNDED'].includes(invoice.status)) {
          return {
            ok: false as const,
            code: ERROR_CODES.BAD_REQUEST,
            message: `Cannot apply payment to ${invoice.status} invoice`,
            httpStatus: 400,
          };
        }

        if ((claim.currency || '').toUpperCase() !== (invoice.currency || '').toUpperCase()) {
          return {
            ok: false as const,
            code: ERROR_CODES.BAD_REQUEST,
            message: `Claim currency (${claim.currency}) does not match invoice currency (${invoice.currency})`,
            httpStatus: 400,
          };
        }

        const balanceDue = roundCurrencyAmount(Number(invoice.balanceDue));
        if (claimAmount > balanceDue + 0.01) {
          return {
            ok: false as const,
            code: ERROR_CODES.BAD_REQUEST,
            message: `Claim amount (${claimAmount.toFixed(2)}) exceeds remaining invoice balance (${balanceDue.toFixed(2)})`,
            httpStatus: 400,
          };
        }

        // Locking current reads prevent REPEATABLE READ snapshot races across concurrent approvals
        let hasDuplicateRef = false;
        if (typeof tx.$queryRaw === 'function') {
          const [lockedClaims, lockedPayments] = await Promise.all([
            tx.$queryRaw<Array<{ id: string; status: string }>>`
              SELECT id, status FROM payment_claims WHERE reference_no = ${claim.referenceNo} FOR UPDATE
            `,
            tx.$queryRaw<Array<{ id: string }>>`
              SELECT id FROM payments WHERE reference_no = ${claim.referenceNo} FOR UPDATE
            `,
          ]);
          if (Array.isArray(lockedClaims) && Array.isArray(lockedPayments)) {
            hasDuplicateRef =
              lockedPayments.length > 0 ||
              lockedClaims.some((row) => row.id !== claim.id && row.status === 'APPROVED');
          } else {
            const [dupPayment, dupApprovedClaim] = await Promise.all([
              tx.payment.findFirst({
                where: { referenceNo: claim.referenceNo },
                select: { id: true },
              }),
              tx.paymentClaim.findFirst({
                where: { id: { not: claim.id }, referenceNo: claim.referenceNo, status: 'APPROVED' },
                select: { id: true },
              }),
            ]);
            hasDuplicateRef = Boolean(dupPayment || dupApprovedClaim);
          }
        } else {
          const [dupPayment, dupApprovedClaim] = await Promise.all([
            tx.payment.findFirst({
              where: { referenceNo: claim.referenceNo },
              select: { id: true },
            }),
            tx.paymentClaim.findFirst({
              where: { id: { not: claim.id }, referenceNo: claim.referenceNo, status: 'APPROVED' },
              select: { id: true },
            }),
          ]);
          hasDuplicateRef = Boolean(dupPayment || dupApprovedClaim);
        }

        if (hasDuplicateRef) {
          throw new Error(
            'CLAIM_TX_ERROR:409:A payment with this reference number has already been verified and applied'
          );
        }

        const approveClaimUpdate = await tx.paymentClaim.updateMany({
          where: { id, status: 'PENDING_VERIFICATION' },
          data: {
            status: 'APPROVED',
            reviewedBy: authUser!.userId,
            reviewedAt,
            reviewNotes: reviewNotes || null,
          },
        });
        if (approveClaimUpdate.count === 0) {
          throw new Error(
            'CLAIM_TX_ERROR:409:Payment claim was modified concurrently. Please refresh and retry.'
          );
        }

        const appliedAmount = roundCurrencyAmount(Math.min(claimAmount, balanceDue));
        const newPaidAmount = roundCurrencyAmount(Number(invoice.paidAmount) + appliedAmount);
        const newBalanceDue = Math.max(
          0,
          roundCurrencyAmount(Number(invoice.totalAmount) - newPaidAmount)
        );
        const newStatus = newBalanceDue <= 0.01 ? 'PAID' : 'PARTIALLY_PAID';

        const invUpdate = await tx.invoice.updateMany({
          where: {
            id: invoice.id,
            status: invoice.status,
            paidAmount: invoice.paidAmount,
          },
          data: {
            paidAmount: newPaidAmount,
            balanceDue: newStatus === 'PAID' ? 0 : newBalanceDue,
            status: newStatus,
          },
        });
        if (invUpdate.count === 0) {
          throw new Error(
            'CLAIM_TX_ERROR:409:Invoice balance changed concurrently. Please refresh and retry.'
          );
        }

        const payment = await tx.payment.create({
          data: {
            invoiceId: invoice.id,
            amount: appliedAmount,
            paymentMethod: mapClaimMethodToPrismaPaymentMethod(claim.paymentMethod),
            referenceNo: claim.referenceNo,
            idempotencyKey: `claim:${claim.id}`,
            isSimulated: false,
            paidAt: paidAtDate,
            notes: [claim.notes, reviewNotes ? `Verified: ${reviewNotes}` : null]
              .filter(Boolean)
              .join(' | ') || 'Verified patient payment claim',
            recordedBy: authUser!.userId,
          },
        });

        await syncCaseInvoiceTotals(tx, invoice.caseId);
        await syncCaseSettleBillSteps(tx, invoice.caseId);

        const [updatedClaim, updatedInvoice] = await Promise.all([
          tx.paymentClaim.findUnique({ where: { id } }),
          tx.invoice.findUnique({
            where: { id: invoice.id },
            include: {
              lineItems: { orderBy: { sortOrder: 'asc' } },
              payments: { orderBy: { paidAt: 'desc' } },
            },
          }),
        ]);

        return {
          ok: true as const,
          action: 'APPROVE' as const,
          claim: updatedClaim!,
          patientUserId: claim.patient.userId,
          referenceLabel: invoice.invoiceNumber,
          payment,
          invoice: updatedInvoice,
          bill: null,
        };
      }

      // MedicalBill branch
      const bill = claim.medicalBill!;
      if (['PAID', 'CANCELLED'].includes(bill.status)) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Cannot apply payment to ${bill.status} medical bill`,
          httpStatus: 400,
        };
      }

      if ((claim.currency || '').toUpperCase() !== (bill.currency || '').toUpperCase()) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Claim currency (${claim.currency}) does not match bill currency (${bill.currency})`,
          httpStatus: 400,
        };
      }

      const totalAmount = roundCurrencyAmount(Number(bill.totalAmount));
      const currentPaid = roundCurrencyAmount(Number(bill.paidAmount));
      const remainingBalance = Math.max(0, roundCurrencyAmount(totalAmount - currentPaid));
      if (claimAmount > remainingBalance + 0.01) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Claim amount (${claimAmount.toFixed(2)}) exceeds remaining bill balance (${remainingBalance.toFixed(2)})`,
          httpStatus: 400,
        };
      }

      // Locking current reads prevent REPEATABLE READ snapshot races across concurrent approvals
      let hasDuplicateBillRef = false;
      if (typeof tx.$queryRaw === 'function') {
        const [lockedClaims, lockedPayments] = await Promise.all([
          tx.$queryRaw<Array<{ id: string; status: string }>>`
            SELECT id, status FROM payment_claims WHERE reference_no = ${claim.referenceNo} FOR UPDATE
          `,
          tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM payments WHERE reference_no = ${claim.referenceNo} FOR UPDATE
          `,
        ]);
        if (Array.isArray(lockedClaims) && Array.isArray(lockedPayments)) {
          hasDuplicateBillRef =
            lockedPayments.length > 0 ||
            lockedClaims.some((row) => row.id !== claim.id && row.status === 'APPROVED');
        } else {
          const [dupApprovedClaim, dupPayment] = await Promise.all([
            tx.paymentClaim.findFirst({
              where: { id: { not: claim.id }, referenceNo: claim.referenceNo, status: 'APPROVED' },
              select: { id: true },
            }),
            tx.payment.findFirst({
              where: { referenceNo: claim.referenceNo },
              select: { id: true },
            }),
          ]);
          hasDuplicateBillRef = Boolean(dupApprovedClaim || dupPayment);
        }
      } else {
        const [dupApprovedClaim, dupPayment] = await Promise.all([
          tx.paymentClaim.findFirst({
            where: { id: { not: claim.id }, referenceNo: claim.referenceNo, status: 'APPROVED' },
            select: { id: true },
          }),
          tx.payment.findFirst({
            where: { referenceNo: claim.referenceNo },
            select: { id: true },
          }),
        ]);
        hasDuplicateBillRef = Boolean(dupApprovedClaim || dupPayment);
      }

      if (hasDuplicateBillRef) {
        throw new Error(
          'CLAIM_TX_ERROR:409:A payment with this reference number has already been verified and applied'
        );
      }

      const approveClaimUpdate = await tx.paymentClaim.updateMany({
        where: { id, status: 'PENDING_VERIFICATION' },
        data: {
          status: 'APPROVED',
          reviewedBy: authUser!.userId,
          reviewedAt,
          reviewNotes: reviewNotes || null,
        },
      });
      if (approveClaimUpdate.count === 0) {
        throw new Error(
          'CLAIM_TX_ERROR:409:Payment claim was modified concurrently. Please refresh and retry.'
        );
      }

      const appliedAmount = roundCurrencyAmount(Math.min(claimAmount, remainingBalance));
      const nextPaid = Math.min(totalAmount, roundCurrencyAmount(currentPaid + appliedAmount));
      const nextStatus = deriveBillStatus(totalAmount, nextPaid);
      const receiptLine = `[Verified ${claim.currency} ${appliedAmount.toFixed(2)} via ${claim.paymentMethod} Ref: ${claim.referenceNo} on ${reviewedAt.toISOString()}]`;
      const nextNotes = bill.notes ? `${bill.notes}\n${receiptLine}` : receiptLine;

      const billUpdate = await tx.medicalBill.updateMany({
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
      if (billUpdate.count === 0) {
        throw new Error(
          'CLAIM_TX_ERROR:409:Medical bill balance changed concurrently. Please refresh and retry.'
        );
      }

      if (nextStatus === 'PAID') {
        await syncCaseSettleBillSteps(tx, bill.caseId);
      }

      const [updatedClaim, updatedBill] = await Promise.all([
        tx.paymentClaim.findUnique({ where: { id } }),
        tx.medicalBill.findUnique({
          where: { id: bill.id },
          include: {
            hospital: { select: { id: true, name: true, city: true } },
            items: true,
          },
        }),
      ]);

      return {
        ok: true as const,
        action: 'APPROVE' as const,
        claim: updatedClaim!,
        patientUserId: claim.patient.userId,
        referenceLabel: bill.billNumber,
        payment: null,
        invoice: null,
        bill: updatedBill
          ? (() => {
              const { storageKey: _storageKey, ...rest } = updatedBill;
              void _storageKey;
              return rest;
            })()
          : null,
      };
    });

    if (!txResult.ok) {
      return apiError(txResult.code, txResult.message, txResult.httpStatus);
    }

    // Notify patient without failing a committed transaction
    try {
      await prisma.notification.create({
        data: {
          userId: txResult.patientUserId,
          channel: 'IN_APP',
          title:
            txResult.action === 'APPROVE'
              ? `Payment Verified: ${txResult.referenceLabel}`
              : `Payment Reference Rejected: ${txResult.referenceLabel}`,
          body:
            txResult.action === 'APPROVE'
              ? `Your ${txResult.claim.paymentMethod} payment of ${txResult.claim.currency} ${Number(txResult.claim.amount).toFixed(2)} (Ref: ${txResult.claim.referenceNo}) has been verified and applied to your balance.`
              : `Your ${txResult.claim.paymentMethod} payment claim of ${txResult.claim.currency} ${Number(txResult.claim.amount).toFixed(2)} (Ref: ${txResult.claim.referenceNo}) could not be verified. Reason: ${reviewNotes}`,
          triggerEvent:
            txResult.action === 'APPROVE'
              ? 'PAYMENT_CLAIM_APPROVED'
              : 'PAYMENT_CLAIM_REJECTED',
        },
      });
    } catch (notifyErr) {
      console.error('Failed to notify patient of claim review:', notifyErr);
    }

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action:
        txResult.action === 'APPROVE' ? 'PAYMENT_CLAIM_APPROVED' : 'PAYMENT_CLAIM_REJECTED',
      entityType: 'PaymentClaim',
      entityId: txResult.claim.id,
      oldValue: { status: 'PENDING_VERIFICATION' },
      newValue: {
        status: txResult.claim.status,
        referenceNo: txResult.claim.referenceNo,
        amount: Number(txResult.claim.amount),
        currency: txResult.claim.currency,
        invoiceId: txResult.claim.invoiceId,
        medicalBillId: txResult.claim.medicalBillId,
        paymentId: txResult.payment?.id ?? null,
        reviewNotes: reviewNotes || null,
      },
      ipAddress,
      userAgent,
      requestMethod: 'PUT',
      route: '/api/v1/finance/claims',
    });

    return apiSuccess({
      claim: txResult.claim,
      payment: txResult.payment,
      invoice: txResult.invoice,
      bill: txResult.bill,
    });
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === 'P2034') {
      return apiError(
        ERROR_CODES.CONFLICT,
        'Payment claim conflicted with a concurrent update. Please refresh and retry.',
        409
      );
    }
    if (err instanceof Error && err.message.startsWith('CLAIM_TX_ERROR:')) {
      const parts = err.message.split(':');
      const status = Number(parts[1]) || 400;
      const message = parts.slice(2).join(':');
      return apiError(
        status === 409 ? ERROR_CODES.CONFLICT : ERROR_CODES.BAD_REQUEST,
        message,
        status
      );
    }
    console.error('Failed to review payment claim:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to review payment claim', 500);
  }
}
