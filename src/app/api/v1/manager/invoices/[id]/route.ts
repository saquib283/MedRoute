import { NextResponse, type NextRequest } from 'next/server';
import { InvoiceStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import { z } from 'zod';
import { sanitizeInvoiceForViewer, syncCaseInvoiceTotals } from '@/lib/services/billing.service';

const ALLOWED_INVOICE_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  DRAFT: ['SENT', 'CANCELLED'],
  SENT: ['PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED', 'REFUNDED'],
  PARTIALLY_PAID: ['PAID', 'OVERDUE', 'CANCELLED', 'REFUNDED'],
  OVERDUE: ['PARTIALLY_PAID', 'PAID', 'CANCELLED', 'REFUNDED'],
  PAID: ['REFUNDED'],
  CANCELLED: [],
  REFUNDED: [],
};

const updateInvoiceSchema = z.object({
  status: z.enum(['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED', 'REFUNDED']).optional(),
  notes: z.string().optional(),
  dueDate: z.string().optional(),
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { id } = await params;

    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        lineItems: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { paidAt: 'desc' } },
        hospital: { select: { id: true, name: true, city: true, address: true } },
        case: {
          select: {
            id: true,
            status: true,
            managerId: true,
            patient: {
              select: {
                id: true,
                nationality: true,
                assignedManagerId: true,
                user: { select: { fullName: true, email: true, phone: true } },
              },
            },
          },
        },
      },
    });

    if (!invoice) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    if (
      userRole === 'MANAGER' &&
      invoice.case.managerId !== userId &&
      invoice.case.patient?.assignedManagerId !== userId
    ) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    return NextResponse.json({
      success: true,
      data: {
        invoice: sanitizeInvoiceForViewer(invoice as unknown as Record<string, unknown>, userRole),
      },
    });
  } catch (err) {
    console.error('Failed to get invoice:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { id } = await params;
    const existing = await prisma.invoice.findUnique({
      where: { id },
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
    if (!existing) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }
    if (
      userRole === 'MANAGER' &&
      existing.case.managerId !== userId &&
      existing.case.patient?.assignedManagerId !== userId
    ) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    if (userRole === 'MANAGER' && existing.case.status === 'CLOSED') {
      return NextResponse.json({ error: 'Cannot update invoice on a closed case' }, { status: 400 });
    }

    const body = await request.json();
    const parsed = updateInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation error', details: parsed.error.issues }, { status: 400 });
    }

    if (parsed.data.dueDate !== undefined && Number.isNaN(new Date(parsed.data.dueDate).getTime())) {
      return NextResponse.json({ error: 'Invalid dueDate' }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    const targetStatus = parsed.data.status;
    const isStatusChange = targetStatus !== undefined && targetStatus !== existing.status;

    if (isStatusChange) {
      const allowedNext = ALLOWED_INVOICE_TRANSITIONS[existing.status] ?? [];
      if (!allowedNext.includes(targetStatus)) {
        return NextResponse.json(
          { error: `Invalid invoice status transition from ${existing.status} to ${targetStatus}` },
          { status: 400 }
        );
      }

      const paidAmount = Number(existing.paidAmount);
      const balanceDue = Number(existing.balanceDue);
      if (targetStatus === 'PAID' && (paidAmount <= 0 || balanceDue > 0.01)) {
        return NextResponse.json(
          { error: 'Cannot mark invoice as PAID without full recorded payments' },
          { status: 400 }
        );
      }
      if (targetStatus === 'PARTIALLY_PAID' && paidAmount <= 0) {
        return NextResponse.json(
          { error: 'Cannot mark invoice as PARTIALLY_PAID without a recorded payment' },
          { status: 400 }
        );
      }

      updateData.status = targetStatus;
      if (targetStatus === 'SENT') updateData.issuedAt = new Date();
      if (targetStatus === 'CANCELLED' || targetStatus === 'REFUNDED') {
        updateData.balanceDue = 0;
      }
    }
    if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes;
    if (parsed.data.dueDate !== undefined) updateData.dueDate = new Date(parsed.data.dueDate);

    const updated = await prisma.$transaction(async (tx) => {
      const nextInvoice = await tx.invoice.update({
        where: { id },
        data: updateData,
        include: {
          lineItems: { orderBy: { sortOrder: 'asc' } },
          payments: { orderBy: { paidAt: 'desc' } },
        },
      });

      // SettlementStatus enum has no CANCELLED/VOID value; move linked PENDING vouchers to DISPUTED with a [VOIDED] note
      if (
        isStatusChange &&
        (targetStatus === 'CANCELLED' || targetStatus === 'REFUNDED') &&
        typeof tx.partnerSettlement?.updateMany === 'function'
      ) {
        await tx.partnerSettlement.updateMany({
          where: { invoiceId: id, status: 'PENDING' },
          data: {
            status: 'DISPUTED',
            notes: `[VOIDED] Linked invoice ${existing.invoiceNumber} transitioned to ${targetStatus} on ${new Date().toISOString()}`,
          },
        });
      }

      await syncCaseInvoiceTotals(tx, existing.caseId);

      return nextInvoice;
    });

    void createChainedAuditLog({
      actorId: userId,
      action: isStatusChange ? AUDIT_ACTIONS.STATUS_CHANGE : AUDIT_ACTIONS.UPDATE_BILL,
      entityType: 'Invoice',
      entityId: id,
      oldValue: {
        status: existing.status,
        notes: existing.notes,
        dueDate: existing.dueDate,
        balanceDue: Number(existing.balanceDue),
      },
      newValue: {
        status: updated.status,
        notes: updated.notes,
        dueDate: updated.dueDate,
        balanceDue: Number(updated.balanceDue),
      },
      ipAddress: getClientIP(request),
      route: `/api/v1/manager/invoices/${id}`,
    });

    return NextResponse.json({
      success: true,
      data: {
        invoice: sanitizeInvoiceForViewer(updated as unknown as Record<string, unknown>, userRole),
      },
    });
  } catch (err) {
    console.error('Failed to update invoice:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
