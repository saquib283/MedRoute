import { type NextRequest } from 'next/server';
import { InvoiceStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import {
  sanitizeInvoiceForViewer,
  syncCaseInvoiceTotals,
  syncCaseSettleBillSteps,
} from '@/lib/services/billing.service';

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
  status: z
    .enum(['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED', 'REFUNDED'])
    .optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  dueDate: z.string().trim().nullable().optional(),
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
      return apiError(ERROR_CODES.FORBIDDEN, 'Manager or Admin access required', 403);
    }

    const { id } = await params;

    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        lineItems: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { paidAt: 'desc' } },
        hospital: { select: { id: true, name: true, city: true, address: true } },
        hotel: { select: { id: true, name: true, city: true } },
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
      return apiError(ERROR_CODES.NOT_FOUND, 'Invoice not found', 404);
    }

    if (
      userRole === 'MANAGER' &&
      invoice.case.managerId !== userId &&
      invoice.case.patient?.assignedManagerId !== userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Not authorized to view this invoice', 403);
    }

    return apiSuccess({
      invoice: sanitizeInvoiceForViewer(invoice as unknown as Record<string, unknown>, userRole),
    });
  } catch (err) {
    console.error('Failed to get invoice:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to load invoice', 500);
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
      return apiError(ERROR_CODES.FORBIDDEN, 'Manager or Admin access required', 403);
    }

    const { id } = await params;

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Request body must be a JSON object', 400);
    }

    const parsed = updateInvoiceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid invoice update payload',
        400
      );
    }

    let parsedDueDate: Date | null | undefined;
    if (parsed.data.dueDate !== undefined) {
      if (parsed.data.dueDate === null || parsed.data.dueDate === '') {
        parsedDueDate = null;
      } else {
        const d = new Date(parsed.data.dueDate);
        if (Number.isNaN(d.getTime())) {
          return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid dueDate', 400);
        }
        parsedDueDate = d;
      }
    }

    const txResult = await prisma.$transaction(async (tx) => {
      const existing = await tx.invoice.findUnique({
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
        return {
          ok: false as const,
          code: ERROR_CODES.NOT_FOUND,
          message: 'Invoice not found',
          httpStatus: 404,
        };
      }

      if (
        userRole === 'MANAGER' &&
        existing.case.managerId !== userId &&
        existing.case.patient?.assignedManagerId !== userId
      ) {
        return {
          ok: false as const,
          code: ERROR_CODES.FORBIDDEN,
          message: 'Not authorized to update this invoice',
          httpStatus: 403,
        };
      }

      if (userRole === 'MANAGER' && existing.case.status === 'CLOSED') {
        return {
          ok: false as const,
          code: ERROR_CODES.CASE_ALREADY_CLOSED,
          message: 'Cannot update invoice on a closed case',
          httpStatus: 400,
        };
      }

      const paidAmount = Number(existing.paidAmount);
      const balanceDue = Number(existing.balanceDue);
      const targetStatus = parsed.data.status;
      const isStatusChange = targetStatus !== undefined && targetStatus !== existing.status;

      if (
        parsedDueDate !== undefined &&
        ['PAID', 'CANCELLED', 'REFUNDED'].includes(existing.status)
      ) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Cannot modify dueDate on a ${existing.status} invoice`,
          httpStatus: 400,
        };
      }

      const updateData: Record<string, unknown> = {};

      if (isStatusChange) {
        const allowedNext = ALLOWED_INVOICE_TRANSITIONS[existing.status] ?? [];
        if (!allowedNext.includes(targetStatus)) {
          return {
            ok: false as const,
            code: ERROR_CODES.INVALID_STATUS_TRANSITION,
            message: `Invalid invoice status transition from ${existing.status} to ${targetStatus}`,
            httpStatus: 400,
          };
        }

        if (targetStatus === 'REFUNDED' && userRole !== 'ADMIN') {
          return {
            ok: false as const,
            code: ERROR_CODES.FORBIDDEN,
            message: 'Only administrators can mark an invoice as REFUNDED',
            httpStatus: 403,
          };
        }

        if (targetStatus === 'REFUNDED' && paidAmount <= 0) {
          return {
            ok: false as const,
            code: ERROR_CODES.BAD_REQUEST,
            message: 'Cannot mark invoice as REFUNDED when no payments have been recorded',
            httpStatus: 400,
          };
        }

        if (targetStatus === 'CANCELLED' && paidAmount > 0) {
          if (userRole !== 'ADMIN') {
            return {
              ok: false as const,
              code: ERROR_CODES.FORBIDDEN,
              message: 'Only administrators can cancel or refund invoices with recorded payments',
              httpStatus: 403,
            };
          }
          return {
            ok: false as const,
            code: ERROR_CODES.BAD_REQUEST,
            message: 'Cannot cancel an invoice with recorded payments; mark it REFUNDED instead',
            httpStatus: 400,
          };
        }

        if (targetStatus === 'PAID' && (paidAmount <= 0 || balanceDue > 0.01)) {
          return {
            ok: false as const,
            code: ERROR_CODES.BAD_REQUEST,
            message: 'Cannot mark invoice as PAID without full recorded payments',
            httpStatus: 400,
          };
        }

        if (targetStatus === 'PARTIALLY_PAID' && paidAmount <= 0) {
          return {
            ok: false as const,
            code: ERROR_CODES.BAD_REQUEST,
            message: 'Cannot mark invoice as PARTIALLY_PAID without a recorded payment',
            httpStatus: 400,
          };
        }

        updateData.status = targetStatus;
        if (targetStatus === 'SENT') updateData.issuedAt = new Date();
        if (targetStatus === 'CANCELLED' || targetStatus === 'REFUNDED') {
          updateData.balanceDue = 0;
        }
      }

      if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes;
      if (parsedDueDate !== undefined) updateData.dueDate = parsedDueDate;

      if (Object.keys(updateData).length === 0) {
        const current = await tx.invoice.findUnique({
          where: { id },
          include: {
            lineItems: { orderBy: { sortOrder: 'asc' } },
            payments: { orderBy: { paidAt: 'desc' } },
          },
        });
        return {
          ok: true as const,
          existing,
          updated: current!,
          isStatusChange: false,
          processedSettlementCount: 0,
          voidedSettlementCount: 0,
        };
      }

      const conditionalUpdate = await tx.invoice.updateMany({
        where: {
          id,
          status: existing.status,
          paidAmount: existing.paidAmount,
        },
        data: updateData,
      });
      if (conditionalUpdate.count === 0) {
        return {
          ok: false as const,
          code: ERROR_CODES.CONFLICT,
          message: 'Invoice was modified concurrently. Please refresh and retry.',
          httpStatus: 409,
        };
      }

      let processedSettlementCount = 0;
      let voidedSettlementCount = 0;

      if (
        isStatusChange &&
        (targetStatus === 'CANCELLED' || targetStatus === 'REFUNDED') &&
        typeof tx.partnerSettlement?.findMany === 'function'
      ) {
        const linkedSettlements = await tx.partnerSettlement.findMany({
          where: { invoiceId: id },
          select: { id: true, status: true, notes: true },
        });
        const nowIso = new Date().toISOString();
        const voidMarker = `[VOIDED] Linked invoice ${existing.invoiceNumber} transitioned to ${targetStatus} on ${nowIso}`;

        for (const settlement of linkedSettlements) {
          if (settlement.status === 'PROCESSED') {
            processedSettlementCount += 1;
            continue;
          }
          if (settlement.status === 'PENDING' || settlement.status === 'APPROVED') {
            const appendedNotes = settlement.notes
              ? `${settlement.notes}\n${voidMarker}`
              : voidMarker;
            await tx.partnerSettlement.update({
              where: { id: settlement.id },
              data: {
                status: 'DISPUTED',
                notes: appendedNotes,
              },
            });
            voidedSettlementCount += 1;
          }
        }
      }

      await syncCaseInvoiceTotals(tx, existing.caseId);
      if (isStatusChange && (targetStatus === 'CANCELLED' || targetStatus === 'REFUNDED')) {
        await syncCaseSettleBillSteps(tx, existing.caseId);
      }

      const updated = await tx.invoice.findUnique({
        where: { id },
        include: {
          lineItems: { orderBy: { sortOrder: 'asc' } },
          payments: { orderBy: { paidAt: 'desc' } },
        },
      });

      return {
        ok: true as const,
        existing,
        updated: updated!,
        isStatusChange,
        processedSettlementCount,
        voidedSettlementCount,
      };
    });

    if (!txResult.ok) {
      return apiError(txResult.code, txResult.message, txResult.httpStatus);
    }

    const { existing, updated, isStatusChange, processedSettlementCount, voidedSettlementCount } =
      txResult;
    const processedSettlementWarning =
      processedSettlementCount > 0
        ? `Warning: ${processedSettlementCount} linked partner settlement(s) have already been PROCESSED and require manual clawback reconciliation.`
        : null;

    await createChainedAuditLog({
      actorId: userId,
      action: isStatusChange ? AUDIT_ACTIONS.STATUS_CHANGE : AUDIT_ACTIONS.UPDATE_BILL,
      entityType: 'Invoice',
      entityId: id,
      oldValue: {
        status: existing.status,
        notes: existing.notes,
        dueDate: existing.dueDate ? existing.dueDate.toISOString() : null,
        balanceDue: Number(existing.balanceDue),
      },
      newValue: {
        status: updated.status,
        notes: updated.notes,
        dueDate: updated.dueDate ? updated.dueDate.toISOString() : null,
        balanceDue: Number(updated.balanceDue),
        ...(voidedSettlementCount > 0 ? { voidedSettlementCount } : {}),
        ...(processedSettlementCount > 0 ? { processedSettlementCount } : {}),
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || 'Unknown',
      requestMethod: 'PUT',
      route: `/api/v1/manager/invoices/${id}`,
    });

    return apiSuccess({
      invoice: sanitizeInvoiceForViewer(updated as unknown as Record<string, unknown>, userRole),
      ...(processedSettlementWarning
        ? { warning: processedSettlementWarning, processedSettlementCount }
        : {}),
      ...(voidedSettlementCount > 0 ? { voidedSettlementCount } : {}),
    });
  } catch (err) {
    console.error('Failed to update invoice:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update invoice', 500);
  }
}
