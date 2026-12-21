import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import {
  DuplicateMilestoneInvoicesError,
  generate3StageMilestoneInvoices,
} from '@/lib/finance/milestone-generator';
import { sanitizeInvoiceForViewer, syncCaseInvoiceTotals } from '@/lib/services/billing.service';

const createMilestonesSchema = z.object({
  caseId: z.string().trim().min(1, 'caseId is required'),
  hospitalId: z.string().trim().nullable().optional(),
  hotelId: z.string().trim().nullable().optional(),
  totalPackageCost: z.coerce.number().positive('totalPackageCost must be greater than zero'),
  currency: z.string().trim().min(3).max(10).default('USD').transform((c) => c.toUpperCase()),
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

    const parsed = createMilestonesSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, parsed.error.issues[0]?.message || 'Invalid milestone payload', 400);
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
      return apiError(ERROR_CODES.FORBIDDEN, 'You can only generate milestone invoices for your assigned cases', 403);
    }

    if (authUser!.role === 'MANAGER' && patientCase.status === 'CLOSED') {
      return apiError(ERROR_CODES.CASE_ALREADY_CLOSED, 'Cannot generate milestone invoices on a closed case', 400);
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

    const invoices = await generate3StageMilestoneInvoices({
      caseId,
      hospitalId: normalizedHospitalId,
      hotelId: normalizedHotelId,
      totalPackageCost: costNum,
      currency,
      procedureTitle,
      createdById: authUser!.userId,
    });

    await syncCaseInvoiceTotals(prisma, caseId);

    const visibleInvoices = invoices.map((inv) =>
      sanitizeInvoiceForViewer(inv as unknown as Record<string, unknown>, authUser!.role)
    );

    void createAuditLog({
      actorId: authUser!.userId,
      action: 'MILESTONE_INVOICES_GENERATED',
      entityType: 'Case',
      entityId: caseId,
      newValue: {
        totalPackageCost: costNum,
        currency,
        invoicesCount: invoices.length,
        procedureTitle,
      },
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
