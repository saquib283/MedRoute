import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { CommissionCategory } from '@prisma/client';

const COMMISSION_CATEGORIES = [
  'HOSPITAL_SURGICAL',
  'HOTEL_ACCOMMODATION',
  'LOGISTICS_TRANSFER',
  'FACILITATION_FEE',
  'AFFILIATE_BROKER',
] as const;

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
    if (!Number.isFinite(num) || num < 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Fee must be a non-negative number' });
      return z.NEVER;
    }
    return num;
  });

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
    currency: z.string().trim().min(3).max(10).default('INR').transform((c) => c.toUpperCase()),
    startDate: optionalDateString,
    endDate: optionalDateString,
    notes: z.string().trim().max(5000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.startDate && data.endDate && data.endDate < data.startDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'endDate must be on or after startDate' });
    }
    if (
      data.minFee !== null &&
      data.minFee !== undefined &&
      data.maxFee !== null &&
      data.maxFee !== undefined &&
      data.maxFee < data.minFee
    ) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'maxFee must be greater than or equal to minFee' });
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
  currency: z.string().trim().min(3).max(10).transform((c) => c.toUpperCase()).optional(),
  startDate: optionalDateString,
  endDate: optionalDateString,
  isActive: z.boolean().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required to view partner commission rules', 403);
    }

    const rules = await prisma.commissionRule.findMany({
      orderBy: [{ category: 'asc' }, { partnerId: 'asc' }],
    });

    const [hospitals, hotels] = await Promise.all([
      prisma.hospital.findMany({ select: { id: true, name: true, city: true, commissionRate: true } }),
      prisma.hotel.findMany({
        where: { isActive: true },
        select: { id: true, name: true, city: true, commissionPercent: true },
      }),
    ]);

    return apiSuccess({
      rules,
      partners: {
        hospitals,
        hotels,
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
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required to modify commission rules', 403);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }

    const parsed = createCommissionRuleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, parsed.error.issues[0]?.message || 'Invalid commission rule', 400);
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

    const rule = await prisma.commissionRule.create({
      data: {
        ruleName,
        category: category as CommissionCategory,
        partnerId: partnerId || null,
        partnerName: partnerName || null,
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

    void createAuditLog({
      actorId: authUser!.userId,
      action: 'COMMISSION_RULE_CREATED',
      entityType: 'CommissionRule',
      entityId: rule.id,
      newValue: {
        ruleName,
        category,
        ratePercent,
        partnerName: partnerName || null,
      },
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
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required to modify commission rules', 403);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }

    const parsed = updateCommissionRuleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, parsed.error.issues[0]?.message || 'Invalid commission rule update', 400);
    }

    const { id, ...fields } = parsed.data;
    const existing = await prisma.commissionRule.findUnique({ where: { id } });
    if (!existing) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Commission rule not found', 404);
    }

    const mergedStart = fields.startDate !== undefined ? fields.startDate : existing.startDate;
    const mergedEnd = fields.endDate !== undefined ? fields.endDate : existing.endDate;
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
      return apiError(ERROR_CODES.BAD_REQUEST, 'maxFee must be greater than or equal to minFee', 400);
    }

    const updateData: Record<string, unknown> = {};
    if (fields.ruleName !== undefined) updateData.ruleName = fields.ruleName;
    if (fields.category !== undefined) updateData.category = fields.category as CommissionCategory;
    if (fields.partnerId !== undefined) updateData.partnerId = fields.partnerId || null;
    if (fields.partnerName !== undefined) updateData.partnerName = fields.partnerName || null;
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

    void createAuditLog({
      actorId: authUser!.userId,
      action: 'COMMISSION_RULE_UPDATED',
      entityType: 'CommissionRule',
      entityId: rule.id,
      oldValue: {
        ruleName: existing.ruleName,
        ratePercent: Number(existing.ratePercent),
        isActive: existing.isActive,
      },
      newValue: updateData,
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
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required to modify commission rules', 403);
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

    void createAuditLog({
      actorId: authUser!.userId,
      action: 'COMMISSION_RULE_DEACTIVATED',
      entityType: 'CommissionRule',
      entityId: rule.id,
      oldValue: { ruleName: existing.ruleName, isActive: existing.isActive },
      newValue: { isActive: false },
      route: '/api/v1/finance/commission-rules',
    });

    return apiSuccess({ rule });
  } catch (err) {
    console.error('Failed to deactivate commission rule:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to deactivate commission rule', 500);
  }
}
