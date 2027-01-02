/**
 * Afzal Healthcare — Unified MVT Case Lifecycle & Stage-Gate Service
 * Re-exports client-safe lifecycle schemas & pure helpers alongside server-side case lifecycle orchestration.
 */

import type { CaseStatus, Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { encrypt } from '@/lib/auth/crypto';
import {
  computeSha256,
  generateTreatmentPlanConsentStatement,
  generateVerificationCode,
} from '@/lib/legal/crypto-proof';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { ERROR_CODES } from '@/lib/api/errors';
import {
  FOLLOW_UP_MILESTONE_LABELS,
  NOTIFICATION_TRIGGERS,
  isClinicalDocumentCategory,
} from '@/lib/constants';
import {
  syncTravelLogisticsToTransferBooking,
  type ActiveHotelBookingRef,
} from '@/lib/services/transfer-sync.service';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  formatPatientForViewer,
  formatTravelLogisticsForViewer,
  maskPassportNumber,
  sanitizeCaseForDoctor,
  sanitizeTravelLogisticsForDoctor,
  sanitizeTreatmentPlanForDoctor,
} from '@/lib/services/phi.service';
import {
  authorizeCaseClinicalAccess,
  type ClinicalCaseRecord,
  type ServiceResult,
} from '@/lib/services/clinical-pathway.service';
import {
  medicalAttendantSchema,
  treatmentPlanSchema,
  travelLogisticsSchema,
  fitToFlyChecklistSchema,
  followUpMilestoneSchema,
  assignClinicalTeamMutationSchema,
  publishTreatmentPlanMutationSchema,
  acceptTreatmentPlanMutationSchema,
  rejectTreatmentPlanMutationSchema,
  updateTravelLogisticsMutationSchema,
  recordFormCMutationSchema,
  submitFollowUpMutationSchema,
  lifecycleMutationSchema,
  CLEAN_PRESET_TEMPLATES,
  buildPathwayStepsForCarePath,
  buildStandardMvtPathwaySteps,
  validateCaseStatusTransition,
  computeFormCSlaStatus,
  validateFitToFlySafetyChecklist,
  canShowRoadmapCertificateDownload,
  derivePatientNextActions,
  resolveDoctorTravelDecision,
  type MedicalAttendantRecord,
  type TreatmentPlanPayload,
  type TravelLogisticsPayload,
  type FitToFlyChecklistPayload,
  type FollowUpMilestone,
  type LifecycleMutationInput,
  type PresetStageStep,
  type PathwayPresetTemplate,
  type ValidateCaseStatusTransitionParams,
  type FormCSlaStatus,
  type PatientDocumentSummary,
  type PatientNextActionContext,
  type PatientNextActionKey,
  type PatientNextActionItem,
} from '@/lib/validation/lifecycle-schemas';

export {
  medicalAttendantSchema,
  treatmentPlanSchema,
  travelLogisticsSchema,
  fitToFlyChecklistSchema,
  followUpMilestoneSchema,
  assignClinicalTeamMutationSchema,
  publishTreatmentPlanMutationSchema,
  acceptTreatmentPlanMutationSchema,
  rejectTreatmentPlanMutationSchema,
  updateTravelLogisticsMutationSchema,
  recordFormCMutationSchema,
  submitFollowUpMutationSchema,
  lifecycleMutationSchema,
  CLEAN_PRESET_TEMPLATES,
  buildPathwayStepsForCarePath,
  buildStandardMvtPathwaySteps,
  validateCaseStatusTransition,
  computeFormCSlaStatus,
  validateFitToFlySafetyChecklist,
  canShowRoadmapCertificateDownload,
  derivePatientNextActions,
  formatTravelLogisticsForViewer,
  type MedicalAttendantRecord,
  type TreatmentPlanPayload,
  type TravelLogisticsPayload,
  type FitToFlyChecklistPayload,
  type FollowUpMilestone,
  type LifecycleMutationInput,
  type PresetStageStep,
  type PathwayPresetTemplate,
  type ValidateCaseStatusTransitionParams,
  type FormCSlaStatus,
  type PatientDocumentSummary,
  type PatientNextActionContext,
  type PatientNextActionKey,
  type PatientNextActionItem,
};

export interface LifecycleActor {
  userId: string;
  role: string;
  ipAddress?: string;
}

export interface CaseLifecycleSnapshot {
  case: unknown;
  hospital: unknown | null;
  primaryDoctor: unknown | null;
  treatmentPlan: TreatmentPlanPayload | Partial<TreatmentPlanPayload> | null;
  travelLogistics: TravelLogisticsPayload | Partial<TravelLogisticsPayload> | null;
  postReturnFollowUps: FollowUpMilestone[];
  formCSlaStatus?: FormCSlaStatus;
  arrivalTransferStatus?: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | null;
  unpaidBillCount: number;
  unpaidInvoicesCount: number;
  documents: unknown[];
  medicalBills: unknown[];
  hotelBookings: unknown[];
  hospitalQuotes?: unknown[];
  availableHospitals?: unknown[];
  availableDoctors?: unknown[];
  verificationCode?: string | null;
  verificationUrl?: string | null;
  hasDischargeSummary?: boolean;
  hasInpatientHistory?: boolean;
  isTransplantCase?: boolean;
  hasApprovedThota?: boolean;
  nextActions: PatientNextActionItem[];
}

const HEX_SEGMENT_RE = /^[0-9a-fA-F]+$/;

class TreatmentPlanAlreadyAcceptedError extends Error {
  constructor() {
    super('Treatment plan has already been accepted');
    this.name = 'TreatmentPlanAlreadyAcceptedError';
  }
}

class TreatmentPlanUnavailableError extends Error {
  constructor(message = 'Treatment plan must be published with a positive cost estimate before acceptance') {
    super(message);
    this.name = 'TreatmentPlanUnavailableError';
  }
}

class TreatmentPlanRevisionConflictError extends Error {
  constructor() {
    super('Treatment plan was revised; please review the latest version before accepting');
    this.name = 'TreatmentPlanRevisionConflictError';
  }
}

class ClosedCaseError extends Error {
  constructor() {
    super('Cannot accept treatment plan on a closed case');
    this.name = 'ClosedCaseError';
  }
}

class CaseNotFoundError extends Error {
  constructor() {
    super('Case not found');
    this.name = 'CaseNotFoundError';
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

async function runInTransaction<T>(fn: (tx: typeof prisma) => Promise<T>): Promise<T> {
  if (typeof prisma.$transaction === 'function') {
    let callbackInvoked = false;
    const result = await prisma.$transaction(async (tx) => {
      callbackInvoked = true;
      return fn(tx as unknown as typeof prisma);
    });
    if (callbackInvoked) {
      return result;
    }
  }
  return fn(prisma);
}

function isEncryptedCiphertext(val: string): boolean {
  const parts = val.split(':');
  if (parts.length !== 3) return false;
  const [ivHex, authTagHex, cipherHex] = parts;
  return (
    ivHex.length === 24 &&
    authTagHex.length === 32 &&
    HEX_SEGMENT_RE.test(ivHex) &&
    HEX_SEGMENT_RE.test(authTagHex) &&
    cipherHex.length > 0 &&
    HEX_SEGMENT_RE.test(cipherHex)
  );
}

function isMaskedPassportValue(val: string): boolean {
  const trimmed = val.trim();
  return trimmed === '—' || /^\*+[A-Za-z0-9]{0,4}$/.test(trimmed);
}

function parseStoredTreatmentPlan(raw: unknown): TreatmentPlanPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw as TreatmentPlanPayload;
}

function parseStoredTravelLogistics(raw: unknown): TravelLogisticsPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw as TravelLogisticsPayload;
}

function parseStoredFollowUps(raw: unknown): FollowUpMilestone[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is FollowUpMilestone =>
      Boolean(entry) && typeof entry === 'object' && 'milestone' in entry
  );
}

function buildDefaultFollowUpMilestones(anchorDate: Date = new Date()): FollowUpMilestone[] {
  const dayMs = 24 * 60 * 60 * 1000;
  return [
    {
      milestone: 'DAY_7',
      dueAt: new Date(anchorDate.getTime() + 7 * dayMs).toISOString(),
      status: 'PENDING',
    },
    {
      milestone: 'DAY_30',
      dueAt: new Date(anchorDate.getTime() + 30 * dayMs).toISOString(),
      status: 'PENDING',
    },
    {
      milestone: 'DAY_90',
      dueAt: new Date(anchorDate.getTime() + 90 * dayMs).toISOString(),
      status: 'PENDING',
    },
  ];
}

async function resolveFreshClinicalSteps(
  caseId: string,
  fallbackSteps: unknown[]
): Promise<unknown[]> {
  if (prisma.clinicalStep?.findMany) {
    const queried = await prisma.clinicalStep.findMany({
      where: { caseId },
      orderBy: [
        { stageOrder: 'asc' },
        { stepOrder: 'asc' },
        { createdAt: 'asc' },
      ],
    });
    if (Array.isArray(queried)) {
      return queried;
    }
  }
  return fallbackSteps;
}

async function fetchCaseSupportingContext(
  caseId: string,
  patientId: string,
  actorRole?: string
): Promise<{
  documents: Array<PatientDocumentSummary & Record<string, unknown>>;
  unpaidBillCount: number;
  unpaidInvoicesCount: number;
  medicalBills: unknown[];
  hotelBookings: unknown[];
  hospitalQuotes?: unknown[];
}> {
  const isDoctor = actorRole === 'DOCTOR';
  const canViewQuotes = actorRole === 'ADMIN' || actorRole === 'MANAGER';
  const [documents, unpaidBillCount, unpaidInvoicesCount, medicalBills, hotelBookings, hospitalQuotes] = await Promise.all([
    prisma.document?.findMany
      ? prisma.document.findMany({
          where: { patientId },
          orderBy: { createdAt: 'desc' },
        })
      : Promise.resolve([]),
    !isDoctor && prisma.medicalBill?.count
      ? prisma.medicalBill.count({
          where: {
            caseId,
            status: { notIn: ['PAID', 'CANCELLED'] },
          },
        })
      : Promise.resolve(0),
    !isDoctor && prisma.invoice?.count
      ? prisma.invoice.count({
          where: {
            caseId,
            status: { notIn: ['DRAFT', 'PAID', 'CANCELLED', 'REFUNDED'] },
          },
        })
      : Promise.resolve(0),
    !isDoctor && prisma.medicalBill?.findMany
      ? prisma.medicalBill.findMany({
          where: { caseId },
          include: {
            hospital: { select: { id: true, name: true, city: true } },
            items: true,
          },
          orderBy: { createdAt: 'desc' },
        })
      : Promise.resolve([]),
    !isDoctor && prisma.hotelBooking?.findMany
      ? prisma.hotelBooking.findMany({
          where: {
            OR: [{ caseId }, { patientId }],
          },
          select: {
            id: true,
            caseId: true,
            bookingNo: true,
            checkInDate: true,
            checkOutDate: true,
            roomType: true,
            numGuests: true,
            numNights: true,
            totalAmountUsd: true,
            status: true,
            specialRequests: true,
            createdAt: true,
            hotel: {
              select: {
                id: true,
                name: true,
                city: true,
                distanceKm: true,
                starRating: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        })
      : Promise.resolve([]),
    canViewQuotes && prisma.hospitalQuote?.findMany
      ? prisma.hospitalQuote.findMany({
          where: { caseId },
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
            hospital: { select: { id: true, name: true, city: true } },
            doctor: {
              select: {
                id: true,
                fullName: true,
                specialisation: { select: { name: true } },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        })
      : Promise.resolve(undefined),
  ]);

  const rawDocs = Array.isArray(documents)
    ? (documents as unknown as Array<PatientDocumentSummary & Record<string, unknown>>)
    : [];
  const scopedDocuments = isDoctor
    ? rawDocs.filter((d) => isClinicalDocumentCategory(d.category))
    : rawDocs;

  return {
    documents: scopedDocuments,
    unpaidBillCount: !isDoctor && typeof unpaidBillCount === 'number' ? unpaidBillCount : 0,
    unpaidInvoicesCount:
      !isDoctor && typeof unpaidInvoicesCount === 'number' ? unpaidInvoicesCount : 0,
    medicalBills: !isDoctor && Array.isArray(medicalBills) ? medicalBills : [],
    hotelBookings: !isDoctor && Array.isArray(hotelBookings) ? hotelBookings : [],
    ...(canViewQuotes ? { hospitalQuotes: Array.isArray(hospitalQuotes) ? hospitalQuotes : [] } : {}),
  };
}

async function fetchStaffClinicalDirectory(): Promise<{
  availableHospitals: unknown[];
  availableDoctors: unknown[];
}> {
  const [hospitals, doctors] = await Promise.all([
    prisma.hospital?.findMany
      ? prisma.hospital.findMany({
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            city: true,
            accreditation: true,
          },
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
    prisma.doctor?.findMany
      ? prisma.doctor.findMany({
          where: { isActive: true },
          select: {
            id: true,
            fullName: true,
            hospitalId: true,
            qualification: true,
            specialisation: { select: { id: true, name: true } },
          },
          orderBy: { fullName: 'asc' },
        })
      : Promise.resolve([]),
  ]);

  return {
    availableHospitals: Array.isArray(hospitals) ? hospitals : [],
    availableDoctors: Array.isArray(doctors) ? doctors : [],
  };
}

async function buildLifecycleSnapshotFromCase(
  targetCase: ClinicalCaseRecord,
  overrides?: {
    actorRole?: string;
    status?: string;
    carePathType?: string;
    hospitalId?: string | null;
    primaryDoctorId?: string | null;
    notes?: string | null;
    hospital?: unknown | null;
    primaryDoctor?: unknown | null;
    clinicalSteps?: unknown[];
    treatmentPlan?: TreatmentPlanPayload | null;
    rawTravelLogistics?: TravelLogisticsPayload | null;
    postReturnFollowUps?: FollowUpMilestone[];
    passportExpiry?: Date | null;
    availableHospitals?: unknown[];
    availableDoctors?: unknown[];
    verificationCode?: string | null;
    verificationUrl?: string | null;
  }
): Promise<CaseLifecycleSnapshot> {
  const isDoctorViewer = overrides?.actorRole === 'DOCTOR';
  const canViewQuotes =
    overrides?.actorRole === 'ADMIN' || overrides?.actorRole === 'MANAGER';
  const {
    documents,
    unpaidBillCount,
    unpaidInvoicesCount,
    medicalBills,
    hotelBookings,
    hospitalQuotes,
  } = await fetchCaseSupportingContext(targetCase.id, targetCase.patientId, overrides?.actorRole);

  const effectiveStatus = overrides?.status ?? targetCase.status;
  const effectiveCarePathType =
    overrides?.carePathType ??
    (targetCase as { carePathType?: string | null }).carePathType ??
    null;
  const effectiveHospital =
    overrides?.hospital !== undefined ? overrides.hospital : (targetCase.hospital ?? null);
  const effectivePrimaryDoctor =
    overrides?.primaryDoctor !== undefined
      ? overrides.primaryDoctor
      : (targetCase.primaryDoctor ?? null);
  const effectiveClinicalSteps =
    overrides?.clinicalSteps !== undefined
      ? overrides.clinicalSteps
      : targetCase.clinicalSteps;
  const effectiveTreatmentPlan =
    overrides?.treatmentPlan !== undefined
      ? overrides.treatmentPlan
      : parseStoredTreatmentPlan(targetCase.treatmentPlan);
  const rawLogistics =
    overrides?.rawTravelLogistics !== undefined
      ? overrides.rawTravelLogistics
      : parseStoredTravelLogistics(targetCase.travelLogistics);
  const viewerTravelLogistics = isDoctorViewer
    ? sanitizeTravelLogisticsForDoctor(rawLogistics)
    : formatTravelLogisticsForViewer(rawLogistics, {
        maskPassport: true,
      });
  const viewerTreatmentPlan = isDoctorViewer
    ? sanitizeTreatmentPlanForDoctor(
        effectiveTreatmentPlan as unknown as Record<string, unknown> | null
      )
    : effectiveTreatmentPlan;
  const effectiveFollowUps =
    overrides?.postReturnFollowUps !== undefined
      ? overrides.postReturnFollowUps
      : parseStoredFollowUps(targetCase.postReturnFollowUps);
  const effectivePassportExpiry =
    overrides?.passportExpiry !== undefined
      ? overrides.passportExpiry
      : targetCase.patient.passportExpiry;

  const formCSlaStatus = isDoctorViewer
    ? undefined
    : computeFormCSlaStatus(
        rawLogistics?.arrivalAt ?? null,
        rawLogistics?.formCSubmittedAt ?? null
      );

  const nextActions = isDoctorViewer
    ? []
    : derivePatientNextActions({
        caseStatus: effectiveStatus,
        carePathType: effectiveCarePathType,
        documents,
        treatmentPlan: effectiveTreatmentPlan,
        travelLogistics: formatTravelLogisticsForViewer(rawLogistics, { maskPassport: true }),
        unpaidBillCount,
        unpaidInvoicesCount,
        postReturnFollowUps: effectiveFollowUps,
        passportExpiry: effectivePassportExpiry,
      });

  const formattedPatient = formatPatientForViewer(
    {
      ...targetCase.patient,
      passportExpiry: effectivePassportExpiry,
    },
    { maskPassport: true }
  );

  const rawFormattedCase = {
    ...targetCase,
    status: effectiveStatus,
    ...(effectiveCarePathType !== null ? { carePathType: effectiveCarePathType } : {}),
    ...(overrides?.hospitalId !== undefined ? { hospitalId: overrides.hospitalId } : {}),
    ...(overrides?.primaryDoctorId !== undefined
      ? { primaryDoctorId: overrides.primaryDoctorId }
      : {}),
    ...(overrides?.notes !== undefined ? { notes: overrides.notes } : {}),
    patient: formattedPatient,
    hospital: effectiveHospital,
    primaryDoctor: effectivePrimaryDoctor,
    clinicalSteps: effectiveClinicalSteps,
    treatmentPlan: viewerTreatmentPlan,
    travelLogistics: viewerTravelLogistics,
    postReturnFollowUps: effectiveFollowUps,
  };

  const effectiveNotes = overrides?.notes !== undefined ? overrides.notes : targetCase.notes;
  const [dischargeSummaryCount, transplantCompliance, activeArrivalTransfer] = await Promise.all([
    prisma.dischargeSummary?.count
      ? prisma.dischargeSummary.count({ where: { caseId: targetCase.id } })
      : Promise.resolve(0),
    prisma.transplantCompliance?.findUnique
      ? prisma.transplantCompliance.findUnique({
          where: { caseId: targetCase.id },
          select: { approvalStatus: true },
        })
      : Promise.resolve(null),
    !isDoctorViewer && prisma.transferBooking?.findFirst
      ? prisma.transferBooking.findFirst({
          where: {
            caseId: targetCase.id,
            transferType: 'AIRPORT_PICKUP',
            status: { in: ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED'] },
          },
          orderBy: { scheduledAt: 'desc' },
          select: { status: true },
        })
      : Promise.resolve(null),
  ]);
  const arrivalTransferStatus =
    (activeArrivalTransfer?.status as 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | undefined) ?? null;
  const hasDischargeDoc = documents.some((d) => d.category === 'DISCHARGE_SUMMARY');
  const hasDischargeSummary =
    (typeof dischargeSummaryCount === 'number' && dischargeSummaryCount > 0) || hasDischargeDoc;
  const hasInpatientStepCompleted = Array.isArray(effectiveClinicalSteps)
    ? effectiveClinicalSteps.some((step) => {
        const s = step as { category?: string; status?: string };
        return (
          (s.category === 'TREATMENT' || s.category === 'POST_OP' || s.category === 'DISCHARGE') &&
          s.status === 'COMPLETED'
        );
      })
    : false;
  const hasInpatientHistory = hasDischargeSummary || hasInpatientStepCompleted;
  const specialtyText = [
    (effectivePrimaryDoctor as { specialisation?: { name?: string | null } | null } | null)
      ?.specialisation?.name,
    effectiveTreatmentPlan?.specialty,
    effectiveTreatmentPlan?.procedureName,
    effectiveNotes,
  ]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .join(' ');
  const isTransplantCase =
    Boolean(transplantCompliance) || /\btransplant\b/i.test(specialtyText);
  const hasApprovedThota =
    transplantCompliance?.approvalStatus === 'APPROVED_NOC_ISSUED';

  const formattedCase = isDoctorViewer
    ? sanitizeCaseForDoctor(rawFormattedCase as unknown as Record<string, unknown>)
    : rawFormattedCase;

  return {
    case: formattedCase,
    hospital: effectiveHospital,
    primaryDoctor: effectivePrimaryDoctor,
    treatmentPlan: viewerTreatmentPlan as TreatmentPlanPayload | Partial<TreatmentPlanPayload> | null,
    travelLogistics: viewerTravelLogistics,
    postReturnFollowUps: effectiveFollowUps,
    ...(formCSlaStatus !== undefined ? { formCSlaStatus } : {}),
    ...(arrivalTransferStatus !== undefined ? { arrivalTransferStatus } : {}),
    unpaidBillCount,
    unpaidInvoicesCount,
    documents,
    medicalBills,
    hotelBookings,
    ...(canViewQuotes && hospitalQuotes !== undefined ? { hospitalQuotes } : {}),
    ...(overrides?.availableHospitals !== undefined
      ? { availableHospitals: overrides.availableHospitals }
      : {}),
    ...(overrides?.availableDoctors !== undefined
      ? { availableDoctors: overrides.availableDoctors }
      : {}),
    ...(overrides?.verificationCode !== undefined
      ? { verificationCode: overrides.verificationCode }
      : {}),
    ...(overrides?.verificationUrl !== undefined
      ? { verificationUrl: overrides.verificationUrl }
      : {}),
    hasDischargeSummary,
    hasInpatientHistory,
    isTransplantCase,
    hasApprovedThota,
    nextActions,
  };
}

async function dispatchLifecycleNotifications(
  notifications: Array<{
    userId: string;
    channel: 'IN_APP';
    title: string;
    body: string;
    triggerEvent: string;
  }>
): Promise<void> {
  if (notifications.length === 0) return;
  try {
    if (prisma.notification?.createMany) {
      await prisma.notification.createMany({ data: notifications });
    }
  } catch (err) {
    console.error('[CaseLifecycle] Notification dispatch failed:', err);
  }
}

/**
 * Retrieve the unified MVT lifecycle snapshot for an authorized viewer (patient & attendant passports masked).
 */
export async function getCaseLifecycle(
  caseId: string,
  actor: LifecycleActor
): Promise<ServiceResult<CaseLifecycleSnapshot>> {
  const access = await authorizeCaseClinicalAccess(caseId, actor);
  if (!access.ok) return access;

  const staffDir =
    actor.role === 'MANAGER' || actor.role === 'ADMIN'
      ? await fetchStaffClinicalDirectory()
      : undefined;

  const snapshot = await buildLifecycleSnapshotFromCase(access.targetCase, {
    actorRole: actor.role,
    ...(staffDir ?? {}),
  });
  return { ok: true, data: snapshot };
}

/**
 * Stage 1 -> Stage 2: Assign partner Hospital & Primary Attending Specialist (`MANAGER` | `ADMIN`).
 */
export async function assignCaseClinicalTeam(params: {
  caseId: string;
  payload: unknown;
  actor: LifecycleActor;
}): Promise<ServiceResult<CaseLifecycleSnapshot>> {
  if (params.actor.role !== 'MANAGER' && params.actor.role !== 'ADMIN') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only case coordinators or administrators can assign the clinical team',
      status: 403,
    };
  }

  const parsed = assignClinicalTeamMutationSchema.safeParse(params.payload);
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid clinical team assignment payload',
      status: 400,
    };
  }

  const access = await authorizeCaseClinicalAccess(params.caseId, params.actor);
  if (!access.ok) return access;

  if (access.targetCase.status === 'CLOSED') {
    return {
      ok: false,
      code: ERROR_CODES.CASE_ALREADY_CLOSED,
      message: 'Cannot modify clinical team on a closed case',
      status: 400,
    };
  }

  const [hospital, doctor] = await Promise.all([
    prisma.hospital.findUnique({ where: { id: parsed.data.hospitalId } }),
    prisma.doctor.findUnique({
      where: { id: parsed.data.primaryDoctorId },
      include: { specialisation: { select: { id: true, name: true } } },
    }),
  ]);

  if (!hospital) {
    return {
      ok: false,
      code: ERROR_CODES.HOSPITAL_NOT_FOUND,
      message: 'Partner hospital not found',
      status: 404,
    };
  }
  if (!hospital.isActive) {
    return {
      ok: false,
      code: ERROR_CODES.HOSPITAL_INACTIVE,
      message: 'Selected partner hospital is inactive',
      status: 400,
    };
  }

  if (!doctor) {
    return {
      ok: false,
      code: ERROR_CODES.DOCTOR_NOT_FOUND,
      message: 'Primary attending specialist not found',
      status: 404,
    };
  }
  if (!doctor.isActive) {
    return {
      ok: false,
      code: ERROR_CODES.DOCTOR_INACTIVE,
      message: 'Selected attending specialist is inactive',
      status: 400,
    };
  }
  if (doctor.hospitalId && doctor.hospitalId !== hospital.id) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Selected specialist does not belong to the chosen partner hospital',
      status: 400,
    };
  }

  if (parsed.data.specialtyId && params.actor.role !== 'ADMIN') {
    const hasActiveClinicalProgress = access.targetCase.clinicalSteps.some(
      (s) =>
        s.status === 'COMPLETED' ||
        s.status === 'IN_PROGRESS' ||
        s.status === 'ACTION_REQUIRED' ||
        Boolean(s.doctorNotes && s.doctorNotes.trim().length > 0) ||
        Boolean(s.decisionBranch && s.decisionBranch.trim().length > 0)
    );
    if (hasActiveClinicalProgress) {
      return {
        ok: false,
        code: ERROR_CODES.CONFLICT,
        message:
          'Cannot replace the clinical pathway preset once any step is in progress, action required, completed, or contains clinical notes or decision branches. Administrator authorization is required.',
        status: 409,
      };
    }
  }

  const nextStatus: CaseStatus =
    access.targetCase.status === 'INQUIRY_RECEIVED'
      ? 'UNDER_REVIEW'
      : access.targetCase.status;
  const updatedNotes =
    parsed.data.notes !== undefined
      ? parsed.data.notes.trim() || null
      : access.targetCase.notes;

  await prisma.case.update({
    where: { id: params.caseId },
    data: {
      hospitalId: hospital.id,
      primaryDoctorId: doctor.id,
      status: nextStatus,
      ...(parsed.data.notes !== undefined ? { notes: updatedNotes } : {}),
    },
  });

  let fallbackSteps: unknown[] = access.targetCase.clinicalSteps;

  if (
    parsed.data.specialtyId &&
    access.targetCase.clinicalSteps.every((s) => s.status !== 'COMPLETED')
  ) {
    const presetSteps = buildStandardMvtPathwaySteps(parsed.data.specialtyId);
    const stepRows = presetSteps.map((step) => ({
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
    }));

    await prisma.$transaction(async (tx) => {
      await tx.clinicalStep.deleteMany({ where: { caseId: params.caseId } });
      await tx.clinicalStep.createMany({ data: stepRows });
    });

    fallbackSteps = stepRows;
  } else if (prisma.clinicalStep?.updateMany) {
    await prisma.clinicalStep.updateMany({
      where: {
        caseId: params.caseId,
        actionType: 'VOTE_MDT',
        status: 'PENDING',
      },
      data: { status: 'IN_PROGRESS' },
    });

    fallbackSteps = access.targetCase.clinicalSteps.map((step) =>
      step.actionType === 'VOTE_MDT' && step.status === 'PENDING'
        ? { ...step, status: 'IN_PROGRESS' }
        : step
    );
  }

  const freshClinicalSteps = await resolveFreshClinicalSteps(
    params.caseId,
    fallbackSteps
  );

  await createAuditLog({
    actorId: params.actor.userId,
    action: AUDIT_ACTIONS.UPDATE,
    entityType: 'Case',
    entityId: params.caseId,
    oldValue: {
      hospitalId: access.targetCase.hospitalId,
      primaryDoctorId: access.targetCase.primaryDoctorId,
      status: access.targetCase.status,
    },
    newValue: {
      lifecycleAction: 'ASSIGN_CLINICAL_TEAM',
      hospitalId: hospital.id,
      primaryDoctorId: doctor.id,
      status: nextStatus,
    },
    ipAddress: params.actor.ipAddress,
  });

  const doctorDisplay = formatDoctorDisplayName(doctor.fullName);
  const notifications: Array<{
    userId: string;
    channel: 'IN_APP';
    title: string;
    body: string;
    triggerEvent: string;
  }> = [];

  if (doctor.userId) {
    notifications.push({
      userId: doctor.userId,
      channel: 'IN_APP',
      title: 'Pre-Travel Clinical Review Assigned',
      body: `You have been assigned as primary specialist for ${access.targetCase.patient.user?.fullName || 'an international patient'} at ${hospital.name}.`,
      triggerEvent: 'CASE_STATUS_CHANGE',
    });
  }
  if (access.targetCase.patient.userId) {
    notifications.push({
      userId: access.targetCase.patient.userId,
      channel: 'IN_APP',
      title: 'Hospital & Attending Specialist Assigned',
      body: `${doctorDisplay} at ${hospital.name} is now reviewing your clinical case.`,
      triggerEvent: 'CASE_STATUS_CHANGE',
    });
  }
  await dispatchLifecycleNotifications(notifications);

  const snapshot = await buildLifecycleSnapshotFromCase(access.targetCase, {
    actorRole: params.actor.role,
    status: nextStatus,
    hospitalId: hospital.id,
    primaryDoctorId: doctor.id,
    notes: updatedNotes,
    clinicalSteps: freshClinicalSteps,
    hospital: {
      id: hospital.id,
      name: hospital.name,
      city: hospital.city,
      address: hospital.address,
      accreditation: hospital.accreditation,
    },
    primaryDoctor: {
      id: doctor.id,
      userId: doctor.userId,
      fullName: doctor.fullName,
      qualification: doctor.qualification,
      specialisation: doctor.specialisation ?? null,
    },
  });

  return { ok: true, data: snapshot };
}

/**
 * Stage 2: Publish Structured Treatment Plan & All-In Financial Quote (`MANAGER` | `DOCTOR` | `ADMIN`).
 */
export async function publishCaseTreatmentPlan(params: {
  caseId: string;
  payload: unknown;
  actor: LifecycleActor;
}): Promise<ServiceResult<CaseLifecycleSnapshot>> {
  if (!['MANAGER', 'DOCTOR', 'ADMIN'].includes(params.actor.role)) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only clinical staff or administrators can publish a treatment plan',
      status: 403,
    };
  }

  const parsed = publishTreatmentPlanMutationSchema.safeParse(params.payload);
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid treatment plan payload',
      status: 400,
    };
  }

  const access = await authorizeCaseClinicalAccess(params.caseId, params.actor);
  if (!access.ok) return access;

  if (access.targetCase.status === 'CLOSED') {
    return {
      ok: false,
      code: ERROR_CODES.CASE_ALREADY_CLOSED,
      message: 'Cannot publish a treatment plan on a closed case',
      status: 400,
    };
  }

  const ACTIVE_CARE_STATUSES = new Set([
    'IN_TREATMENT',
    'ICU_RECOVERY',
    'WARD_RECOVERY',
    'POST_TREATMENT',
    'OUTPATIENT_RECUPERATION',
    'FIT_TO_FLY_CLEARED',
    'REMOTE_REHAB',
  ]);
  if (ACTIVE_CARE_STATUSES.has(access.targetCase.status)) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message:
        'Cannot overwrite or reset consent on a treatment plan while the patient is already in active treatment or recovery.',
      status: 409,
    };
  }

  const isDoctorActor = params.actor.role === 'DOCTOR';
  const existingPlan = parseStoredTreatmentPlan(access.targetCase.treatmentPlan);
  const hadAcceptedConsent = Boolean(existingPlan?.consentAcceptedAt);
  if (params.actor.role === 'MANAGER') {
    const incomingOpinion = parsed.data.doctorOpinionNotes?.trim() || null;
    const existingOpinion = existingPlan?.doctorOpinionNotes?.trim() || null;
    if (incomingOpinion && incomingOpinion !== existingOpinion) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'Only the treating doctor or administrator can author specialist opinion notes',
        status: 403,
      };
    }
  }

  if (!isDoctorActor && parsed.data.estimatedCostUsd === undefined) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Estimated cost (USD) is required when publishing a commercial quote',
      status: 400,
    };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const resolvedEstimatedCost = isDoctorActor
    ? Number(existingPlan?.estimatedCostUsd ?? 0)
    : Number(parsed.data.estimatedCostUsd ?? 0);
  const resolvedDeposit = isDoctorActor
    ? (existingPlan?.depositRequiredUsd ?? null)
    : (parsed.data.depositRequiredUsd ?? null);
  const resolvedCurrency = isDoctorActor
    ? existingPlan?.currency || 'USD'
    : parsed.data.currency || 'USD';
  const resolvedOpinionNotes =
    params.actor.role === 'MANAGER'
      ? (existingPlan?.doctorOpinionNotes ?? null)
      : (parsed.data.doctorOpinionNotes ?? null);

  const resolvedTravelRec =
    parsed.data.travelRecommendation !== undefined
      ? parsed.data.travelRecommendation
      : (existingPlan?.travelRecommendation ?? null);
  const resolvedRecommendedPath =
    parsed.data.recommendedCarePath !== undefined
      ? parsed.data.recommendedCarePath
      : (existingPlan?.recommendedCarePath ?? null);

  const treatmentPlan: TreatmentPlanPayload = {
    diagnosis: parsed.data.diagnosis,
    procedureName: parsed.data.procedureName,
    specialty: parsed.data.specialty ?? null,
    hospitalLosDays: parsed.data.hospitalLosDays,
    recoveryStayDays: parsed.data.recoveryStayDays,
    estimatedCostUsd: resolvedEstimatedCost,
    depositRequiredUsd: resolvedDeposit,
    currency: resolvedCurrency,
    inclusions: parsed.data.inclusions ?? [],
    exclusions: parsed.data.exclusions ?? [],
    doctorOpinionNotes: resolvedOpinionNotes,
    travelRecommendation: resolvedTravelRec,
    recommendedCarePath: resolvedRecommendedPath,
    publishedAt: nowIso,
    publishedBy: params.actor.userId,
    consentAcceptedAt: null,
    consentAcceptedBy: null,
    signerFullName: null,
    rejectedAt: null,
    rejectedBy: null,
    rejectionReason: null,
  };

  // Resolve case stage & care track progression based on the doctor's explicit travel recommendation.
  // Revising a previously accepted plan resets consentAcceptedAt to null so consent is re-confirmed.
  const travelDecision = resolveDoctorTravelDecision({
    currentStatus: access.targetCase.status,
    currentCarePathType: access.targetCase.carePathType,
    travelRecommendation: parsed.data.travelRecommendation ?? null,
    recommendedCarePath: parsed.data.recommendedCarePath ?? null,
  });
  const nextStatus: CaseStatus = travelDecision.nextStatus as CaseStatus;
  const nextCarePathType = travelDecision.nextCarePathType;

  const needsMoreTests = parsed.data.travelRecommendation === 'NEEDS_MORE_TESTS';
  const completeMdt =
    !needsMoreTests &&
    (params.actor.role === 'DOCTOR' ||
      (params.actor.role === 'ADMIN' && Boolean(parsed.data.doctorOpinionNotes)));

  const prevCarePathType = access.targetCase.carePathType ?? 'UNDECIDED';
  const shouldRebuildStepsForTrack =
    prevCarePathType === 'UNDECIDED' &&
    nextCarePathType !== 'UNDECIDED' &&
    !access.targetCase.clinicalSteps.some(
      (s) =>
        s.status === 'COMPLETED' &&
        s.actionType !== 'UPLOAD_DOCS' &&
        s.actionType !== 'VOTE_MDT'
    );

  await runInTransaction(async (tx) => {
    await tx.case.update({
      where: { id: params.caseId },
      data: {
        treatmentPlan: treatmentPlan as unknown as Prisma.InputJsonValue,
        status: nextStatus,
        ...(nextCarePathType !== prevCarePathType
          ? { carePathType: nextCarePathType as never }
          : {}),
      },
    });

    if (
      shouldRebuildStepsForTrack &&
      tx.clinicalStep?.deleteMany &&
      tx.clinicalStep?.createMany
    ) {
      const rebuiltSteps = buildPathwayStepsForCarePath(
        nextCarePathType,
        treatmentPlan.specialty || undefined
      );
      await tx.clinicalStep.deleteMany({ where: { caseId: params.caseId } });
      await tx.clinicalStep.createMany({
        data: rebuiltSteps.map((step) => ({
          caseId: params.caseId,
          stageName: step.stageName,
          stageOrder: step.stageOrder,
          stepOrder: step.stepOrder,
          title: step.title,
          category: step.category,
          status: step.status,
          actionType: step.actionType,
          requiredRole: step.requiredRole,
        })),
      });
    }

    if (
      tx.treatmentPlan?.findFirst &&
      tx.treatmentPlan?.create &&
      tx.treatmentPlan?.update
    ) {
      const existingRelationalPlan = await tx.treatmentPlan.findFirst({
        where: { caseId: params.caseId },
        orderBy: { updatedAt: 'desc' },
      });
      const totalDays = treatmentPlan.hospitalLosDays + treatmentPlan.recoveryStayDays;
      const isPriced = Number.isFinite(resolvedEstimatedCost) && resolvedEstimatedCost > 0;
      const syncedFields = {
        title: treatmentPlan.procedureName,
        description: treatmentPlan.doctorOpinionNotes || treatmentPlan.diagnosis,
        status: isPriced ? ('SENT_TO_PATIENT' as const) : ('DRAFT' as const),
        totalEstimatedCost: resolvedEstimatedCost,
        currency: resolvedCurrency,
        estimatedDuration: `${totalDays} days`,
        estimatedHospitalStay: `${treatmentPlan.hospitalLosDays} days`,
        estimatedRecovery: `${treatmentPlan.recoveryStayDays} days`,
        patientNotes: null,
        sentAt: isPriced ? now : null,
        respondedAt: null,
      };
      if (existingRelationalPlan && existingRelationalPlan.status !== 'ACCEPTED') {
        await tx.treatmentPlan.update({
          where: { id: existingRelationalPlan.id },
          data: syncedFields,
        });
      } else {
        if (existingRelationalPlan && existingRelationalPlan.status === 'ACCEPTED') {
          await tx.treatmentPlan.update({
            where: { id: existingRelationalPlan.id },
            data: { status: 'REVISED' },
          });
        }
        await tx.treatmentPlan.create({
          data: {
            caseId: params.caseId,
            createdBy: params.actor.userId,
            ...syncedFields,
          },
        });
      }
    }

    if (tx.clinicalStep?.updateMany) {
      if (completeMdt) {
        await tx.clinicalStep.updateMany({
          where: {
            caseId: params.caseId,
            actionType: 'VOTE_MDT',
            status: { not: 'COMPLETED' },
          },
          data: {
            status: 'COMPLETED',
            completedAt: now,
            ...(parsed.data.doctorOpinionNotes
              ? { doctorNotes: parsed.data.doctorOpinionNotes }
              : {}),
          },
        });
      }

      if (needsMoreTests) {
        await tx.clinicalStep.updateMany({
          where: {
            caseId: params.caseId,
            actionType: 'UPLOAD_DOCS',
          },
          data: {
            status: 'ACTION_REQUIRED',
            completedAt: null,
          },
        });
      } else {
        await tx.clinicalStep.updateMany({
          where: {
            caseId: params.caseId,
            actionType: 'ISSUE_PROFORMA',
          },
          data: {
            status: 'ACTION_REQUIRED',
            completedAt: null,
          },
        });
      }
    }
  });

  const fallbackSteps = access.targetCase.clinicalSteps.map((step) => {
    if (completeMdt && step.actionType === 'VOTE_MDT' && step.status !== 'COMPLETED') {
      return {
        ...step,
        status: 'COMPLETED',
        completedAt: now,
        ...(parsed.data.doctorOpinionNotes
          ? { doctorNotes: parsed.data.doctorOpinionNotes }
          : {}),
      };
    }
    if (step.actionType === 'ISSUE_PROFORMA') {
      return {
        ...step,
        status: 'ACTION_REQUIRED',
        completedAt: null,
      };
    }
    return step;
  });

  const freshClinicalSteps = await resolveFreshClinicalSteps(
    params.caseId,
    fallbackSteps
  );

  await createAuditLog({
    actorId: params.actor.userId,
    action: AUDIT_ACTIONS.UPDATE,
    entityType: 'Case',
    entityId: params.caseId,
    oldValue: {
      status: access.targetCase.status,
      treatmentPlan: access.targetCase.treatmentPlan,
    },
    newValue: {
      lifecycleAction: 'PUBLISH_TREATMENT_PLAN',
      status: nextStatus,
      carePathType: nextCarePathType,
      travelRecommendation: treatmentPlan.travelRecommendation ?? null,
      recommendedCarePath: treatmentPlan.recommendedCarePath ?? null,
      diagnosis: treatmentPlan.diagnosis,
      procedureName: treatmentPlan.procedureName,
      estimatedCostUsd: treatmentPlan.estimatedCostUsd,
      currency: treatmentPlan.currency,
    },
    ipAddress: params.actor.ipAddress,
  });

  const publishNotifications: Array<{
    userId: string;
    channel: 'IN_APP';
    title: string;
    body: string;
    triggerEvent: string;
  }> = [];

  if (access.targetCase.patient.userId) {
    const patientTitle =
      parsed.data.travelRecommendation === 'INDIA_TRAVEL_REQUIRED'
        ? 'Doctor Recommends Coming to India'
        : parsed.data.travelRecommendation === 'REMOTE_ONLY'
        ? 'Doctor Completed Remote Opinion — No Travel Needed'
        : parsed.data.travelRecommendation === 'NEEDS_MORE_TESTS'
        ? 'Additional Medical Reports Requested'
        : treatmentPlan.estimatedCostUsd > 0
        ? 'Treatment Plan & Cost Estimate Ready'
        : 'Specialist Treatment Plan Ready';
    const patientBody =
      parsed.data.travelRecommendation === 'INDIA_TRAVEL_REQUIRED'
        ? `Your specialist recommends traveling to India for ${treatmentPlan.procedureName}. Your coordinator will guide you through passport, visa invitation letter, and flight pickup steps.`
        : parsed.data.travelRecommendation === 'REMOTE_ONLY'
        ? `Your specialist reviewed your case (${treatmentPlan.procedureName}) and indicated no travel to India is currently needed.`
        : parsed.data.travelRecommendation === 'NEEDS_MORE_TESTS'
        ? `Your specialist needs additional reports before finalizing a travel recommendation for ${treatmentPlan.procedureName}. Open your Document Vault to upload them.`
        : treatmentPlan.estimatedCostUsd > 0
        ? `Your hospital treatment plan (${treatmentPlan.procedureName}) and all-in quote (${treatmentPlan.currency} ${treatmentPlan.estimatedCostUsd.toLocaleString()}) are ready for your review and consent.`
        : `Your treating specialist submitted clinical recommendations (${treatmentPlan.procedureName}); your care coordinator is finalizing the cost estimate.`;

    publishNotifications.push({
      userId: access.targetCase.patient.userId,
      channel: 'IN_APP',
      title: patientTitle,
      body: patientBody,
      triggerEvent: 'CASE_STATUS_CHANGE',
    });
  }

  const managerRecipientId =
    access.targetCase.managerId || access.targetCase.patient.assignedManagerId;
  if (
    (isDoctorActor || params.actor.role === 'ADMIN') &&
    managerRecipientId &&
    (hadAcceptedConsent || parsed.data.travelRecommendation)
  ) {
    if (parsed.data.travelRecommendation === 'INDIA_TRAVEL_REQUIRED') {
      publishNotifications.push({
        userId: managerRecipientId,
        channel: 'IN_APP',
        title: 'Doctor Recommended India Travel — Proceed with Visa & Plan',
        body: `Doctor recommended India travel (${nextCarePathType.replace(/_/g, ' ')}) for ${treatmentPlan.procedureName}. Case moved to Tests & Pre-Treatment Check to begin visa, quote, and arrival logistics.`,
        triggerEvent: 'CASE_STATUS_CHANGE',
      });
    } else if (parsed.data.travelRecommendation === 'REMOTE_ONLY') {
      publishNotifications.push({
        userId: managerRecipientId,
        channel: 'IN_APP',
        title: 'Remote Opinion Only — No Travel Required',
        body: `Doctor recommended remote care only for ${treatmentPlan.procedureName}. Case set to Second Opinion track.`,
        triggerEvent: 'CASE_STATUS_CHANGE',
      });
    } else if (parsed.data.travelRecommendation === 'NEEDS_MORE_TESTS') {
      publishNotifications.push({
        userId: managerRecipientId,
        channel: 'IN_APP',
        title: 'Doctor Requested Additional Reports',
        body: `Doctor requested additional tests/reports before deciding on travel for ${treatmentPlan.procedureName}.`,
        triggerEvent: 'CASE_STATUS_CHANGE',
      });
    }
    if (hadAcceptedConsent) {
      publishNotifications.push({
        userId: managerRecipientId,
        channel: 'IN_APP',
        title: 'Accepted Treatment Plan Revised',
        body: `An already-accepted treatment plan (${treatmentPlan.procedureName}) was revised, clearing prior patient consent for re-confirmation.`,
        triggerEvent: 'CASE_STATUS_CHANGE',
      });
    }
  }

  await dispatchLifecycleNotifications(publishNotifications);

  const snapshot = await buildLifecycleSnapshotFromCase(access.targetCase, {
    actorRole: params.actor.role,
    status: nextStatus,
    carePathType: nextCarePathType,
    clinicalSteps: freshClinicalSteps,
    treatmentPlan,
  });

  return { ok: true, data: snapshot };
}

/**
 * Stage 2 -> Stage 3: Patient Accepts Informed Pre-Travel Treatment Plan & Cost Estimate (`PATIENT`).
 */
export async function acceptCaseTreatmentPlan(params: {
  caseId: string;
  payload: unknown;
  actor: LifecycleActor;
}): Promise<ServiceResult<CaseLifecycleSnapshot>> {
  if (params.actor.role !== 'PATIENT') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only the patient can provide informed consent for a treatment plan',
      status: 403,
    };
  }

  const parsed = acceptTreatmentPlanMutationSchema.safeParse(params.payload);
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid treatment plan consent payload',
      status: 400,
    };
  }

  const access = await authorizeCaseClinicalAccess(params.caseId, params.actor);
  if (!access.ok) return access;

  if (access.targetCase.status === 'CLOSED') {
    return {
      ok: false,
      code: ERROR_CODES.CASE_ALREADY_CLOSED,
      message: 'Cannot accept treatment plan on a closed case',
      status: 400,
    };
  }

  const existingPlan = parseStoredTreatmentPlan(access.targetCase.treatmentPlan);
  if (!existingPlan || !existingPlan.procedureName) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'No published treatment plan is available for acceptance on this case',
      status: 400,
    };
  }

  const hasPublishedAt = Boolean(existingPlan.publishedAt);
  const existingCost = Number(existingPlan.estimatedCostUsd ?? 0);
  const hasPositiveCost = Number.isFinite(existingCost) && existingCost > 0;
  if (!hasPublishedAt || !hasPositiveCost) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Treatment plan must be published with a positive cost estimate before acceptance',
      status: 400,
    };
  }

  if (existingPlan.consentAcceptedAt) {
    return {
      ok: false,
      code: ERROR_CODES.CONFLICT,
      message: 'Treatment plan has already been accepted',
      status: 409,
    };
  }

  const now = new Date();
  const consentAcceptedAt = now.toISOString();
  const signerFullName = parsed.data.signerFullName || null;
  const effectiveSignerName =
    signerFullName || access.targetCase.patient.user?.fullName || 'Patient';

  const preConfirmStatuses = new Set<string>([
    'INQUIRY_RECEIVED',
    'UNDER_REVIEW',
    'PRE_OP_CLEARANCE',
  ]);

  let verificationCode: string | null = null;
  let updatedPlan: TreatmentPlanPayload = {
    ...existingPlan,
    consentAcceptedAt,
    consentAcceptedBy: params.actor.userId,
    signerFullName,
    rejectedAt: null,
    rejectedBy: null,
    rejectionReason: null,
  };
  let nextStatus: CaseStatus = preConfirmStatuses.has(access.targetCase.status)
    ? 'PLAN_CONFIRMED'
    : access.targetCase.status;

  let committed = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    let attemptVerificationCode: string | null = null;
    let attemptUpdatedPlan: TreatmentPlanPayload = updatedPlan;
    let attemptNextStatus: CaseStatus = nextStatus;
    try {
      await runInTransaction(async (tx) => {
        let effectivePlan: TreatmentPlanPayload = existingPlan;
        let effectiveCaseStatus: CaseStatus = access.targetCase.status;

        if (tx !== prisma && tx.case?.findUnique) {
          if (typeof tx.$queryRaw === 'function') {
            await tx.$queryRaw`SELECT id FROM cases WHERE id = ${params.caseId} FOR UPDATE`;
          }
          const latestCase = await tx.case.findUnique({
            where: { id: params.caseId },
            select: { treatmentPlan: true, status: true },
          });
          if (!latestCase) {
            throw new CaseNotFoundError();
          }
          if (latestCase.status === 'CLOSED') {
            throw new ClosedCaseError();
          }
          const latestPlan = parseStoredTreatmentPlan(latestCase.treatmentPlan);
          if (!latestPlan || !latestPlan.procedureName) {
            throw new TreatmentPlanUnavailableError(
              'No published treatment plan is available for acceptance on this case'
            );
          }
          const latestCost = Number(latestPlan.estimatedCostUsd ?? 0);
          if (!latestPlan.publishedAt || !Number.isFinite(latestCost) || latestCost <= 0) {
            throw new TreatmentPlanUnavailableError();
          }
          if (
            latestPlan.publishedAt !== existingPlan.publishedAt ||
            latestCost !== existingCost ||
            (latestPlan.currency || 'USD') !== (existingPlan.currency || 'USD') ||
            latestPlan.procedureName !== existingPlan.procedureName
          ) {
            throw new TreatmentPlanRevisionConflictError();
          }
          if (latestPlan.consentAcceptedAt) {
            throw new TreatmentPlanAlreadyAcceptedError();
          }
          effectivePlan = latestPlan;
          effectiveCaseStatus = latestCase.status;
        }

        const effectiveCost = Number(effectivePlan.estimatedCostUsd ?? 0);
        const normalizedCurrency = (effectivePlan.currency || 'USD')
          .trim()
          .toUpperCase()
          .slice(0, 10);
        attemptUpdatedPlan = {
          ...effectivePlan,
          consentAcceptedAt,
          consentAcceptedBy: params.actor.userId,
          signerFullName,
          rejectedAt: null,
          rejectedBy: null,
          rejectionReason: null,
        };
        attemptNextStatus = preConfirmStatuses.has(effectiveCaseStatus)
          ? 'PLAN_CONFIRMED'
          : effectiveCaseStatus;

        await tx.case.update({
          where: { id: params.caseId },
          data: {
            treatmentPlan: attemptUpdatedPlan as unknown as Prisma.InputJsonValue,
            status: attemptNextStatus,
            totalEstimatedCost: effectiveCost,
            estimatedCostCurrency: normalizedCurrency,
          },
        });

        if (tx.legalConsent?.create) {
          attemptVerificationCode = generateVerificationCode('MR-PROOF');
          const statement = generateTreatmentPlanConsentStatement({
            signerFullName: effectiveSignerName,
            planTitle: attemptUpdatedPlan.procedureName,
            totalEstimatedCost: effectiveCost,
            currency: normalizedCurrency,
            hospitalName: access.targetCase.hospital?.name,
          });
          const documentHash = computeSha256({
            caseId: params.caseId,
            diagnosis: attemptUpdatedPlan.diagnosis,
            procedureName: attemptUpdatedPlan.procedureName,
            estimatedCostUsd: effectiveCost,
            currency: normalizedCurrency,
            hospitalLosDays: attemptUpdatedPlan.hospitalLosDays,
            recoveryStayDays: attemptUpdatedPlan.recoveryStayDays,
            signerFullName: effectiveSignerName,
            signedAt: consentAcceptedAt,
          });

          await tx.legalConsent.create({
            data: {
              verificationCode: attemptVerificationCode,
              consentType: 'TREATMENT_PLAN_ACCEPTANCE',
              caseId: params.caseId,
              patientId: access.targetCase.patientId,
              entityType: 'CaseTreatmentPlan',
              entityId: params.caseId,
              documentHash,
              signerFullName: effectiveSignerName,
              signerEmail: access.targetCase.patient.user?.email || '',
              signerRole: 'PATIENT',
              statement,
              metadata: {
                diagnosis: attemptUpdatedPlan.diagnosis,
                procedureName: attemptUpdatedPlan.procedureName,
                estimatedCostUsd: effectiveCost,
                currency: normalizedCurrency,
                hospitalLosDays: attemptUpdatedPlan.hospitalLosDays,
                recoveryStayDays: attemptUpdatedPlan.recoveryStayDays,
                publishedAt: effectivePlan.publishedAt ?? null,
              },
              ipAddress: params.actor.ipAddress || null,
              signedAt: now,
            },
          });
        }

        if (
          tx.treatmentPlan?.findFirst &&
          tx.treatmentPlan?.update &&
          tx.treatmentPlan?.create
        ) {
          const latestRelPlan = await tx.treatmentPlan.findFirst({
            where: { caseId: params.caseId },
            orderBy: { updatedAt: 'desc' },
          });
          if (latestRelPlan && latestRelPlan.status !== 'ACCEPTED') {
            await tx.treatmentPlan.update({
              where: { id: latestRelPlan.id },
              data: {
                status: 'ACCEPTED',
                respondedAt: now,
                patientNotes: parsed.data.patientNotes?.trim() || null,
                totalEstimatedCost: effectiveCost,
                currency: normalizedCurrency,
              },
            });
          } else if (!latestRelPlan) {
            const totalDays =
              attemptUpdatedPlan.hospitalLosDays + attemptUpdatedPlan.recoveryStayDays;
            await tx.treatmentPlan.create({
              data: {
                caseId: params.caseId,
                createdBy: effectivePlan.publishedBy || params.actor.userId,
                title: attemptUpdatedPlan.procedureName,
                description:
                  attemptUpdatedPlan.doctorOpinionNotes || attemptUpdatedPlan.diagnosis,
                status: 'ACCEPTED',
                totalEstimatedCost: effectiveCost,
                currency: normalizedCurrency,
                estimatedDuration: `${totalDays} days`,
                estimatedHospitalStay: `${attemptUpdatedPlan.hospitalLosDays} days`,
                estimatedRecovery: `${attemptUpdatedPlan.recoveryStayDays} days`,
                patientNotes: parsed.data.patientNotes?.trim() || null,
                sentAt: effectivePlan.publishedAt
                  ? new Date(effectivePlan.publishedAt)
                  : now,
                respondedAt: now,
              },
            });
          }
        }

        if (tx.clinicalStep?.updateMany) {
          await tx.clinicalStep.updateMany({
            where: {
              caseId: params.caseId,
              actionType: 'ISSUE_PROFORMA',
              status: { not: 'COMPLETED' },
            },
            data: {
              status: 'COMPLETED',
              completedAt: now,
            },
          });
          await tx.clinicalStep.updateMany({
            where: {
              caseId: params.caseId,
              actionType: 'ISSUE_VIL',
              status: 'PENDING',
            },
            data: {
              status: 'IN_PROGRESS',
            },
          });
        }
      });

      verificationCode = attemptVerificationCode;
      updatedPlan = attemptUpdatedPlan;
      nextStatus = attemptNextStatus;
      committed = true;
      break;
    } catch (err) {
      if (err instanceof CaseNotFoundError) {
        return {
          ok: false,
          code: ERROR_CODES.CASE_NOT_FOUND,
          message: err.message,
          status: 404,
        };
      }
      if (err instanceof ClosedCaseError) {
        return {
          ok: false,
          code: ERROR_CODES.CASE_ALREADY_CLOSED,
          message: err.message,
          status: 400,
        };
      }
      if (err instanceof TreatmentPlanUnavailableError) {
        return {
          ok: false,
          code: ERROR_CODES.BAD_REQUEST,
          message: err.message,
          status: 400,
        };
      }
      if (err instanceof TreatmentPlanRevisionConflictError) {
        return {
          ok: false,
          code: ERROR_CODES.CONFLICT,
          message: err.message,
          status: 409,
        };
      }
      if (err instanceof TreatmentPlanAlreadyAcceptedError) {
        return {
          ok: false,
          code: ERROR_CODES.CONFLICT,
          message: 'Treatment plan has already been accepted',
          status: 409,
        };
      }
      if (isVerificationCodeUniqueError(err) && attempt < 4) {
        continue;
      }
      if (isVerificationCodeUniqueError(err)) {
        return {
          ok: false,
          code: ERROR_CODES.CONFLICT,
          message: 'Unable to allocate a unique consent verification code; please retry',
          status: 409,
        };
      }
      throw err;
    }
  }

  if (!committed) {
    return {
      ok: false,
      code: ERROR_CODES.CONFLICT,
      message: 'Unable to finalize treatment plan acceptance; please retry',
      status: 409,
    };
  }

  const fallbackSteps = access.targetCase.clinicalSteps.map((step) => {
    if (step.actionType === 'ISSUE_PROFORMA' && step.status !== 'COMPLETED') {
      return { ...step, status: 'COMPLETED', completedAt: now };
    }
    if (step.actionType === 'ISSUE_VIL' && step.status === 'PENDING') {
      return { ...step, status: 'IN_PROGRESS' };
    }
    return step;
  });

  const freshClinicalSteps = await resolveFreshClinicalSteps(
    params.caseId,
    fallbackSteps
  );

  await createAuditLog({
    actorId: params.actor.userId,
    action: AUDIT_ACTIONS.STATUS_CHANGE,
    entityType: 'Case',
    entityId: params.caseId,
    oldValue: {
      status: access.targetCase.status,
      consentAcceptedAt: existingPlan.consentAcceptedAt ?? null,
      signerFullName: existingPlan.signerFullName ?? null,
    },
    newValue: {
      lifecycleAction: 'ACCEPT_TREATMENT_PLAN',
      status: nextStatus,
      consentAcceptedAt,
      signerFullName,
      ...(verificationCode ? { verificationCode } : {}),
      patientNotes: parsed.data.patientNotes?.trim() || null,
    },
    ipAddress: params.actor.ipAddress,
  });

  const notifications: Array<{
    userId: string;
    channel: 'IN_APP';
    title: string;
    body: string;
    triggerEvent: string;
  }> = [];

  const patientName = access.targetCase.patient.user?.fullName || 'Patient';
  const acceptManagerId =
    access.targetCase.managerId || access.targetCase.patient.assignedManagerId;
  const isRemoteOnlyAccept =
    (access.targetCase.carePathType ?? '').toUpperCase() === 'SECOND_OPINION';
  if (acceptManagerId) {
    notifications.push({
      userId: acceptManagerId,
      channel: 'IN_APP',
      title: 'Patient Accepted Treatment Plan',
      body: isRemoteOnlyAccept
        ? `${patientName} accepted the remote second-opinion plan (${updatedPlan.procedureName}).`
        : `${patientName} accepted the treatment plan (${updatedPlan.procedureName}). Please proceed with Visa Invitation Letter (VIL) sponsorship.`,
      triggerEvent: 'CASE_STATUS_CHANGE',
    });
  }
  if (access.targetCase.primaryDoctor?.userId) {
    notifications.push({
      userId: access.targetCase.primaryDoctor.userId,
      channel: 'IN_APP',
      title: 'Pre-Travel Treatment Plan Consented',
      body: `${patientName} confirmed informed consent for ${updatedPlan.procedureName}.`,
      triggerEvent: 'CASE_STATUS_CHANGE',
    });
  }
  await dispatchLifecycleNotifications(notifications);

  const snapshot = await buildLifecycleSnapshotFromCase(access.targetCase, {
    actorRole: params.actor.role,
    status: nextStatus,
    clinicalSteps: freshClinicalSteps,
    treatmentPlan: updatedPlan,
    verificationCode,
    verificationUrl: verificationCode ? `/verify/${verificationCode}` : null,
  });

  return { ok: true, data: snapshot };
}

/**
 * Stage 2: Patient Rejects or Requests Revision on a Treatment Plan (`PATIENT`).
 */
export async function rejectCaseTreatmentPlan(params: {
  caseId: string;
  payload: unknown;
  actor: LifecycleActor;
}): Promise<ServiceResult<CaseLifecycleSnapshot>> {
  if (params.actor.role !== 'PATIENT') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only the patient can reject or request revision on a treatment plan',
      status: 403,
    };
  }

  const parsed = rejectTreatmentPlanMutationSchema.safeParse(params.payload);
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message:
        parsed.error.issues[0]?.message || 'Invalid treatment plan rejection payload',
      status: 400,
    };
  }

  const access = await authorizeCaseClinicalAccess(params.caseId, params.actor);
  if (!access.ok) return access;

  if (access.targetCase.status === 'CLOSED') {
    return {
      ok: false,
      code: ERROR_CODES.CASE_ALREADY_CLOSED,
      message: 'Cannot reject a treatment plan on a closed case',
      status: 400,
    };
  }

  const existingPlan = parseStoredTreatmentPlan(access.targetCase.treatmentPlan);
  if (!existingPlan || !existingPlan.procedureName || !existingPlan.publishedAt) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'No published treatment plan is available to reject on this case',
      status: 400,
    };
  }
  if (
    access.targetCase.status === 'IN_TREATMENT' ||
    access.targetCase.status === 'ICU_RECOVERY' ||
    access.targetCase.status === 'WARD_RECOVERY' ||
    access.targetCase.status === 'POST_TREATMENT' ||
    access.targetCase.status === 'OUTPATIENT_RECUPERATION' ||
    access.targetCase.status === 'FIT_TO_FLY_CLEARED' ||
    access.targetCase.status === 'REMOTE_REHAB'
  ) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Cannot reject a treatment plan after active treatment or recovery has begun',
      status: 409,
    };
  }

  const now = new Date();
  const rejectedAt = now.toISOString();
  const updatedPlan: TreatmentPlanPayload = {
    ...existingPlan,
    consentAcceptedAt: null,
    consentAcceptedBy: null,
    signerFullName: null,
    rejectedAt,
    rejectedBy: params.actor.userId,
    rejectionReason: parsed.data.reason,
  };

  const nextStatus: CaseStatus =
    access.targetCase.status === 'PLAN_CONFIRMED'
      ? 'UNDER_REVIEW'
      : access.targetCase.status;

  await runInTransaction(async (tx) => {
    await tx.case.update({
      where: { id: params.caseId },
      data: {
        treatmentPlan: updatedPlan as unknown as Prisma.InputJsonValue,
        status: nextStatus,
      },
    });

    if (tx.treatmentPlan?.findFirst && tx.treatmentPlan?.update) {
      const latestRelPlan = await tx.treatmentPlan.findFirst({
        where: { caseId: params.caseId },
        orderBy: { updatedAt: 'desc' },
      });
      if (latestRelPlan) {
        await tx.treatmentPlan.update({
          where: { id: latestRelPlan.id },
          data: {
            status: 'REJECTED',
            respondedAt: now,
            patientNotes: parsed.data.reason,
          },
        });
      }
    }

    if (tx.clinicalStep?.updateMany) {
      await tx.clinicalStep.updateMany({
        where: {
          caseId: params.caseId,
          actionType: 'ISSUE_PROFORMA',
        },
        data: {
          status: 'ACTION_REQUIRED',
          completedAt: null,
        },
      });
    }
  });

  const fallbackSteps = access.targetCase.clinicalSteps.map((step) =>
    step.actionType === 'ISSUE_PROFORMA'
      ? { ...step, status: 'ACTION_REQUIRED', completedAt: null }
      : step
  );
  const freshClinicalSteps = await resolveFreshClinicalSteps(
    params.caseId,
    fallbackSteps
  );

  await createAuditLog({
    actorId: params.actor.userId,
    action:
      nextStatus !== access.targetCase.status
        ? AUDIT_ACTIONS.STATUS_CHANGE
        : AUDIT_ACTIONS.UPDATE,
    entityType: 'Case',
    entityId: params.caseId,
    oldValue: {
      status: access.targetCase.status,
      consentAcceptedAt: existingPlan.consentAcceptedAt ?? null,
      rejectedAt: existingPlan.rejectedAt ?? null,
    },
    newValue: {
      lifecycleAction: 'REJECT_TREATMENT_PLAN',
      status: nextStatus,
      rejectedAt,
      rejectionReason: parsed.data.reason,
    },
    ipAddress: params.actor.ipAddress,
  });

  const notifications: Array<{
    userId: string;
    channel: 'IN_APP';
    title: string;
    body: string;
    triggerEvent: string;
  }> = [];
  const patientName = access.targetCase.patient.user?.fullName || 'Patient';
  const coordinatorId =
    access.targetCase.managerId || access.targetCase.patient.assignedManagerId;
  if (coordinatorId) {
    notifications.push({
      userId: coordinatorId,
      channel: 'IN_APP',
      title: 'Treatment Plan Revision Requested',
      body: `${patientName} requested changes to the treatment plan (${updatedPlan.procedureName}): ${parsed.data.reason}`,
      triggerEvent: 'CASE_STATUS_CHANGE',
    });
  }
  if (access.targetCase.primaryDoctor?.userId) {
    notifications.push({
      userId: access.targetCase.primaryDoctor.userId,
      channel: 'IN_APP',
      title: 'Treatment Plan Revision Requested',
      body: `${patientName} requested revisions to ${updatedPlan.procedureName}: ${parsed.data.reason}`,
      triggerEvent: 'CASE_STATUS_CHANGE',
    });
  }
  await dispatchLifecycleNotifications(notifications);

  const snapshot = await buildLifecycleSnapshotFromCase(access.targetCase, {
    actorRole: params.actor.role,
    status: nextStatus,
    clinicalSteps: freshClinicalSteps,
    treatmentPlan: updatedPlan,
  });

  return { ok: true, data: snapshot };
}

/**
 * Stage 3: Update `MED-X` Medical Attendants (encrypted at rest) & Flight/Airport Concierge Logistics
 * (`PATIENT` | `MANAGER` | `ADMIN`).
 */
export async function updateCaseTravelLogistics(params: {
  caseId: string;
  payload: unknown;
  actor: LifecycleActor;
}): Promise<ServiceResult<CaseLifecycleSnapshot>> {
  if (!['PATIENT', 'MANAGER', 'ADMIN'].includes(params.actor.role)) {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only the patient, coordinator, or admin can update travel logistics',
      status: 403,
    };
  }

  const parsed = updateTravelLogisticsMutationSchema.safeParse(params.payload);
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid travel logistics payload',
      status: 400,
    };
  }

  const access = await authorizeCaseClinicalAccess(params.caseId, params.actor);
  if (!access.ok) return access;

  if (access.targetCase.status === 'CLOSED') {
    return {
      ok: false,
      code: ERROR_CODES.CASE_ALREADY_CLOSED,
      message: 'Cannot update travel logistics on a closed case',
      status: 400,
    };
  }

  const existingLogistics = parseStoredTravelLogistics(access.targetCase.travelLogistics) ?? {};
  const existingAttendants = Array.isArray(existingLogistics.attendants)
    ? existingLogistics.attendants
    : [];

  let encryptedAttendants: MedicalAttendantRecord[] | undefined = undefined;
  if (parsed.data.attendants !== undefined) {
    encryptedAttendants = [];
    for (let i = 0; i < parsed.data.attendants.length; i += 1) {
      const incoming = parsed.data.attendants[i];
      const rawPassport = incoming.passportNo.trim();

      let storedPassport: string;
      if (rawPassport.includes(':') || isEncryptedCiphertext(rawPassport)) {
        const belongsToCurrentCase =
          isEncryptedCiphertext(rawPassport) &&
          existingAttendants.some((ex) => ex.passportNo === rawPassport);
        if (!belongsToCurrentCase) {
          return {
            ok: false,
            code: ERROR_CODES.BAD_REQUEST,
            message: 'Invalid attendant passport number',
            status: 400,
          };
        }
        storedPassport = rawPassport;
      } else if (isMaskedPassportValue(rawPassport)) {
        const matchedExisting =
          existingAttendants.find(
            (ex) =>
              ex.fullName.trim().toLowerCase() === incoming.fullName.trim().toLowerCase() &&
              maskPassportNumber(ex.passportNo) === rawPassport
          ) ||
          (existingAttendants[i] &&
          maskPassportNumber(existingAttendants[i].passportNo) === rawPassport
            ? existingAttendants[i]
            : undefined);

        if (!matchedExisting) {
          return {
            ok: false,
            code: ERROR_CODES.BAD_REQUEST,
            message:
              'Please enter the full unmasked passport number when adding or changing a MED-X attendant',
            status: 400,
          };
        }
        storedPassport = matchedExisting.passportNo;
      } else {
        storedPassport = encrypt(rawPassport);
      }

      encryptedAttendants.push({
        fullName: incoming.fullName.trim(),
        passportNo: storedPassport,
        relation: incoming.relation.trim(),
      });
    }
  }

  let updatedPassportExpiry: Date | null | undefined = undefined;
  if (parsed.data.passportExpiry !== undefined) {
    updatedPassportExpiry = parsed.data.passportExpiry
      ? new Date(parsed.data.passportExpiry)
      : null;
    if (prisma.patient?.update) {
      await prisma.patient.update({
        where: { id: access.targetCase.patientId },
        data: { passportExpiry: updatedPassportExpiry },
      });
    }
  }

  const isStaff = params.actor.role === 'MANAGER' || params.actor.role === 'ADMIN';
  const now = new Date();

  const mergedLogistics: TravelLogisticsPayload = {
    ...existingLogistics,
    ...(encryptedAttendants !== undefined ? { attendants: encryptedAttendants } : {}),
    ...(parsed.data.arrivalAirline !== undefined
      ? { arrivalAirline: parsed.data.arrivalAirline?.trim() || null }
      : {}),
    ...(parsed.data.arrivalFlightNo !== undefined
      ? { arrivalFlightNo: parsed.data.arrivalFlightNo?.trim() || null }
      : {}),
    ...(parsed.data.arrivalAt !== undefined ? { arrivalAt: parsed.data.arrivalAt } : {}),
    ...(parsed.data.arrivalAirport !== undefined
      ? { arrivalAirport: parsed.data.arrivalAirport?.trim() || null }
      : {}),
    ...(parsed.data.airportPickupRequired !== undefined
      ? { airportPickupRequired: parsed.data.airportPickupRequired }
      : {}),
    ...(isStaff && parsed.data.pickupConfirmed !== undefined
      ? { pickupConfirmed: parsed.data.pickupConfirmed }
      : {}),
    ...(isStaff && parsed.data.pickupDriverNotes !== undefined
      ? { pickupDriverNotes: parsed.data.pickupDriverNotes?.trim() || null }
      : {}),
    ...(parsed.data.pickupDestinationPreference !== undefined
      ? { pickupDestinationPreference: parsed.data.pickupDestinationPreference }
      : {}),
    ...(parsed.data.pickupUrgentRequested !== undefined
      ? { pickupUrgentRequested: parsed.data.pickupUrgentRequested }
      : {}),
    ...(parsed.data.pickupRoutingReason !== undefined
      ? { pickupRoutingReason: parsed.data.pickupRoutingReason }
      : {}),
    ...(parsed.data.pickupPreferenceNotes !== undefined
      ? { pickupPreferenceNotes: parsed.data.pickupPreferenceNotes?.trim() || null }
      : {}),
    ...(parsed.data.wheelchairSsrCode !== undefined
      ? { wheelchairSsrCode: parsed.data.wheelchairSsrCode }
      : {}),
    ...(parsed.data.dietaryPreferences !== undefined
      ? { dietaryPreferences: parsed.data.dietaryPreferences?.trim() || null }
      : {}),
    ...(parsed.data.departureAirline !== undefined
      ? { departureAirline: parsed.data.departureAirline?.trim() || null }
      : {}),
    ...(parsed.data.departureFlightNo !== undefined
      ? { departureFlightNo: parsed.data.departureFlightNo?.trim() || null }
      : {}),
    ...(parsed.data.departureAt !== undefined ? { departureAt: parsed.data.departureAt } : {}),
    ...(parsed.data.visaNumber !== undefined
      ? (() => {
          const incoming = parsed.data.visaNumber?.trim() || '';
          if (incoming && /^\*+/.test(incoming)) {
            // Never overwrite a real stored visa number with a masked placeholder (e.g. "****1234")
            return {};
          }
          return { visaNumber: incoming || null };
        })()
      : {}),
    ...(parsed.data.visaExpiryDate !== undefined
      ? { visaExpiryDate: parsed.data.visaExpiryDate }
      : {}),
    updatedAt: now.toISOString(),
  };

  const arrivalDateSync =
    parsed.data.arrivalAt !== undefined
      ? parsed.data.arrivalAt
        ? new Date(parsed.data.arrivalAt)
        : null
      : undefined;
  const departureDateSync =
    parsed.data.departureAt !== undefined
      ? parsed.data.departureAt
        ? new Date(parsed.data.departureAt)
        : null
      : undefined;

  await prisma.case.update({
    where: { id: params.caseId },
    data: {
      travelLogistics: mergedLogistics as unknown as Prisma.InputJsonValue,
      ...(arrivalDateSync !== undefined && (!arrivalDateSync || !Number.isNaN(arrivalDateSync.getTime()))
        ? { arrivalDate: arrivalDateSync }
        : {}),
      ...(departureDateSync !== undefined && (!departureDateSync || !Number.isNaN(departureDateSync.getTime()))
        ? { departureDate: departureDateSync }
        : {}),
    },
  });

  // Keep TransferBooking in sync when flight, SSR, preference, or staff pickup confirmation changes
  try {
    const activeHotelBookings: ActiveHotelBookingRef[] =
      typeof prisma.hotelBooking?.findMany === 'function'
        ? await prisma.hotelBooking.findMany({
            where: {
              caseId: params.caseId,
              status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
            },
            select: {
              id: true,
              bookingNo: true,
              status: true,
              hotel: { select: { id: true, name: true, city: true, address: true } },
            },
            orderBy: { checkInDate: 'asc' },
          })
        : [];
    await syncTravelLogisticsToTransferBooking({
      caseId: params.caseId,
      mergedLogistics,
      previousLogistics: existingLogistics,
      explicitDestinationChange:
        parsed.data.pickupDestinationPreference !== undefined ||
        parsed.data.pickupUrgentRequested !== undefined ||
        parsed.data.pickupRoutingReason !== undefined,
      actorUserId: params.actor.userId,
      isStaff,
      hospital: access.targetCase.hospital
        ? { id: access.targetCase.hospital.id, name: access.targetCase.hospital.name }
        : null,
      hotelBookings: activeHotelBookings,
      caseIsUrgent: access.targetCase.isUrgent,
    });
  } catch (syncErr) {
    console.warn('[TravelLogistics -> TransferBooking Sync Error]', syncErr);
  }

  if (prisma.clinicalStep?.updateMany) {
    if (mergedLogistics.pickupConfirmed === true) {
      await prisma.clinicalStep.updateMany({
        where: {
          caseId: params.caseId,
          actionType: 'ARRANGE_LOGISTICS',
          status: { not: 'COMPLETED' },
        },
        data: {
          status: 'COMPLETED',
          completedAt: now,
        },
      });
    } else if (mergedLogistics.arrivalFlightNo && mergedLogistics.arrivalAt) {
      await prisma.clinicalStep.updateMany({
        where: {
          caseId: params.caseId,
          actionType: 'ARRANGE_LOGISTICS',
          status: 'PENDING',
        },
        data: {
          status: 'IN_PROGRESS',
        },
      });
    }
  }

  const fallbackSteps = access.targetCase.clinicalSteps.map((step) => {
    if (step.actionType !== 'ARRANGE_LOGISTICS') return step;
    if (mergedLogistics.pickupConfirmed === true && step.status !== 'COMPLETED') {
      return { ...step, status: 'COMPLETED', completedAt: now };
    }
    if (
      mergedLogistics.arrivalFlightNo &&
      mergedLogistics.arrivalAt &&
      step.status === 'PENDING'
    ) {
      return { ...step, status: 'IN_PROGRESS' };
    }
    return step;
  });

  const freshClinicalSteps = await resolveFreshClinicalSteps(
    params.caseId,
    fallbackSteps
  );

  await createAuditLog({
    actorId: params.actor.userId,
    action: AUDIT_ACTIONS.UPDATE,
    entityType: 'Case',
    entityId: params.caseId,
    oldValue: formatTravelLogisticsForViewer(existingLogistics, { maskPassport: true }),
    newValue: {
      lifecycleAction: 'UPDATE_TRAVEL_LOGISTICS',
      travelLogistics: formatTravelLogisticsForViewer(mergedLogistics, { maskPassport: true }),
    },
    ipAddress: params.actor.ipAddress,
  });

  const notifyManagerId =
    access.targetCase.managerId ?? access.targetCase.patient?.assignedManagerId ?? null;
  const urgentOrDirect =
    mergedLogistics.pickupUrgentRequested === true ||
    mergedLogistics.pickupDestinationPreference === 'HOSPITAL_DIRECT';
  const becameUrgentOrDirect =
    (mergedLogistics.pickupUrgentRequested === true &&
      existingLogistics.pickupUrgentRequested !== true) ||
    (mergedLogistics.pickupDestinationPreference === 'HOSPITAL_DIRECT' &&
      existingLogistics.pickupDestinationPreference !== 'HOSPITAL_DIRECT');

  if (params.actor.role === 'PATIENT') {
    const notifications: Array<{
      userId: string;
      channel: 'IN_APP';
      title: string;
      body: string;
      triggerEvent: string;
    }> = [];
    const patientDisplayName = access.targetCase.patient.user?.fullName || 'Patient';
    if (notifyManagerId) {
      notifications.push({
        userId: notifyManagerId,
        channel: 'IN_APP',
        title: urgentOrDirect
          ? '[URGENT] Patient Requested Direct Hospital Pickup'
          : 'Patient Travel & Arrival Details Updated',
        body: urgentOrDirect
          ? `${patientDisplayName} requested direct hospital / doctor pickup${mergedLogistics.arrivalFlightNo ? ` (Flight ${mergedLogistics.arrivalFlightNo})` : ''}${mergedLogistics.pickupPreferenceNotes ? `: ${mergedLogistics.pickupPreferenceNotes}` : '.'}`
          : `${patientDisplayName} updated their flight itinerary and arrival details.`,
        triggerEvent: urgentOrDirect
          ? NOTIFICATION_TRIGGERS.URGENT_ARRIVAL_REQUESTED
          : NOTIFICATION_TRIGGERS.ARRIVAL_PREFERENCE_UPDATED,
      });
    }
    const doctorUserId =
      (access.targetCase.primaryDoctor as { userId?: string | null } | null)?.userId ?? null;
    if (becameUrgentOrDirect && doctorUserId && doctorUserId !== params.actor.userId) {
      notifications.push({
        userId: doctorUserId,
        channel: 'IN_APP',
        title: mergedLogistics.pickupUrgentRequested
          ? '[URGENT] Patient Requested Direct Airport-to-Doctor Review'
          : 'Patient Requested Direct Airport-to-Doctor Visit',
        body: `${patientDisplayName}${mergedLogistics.arrivalFlightNo ? ` (Flight ${mergedLogistics.arrivalFlightNo})` : ''} requested to come straight from the airport for review${mergedLogistics.pickupPreferenceNotes ? `: ${mergedLogistics.pickupPreferenceNotes}` : '.'}`,
        triggerEvent: NOTIFICATION_TRIGGERS.URGENT_ARRIVAL_REQUESTED,
      });
    }
    if (notifications.length > 0) {
      await dispatchLifecycleNotifications(notifications);
    }
  } else if (
    isStaff &&
    parsed.data.pickupConfirmed === true &&
    existingLogistics.pickupConfirmed !== true &&
    access.targetCase.patient.userId
  ) {
    await dispatchLifecycleNotifications([
      {
        userId: access.targetCase.patient.userId,
        channel: 'IN_APP',
        title: 'Airport Concierge Pickup Confirmed',
        body: `Your hospital airport transfer has been confirmed${mergedLogistics.arrivalFlightNo ? ` for flight ${mergedLogistics.arrivalFlightNo}` : ''}.`,
        triggerEvent: NOTIFICATION_TRIGGERS.CASE_STATUS_CHANGE,
      },
    ]);
  }

  const snapshot = await buildLifecycleSnapshotFromCase(access.targetCase, {
    actorRole: params.actor.role,
    clinicalSteps: freshClinicalSteps,
    rawTravelLogistics: mergedLogistics,
    ...(updatedPassportExpiry !== undefined ? { passportExpiry: updatedPassportExpiry } : {}),
  });

  return { ok: true, data: snapshot };
}

/**
 * Stage 4: Record Statutory 24-Hour Bureau of Immigration / FRRO Form C Submission (`MANAGER` | `ADMIN`).
 */
export async function recordCaseFormC(params: {
  caseId: string;
  payload: unknown;
  actor: LifecycleActor;
}): Promise<ServiceResult<CaseLifecycleSnapshot>> {
  if (params.actor.role !== 'MANAGER' && params.actor.role !== 'ADMIN') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only case coordinators or administrators can record statutory Form C filings',
      status: 403,
    };
  }

  const parsed = recordFormCMutationSchema.safeParse(params.payload);
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid Form C compliance payload',
      status: 400,
    };
  }

  const access = await authorizeCaseClinicalAccess(params.caseId, params.actor);
  if (!access.ok) return access;

  if (access.targetCase.status === 'CLOSED') {
    return {
      ok: false,
      code: ERROR_CODES.CASE_ALREADY_CLOSED,
      message: 'Cannot record Form C on a closed case',
      status: 400,
    };
  }

  const now = new Date();
  const existingLogistics = parseStoredTravelLogistics(access.targetCase.travelLogistics) ?? {};
  const submittedIso = parsed.data.formCSubmittedAt
    ? new Date(parsed.data.formCSubmittedAt).toISOString()
    : now.toISOString();

  const mergedLogistics: TravelLogisticsPayload = {
    ...existingLogistics,
    formCSubmittedAt: submittedIso,
    ...(parsed.data.frroNumber !== undefined
      ? { frroNumber: parsed.data.frroNumber || null }
      : {}),
    ...(parsed.data.visaExpiryDate !== undefined
      ? { visaExpiryDate: parsed.data.visaExpiryDate }
      : {}),
    updatedAt: now.toISOString(),
  };

  const arrivalDateSync2 = null;
  void arrivalDateSync2;
  await prisma.case.update({
    where: { id: params.caseId },
    data: {
      travelLogistics: mergedLogistics as unknown as Prisma.InputJsonValue,
    },
  });

  const trimmedFrro = parsed.data.frroNumber?.trim() || '';
  if (prisma.formCRegistration?.updateMany) {
    if (trimmedFrro) {
      await prisma.formCRegistration.updateMany({
        where: {
          caseId: params.caseId,
          status: { in: ['PENDING_SUBMISSION', 'OVERDUE', 'SUBMITTED_TO_BOI'] },
        },
        data: {
          status: 'SUBMITTED_TO_BOI',
          submittedAt: new Date(submittedIso),
          formCApplicationNumber: trimmedFrro,
          submittedBy: params.actor.userId,
        },
      });
    } else {
      await prisma.formCRegistration.updateMany({
        where: {
          caseId: params.caseId,
          formCApplicationNumber: { not: null },
          status: { in: ['PENDING_SUBMISSION', 'OVERDUE', 'SUBMITTED_TO_BOI'] },
        },
        data: {
          status: 'SUBMITTED_TO_BOI',
          submittedAt: new Date(submittedIso),
          submittedBy: params.actor.userId,
        },
      });
    }
  }

  if (prisma.clinicalStep?.updateMany) {
    await prisma.clinicalStep.updateMany({
      where: {
        caseId: params.caseId,
        actionType: 'RECORD_FORM_C',
        status: { not: 'COMPLETED' },
      },
      data: {
        status: 'COMPLETED',
        completedAt: now,
      },
    });
  }

  const fallbackSteps = access.targetCase.clinicalSteps.map((step) =>
    step.actionType === 'RECORD_FORM_C' && step.status !== 'COMPLETED'
      ? { ...step, status: 'COMPLETED', completedAt: now }
      : step
  );

  const freshClinicalSteps = await resolveFreshClinicalSteps(
    params.caseId,
    fallbackSteps
  );

  const formCSlaStatus = computeFormCSlaStatus(
    mergedLogistics.arrivalAt ?? null,
    submittedIso
  );

  await createAuditLog({
    actorId: params.actor.userId,
    action: AUDIT_ACTIONS.UPDATE,
    entityType: 'Case',
    entityId: params.caseId,
    oldValue: {
      formCSubmittedAt: existingLogistics.formCSubmittedAt ?? null,
      frroNumber: existingLogistics.frroNumber ?? null,
    },
    newValue: {
      lifecycleAction: 'RECORD_FORM_C',
      formCSubmittedAt: submittedIso,
      frroNumber: mergedLogistics.frroNumber ?? null,
      visaExpiryDate: mergedLogistics.visaExpiryDate ?? null,
      formCSlaStatus,
    },
    ipAddress: params.actor.ipAddress,
  });

  if (access.targetCase.patient.userId) {
    await dispatchLifecycleNotifications([
      {
        userId: access.targetCase.patient.userId,
        channel: 'IN_APP',
        title: 'FRRO Form C Compliance Recorded',
        body: `Your statutory arrival Form C registration${mergedLogistics.frroNumber ? ` (Ref: ${mergedLogistics.frroNumber})` : ''} has been logged.`,
        triggerEvent: 'CASE_STATUS_CHANGE',
      },
    ]);
  }

  const snapshot = await buildLifecycleSnapshotFromCase(access.targetCase, {
    actorRole: params.actor.role,
    clinicalSteps: freshClinicalSteps,
    rawTravelLogistics: mergedLogistics,
  });

  return { ok: true, data: snapshot };
}

/**
 * Stage 7: Submit or Review Post-Return Day-7 / Day-30 / Day-90 Recovery Check-Ins (`PATIENT` | `DOCTOR`).
 */
export async function submitCaseFollowUpCheckIn(params: {
  caseId: string;
  payload: unknown;
  actor: LifecycleActor;
}): Promise<ServiceResult<CaseLifecycleSnapshot>> {
  if (params.actor.role !== 'PATIENT' && params.actor.role !== 'DOCTOR') {
    return {
      ok: false,
      code: ERROR_CODES.FORBIDDEN,
      message: 'Only the patient or treating specialist can submit or review recovery follow-ups',
      status: 403,
    };
  }

  const parsed = submitFollowUpMutationSchema.safeParse(params.payload);
  if (!parsed.success) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: parsed.error.issues[0]?.message || 'Invalid follow-up check-in payload',
      status: 400,
    };
  }

  if (params.actor.role === 'PATIENT') {
    const hasPatientInput =
      parsed.data.painScore !== undefined ||
      Boolean(parsed.data.woundStatus?.trim()) ||
      Boolean(parsed.data.patientNotes?.trim());
    if (!hasPatientInput) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Please provide pain score, wound status, or recovery notes',
        status: 400,
      };
    }
  } else {
    if (!parsed.data.doctorFeedback || !parsed.data.doctorFeedback.trim()) {
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Clinical specialist feedback is required when reviewing a follow-up check-in',
        status: 400,
      };
    }
  }

  const access = await authorizeCaseClinicalAccess(params.caseId, params.actor);
  if (!access.ok) return access;

  if (access.targetCase.status === 'CLOSED') {
    return {
      ok: false,
      code: ERROR_CODES.CASE_ALREADY_CLOSED,
      message: 'Cannot submit follow-up check-ins on a closed case',
      status: 400,
    };
  }

  const existingList = parseStoredFollowUps(access.targetCase.postReturnFollowUps);
  const milestones: FollowUpMilestone[] =
    existingList.length > 0 ? [...existingList] : buildDefaultFollowUpMilestones();

  const now = new Date();
  const nowIso = now.toISOString();
  const targetIdx = milestones.findIndex((m) => m.milestone === parsed.data.milestone);
  const previousEntry: FollowUpMilestone =
    targetIdx >= 0
      ? milestones[targetIdx]
      : {
          milestone: parsed.data.milestone,
          dueAt: nowIso,
          status: 'PENDING',
        };

  const updatedEntry: FollowUpMilestone =
    params.actor.role === 'PATIENT'
      ? {
          ...previousEntry,
          status: 'SUBMITTED',
          ...(parsed.data.painScore !== undefined ? { painScore: parsed.data.painScore } : {}),
          ...(parsed.data.woundStatus !== undefined
            ? { woundStatus: parsed.data.woundStatus.trim() }
            : {}),
          ...(parsed.data.patientNotes !== undefined
            ? { patientNotes: parsed.data.patientNotes.trim() }
            : {}),
          updatedAt: nowIso,
        }
      : {
          ...previousEntry,
          status: 'REVIEWED',
          doctorFeedback: parsed.data.doctorFeedback!.trim(),
          updatedAt: nowIso,
        };

  if (targetIdx >= 0) {
    milestones[targetIdx] = updatedEntry;
  } else {
    milestones.push(updatedEntry);
  }

  const nextStatus: CaseStatus =
    params.actor.role === 'PATIENT' && access.targetCase.status === 'FIT_TO_FLY_CLEARED'
      ? 'REMOTE_REHAB'
      : access.targetCase.status;

  await prisma.case.update({
    where: { id: params.caseId },
    data: {
      postReturnFollowUps: milestones as unknown as Prisma.InputJsonValue,
      ...(nextStatus !== access.targetCase.status ? { status: nextStatus } : {}),
    },
  });

  const allReviewed =
    milestones.length >= 3 && milestones.every((m) => m.status === 'REVIEWED');

  if (prisma.clinicalStep?.updateMany) {
    await prisma.clinicalStep.updateMany({
      where: {
        caseId: params.caseId,
        actionType: 'SCHEDULE_TELE_REHAB',
        status: { not: 'COMPLETED' },
      },
      data: {
        status: allReviewed ? 'COMPLETED' : 'IN_PROGRESS',
        ...(allReviewed ? { completedAt: now } : {}),
      },
    });
  }

  const fallbackSteps = access.targetCase.clinicalSteps.map((step) =>
    step.actionType === 'SCHEDULE_TELE_REHAB' && step.status !== 'COMPLETED'
      ? {
          ...step,
          status: allReviewed ? 'COMPLETED' : 'IN_PROGRESS',
          ...(allReviewed ? { completedAt: now } : {}),
        }
      : step
  );

  const freshClinicalSteps = await resolveFreshClinicalSteps(
    params.caseId,
    fallbackSteps
  );

  await createAuditLog({
    actorId: params.actor.userId,
    action: AUDIT_ACTIONS.UPDATE,
    entityType: 'Case',
    entityId: params.caseId,
    oldValue: previousEntry,
    newValue: {
      lifecycleAction: 'SUBMIT_FOLLOW_UP',
      milestone: updatedEntry.milestone,
      status: updatedEntry.status,
      caseStatus: nextStatus,
    },
    ipAddress: params.actor.ipAddress,
  });

  const milestoneLabel =
    FOLLOW_UP_MILESTONE_LABELS[parsed.data.milestone] || parsed.data.milestone;
  if (params.actor.role === 'PATIENT') {
    const recipients: Array<{
      userId: string;
      channel: 'IN_APP';
      title: string;
      body: string;
      triggerEvent: string;
    }> = [];
    const patientName = access.targetCase.patient.user?.fullName || 'Patient';
    if (access.targetCase.primaryDoctor?.userId) {
      recipients.push({
        userId: access.targetCase.primaryDoctor.userId,
        channel: 'IN_APP',
        title: `${milestoneLabel} Submitted`,
        body: `${patientName} submitted their ${milestoneLabel} recovery update for clinical review.`,
        triggerEvent: 'CASE_STATUS_CHANGE',
      });
    }
    if (access.targetCase.managerId) {
      recipients.push({
        userId: access.targetCase.managerId,
        channel: 'IN_APP',
        title: `${milestoneLabel} Logged`,
        body: `${patientName} completed their ${milestoneLabel}.`,
        triggerEvent: 'CASE_STATUS_CHANGE',
      });
    }
    await dispatchLifecycleNotifications(recipients);
  } else if (access.targetCase.patient.userId) {
    await dispatchLifecycleNotifications([
      {
        userId: access.targetCase.patient.userId,
        channel: 'IN_APP',
        title: `Specialist Reviewed ${milestoneLabel}`,
        body: `Your treating specialist added clinical guidance to your ${milestoneLabel}.`,
        triggerEvent: 'CASE_STATUS_CHANGE',
      },
    ]);
  }

  const snapshot = await buildLifecycleSnapshotFromCase(access.targetCase, {
    actorRole: params.actor.role,
    status: nextStatus,
    clinicalSteps: freshClinicalSteps,
    postReturnFollowUps: milestones,
  });

  return { ok: true, data: snapshot };
}

/**
 * Unified discriminated dispatcher for `PUT /api/v1/cases/[id]/lifecycle`.
 */
export async function executeCaseLifecycleMutation(params: {
  caseId: string;
  body: unknown;
  actor: LifecycleActor;
}): Promise<ServiceResult<CaseLifecycleSnapshot>> {
  if (!params.body || typeof params.body !== 'object' || Array.isArray(params.body)) {
    return {
      ok: false,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Invalid lifecycle mutation payload',
      status: 400,
    };
  }

  const action = (params.body as { action?: unknown }).action;

  switch (action) {
    case 'ASSIGN_CLINICAL_TEAM':
      return assignCaseClinicalTeam({
        caseId: params.caseId,
        payload: params.body,
        actor: params.actor,
      });
    case 'PUBLISH_TREATMENT_PLAN':
      return publishCaseTreatmentPlan({
        caseId: params.caseId,
        payload: params.body,
        actor: params.actor,
      });
    case 'ACCEPT_TREATMENT_PLAN':
      return acceptCaseTreatmentPlan({
        caseId: params.caseId,
        payload: params.body,
        actor: params.actor,
      });
    case 'REJECT_TREATMENT_PLAN':
      return rejectCaseTreatmentPlan({
        caseId: params.caseId,
        payload: params.body,
        actor: params.actor,
      });
    case 'UPDATE_TRAVEL_LOGISTICS':
      return updateCaseTravelLogistics({
        caseId: params.caseId,
        payload: params.body,
        actor: params.actor,
      });
    case 'RECORD_FORM_C':
      return recordCaseFormC({
        caseId: params.caseId,
        payload: params.body,
        actor: params.actor,
      });
    case 'SUBMIT_FOLLOW_UP':
      return submitCaseFollowUpCheckIn({
        caseId: params.caseId,
        payload: params.body,
        actor: params.actor,
      });
    default: {
      const parsed = lifecycleMutationSchema.safeParse(params.body);
      return {
        ok: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: parsed.success
          ? 'Unsupported lifecycle action'
          : parsed.error.issues[0]?.message || 'Invalid lifecycle mutation action',
        status: 400,
      };
    }
  }
}
