import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import { SUPPORTED_CURRENCIES } from '@/lib/currency/currencies';
import {
  DuplicateMilestoneInvoicesError,
  generate3StageMilestoneInvoices,
} from '@/lib/finance/milestone-generator';
import { sanitizeInvoiceForViewer } from '@/lib/services/billing.service';

const SUPPORTED_CURRENCY_SET = new Set(Object.keys(SUPPORTED_CURRENCIES));
const DECIMAL_10_2_MAX = 99_999_999.99;

const createMilestonesSchema = z.object({
  caseId: z.string().trim().min(1, 'caseId is required'),
  hospitalId: z.string().trim().min(1).nullable().optional(),
  hotelId: z.string().trim().min(1).nullable().optional(),
  totalPackageCost: z.coerce
    .number()
    .finite('totalPackageCost must be finite')
    .positive('totalPackageCost must be greater than zero')
    .max(DECIMAL_10_2_MAX, `totalPackageCost cannot exceed ${DECIMAL_10_2_MAX}`),
  currency: z
    .string()
    .trim()
    .transform((c) => c.toUpperCase())
    .refine((c) => SUPPORTED_CURRENCY_SET.has(c), 'Unsupported currency code')
    .default('USD'),
  procedureTitle: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .default('Comprehensive Surgical Package'),
});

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

    const parsed = createMilestonesSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid milestone payload',
        400
      );
    }

    const {
      caseId,
      hospitalId,
      hotelId,
      totalPackageCost: costNum,
      currency,
      procedureTitle,
    } = parsed.data;
    const normalizedHospitalId = hospitalId || null;
    const normalizedHotelId = hotelId || null;

    const patientCase = await prisma.case.findUnique({
      where: { id: caseId },
      select: {
        id: true,
        status: true,
        patientId: true,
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
        'You can only generate milestone invoices for your assigned cases',
        403
      );
    }

    if (authUser!.role === 'MANAGER' && patientCase.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.CASE_ALREADY_CLOSED,
        'Cannot generate milestone invoices on a closed case',
        400
      );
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

    const createdInvoices = await generate3StageMilestoneInvoices({
      caseId,
      hospitalId: normalizedHospitalId,
      hotelId: normalizedHotelId,
      totalPackageCost: costNum,
      currency,
      procedureTitle,
      createdById: authUser!.userId,
    });

    const createdIds = createdInvoices.map((inv) => inv.id);
    const enrichedInvoices = await prisma.invoice.findMany({
      where: { id: { in: createdIds } },
      include: {
        lineItems: { orderBy: { sortOrder: 'asc' } },
        hospital: { select: { id: true, name: true, city: true } },
      },
      orderBy: { installmentNumber: 'asc' },
    });

    const visibleInvoices = enrichedInvoices.map((inv) =>
      sanitizeInvoiceForViewer(inv as unknown as Record<string, unknown>, authUser!.role)
    );

    const ipAddress = getClientIP(request);
    const userAgent = request.headers.get('user-agent') || 'Unknown';

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: 'MILESTONE_INVOICES_GENERATED',
      entityType: 'Case',
      entityId: caseId,
      newValue: {
        totalPackageCost: costNum,
        currency,
        invoicesCount: enrichedInvoices.length,
        procedureTitle,
        taxRate: enrichedInvoices[0]?.taxRate !== undefined ? Number(enrichedInvoices[0].taxRate) : null,
        invoices: enrichedInvoices.map((inv) => ({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          installmentNumber: inv.installmentNumber,
          subtotal: Number(inv.subtotal),
          taxRate: Number(inv.taxRate ?? 0),
          taxAmount: Number(inv.taxAmount ?? 0),
          totalAmount: Number(inv.totalAmount),
        })),
      },
      ipAddress,
      userAgent,
      requestMethod: 'POST',
      route: '/api/v1/finance/invoices/milestones',
    });

    return apiSuccess({ invoices: visibleInvoices }, undefined, 201);
  } catch (err) {
    if (err instanceof DuplicateMilestoneInvoicesError) {
      return apiError(ERROR_CODES.CONFLICT, err.message, 409);
    }
    console.error('Failed to generate milestone invoices:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to generate milestone invoices', 500);
  }
}
