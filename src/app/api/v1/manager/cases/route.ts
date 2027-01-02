import { NextRequest, NextResponse } from 'next/server';
import { CaseStatus } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { createAuditLog, AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { ERROR_CODES } from '@/lib/api/errors';
import { CASE_STATUS_LABELS, CARE_PATH_TYPES, NOTIFICATION_TRIGGERS } from '@/lib/constants';
import { createCaseForPatient } from '@/lib/services/onboarding.service';
import {
  formatPatientForViewer,
  formatTravelLogisticsForViewer,
} from '@/lib/services/phi.service';
import { evaluateCaseStatusTransition } from '@/lib/services/clinical-pathway.service';
import { z } from 'zod';

const createCaseManagerSchema = z.object({
  patientId: z.string().min(1),
  notes: z.string().max(5000).optional(),
  isUrgent: z.boolean().optional(),
  managerId: z.string().nullable().optional(),
});

const updateCaseSchema = z.object({
  caseId: z.string(),
  status: z.nativeEnum(CaseStatus).optional(),
  carePathType: z.enum(CARE_PATH_TYPES).optional(),
  notes: z.string().optional(),
  isUrgent: z.boolean().optional(),
  escalationNote: z.string().nullable().optional(),
  overrideReason: z.string().max(1000).nullable().optional(),
});

function maskCaseForViewer<T extends Record<string, unknown>>(c: T | null): T | null {
  if (!c) return null;
  return {
    ...c,
    ...(c.patient && typeof c.patient === 'object'
      ? { patient: formatPatientForViewer(c.patient as Record<string, unknown>, { maskPassport: true }) }
      : {}),
    ...('travelLogistics' in c
      ? { travelLogistics: formatTravelLogisticsForViewer(c.travelLogistics, { maskPassport: true }) }
      : {}),
  };
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;

    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized role' }, { status: 403 });
    }

    const cases = await prisma.case.findMany({
      where:
        userRole === 'ADMIN'
          ? {}
          : {
              OR: [
                { managerId: userId },
                { patient: { assignedManagerId: userId } },
              ],
            },
      include: {
        patient: {
          include: {
            user: {
              select: {
                fullName: true,
                email: true,
                phone: true,
              },
            },
          },
        },
      },
      orderBy: {
        lastUpdatedAt: 'desc',
      },
    });

    const maskedCases = cases.map((c) => maskCaseForViewer(c as unknown as Record<string, unknown>));
    return NextResponse.json({
      success: true,
      data: { cases: maskedCases },
      cases: maskedCases,
    });
  } catch (err) {
    console.error('Failed to load manager cases:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;

    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized role' }, { status: 403 });
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const parsed = createCaseManagerSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid parameters', details: parsed.error.issues }, { status: 400 });
    }

    if (
      userRole === 'MANAGER' &&
      parsed.data.managerId !== undefined &&
      parsed.data.managerId !== userId
    ) {
      return NextResponse.json(
        { error: 'Only administrators can assign cases to another coordinator' },
        { status: 403 }
      );
    }

    const caseRes = await createCaseForPatient({
      patientId: parsed.data.patientId,
      notes: parsed.data.notes,
      isUrgent: parsed.data.isUrgent,
      managerId: userRole === 'MANAGER' ? userId : parsed.data.managerId,
      actorId: userId,
      callerRole: userRole,
      ipAddress: getClientIP(request),
    });

    if (!caseRes.ok) {
      return NextResponse.json({ error: caseRes.message, code: caseRes.code }, { status: caseRes.status });
    }

    return NextResponse.json(
      { success: true, case: maskCaseForViewer(caseRes.case as unknown as Record<string, unknown>) },
      { status: 201 }
    );
  } catch (err) {
    console.error('Failed to create manager case:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;

    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized role' }, { status: 403 });
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const parsed = updateCaseSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid parameters', details: parsed.error.issues }, { status: 400 });
    }

    const { caseId, status, carePathType, notes, isUrgent, escalationNote, overrideReason } = parsed.data;

    // Verify the case belongs to this manager (or caller is ADMIN)
    const caseRecord = await prisma.case.findUnique({
      where: { id: caseId },
      include: {
        patient: { select: { assignedManagerId: true, userId: true } },
        fitToFlyClearance: { select: { isCleared: true } },
        primaryDoctor: {
          select: {
            specialisation: { select: { name: true } },
          },
        },
      },
    });

    const isAuthorized =
      Boolean(caseRecord) &&
      (userRole === 'ADMIN' ||
        caseRecord!.managerId === userId ||
        caseRecord!.patient?.assignedManagerId === userId);

    if (!caseRecord || !isAuthorized) {
      return NextResponse.json({ error: 'Case not found or unauthorized' }, { status: 404 });
    }

    if (caseRecord.status === 'CLOSED' && userRole !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Cannot modify a closed case', code: ERROR_CODES.CASE_ALREADY_CLOSED },
        { status: 400 }
      );
    }

    const normalizedEscalation =
      escalationNote !== undefined
        ? escalationNote?.trim()
          ? escalationNote.trim()
          : null
        : undefined;

    const normalizedOverrideReason = overrideReason?.trim() || null;

    if (userRole === 'MANAGER' && overrideReason !== undefined && overrideReason !== null && overrideReason.length > 0) {
      return NextResponse.json(
        {
          error: 'Only administrators can override stage-gate guardrails',
          code: ERROR_CODES.FORBIDDEN,
        },
        { status: 403 }
      );
    }

    if (status !== undefined && status !== caseRecord.status) {
      if (caseRecord.status === 'CLOSED' && userRole !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Cannot reopen a closed case', code: ERROR_CODES.CASE_ALREADY_CLOSED },
          { status: 400 }
        );
      }

      const transitionCheck = await evaluateCaseStatusTransition({
        caseRecord: {
          ...caseRecord,
          carePathType: carePathType ?? caseRecord.carePathType,
        },
        nextStatus: status,
        isAdmin: userRole === 'ADMIN',
        overrideReason: userRole === 'ADMIN' ? normalizedOverrideReason : null,
      });

      if (!transitionCheck.ok) {
        return NextResponse.json(
          {
            error: transitionCheck.message,
            code:
              caseRecord.status === 'CLOSED'
                ? ERROR_CODES.CASE_ALREADY_CLOSED
                : ERROR_CODES.INVALID_STATUS_TRANSITION,
          },
          { status: 400 }
        );
      }
    }

    const updatedCase = await prisma.case.update({
      where: { id: caseId },
      data: {
        ...(status !== undefined && { status }),
        ...(carePathType !== undefined && { carePathType }),
        ...(notes !== undefined && { notes }),
        ...(isUrgent !== undefined && { isUrgent }),
        ...(normalizedEscalation !== undefined && { escalationNote: normalizedEscalation }),
      },
      include: {
        patient: {
          include: {
            user: {
              select: {
                fullName: true,
              },
            },
          },
        },
      },
    });

    const statusChanged = status !== undefined && status !== caseRecord.status;
    const urgencyChanged = isUrgent !== undefined && isUrgent !== caseRecord.isUrgent;
    const escalationChanged =
      normalizedEscalation !== undefined &&
      normalizedEscalation !== (caseRecord.escalationNote ?? null);
    const patientUserId = caseRecord.patient?.userId;

    if (patientUserId && (statusChanged || urgencyChanged || escalationChanged)) {
      try {
        const changeParts: string[] = [];
        if (statusChanged && status) {
          changeParts.push(`status updated to ${CASE_STATUS_LABELS[status] || status}`);
        }
        if (urgencyChanged) {
          changeParts.push(isUrgent ? 'marked as urgent' : 'urgency flag cleared');
        }
        if (escalationChanged) {
          changeParts.push(
            normalizedEscalation
              ? `coordinator note: ${normalizedEscalation}`
              : 'escalation note cleared'
          );
        }
        const notifData = {
          userId: patientUserId,
          channel: 'IN_APP' as const,
          title: statusChanged
            ? `Case Status Updated: ${CASE_STATUS_LABELS[status!] || status}`
            : 'Case Priority Updated',
          body: `Your care coordinator updated your case: ${changeParts.join('; ')}.`,
          triggerEvent: statusChanged
            ? NOTIFICATION_TRIGGERS.CASE_STATUS_CHANGE
            : NOTIFICATION_TRIGGERS.ESCALATION_RAISED,
        };
        if (prisma.notification?.create) {
          await prisma.notification.create({ data: notifData });
        } else if (prisma.notification?.createMany) {
          await prisma.notification.createMany({ data: [notifData] });
        }
      } catch (notifyErr) {
        console.error('Failed to send case update notification:', notifyErr);
      }
    }

    await createAuditLog({
      actorId: userId,
      action: status && status !== caseRecord.status ? AUDIT_ACTIONS.STATUS_CHANGE : AUDIT_ACTIONS.UPDATE,
      entityType: 'Case',
      entityId: caseId,
      oldValue: {
        status: caseRecord.status,
        isUrgent: caseRecord.isUrgent,
        escalationNote: caseRecord.escalationNote,
      },
      newValue: {
        ...(status !== undefined && { status }),
        ...(carePathType !== undefined && { carePathType }),
        ...(notes !== undefined && { notes }),
        ...(isUrgent !== undefined && { isUrgent }),
        ...(normalizedEscalation !== undefined && { escalationNote: normalizedEscalation }),
        ...(overrideReason?.trim() ? { overrideReason: overrideReason.trim() } : {}),
      },
      ipAddress: getClientIP(request),
    });

    return NextResponse.json({
      success: true,
      case: maskCaseForViewer(updatedCase as unknown as Record<string, unknown>),
    });
  } catch (err) {
    console.error('Failed to update case file:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
