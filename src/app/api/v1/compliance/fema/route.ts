import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { isSafeHttpUrl } from '@/lib/validation/booking-helpers';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN' && authUser!.role !== 'MANAGER') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Finance or Admin access required', 403);
    }

    const where: Record<string, unknown> = {};
    if (authUser!.role === 'MANAGER') {
      where.invoice = {
        case: {
          OR: [
            { managerId: authUser!.userId },
            { patient: { assignedManagerId: authUser!.userId } },
          ],
        },
      };
    }

    const remittances = await prisma.femaRemittance.findMany({
      where,
      orderBy: { realizedAt: 'desc' },
      include: {
        invoice: {
          select: {
            invoiceNumber: true,
            totalAmount: true,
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

    const totalRealizedInr = remittances.reduce((sum, r) => sum + Number(r.inrRealizedAmount), 0);
    const fircCount = remittances.filter((r) => !!r.fircNumber).length;

    return apiSuccess({
      remittances,
      summary: {
        totalRemittances: remittances.length,
        totalRealizedInr,
        fircIssuedCount: fircCount,
        fircPendingCount: remittances.length - fircCount,
      },
    });
  } catch (err) {
    console.error('Failed to list FEMA remittances:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch FEMA remittance records', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN' && authUser!.role !== 'MANAGER') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin or Finance access required', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const {
      invoiceId,
      fircNumber,
      swiftReference,
      remittingBank,
      remittingCountry,
      foreignCurrency,
      foreignAmount,
      inrRealizedAmount,
      exchangeRateApplied,
      isLutExportCovered,
      fircCertificateUrl,
      realizedAt,
    } = parsedBody.data as {
      invoiceId?: string;
      fircNumber?: unknown;
      swiftReference?: unknown;
      remittingBank?: string;
      remittingCountry?: string;
      foreignCurrency?: string;
      foreignAmount?: unknown;
      inrRealizedAmount?: unknown;
      exchangeRateApplied?: unknown;
      isLutExportCovered?: unknown;
      fircCertificateUrl?: unknown;
      realizedAt?: string | number | null;
    };

    const trimmedSwift = typeof swiftReference === 'string' ? swiftReference.trim() : '';
    const trimmedFircNo =
      typeof fircNumber === 'string' && fircNumber.trim().length > 0
        ? fircNumber.trim()
        : null;

    if (
      typeof invoiceId !== 'string' || !invoiceId.trim() ||
      !trimmedSwift ||
      typeof remittingBank !== 'string' || !remittingBank.trim() ||
      typeof remittingCountry !== 'string' || !remittingCountry.trim() ||
      typeof foreignCurrency !== 'string' || !foreignCurrency.trim() ||
      foreignAmount === undefined ||
      foreignAmount === null ||
      inrRealizedAmount === undefined ||
      inrRealizedAmount === null
    ) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Missing mandatory FEMA remittance fields', 400);
    }

    const foreignNum =
      typeof foreignAmount === 'boolean' || String(foreignAmount).trim() === ''
        ? NaN
        : Number(foreignAmount);
    const inrNum =
      typeof inrRealizedAmount === 'boolean' || String(inrRealizedAmount).trim() === ''
        ? NaN
        : Number(inrRealizedAmount);
    if (!Number.isFinite(foreignNum) || foreignNum <= 0 || !Number.isFinite(inrNum) || inrNum <= 0) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'FEMA remittance amounts must be positive numbers', 400);
    }

    let rateApplied = Math.round((inrNum / foreignNum) * 1e6) / 1e6;
    if (exchangeRateApplied !== undefined && exchangeRateApplied !== null && String(exchangeRateApplied).trim() !== '') {
      const parsedRate = Number(exchangeRateApplied);
      if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'exchangeRateApplied must be a positive number', 400);
      }
      rateApplied = parsedRate;
    } else if (!Number.isFinite(rateApplied) || rateApplied <= 0) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Computed exchangeRateApplied must be positive and finite', 400);
    }

    let parsedRealizedAt = new Date();
    if (realizedAt !== undefined && realizedAt !== null && String(realizedAt).trim() !== '') {
      const d = new Date(realizedAt);
      if (Number.isNaN(d.getTime())) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid realizedAt timestamp', 400);
      }
      parsedRealizedAt = d;
    }

    const trimmedFircUrl =
      typeof fircCertificateUrl === 'string' ? fircCertificateUrl.trim() : '';
    if (trimmedFircUrl && !isSafeHttpUrl(trimmedFircUrl)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'fircCertificateUrl must use http:// or https://', 400);
    }

    const effectiveLutCovered =
      typeof isLutExportCovered === 'boolean' ? isLutExportCovered : true;

    const invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        case: {
          select: {
            managerId: true,
            patient: { select: { assignedManagerId: true } },
          },
        },
      },
    });
    if (!invoice) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Invoice not found', 404);
    }
    if (invoice.status === 'DRAFT' || invoice.status === 'CANCELLED') {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `Cannot record FEMA remittance for a ${invoice.status} invoice`,
        400
      );
    }
    if (
      authUser!.role === 'MANAGER' &&
      invoice.case.managerId !== authUser!.userId &&
      invoice.case.patient?.assignedManagerId !== authUser!.userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'You can only record FEMA remittances for assigned cases', 403);
    }

    const duplicateChecks: Array<Record<string, unknown>> = [{ swiftReference: trimmedSwift }];
    if (trimmedFircNo) {
      duplicateChecks.push({ fircNumber: trimmedFircNo });
    }
    const existingDuplicate = await prisma.femaRemittance.findFirst({
      where: { OR: duplicateChecks },
      select: { id: true, swiftReference: true, fircNumber: true },
    });
    if (existingDuplicate) {
      const duplicateField =
        existingDuplicate.swiftReference === trimmedSwift ? 'swiftReference' : 'fircNumber';
      return apiError(
        ERROR_CODES.CONFLICT,
        `A FEMA remittance with this ${duplicateField} already exists`,
        409
      );
    }

    const remittance = await prisma.femaRemittance.create({
      data: {
        invoiceId,
        fircNumber: trimmedFircNo,
        swiftReference: trimmedSwift,
        remittingBank,
        remittingCountry,
        foreignCurrency,
        foreignAmount: foreignNum,
        inrRealizedAmount: inrNum,
        exchangeRateApplied: rateApplied,
        isLutExportCovered: effectiveLutCovered,
        fircCertificateUrl: trimmedFircUrl || null,
        realizedAt: parsedRealizedAt,
      },
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: 'FEMA_REMITTANCE_RECORDED',
      entityType: 'FemaRemittance',
      entityId: remittance.id,
      newValue: {
        swiftReference: trimmedSwift,
        fircNumber: trimmedFircNo,
        foreignAmount: foreignNum,
        foreignCurrency,
        inrRealizedAmount: inrNum,
        isLutExportCovered: effectiveLutCovered,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/compliance/fema',
    });

    return apiSuccess({ remittance }, undefined, 201);
  } catch (err) {
    console.error('Failed to record FEMA remittance:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to save FEMA remittance record', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN' && authUser!.role !== 'MANAGER') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin or Finance access required', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const { id, fircNumber, fircCertificateUrl, isLutExportCovered, realizedAt } = parsedBody.data as {
      id?: unknown;
      fircNumber?: unknown;
      fircCertificateUrl?: unknown;
      isLutExportCovered?: unknown;
      realizedAt?: string | number | null;
    };

    if (!id || typeof id !== 'string') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Remittance id is required', 400);
    }

    const trimmedFircNo = typeof fircNumber === 'string' ? fircNumber.trim() : undefined;
    const trimmedFircUrl =
      typeof fircCertificateUrl === 'string' ? fircCertificateUrl.trim() : undefined;

    if (trimmedFircUrl && !isSafeHttpUrl(trimmedFircUrl)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'fircCertificateUrl must use http:// or https://', 400);
    }

    let parsedRealizedAt: Date | undefined;
    if (realizedAt !== undefined && realizedAt !== null && String(realizedAt).trim() !== '') {
      const d = new Date(realizedAt);
      if (Number.isNaN(d.getTime())) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid realizedAt timestamp', 400);
      }
      parsedRealizedAt = d;
    }

    const existing = await prisma.femaRemittance.findUnique({
      where: { id },
      include: {
        invoice: {
          include: {
            case: {
              select: {
                managerId: true,
                patient: { select: { assignedManagerId: true } },
              },
            },
          },
        },
      },
    });

    if (!existing) {
      return apiError(ERROR_CODES.NOT_FOUND, 'FEMA remittance record not found', 404);
    }

    if (
      authUser!.role === 'MANAGER' &&
      existing.invoice.case.managerId !== authUser!.userId &&
      existing.invoice.case.patient?.assignedManagerId !== authUser!.userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'You can only update FEMA remittances for assigned cases', 403);
    }

    if (authUser!.role !== 'ADMIN') {
      if (
        trimmedFircNo !== undefined &&
        existing.fircNumber &&
        trimmedFircNo !== existing.fircNumber
      ) {
        return apiError(
          ERROR_CODES.FORBIDDEN,
          'Only administrators can overwrite or clear a finalized FIRC number',
          403
        );
      }
      if (
        trimmedFircUrl !== undefined &&
        existing.fircCertificateUrl &&
        trimmedFircUrl !== existing.fircCertificateUrl
      ) {
        return apiError(
          ERROR_CODES.FORBIDDEN,
          'Only administrators can overwrite or clear a finalized FIRC certificate URL',
          403
        );
      }
      if (
        typeof isLutExportCovered === 'boolean' &&
        existing.fircNumber &&
        isLutExportCovered !== existing.isLutExportCovered
      ) {
        return apiError(
          ERROR_CODES.FORBIDDEN,
          'Only administrators can modify GST LUT coverage on a finalized remittance',
          403
        );
      }
    }

    if (trimmedFircNo) {
      const duplicateFirc = await prisma.femaRemittance.findFirst({
        where: { fircNumber: trimmedFircNo, id: { not: id } },
        select: { id: true },
      });
      if (duplicateFirc) {
        return apiError(
          ERROR_CODES.CONFLICT,
          'A FEMA remittance with this fircNumber already exists',
          409
        );
      }
    }

    const updateData: Record<string, unknown> = {};
    if (trimmedFircNo !== undefined) updateData.fircNumber = trimmedFircNo || null;
    if (trimmedFircUrl !== undefined) updateData.fircCertificateUrl = trimmedFircUrl || null;
    if (typeof isLutExportCovered === 'boolean') updateData.isLutExportCovered = isLutExportCovered;
    if (parsedRealizedAt) updateData.realizedAt = parsedRealizedAt;

    if (Object.keys(updateData).length === 0) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'At least one updatable field is required', 400);
    }

    const updated = await prisma.femaRemittance.update({
      where: { id },
      data: updateData,
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: 'FEMA_REMITTANCE_UPDATED',
      entityType: 'FemaRemittance',
      entityId: updated.id,
      oldValue: {
        fircNumber: existing.fircNumber,
        fircCertificateUrl: existing.fircCertificateUrl,
        isLutExportCovered: existing.isLutExportCovered,
      },
      newValue: updateData,
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/compliance/fema',
    });

    return apiSuccess({ remittance: updated });
  } catch (err) {
    console.error('Failed to update FEMA remittance:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update FEMA remittance record', 500);
  }
}
