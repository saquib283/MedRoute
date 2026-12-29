import { NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import {
  generateVerificationCode,
  computeSha256,
  generateTreatmentPlanConsentStatement,
} from '@/lib/legal/crypto-proof';
import { createAuditLog } from '@/lib/api/audit-logger';

const PRE_CONFIRM_CASE_STATUSES = new Set<string>([
  'INQUIRY_RECEIVED',
  'UNDER_REVIEW',
  'PRE_OP_CLEARANCE',
]);

class ClosedCaseError extends Error {
  constructor() {
    super('Cannot respond to a treatment plan on a closed case');
    this.name = 'ClosedCaseError';
  }
}

class UnpricedPlanError extends Error {
  constructor() {
    super('Treatment plan must have a positive cost estimate before acceptance');
    this.name = 'UnpricedPlanError';
  }
}

class PlanConflictError extends Error {
  constructor(message = 'Plan has already been responded to') {
    super(message);
    this.name = 'PlanConflictError';
  }
}

function isVerificationCodeUniqueError(err: unknown): boolean {
  const e = err as { code?: unknown; meta?: { target?: unknown } } | null;
  if (e?.code !== 'P2002') return false;
  const rawTarget = e.meta?.target;
  const target = Array.isArray(rawTarget)
    ? rawTarget.join(',')
    : String(rawTarget ?? '');
  return (
    !target ||
    target.includes('verification_code') ||
    target.includes('verificationCode')
  );
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const patient = await prisma.patient.findUnique({ where: { userId: authUser!.userId } });
    if (!patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
    }

    const plans = await prisma.treatmentPlan.findMany({
      where: {
        case: { patientId: patient.id },
        status: { not: 'DRAFT' },
      },
      include: {
        items: {
          include: {
            hospital: { select: { id: true, name: true, city: true } },
            doctor: { select: { id: true, fullName: true, specialisation: { select: { name: true } } } },
          },
          orderBy: { sortOrder: 'asc' },
        },
        case: {
          select: {
            id: true,
            status: true,
            invoices: {
              where: { status: { not: 'DRAFT' } },
              select: { currency: true },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return apiSuccess({ treatmentPlans: plans });
  } catch (err) {
    console.error('Failed to load patient treatment plans:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Internal Server Error', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON body', 400);
    }

    const { planId, action, patientNotes, signerFullName } = body as {
      planId?: unknown;
      action?: unknown;
      patientNotes?: unknown;
      signerFullName?: unknown;
    };

    if (
      typeof planId !== 'string' ||
      !planId.trim() ||
      typeof action !== 'string' ||
      !['ACCEPTED', 'REJECTED'].includes(action)
    ) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'planId and action (ACCEPTED|REJECTED) required', 400);
    }

    const cleanPlanId = planId.trim();
    const cleanPatientNotes =
      typeof patientNotes === 'string' && patientNotes.trim()
        ? patientNotes.trim().slice(0, 2000)
        : null;
    const cleanSignerFullName =
      typeof signerFullName === 'string' && signerFullName.trim()
        ? signerFullName.trim().slice(0, 160)
        : null;

    const plan = await prisma.treatmentPlan.findUnique({
      where: { id: cleanPlanId },
      include: {
        case: {
          select: {
            patientId: true,
            id: true,
            status: true,
            invoices: {
              where: { status: { not: 'DRAFT' } },
              select: { currency: true },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        },
        items: true,
      },
    });

    if (!plan) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Plan not found', 404);
    }

    const patient = await prisma.patient.findUnique({
      where: { userId: authUser!.userId },
      include: { user: { select: { fullName: true, email: true } } },
    });
    if (!patient || plan.case.patientId !== patient.id) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Not authorized', 403);
    }

    if (plan.case.status === 'CLOSED') {
      return apiError(ERROR_CODES.CASE_ALREADY_CLOSED, 'Cannot respond to a treatment plan on a closed case', 400);
    }

    if (plan.status !== 'SENT_TO_PATIENT') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Plan is not awaiting your response', 400);
    }

    if (
      action === 'ACCEPTED' &&
      (!Number.isFinite(Number(plan.totalEstimatedCost)) || Number(plan.totalEstimatedCost ?? 0) <= 0)
    ) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Treatment plan must have a positive cost estimate before acceptance',
        400
      );
    }

    const signedAt = new Date();
    const ipAddress =
      request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      request.headers.get('x-real-ip') ||
      '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'Unknown';
    const geoCountry = request.headers.get('cf-ipcountry') || null;

    let txResult: {
      updated: Awaited<ReturnType<typeof prisma.treatmentPlan.findUnique>>;
      verificationCode: string | null;
      verificationUrl: string | null;
      documentHash: string | null;
      signerName: string | null;
      planCurrency: string;
      coordinatorUserId: string | null;
      doctorUserId: string | null;
      planTitle: string;
    } | null = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        txResult = await prisma.$transaction(async (tx) => {
          if (typeof tx.$queryRaw === 'function') {
            await tx.$queryRaw`SELECT id FROM cases WHERE id = ${plan.case.id} FOR UPDATE`;
          }

          const currentCase = await tx.case.findUnique({
            where: { id: plan.case.id },
            select: {
              status: true,
              managerId: true,
              treatmentPlan: true,
              primaryDoctor: { select: { userId: true } },
              invoices: {
                where: { status: { not: 'DRAFT' } },
                select: { currency: true },
                orderBy: { createdAt: 'desc' },
                take: 1,
              },
            },
          });
          if (!currentCase || currentCase.status === 'CLOSED') {
            throw new ClosedCaseError();
          }

          const currentPlan = await tx.treatmentPlan.findUnique({
            where: { id: cleanPlanId },
            include: { items: true },
          });
          if (!currentPlan || currentPlan.status !== 'SENT_TO_PATIENT') {
            throw new PlanConflictError();
          }

          const currentCost = Number(currentPlan.totalEstimatedCost ?? 0);
          if (
            (plan.updatedAt &&
              currentPlan.updatedAt &&
              currentPlan.updatedAt.getTime() !== plan.updatedAt.getTime()) ||
            currentCost !== Number(plan.totalEstimatedCost ?? 0) ||
            currentPlan.title !== plan.title
          ) {
            throw new PlanConflictError(
              'Treatment plan was revised; please review the latest version before responding'
            );
          }
          if (action === 'ACCEPTED' && (!Number.isFinite(currentCost) || currentCost <= 0)) {
            throw new UnpricedPlanError();
          }

          const claim = await tx.treatmentPlan.updateMany({
            where: {
              id: cleanPlanId,
              status: 'SENT_TO_PATIENT',
              case: { status: { not: 'CLOSED' } },
            },
            data: {
              status: action as 'ACCEPTED' | 'REJECTED',
              patientNotes: cleanPatientNotes,
              respondedAt: signedAt,
            },
          });
          if (claim.count !== 1) {
            throw new PlanConflictError();
          }

          const updated = await tx.treatmentPlan.findUnique({ where: { id: cleanPlanId } });
          const planCurrency = (
            (currentPlan as { currency?: string | null }).currency ||
            currentCase.invoices?.[0]?.currency ||
            'USD'
          )
            .trim()
            .toUpperCase()
            .slice(0, 10);

          const existingCasePlan =
            currentCase.treatmentPlan &&
            typeof currentCase.treatmentPlan === 'object' &&
            !Array.isArray(currentCase.treatmentPlan)
              ? (currentCase.treatmentPlan as Record<string, unknown>)
              : null;

          const baseSyncedPlan: Record<string, unknown> = existingCasePlan
            ? { ...existingCasePlan }
            : {
                diagnosis: currentPlan.description || currentPlan.title,
                procedureName: currentPlan.title,
                hospitalLosDays: 0,
                recoveryStayDays: 0,
                estimatedCostUsd: currentCost,
                publishedAt: currentPlan.sentAt?.toISOString() ?? signedAt.toISOString(),
              };

          const coordinatorUserId =
            currentCase.managerId || patient.assignedManagerId || null;
          const doctorUserId = currentCase.primaryDoctor?.userId || null;

          let verificationCode: string | null = null;
          let verificationUrl: string | null = null;
          let documentHash: string | null = null;
          let signerName: string | null = null;

          if (action === 'ACCEPTED') {
            signerName = cleanSignerFullName || patient.user.fullName;
            const syncedAcceptedPlan: Record<string, unknown> = {
              ...baseSyncedPlan,
              currency: planCurrency,
              estimatedCostUsd: currentCost,
              consentAcceptedAt: signedAt.toISOString(),
              consentAcceptedBy: authUser!.userId,
              signerFullName: signerName,
              consentNotes: cleanPatientNotes,
              rejectedAt: null,
              rejectedBy: null,
              rejectionReason: null,
            };

            const shouldAdvanceToConfirmed = PRE_CONFIRM_CASE_STATUSES.has(currentCase.status);
            const caseUpdate = await tx.case.updateMany({
              where: { id: plan.case.id, status: { not: 'CLOSED' } },
              data: {
                ...(shouldAdvanceToConfirmed ? { status: 'PLAN_CONFIRMED' } : {}),
                totalEstimatedCost: currentCost,
                estimatedCostCurrency: planCurrency,
                treatmentPlan: syncedAcceptedPlan as Prisma.InputJsonValue,
              },
            });
            if (caseUpdate.count !== 1) {
              throw new ClosedCaseError();
            }

            if (tx.clinicalStep?.updateMany) {
              await tx.clinicalStep.updateMany({
                where: {
                  caseId: plan.case.id,
                  actionType: 'ISSUE_PROFORMA',
                  status: { not: 'COMPLETED' },
                },
                data: {
                  status: 'COMPLETED',
                  completedAt: signedAt,
                },
              });
              await tx.clinicalStep.updateMany({
                where: {
                  caseId: plan.case.id,
                  actionType: 'ISSUE_VIL',
                  status: 'PENDING',
                },
                data: {
                  status: 'IN_PROGRESS',
                },
              });
            }

            const statement = generateTreatmentPlanConsentStatement({
              signerFullName: signerName,
              planTitle: currentPlan.title,
              totalEstimatedCost: currentCost,
              currency: planCurrency,
            });

            documentHash = computeSha256({
              planId: currentPlan.id,
              planTitle: currentPlan.title,
              totalCost: currentCost,
              currency: planCurrency,
              items: currentPlan.items.map((it) => ({
                desc: it.description,
                type: it.itemType,
                cost: Number(it.totalCost),
              })),
              signerName,
              acceptedAt: signedAt.toISOString(),
            });

            verificationCode = generateVerificationCode('MR-PROOF');
            verificationUrl = `/verify/${verificationCode}`;

            await tx.legalConsent.create({
              data: {
                verificationCode,
                consentType: 'TREATMENT_PLAN_ACCEPTANCE',
                caseId: plan.case.id,
                patientId: patient.id,
                entityType: 'TreatmentPlan',
                entityId: currentPlan.id,
                documentHash,
                signerFullName: signerName,
                signerEmail: patient.user.email,
                signerRole: 'PATIENT',
                statement,
                metadata: {
                  planId: currentPlan.id,
                  planTitle: currentPlan.title,
                  totalEstimatedCost: currentCost,
                  currency: planCurrency,
                  itemCount: currentPlan.items.length,
                },
                ipAddress,
                userAgent,
                geoCountry,
                signedAt,
              },
            });
          } else {
            const syncedRejectedPlan: Record<string, unknown> = {
              ...baseSyncedPlan,
              currency: planCurrency,
              consentAcceptedAt: null,
              consentAcceptedBy: null,
              signerFullName: null,
              consentNotes: null,
              rejectedAt: signedAt.toISOString(),
              rejectedBy: authUser!.userId,
              rejectionReason: cleanPatientNotes || 'Revision requested by patient',
            };

            const shouldRevertToReview = currentCase.status === 'PLAN_CONFIRMED';
            const caseUpdate = await tx.case.updateMany({
              where: { id: plan.case.id, status: { not: 'CLOSED' } },
              data: {
                ...(shouldRevertToReview ? { status: 'UNDER_REVIEW' } : {}),
                estimatedCostCurrency: planCurrency,
                treatmentPlan: syncedRejectedPlan as Prisma.InputJsonValue,
              },
            });
            if (caseUpdate.count !== 1) {
              throw new ClosedCaseError();
            }

            if (tx.clinicalStep?.updateMany) {
              await tx.clinicalStep.updateMany({
                where: {
                  caseId: plan.case.id,
                  actionType: 'ISSUE_PROFORMA',
                },
                data: {
                  status: 'ACTION_REQUIRED',
                  completedAt: null,
                },
              });
            }
          }

          return {
            updated,
            verificationCode,
            verificationUrl,
            documentHash,
            signerName,
            planCurrency,
            coordinatorUserId,
            doctorUserId,
            planTitle: currentPlan.title,
          };
        });
        break;
      } catch (err) {
        if (err instanceof ClosedCaseError) {
          return apiError(ERROR_CODES.CASE_ALREADY_CLOSED, err.message, 400);
        }
        if (err instanceof UnpricedPlanError) {
          return apiError(ERROR_CODES.BAD_REQUEST, err.message, 400);
        }
        if (err instanceof PlanConflictError) {
          return apiError(ERROR_CODES.CONFLICT, err.message, 409);
        }
        if (isVerificationCodeUniqueError(err) && attempt < 4) {
          continue;
        }
        if (isVerificationCodeUniqueError(err)) {
          return apiError(
            ERROR_CODES.CONFLICT,
            'Unable to allocate a unique consent verification code; please retry',
            409
          );
        }
        throw err;
      }
    }

    if (!txResult) {
      return apiError(ERROR_CODES.CONFLICT, 'Unable to finalize treatment plan response', 409);
    }

    if (action === 'ACCEPTED' && txResult.verificationCode) {
      await createAuditLog({
        actorId: authUser!.userId,
        action: 'TREATMENT_PLAN_ACCEPTED',
        entityType: 'TreatmentPlan',
        entityId: plan.id,
        newValue: {
          verificationCode: txResult.verificationCode,
          documentHash: txResult.documentHash,
          signerFullName: txResult.signerName,
          currency: txResult.planCurrency,
        },
        ipAddress,
        userAgent,
        route: '/api/v1/patient/treatment-plans',
        status: 'SUCCESS',
      });
    } else if (action === 'REJECTED') {
      await createAuditLog({
        actorId: authUser!.userId,
        action: 'TREATMENT_PLAN_REJECTED',
        entityType: 'TreatmentPlan',
        entityId: plan.id,
        newValue: {
          caseId: plan.case.id,
          patientNotes: cleanPatientNotes,
          respondedAt: signedAt.toISOString(),
        },
        ipAddress,
        userAgent,
        route: '/api/v1/patient/treatment-plans',
        status: 'SUCCESS',
      });
    }

    const recipients = Array.from(
      new Set(
        [txResult.coordinatorUserId, txResult.doctorUserId].filter(
          (id): id is string => Boolean(id)
        )
      )
    );
    if (recipients.length > 0 && prisma.notification?.createMany) {
      const patientName = patient.user.fullName || 'Patient';
      const notifications = recipients.map((userId) =>
        action === 'ACCEPTED'
          ? {
              userId,
              channel: 'IN_APP' as const,
              title: 'Patient Accepted Treatment Plan',
              body: `${patientName} accepted the treatment plan (${txResult.planTitle}). Please proceed with Visa Invitation Letter (VIL) sponsorship.`,
              triggerEvent: 'CASE_STATUS_CHANGE',
            }
          : {
              userId,
              channel: 'IN_APP' as const,
              title: 'Treatment Plan Revision Requested',
              body: `${patientName} requested changes to the treatment plan (${txResult.planTitle})${cleanPatientNotes ? `: ${cleanPatientNotes}` : '.'}`,
              triggerEvent: 'CASE_STATUS_CHANGE',
            }
      );
      try {
        await prisma.notification.createMany({ data: notifications });
      } catch (notifyErr) {
        console.error('[PatientTreatmentPlans] Notification dispatch failed:', notifyErr);
      }
    }

    return apiSuccess({
      treatmentPlan: txResult.updated,
      verificationCode: txResult.verificationCode,
      verificationUrl: txResult.verificationUrl,
    });
  } catch (err) {
    console.error('Failed to respond to treatment plan:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Internal Server Error', 500);
  }
}
