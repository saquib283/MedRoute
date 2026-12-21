import { NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { appendChainedAuditEntry } from '@/lib/legal/audit-chain';

const quoteDecisionSchema = z.object({
  status: z.enum(['ACCEPTED_BY_PATIENT', 'REJECTED', 'EXPIRED']),
  reason: z.string().trim().max(500).optional(),
});

async function handleQuoteDecision(
  request: NextRequest,
  context: { params: Promise<{ id: string; quoteId: string }> }
) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (
      authUser.role !== 'MANAGER' &&
      authUser.role !== 'ADMIN' &&
      authUser.role !== 'PATIENT'
    ) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Only coordinators, administrators, or the owning patient can decide on hospital quotes',
        403
      );
    }

    const { id: caseId, quoteId } = await context.params;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }

    const parsed = quoteDecisionSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid quote decision payload',
        400
      );
    }

    const { status: nextStatus, reason } = parsed.data;

    if (nextStatus === 'EXPIRED' && authUser.role === 'PATIENT') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Only coordinators or administrators can expire hospital quotes',
        403
      );
    }

    const quote = await prisma.hospitalQuote.findUnique({
      where: { id: quoteId },
      include: {
        hospital: { select: { id: true, name: true, city: true } },
        case: {
          select: {
            id: true,
            status: true,
            hospitalId: true,
            managerId: true,
            totalEstimatedCost: true,
            patientId: true,
            patient: {
              select: {
                id: true,
                userId: true,
                assignedManagerId: true,
                user: { select: { fullName: true } },
              },
            },
          },
        },
      },
    });

    if (!quote || quote.caseId !== caseId) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Hospital quote not found for this case', 404);
    }

    if (authUser.role === 'PATIENT') {
      if (quote.case.patient?.userId !== authUser.userId) {
        return apiError(ERROR_CODES.FORBIDDEN, 'You can only review quotes for your own case', 403);
      }
    } else if (authUser.role === 'MANAGER') {
      const isAssigned =
        quote.case.managerId === authUser.userId ||
        quote.case.patient?.assignedManagerId === authUser.userId;
      if (!isAssigned) {
        return apiError(ERROR_CODES.FORBIDDEN, 'Case is not assigned to you', 403);
      }
    }

    if (quote.case.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.CASE_ALREADY_CLOSED,
        'Cannot update hospital quotes for a closed case',
        400
      );
    }

    if (quote.status !== 'SUBMITTED') {
      return apiError(
        ERROR_CODES.INVALID_STATUS_TRANSITION,
        `Only SUBMITTED quotes can be updated (current status: ${quote.status})`,
        400
      );
    }

    const ipAddress = getClientIP(request);
    const userAgent = request.headers.get('user-agent') || null;
    const route = `/api/v1/manager/cases/${caseId}/quotes/${quoteId}`;

    const txResult = await prisma.$transaction(async (tx) => {
      const claimed = await tx.hospitalQuote.updateMany({
        where: { id: quote.id, caseId, status: 'SUBMITTED' },
        data: { status: nextStatus },
      });

      if (claimed.count === 0) {
        return { conflict: true as const };
      }

      let rejectedCompetingCount = 0;
      let linkedCaseHospital = false;
      let updatedEstimatedCost: string | number | null = null;

      if (nextStatus === 'ACCEPTED_BY_PATIENT') {
        const competing = await tx.hospitalQuote.updateMany({
          where: {
            caseId,
            id: { not: quote.id },
            status: 'SUBMITTED',
          },
          data: { status: 'REJECTED' },
        });
        rejectedCompetingCount = competing.count;

        const currentCost =
          quote.case.totalEstimatedCost !== null &&
          quote.case.totalEstimatedCost !== undefined
            ? Number(quote.case.totalEstimatedCost)
            : null;
        const quoteCost = Number(quote.estimatedCost);

        const caseUpdateData: Prisma.CaseUncheckedUpdateInput = {
          hospitalId: quote.hospitalId,
        };
        if (
          Number.isFinite(quoteCost) &&
          (currentCost === null || !Number.isFinite(currentCost) || currentCost < quoteCost)
        ) {
          caseUpdateData.totalEstimatedCost = quote.estimatedCost;
          updatedEstimatedCost = quoteCost;
        }

        await tx.case.update({
          where: { id: caseId },
          data: caseUpdateData,
        });
        linkedCaseHospital = true;
      }

      const updatedQuote = await tx.hospitalQuote.findUnique({
        where: { id: quote.id },
        select: {
          id: true,
          caseId: true,
          hospitalId: true,
          doctorId: true,
          title: true,
          description: true,
          estimatedStayDays: true,
          icuDays: true,
          roomCategory: true,
          estimatedCost: true,
          currency: true,
          inclusions: true,
          exclusions: true,
          status: true,
          validUntil: true,
          createdAt: true,
          updatedAt: true,
          hospital: { select: { id: true, name: true, city: true } },
          doctor: { select: { id: true, fullName: true } },
        },
      });

      await appendChainedAuditEntry(tx, {
        actorId: authUser.userId,
        action:
          nextStatus === 'ACCEPTED_BY_PATIENT'
            ? 'HOSPITAL_QUOTE_ACCEPTED'
            : nextStatus === 'REJECTED'
              ? 'HOSPITAL_QUOTE_REJECTED'
              : 'HOSPITAL_QUOTE_EXPIRED',
        entityType: 'HospitalQuote',
        entityId: quote.id,
        oldValue: {
          status: quote.status,
          caseHospitalId: quote.case.hospitalId,
          totalEstimatedCost:
            quote.case.totalEstimatedCost !== null &&
            quote.case.totalEstimatedCost !== undefined
              ? Number(quote.case.totalEstimatedCost)
              : null,
        },
        newValue: {
          caseId,
          hospitalId: quote.hospitalId,
          status: nextStatus,
          ...(reason ? { reason } : {}),
          ...(linkedCaseHospital ? { caseHospitalId: quote.hospitalId } : {}),
          ...(updatedEstimatedCost !== null
            ? { totalEstimatedCost: updatedEstimatedCost }
            : {}),
          ...(rejectedCompetingCount > 0 ? { rejectedCompetingCount } : {}),
        },
        ipAddress,
        userAgent,
        requestMethod: request.method,
        route,
      });

      return {
        conflict: false as const,
        quote: updatedQuote,
        rejectedCompetingCount,
        linkedCaseHospital,
      };
    });

    if (txResult.conflict) {
      return apiError(
        ERROR_CODES.CONFLICT,
        'This quote has already been updated by another request',
        409
      );
    }

    if (typeof prisma.notification?.createMany === 'function') {
      try {
        const hospitalStaffUsers =
          typeof prisma.user?.findMany === 'function'
            ? await prisma.user.findMany({
                where: { hospitalId: quote.hospitalId, isActive: true },
                select: { id: true },
              })
            : [];

        const recipientIds = new Set<string>();
        for (const staff of hospitalStaffUsers) {
          if (staff.id && staff.id !== authUser.userId) {
            recipientIds.add(staff.id);
          }
        }
        const coordinatorId =
          quote.case.managerId || quote.case.patient?.assignedManagerId;
        if (coordinatorId && coordinatorId !== authUser.userId) {
          recipientIds.add(coordinatorId);
        }
        const patientUserId = quote.case.patient?.userId;
        if (patientUserId && patientUserId !== authUser.userId) {
          recipientIds.add(patientUserId);
        }

        if (recipientIds.size > 0) {
          const hospitalLabel = quote.hospital?.name || 'Partner Hospital';
          const decisionLabel =
            nextStatus === 'ACCEPTED_BY_PATIENT'
              ? 'accepted'
              : nextStatus === 'REJECTED'
                ? 'rejected'
                : 'marked expired';
          const title =
            nextStatus === 'ACCEPTED_BY_PATIENT'
              ? `Hospital Quote Accepted — ${hospitalLabel}`
              : nextStatus === 'REJECTED'
                ? `Hospital Quote Rejected — ${hospitalLabel}`
                : `Hospital Quote Expired — ${hospitalLabel}`;
          const bodyText = `Quote "${quote.title}" for case ${caseId} from ${hospitalLabel} was ${decisionLabel}.${
            reason ? ` Note: ${reason}` : ''
          }`;

          await prisma.notification.createMany({
            data: Array.from(recipientIds).map((userId) => ({
              userId,
              channel: 'IN_APP',
              title,
              body: bodyText,
              triggerEvent:
                nextStatus === 'ACCEPTED_BY_PATIENT'
                  ? 'HOSPITAL_QUOTE_ACCEPTED'
                  : nextStatus === 'REJECTED'
                    ? 'HOSPITAL_QUOTE_REJECTED'
                    : 'HOSPITAL_QUOTE_EXPIRED',
            })),
          });
        }
      } catch (notifyErr) {
        console.warn('[Hospital Quote Decision Notification Error]', notifyErr);
      }
    }

    return apiSuccess({
      quote: txResult.quote,
      rejectedCompetingCount: txResult.rejectedCompetingCount,
      linkedCaseHospital: txResult.linkedCaseHospital,
    });
  } catch (err) {
    console.error('[Manager Case Quote Decision Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update hospital quote', 500);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; quoteId: string }> }
) {
  return handleQuoteDecision(request, context);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; quoteId: string }> }
) {
  return handleQuoteDecision(request, context);
}
