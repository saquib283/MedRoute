/**
 * Afzal Healthcare — GET /api/v1/admin/audit-logs/export
 * CSV export of audit logs. Admin only.
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, getClientIP } from '@/lib/api/auth-helper';
import { createAuditLog, AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { generateCSV, csvResponse } from '@/lib/api/csv-helper';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const entityType = searchParams.get('entityType') || '';
    const action = searchParams.get('action') || '';
    const actorSearch = searchParams.get('actorSearch') || '';
    const dateFrom = searchParams.get('dateFrom') || '';
    const dateTo = searchParams.get('dateTo') || '';

    const where: Record<string, unknown> = {};
    if (entityType) where.entityType = entityType;
    if (action) where.action = action;
    if (actorSearch) {
      where.actor = { fullName: { contains: actorSearch } };
    }
    if (dateFrom || dateTo) {
      const createdAt: Record<string, Date> = {};
      if (dateFrom) {
        const fromDate = new Date(dateFrom.trim());
        if (!Number.isNaN(fromDate.getTime())) createdAt.gte = fromDate;
      }
      if (dateTo) {
        const trimmedDateTo = dateTo.trim();
        const toDate = /^\d{4}-\d{2}-\d{2}$/.test(trimmedDateTo)
          ? new Date(`${trimmedDateTo}T23:59:59.999Z`)
          : new Date(trimmedDateTo);
        if (!Number.isNaN(toDate.getTime())) createdAt.lte = toDate;
      }
      if (Object.keys(createdAt).length > 0) {
        where.createdAt = createdAt;
      }
    }

    const logs = await prisma.auditLog.findMany({
      where,
      include: { actor: { select: { fullName: true, email: true, role: true } } },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });

    const headers = ['Date', 'Actor', 'Actor Email', 'Actor Role', 'Action', 'Entity Type', 'Entity ID', 'IP Address'];
    const rows = logs.map((log) => [
      log.createdAt.toISOString(),
      log.actor.fullName,
      log.actor.email,
      log.actor.role,
      log.action,
      log.entityType,
      log.entityId,
      log.ipAddress,
    ]);

    const csv = generateCSV(headers, rows);

    await createAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.EXPORT,
      entityType: 'AuditLog',
      entityId: 'export',
      newValue: {
        entityType: entityType || null,
        action: action || null,
        actorSearch: actorSearch || null,
        dateFrom: dateFrom || null,
        dateTo: dateTo || null,
        exportedCount: logs.length,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      requestMethod: 'GET',
      route: '/api/v1/admin/audit-logs/export',
    });

    return csvResponse(csv, `audit-logs-${new Date().toISOString().split('T')[0]}.csv`);
  } catch (err) {
    console.error('[Audit Export Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to export', 500);
  }
}
