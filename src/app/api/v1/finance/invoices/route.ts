import { NextRequest } from 'next/server';
import { z } from 'zod';
import { InvoiceStatus, InvoiceType } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import { computeSha256, generateVerificationCode } from '@/lib/legal/crypto-proof';
import { SUPPORTED_CURRENCIES } from '@/lib/currency/currencies';
import { calculateSplitBreakdown, createPartnerSettlements } from '@/lib/finance/commission-engine';
import {
  convertCurrencyAmount,
  loadExchangeRates,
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
const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9._:-]{1,120}$/;

const querySchema = z.object({
  caseId: z.string().trim().min(1).optional(),
  status: z.enum(INVOICE_STATUS_VALUES).optional(),
  invoiceType: z.enum(INVOICE_TYPE_VALUES).optional(),
});

const createMasterInvoiceSchema = z.object({
  caseId: z.string().trim().min(1, 'caseId is required'),
  hospitalId: z.string().trim().min(1).nullable().optional(),
  hotelId: z.string().trim().min(1).nullable().optional(),
  quoteId: z.string().trim().min(1).nullable().optional(),
  invoiceType: z.enum(INVOICE_TYPE_VALUES).default('TREATMENT'),
  currency: z
    .string()
    .trim()
    .transform((c) => c.toUpperCase())
    .refine((c) => SUPPORTED_CURRENCY_SET.has(c), 'Unsupported currency code')
    .default('USD'),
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
  notes: z.string().trim().max(5000).nullable().optional(),
  dueDate: z.string().trim().nullable().optional(),
  milestoneName: z.string().trim().max(250).nullable().optional(),
  allowMilestoneOverlap: z.boolean().optional(),
  idempotencyKey: z
    .string()
    .trim()
    .regex(IDEMPOTENCY_KEY_REGEX, 'Invalid idempotencyKey format')
    .optional(),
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

function stripPatientSensitiveFields(record: Record<string, unknown>): Record<string, unknown> {
  const {
    createdBy: _createdBy,
    idempotencyKey: _idempotencyKey,
    requestHash: _requestHash,
    payments,
    notes,
    paymentClaims: _paymentClaims,
    ...rest
  } = record;
  void _createdBy;
  void _idempotencyKey;
  void _requestHash;
  void _paymentClaims;

  const cleanedNotes =
    typeof notes === 'string'
      ? notes
          .replace(/\[idempotency:[^\]]*\]/gi, '')
          .replace(/\[SIMULATED[^\]]*\]/gi, '')
          .trim() || null
      : notes ?? null;

  const cleanedPayments = Array.isArray(payments)
    ? payments.map((p) => {
        if (!p || typeof p !== 'object') return p;
        const { recordedBy: _recordedBy, notes: pNotes, ...pRest } = p as Record<string, unknown>;
        void _recordedBy;
        const cleanedPNotes =
          typeof pNotes === 'string'
            ? pNotes
                .replace(/\[idempotency:[^\]]*\]/gi, '')
                .replace(/\[SIMULATED[^\]]*\]/gi, '')
                .trim() || null
            : pNotes ?? null;
        return { ...pRest, notes: cleanedPNotes };
      })
    : payments;

  return {
    ...rest,
    notes: cleanedNotes,
    ...(cleanedPayments !== undefined ? { payments: cleanedPayments } : {}),
  };
}

class IdempotencyConflictError extends Error {
  constructor() {
    super('Idempotency key has already been used with a different invoice payload');
    this.name = 'IdempotencyConflictError';
  }
}

class MilestoneOverlapError extends Error {
  constructor() {
    super(
      'Active milestone installment invoices already exist for this case. Pass allowMilestoneOverlap: true to issue an additional full invoice.'
    );
    this.name = 'MilestoneOverlapError';
  }
}

class ClosedCaseError extends Error {
  constructor() {
    super('Cannot create invoice on a closed case');
    this.name = 'ClosedCaseError';
  }
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (!['ADMIN', 'MANAGER', 'PATIENT'].includes(authUser!.role)) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        authUser!.role === 'HOSPITAL'
          ? 'Partner hospitals must access billing via /api/v1/hospital/finance'
          : 'Insufficient permissions to view invoices',
        403
      );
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

    if (authUser!.role === 'PATIENT' && status === 'DRAFT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patients cannot view draft invoices', 403);
    }

    const andConditions: Record<string, unknown>[] = [];
    if (caseId) andConditions.push({ caseId });
    if (invoiceType) andConditions.push({ invoiceType: invoiceType as InvoiceType });

    if (authUser!.role === 'PATIENT') {
      const patient = await prisma.patient.findUnique({ where: { userId: authUser!.userId } });
      if (!patient) return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
      andConditions.push({ case: { patientId: patient.id } });
      andConditions.push({ status: { not: 'DRAFT' as InvoiceStatus } });
      if (status) {
        andConditions.push({ status: status as InvoiceStatus });
      }
    } else if (authUser!.role === 'MANAGER') {
      andConditions.push({
        case: {
          OR: [
            { managerId: authUser!.userId },
            { patient: { assignedManagerId: authUser!.userId } },
          ],
        },
      });
      if (status) {
        andConditions.push({ status: status as InvoiceStatus });
      }
    } else if (status) {
      andConditions.push({ status: status as InvoiceStatus });
    }

    const where = andConditions.length > 0 ? { AND: andConditions } : {};

    const invoices = await prisma.invoice.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        case: {
          select: {
            id: true,
            status: true,
            patient: {
              select: {
                id: true,
                nationality: true,
                user: { select: { fullName: true, email: true } },
              },
            },
          },
        },
        hospital: { select: { id: true, name: true, city: true } },
        hotel: { select: { id: true, name: true, city: true } },
        lineItems: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { paidAt: 'desc' } },
        ...(authUser!.role === 'ADMIN' ? { settlements: true } : {}),
        ...(authUser!.role === 'ADMIN' || authUser!.role === 'MANAGER'
          ? {
              paymentClaims: {
                where: { status: 'PENDING_VERIFICATION' },
                select: {
                  id: true,
                  amount: true,
                  currency: true,
                  paymentMethod: true,
                  referenceNo: true,
                  status: true,
                  createdAt: true,
                },
                orderBy: { createdAt: 'desc' },
              },
            }
          : {}),
      },
    });

    const REPORTING_CURRENCY = 'INR';
    const fxRates = await loadExchangeRates(prisma, { useBaseRates: true });
    const draftCount = invoices.filter((inv) => inv.status === 'DRAFT').length;
    const activeInvoices = invoices.filter(
      (inv) => inv.status !== 'DRAFT' && inv.status !== 'CANCELLED' && inv.status !== 'REFUNDED'
    );

    const totalBilled = roundCurrencyAmount(
      activeInvoices.reduce(
        (sum, inv) =>
          sum +
          convertCurrencyAmount(
            Number(inv.totalAmount),
            inv.currency || REPORTING_CURRENCY,
            REPORTING_CURRENCY,
            fxRates
          ),
        0
      )
    );
    const totalPaid = roundCurrencyAmount(
      activeInvoices.reduce(
        (sum, inv) =>
          sum +
          convertCurrencyAmount(
            Number(inv.paidAmount),
            inv.currency || REPORTING_CURRENCY,
            REPORTING_CURRENCY,
            fxRates
          ),
        0
      )
    );
    const totalOutstanding = roundCurrencyAmount(
      activeInvoices.reduce(
        (sum, inv) =>
          sum +
          convertCurrencyAmount(
            Number(inv.balanceDue),
            inv.currency || REPORTING_CURRENCY,
            REPORTING_CURRENCY,
            fxRates
          ),
        0
      )
    );
    const totalCommission = roundCurrencyAmount(
      activeInvoices.reduce((sum, inv) => {
        const rawPlatformCommission =
          Number(inv.commissionAmount || 0) +
          Number(inv.hotelCommissionAmount || 0) +
          Number(inv.facilitationFeeAmount || 0);
        return (
          sum +
          convertCurrencyAmount(
            rawPlatformCommission,
            inv.currency || REPORTING_CURRENCY,
            REPORTING_CURRENCY,
            fxRates
          )
        );
      }, 0)
    );

    const pendingClaimsCount =
      authUser!.role === 'ADMIN' || authUser!.role === 'MANAGER'
        ? invoices.reduce(
            (sum, inv) =>
              sum +
              (Array.isArray((inv as { paymentClaims?: unknown[] }).paymentClaims)
                ? (inv as { paymentClaims: unknown[] }).paymentClaims.length
                : 0),
            0
          )
        : 0;

    const visibleInvoices = invoices.map((inv) => {
      const sanitized = sanitizeInvoiceForViewer(
        inv as unknown as Record<string, unknown>,
        authUser!.role
      );
      return authUser!.role === 'PATIENT' ? stripPatientSensitiveFields(sanitized) : sanitized;
    });

    return apiSuccess({
      invoices: visibleInvoices,
      summary: {
        reportingCurrency: REPORTING_CURRENCY,
        totalInvoices: visibleInvoices.length,
        activeInvoicesCount: activeInvoices.length,
        ...(authUser!.role !== 'PATIENT' ? { draftCount, pendingClaimsCount } : {}),
        totalBilled,
        totalPaid,
        totalOutstanding,
        ...(authUser!.role === 'ADMIN' ? { totalCommission } : {}),
      },
    });
  } catch (err) {
    console.error('Failed to list master invoices:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch invoices', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN' && authUser!.role !== 'MANAGER') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin or Coordinator access required', 403);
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

    const parsed = createMasterInvoiceSchema.safeParse(rawBody);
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
      lineItems,
      notes,
      dueDate,
      milestoneName,
      allowMilestoneOverlap,
      idempotencyKey: bodyIdempotencyKey,
    } = parsed.data;

    const headerIdempotencyKey = request.headers.get('idempotency-key')?.trim() || undefined;
    if (headerIdempotencyKey && !IDEMPOTENCY_KEY_REGEX.test(headerIdempotencyKey)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid Idempotency-Key header format', 400);
    }
    const idempotencyKey = headerIdempotencyKey || bodyIdempotencyKey || null;

    const normalizedHospitalId = hospitalId || null;
    const normalizedHotelId = hotelId || null;
    const normalizedQuoteId = quoteId || null;

    if (dueDate && Number.isNaN(new Date(dueDate).getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid invoice dueDate', 400);
    }

    const patientCase = await prisma.case.findUnique({
      where: { id: caseId },
      select: {
        id: true,
        status: true,
        managerId: true,
        patient: { select: { assignedManagerId: true } },
      },
    });
    if (!patientCase) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Case not found', 404);
    }
    if (
      authUser!.role === 'MANAGER' &&
      patientCase.managerId !== authUser!.userId &&
      patientCase.patient?.assignedManagerId !== authUser!.userId
    ) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'You can only generate invoices for your assigned cases',
        403
      );
    }
    if (authUser!.role === 'MANAGER' && patientCase.status === 'CLOSED') {
      return apiError(ERROR_CODES.CASE_ALREADY_CLOSED, 'Cannot create invoice on a closed case', 400);
    }

    if (normalizedHospitalId) {
      const hospital = await prisma.hospital.findUnique({
        where: { id: normalizedHospitalId },
        select: { id: true },
      });
      if (!hospital) {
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
    const processedLineItems = lineItems.map((item, idx) => ({
      description: item.description,
      quantity: item.quantity,
      unitPrice: roundCurrencyAmount(item.unitPrice),
      totalPrice: roundCurrencyAmount(item.unitPrice * item.quantity),
      category: item.category || defaultCategory,
      sortOrder: idx,
    }));

    const lineOverflow = processedLineItems.find(
      (item) => !Number.isFinite(item.totalPrice) || item.totalPrice > DECIMAL_10_2_MAX
    );
    if (lineOverflow) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `Line item total cannot exceed ${DECIMAL_10_2_MAX}`,
        400
      );
    }

    const subtotal = roundCurrencyAmount(
      processedLineItems.reduce((sum, item) => sum + item.totalPrice, 0)
    );
    if (!Number.isFinite(subtotal) || subtotal <= 0 || subtotal > DECIMAL_12_2_MAX) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Invoice subtotal must be greater than zero and within supported limits',
        400
      );
    }

    const requestHash = idempotencyKey
      ? computeSha256({
          caseId,
          hospitalId: normalizedHospitalId,
          hotelId: normalizedHotelId,
          quoteId: normalizedQuoteId,
          invoiceType,
          currency,
          lineItems: processedLineItems,
          notes: notes || null,
          dueDate: dueDate || null,
          milestoneName: milestoneName || null,
        })
      : null;

    const now = new Date();
    const ipAddress = getClientIP(request);
    const userAgent = request.headers.get('user-agent') || 'Unknown';

    let txResult:
      | {
          duplicate: true;
          invoice: Record<string, unknown>;
        }
      | {
          duplicate: false;
          invoice: Awaited<ReturnType<typeof prisma.invoice.create>>;
          breakdown: Awaited<ReturnType<typeof calculateSplitBreakdown>>;
          settlements: Awaited<ReturnType<typeof createPartnerSettlements>>;
          taxRate: number;
          taxAmount: number;
          totalAmount: number;
        }
      | null = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      const invoiceNumber = generateVerificationCode('MR-INV');
      try {
        txResult = await prisma.$transaction(async (tx) => {
          if (idempotencyKey) {
            const duplicate = await tx.invoice.findUnique({
              where: { idempotencyKey },
              include: {
                lineItems: { orderBy: { sortOrder: 'asc' } },
                hospital: { select: { id: true, name: true, city: true } },
                hotel: { select: { id: true, name: true, city: true } },
              },
            });
            if (duplicate) {
              if (duplicate.requestHash && duplicate.requestHash !== requestHash) {
                throw new IdempotencyConflictError();
              }
              return {
                duplicate: true as const,
                invoice: duplicate as unknown as Record<string, unknown>,
              };
            }
          }

          const currentCase = await tx.case.findUnique({
            where: { id: caseId },
            select: { status: true },
          });
          if (authUser!.role === 'MANAGER' && currentCase?.status === 'CLOSED') {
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

          const taxConfig =
            typeof tx.systemConfig?.findUnique === 'function'
              ? await tx.systemConfig.findUnique({ where: { key: 'taxRate' }, select: { value: true } })
              : null;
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
            processedLineItems,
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
              idempotencyKey,
              requestHash,
              invoiceType: invoiceType as InvoiceType,
              status: 'SENT',
              subtotal,
              taxRate,
              taxAmount,
              totalAmount,
              paidAmount: 0,
              balanceDue: totalAmount,
              currency,
              milestoneName: milestoneName || null,
              commissionRate: breakdown.hospitalShare.commissionRate,
              commissionAmount: breakdown.hospitalShare.commissionAmount,
              hotelCommissionRate: breakdown.hotelShare.commissionRate,
              hotelCommissionAmount: breakdown.hotelShare.commissionAmount,
              facilitationFeeAmount: breakdown.facilitationFee,
              notes: notes || null,
              dueDate: dueDate
                ? new Date(dueDate)
                : new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
              issuedAt: now,
              createdBy: authUser!.userId,
              lineItems: {
                create: processedLineItems,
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

          return {
            duplicate: false as const,
            invoice,
            breakdown,
            settlements,
            taxRate,
            taxAmount,
            totalAmount,
          };
        });
        break;
      } catch (err) {
        if (err instanceof IdempotencyConflictError) {
          return apiError(ERROR_CODES.CONFLICT, err.message, 409);
        }
        if (err instanceof MilestoneOverlapError) {
          return apiError(ERROR_CODES.CONFLICT, err.message, 409);
        }
        if (err instanceof ClosedCaseError) {
          return apiError(ERROR_CODES.CASE_ALREADY_CLOSED, err.message, 400);
        }
        if (err instanceof Error && err.message === 'TOTAL_AMOUNT_OVERFLOW') {
          return apiError(
            ERROR_CODES.BAD_REQUEST,
            'Invoice total including tax exceeds supported maximum',
            400
          );
        }

        const unique = isPrismaUniqueError(err);
        if (unique.isP2002 && idempotencyKey && unique.target.includes('idempotency')) {
          const existing = await prisma.invoice.findUnique({
            where: { idempotencyKey },
            include: {
              lineItems: { orderBy: { sortOrder: 'asc' } },
              hospital: { select: { id: true, name: true, city: true } },
              hotel: { select: { id: true, name: true, city: true } },
            },
          });
          if (existing) {
            if (existing.requestHash && existing.requestHash !== requestHash) {
              return apiError(
                ERROR_CODES.CONFLICT,
                'Idempotency key has already been used with a different invoice payload',
                409
              );
            }
            const visibleExisting = sanitizeInvoiceForViewer(
              existing as unknown as Record<string, unknown>,
              authUser!.role
            );
            return apiSuccess({ invoice: visibleExisting, deduplicated: true }, undefined, 200);
          }
        }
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

    if (txResult.duplicate) {
      const visibleDuplicate = sanitizeInvoiceForViewer(txResult.invoice, authUser!.role);
      return apiSuccess(
        {
          invoice: visibleDuplicate,
          taxRate: Number(txResult.invoice.taxRate ?? 0),
          taxAmount: Number(txResult.invoice.taxAmount ?? 0),
          deduplicated: true,
        },
        undefined,
        200
      );
    }

    const { invoice, breakdown, settlements, taxRate, taxAmount, totalAmount } = txResult;

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: 'MASTER_INVOICE_GENERATED',
      entityType: 'Invoice',
      entityId: invoice.id,
      newValue: {
        invoiceNumber: invoice.invoiceNumber,
        caseId,
        hospitalId: normalizedHospitalId,
        hotelId: normalizedHotelId,
        quoteId: normalizedQuoteId,
        subtotal,
        taxRate,
        taxAmount,
        totalAmount,
        currency,
        hospitalCommission: breakdown.hospitalShare.commissionAmount,
        hotelCommission: breakdown.hotelShare.commissionAmount,
        facilitationFee: breakdown.facilitationFee,
      },
      ipAddress,
      userAgent,
      requestMethod: 'POST',
      route: '/api/v1/finance/invoices',
    });

    const visibleInvoice = sanitizeInvoiceForViewer(
      invoice as unknown as Record<string, unknown>,
      authUser!.role
    );

    if (authUser!.role !== 'ADMIN') {
      return apiSuccess({ invoice: visibleInvoice, taxRate, taxAmount }, undefined, 201);
    }

    return apiSuccess(
      { invoice: visibleInvoice, taxRate, taxAmount, breakdown, settlements },
      undefined,
      201
    );
  } catch (err) {
    console.error('Failed to create master invoice:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to create invoice', 500);
  }
}
