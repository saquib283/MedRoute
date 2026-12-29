/**
 * Afzal Healthcare — /api/v1/admin/escalations
 * Escalated cases queue with resolve capability.
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, getClientIP } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog, AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { assignPatientCoordinator } from '@/lib/services/case-assignment.service';
import {
  formatPatientForViewer,
  formatTravelLogisticsForViewer,
} from '@/lib/services/phi.service';
import { z } from 'zod';

import { CaseStatus } from '@prisma/client';

const resolveSchema = z.object({
  id: z.string().min(1),
  clearEscalation: z.boolean().optional(),
  managerId: z.string().nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const rawPage = Number.parseInt(searchParams.get('page') || '1', 10);
    const rawLimit = Number.parseInt(searchParams.get('limit') || '20', 10);
    const page = Math.max(1, Number.isFinite(rawPage) ? rawPage : 1);
    const limit = Math.min(100, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 20));

    const where = {
      AND: [{ escalationNote: { not: null } }, { escalationNote: { not: '' } }],
      status: { notIn: ['CLOSED'] as CaseStatus[] },
    };

    const [cases, total] = await Promise.all([
      prisma.case.findMany({
        where,
        include: {
          patient: {
            select: {
              id: true,
              nationality: true,
              passportNo: true,
              user: { select: { fullName: true, email: true } },
            },
          },
          manager: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.case.count({ where }),
    ]);

    const maskedEscalations = cases.map((c) => ({
      ...c,
      ...(c.patient && typeof c.patient === 'object'
        ? {
            patient: formatPatientForViewer(c.patient as unknown as Record<string, unknown>, {
              maskPassport: true,
            }),
          }
        : {}),
    }));

    return apiSuccess({
      escalations: maskedEscalations,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    console.error('[Admin Escalations GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch escalations', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const result = resolveSchema.safeParse(parsedBody.data);
    if (!result.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, result.error.issues[0].message, 400);
    }

    const { id, clearEscalation, managerId } = result.data;

    const existing = await prisma.case.findUnique({ where: { id } });
    if (!existing) {
      return apiError(ERROR_CODES.CASE_NOT_FOUND, 'Case not found', 404);
    }

    if (existing.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.CASE_ALREADY_CLOSED,
        'Cannot resolve escalation on a closed case',
        400
      );
    }

    if (managerId !== undefined) {
      const assignRes = await assignPatientCoordinator({
        caseIds: [id],
        managerId,
        actorId: authUser!.userId,
        ipAddress: getClientIP(request),
      });
      if (!assignRes.ok) {
        return apiError(assignRes.code, assignRes.message, assignRes.status);
      }
    }

    if (clearEscalation) {
      await prisma.case.update({
        where: { id },
        data: { escalationNote: null, isUrgent: false },
      });
    }

    const updated = await prisma.case.findUnique({ where: { id } });

    if (clearEscalation || managerId !== undefined) {
      await createAuditLog({
        actorId: authUser!.userId,
        action: AUDIT_ACTIONS.RESOLVE_ESCALATION,
        entityType: 'Case',
        entityId: id,
        oldValue: { escalationNote: existing.escalationNote, managerId: existing.managerId },
        newValue: {
          ...(clearEscalation ? { escalationNote: null, isUrgent: false } : {}),
          ...(managerId !== undefined ? { managerId } : {}),
        },
        ipAddress: getClientIP(request),
      });
    }

    if (clearEscalation && updated?.managerId && typeof prisma.notification?.create === 'function') {
      try {
        await prisma.notification.create({
          data: {
            userId: updated.managerId,
            channel: 'IN_APP',
            title: 'Case Escalation Resolved',
            body: `Urgent flag on case ${id} has been cleared by an administrator.`,
            triggerEvent: 'CASE_STATUS_CHANGE',
          },
        });
      } catch (notifyErr) {
        console.warn('[Escalation Resolution Notification Error]', notifyErr);
      }
    }

    return apiSuccess({
      case: updated
        ? {
            ...updated,
            travelLogistics: formatTravelLogisticsForViewer(updated.travelLogistics, {
              maskPassport: true,
            }),
          }
        : null,
    });
  } catch (err) {
    console.error('[Admin Escalations PUT Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to resolve escalation', 500);
  }
}
