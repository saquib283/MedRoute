import { NextResponse, NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { generate3StageMilestoneInvoices } from '@/lib/finance/milestone-generator';
import { sanitizeInvoiceForViewer } from '@/lib/services/billing.service';

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN' && authUser!.role !== 'MANAGER') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin or Coordinator access required', 403);
    }

    const body = await request.json();
    const {
      caseId,
      hospitalId,
      hotelId,
      totalPackageCost,
      currency = 'USD',
      procedureTitle = 'Comprehensive Surgical Package',
    } = body;

    if (!caseId || !totalPackageCost) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'caseId and totalPackageCost are required', 400);
    }

    const costNum = Number(totalPackageCost);
    if (!Number.isFinite(costNum) || costNum <= 0) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'totalPackageCost must be greater than zero', 400);
    }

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

    const invoices = await generate3StageMilestoneInvoices({
      caseId,
      hospitalId: hospitalId || null,
      hotelId: hotelId || null,
      totalPackageCost: costNum,
      currency,
      procedureTitle,
      createdById: authUser!.userId,
    });

    const visibleInvoices = invoices.map((inv) =>
      sanitizeInvoiceForViewer(inv as unknown as Record<string, unknown>, authUser!.role)
    );

    void createAuditLog({
      actorId: authUser!.userId,
      action: 'MILESTONE_INVOICES_GENERATED',
      entityType: 'Case',
      entityId: caseId,
      newValue: {
        totalPackageCost,
        currency,
        invoicesCount: invoices.length,
        procedureTitle,
      },
      route: '/api/v1/finance/invoices/milestones',
    });

    return apiSuccess({ invoices: visibleInvoices }, undefined, 201);
  } catch (err) {
    console.error('Failed to generate milestone invoices:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to generate milestone invoices', 500);
  }
}
