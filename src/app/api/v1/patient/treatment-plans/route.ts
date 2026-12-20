import { NextRequest } from 'next/server';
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
      planId?: string;
      action?: string;
      patientNotes?: string;
      signerFullName?: string;
    };

    if (!planId || !action || !['ACCEPTED', 'REJECTED'].includes(action)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'planId and action (ACCEPTED|REJECTED) required', 400);
    }

    const plan = await prisma.treatmentPlan.findUnique({
      where: { id: planId },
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

    const signedAt = new Date();
    const planCurrency =
      (plan as { currency?: string | null }).currency ||
      plan.case.invoices?.[0]?.currency ||
      'INR';

    const ipAddress =
      request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      request.headers.get('x-real-ip') ||
      '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'Unknown';
    const geoCountry = request.headers.get('cf-ipcountry') || null;

    const txResult = await prisma.$transaction(async (tx) => {
      const claim = await tx.treatmentPlan.updateMany({
        where: { id: planId, status: 'SENT_TO_PATIENT' },
        data: {
          status: action as 'ACCEPTED' | 'REJECTED',
          patientNotes: patientNotes || null,
          respondedAt: signedAt,
        },
      });
      if (claim.count !== 1) {
        return { ok: false as const };
      }

      const updated = await tx.treatmentPlan.findUnique({ where: { id: planId } });

      let verificationCode: string | null = null;
      let verificationUrl: string | null = null;
      let documentHash: string | null = null;
      let signerName: string | null = null;

      if (action === 'ACCEPTED') {
        const shouldAdvanceToConfirmed = PRE_CONFIRM_CASE_STATUSES.has(plan.case.status);
        await tx.case.update({
          where: { id: plan.case.id },
          data: {
            ...(shouldAdvanceToConfirmed ? { status: 'PLAN_CONFIRMED' } : {}),
            totalEstimatedCost: plan.totalEstimatedCost,
          },
        });

        signerName = signerFullName?.trim() || patient.user.fullName;
        const statement = generateTreatmentPlanConsentStatement({
          signerFullName: signerName,
          planTitle: plan.title,
          totalEstimatedCost: Number(plan.totalEstimatedCost),
          currency: planCurrency,
        });

        documentHash = computeSha256({
          planId: plan.id,
          planTitle: plan.title,
          totalCost: Number(plan.totalEstimatedCost),
          currency: planCurrency,
          items: plan.items.map((it) => ({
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
            entityId: plan.id,
            documentHash,
            signerFullName: signerName,
            signerEmail: patient.user.email,
            signerRole: 'PATIENT',
            statement,
            metadata: {
              planId: plan.id,
              planTitle: plan.title,
              totalEstimatedCost: Number(plan.totalEstimatedCost),
              currency: planCurrency,
              itemCount: plan.items.length,
            },
            ipAddress,
            userAgent,
            geoCountry,
            signedAt,
          },
        });
      }

      return {
        ok: true as const,
        updated,
        verificationCode,
        verificationUrl,
        documentHash,
        signerName,
      };
    });

    if (!txResult.ok) {
      return apiError(ERROR_CODES.CONFLICT, 'Plan has already been responded to', 409);
    }

    if (action === 'ACCEPTED' && txResult.verificationCode) {
      void createAuditLog({
        actorId: authUser!.userId,
        action: 'TREATMENT_PLAN_ACCEPTED',
        entityType: 'TreatmentPlan',
        entityId: plan.id,
        newValue: {
          verificationCode: txResult.verificationCode,
          documentHash: txResult.documentHash,
          signerFullName: txResult.signerName,
          currency: planCurrency,
        },
        ipAddress,
        userAgent,
        route: '/api/v1/patient/treatment-plans',
        status: 'SUCCESS',
      });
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
