import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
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
    const body = await request.json();
    const parsed = recordPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, parsed.error.issues[0].message, 400);
    }

    const invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        case: {
          select: {
            managerId: true,
            patient: { select: { assignedManagerId: true } },
          },
        },
      },
    });
    if (!invoice) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Invoice not found', 404);
    }

    if (
      authUser!.role === 'MANAGER' &&
      invoice.case.managerId !== authUser!.userId &&
      invoice.case.patient?.assignedManagerId !== authUser!.userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'You can only record payments for assigned cases', 403);
    }

    if (['PAID', 'CANCELLED', 'REFUNDED'].includes(invoice.status)) {
      return apiError(ERROR_CODES.BAD_REQUEST, `Cannot record payment on ${invoice.status} invoice`, 400);
    }

    const { amount, paymentMethod, referenceNo, paidAt, notes } = parsed.data;
    const paidAtDate = new Date(paidAt);
    if (Number.isNaN(paidAtDate.getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid payment date', 400);
    }

    const balanceDue = Number(invoice.balanceDue);
    if (amount > balanceDue + 0.01) {
      return apiError(ERROR_CODES.BAD_REQUEST, `Payment exceeds balance due (${balanceDue.toFixed(2)})`, 400);
    }

    const appliedAmount = Math.min(amount, balanceDue);
    const payment = await prisma.$transaction(async (tx) => {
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

      const newPaidAmount = Number(invoice.paidAmount) + appliedAmount;
      const newBalanceDue = Math.max(0, Number(invoice.totalAmount) - newPaidAmount);
      const newStatus = newBalanceDue <= 0.01 ? 'PAID' : 'PARTIALLY_PAID';

      await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          paidAmount: newPaidAmount,
          balanceDue: newStatus === 'PAID' ? 0 : Number(newBalanceDue.toFixed(2)),
          status: newStatus,
        },
      });

      const allInvoices = await tx.invoice.findMany({
        where: { caseId: invoice.caseId, status: { not: 'CANCELLED' } },
      });
      const totalBilled = allInvoices.reduce((sum, inv) => sum + Number(inv.totalAmount), 0);
      const totalPaid = allInvoices.reduce((sum, inv) => sum + Number(inv.paidAmount), 0);

      await tx.case.update({
        where: { id: invoice.caseId },
        data: {
          totalBilledAmount: totalBilled,
          totalPaidAmount: totalPaid,
        },
      });

      return created;
    });

    return apiSuccess({ payment }, undefined, 201);
  } catch (err) {
    console.error('Failed to record payment:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to record payment', 500);
  }
}
