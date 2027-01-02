/**
 * Afzal Healthcare — Multi-Role Clinical Pathway & Authorization Service
 * Centralizes object-level case clinical access across ADMIN, assigned MANAGER,
 * treating DOCTOR, and owning PATIENT, plus pathway template presets and step mutations.
 */

import { z } from 'zod';
import type { CaseStatus } from '@prisma/client';
import prisma from '@/lib/prisma';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { CASE_STATUS_ORDER } from '@/lib/constants';
import {
  formatPatientForViewer,
  formatTravelLogisticsForViewer,
  sanitizeCaseForDoctor,
} from '@/lib/services/phi.service';
import {
  CLEAN_PRESET_TEMPLATES,
  validateCaseStatusTransition,
  type PathwayPresetTemplate,
  type PresetStageStep,
} from '@/lib/validation/lifecycle-schemas';

export type { PresetStageStep, PathwayPresetTemplate };

export const PRESET_TEMPLATES: PathwayPresetTemplate[] = CLEAN_PRESET_TEMPLATES;

const STEP_CATEGORIES = ['PRE_OP', 'TREATMENT', 'POST_OP', 'DISCHARGE', 'REHAB'] as const;
const STEP_STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'ACTION_REQUIRED'] as const;
const REQUIRED_ROLES = ['PATIENT', 'DOCTOR', 'MANAGER', 'ADMIN'] as const;

const optionalNullableString = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    return val && val.length > 0 ? val : null;
  });

const optionalRequiredRole = z
  .union([z.enum(REQUIRED_ROLES), z.literal('')])
  .nullable()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null));

const optionalCompletedAt = z
  .union([z.string(), z.date()])
  .nullable()
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (val instanceof Date) {
      if (Number.isNaN(val.getTime())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Invalid completedAt date',
        });
        return z.NEVER;
      }
      return val;
    }
    const trimmed = val.trim();
    if (!trimmed) return null;
    const parsedDate = new Date(trimmed);
    if (Number.isNaN(parsedDate.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid completedAt date',
      });
      return z.NEVER;
    }
    return parsedDate;
  });

const clinicalStepInputSchema = z.object({
  stageName: z.string().trim().min(1, 'stageName is required'),
  stageOrder: z.coerce.number().int().min(1),
  stepOrder: z.coerce.number().int().min(1),
  title: z.string().trim().min(1, 'Step title is required'),
  category: z.enum(STEP_CATEGORIES),
  status: z.enum(STEP_STATUSES),
  decisionBranch: optionalNullableString,
  doctorNotes: optionalNullableString,
  actionType: optionalNullableString,
  requiredRole: optionalRequiredRole,
  actionUrl: optionalNullableString,
  scheduledDate: optionalCompletedAt,
  timeSlot: z.string().trim().max(60).nullable().optional().transform((v) => (v && v.length > 0 ? v : null)),
  completedAt: optionalCompletedAt,
});

const replacePathwaySchema = z.object({
  steps: z.array(clinicalStepInputSchema).min(1, 'At least one clinical pathway step is required'),
  caseStatus: z.enum(CASE_STATUS_ORDER).optional(),
  overrideReason: optionalNullableString,
});

const updateStepSchema = z
  .object({
    stepId: z.string().trim().min(1, 'stepId is required'),
    status: z.enum(STEP_STATUSES).optional(),
    decisionBranch: optionalNullableString,
    doctorNotes: optionalNullableString,
    scheduledDate: optionalCompletedAt,
    timeSlot: z.string().trim().max(60).nullable().optional().transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null)),
  })
  .refine(
    (data) =>
      data.status !== undefined ||
      data.decisionBranch !== undefined ||
      data.doctorNotes !== undefined ||
      data.scheduledDate !== undefined ||
      data.timeSlot !== undefined,
    { message: 'At least one field (status, decisionBranch, doctorNotes, scheduledDate, or timeSlot) must be provided' }
  );

async function fetchClinicalCase(caseId: string) {
  return prisma.case.findUnique({
    where: { id: caseId },
    include: {
      patient: {
        include: {
          user: { select: { fullName: true, email: true, phone: true, preferredLocale: true } },
          medicalProfile: true,
        },
      },
      hospital: {
        select: {
          id: true,
          name: true,
          city: true,
          address: true,
          accreditation: true,
        },
      },
      primaryDoctor: {
        select: {
          id: true,
          userId: true,
          fullName: true,
          qualification: true,
          specialisation: { select: { id: true, name: true } },
        },
      },
      clinicalSteps: {
        orderBy: [
          { stageOrder: 'asc' },
          { stepOrder: 'asc' },
          { createdAt: 'asc' },
        ],
      },
      fitToFlyClearance: true,
    },
  });
}

export type ClinicalCaseRecord = NonNullable<Awaited<ReturnType<typeof fetchClinicalCase>>>;
export type DoctorProfileRecord = NonNullable<Awaited<ReturnType<typeof prisma.doctor.findUnique>>>;

export type CaseAccessResult =
  | { ok: true; targetCase: ClinicalCaseRecord; doctorProfile: DoctorProfileRecord | null }
  | { ok: false; code: string; message: string; status: number };

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; status: number };

export interface ReplacePathwayParams {
  caseId: string;
  steps: unknown;
  caseStatus?: unknown;
  overrideReason?: unknown;
  actor: { userId: string; role: string; ipAddress?: string };
}

export interface UpdateStepParams {
  caseId: string;
  stepId: string;
  status?: unknown;
  decisionBranch?: unknown;
  doctorNotes?: unknown;
  scheduledDate?: unknown;
  timeSlot?: unknown;
  actor: { userId: string; role: string; ipAddress?: string };
}

export interface CaseStageGateTarget {
  id: string;
  patientId: string;
  status: string;
  carePathType?: string | null;
  notes?: string | null;
  treatmentPlan?: unknown;
  fitToFlyClearance?: { isCleared?: boolean | null } | null;
  primaryDoctor?: { specialisation?: { name?: string | null } | null } | null;
}

/**
 * Loads stage-gate prerequisites (verified passport, unpaid bills/invoices, Fit-to-Fly,
 * THOTA approval, discharge summary, and inpatient history) and validates a case transition.
 */
export async function evaluateCaseStatusTransition(params: {
  caseRecord: CaseStageGateTarget;
  nextStatus: string;
  isAdmin: boolean;
  overrideReason?: string | null;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const { caseRecord, nextStatus, isAdmin } = params;
  const normalizedOverrideReason = isAdmin ? params.overrideReason?.trim() || null : null;
  const isClosing = nextStatus === 'CLOSED';

  const [
    verifiedPassportCount,
    unpaidBillCount,
    unpaidInvoicesCount,
    ftfFallback,
    transplantCompliance,
    dischargeSummaryCount,
    dischargeDocCount,
    inpatientStepCount,
  ] = await Promise.all([
    prisma.document?.count
      ? prisma.document.count({
          where: {
            patientId: caseRecord.patientId,
            category: 'PASSPORT',
            verificationStatus: 'VERIFIED',
          },
        })
      : Promise.resolve(0),
    prisma.medicalBill?.count
      ? prisma.medicalBill.count({
          where: {
            caseId: caseRecord.id,
            status: { notIn: ['PAID', 'CANCELLED'] },
          },
        })
      : Promise.resolve(0),
    prisma.invoice?.count
      ? prisma.invoice.count({
          where: {
            caseId: caseRecord.id,
            status: { notIn: ['DRAFT', 'PAID', 'CANCELLED', 'REFUNDED'] },
          },
        })
      : Promise.resolve(0),
    caseRecord.fitToFlyClearance === undefined && prisma.fitToFlyClearance?.findUnique
      ? prisma.fitToFlyClearance.findUnique({
          where: { caseId: caseRecord.id },
          select: { isCleared: true },
        })
      : Promise.resolve(null),
    prisma.transplantCompliance?.findUnique
      ? prisma.transplantCompliance.findUnique({
          where: { caseId: caseRecord.id },
          select: { approvalStatus: true },
        })
      : Promise.resolve(null),
    isClosing && prisma.dischargeSummary?.count
      ? prisma.dischargeSummary.count({ where: { caseId: caseRecord.id } })
      : Promise.resolve(0),
    isClosing && prisma.document?.count
      ? prisma.document.count({
          where: {
            patientId: caseRecord.patientId,
            category: 'DISCHARGE_SUMMARY',
          },
        })
      : Promise.resolve(0),
    isClosing && prisma.clinicalStep?.count
      ? prisma.clinicalStep.count({
          where: {
            caseId: caseRecord.id,
            category: { in: ['TREATMENT', 'POST_OP', 'DISCHARGE'] },
            status: 'COMPLETED',
          },
        })
      : Promise.resolve(0),
  ]);

  const hasClearedFitToFly = Boolean(
    caseRecord.fitToFlyClearance?.isCleared === true || ftfFallback?.isCleared === true
  );
  const treatmentPlanObj =
    caseRecord.treatmentPlan && typeof caseRecord.treatmentPlan === 'object'
      ? (caseRecord.treatmentPlan as { specialty?: string | null; procedureName?: string | null })
      : null;
  const specialtyText = [
    caseRecord.primaryDoctor?.specialisation?.name,
    treatmentPlanObj?.specialty,
    treatmentPlanObj?.procedureName,
    caseRecord.notes,
  ]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .join(' ');
  const isTransplantCase =
    Boolean(transplantCompliance) || /\btransplant\b/i.test(specialtyText);
  const hasApprovedThota =
    transplantCompliance?.approvalStatus === 'APPROVED_NOC_ISSUED';
  const hasDischargeSummary = isClosing
    ? dischargeSummaryCount > 0 || dischargeDocCount > 0
    : undefined;
  const hasInpatientHistory = isClosing
    ? dischargeSummaryCount > 0 || dischargeDocCount > 0 || inpatientStepCount > 0
    : undefined;

  return validateCaseStatusTransition({
    currentStatus: caseRecord.status,
    nextStatus,
    carePathType: caseRecord.carePathType ?? null,
    hasVerifiedPassport: verifiedPassportCount > 0,
    hasClearedFitToFly,
    unpaidBillCount,
    unpaidInvoicesCount,
    overrideReason: normalizedOverrideReason,
    isAdmin,
    hasDischargeSummary,
    hasInpatientHistory,
    isTransplantCase,
    hasApprovedThota,
  });
}

/**
 * Authorize object-level clinical access to a Case across ADMIN, assigned MANAGER,
 * treating DOCTOR (via non-cancelled Appointment), and owning PATIENT.
 */
export async function authorizeCaseClinicalAccess(
  caseId: string,
  actor: { userId: string; role: string }
): Promise<CaseAccessResult> {
  const targetCase = await fetchClinicalCase(caseId);
  if (!targetCase) {
    return {
      ok: false,
      code: ERROR_CODES.CASE_NOT_FOUND,
      message: 'Case not found',
      status: 404,
    };
  }

  if (actor.role === 'ADMIN') {
    return { ok: true, targetCase, doctorProfile: null };
  }

  if (actor.role === 'MANAGER') {
    const isAssigned =
      targetCase.managerId === actor.userId ||
      targetCase.patient.assignedManagerId === actor.userId;
    if (!isAssigned) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'Access denied for this clinical case',
        status: 403,
      };
    }
    return { ok: true, targetCase, doctorProfile: null };
  }

  if (actor.role === 'DOCTOR') {
    const doctor = await prisma.doctor.findUnique({
      where: { userId: actor.userId },
    });
    if (!doctor || !doctor.isActive) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'Active doctor profile required for clinical access',
        status: 403,
      };
    }

    const isPrimarySpecialist =
      'primaryDoctorId' in targetCase && targetCase.primaryDoctorId === doctor.id;

    if (!isPrimarySpecialist) {
      const activeAppointment = await prisma.appointment.findFirst({
        where: {
          caseId,
          doctorId: doctor.id,
          status: { not: 'CANCELLED' },
        },
        select: { id: true },
      });
      if (!activeAppointment) {
        return {
          ok: false,
          code: ERROR_CODES.FORBIDDEN,
          message:
            'Access denied: doctor is neither assigned primary specialist nor scheduled on this case',
          status: 403,
        };
      }
    }

    return { ok: true, targetCase, doctorProfile: doctor };
  }

  if (actor.role === 'PATIENT') {
    if (targetCase.patient.userId !== actor.userId) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'Access denied for this clinical case',
        status: 403,
      };
    }
    return { ok: true, targetCase, doctorProfile: null };
  }

  return {
    ok: false,
    code: ERROR_CODES.FORBIDDEN,
    message: 'Access denied for this clinical case',
    status: 403,
  };
}

/**
 * Retrieve a case's clinical pathway with ePHI-safe patient formatting for authorized viewers.
 */
export async function getCasePathwayForViewer(
  caseId: string,
  actor: { userId: string; role: string }
): Promise<ServiceResult<{ case: unknown }>> {
  const auth = await authorizeCaseClinicalAccess(caseId, actor);
  if (!auth.ok) return auth;

  const formattedCase =
    actor.role === 'DOCTOR'
      ? sanitizeCaseForDoctor(auth.targetCase as unknown as Record<string, unknown>)
      : {
          ...auth.targetCase,
          patient: formatPatientForViewer(auth.targetCase.patient, { maskPassport: true }),
          ...(auth.targetCase.travelLogistics !== undefined
            ? {
                travelLogistics: formatTravelLogisticsForViewer(
                  auth.targetCase.travelLogistics,
                  { maskPassport: true }
                ),
              }
            : {}),
        };

  return { ok: true, data: { case: formattedCase } };
}

/**
 * Atomically replace all clinical pathway steps for an open case (ADMIN or assigned MANAGER only),
 * preserving actionType, requiredRole, and actionUrl metadata and recording an audit entry.
 */
export async function replaceCasePathway(
  params: ReplacePathwayParams
): Promise<ServiceResult<{ case: unknown }>> {
  if (params.actor.role !== 'ADMIN' && params.actor.role !== 'MANAGER') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only admins or assigned managers can configure a clinical pathway',
      status: 403,
    };
  }

  const auth = await authorizeCaseClinicalAccess(params.caseId, params.actor);
  if (!auth.ok) return auth;

  const isAttemptingStatusChange =
    typeof params.caseStatus === 'string' &&
    params.caseStatus.trim() !== '' &&
    params.caseStatus !== auth.targetCase.status;

  if (auth.targetCase.status === 'CLOSED' && !isAttemptingStatusChange) {
    return {
      ok: false,
      code: ERROR_CODES.CASE_ALREADY_CLOSED,
      message: 'Cannot modify pathway of a closed case',
      status: 400,
    };
  }

  if (
    params.actor.role === 'MANAGER' &&
    typeof params.overrideReason === 'string' &&
    params.overrideReason.trim().length > 0
  ) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only administrators can override stage-gate guardrails',
      status: 403,
    };
  }

  const parsed = replacePathwaySchema.safeParse({
    steps: params.steps,
    caseStatus: params.caseStatus === '' ? undefined : params.caseStatus,
    overrideReason: params.overrideReason,
  });
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid pathway configuration',
      status: 400,
    };
  }

  const {
    steps: validatedSteps,
    caseStatus: validatedCaseStatus,
    overrideReason: validatedOverrideReason,
  } = parsed.data;

  if (params.actor.role === 'MANAGER' && validatedOverrideReason) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only administrators can override stage-gate guardrails',
      status: 403,
    };
  }

  if (validatedCaseStatus && validatedCaseStatus !== auth.targetCase.status) {
    if (auth.targetCase.status === 'CLOSED' && params.actor.role !== 'ADMIN') {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Cannot reopen a closed case',
        status: 400,
      };
    }

    const guard = await evaluateCaseStatusTransition({
      caseRecord: auth.targetCase,
      nextStatus: validatedCaseStatus,
      isAdmin: params.actor.role === 'ADMIN',
      overrideReason: validatedOverrideReason ?? null,
    });

    if (!guard.ok) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: guard.message,
        status: 400,
      };
    }
  }

  if (params.actor.role === 'MANAGER') {
    const existingSteps = Array.isArray(auth.targetCase.clinicalSteps)
      ? auth.targetCase.clinicalSteps
      : [];
    const existingRestricted = existingSteps.filter(
      (s) => s.requiredRole === 'DOCTOR' || s.requiredRole === 'ADMIN'
    );
    const stepKey = (s: { actionType?: string | null; title: string }) =>
      s.actionType && s.actionType.trim() ? `ACT:${s.actionType.trim()}` : `TTL:${s.title.trim()}`;
    const normalizeNotes = (val?: string | null) => {
      if (val === undefined || val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    };

    const matchedIncomingIndices = new Set<number>();
    for (const prev of existingRestricted) {
      const key = stepKey(prev);
      const matchIdx = validatedSteps.findIndex(
        (s, idx) => !matchedIncomingIndices.has(idx) && stepKey(s) === key
      );
      if (matchIdx === -1) {
        return {
          ok: false,
          code: ERROR_CODES.FORBIDDEN,
          message:
            'Only treating doctors or administrators can remove or rename doctor- or admin-required milestones',
          status: 403,
        };
      }
      const next = validatedSteps[matchIdx];
      matchedIncomingIndices.add(matchIdx);

      if (next.requiredRole !== prev.requiredRole) {
        return {
          ok: false,
          code: ERROR_CODES.FORBIDDEN,
          message:
            'Only treating doctors or administrators can change the required role of doctor- or admin-required milestones',
          status: 403,
        };
      }

      if (prev.status === 'COMPLETED' && next.status !== 'COMPLETED') {
        return {
          ok: false,
          code: ERROR_CODES.FORBIDDEN,
          message:
            'Only treating doctors or administrators can alter or remove signed clinical milestones',
          status: 403,
        };
      }

      if (prev.status !== 'COMPLETED' && next.status === 'COMPLETED') {
        return {
          ok: false,
          code: ERROR_CODES.FORBIDDEN,
          message: 'Only the treating doctor or admin can sign off a doctor-required milestone',
          status: 403,
        };
      }

      const prevNotes = normalizeNotes(prev.doctorNotes);
      const nextNotes = normalizeNotes(next.doctorNotes);
      if (nextNotes !== prevNotes) {
        return {
          ok: false,
          code: ERROR_CODES.FORBIDDEN,
          message:
            'Coordinators cannot modify or remove clinical notes on doctor- or admin-required milestones',
          status: 403,
        };
      }
    }

    for (let i = 0; i < validatedSteps.length; i += 1) {
      if (matchedIncomingIndices.has(i)) continue;
      const step = validatedSteps[i];
      if (step.requiredRole === 'DOCTOR' || step.requiredRole === 'ADMIN') {
        if (step.status === 'COMPLETED') {
          return {
            ok: false,
            code: ERROR_CODES.FORBIDDEN,
            message: 'Only the treating doctor or admin can sign off a doctor-required milestone',
            status: 403,
          };
        }
        if (normalizeNotes(step.doctorNotes) !== null) {
          return {
            ok: false,
            code: ERROR_CODES.FORBIDDEN,
            message:
              'Coordinators cannot author clinical notes on doctor- or admin-required milestones',
            status: 403,
          };
        }
      }
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.clinicalStep.deleteMany({
      where: { caseId: params.caseId },
    });

    for (const step of validatedSteps) {
      await tx.clinicalStep.create({
        data: {
          caseId: params.caseId,
          stageName: step.stageName,
          stageOrder: step.stageOrder,
          stepOrder: step.stepOrder,
          title: step.title,
          category: step.category,
          status: step.status,
          decisionBranch: step.decisionBranch ?? null,
          doctorNotes: step.doctorNotes ?? null,
          actionType: step.actionType ?? null,
          requiredRole: step.requiredRole ?? null,
          actionUrl: step.actionUrl ?? null,
          scheduledDate: step.scheduledDate ? new Date(step.scheduledDate) : null,
          timeSlot: step.timeSlot ?? null,
          completedAt:
            step.status === 'COMPLETED'
              ? step.completedAt
                ? new Date(step.completedAt)
                : new Date()
              : null,
        },
      });
    }

    if (validatedCaseStatus) {
      await tx.case.update({
        where: { id: params.caseId },
        data: { status: validatedCaseStatus as CaseStatus },
      });
    }
  });

  await createAuditLog({
    actorId: params.actor.userId,
    action: AUDIT_ACTIONS.CONFIGURE_PATHWAY,
    entityType: 'Case',
    entityId: params.caseId,
    oldValue: {
      stepCount: auth.targetCase.clinicalSteps.length,
      status: auth.targetCase.status,
    },
    newValue: {
      stepCount: validatedSteps.length,
      caseStatus: validatedCaseStatus ?? auth.targetCase.status,
      ...(validatedOverrideReason ? { overrideReason: validatedOverrideReason } : {}),
    },
    ipAddress: params.actor.ipAddress,
  });

  const updatedCase = await fetchClinicalCase(params.caseId);
  const formattedCase = updatedCase
    ? {
        ...updatedCase,
        patient: updatedCase.patient
          ? formatPatientForViewer(updatedCase.patient, { maskPassport: true })
          : updatedCase.patient,
        ...(updatedCase.travelLogistics !== undefined
          ? {
              travelLogistics: formatTravelLogisticsForViewer(
                updatedCase.travelLogistics,
                { maskPassport: true }
              ),
            }
          : {}),
      }
    : null;

  return { ok: true, data: { case: formattedCase } };
}

/**
 * Update a single clinical pathway step without replacing sibling steps,
 * enforcing role boundaries between treating DOCTOR and assigned MANAGER.
 */
export async function updateSinglePathwayStep(
  params: UpdateStepParams
): Promise<ServiceResult<{ step: unknown }>> {
  if (!['ADMIN', 'MANAGER', 'DOCTOR'].includes(params.actor.role)) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only clinical staff or admins can update pathway milestones',
      status: 403,
    };
  }

  const auth = await authorizeCaseClinicalAccess(params.caseId, params.actor);
  if (!auth.ok) return auth;

  if (auth.targetCase.status === 'CLOSED') {
    return {
      ok: false,
      code: ERROR_CODES.CASE_ALREADY_CLOSED,
      message: 'Cannot update pathway steps on a closed case',
      status: 400,
    };
  }

  const parsed = updateStepSchema.safeParse({
    stepId: params.stepId,
    status: params.status,
    decisionBranch: params.decisionBranch,
    doctorNotes: params.doctorNotes,
    scheduledDate: params.scheduledDate,
    timeSlot: params.timeSlot,
  });
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid step update payload',
      status: 400,
    };
  }

  const step = await prisma.clinicalStep.findUnique({
    where: { id: parsed.data.stepId },
  });
  if (!step || step.caseId !== params.caseId) {
    return {
      ok: false,
      code: ERROR_CODES.NOT_FOUND,
      message: 'Clinical pathway step not found for this case',
      status: 404,
    };
  }

  if (
    params.actor.role === 'MANAGER' &&
    (step.requiredRole === 'DOCTOR' || step.requiredRole === 'ADMIN')
  ) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message:
        step.requiredRole === 'ADMIN'
          ? 'Only administrators can sign off an admin-required milestone'
          : 'Only the treating doctor or admin can sign off a doctor-required milestone',
      status: 403,
    };
  }

  if (params.actor.role === 'DOCTOR' && step.requiredRole && step.requiredRole !== 'DOCTOR') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: `Doctors cannot sign off milestones assigned to ${step.requiredRole}`,
      status: 403,
    };
  }

  const updateData: {
    status?: string;
    completedAt?: Date | null;
    decisionBranch?: string | null;
    doctorNotes?: string | null;
    scheduledDate?: Date | null;
    timeSlot?: string | null;
  } = {};

  if (parsed.data.status !== undefined) {
    updateData.status = parsed.data.status;
    updateData.completedAt = parsed.data.status === 'COMPLETED' ? new Date() : null;
  }
  if (parsed.data.decisionBranch !== undefined) {
    updateData.decisionBranch = parsed.data.decisionBranch;
  }
  if (parsed.data.doctorNotes !== undefined) {
    updateData.doctorNotes = parsed.data.doctorNotes;
  }
  if (parsed.data.scheduledDate !== undefined) {
    updateData.scheduledDate = parsed.data.scheduledDate ? new Date(parsed.data.scheduledDate) : null;
  }
  if (parsed.data.timeSlot !== undefined) {
    updateData.timeSlot = parsed.data.timeSlot;
  }

  const updatedStep = await prisma.clinicalStep.update({
    where: { id: step.id },
    data: updateData,
  });

  await createAuditLog({
    actorId: params.actor.userId,
    action: AUDIT_ACTIONS.UPDATE_PATHWAY_STEP,
    entityType: 'ClinicalStep',
    entityId: step.id,
    oldValue: {
      status: step.status,
      decisionBranch: step.decisionBranch,
      doctorNotes: step.doctorNotes,
    },
    newValue: {
      status: updatedStep.status,
      decisionBranch: updatedStep.decisionBranch,
      doctorNotes: updatedStep.doctorNotes,
    },
    ipAddress: params.actor.ipAddress,
  });

  return { ok: true, data: { step: updatedStep } };
}
