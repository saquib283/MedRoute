import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { roundCurrencyAmount } from '@/lib/services/billing.service';
import { SettlementStatus } from '@prisma/client';

const ALLOWED_SETTLEMENT_TRANSITIONS: Record<SettlementStatus, SettlementStatus[]> = {
  PENDING: ['APPROVED', 'DISPUTED'],
  APPROVED: ['PROCESSED', 'DISPUTED'],
  DISPUTED: ['APPROVED', 'PENDING'],
  PROCESSED: [],
};

const updateSettlementSchema = z.object({
  id: z.string().trim().min(1, 'Settlement id is required'),
  status: z.enum(['PENDING', 'APPROVED', 'PROCESSED', 'DISPUTED']),
  paymentReference: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required to view partner settlements', 403);
    }

    const { searchParams } = new URL(request.url);
    const partnerType = searchParams.get('partnerType');
    const status = searchParams.get('status');

    const where: Record<string, unknown> = {};
    if (partnerType) where.partnerType = partnerType;
    if (status) where.status = status as SettlementStatus;

    const settlements = await prisma.partnerSettlement.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        invoice: {
          select: {
            invoiceNumber: true,
            status: true,
            case: {
              select: {
                id: true,
                patient: { select: { nationality: true, user: { select: { fullName: true } } } },
              },
            },
          },
        },
      },
    });

    const totalsByCurrency: Record<
      string,
      { gross: number; commission: number; netPayable: number; count: number }
    > = {};
    for (const s of settlements) {
      const code = (s.currency || 'INR').toUpperCase();
      if (!totalsByCurrency[code]) {
        totalsByCurrency[code] = { gross: 0, commission: 0, netPayable: 0, count: 0 };
      }
      totalsByCurrency[code].gross = roundCurrencyAmount(
        totalsByCurrency[code].gross + Number(s.grossAmount)
      );
      totalsByCurrency[code].commission = roundCurrencyAmount(
        totalsByCurrency[code].commission + Number(s.commissionAmount)
      );
      totalsByCurrency[code].netPayable = roundCurrencyAmount(
        totalsByCurrency[code].netPayable + Number(s.netPayable)
      );
      totalsByCurrency[code].count += 1;
    }

    return apiSuccess({
      settlements,
      summary: {
        totalSettlements: settlements.length,
        totalsByCurrency,
        pendingCount: settlements.filter((s) => s.status === 'PENDING').length,
        processedCount: settlements.filter((s) => s.status === 'PROCESSED').length,
      },
    });
  } catch (err) {
    console.error('Failed to list partner settlements:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch settlement records', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required to manage partner settlements', 403);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }

    const parsed = updateSettlementSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, parsed.error.issues[0]?.message || 'Invalid settlement update', 400);
    }

    const { id, status, paymentReference, notes } = parsed.data;

    const existing = await prisma.partnerSettlement.findUnique({
      where: { id },
      include: {
        invoice: { select: { status: true } },
      },
    });
    if (!existing) return apiError(ERROR_CODES.NOT_FOUND, 'Settlement record not found', 404);

    const allowedNext = ALLOWED_SETTLEMENT_TRANSITIONS[existing.status] ?? [];
    if (status === existing.status || !allowedNext.includes(status)) {
      return apiError(
        ERROR_CODES.INVALID_STATUS_TRANSITION,
        `Invalid settlement status transition from ${existing.status} to ${status}`,
        400
      );
    }

    if (status === 'PROCESSED' && existing.invoice?.status !== 'PAID') {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Cannot mark settlement as PROCESSED unless the linked invoice is PAID',
        400
      );
    }

    const effectiveReference = paymentReference || existing.paymentReference?.trim() || '';
    if (status === 'PROCESSED' && !effectiveReference) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'paymentReference is required before marking a settlement as PROCESSED',
        400
      );
    }

    const updateData: Record<string, unknown> = {
      status,
    };
    if (paymentReference) updateData.paymentReference = paymentReference;
    if (notes !== undefined) updateData.notes = notes;
    if (status === 'PROCESSED') {
      updateData.paidAt = new Date();
      updateData.processedBy = authUser!.email;
    }

    const updateResult = await prisma.partnerSettlement.updateMany({
      where: { id, status: existing.status },
      data: updateData,
    });
    if (updateResult.count === 0) {
      return apiError(
        ERROR_CODES.CONFLICT,
        'Settlement status was modified concurrently. Please refresh and retry.',
        409
      );
    }

    const updated = await prisma.partnerSettlement.findUnique({ where: { id } });
    if (!updated) return apiError(ERROR_CODES.NOT_FOUND, 'Settlement record not found', 404);

    void createAuditLog({
      actorId: authUser!.userId,
      action: `PARTNER_SETTLEMENT_${status}`,
      entityType: 'PartnerSettlement',
      entityId: updated.id,
      oldValue: { status: existing.status },
      newValue: { status: updated.status, paymentReference: updated.paymentReference },
      route: '/api/v1/finance/settlements',
    });

    return apiSuccess({ settlement: updated });
  } catch (err) {
    console.error('Failed to update partner settlement:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update settlement record', 500);
  }
}
