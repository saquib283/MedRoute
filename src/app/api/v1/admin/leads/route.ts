/**
 * MediRoute India — /api/v1/admin/leads
 * Lead Query management for admin: list, update status/notes, onboard as patient.
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, getClientIP } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog, AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { onboardPatient } from '@/lib/services/onboarding.service';
import { LEAD_STATUSES } from '@/lib/validation/leads-crm-schemas';
import { paginationSchema } from '@/lib/validation/schemas';

const VALID_LEAD_QUERY_STATUSES = new Set<string>([...LEAD_STATUSES, 'CLOSED']);

// ── GET: Fetch leads with filters & pagination ──────────────────────
export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const paginationParsed = paginationSchema.safeParse({
      page: searchParams.get('page') || undefined,
      limit: searchParams.get('limit') || undefined,
    });
    if (!paginationParsed.success) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid pagination parameters', 400);
    }
    const { page, limit } = paginationParsed.data;
    const status = searchParams.get('status') || '';
    const source = searchParams.get('source') || '';
    const search = searchParams.get('search') || '';

    // Build where clause
    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    if (source) where.source = source;
    if (search) {
      where.OR = [
        { fullName: { contains: search } },
        { email: { contains: search } },
        { phone: { contains: search } },
        { medicalCondition: { contains: search } },
      ];
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = prisma as any;

    const [leads, total] = await Promise.all([
      db.leadQuery.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.leadQuery.count({ where }),
    ]);

    return apiSuccess({
      leads,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    console.error('[Admin Leads GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch leads', 500);
  }
}

// ── PUT: Update lead status / admin notes ───────────────────────────
export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const parsedBody = await parseJsonBody(request, 'Invalid JSON body');
    if (!parsedBody.ok) return parsedBody.response;
    const body = parsedBody.data;
    const { leadId, status, adminNotes } = body as {
      leadId?: string;
      status?: string;
      adminNotes?: string | null;
    };

    if (!leadId || typeof leadId !== 'string') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'leadId is required', 400);
    }

    if (status !== undefined) {
      if (typeof status !== 'string' || !VALID_LEAD_QUERY_STATUSES.has(status)) {
        return apiError(ERROR_CODES.BAD_REQUEST, `Invalid lead status: ${String(status)}`, 400);
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = prisma as any;
    const existing = await db.leadQuery.findUnique({ where: { id: leadId } });
    if (!existing) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Lead not found', 404);
    }

    if (status !== undefined) {
      if (status === 'CONVERTED' && existing.status !== 'CONVERTED') {
        return apiError(
          ERROR_CODES.INVALID_STATUS_TRANSITION,
          'Leads can only transition to CONVERTED through the onboarding workflow',
          400
        );
      }
      if (existing.status === 'CONVERTED' && status !== 'CONVERTED') {
        return apiError(
          ERROR_CODES.INVALID_STATUS_TRANSITION,
          'Converted leads cannot change status',
          409
        );
      }
    }

    const updateData: Record<string, unknown> = {};
    if (status !== undefined) updateData.status = status;
    if (adminNotes !== undefined) updateData.adminNotes = adminNotes;

    const updated = await db.leadQuery.update({
      where: { id: leadId },
      data: updateData,
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.STATUS_CHANGE,
      entityType: 'LeadQuery',
      entityId: leadId,
      oldValue: { status: existing.status },
      newValue: { status: updated.status, adminNotes: updated.adminNotes },
      ipAddress: getClientIP(request),
    });

    return apiSuccess({ lead: updated });
  } catch (err) {
    console.error('[Admin Leads PUT Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update lead', 500);
  }
}

// ── POST: Onboard lead as patient ───────────────────────────────────
export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin access required', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const { leadId, password, nationality, passportNo, dob, assignedManagerId } = parsedBody.data as {
      leadId?: unknown;
      password?: unknown;
      nationality?: unknown;
      passportNo?: unknown;
      dob?: unknown;
      assignedManagerId?: unknown;
    };

    if (
      typeof leadId !== 'string' || !leadId.trim() ||
      typeof password !== 'string' || !password ||
      typeof passportNo !== 'string' || !passportNo.trim() ||
      typeof dob !== 'string' || !dob.trim()
    ) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'leadId, password, passportNo, and dob are required',
        400
      );
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = prisma as any;
    const lead = await db.leadQuery.findUnique({ where: { id: leadId } });
    if (!lead) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Lead not found', 404);
    }
    if (lead.status === 'CONVERTED') {
      return apiError(ERROR_CODES.CONFLICT, 'This lead has already been converted', 409);
    }

    const claimed = await db.leadQuery.updateMany({
      where: {
        id: leadId,
        status: { not: 'CONVERTED' },
      },
      data: {
        status: 'CONVERTED',
      },
    });
    if (claimed.count !== 1) {
      return apiError(ERROR_CODES.CONFLICT, 'This lead has already been converted', 409);
    }

    let onboardRes;
    try {
      onboardRes = await onboardPatient(
        {
          email: lead.email,
          password,
          fullName: lead.fullName,
          phone: lead.phone || undefined,
          nationality: (typeof nationality === 'string' && nationality.trim()) ? nationality.trim() : lead.nationality,
          passportNo,
          dob,
          medicalCondition: lead.medicalCondition,
          assignedManagerId: typeof assignedManagerId === 'string' && assignedManagerId.trim() ? assignedManagerId : undefined,
        },
        {
          actorId: authUser!.userId,
          ipAddress: getClientIP(request),
        }
      );
    } catch (onboardErr) {
      await db.leadQuery.updateMany({
        where: { id: leadId, convertedUserId: null },
        data: { status: lead.status },
      });
      throw onboardErr;
    }

    if (!onboardRes.ok) {
      await db.leadQuery.updateMany({
        where: { id: leadId, convertedUserId: null },
        data: { status: lead.status },
      });
      return apiError(onboardRes.code, onboardRes.message, onboardRes.status);
    }

    await db.leadQuery.update({
      where: { id: leadId },
      data: { status: 'CONVERTED', convertedUserId: onboardRes.user.id },
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'LeadOnboard',
      entityId: onboardRes.user.id,
      newValue: {
        leadId,
        email: onboardRes.user.email,
        fullName: onboardRes.user.fullName,
        patientId: onboardRes.patient.id,
        caseId: onboardRes.initialCase.id,
      },
      ipAddress: getClientIP(request),
    });

    return apiSuccess(
      {
        user: {
          id: onboardRes.user.id,
          email: onboardRes.user.email,
          fullName: onboardRes.user.fullName,
        },
        patient: { id: onboardRes.patient.id },
        caseId: onboardRes.initialCase.id,
      },
      undefined,
      201
    );
  } catch (err) {
    console.error('[Admin Leads POST Onboard Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to onboard patient', 500);
  }
}
