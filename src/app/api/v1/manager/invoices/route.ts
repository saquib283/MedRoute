import { NextRequest } from 'next/server';
import { z } from 'zod';
import { InvoiceStatus, InvoiceType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import { SUPPORTED_CURRENCIES } from '@/lib/currency/currencies';
import { calculateSplitBreakdown, createPartnerSettlements } from '@/lib/finance/commission-engine';
import {
  roundCurrencyAmount,
  sanitizeInvoiceForViewer,
  syncCaseInvoiceTotals,
} from '@/lib/services/billing.service';

const INVOICE_STATUS_VALUES = [
  'DRAFT',
  'SENT',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'CANCELLED',
  'REFUNDED',
] as const;

const INVOICE_TYPE_VALUES = [
  'TREATMENT',
  'ACCOMMODATION',
  'LOGISTICS',
  'FACILITATION_FEE',
] as const;

const LINE_ITEM_CATEGORIES = [
  'PROCEDURE',
  'SURGERY',
  'CLINICAL',
  'TREATMENT',
  'ROOM',
  'ACCOMMODATION',
  'HOTEL',
  'TRANSPORT',
  'LOGISTICS',
  'AIRPORT_TRANSFER',
  'FEE',
  'FACILITATION',
  'TECH',
  'MEDICATION',
] as const;

const DEFAULT_CATEGORY_BY_INVOICE_TYPE: Record<InvoiceType, (typeof LINE_ITEM_CATEGORIES)[number]> = {
  TREATMENT: 'PROCEDURE',
  ACCOMMODATION: 'ACCOMMODATION',
  LOGISTICS: 'LOGISTICS',
  FACILITATION_FEE: 'FEE',
};

const SUPPORTED_CURRENCY_SET = new Set(Object.keys(SUPPORTED_CURRENCIES));
const DECIMAL_10_2_MAX = 99_999_999.99;
const DECIMAL_12_2_MAX = 9_999_999_999.99;

const querySchema = z.object({
  caseId: z.string().trim().min(1).optional(),
  status: z.enum(INVOICE_STATUS_VALUES).optional(),
  invoiceType: z.enum(INVOICE_TYPE_VALUES).optional(),
});

const createInvoiceSchema = z.object({
  caseId: z.string().trim().min(1, 'caseId is required'),
  hospitalId: z.string().trim().min(1).nullable().optional(),
  hotelId: z.string().trim().min(1).nullable().optional(),
  quoteId: z.string().trim().min(1).nullable().optional(),
  invoiceType: z.enum(INVOICE_TYPE_VALUES),
  currency: z
    .string()
    .trim()
    .transform((c) => c.toUpperCase())
    .refine((c) => SUPPORTED_CURRENCY_SET.has(c), 'Unsupported currency code')
    .default('INR'),
  notes: z.string().trim().max(5000).nullable().optional(),
  dueDate: z.string().trim().nullable().optional(),
  allowMilestoneOverlap: z.boolean().optional(),
  lineItems: z
    .array(
      z.object({
        description: z.string().trim().min(1, 'Line item description is required').max(500),
        quantity: z.coerce
          .number()
          .finite('Line item quantity must be finite')
          .int('Line item quantity must be an integer')
          .positive('Line item quantity must be at least 1')
          .max(1_000_000, 'Line item quantity exceeds maximum allowed')
          .default(1),
        unitPrice: z.coerce
          .number()
          .finite('Line item unitPrice must be finite')
          .positive('Line item unitPrice must be greater than zero')
          .max(DECIMAL_10_2_MAX, `Line item unitPrice cannot exceed ${DECIMAL_10_2_MAX}`),
        category: z
          .string()
          .trim()
          .transform((c) => c.toUpperCase())
          .pipe(z.enum(LINE_ITEM_CATEGORIES))
          .optional(),
      })
    )
    .min(1, 'At least one line item is required')
    .max(200, 'Too many line items'),
});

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

class ClosedCaseError extends Error {
  constructor() {
    super('Cannot create invoice on a closed case');
    this.name = 'ClosedCaseError';
  }
}

class MilestoneOverlapError extends Error {
  constructor() {
    super(
      'Active milestone installment invoices already exist for this case. Pass allowMilestoneOverlap: true to create another invoice.'
    );
    this.name = 'MilestoneOverlapError';
  }
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Manager or Admin access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const parsedQuery = querySchema.safeParse({
      caseId: searchParams.get('caseId') || undefined,
      status: searchParams.get('status') || undefined,
      invoiceType: searchParams.get('invoiceType') || undefined,
    });
    if (!parsedQuery.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsedQuery.error.issues[0]?.message || 'Invalid query parameters',
        400
      );
    }

    const { caseId, status, invoiceType } = parsedQuery.data;

    const where: Record<string, unknown> = {};
    if (caseId) where.caseId = caseId;
    if (status) where.status = status as InvoiceStatus;
    if (invoiceType) where.invoiceType = invoiceType as InvoiceType;
    if (userRole === 'MANAGER') {
      where.case = {
        OR: [{ managerId: userId }, { patient: { assignedManagerId: userId } }],
      };
    }

    const invoices = await prisma.invoice.findMany({
      where,
      include: {
        lineItems: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { paidAt: 'desc' } },
        hospital: { select: { id: true, name: true, city: true } },
        hotel: { select: { id: true, name: true, city: true } },
        case: {
          select: {
            id: true,
            status: true,
            patient: {
              select: {
                id: true,
                user: { select: { fullName: true, email: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const sanitizedInvoices = invoices.map((inv) =>
      sanitizeInvoiceForViewer(inv as unknown as Record<string, unknown>, userRole)
    );

    return apiSuccess({ invoices: sanitizedInvoices });
  } catch (err) {
    console.error('Failed to load invoices:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to load invoices', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Manager or Admin access required', 403);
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

    const parsed = createInvoiceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid invoice payload',
        400
      );
    }

    const {
      caseId,
      hospitalId,
      hotelId,
      quoteId,
      invoiceType,
      currency,
      notes,
      dueDate,
      allowMilestoneOverlap,
      lineItems,
    } = parsed.data;

    const normalizedHospitalId = hospitalId || null;
    const normalizedHotelId = hotelId || null;
    const normalizedQuoteId = quoteId || null;

    const caseRecord = await prisma.case.findUnique({
      where: { id: caseId },
      select: {
        id: true,
        status: true,
        managerId: true,
        patient: { select: { assignedManagerId: true } },
      },
    });
    if (!caseRecord) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Case not found', 404);
    }
    if (
      userRole === 'MANAGER' &&
      caseRecord.managerId !== userId &&
      caseRecord.patient?.assignedManagerId !== userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Not authorized for this case', 403);
    }
    if (userRole === 'MANAGER' && caseRecord.status === 'CLOSED') {
      return apiError(ERROR_CODES.CASE_ALREADY_CLOSED, 'Cannot create invoice on a closed case', 400);
    }
    if (dueDate && Number.isNaN(new Date(dueDate).getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid dueDate', 400);
    }

    let hospitalRecord: { id: string; commissionRate: unknown } | null = null;
    if (normalizedHospitalId) {
      hospitalRecord = await prisma.hospital.findUnique({
        where: { id: normalizedHospitalId },
        select: { id: true, commissionRate: true },
      });
      if (!hospitalRecord) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Hospital not found', 400);
      }
    }
    if (normalizedHotelId) {
      const hotel = await prisma.hotel.findUnique({
        where: { id: normalizedHotelId },
        select: { id: true },
      });
      if (!hotel) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Hotel not found', 400);
      }
    }
    if (normalizedQuoteId) {
      const quote = await prisma.hospitalQuote.findUnique({
        where: { id: normalizedQuoteId },
        select: { id: true, caseId: true },
      });
      if (!quote || quote.caseId !== caseId) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Quote not found for this case', 400);
      }
    }

    const defaultCategory = DEFAULT_CATEGORY_BY_INVOICE_TYPE[invoiceType as InvoiceType];
    const processedItems = lineItems.map((item, idx) => ({
      description: item.description,
      quantity: item.quantity,
      unitPrice: roundCurrencyAmount(item.unitPrice),
      totalPrice: roundCurrencyAmount(item.unitPrice * item.quantity),
      category: item.category || defaultCategory,
      sortOrder: idx,
    }));

    const overflowItem = processedItems.find(
      (item) => !Number.isFinite(item.totalPrice) || item.totalPrice > DECIMAL_10_2_MAX
    );
    if (overflowItem) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `Line item total cannot exceed ${DECIMAL_10_2_MAX}`,
        400
      );
    }

    const subtotal = roundCurrencyAmount(
      processedItems.reduce((sum, item) => sum + item.totalPrice, 0)
    );
    if (!Number.isFinite(subtotal) || subtotal <= 0 || subtotal > DECIMAL_12_2_MAX) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Invoice subtotal must be greater than zero and within supported limits',
        400
      );
    }

    const prefixConfig = await prisma.systemConfig.findUnique({
      where: { key: 'invoicePrefix' },
      select: { value: true },
    });
    const prefix = prefixConfig?.value?.trim() || 'MR-INV';

    // Explicit guard so 0% hospital commission is never treated as falsy in downstream diagnostics
    const hasExplicitHospitalRate =
      hospitalRecord?.commissionRate !== null && hospitalRecord?.commissionRate !== undefined;

    let txResult: {
      invoice: Awaited<ReturnType<typeof prisma.invoice.create>>;
      breakdown: Awaited<ReturnType<typeof calculateSplitBreakdown>>;
      settlements: Awaited<ReturnType<typeof createPartnerSettlements>>;
      taxRate: number;
      taxAmount: number;
      totalAmount: number;
    } | null = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      const invoiceNumber = generateVerificationCode(prefix);
      try {
        txResult = await prisma.$transaction(async (tx) => {
          const currentCase = await tx.case.findUnique({
            where: { id: caseId },
            select: { status: true },
          });
          if (userRole === 'MANAGER' && currentCase?.status === 'CLOSED') {
            throw new ClosedCaseError();
          }

          if (!allowMilestoneOverlap) {
            const existingMilestone = await tx.invoice.findFirst({
              where: {
                caseId,
                totalInstallments: { gt: 1 },
                status: { notIn: ['CANCELLED', 'REFUNDED'] },
              },
              select: { id: true },
            });
            if (existingMilestone) {
              throw new MilestoneOverlapError();
            }
          }

          const taxConfig = await tx.systemConfig.findUnique({
            where: { key: 'taxRate' },
            select: { value: true },
          });
          const parsedTaxRate =
            taxConfig?.value !== undefined ? Number.parseFloat(taxConfig.value) : NaN;
          const taxRate =
            Number.isFinite(parsedTaxRate) && parsedTaxRate >= 0 && parsedTaxRate <= 100
              ? parsedTaxRate
              : 18;
          const taxAmount = roundCurrencyAmount(subtotal * (taxRate / 100));
          const totalAmount = roundCurrencyAmount(subtotal + taxAmount);
          if (!Number.isFinite(totalAmount) || totalAmount > DECIMAL_12_2_MAX) {
            throw new Error('TOTAL_AMOUNT_OVERFLOW');
          }

          const breakdown = await calculateSplitBreakdown(
            processedItems,
            normalizedHospitalId,
            normalizedHotelId,
            currency,
            tx
          );

          const invoice = await tx.invoice.create({
            data: {
              caseId,
              hospitalId: normalizedHospitalId,
              hotelId: normalizedHotelId,
              quoteId: normalizedQuoteId,
              invoiceNumber,
              invoiceType: invoiceType as InvoiceType,
              subtotal,
              taxRate,
              taxAmount,
              commissionRate: breakdown.hospitalShare.commissionRate,
              commissionAmount: breakdown.hospitalShare.commissionAmount,
              hotelCommissionRate: breakdown.hotelShare.commissionRate,
              hotelCommissionAmount: breakdown.hotelShare.commissionAmount,
              facilitationFeeAmount: breakdown.facilitationFee,
              totalAmount,
              paidAmount: 0,
              balanceDue: totalAmount,
              currency,
              notes: notes || null,
              dueDate: dueDate ? new Date(dueDate) : undefined,
              createdBy: userId,
              lineItems: {
                create: processedItems,
              },
            },
            include: {
              lineItems: { orderBy: { sortOrder: 'asc' } },
              hospital: { select: { id: true, name: true, city: true } },
              hotel: { select: { id: true, name: true, city: true } },
            },
          });

          await syncCaseInvoiceTotals(tx, caseId);
          const settlements = await createPartnerSettlements(invoice.id, breakdown, tx);

          return { invoice, breakdown, settlements, taxRate, taxAmount, totalAmount };
        });
        break;
      } catch (err) {
        if (err instanceof ClosedCaseError) {
          return apiError(ERROR_CODES.CASE_ALREADY_CLOSED, err.message, 400);
        }
        if (err instanceof MilestoneOverlapError) {
          return apiError(ERROR_CODES.CONFLICT, err.message, 409);
        }
        if (err instanceof Error && err.message === 'TOTAL_AMOUNT_OVERFLOW') {
          return apiError(
            ERROR_CODES.BAD_REQUEST,
            'Invoice total including tax exceeds supported maximum',
            400
          );
        }
        const unique = isPrismaUniqueError(err);
        if (
          unique.isP2002 &&
          (unique.target.includes('invoice_number') || unique.target.includes('invoiceNumber')) &&
          attempt < 4
        ) {
          continue;
        }
        throw err;
      }
    }

    if (!txResult) {
      throw new Error('Failed to generate unique invoice number');
    }

    const { invoice, breakdown, settlements, taxRate, taxAmount, totalAmount } = txResult;

    await createChainedAuditLog({
      actorId: userId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'Invoice',
      entityId: invoice.id,
      newValue: {
        invoiceNumber: invoice.invoiceNumber,
        caseId,
        hospitalId: normalizedHospitalId,
        hotelId: normalizedHotelId,
        quoteId: normalizedQuoteId,
        invoiceType,
        subtotal,
        taxRate,
        taxAmount,
        totalAmount,
        currency,
        hasExplicitHospitalRate,
        settlementsCount: settlements.length,
        hospitalCommission: breakdown.hospitalShare.commissionAmount,
        hotelCommission: breakdown.hotelShare.commissionAmount,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || 'Unknown',
      requestMethod: 'POST',
      route: '/api/v1/manager/invoices',
    });

    return apiSuccess(
      {
        invoice: sanitizeInvoiceForViewer(invoice as unknown as Record<string, unknown>, userRole),
        taxRate,
        taxAmount,
      },
      undefined,
      201
    );
  } catch (err) {
    console.error('Failed to create invoice:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to create invoice', 500);
  }
}
