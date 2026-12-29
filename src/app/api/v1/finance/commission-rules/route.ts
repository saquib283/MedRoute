import { NextRequest } from 'next/server';
import { z } from 'zod';
import { CommissionCategory } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import { SUPPORTED_CURRENCIES } from '@/lib/currency/currencies';

const COMMISSION_CATEGORIES = [
  'HOSPITAL_SURGICAL',
  'HOTEL_ACCOMMODATION',
  'LOGISTICS_TRANSFER',
  'FACILITATION_FEE',
  'AFFILIATE_BROKER',
] as const;

const SUPPORTED_CURRENCY_SET = new Set(Object.keys(SUPPORTED_CURRENCIES));
const DECIMAL_10_2_MAX = 99_999_999.99;

const optionalDateString = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid date format' });
      return z.NEVER;
    }
    return d;
  });

const optionalNullableFee = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0 || num > DECIMAL_10_2_MAX) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Fee must be a finite number between 0 and ${DECIMAL_10_2_MAX}`,
      });
      return z.NEVER;
    }
    return num;
  });

const currencyField = z
  .string()
  .trim()
  .transform((c) => c.toUpperCase())
  .refine((c) => SUPPORTED_CURRENCY_SET.has(c), 'Unsupported currency code');

const createCommissionRuleSchema = z
  .object({
    ruleName: z.string().trim().min(1, 'ruleName is required').max(150),
    category: z.enum(COMMISSION_CATEGORIES),
    partnerId: z.string().trim().nullable().optional(),
    partnerName: z.string().trim().max(200).nullable().optional(),
    ratePercent: z.coerce
      .number()
      .finite()
      .min(0, 'ratePercent must be between 0 and 100')
      .max(100, 'ratePercent must be between 0 and 100'),
    flatFee: optionalNullableFee,
    minFee: optionalNullableFee,
    maxFee: optionalNullableFee,
    currency: currencyField.default('INR'),
    startDate: optionalDateString,
    endDate: optionalDateString,
    notes: z.string().trim().max(5000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.startDate && data.endDate && data.endDate < data.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'endDate must be on or after startDate',
      });
    }
    if (
      data.minFee !== null &&
      data.minFee !== undefined &&
      data.maxFee !== null &&
      data.maxFee !== undefined &&
      data.maxFee < data.minFee
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'maxFee must be greater than or equal to minFee',
      });
    }
  });

const updateCommissionRuleSchema = z.object({
  id: z.string().trim().min(1, 'Commission rule id is required'),
  ruleName: z.string().trim().min(1).max(150).optional(),
  category: z.enum(COMMISSION_CATEGORIES).optional(),
  partnerId: z.string().trim().nullable().optional(),
  partnerName: z.string().trim().max(200).nullable().optional(),
  ratePercent: z.coerce.number().finite().min(0).max(100).optional(),
  flatFee: optionalNullableFee,
  minFee: optionalNullableFee,
  maxFee: optionalNullableFee,
  currency: currencyField.optional(),
  startDate: optionalDateString,
  endDate: optionalDateString,
  isActive: z.boolean().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
});

async function verifyPartnerExists(
  category: CommissionCategory,
  partnerId: string | null | undefined
): Promise<{ ok: true; resolvedName?: string } | { ok: false; message: string }> {
  if (!partnerId) return { ok: true };

  if (category === 'HOSPITAL_SURGICAL') {
    const hospital = await prisma.hospital.findUnique({
      where: { id: partnerId },
      select: { id: true, name: true },
    });
    if (!hospital) {
      return { ok: false, message: 'Hospital not found for the specified partnerId' };
    }
    return { ok: true, resolvedName: hospital.name };
  }

  if (category === 'HOTEL_ACCOMMODATION') {
    const hotel = await prisma.hotel.findUnique({
      where: { id: partnerId },
      select: { id: true, name: true },
    });
    if (!hotel) {
      return { ok: false, message: 'Hotel not found for the specified partnerId' };
    }
    return { ok: true, resolvedName: hotel.name };
  }

  if (category === 'AFFILIATE_BROKER') {
    const partner = await prisma.referralPartner.findUnique({
      where: { id: partnerId },
      select: { id: true, name: true },
    });
    if (!partner) {
      return { ok: false, message: 'Referral partner not found for the specified partnerId' };
    }
    return { ok: true, resolvedName: partner.name };
  }

  return { ok: true };
}

function rangesOverlap(
  aStart: Date | null,
  aEnd: Date | null,
  bStart: Date | null,
  bEnd: Date | null
): boolean {
  const aStartsBeforeBEnds = aStart === null || bEnd === null || aStart <= bEnd;
  const bStartsBeforeAEnds = bStart === null || aEnd === null || bStart <= aEnd;
  return aStartsBeforeBEnds && bStartsBeforeAEnds;
}

async function findOverlappingActiveRule(params: {
  category: CommissionCategory;
  partnerId: string | null;
  startDate: Date | null;
  endDate: Date | null;
  excludeId?: string;
}) {
  const candidates = await prisma.commissionRule.findMany({
    where: {
      category: params.category,
      partnerId: params.partnerId,
      isActive: true,
      ...(params.excludeId ? { id: { not: params.excludeId } } : {}),
    },
    select: {
      id: true,
      ruleName: true,
      startDate: true,
      endDate: true,
    },
  });

  return candidates.find((c) =>
    rangesOverlap(params.startDate, params.endDate, c.startDate, c.endDate)
  );
}

function snapshotRule(rule: {
  ruleName: string;
  category: CommissionCategory;
  partnerId: string | null;
  partnerName: string | null;
  ratePercent: unknown;
  flatFee: unknown;
  minFee: unknown;
  maxFee: unknown;
  currency: string;
  startDate: Date | null;
  endDate: Date | null;
  isActive: boolean;
  notes: string | null;
}) {
  return {
    ruleName: rule.ruleName,
    category: rule.category,
    partnerId: rule.partnerId,
    partnerName: rule.partnerName,
    ratePercent: Number(rule.ratePercent),
    flatFee: rule.flatFee !== null && rule.flatFee !== undefined ? Number(rule.flatFee) : null,
    minFee: rule.minFee !== null && rule.minFee !== undefined ? Number(rule.minFee) : null,
    maxFee: rule.maxFee !== null && rule.maxFee !== undefined ? Number(rule.maxFee) : null,
    currency: rule.currency,
    startDate: rule.startDate ? rule.startDate.toISOString() : null,
    endDate: rule.endDate ? rule.endDate.toISOString() : null,
    isActive: rule.isActive,
    notes: rule.notes,
  };
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Admin access required to view partner commission rules',
        403
      );
    }

    const rules = await prisma.commissionRule.findMany({
      orderBy: [{ category: 'asc' }, { partnerId: 'asc' }],
    });

    const [hospitals, hotels, referralPartners, taxConfig] = await Promise.all([
      prisma.hospital.findMany({
        select: { id: true, name: true, city: true, commissionRate: true },
      }),
      prisma.hotel.findMany({
        where: { isActive: true },
        select: { id: true, name: true, city: true, commissionPercent: true },
      }),
      prisma.referralPartner.findMany({
        where: { isActive: true },
        select: { id: true, name: true, code: true, country: true, commissionPercent: true },
      }),
      typeof prisma?.systemConfig?.findUnique === 'function'
        ? prisma.systemConfig.findUnique({
            where: { key: 'taxRate' },
            select: { value: true },
          })
        : Promise.resolve(null),
    ]);

    const parsedTaxRate =
      taxConfig?.value !== undefined ? Number.parseFloat(taxConfig.value) : NaN;
    const taxRate =
      Number.isFinite(parsedTaxRate) && parsedTaxRate >= 0 && parsedTaxRate <= 100
        ? parsedTaxRate
        : 18;

    return apiSuccess({
      rules,
      taxRate,
      partners: {
        hospitals,
        hotels,
        referralPartners,
      },
    });
  } catch (err) {
    console.error('Failed to list commission rules:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch commission rules', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Admin access required to modify commission rules',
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

    const parsed = createCommissionRuleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid commission rule',
        400
      );
    }

    const {
      ruleName,
      category,
      partnerId,
      partnerName,
      ratePercent,
      flatFee,
      minFee,
      maxFee,
      currency,
      startDate,
      endDate,
      notes,
    } = parsed.data;

    const normalizedPartnerId = partnerId || null;
    const partnerCheck = await verifyPartnerExists(
      category as CommissionCategory,
      normalizedPartnerId
    );
    if (!partnerCheck.ok) {
      return apiError(ERROR_CODES.BAD_REQUEST, partnerCheck.message, 400);
    }

    const overlap = await findOverlappingActiveRule({
      category: category as CommissionCategory,
      partnerId: normalizedPartnerId,
      startDate: startDate ?? null,
      endDate: endDate ?? null,
    });
    if (overlap) {
      return apiError(
        ERROR_CODES.CONFLICT,
        `Active commission rule "${overlap.ruleName}" already overlaps this category, partner, and effective date window`,
        409
      );
    }

    const rule = await prisma.commissionRule.create({
      data: {
        ruleName,
        category: category as CommissionCategory,
        partnerId: normalizedPartnerId,
        partnerName: partnerName || partnerCheck.resolvedName || null,
        ratePercent,
        flatFee: flatFee ?? null,
        minFee: minFee ?? null,
        maxFee: maxFee ?? null,
        currency,
        startDate: startDate ?? null,
        endDate: endDate ?? null,
        isActive: true,
        notes: notes || null,
      },
    });

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: 'COMMISSION_RULE_CREATED',
      entityType: 'CommissionRule',
      entityId: rule.id,
      newValue: snapshotRule(rule),
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || 'Unknown',
      requestMethod: 'POST',
      route: '/api/v1/finance/commission-rules',
    });

    return apiSuccess({ rule }, undefined, 201);
  } catch (err) {
    console.error('Failed to create commission rule:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to create commission rule', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Admin access required to modify commission rules',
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

    const parsed = updateCommissionRuleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid commission rule update',
        400
      );
    }

    const { id, ...fields } = parsed.data;
    const existing = await prisma.commissionRule.findUnique({ where: { id } });
    if (!existing) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Commission rule not found', 404);
    }

    const mergedCategory = (fields.category ?? existing.category) as CommissionCategory;
    const mergedPartnerId =
      fields.partnerId !== undefined ? fields.partnerId || null : existing.partnerId;
    const mergedStart = fields.startDate !== undefined ? fields.startDate : existing.startDate;
    const mergedEnd = fields.endDate !== undefined ? fields.endDate : existing.endDate;
    const mergedIsActive = fields.isActive !== undefined ? fields.isActive : existing.isActive;

    if (mergedStart && mergedEnd && mergedEnd < mergedStart) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'endDate must be on or after startDate', 400);
    }

    const mergedMin =
      fields.minFee !== undefined
        ? fields.minFee
        : existing.minFee !== null
          ? Number(existing.minFee)
          : null;
    const mergedMax =
      fields.maxFee !== undefined
        ? fields.maxFee
        : existing.maxFee !== null
          ? Number(existing.maxFee)
          : null;
    if (mergedMin !== null && mergedMax !== null && mergedMax < mergedMin) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'maxFee must be greater than or equal to minFee',
        400
      );
    }

    const partnerCheck = await verifyPartnerExists(mergedCategory, mergedPartnerId);
    if (!partnerCheck.ok) {
      return apiError(ERROR_CODES.BAD_REQUEST, partnerCheck.message, 400);
    }

    if (mergedIsActive) {
      const overlap = await findOverlappingActiveRule({
        category: mergedCategory,
        partnerId: mergedPartnerId,
        startDate: mergedStart ?? null,
        endDate: mergedEnd ?? null,
        excludeId: id,
      });
      if (overlap) {
        return apiError(
          ERROR_CODES.CONFLICT,
          `Active commission rule "${overlap.ruleName}" already overlaps this category, partner, and effective date window`,
          409
        );
      }
    }

    const updateData: Record<string, unknown> = {};
    if (fields.ruleName !== undefined) updateData.ruleName = fields.ruleName;
    if (fields.category !== undefined) updateData.category = fields.category as CommissionCategory;
    if (fields.partnerId !== undefined) updateData.partnerId = fields.partnerId || null;
    if (fields.partnerName !== undefined) {
      updateData.partnerName = fields.partnerName || partnerCheck.resolvedName || null;
    } else if (fields.partnerId !== undefined && partnerCheck.resolvedName) {
      updateData.partnerName = partnerCheck.resolvedName;
    }
    if (fields.ratePercent !== undefined) updateData.ratePercent = fields.ratePercent;
    if (fields.flatFee !== undefined) updateData.flatFee = fields.flatFee;
    if (fields.minFee !== undefined) updateData.minFee = fields.minFee;
    if (fields.maxFee !== undefined) updateData.maxFee = fields.maxFee;
    if (fields.currency !== undefined) updateData.currency = fields.currency;
    if (fields.startDate !== undefined) updateData.startDate = fields.startDate;
    if (fields.endDate !== undefined) updateData.endDate = fields.endDate;
    if (fields.isActive !== undefined) updateData.isActive = fields.isActive;
    if (fields.notes !== undefined) updateData.notes = fields.notes;

    const rule = await prisma.commissionRule.update({
      where: { id },
      data: updateData,
    });

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: 'COMMISSION_RULE_UPDATED',
      entityType: 'CommissionRule',
      entityId: rule.id,
      oldValue: snapshotRule(existing),
      newValue: snapshotRule(rule),
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || 'Unknown',
      requestMethod: 'PUT',
      route: '/api/v1/finance/commission-rules',
    });

    return apiSuccess({ rule });
  } catch (err) {
    console.error('Failed to update commission rule:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update commission rule', 500);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Admin access required to modify commission rules',
        403
      );
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id')?.trim();
    if (!id) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Commission rule id is required', 400);
    }

    const existing = await prisma.commissionRule.findUnique({ where: { id } });
    if (!existing) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Commission rule not found', 404);
    }

    const rule = await prisma.commissionRule.update({
      where: { id },
      data: { isActive: false },
    });

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: 'COMMISSION_RULE_DEACTIVATED',
      entityType: 'CommissionRule',
      entityId: rule.id,
      oldValue: snapshotRule(existing),
      newValue: snapshotRule(rule),
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || 'Unknown',
      requestMethod: 'DELETE',
      route: '/api/v1/finance/commission-rules',
    });

    return apiSuccess({ rule });
  } catch (err) {
    console.error('Failed to deactivate commission rule:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to deactivate commission rule', 500);
  }
}
