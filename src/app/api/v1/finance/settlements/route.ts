import { NextRequest } from 'next/server';
import { z } from 'zod';
import { SettlementStatus } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import { getActiveCommissionRule } from '@/lib/finance/commission-engine';
import { roundCurrencyAmount } from '@/lib/services/billing.service';

const SETTLEMENT_STATUS_VALUES = ['PENDING', 'APPROVED', 'PROCESSED', 'DISPUTED'] as const;
const PARTNER_TYPE_VALUES = ['HOSPITAL', 'HOTEL', 'LOGISTICS'] as const;
const DECIMAL_12_2_MAX = 9_999_999_999.99;

const ALLOWED_SETTLEMENT_TRANSITIONS: Record<SettlementStatus, SettlementStatus[]> = {
  PENDING: ['APPROVED', 'DISPUTED'],
  APPROVED: ['PROCESSED', 'DISPUTED'],
  DISPUTED: ['APPROVED', 'PENDING'],
  PROCESSED: [],
};

const querySchema = z.object({
  partnerType: z.enum(PARTNER_TYPE_VALUES).optional(),
  status: z.enum(SETTLEMENT_STATUS_VALUES).optional(),
});

const updateSettlementSchema = z.object({
  id: z.string().trim().min(1, 'Settlement id is required'),
  status: z.enum(SETTLEMENT_STATUS_VALUES),
  paymentReference: z.string().max(191).optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
});

const createSettlementSchema = z.object({
  invoiceId: z.string().trim().min(1, 'invoiceId is required'),
  partnerType: z.enum(PARTNER_TYPE_VALUES),
  partnerId: z.string().trim().min(1, 'partnerId is required'),
  partnerName: z.string().trim().min(1).max(200).optional(),
  grossAmount: z.coerce
    .number()
    .finite('grossAmount must be finite')
    .positive('grossAmount must be greater than zero')
    .max(DECIMAL_12_2_MAX)
    .optional(),
  commissionRate: z.coerce
    .number()
    .finite('commissionRate must be finite')
    .min(0, 'commissionRate must be between 0 and 100')
    .max(100, 'commissionRate must be between 0 and 100')
    .optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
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

function snapshotSettlement(s: {
  settlementNumber: string;
  partnerType: string;
  partnerId: string;
  partnerName: string;
  invoiceId: string;
  grossAmount: unknown;
  commissionRate: unknown;
  commissionAmount: unknown;
  netPayable: unknown;
  currency: string;
  status: SettlementStatus;
  paymentReference: string | null;
  paidAt: Date | null;
  processedBy: string | null;
  notes: string | null;
}) {
  return {
    settlementNumber: s.settlementNumber,
    partnerType: s.partnerType,
    partnerId: s.partnerId,
    partnerName: s.partnerName,
    invoiceId: s.invoiceId,
    grossAmount: Number(s.grossAmount),
    commissionRate: Number(s.commissionRate),
    commissionAmount: Number(s.commissionAmount),
    netPayable: Number(s.netPayable),
    currency: s.currency,
    status: s.status,
    paymentReference: s.paymentReference,
    paidAt: s.paidAt ? s.paidAt.toISOString() : null,
    processedBy: s.processedBy,
    notes: s.notes,
  };
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Admin access required to view partner settlements',
        403
      );
    }

    const { searchParams } = new URL(request.url);
    const parsedQuery = querySchema.safeParse({
      partnerType: searchParams.get('partnerType') || undefined,
      status: searchParams.get('status') || undefined,
    });
    if (!parsedQuery.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsedQuery.error.issues[0]?.message || 'Invalid query parameters',
        400
      );
    }

    const { partnerType, status } = parsedQuery.data;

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
            currency: true,
            totalAmount: true,
            paidAmount: true,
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
    const statusBuckets: Record<
      SettlementStatus,
      { count: number; netPayableByCurrency: Record<string, number> }
    > = {
      PENDING: { count: 0, netPayableByCurrency: {} },
      APPROVED: { count: 0, netPayableByCurrency: {} },
      PROCESSED: { count: 0, netPayableByCurrency: {} },
      DISPUTED: { count: 0, netPayableByCurrency: {} },
    };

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

      const bucket = statusBuckets[s.status];
      if (bucket) {
        bucket.count += 1;
        bucket.netPayableByCurrency[code] = roundCurrencyAmount(
          (bucket.netPayableByCurrency[code] || 0) + Number(s.netPayable)
        );
      }
    }

    return apiSuccess({
      settlements,
      summary: {
        totalSettlements: settlements.length,
        totalsByCurrency,
        statusBuckets,
        pendingCount: statusBuckets.PENDING.count,
        approvedCount: statusBuckets.APPROVED.count,
        processedCount: statusBuckets.PROCESSED.count,
        disputedCount: statusBuckets.DISPUTED.count,
      },
    });
  } catch (err) {
    console.error('Failed to list partner settlements:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch settlement records', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Admin access required to create partner settlements',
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

    const parsed = createSettlementSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid settlement payload',
        400
      );
    }

    const { invoiceId, partnerType, partnerId, partnerName, grossAmount, commissionRate, notes } =
      parsed.data;

    const invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      select: {
        id: true,
        invoiceNumber: true,
        status: true,
        subtotal: true,
        totalAmount: true,
        currency: true,
      },
    });
    if (!invoice) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Invoice not found', 404);
    }
    if (['DRAFT', 'CANCELLED', 'REFUNDED'].includes(invoice.status)) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `Cannot create a settlement for an invoice in ${invoice.status} status`,
        400
      );
    }

    let resolvedPartnerName = partnerName || '';
    if (partnerType === 'HOSPITAL') {
      const hospital = await prisma.hospital.findUnique({
        where: { id: partnerId },
        select: { id: true, name: true },
      });
      if (!hospital) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Partner hospital not found', 400);
      }
      resolvedPartnerName = partnerName || hospital.name;
    } else if (partnerType === 'HOTEL') {
      const hotel = await prisma.hotel.findUnique({
        where: { id: partnerId },
        select: { id: true, name: true },
      });
      if (!hotel) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Partner hotel not found', 400);
      }
      resolvedPartnerName = partnerName || hotel.name;
    } else if (!resolvedPartnerName) {
      resolvedPartnerName = 'Logistics Partner';
    }

    const currency = (invoice.currency || 'INR').toUpperCase();
    const effectiveGross = roundCurrencyAmount(
      grossAmount !== undefined ? grossAmount : Number(invoice.subtotal)
    );
    const maxAllowedGross = roundCurrencyAmount(Number(invoice.totalAmount));
    if (!Number.isFinite(effectiveGross) || effectiveGross <= 0) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'grossAmount must be greater than zero', 400);
    }
    if (effectiveGross > maxAllowedGross + 0.01) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `grossAmount cannot exceed invoice total (${currency} ${maxAllowedGross.toFixed(2)})`,
        400
      );
    }

    let effectiveRate = commissionRate;
    if (effectiveRate === undefined) {
      const ruleCategory =
        partnerType === 'HOSPITAL'
          ? 'HOSPITAL_SURGICAL'
          : partnerType === 'HOTEL'
            ? 'HOTEL_ACCOMMODATION'
            : 'LOGISTICS_TRANSFER';
      const rule = await getActiveCommissionRule(
        ruleCategory,
        partnerType === 'LOGISTICS' ? null : partnerId,
        currency
      );
      effectiveRate = rule.ratePercent;
    }

    const commissionAmount = roundCurrencyAmount(effectiveGross * (effectiveRate / 100));
    const netPayable = roundCurrencyAmount(Math.max(0, effectiveGross - commissionAmount));
    const prefix =
      partnerType === 'HOSPITAL'
        ? 'MR-SET-HSP'
        : partnerType === 'HOTEL'
          ? 'MR-SET-HTL'
          : 'MR-SET-LOG';

    let settlement;
    try {
      settlement = await prisma.partnerSettlement.create({
        data: {
          settlementNumber: generateVerificationCode(prefix),
          partnerType,
          partnerId,
          partnerName: resolvedPartnerName,
          invoiceId,
          grossAmount: effectiveGross,
          commissionRate: effectiveRate,
          commissionAmount,
          netPayable,
          currency,
          status: 'PENDING',
          notes: notes || null,
        },
      });
    } catch (err) {
      const unique = isPrismaUniqueError(err);
      if (unique.isP2002) {
        return apiError(
          ERROR_CODES.CONFLICT,
          'A settlement already exists for this invoice and partner',
          409
        );
      }
      throw err;
    }

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: 'PARTNER_SETTLEMENT_CREATED',
      entityType: 'PartnerSettlement',
      entityId: settlement.id,
      newValue: snapshotSettlement(settlement),
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || 'Unknown',
      requestMethod: 'POST',
      route: '/api/v1/finance/settlements',
    });

    return apiSuccess({ settlement }, undefined, 201);
  } catch (err) {
    console.error('Failed to create partner settlement:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to create settlement record', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Admin access required to manage partner settlements',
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

    const parsed = updateSettlementSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid settlement update',
        400
      );
    }

    const { id, status, paymentReference, notes } = parsed.data;
    const sanitizedReference = paymentReference ? sanitizeReference(paymentReference) : undefined;

    const txResult = await prisma.$transaction(async (tx) => {
      const existing = await tx.partnerSettlement.findUnique({
        where: { id },
        include: {
          invoice: {
            select: {
              id: true,
              status: true,
              payments: {
                select: {
                  id: true,
                  isSimulated: true,
                  amount: true,
                },
              },
            },
          },
        },
      });
      if (!existing) {
        return {
          ok: false as const,
          code: ERROR_CODES.NOT_FOUND,
          message: 'Settlement record not found',
          httpStatus: 404,
        };
      }

      const allowedNext = ALLOWED_SETTLEMENT_TRANSITIONS[existing.status] ?? [];
      if (status === existing.status || !allowedNext.includes(status)) {
        return {
          ok: false as const,
          code: ERROR_CODES.INVALID_STATUS_TRANSITION,
          message: `Invalid settlement status transition from ${existing.status} to ${status}`,
          httpStatus: 400,
        };
      }

      if (
        status === 'APPROVED' &&
        (!existing.invoice || ['DRAFT', 'CANCELLED', 'REFUNDED'].includes(existing.invoice.status))
      ) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Cannot approve settlement for an invoice in ${existing.invoice?.status || 'UNKNOWN'} status`,
          httpStatus: 400,
        };
      }

      if (status === 'PROCESSED' && existing.invoice?.status !== 'PAID') {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: 'Cannot mark settlement as PROCESSED unless the linked invoice is PAID',
          httpStatus: 400,
        };
      }

      const hasSimulatedPayment = Boolean(
        existing.invoice?.payments?.some((p) => p.isSimulated === true)
      );
      if (
        process.env.NODE_ENV === 'production' &&
        hasSimulatedPayment &&
        (status === 'APPROVED' || status === 'PROCESSED')
      ) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message:
            'Cannot approve or process partner payout in production for an invoice settled with simulated payments',
          httpStatus: 400,
        };
      }

      if (status === 'PROCESSED' && (!sanitizedReference || sanitizedReference.length < 3)) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message:
            'A fresh paymentReference (UTR) of at least 3 characters is required when marking a settlement as PROCESSED',
          httpStatus: 400,
        };
      }

      const updateData: Record<string, unknown> = { status };
      if (sanitizedReference) updateData.paymentReference = sanitizedReference;
      if (notes !== undefined) updateData.notes = notes;
      if (status === 'PROCESSED') {
        updateData.paidAt = new Date();
        updateData.processedBy = authUser!.email;
      }

      const updateResult = await tx.partnerSettlement.updateMany({
        where: { id, status: existing.status },
        data: updateData,
      });
      if (updateResult.count === 0) {
        return {
          ok: false as const,
          code: ERROR_CODES.CONFLICT,
          message: 'Settlement status was modified concurrently. Please refresh and retry.',
          httpStatus: 409,
        };
      }

      const updated = await tx.partnerSettlement.findUnique({ where: { id } });
      if (!updated) {
        return {
          ok: false as const,
          code: ERROR_CODES.NOT_FOUND,
          message: 'Settlement record not found',
          httpStatus: 404,
        };
      }

      return { ok: true as const, existing, updated };
    });

    if (!txResult.ok) {
      return apiError(txResult.code, txResult.message, txResult.httpStatus);
    }

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: `PARTNER_SETTLEMENT_${status}`,
      entityType: 'PartnerSettlement',
      entityId: txResult.updated.id,
      oldValue: snapshotSettlement(txResult.existing),
      newValue: snapshotSettlement(txResult.updated),
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || 'Unknown',
      requestMethod: 'PUT',
      route: '/api/v1/finance/settlements',
    });

    return apiSuccess({ settlement: txResult.updated });
  } catch (err) {
    const unique = isPrismaUniqueError(err);
    if (
      unique.isP2002 &&
      (unique.target.includes('payment_reference') ||
        unique.target.includes('paymentReference') ||
        unique.target === '')
    ) {
      return apiError(
        ERROR_CODES.CONFLICT,
        'UTR reference already used on another settlement',
        409
      );
    }
    console.error('Failed to update partner settlement:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update settlement record', 500);
  }
}
