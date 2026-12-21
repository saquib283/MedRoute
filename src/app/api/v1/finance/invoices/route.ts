import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import { calculateSplitBreakdown, createPartnerSettlements } from '@/lib/finance/commission-engine';
import {
  convertCurrencyAmount,
  loadExchangeRates,
  roundCurrencyAmount,
  sanitizeInvoiceForViewer,
  syncCaseInvoiceTotals,
} from '@/lib/services/billing.service';

const createMasterInvoiceSchema = z.object({
  caseId: z.string().trim().min(1, 'caseId is required'),
  hospitalId: z.string().trim().nullable().optional(),
  hotelId: z.string().trim().nullable().optional(),
  invoiceType: z
    .enum(['TREATMENT', 'ACCOMMODATION', 'LOGISTICS', 'FACILITATION_FEE'])
    .default('TREATMENT'),
  currency: z.string().trim().min(3).max(10).default('USD').transform((c) => c.toUpperCase()),
  lineItems: z
    .array(
      z.object({
        description: z.string().trim().min(1, 'Line item description is required').max(500),
        quantity: z.coerce.number().int().positive('Line item quantity must be at least 1').default(1),
        unitPrice: z.coerce.number().positive('Line item unitPrice must be greater than zero'),
        category: z.string().trim().max(64).optional(),
      })
    )
    .min(1, 'At least one line item is required'),
  notes: z.string().trim().max(5000).nullable().optional(),
  dueDate: z.string().trim().nullable().optional(),
  milestoneName: z.string().trim().max(250).nullable().optional(),
  idempotencyKey: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._:-]{1,128}$/, 'Invalid idempotencyKey format')
    .optional(),
});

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
    const caseId = searchParams.get('caseId');
    const status = searchParams.get('status');

    const where: Record<string, unknown> = {};
    if (caseId) where.caseId = caseId;
    if (status) where.status = status;

    if (authUser!.role === 'PATIENT') {
      const patient = await prisma.patient.findUnique({ where: { userId: authUser!.userId } });
      if (!patient) return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
      where.case = { patientId: patient.id };
      if (!status) {
        where.status = { not: 'DRAFT' };
      }
    } else if (authUser!.role === 'MANAGER') {
      where.case = {
        OR: [
          { managerId: authUser!.userId },
          { patient: { assignedManagerId: authUser!.userId } },
        ],
      };
    }

    const invoices = await prisma.invoice.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        case: {
          include: {
            patient: { select: { nationality: true, user: { select: { fullName: true, email: true } } } },
          },
        },
        hospital: { select: { id: true, name: true, city: true } },
        lineItems: { orderBy: { sortOrder: 'asc' } },
        payments: true,
        ...(authUser!.role === 'ADMIN' ? { settlements: true } : {}),
      },
    });

    const REPORTING_CURRENCY = 'INR';
    const fxRates = await loadExchangeRates();
    const activeInvoices = invoices.filter((inv) => inv.status !== 'CANCELLED');

    const totalBilled = roundCurrencyAmount(
      activeInvoices.reduce(
        (sum, inv) =>
          sum + convertCurrencyAmount(Number(inv.totalAmount), inv.currency || REPORTING_CURRENCY, REPORTING_CURRENCY, fxRates),
        0
      )
    );
    const totalPaid = roundCurrencyAmount(
      activeInvoices.reduce(
        (sum, inv) =>
          sum + convertCurrencyAmount(Number(inv.paidAmount), inv.currency || REPORTING_CURRENCY, REPORTING_CURRENCY, fxRates),
        0
      )
    );
    const totalOutstanding = roundCurrencyAmount(
      activeInvoices.reduce(
        (sum, inv) =>
          sum + convertCurrencyAmount(Number(inv.balanceDue), inv.currency || REPORTING_CURRENCY, REPORTING_CURRENCY, fxRates),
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
          convertCurrencyAmount(rawPlatformCommission, inv.currency || REPORTING_CURRENCY, REPORTING_CURRENCY, fxRates)
        );
      }, 0)
    );

    const visibleInvoices = invoices.map((inv) =>
      sanitizeInvoiceForViewer(inv as unknown as Record<string, unknown>, authUser!.role)
    );

    return apiSuccess({
      invoices: visibleInvoices,
      summary: {
        reportingCurrency: REPORTING_CURRENCY,
        totalInvoices: visibleInvoices.length,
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

    const parsed = createMasterInvoiceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, parsed.error.issues[0]?.message || 'Invalid invoice payload', 400);
    }

    const {
      caseId,
      hospitalId,
      hotelId,
      invoiceType,
      currency,
      lineItems,
      notes,
      dueDate,
      milestoneName,
      idempotencyKey: bodyIdempotencyKey,
    } = parsed.data;

    const headerIdempotencyKey = request.headers.get('idempotency-key')?.trim() || undefined;
    if (headerIdempotencyKey && !/^[A-Za-z0-9._:-]{1,128}$/.test(headerIdempotencyKey)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid Idempotency-Key header format', 400);
    }
    const idempotencyKey = headerIdempotencyKey || bodyIdempotencyKey;
    const idempotencyMarker = idempotencyKey ? `[idempotency:${idempotencyKey}]` : null;

    const normalizedHospitalId = hospitalId || null;
    const normalizedHotelId = hotelId || null;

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
      return apiError(ERROR_CODES.FORBIDDEN, 'You can only generate invoices for your assigned cases', 403);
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

    const processedLineItems = lineItems.map((item, idx) => ({
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      totalPrice: roundCurrencyAmount(item.unitPrice * item.quantity),
      category: item.category || 'PROCEDURE',
      sortOrder: idx,
    }));

    const subtotal = roundCurrencyAmount(
      processedLineItems.reduce((sum, item) => sum + item.totalPrice, 0)
    );
    if (!Number.isFinite(subtotal) || subtotal <= 0) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invoice total must be greater than zero', 400);
    }

    // Run tax lookup, idempotency check, commission engine calculation, invoice creation, case sync, and settlements atomically
    const invoiceNumber = generateVerificationCode('MR-INV');
    const now = new Date();
    const effectiveNotes = idempotencyMarker
      ? notes
        ? `${notes}\n${idempotencyMarker}`
        : idempotencyMarker
      : notes || null;

    const txResult = await prisma.$transaction(async (tx) => {
      if (idempotencyMarker) {
        const recentCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const duplicate = await tx.invoice.findFirst({
          where: {
            caseId,
            status: { not: 'CANCELLED' },
            createdAt: { gte: recentCutoff },
            notes: { contains: idempotencyMarker },
          },
          include: {
            lineItems: true,
            hospital: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
        });
        if (duplicate) {
          return { duplicate: true as const, invoice: duplicate, breakdown: null, settlements: [] };
        }
      }

      const taxConfig =
        typeof tx.systemConfig?.findUnique === 'function'
          ? await tx.systemConfig.findUnique({ where: { key: 'taxRate' }, select: { value: true } })
          : null;
      const parsedTaxRate = taxConfig?.value !== undefined ? Number.parseFloat(taxConfig.value) : NaN;
      const taxRate =
        Number.isFinite(parsedTaxRate) && parsedTaxRate >= 0 && parsedTaxRate <= 100
          ? parsedTaxRate
          : 18;
      const taxAmount = roundCurrencyAmount(subtotal * (taxRate / 100));
      const totalAmount = roundCurrencyAmount(subtotal + taxAmount);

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
          invoiceNumber,
          invoiceType,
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
          notes: effectiveNotes,
          dueDate: dueDate ? new Date(dueDate) : new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
          issuedAt: now,
          createdBy: authUser!.userId,
          lineItems: {
            create: processedLineItems,
          },
        },
        include: {
          lineItems: true,
          hospital: { select: { name: true } },
        },
      });

      await syncCaseInvoiceTotals(tx, caseId);

      const settlements = await createPartnerSettlements(invoice.id, breakdown, tx);

      return { duplicate: false as const, invoice, breakdown, settlements, taxRate, taxAmount, totalAmount };
    });

    if (txResult.duplicate) {
      const visibleDuplicate = sanitizeInvoiceForViewer(
        txResult.invoice as unknown as Record<string, unknown>,
        authUser!.role
      );
      return apiSuccess({ invoice: visibleDuplicate, deduplicated: true }, undefined, 200);
    }

    const { invoice, breakdown, settlements, taxRate, taxAmount, totalAmount } = txResult;

    void createAuditLog({
      actorId: authUser!.userId,
      action: 'MASTER_INVOICE_GENERATED',
      entityType: 'Invoice',
      entityId: invoice.id,
      newValue: {
        invoiceNumber,
        subtotal,
        taxRate,
        taxAmount,
        totalAmount,
        currency,
        hospitalCommission: breakdown.hospitalShare.commissionAmount,
        hotelCommission: breakdown.hotelShare.commissionAmount,
      },
      route: '/api/v1/finance/invoices',
    });

    const visibleInvoice = sanitizeInvoiceForViewer(
      invoice as unknown as Record<string, unknown>,
      authUser!.role
    );

    if (authUser!.role !== 'ADMIN') {
      return apiSuccess({ invoice: visibleInvoice }, undefined, 201);
    }

    return apiSuccess({ invoice: visibleInvoice, breakdown, settlements }, undefined, 201);
  } catch (err) {
    console.error('Failed to create master invoice:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to create invoice', 500);
  }
}
