import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import { GrievanceCategory, GrievanceSeverity, GrievanceStatus } from '@prisma/client';

const VALID_GRIEVANCE_CATEGORIES = new Set<string>(Object.values(GrievanceCategory));
const VALID_GRIEVANCE_SEVERITIES = new Set<string>(Object.values(GrievanceSeverity));
const VALID_GRIEVANCE_STATUSES = new Set<string>(Object.values(GrievanceStatus));
const ADMIN_ONLY_RESOLUTION_CATEGORIES = new Set<string>(['STAFF_CONDUCT', 'PRIVACY_DATA']);
const ALLOWED_GRIEVANCE_TRANSITIONS: Record<GrievanceStatus, readonly GrievanceStatus[]> = {
  SUBMITTED: ['UNDER_INVESTIGATION', 'ESCALATED_TO_NABH', 'RESOLVED'],
  UNDER_INVESTIGATION: ['ESCALATED_TO_NABH', 'RESOLVED'],
  ESCALATED_TO_NABH: ['RESOLVED'],
  RESOLVED: [],
};

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (!['ADMIN', 'MANAGER', 'PATIENT'].includes(authUser!.role)) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Unauthorized access to grievance records', 403);
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const category = searchParams.get('category');

    const where: Record<string, unknown> = {};
    if (status) {
      if (!VALID_GRIEVANCE_STATUSES.has(status)) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid grievance status filter', 400);
      }
      where.status = status as GrievanceStatus;
    }
    if (category) {
      if (!VALID_GRIEVANCE_CATEGORIES.has(category)) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid grievance category filter', 400);
      }
      where.category = category as GrievanceCategory;
    }

    if (authUser!.role === 'PATIENT') {
      const patient = await prisma.patient.findUnique({ where: { userId: authUser!.userId } });
      if (!patient) return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
      where.patientId = patient.id;
    } else if (authUser!.role === 'MANAGER') {
      where.OR = [
        { patient: { assignedManagerId: authUser!.userId } },
        { case: { managerId: authUser!.userId } },
      ];
    }

    const grievances = await prisma.grievanceRecord.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        patient: { select: { id: true, nationality: true, user: { select: { fullName: true, email: true, phone: true } } } },
        case: { select: { id: true, status: true } },
      },
    });

    const now = new Date().getTime();

    // Augment with NABH statutory SLA metrics (48h acknowledge / 7d resolution)
    const augmented = grievances.map((g) => {
      const ackDeadlineTime = new Date(g.slaAcknowledgeDeadline).getTime();
      const resDeadlineTime = new Date(g.slaResolutionDeadline).getTime();

      const ackRemainingHours = Math.round((ackDeadlineTime - now) / (1000 * 60 * 60) * 10) / 10;
      const resRemainingHours = Math.round((resDeadlineTime - now) / (1000 * 60 * 60) * 10) / 10;

      const isAckBreached = g.status !== 'RESOLVED' && !g.acknowledgedAt && now > ackDeadlineTime;
      const isResBreached = g.status !== 'RESOLVED' && now > resDeadlineTime;

      return {
        ...g,
        ackRemainingHours,
        resRemainingHours,
        isAckBreached,
        isResBreached,
        slaStatus: isResBreached
          ? 'SLA_BREACHED'
          : isAckBreached
          ? 'ACK_OVERDUE'
          : g.status === 'RESOLVED'
          ? 'SLA_MET'
          : 'ON_TRACK',
      };
    });

    return apiSuccess({ grievances: augmented });
  } catch (err) {
    console.error('Failed to list grievances:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch grievance records', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (!['PATIENT', 'MANAGER', 'ADMIN'].includes(authUser!.role)) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Insufficient permissions to file grievances', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const body = parsedBody.data;
    const { caseId, category, severity = 'MEDIUM', subject, description } = body as {
      caseId?: string;
      category?: unknown;
      severity?: unknown;
      subject?: unknown;
      description?: unknown;
    };

    const trimmedSubject = typeof subject === 'string' ? subject.trim() : '';
    const trimmedDescription = typeof description === 'string' ? description.trim() : '';

    if (!category || !trimmedSubject || !trimmedDescription) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'category, subject, and description are required', 400);
    }
    if (trimmedSubject.length > 200) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'subject must be at most 200 characters', 400);
    }
    if (trimmedDescription.length > 5000) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'description must be at most 5000 characters', 400);
    }
    if (!VALID_GRIEVANCE_CATEGORIES.has(String(category))) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid grievance category', 400);
    }
    if (!VALID_GRIEVANCE_SEVERITIES.has(String(severity))) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid grievance severity', 400);
    }

    let patientId = typeof body.patientId === 'string' ? body.patientId : undefined;
    if (authUser!.role === 'PATIENT') {
      const patient = await prisma.patient.findUnique({ where: { userId: authUser!.userId } });
      if (!patient) return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
      patientId = patient.id;
    }

    if (!patientId) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'patientId is required', 400);
    }

    const targetPatient = await prisma.patient.findUnique({
      where: { id: patientId },
      select: { id: true, userId: true, assignedManagerId: true },
    });
    if (!targetPatient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
    }

    let targetCase: { id: string; patientId: string; managerId: string | null } | null = null;
    if (caseId) {
      targetCase = await prisma.case.findUnique({
        where: { id: caseId },
        select: { id: true, patientId: true, managerId: true },
      });
      if (!targetCase || targetCase.patientId !== patientId) {
        return apiError(ERROR_CODES.FORBIDDEN, 'caseId does not belong to the patient', 403);
      }
    }

    if (
      authUser!.role === 'MANAGER' &&
      targetPatient.assignedManagerId !== authUser!.userId &&
      targetCase?.managerId !== authUser!.userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'You can only file grievances for your assigned patients', 403);
    }

    const ticketNumber = generateVerificationCode('MR-GRV');
    const now = new Date();
    // NABH Statutory SLA: 48 Hours for acknowledgement, 7 Days for full resolution
    const slaAcknowledgeDeadline = new Date(now.getTime() + 48 * 60 * 60 * 1000);
    const slaResolutionDeadline = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const grievance = await prisma.grievanceRecord.create({
      data: {
        ticketNumber,
        patientId,
        caseId: caseId || null,
        category: category as GrievanceCategory,
        severity: severity as GrievanceSeverity,
        subject: trimmedSubject,
        description: trimmedDescription,
        status: 'SUBMITTED',
        slaAcknowledgeDeadline,
        slaResolutionDeadline,
      },
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: 'GRIEVANCE_SUBMITTED',
      entityType: 'GrievanceRecord',
      entityId: grievance.id,
      newValue: {
        ticketNumber,
        category,
        severity,
        subject: trimmedSubject,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/compliance/grievances',
    });

    try {
      const adminUsers = await prisma.user.findMany({
        where: { role: 'ADMIN', isActive: true },
        select: { id: true },
      });
      const recipientIds = Array.from(
        new Set(
          [
            targetPatient.userId,
            targetCase?.managerId || targetPatient.assignedManagerId,
            ...adminUsers.map((a) => a.id),
          ].filter((uid): uid is string => Boolean(uid && uid !== authUser!.userId))
        )
      );
      if (recipientIds.length > 0) {
        await prisma.notification.createMany({
          data: recipientIds.map((recipientId) => ({
            userId: recipientId,
            channel: 'IN_APP',
            title: `Grievance Submitted (${ticketNumber})`,
            body: `${trimmedSubject} [${String(severity)}]`,
            triggerEvent: 'GRIEVANCE_SUBMITTED',
          })),
        });
      }
    } catch {
      // Non-fatal: notification failure must not break grievance submission
    }

    return apiSuccess({ grievance }, undefined, 201);
  } catch (err) {
    console.error('Failed to submit grievance:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to register grievance', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN' && authUser!.role !== 'MANAGER') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Admin or Coordinator access required', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const { id, status, resolutionNotes, actionType } = parsedBody.data as {
      id?: unknown;
      status?: unknown;
      resolutionNotes?: unknown;
      actionType?: unknown;
    };

    if (typeof id !== 'string' || !id.trim()) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Grievance record id is required', 400);
    }

    if (status !== undefined && !VALID_GRIEVANCE_STATUSES.has(String(status))) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid grievance status', 400);
    }

    const existing = await prisma.grievanceRecord.findUnique({
      where: { id },
      include: {
        patient: { select: { userId: true, assignedManagerId: true } },
        case: { select: { managerId: true } },
      },
    });
    if (!existing) return apiError(ERROR_CODES.NOT_FOUND, 'Grievance record not found', 404);

    if (
      authUser!.role === 'MANAGER' &&
      existing.patient?.assignedManagerId !== authUser!.userId &&
      existing.case?.managerId !== authUser!.userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'You can only manage grievances for assigned patients', 403);
    }

    if (
      authUser!.role === 'MANAGER' &&
      status === 'RESOLVED' &&
      (ADMIN_ONLY_RESOLUTION_CATEGORIES.has(existing.category) || existing.severity === 'CRITICAL')
    ) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Staff conduct, data privacy, and critical grievances require Administrator resolution',
        403
      );
    }

    const trimmedResolutionNotes =
      typeof resolutionNotes === 'string' ? resolutionNotes.trim() : '';

    if (trimmedResolutionNotes.length > 5000) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'resolutionNotes must be at most 5000 characters', 400);
    }

    if (existing.status === 'RESOLVED') {
      return apiError(
        ERROR_CODES.INVALID_STATUS_TRANSITION,
        'Resolved grievances cannot be reopened or modified',
        400
      );
    }

    if (status !== undefined && status !== existing.status) {
      const allowedNext = ALLOWED_GRIEVANCE_TRANSITIONS[existing.status] ?? [];
      if (!allowedNext.includes(status as GrievanceStatus)) {
        return apiError(
          ERROR_CODES.INVALID_STATUS_TRANSITION,
          `Invalid grievance status transition from ${existing.status} to ${status}`,
          400
        );
      }
    }

    if (status === 'RESOLVED' && !trimmedResolutionNotes) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'resolutionNotes are required when resolving a grievance',
        400
      );
    }

    const updateData: Record<string, unknown> = {};

    // Acknowledge Action (within 48h SLA)
    if (
      actionType === 'ACKNOWLEDGE' ||
      (!existing.acknowledgedAt && status === 'UNDER_INVESTIGATION')
    ) {
      updateData.acknowledgedAt = existing.acknowledgedAt ?? new Date();
      updateData.acknowledgedBy = existing.acknowledgedBy ?? authUser!.email;
      if (existing.status === 'SUBMITTED') {
        updateData.status = 'UNDER_INVESTIGATION';
      }
    }

    // Resolve Action (within 7-day SLA)
    if (status === 'RESOLVED') {
      const resolvedAt = new Date();
      updateData.status = 'RESOLVED';
      updateData.resolvedAt = resolvedAt;
      updateData.resolvedBy = authUser!.email;
      updateData.resolutionNotes = trimmedResolutionNotes;
      if (!existing.acknowledgedAt) {
        updateData.acknowledgedAt = resolvedAt;
        updateData.acknowledgedBy = authUser!.email;
      }
    } else if (status && !updateData.status) {
      updateData.status = status;
      if (trimmedResolutionNotes) updateData.resolutionNotes = trimmedResolutionNotes;
    } else if (trimmedResolutionNotes) {
      updateData.resolutionNotes = trimmedResolutionNotes;
    }

    const updated = await prisma.grievanceRecord.update({
      where: { id },
      data: updateData,
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: 'GRIEVANCE_UPDATED',
      entityType: 'GrievanceRecord',
      entityId: updated.id,
      oldValue: { status: existing.status },
      newValue: { status: updated.status, resolutionNotes: updated.resolutionNotes },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      route: '/api/v1/compliance/grievances',
    });

    if (status === 'RESOLVED' && existing.patient?.userId && existing.patient.userId !== authUser!.userId) {
      try {
        await prisma.notification.create({
          data: {
            userId: existing.patient.userId,
            channel: 'IN_APP',
            title: `Grievance Resolved (${existing.ticketNumber})`,
            body: `Your grievance "${existing.subject}" has been resolved.`,
            triggerEvent: 'GRIEVANCE_RESOLVED',
          },
        });
      } catch {
        // Non-fatal: notification failure must not break grievance resolution
      }
    }

    return apiSuccess({ grievance: updated });
  } catch (err) {
    console.error('Failed to update grievance:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update grievance record', 500);
  }
}
