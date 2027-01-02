import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import { maskVisaAssistancePassports } from '@/lib/services/phi.service';
import { isSafeHttpUrl } from '@/lib/validation/booking-helpers';
import { z } from 'zod';

const ALLOWED_VISA_STATUS_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  REQUESTED: new Set(['REQUESTED', 'GENERATED', 'SENT', 'EXPIRED']),
  GENERATED: new Set(['GENERATED', 'SENT', 'EXPIRED']),
  SENT: new Set(['SENT', 'EXPIRED']),
  EXPIRED: new Set(['EXPIRED']),
};

function isSafeInvitationLetterUrl(val: string): boolean {
  if (isSafeHttpUrl(val)) return true;
  return (
    val.startsWith('/api/v1/documents/') &&
    !val.includes('..') &&
    !val.includes('\\') &&
    !/[\s\r\n]/.test(val)
  );
}

const updateVisaSchema = z.object({
  status: z.enum(['REQUESTED', 'GENERATED', 'SENT', 'EXPIRED']).optional(),
  invitationLetterUrl: z
    .string()
    .trim()
    .max(500)
    .refine(
      (val) => isSafeInvitationLetterUrl(val),
      'Invitation letter URL must use http://, https://, or /api/v1/documents/...'
    )
    .optional(),
  frroRegistered: z.boolean().optional(),
  notes: z.string().optional(),
});

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { id } = await params;
    const existing = await prisma.visaAssistance.findUnique({
      where: { id },
      include: {
        case: {
          select: {
            id: true,
            status: true,
            managerId: true,
            patient: { select: { userId: true, assignedManagerId: true } },
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Visa assistance record not found' }, { status: 404 });
    }
    if (
      userRole === 'MANAGER' &&
      existing.case.managerId !== userId &&
      existing.case.patient?.assignedManagerId !== userId
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (userRole === 'MANAGER' && existing.case.status === 'CLOSED') {
      return NextResponse.json({ error: 'Cannot update visa assistance for a closed case' }, { status: 400 });
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const parsed = updateVisaSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation error', details: parsed.error.issues }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    if (parsed.data.status !== undefined) {
      if (userRole !== 'ADMIN') {
        const allowedNext = ALLOWED_VISA_STATUS_TRANSITIONS[existing.status];
        if (!allowedNext || !allowedNext.has(parsed.data.status)) {
          return NextResponse.json(
            {
              error: `Cannot transition visa assistance status from ${existing.status} to ${parsed.data.status}`,
            },
            { status: 400 }
          );
        }
      }

      const effectiveLetterUrl =
        parsed.data.invitationLetterUrl ?? existing.invitationLetterUrl;
      if (
        parsed.data.status === 'SENT' &&
        (!effectiveLetterUrl || !effectiveLetterUrl.trim())
      ) {
        return NextResponse.json(
          { error: 'An invitation letter URL is required before marking visa assistance as SENT' },
          { status: 400 }
        );
      }

      updateData.status = parsed.data.status;
      if (parsed.data.status === 'GENERATED') updateData.generatedAt = new Date();
      if (parsed.data.status === 'SENT') updateData.sentAt = new Date();
    }
    if (parsed.data.invitationLetterUrl !== undefined) {
      updateData.invitationLetterUrl = parsed.data.invitationLetterUrl;
    }
    if (parsed.data.frroRegistered !== undefined) {
      if (parsed.data.frroRegistered === true && !existing.frroRequired) {
        return NextResponse.json(
          { error: 'FRRO registration cannot be marked complete when FRRO is not required for this stay' },
          { status: 400 }
        );
      }
      updateData.frroRegistered = parsed.data.frroRegistered;
    }
    if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes;

    const updated = await prisma.visaAssistance.update({
      where: { id },
      data: updateData,
      include: {
        hospital: { select: { id: true, name: true } },
      },
    });

    if (
      (parsed.data.status === 'GENERATED' || parsed.data.status === 'SENT') &&
      parsed.data.status !== existing.status &&
      typeof prisma.clinicalStep?.updateMany === 'function'
    ) {
      await prisma.clinicalStep.updateMany({
        where: {
          caseId: existing.case.id,
          actionType: 'ISSUE_VIL',
          status: { not: 'COMPLETED' },
        },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
        },
      });
    }

    await createChainedAuditLog({
      actorId: userId,
      action: 'VISA_ASSISTANCE_UPDATED',
      entityType: 'VisaAssistance',
      entityId: id,
      oldValue: {
        status: existing.status,
        invitationLetterUrl: existing.invitationLetterUrl,
        frroRegistered: existing.frroRegistered,
      },
      newValue: updateData,
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      requestMethod: 'PUT',
      route: `/api/v1/manager/visa-assistance/${id}`,
    });

    const patientUserId = existing.case.patient?.userId;
    const statusChanged =
      parsed.data.status !== undefined && parsed.data.status !== existing.status;
    const letterChanged =
      parsed.data.invitationLetterUrl !== undefined &&
      parsed.data.invitationLetterUrl !== existing.invitationLetterUrl;
    const frroChanged =
      parsed.data.frroRegistered !== undefined &&
      parsed.data.frroRegistered !== existing.frroRegistered;

    if (
      patientUserId &&
      patientUserId !== userId &&
      (statusChanged || letterChanged || frroChanged) &&
      typeof prisma.notification?.createMany === 'function'
    ) {
      try {
        const messageParts: string[] = [];
        if (statusChanged) {
          messageParts.push(`status updated to ${parsed.data.status}`);
        }
        if (letterChanged && parsed.data.invitationLetterUrl) {
          messageParts.push('invitation letter uploaded');
        }
        if (frroChanged) {
          messageParts.push(
            parsed.data.frroRegistered
              ? 'FRRO registration marked complete'
              : 'FRRO registration status updated'
          );
        }
        await prisma.notification.createMany({
          data: [
            {
              userId: patientUserId,
              channel: 'IN_APP',
              title: 'Visa Assistance Updated',
              body: `Your medical visa assistance record has been updated: ${messageParts.join(', ')}.`,
              triggerEvent: 'VISA_ASSISTANCE_UPDATED',
            },
          ],
        });
      } catch (notifyErr) {
        console.warn('[Visa Assistance Update Notification Error]', notifyErr);
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        visaAssistance: maskVisaAssistancePassports(
          updated as unknown as Record<string, unknown>
        ),
      },
    });
  } catch (err) {
    console.error('Failed to update visa assistance:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
