/**
 * Afzal Healthcare — Client-Safe MVT Lifecycle Schemas, Pathway Templates & Stage-Gate Helpers
 * IMPORTANT: Zero Prisma / Node-only imports so `'use client'` components can safely import from this module.
 */

import { z } from 'zod';
import {
  CASE_STATUS_ORDER,
  DOCUMENT_CATEGORY_LABELS,
  FOLLOW_UP_MILESTONES,
  FOLLOW_UP_MILESTONE_LABELS,
  SSR_ASSISTANCE_CODES,
} from '@/lib/constants';

// ─── Structured Lifecycle Types & Zod Schemas ───────────────────────

export const medicalAttendantSchema = z.object({
  fullName: z.string().trim().min(2, 'Attendant full passport name is required').max(150),
  passportNo: z.string().trim().min(4, 'Attendant passport number is required').max(120),
  relation: z.string().trim().min(2, 'Relationship to patient is required').max(80),
});

export type MedicalAttendantRecord = z.infer<typeof medicalAttendantSchema>;

export const TRAVEL_RECOMMENDATION_VALUES = [
  'INDIA_TRAVEL_REQUIRED',
  'REMOTE_ONLY',
  'NEEDS_MORE_TESTS',
] as const;

export type TravelRecommendationValue = (typeof TRAVEL_RECOMMENDATION_VALUES)[number];

export const RECOMMENDED_CARE_PATH_VALUES = [
  'SECOND_OPINION',
  'DIAGNOSTIC_EVALUATION',
  'NON_SURGICAL_CARE',
  'SURGICAL_PROCEDURE',
] as const;

export type RecommendedCarePathValue = (typeof RECOMMENDED_CARE_PATH_VALUES)[number];

export interface TreatmentPlanPayload {
  diagnosis: string;
  procedureName: string;
  specialty?: string | null;
  hospitalLosDays: number;
  recoveryStayDays: number;
  estimatedCostUsd: number;
  depositRequiredUsd?: number | null;
  currency: string;
  inclusions?: string[];
  exclusions?: string[];
  doctorOpinionNotes?: string | null;
  travelRecommendation?: TravelRecommendationValue | null;
  recommendedCarePath?: RecommendedCarePathValue | null;
  publishedAt?: string | null;
  publishedBy?: string | null;
  consentAcceptedAt?: string | null;
  consentAcceptedBy?: string | null;
  signerFullName?: string | null;
  rejectedAt?: string | null;
  rejectedBy?: string | null;
  rejectionReason?: string | null;
}

export const treatmentPlanSchema = z.object({
  diagnosis: z.string().trim().min(2, 'Diagnosis is required').max(500),
  procedureName: z.string().trim().min(2, 'Proposed procedure is required').max(500),
  specialty: z.string().trim().max(120).nullable().optional(),
  hospitalLosDays: z.coerce.number().int().min(0).max(365),
  recoveryStayDays: z.coerce.number().int().min(0).max(365),
  estimatedCostUsd: z.coerce.number().min(0).optional(),
  depositRequiredUsd: z.coerce.number().min(0).nullable().optional(),
  currency: z.string().trim().min(3).max(8).default('USD'),
  inclusions: z.array(z.string().trim().min(1)).optional(),
  exclusions: z.array(z.string().trim().min(1)).optional(),
  doctorOpinionNotes: z.string().max(4000).nullable().optional(),
  travelRecommendation: z.enum(TRAVEL_RECOMMENDATION_VALUES).nullable().optional(),
  recommendedCarePath: z.enum(RECOMMENDED_CARE_PATH_VALUES).nullable().optional(),
  publishedAt: z.string().nullable().optional(),
  publishedBy: z.string().nullable().optional(),
  consentAcceptedAt: z.string().nullable().optional(),
  consentAcceptedBy: z.string().nullable().optional(),
  signerFullName: z.string().trim().min(2).max(160).nullable().optional(),
  rejectedAt: z.string().nullable().optional(),
  rejectedBy: z.string().nullable().optional(),
  rejectionReason: z.string().max(2000).nullable().optional(),
});

export interface TravelLogisticsPayload {
  attendants?: MedicalAttendantRecord[];
  arrivalAirline?: string | null;
  arrivalFlightNo?: string | null;
  arrivalAt?: string | null;
  arrivalAirport?: string | null;
  airportPickupRequired?: boolean;
  pickupConfirmed?: boolean;
  pickupDriverNotes?: string | null;
  pickupDestinationPreference?: 'GUEST_HOUSE' | 'HOSPITAL_DIRECT' | null;
  pickupUrgentRequested?: boolean;
  pickupRoutingReason?: string | null;
  pickupPreferenceNotes?: string | null;
  wheelchairSsrCode?: (typeof SSR_ASSISTANCE_CODES)[number] | string | null;
  dietaryPreferences?: string | null;
  departureAirline?: string | null;
  departureFlightNo?: string | null;
  departureAt?: string | null;
  visaNumber?: string | null;
  visaExpiryDate?: string | null;
  formCSubmittedAt?: string | null;
  frroNumber?: string | null;
  updatedAt?: string | null;
}

function optionalParseableDateString(fieldLabel: string) {
  return z
    .string()
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => !val || !Number.isNaN(Date.parse(val)), {
      message: `Invalid ${fieldLabel}`,
    });
}

const optionalSsrAssistanceCodeSchema = z
  .union([z.enum(SSR_ASSISTANCE_CODES), z.literal('')])
  .nullable()
  .optional()
  .transform((val) => (val === '' ? null : val));

export const travelLogisticsSchema = z.object({
  attendants: z
    .array(medicalAttendantSchema)
    .max(2, 'Indian MHA rules allow at most 2 MED-X medical attendants')
    .optional(),
  arrivalAirline: z.string().max(120).nullable().optional(),
  arrivalFlightNo: z.string().max(64).nullable().optional(),
  arrivalAt: optionalParseableDateString('arrival date/time'),
  arrivalAirport: z.string().max(120).nullable().optional(),
  airportPickupRequired: z.boolean().optional(),
  pickupConfirmed: z.boolean().optional(),
  pickupDriverNotes: z.string().max(1000).nullable().optional(),
  pickupDestinationPreference: z
    .enum(['GUEST_HOUSE', 'HOSPITAL_DIRECT'])
    .nullable()
    .optional(),
  pickupUrgentRequested: z.boolean().optional(),
  pickupRoutingReason: z
    .enum([
      'STANDARD_RECOVERY_STAY',
      'PATIENT_REQUEST',
      'CLINICAL_URGENCY',
      'SAME_DAY_APPOINTMENT',
      'COORDINATOR_DECISION',
    ])
    .nullable()
    .optional(),
  pickupPreferenceNotes: z.string().max(1000).nullable().optional(),
  wheelchairSsrCode: optionalSsrAssistanceCodeSchema,
  dietaryPreferences: z.string().max(500).nullable().optional(),
  departureAirline: z.string().max(120).nullable().optional(),
  departureFlightNo: z.string().max(64).nullable().optional(),
  departureAt: optionalParseableDateString('departure date/time'),
  visaNumber: z.string().max(100).nullable().optional(),
  visaExpiryDate: optionalParseableDateString('visa expiry date'),
  formCSubmittedAt: optionalParseableDateString('Form C submission timestamp'),
  frroNumber: z.string().max(120).nullable().optional(),
  updatedAt: z.string().nullable().optional(),
});

export const fitToFlyChecklistSchema = z.object({
  woundStable: z.boolean(),
  noTrappedGasRisk: z.boolean(),
  cardioRespiratoryStable: z.boolean(),
  hemoglobinCleared: z.boolean(),
  dvtProphylaxisPlan: z.boolean(),
});

export type FitToFlyChecklistPayload = z.infer<typeof fitToFlyChecklistSchema>;

export const followUpMilestoneSchema = z.object({
  milestone: z.enum(FOLLOW_UP_MILESTONES),
  dueAt: z.string(),
  status: z.enum(['PENDING', 'SUBMITTED', 'REVIEWED']),
  painScore: z.coerce.number().int().min(0).max(10).optional(),
  woundStatus: z.string().max(200).optional(),
  patientNotes: z.string().max(2000).optional(),
  doctorFeedback: z.string().max(2000).optional(),
  updatedAt: z.string().optional(),
});

export type FollowUpMilestone = z.infer<typeof followUpMilestoneSchema>;

// ─── Discriminated Lifecycle Mutation Schema ────────────────────────

export const assignClinicalTeamMutationSchema = z.object({
  action: z.literal('ASSIGN_CLINICAL_TEAM'),
  hospitalId: z.string().trim().min(1, 'Hospital ID is required'),
  primaryDoctorId: z.string().trim().min(1, 'Primary doctor ID is required'),
  specialtyId: z.string().trim().optional(),
  notes: z.string().max(2000).optional(),
});

export const publishTreatmentPlanMutationSchema = z.object({
  action: z.literal('PUBLISH_TREATMENT_PLAN'),
  diagnosis: z.string().trim().min(2, 'Diagnosis is required').max(500),
  procedureName: z.string().trim().min(2, 'Proposed procedure is required').max(500),
  specialty: z.string().trim().max(120).nullable().optional(),
  hospitalLosDays: z.coerce.number().int().min(0).max(365),
  recoveryStayDays: z.coerce.number().int().min(0).max(365),
  estimatedCostUsd: z.coerce.number().min(0).optional(),
  depositRequiredUsd: z.coerce.number().min(0).nullable().optional(),
  currency: z.string().trim().min(3).max(8).default('USD'),
  inclusions: z.array(z.string().trim().min(1)).optional(),
  exclusions: z.array(z.string().trim().min(1)).optional(),
  doctorOpinionNotes: z.string().max(4000).nullable().optional(),
  travelRecommendation: z.enum(TRAVEL_RECOMMENDATION_VALUES).nullable().optional(),
  recommendedCarePath: z.enum(RECOMMENDED_CARE_PATH_VALUES).nullable().optional(),
});

/**
 * Pure transition helper for when a treating doctor or admin records a travel decision
 * while publishing/revising a treatment plan on a pre-arrival case.
 */
export function resolveDoctorTravelDecision(input: {
  currentStatus: string;
  currentCarePathType?: string | null;
  travelRecommendation?: TravelRecommendationValue | null;
  recommendedCarePath?: RecommendedCarePathValue | null;
}): {
  nextStatus: string;
  nextCarePathType: string;
  autoAdvanced: boolean;
} {
  const existingTrack = input.currentCarePathType?.trim().toUpperCase() || 'UNDECIDED';
  const preArrivalStatus =
    input.currentStatus === 'INQUIRY_RECEIVED' ||
    input.currentStatus === 'UNDER_REVIEW' ||
    input.currentStatus === 'PLAN_CONFIRMED';

  // Default status progression when no explicit recommendation overrides it
  const baseStatus =
    input.currentStatus === 'INQUIRY_RECEIVED' || input.currentStatus === 'PLAN_CONFIRMED'
      ? 'UNDER_REVIEW'
      : input.currentStatus;

  if (!preArrivalStatus || !input.travelRecommendation) {
    return {
      nextStatus: baseStatus,
      nextCarePathType: existingTrack,
      autoAdvanced: false,
    };
  }

  if (input.travelRecommendation === 'INDIA_TRAVEL_REQUIRED') {
    const inIndiaTracks = new Set([
      'DIAGNOSTIC_EVALUATION',
      'NON_SURGICAL_CARE',
      'SURGICAL_PROCEDURE',
    ]);
    const nextTrack =
      input.recommendedCarePath && inIndiaTracks.has(input.recommendedCarePath)
        ? input.recommendedCarePath
        : inIndiaTracks.has(existingTrack)
        ? existingTrack
        : 'DIAGNOSTIC_EVALUATION';
    return {
      nextStatus: 'PRE_OP_CLEARANCE',
      nextCarePathType: nextTrack,
      autoAdvanced:
        input.currentStatus !== 'PRE_OP_CLEARANCE' || existingTrack !== nextTrack,
    };
  }

  if (input.travelRecommendation === 'REMOTE_ONLY') {
    return {
      nextStatus:
        input.currentStatus === 'PRE_OP_CLEARANCE' ? 'UNDER_REVIEW' : baseStatus,
      nextCarePathType: 'SECOND_OPINION',
      autoAdvanced:
        existingTrack !== 'SECOND_OPINION' ||
        input.currentStatus === 'PRE_OP_CLEARANCE',
    };
  }

  // NEEDS_MORE_TESTS: hold in UNDER_REVIEW until patient uploads missing reports
  return {
    nextStatus: 'UNDER_REVIEW',
    nextCarePathType: existingTrack,
    autoAdvanced: input.currentStatus !== 'UNDER_REVIEW',
  };
}

export const acceptTreatmentPlanMutationSchema = z.object({
  action: z.literal('ACCEPT_TREATMENT_PLAN'),
  informedConsentAccepted: z
    .boolean()
    .optional()
    .default(true)
    .refine((val) => val === true, {
      message: 'Informed pre-travel treatment plan consent must be confirmed',
    }),
  signerFullName: z.string().trim().min(2).max(160).optional(),
  patientNotes: z.string().max(1000).optional(),
});

export const rejectTreatmentPlanMutationSchema = z.object({
  action: z.literal('REJECT_TREATMENT_PLAN'),
  reason: z
    .string()
    .trim()
    .min(2, 'Please provide a reason for rejecting or requesting revisions to the treatment plan')
    .max(2000),
});

export const updateTravelLogisticsMutationSchema = z.object({
  action: z.literal('UPDATE_TRAVEL_LOGISTICS'),
  passportExpiry: optionalParseableDateString('passport expiry date'),
  attendants: z
    .array(medicalAttendantSchema)
    .max(2, 'Indian MHA rules allow at most 2 MED-X medical attendants')
    .optional(),
  arrivalAirline: z.string().max(120).nullable().optional(),
  arrivalFlightNo: z.string().max(64).nullable().optional(),
  arrivalAt: optionalParseableDateString('arrival date/time'),
  arrivalAirport: z.string().max(120).nullable().optional(),
  airportPickupRequired: z.boolean().optional(),
  pickupConfirmed: z.boolean().optional(),
  pickupDriverNotes: z.string().max(1000).nullable().optional(),
  pickupDestinationPreference: z
    .enum(['GUEST_HOUSE', 'HOSPITAL_DIRECT'])
    .nullable()
    .optional(),
  pickupUrgentRequested: z.boolean().optional(),
  pickupRoutingReason: z
    .enum([
      'STANDARD_RECOVERY_STAY',
      'PATIENT_REQUEST',
      'CLINICAL_URGENCY',
      'SAME_DAY_APPOINTMENT',
      'COORDINATOR_DECISION',
    ])
    .nullable()
    .optional(),
  pickupPreferenceNotes: z.string().max(1000).nullable().optional(),
  wheelchairSsrCode: optionalSsrAssistanceCodeSchema,
  dietaryPreferences: z.string().max(500).nullable().optional(),
  departureAirline: z.string().max(120).nullable().optional(),
  departureFlightNo: z.string().max(64).nullable().optional(),
  departureAt: optionalParseableDateString('departure date/time'),
  visaNumber: z.string().max(100).nullable().optional(),
  visaExpiryDate: optionalParseableDateString('visa expiry date'),
});

export const recordFormCMutationSchema = z.object({
  action: z.literal('RECORD_FORM_C'),
  formCSubmittedAt: optionalParseableDateString('Form C submission timestamp'),
  frroNumber: z.string().trim().max(120).nullable().optional(),
  visaExpiryDate: optionalParseableDateString('visa expiry date'),
});

export const submitFollowUpMutationSchema = z.object({
  action: z.literal('SUBMIT_FOLLOW_UP'),
  milestone: z.enum(FOLLOW_UP_MILESTONES),
  painScore: z.coerce.number().int().min(0).max(10).optional(),
  woundStatus: z.string().max(200).optional(),
  patientNotes: z.string().max(2000).optional(),
  doctorFeedback: z.string().max(2000).optional(),
});

export const lifecycleMutationSchema = z.discriminatedUnion('action', [
  assignClinicalTeamMutationSchema,
  publishTreatmentPlanMutationSchema,
  acceptTreatmentPlanMutationSchema,
  rejectTreatmentPlanMutationSchema,
  updateTravelLogisticsMutationSchema,
  recordFormCMutationSchema,
  submitFollowUpMutationSchema,
]);

export type LifecycleMutationInput = z.infer<typeof lifecycleMutationSchema>;

// ─── Clean 7-Stage MVT Pathway Presets & Generator ──────────────────

export interface PresetStageStep {
  stageName: string;
  stageOrder: number;
  stepOrder: number;
  title: string;
  category: string;
  status: string;
  decisionBranch?: string;
  actionType?: string;
  requiredRole?: string;
  actionUrl?: string;
  doctorNotes?: string;
  scheduledDate?: string | null;
  timeSlot?: string | null;
}

export interface PathwayPresetTemplate {
  id: string;
  specialtyName: string;
  description: string;
  icon: string;
  steps: PresetStageStep[];
}

export const STANDARD_MVT_STEPS: PresetStageStep[] = [
  {
    stageName: 'Stage 1: Digital Intake & Clinical Triage',
    stageOrder: 1,
    stepOrder: 1,
    title: 'Passport & Diagnostic Medical Records Intake',
    category: 'PRE_OP',
    status: 'IN_PROGRESS',
    actionType: 'UPLOAD_DOCS',
    requiredRole: 'PATIENT',
  },
  {
    stageName: 'Stage 1: Digital Intake & Clinical Triage',
    stageOrder: 1,
    stepOrder: 2,
    title: 'Specialist Triage & Multi-Disciplinary Case Review',
    category: 'PRE_OP',
    status: 'PENDING',
    actionType: 'VOTE_MDT',
    requiredRole: 'DOCTOR',
  },
  {
    stageName: 'Stage 2: Specialist Evaluation, All-In Quote & Consent',
    stageOrder: 2,
    stepOrder: 1,
    title: 'Structured Treatment Plan & All-In Cost Estimate',
    category: 'PRE_OP',
    status: 'PENDING',
    actionType: 'ISSUE_PROFORMA',
    requiredRole: 'MANAGER',
  },
  {
    stageName: 'Stage 2: Specialist Evaluation, All-In Quote & Consent',
    stageOrder: 2,
    stepOrder: 2,
    title: 'Informed Plan Acceptance & Hospital Slot Reservation',
    category: 'PRE_OP',
    status: 'PENDING',
    actionType: 'RESERVE_BED',
    requiredRole: 'MANAGER',
  },
  {
    stageName: 'Stage 3: Visa Sponsorship (VIL), MED-X & Travel Concierge',
    stageOrder: 3,
    stepOrder: 1,
    title: 'Official Hospital Visa Invitation Letter (VIL) Issuance',
    category: 'PRE_OP',
    status: 'PENDING',
    actionType: 'ISSUE_VIL',
    requiredRole: 'MANAGER',
  },
  {
    stageName: 'Stage 3: Visa Sponsorship (VIL), MED-X & Travel Concierge',
    stageOrder: 3,
    stepOrder: 2,
    title: 'Flight Itinerary & Airport Concierge Transfer Confirmation',
    category: 'PRE_OP',
    status: 'PENDING',
    actionType: 'ARRANGE_LOGISTICS',
    requiredRole: 'MANAGER',
  },
  {
    stageName: 'Stage 4: Arrival, Statutory Form C (24h FRRO) & PAC Clearance',
    stageOrder: 4,
    stepOrder: 1,
    title: 'Hospital Check-In & Statutory 24-Hour FRRO Form C Filing',
    category: 'PRE_OP',
    status: 'PENDING',
    actionType: 'RECORD_FORM_C',
    requiredRole: 'MANAGER',
  },
  {
    stageName: 'Stage 4: Arrival, Statutory Form C (24h FRRO) & PAC Clearance',
    stageOrder: 4,
    stepOrder: 2,
    title: 'In-Person Specialist Consult & Pre-Anesthesia Checkup (PAC)',
    category: 'PRE_OP',
    status: 'PENDING',
    actionType: 'SIGN_PAC',
    requiredRole: 'DOCTOR',
  },
  {
    stageName: 'Stage 5: Active Procedural / Surgical Intervention',
    stageOrder: 5,
    stepOrder: 1,
    title: 'Primary Surgical / Clinical Intervention & Operative Summary',
    category: 'TREATMENT',
    status: 'PENDING',
    actionType: 'OPERATIVE_SUMMARY',
    requiredRole: 'DOCTOR',
  },
  {
    stageName: 'Stage 6: Inpatient Recovery, Discharge Summary & Billing',
    stageOrder: 6,
    stepOrder: 1,
    title: 'Inpatient Ward Recovery & Hemodynamic Stabilization',
    category: 'POST_OP',
    status: 'PENDING',
    actionType: 'HEMODYNAMICS_CLEARANCE',
    requiredRole: 'DOCTOR',
  },
  {
    stageName: 'Stage 6: Inpatient Recovery, Discharge Summary & Billing',
    stageOrder: 6,
    stepOrder: 2,
    title: 'Clinical Discharge Summary & Medication Plan',
    category: 'DISCHARGE',
    status: 'PENDING',
    actionType: 'DISCHARGE_SUMMARY',
    requiredRole: 'DOCTOR',
  },
  {
    stageName: 'Stage 6: Inpatient Recovery, Discharge Summary & Billing',
    stageOrder: 6,
    stepOrder: 3,
    title: 'Final Hospital Bill Settlement & Clearance',
    category: 'DISCHARGE',
    status: 'PENDING',
    actionType: 'SETTLE_BILL',
    requiredRole: 'MANAGER',
  },
  {
    stageName: 'Stage 7: IATA Fit-to-Fly Clearance & Remote Continuum',
    stageOrder: 7,
    stepOrder: 1,
    title: 'Fit-to-Fly & IATA MEDIF Travel Clearance Certificate',
    category: 'DISCHARGE',
    status: 'PENDING',
    actionType: 'SIGN_FIT_TO_FLY',
    requiredRole: 'DOCTOR',
  },
  {
    stageName: 'Stage 7: IATA Fit-to-Fly Clearance & Remote Continuum',
    stageOrder: 7,
    stepOrder: 2,
    title: 'Day-7, Day-30 & Day-90 Post-Return Tele-Rehab Follow-Up',
    category: 'REHAB',
    status: 'PENDING',
    actionType: 'SCHEDULE_TELE_REHAB',
    requiredRole: 'DOCTOR',
  },
];

export const CLEAN_PRESET_TEMPLATES: PathwayPresetTemplate[] = [
  {
    id: 'CARDIOLOGY',
    specialtyName: 'Interventional Cardiology & Cardiac Surgery Pathway',
    description:
      'Comprehensive 7-stage cardiac catheterization, stent placement, CCU telemetry, and Fit-to-Fly protocol.',
    icon: 'HeartPulse',
    steps: [
      {
        stageName: 'Stage 1: Pre-Travel Triage & Medical Clearance',
        stageOrder: 1,
        stepOrder: 1,
        title: 'Inquiry & Initial Medical DICOM Review',
        category: 'PRE_OP',
        status: 'IN_PROGRESS',
        actionType: 'UPLOAD_DOCS',
        requiredRole: 'PATIENT',
      },
      {
        stageName: 'Stage 1: Pre-Travel Triage & Medical Clearance',
        stageOrder: 1,
        stepOrder: 2,
        title: 'Multi-Disciplinary Team (MDT) Board Clearance',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'VOTE_MDT',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 2: MDT Board & Pro-Forma Invoice',
        stageOrder: 2,
        stepOrder: 1,
        title: 'Pro-Forma Treatment Cost Estimate Generation',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ISSUE_PROFORMA',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 2: MDT Board & Pro-Forma Invoice',
        stageOrder: 2,
        stepOrder: 2,
        title: 'Hospital Bed & Cath Lab Reservation',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'RESERVE_BED',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 3: Visa Invitation (VIL), FRRO & Travel',
        stageOrder: 3,
        stepOrder: 1,
        title: 'Official Hospital Visa Invitation Letter (VIL) Issuance',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ISSUE_VIL',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 3: Visa Invitation (VIL), FRRO & Travel',
        stageOrder: 3,
        stepOrder: 2,
        title: 'Flight Itinerary & Airport Transfer Confirmation',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ARRANGE_LOGISTICS',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 4: Hospital Admission & Pre-Anesthesia (PAC)',
        stageOrder: 4,
        stepOrder: 1,
        title: 'Pre-Anesthesia Evaluation (PAC) & Cardiac Assessment',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'SIGN_PAC',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 5: Active Procedural / Surgical Intervention',
        stageOrder: 5,
        stepOrder: 1,
        title: 'Percutaneous Coronary Intervention & Stent Placement',
        category: 'TREATMENT',
        status: 'PENDING',
        actionType: 'OPERATIVE_SUMMARY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 6: ICU / CCU Telemetry & Ward Recovery',
        stageOrder: 6,
        stepOrder: 1,
        title: 'Post-Op Coronary Care Unit (CCU) Telemetry Monitoring',
        category: 'POST_OP',
        status: 'PENDING',
        actionType: 'HEMODYNAMICS_CLEARANCE',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 6: ICU / CCU Telemetry & Ward Recovery',
        stageOrder: 6,
        stepOrder: 2,
        title: 'In-Patient Ward Recovery & Mobilization Protocol',
        category: 'POST_OP',
        status: 'PENDING',
      },
      {
        stageName: 'Stage 6: ICU / CCU Telemetry & Ward Recovery',
        stageOrder: 6,
        stepOrder: 3,
        title: 'Clinical Discharge Summary & Medication Plan',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'DISCHARGE_SUMMARY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 7: Fit-to-Fly Certification, Discharge & Tele-Rehab',
        stageOrder: 7,
        stepOrder: 1,
        title: 'Fit-to-Fly Medical Travel Clearance Certificate',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'SIGN_FIT_TO_FLY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 7: Fit-to-Fly Certification, Discharge & Tele-Rehab',
        stageOrder: 7,
        stepOrder: 2,
        title: 'Hospital Final Bill Settlement',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'SETTLE_BILL',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 7: Fit-to-Fly Certification, Discharge & Tele-Rehab',
        stageOrder: 7,
        stepOrder: 3,
        title: 'Outpatient Tele-Rehabilitation & Follow-Up Consult',
        category: 'REHAB',
        status: 'PENDING',
        actionType: 'SCHEDULE_TELE_REHAB',
        requiredRole: 'DOCTOR',
      },
    ],
  },
  {
    id: 'ONCOLOGY',
    specialtyName: 'Oncology Surgical & Chemotherapy Pathway',
    description:
      'Specialized 7-stage tumor board evaluation, surgical resection, chemotherapy infusion, and fit-to-fly clearance.',
    icon: 'Stethoscope',
    steps: [
      {
        stageName: 'Stage 1: Pre-Travel Tumor Board Triage',
        stageOrder: 1,
        stepOrder: 1,
        title: 'Histopathology & Biopsy Report Evaluation',
        category: 'PRE_OP',
        status: 'IN_PROGRESS',
        actionType: 'UPLOAD_DOCS',
        requiredRole: 'PATIENT',
      },
      {
        stageName: 'Stage 1: Pre-Travel Tumor Board Triage',
        stageOrder: 1,
        stepOrder: 2,
        title: 'Multi-Specialty Tumor Board Surgical Consensus',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'VOTE_MDT',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 2: Oncology Treatment Protocol & Cost Estimate',
        stageOrder: 2,
        stepOrder: 1,
        title: 'Staged Oncology Treatment Plan & Pro-Forma Quote',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ISSUE_PROFORMA',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 3: Visa Invitation Letter & Consulate Clearance',
        stageOrder: 3,
        stepOrder: 1,
        title: 'Official Emergency Medical Visa Invitation Letter',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ISSUE_VIL',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 3: Visa Invitation Letter & Consulate Clearance',
        stageOrder: 3,
        stepOrder: 2,
        title: 'Flight Itinerary & Airport Concierge Confirmation',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ARRANGE_LOGISTICS',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 4: Hospital Admission & Pre-Op PAC',
        stageOrder: 4,
        stepOrder: 1,
        title: 'In-Patient Admission & Pre-Anesthesia Fitness',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'SIGN_PAC',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 5: Surgical Tumor Resection OT Procedure',
        stageOrder: 5,
        stepOrder: 1,
        title: 'Oncology Operating Suite Resection Procedure',
        category: 'TREATMENT',
        status: 'PENDING',
        actionType: 'OPERATIVE_SUMMARY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 6: Chemotherapy / Ward Stabilization & Discharge',
        stageOrder: 6,
        stepOrder: 1,
        title: 'Post-Op Targeted Chemotherapy / Inpatient Stabilization',
        category: 'POST_OP',
        status: 'PENDING',
      },
      {
        stageName: 'Stage 6: Chemotherapy / Ward Stabilization & Discharge',
        stageOrder: 6,
        stepOrder: 2,
        title: 'Clinical Discharge Summary & Medication Plan',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'DISCHARGE_SUMMARY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 6: Chemotherapy / Ward Stabilization & Discharge',
        stageOrder: 6,
        stepOrder: 3,
        title: 'Oncology Final Bill Settlement',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'SETTLE_BILL',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 7: Fit-to-Fly Certification & Tele-Oncology',
        stageOrder: 7,
        stepOrder: 1,
        title: 'Fit-to-Fly Travel Certification',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'SIGN_FIT_TO_FLY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 7: Fit-to-Fly Certification & Tele-Oncology',
        stageOrder: 7,
        stepOrder: 2,
        title: 'Day-7, Day-30 & Day-90 Tele-Oncology Follow-Up',
        category: 'REHAB',
        status: 'PENDING',
        actionType: 'SCHEDULE_TELE_REHAB',
        requiredRole: 'DOCTOR',
      },
    ],
  },
  {
    id: 'ORTHOPEDICS',
    specialtyName: 'Orthopedic Total Joint Replacement Pathway',
    description:
      '7-stage total knee/hip arthroplasty, navigation OT, ward physiotherapy, and post-op rehabilitation.',
    icon: 'Activity',
    steps: [
      {
        stageName: 'Stage 1: Pre-Op Joint X-Ray & MRI Triage',
        stageOrder: 1,
        stepOrder: 1,
        title: 'Joint Radiology & Mobility Assessment',
        category: 'PRE_OP',
        status: 'IN_PROGRESS',
        actionType: 'UPLOAD_DOCS',
        requiredRole: 'PATIENT',
      },
      {
        stageName: 'Stage 1: Pre-Op Joint X-Ray & MRI Triage',
        stageOrder: 1,
        stepOrder: 2,
        title: 'Orthopedic Surgeon Pre-Travel Case Clearance',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'VOTE_MDT',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 2: Ortho Board & Prosthetic Selection',
        stageOrder: 2,
        stepOrder: 1,
        title: 'Implant Prosthetic Selection & Cost Estimate',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ISSUE_PROFORMA',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 3: Medical Visa (VIL) & Flight Booking',
        stageOrder: 3,
        stepOrder: 1,
        title: 'Hospital Visa Invitation Letter (VIL)',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ISSUE_VIL',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 3: Medical Visa (VIL) & Flight Booking',
        stageOrder: 3,
        stepOrder: 2,
        title: 'Wheelchair-Assisted Airport Pickup & Transfer',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ARRANGE_LOGISTICS',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 4: Admission & PAC Anesthesia Fitness',
        stageOrder: 4,
        stepOrder: 1,
        title: 'Pre-Anesthesia PAC Assessment',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'SIGN_PAC',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 5: Computer-Navigated Arthroplasty Procedure',
        stageOrder: 5,
        stepOrder: 1,
        title: 'Total Joint Arthroplasty OT Surgery',
        category: 'TREATMENT',
        status: 'PENDING',
        actionType: 'OPERATIVE_SUMMARY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 6: Ward Physiotherapy & Gait Rehabilitation',
        stageOrder: 6,
        stepOrder: 1,
        title: 'Post-Op Physical Therapy & Mobility Protocol',
        category: 'POST_OP',
        status: 'PENDING',
      },
      {
        stageName: 'Stage 6: Ward Physiotherapy & Gait Rehabilitation',
        stageOrder: 6,
        stepOrder: 2,
        title: 'Clinical Discharge Summary & Medication Plan',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'DISCHARGE_SUMMARY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 6: Ward Physiotherapy & Gait Rehabilitation',
        stageOrder: 6,
        stepOrder: 3,
        title: 'Final Hospital Bill Settlement',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'SETTLE_BILL',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 7: Fit-to-Fly Certificate & Discharge',
        stageOrder: 7,
        stepOrder: 1,
        title: 'Fit-to-Fly Medical Travel Certification',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'SIGN_FIT_TO_FLY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 7: Fit-to-Fly Certificate & Discharge',
        stageOrder: 7,
        stepOrder: 2,
        title: 'Remote Physiotherapy & Day-7/30/90 Follow-Up',
        category: 'REHAB',
        status: 'PENDING',
        actionType: 'SCHEDULE_TELE_REHAB',
        requiredRole: 'DOCTOR',
      },
    ],
  },
  {
    id: 'TRANSPLANT_UZBEKISTAN',
    specialtyName: 'Uzbekistan Cross-Border & Donor Preparation Pathway',
    description:
      'End-to-end 7-stage journey from Uzbekistan documentation, VIL & donor clearances through daily India care, discharge testimonial, and post-return follow-up.',
    icon: 'globe',
    steps: [
      {
        stageName: 'Stage 1: Uzbekistan Preparation & Donor Documents',
        stageOrder: 1,
        stepOrder: 1,
        title: 'Upload Patient & Companion Passports + Uzbekistan Lab Reports',
        category: 'PRE_OP',
        status: 'IN_PROGRESS',
        actionType: 'UPLOAD_DOCS',
        requiredRole: 'PATIENT',
      },
      {
        stageName: 'Stage 1: Uzbekistan Preparation & Donor Documents',
        stageOrder: 1,
        stepOrder: 2,
        title: 'Donor Relation Proof & Form-11 Preparation (When Transplant)',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'UPLOAD_DOCS',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 2: Specialist Evaluation, Quote & Consent',
        stageOrder: 2,
        stepOrder: 1,
        title: 'Specialist Review, Treatment Plan & Informed Consent',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'APPROVE_QUOTE',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 3: Visa Invitation (VIL) & Travel Readiness',
        stageOrder: 3,
        stepOrder: 1,
        title: 'Official Hospital Visa Invitation Letter (MR-VIL-*)',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ISSUE_VIL',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 3: Visa Invitation (VIL) & Travel Readiness',
        stageOrder: 3,
        stepOrder: 2,
        title: 'Embassy / THOTA Authorization Clearance (When Relevant)',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'THOTA_CLEARANCE',
        requiredRole: 'ADMIN',
      },
      {
        stageName: 'Stage 3: Visa Invitation (VIL) & Travel Readiness',
        stageOrder: 3,
        stepOrder: 3,
        title: 'Confirm Flights, Airport Pickup & Recovery Hotel / Guest-House',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ARRANGE_LOGISTICS',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 4: Arrival, Form C & Admission Checks',
        stageOrder: 4,
        stepOrder: 1,
        title: 'Hotel Check-In & Statutory 24h FRRO Form C Registration',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'RECORD_FORM_C',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 4: Arrival, Form C & Admission Checks',
        stageOrder: 4,
        stepOrder: 2,
        title: 'Day 1 Diagnostics, Specialist Consult & Admission Clearance',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'SIGN_PAC',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 5: Active Treatment & Surgery',
        stageOrder: 5,
        stepOrder: 1,
        title: 'Scheduled Procedure / Surgery & Operative Summary',
        category: 'TREATMENT',
        status: 'PENDING',
        actionType: 'OPERATIVE_SUMMARY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 6: Inpatient Recovery, Discharge Summary & Billing',
        stageOrder: 6,
        stepOrder: 1,
        title: 'Post-Op Monitoring, Ward Recovery & Hotel Recuperation',
        category: 'POST_OP',
        status: 'PENDING',
        actionType: 'HEMODYNAMICS_CLEARANCE',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 6: Inpatient Recovery, Discharge Summary & Billing',
        stageOrder: 6,
        stepOrder: 2,
        title: 'Clinical Discharge Summary, Medications & Testimonial Invite',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'DISCHARGE_SUMMARY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 6: Inpatient Recovery, Discharge Summary & Billing',
        stageOrder: 6,
        stepOrder: 3,
        title: 'Final Hospital Bill Settlement & Clearance',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'SETTLE_BILL',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 7: Fit-to-Fly Certificate & Follow-Up Continuum',
        stageOrder: 7,
        stepOrder: 1,
        title: 'Fit-to-Fly Medical Travel Certification',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'SIGN_FIT_TO_FLY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 7: Fit-to-Fly Certificate & Follow-Up Continuum',
        stageOrder: 7,
        stepOrder: 2,
        title: 'Day-7, Day-30 & Day-90 Follow-Up Reminders (WhatsApp / Portal)',
        category: 'REHAB',
        status: 'PENDING',
        actionType: 'SCHEDULE_TELE_REHAB',
        requiredRole: 'DOCTOR',
      },
    ],
  },
];

export const CARE_PATH_PRESET_TEMPLATES: PathwayPresetTemplate[] = [
  {
    id: 'UNDECIDED',
    specialtyName: 'Opinion First — Decide After Doctor Review',
    description:
      'Collect records and get a specialist evaluation before choosing second opinion, diagnostic tests, non-surgical care, or surgery.',
    icon: 'Compass',
    steps: [
      {
        stageName: 'Stage 1: Records Intake & Specialist Review',
        stageOrder: 1,
        stepOrder: 1,
        title: 'Diagnostic Medical Records & History Upload',
        category: 'PRE_OP',
        status: 'IN_PROGRESS',
        actionType: 'UPLOAD_DOCS',
        requiredRole: 'PATIENT',
      },
      {
        stageName: 'Stage 1: Records Intake & Specialist Review',
        stageOrder: 1,
        stepOrder: 2,
        title: 'Specialist Case Review & Initial Assessment',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'VOTE_MDT',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 2: Opinion & Care Track Decision',
        stageOrder: 2,
        stepOrder: 1,
        title: 'Written Medical Opinion & Recommended Next Steps',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ISSUE_PROFORMA',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 2: Opinion & Care Track Decision',
        stageOrder: 2,
        stepOrder: 2,
        title: 'Select Care Track (Opinion / Tests / Non-Surgical / Surgery)',
        category: 'PRE_OP',
        status: 'PENDING',
        requiredRole: 'MANAGER',
      },
    ],
  },
  {
    id: 'SECOND_OPINION',
    specialtyName: 'Remote Second Opinion Only',
    description:
      'Specialist record review, written opinion, and video consultation with no hospital admission or travel required.',
    icon: 'Stethoscope',
    steps: [
      {
        stageName: 'Stage 1: Medical Records & Scan Review',
        stageOrder: 1,
        stepOrder: 1,
        title: 'Existing Reports, Labs & Imaging Intake',
        category: 'PRE_OP',
        status: 'IN_PROGRESS',
        actionType: 'UPLOAD_DOCS',
        requiredRole: 'PATIENT',
      },
      {
        stageName: 'Stage 1: Medical Records & Scan Review',
        stageOrder: 1,
        stepOrder: 2,
        title: 'Specialist Evaluation & Case Triage',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'VOTE_MDT',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 2: Written Opinion & Consultation',
        stageOrder: 2,
        stepOrder: 1,
        title: 'Issue Formal Written Second Opinion',
        category: 'DISCHARGE',
        status: 'PENDING',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 2: Written Opinion & Consultation',
        stageOrder: 2,
        stepOrder: 2,
        title: 'Video Consultation & Patient Decision',
        category: 'REHAB',
        status: 'PENDING',
        requiredRole: 'MANAGER',
      },
    ],
  },
  {
    id: 'DIAGNOSTIC_EVALUATION',
    specialtyName: 'Diagnostic Tests & Evaluation',
    description:
      'Structured lab workup, imaging (MRI/CT/PET), or biopsy review to confirm diagnosis before choosing treatment.',
    icon: 'Microscope',
    steps: [
      {
        stageName: 'Stage 1: History & Diagnostic Orders',
        stageOrder: 1,
        stepOrder: 1,
        title: 'Upload Prior Scans, Labs & Referral Notes',
        category: 'PRE_OP',
        status: 'IN_PROGRESS',
        actionType: 'UPLOAD_DOCS',
        requiredRole: 'PATIENT',
      },
      {
        stageName: 'Stage 1: History & Diagnostic Orders',
        stageOrder: 1,
        stepOrder: 2,
        title: 'Specialist List of Required Diagnostic Tests',
        category: 'PRE_OP',
        status: 'PENDING',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 2: Testing & Imaging',
        stageOrder: 2,
        stepOrder: 1,
        title: 'Schedule Labs, Scans, or Biopsy Appointments',
        category: 'TREATMENT',
        status: 'PENDING',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 2: Testing & Imaging',
        stageOrder: 2,
        stepOrder: 2,
        title: 'Complete Diagnostic Workup & Upload Results',
        category: 'TREATMENT',
        status: 'PENDING',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 3: Results Review & Next Track',
        stageOrder: 3,
        stepOrder: 1,
        title: 'Results Consultation & Confirmed Diagnosis',
        category: 'DISCHARGE',
        status: 'PENDING',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 3: Results Review & Next Track',
        stageOrder: 3,
        stepOrder: 2,
        title: 'Choose Next Track (Non-Surgical / Surgical / Close)',
        category: 'REHAB',
        status: 'PENDING',
        requiredRole: 'MANAGER',
      },
    ],
  },
  {
    id: 'NON_SURGICAL_CARE',
    specialtyName: 'Non-Surgical / Medical Management',
    description:
      'Outpatient therapy, medication protocol, chemotherapy cycles, or rehabilitation without inpatient surgery.',
    icon: 'HeartPulse',
    steps: [
      {
        stageName: 'Stage 1: Evaluation & Care Plan',
        stageOrder: 1,
        stepOrder: 1,
        title: 'Medical Records & Specialist Assessment',
        category: 'PRE_OP',
        status: 'IN_PROGRESS',
        actionType: 'UPLOAD_DOCS',
        requiredRole: 'PATIENT',
      },
      {
        stageName: 'Stage 1: Evaluation & Care Plan',
        stageOrder: 1,
        stepOrder: 2,
        title: 'Structured Non-Surgical Plan & Cost Estimate',
        category: 'PRE_OP',
        status: 'PENDING',
        actionType: 'ISSUE_PROFORMA',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 2: Approval & Travel (If Needed)',
        stageOrder: 2,
        stepOrder: 1,
        title: 'Patient Consent & Outpatient Schedule Booking',
        category: 'PRE_OP',
        status: 'PENDING',
        requiredRole: 'MANAGER',
      },
      {
        stageName: 'Stage 3: Active Medical Care / Therapy',
        stageOrder: 3,
        stepOrder: 1,
        title: 'Medication, Infusion, or Rehab Sessions',
        category: 'TREATMENT',
        status: 'PENDING',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 3: Active Medical Care / Therapy',
        stageOrder: 3,
        stepOrder: 2,
        title: 'Treatment Response Check & Adjustments',
        category: 'POST_OP',
        status: 'PENDING',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 4: Summary & Follow-Up',
        stageOrder: 4,
        stepOrder: 1,
        title: 'Medication Schedule & Care Summary',
        category: 'DISCHARGE',
        status: 'PENDING',
        actionType: 'DISCHARGE_SUMMARY',
        requiredRole: 'DOCTOR',
      },
      {
        stageName: 'Stage 4: Summary & Follow-Up',
        stageOrder: 4,
        stepOrder: 2,
        title: 'Remote Day-7, Day-30 & Day-90 Progress Check-Ins',
        category: 'REHAB',
        status: 'PENDING',
        actionType: 'SCHEDULE_TELE_REHAB',
        requiredRole: 'DOCTOR',
      },
    ],
  },
];

export function buildPathwayStepsForCarePath(
  carePathType?: string | null,
  specialtyId?: string
): PresetStageStep[] {
  const normalizedTrack = carePathType?.trim().toUpperCase();
  if (!normalizedTrack || normalizedTrack === 'SURGICAL_PROCEDURE') {
    return buildStandardMvtPathwaySteps(specialtyId);
  }
  const matched = CARE_PATH_PRESET_TEMPLATES.find((tpl) => tpl.id === normalizedTrack);
  if (!matched) {
    return buildStandardMvtPathwaySteps(specialtyId);
  }
  return matched.steps.map((step, index) => ({
    stageName: step.stageName,
    stageOrder: step.stageOrder,
    stepOrder: step.stepOrder,
    title: step.title,
    category: step.category,
    status: index === 0 ? 'IN_PROGRESS' : 'PENDING',
    ...(step.actionType ? { actionType: step.actionType } : {}),
    ...(step.requiredRole ? { requiredRole: step.requiredRole } : {}),
    ...(step.actionUrl ? { actionUrl: step.actionUrl } : {}),
  }));
}

export function getRecommendedNextStatuses(
  currentStatus: string,
  carePathType?: string | null
): string[] {
  const track = carePathType?.trim().toUpperCase() || 'UNDECIDED';

  if (currentStatus === 'INQUIRY_RECEIVED') {
    return ['UNDER_REVIEW'];
  }

  if (currentStatus === 'UNDER_REVIEW') {
    switch (track) {
      case 'SECOND_OPINION':
        return ['PLAN_CONFIRMED', 'REMOTE_REHAB', 'CLOSED'];
      case 'DIAGNOSTIC_EVALUATION':
        return ['PRE_OP_CLEARANCE', 'PLAN_CONFIRMED', 'CLOSED'];
      case 'NON_SURGICAL_CARE':
        return ['PLAN_CONFIRMED', 'PRE_OP_CLEARANCE', 'IN_TREATMENT'];
      case 'SURGICAL_PROCEDURE':
        return ['PRE_OP_CLEARANCE', 'PLAN_CONFIRMED'];
      default:
        return ['PRE_OP_CLEARANCE', 'PLAN_CONFIRMED', 'CLOSED'];
    }
  }

  if (currentStatus === 'PRE_OP_CLEARANCE') {
    return track === 'DIAGNOSTIC_EVALUATION'
      ? ['PLAN_CONFIRMED', 'IN_TREATMENT', 'CLOSED']
      : ['PLAN_CONFIRMED'];
  }

  if (currentStatus === 'PLAN_CONFIRMED') {
    if (track === 'SECOND_OPINION') return ['REMOTE_REHAB', 'CLOSED'];
    if (track === 'DIAGNOSTIC_EVALUATION') return ['IN_TREATMENT', 'CLOSED'];
    return ['IN_TREATMENT'];
  }

  if (currentStatus === 'IN_TREATMENT') {
    if (track === 'SURGICAL_PROCEDURE') {
      return ['ICU_RECOVERY', 'WARD_RECOVERY', 'POST_TREATMENT'];
    }
    if (track === 'NON_SURGICAL_CARE' || track === 'DIAGNOSTIC_EVALUATION' || track === 'SECOND_OPINION') {
      return ['POST_TREATMENT', 'OUTPATIENT_RECUPERATION', 'CLOSED'];
    }
    return ['WARD_RECOVERY', 'POST_TREATMENT', 'OUTPATIENT_RECUPERATION'];
  }

  const idx = CASE_STATUS_ORDER.indexOf(
    currentStatus as (typeof CASE_STATUS_ORDER)[number]
  );
  if (idx >= 0 && idx < CASE_STATUS_ORDER.length - 1) {
    return [CASE_STATUS_ORDER[idx + 1]];
  }
  return [];
}

export function buildStandardMvtPathwaySteps(specialtyId?: string): PresetStageStep[] {
  const normalized = specialtyId?.trim().toUpperCase();
  const matchedPreset = normalized
    ? CLEAN_PRESET_TEMPLATES.find((tpl) => tpl.id === normalized)
    : undefined;
  const sourceSteps = matchedPreset ? matchedPreset.steps : STANDARD_MVT_STEPS;

  return sourceSteps.map((step, index) => ({
    stageName: step.stageName,
    stageOrder: step.stageOrder,
    stepOrder: step.stepOrder,
    title: step.title,
    category: step.category,
    status: index === 0 ? 'IN_PROGRESS' : 'PENDING',
    ...(step.actionType ? { actionType: step.actionType } : {}),
    ...(step.requiredRole ? { requiredRole: step.requiredRole } : {}),
    ...(step.actionUrl ? { actionUrl: step.actionUrl } : {}),
  }));
}

// ─── Stage-Gate Guardrails & SLA Pure Helpers ───────────────────────

export interface ValidateCaseStatusTransitionParams {
  currentStatus: string;
  nextStatus: string;
  hasVerifiedPassport: boolean;
  hasClearedFitToFly: boolean;
  unpaidBillCount: number;
  unpaidInvoicesCount?: number;
  overrideReason?: string | null;
  isAdmin?: boolean;
  hasDischargeSummary?: boolean;
  hasInpatientHistory?: boolean;
  isTransplantCase?: boolean;
  hasApprovedThota?: boolean;
  carePathType?: string | null;
}

const VALID_CASE_STATUSES = new Set<string>(CASE_STATUS_ORDER);
const INPATIENT_ONLY_STATUSES = new Set<string>([
  'ICU_RECOVERY',
  'WARD_RECOVERY',
]);
const INPATIENT_SURGICAL_STATUSES = new Set<string>([
  'IN_TREATMENT',
  'ICU_RECOVERY',
  'WARD_RECOVERY',
  'POST_TREATMENT',
  'OUTPATIENT_RECUPERATION',
]);

export function validateCaseStatusTransition(
  params: ValidateCaseStatusTransitionParams
): { ok: true } | { ok: false; message: string } {
  if (!VALID_CASE_STATUSES.has(params.nextStatus)) {
    return { ok: false, message: 'Invalid target case status' };
  }

  if (params.currentStatus === params.nextStatus) {
    return { ok: true };
  }

  const hasOverride = Boolean(
    params.overrideReason && params.overrideReason.trim().length > 0
  );
  const hasEffectiveOverride = params.isAdmin === false ? false : hasOverride;
  const hasStrictAdminOverride = params.isAdmin === true && hasOverride;

  if (params.currentStatus === 'CLOSED' && !hasEffectiveOverride) {
    return {
      ok: false,
      message: 'Cannot reopen a closed case without an explicit administrative override reason',
    };
  }

  const currentIdx = CASE_STATUS_ORDER.indexOf(
    params.currentStatus as (typeof CASE_STATUS_ORDER)[number]
  );
  const nextIdx = CASE_STATUS_ORDER.indexOf(
    params.nextStatus as (typeof CASE_STATUS_ORDER)[number]
  );

  if (
    params.currentStatus !== 'CLOSED' &&
    currentIdx !== -1 &&
    nextIdx !== -1 &&
    nextIdx < currentIdx &&
    !hasStrictAdminOverride
  ) {
    return {
      ok: false,
      message:
        'Cannot move a case backward to an earlier stage without administrator authorization and an explicit override reason',
    };
  }

  const inTreatmentIdx = CASE_STATUS_ORDER.indexOf('IN_TREATMENT');
  if (
    params.isTransplantCase === true &&
    nextIdx >= inTreatmentIdx &&
    params.nextStatus !== 'CLOSED' &&
    params.hasApprovedThota !== true &&
    !hasStrictAdminOverride
  ) {
    return {
      ok: false,
      message:
        'Cannot advance a transplant case into treatment or recovery without approved THOTA Authorization Committee NOC or an administrative override reason',
    };
  }

  if (params.nextStatus === 'FIT_TO_FLY_CLEARED' && !params.hasClearedFitToFly) {
    return {
      ok: false,
      message:
        'Cannot transition to Fit-to-Fly Cleared without a signed Fit-to-Fly medical clearance',
    };
  }

  const normalizedTrack = params.carePathType?.trim().toUpperCase() || 'UNDECIDED';
  const isNonInpatientTrack =
    normalizedTrack === 'SECOND_OPINION' || normalizedTrack === 'DIAGNOSTIC_EVALUATION';
  const isSecondOpinionTrack = normalizedTrack === 'SECOND_OPINION';

  if (
    params.nextStatus === 'REMOTE_REHAB' &&
    !params.hasClearedFitToFly &&
    !isSecondOpinionTrack &&
    !hasEffectiveOverride
  ) {
    return {
      ok: false,
      message:
        'Cannot transition to Remote Tele-Rehab before Fit-to-Fly medical clearance is certified',
    };
  }

  const requiresPassportGate =
    INPATIENT_ONLY_STATUSES.has(params.nextStatus) ||
    (!isNonInpatientTrack && INPATIENT_SURGICAL_STATUSES.has(params.nextStatus));

  if (
    !INPATIENT_SURGICAL_STATUSES.has(params.currentStatus) &&
    requiresPassportGate &&
    !params.hasVerifiedPassport &&
    !hasEffectiveOverride
  ) {
    return {
      ok: false,
      message:
        'Cannot transition into inpatient surgical or recovery care without passport verification or an explicit override reason',
    };
  }

  if (params.nextStatus === 'CLOSED') {
    const unpaidInvoicesCount = params.unpaidInvoicesCount ?? 0;
    if (params.unpaidBillCount > 0 && !hasEffectiveOverride) {
      return {
        ok: false,
        message:
          'Cannot close case while unpaid hospital bills remain unsettled without an explicit override reason',
      };
    }

    if (unpaidInvoicesCount > 0 && !hasEffectiveOverride) {
      return {
        ok: false,
        message:
          'Cannot close case while unpaid invoices remain unsettled without an explicit override reason',
      };
    }

    if (
      INPATIENT_SURGICAL_STATUSES.has(params.currentStatus) &&
      !isNonInpatientTrack &&
      !params.hasClearedFitToFly &&
      !hasEffectiveOverride
    ) {
      return {
        ok: false,
        message:
          'Cannot close an inpatient case before Fit-to-Fly clearance is granted without an explicit override reason',
      };
    }

    if (
      params.hasInpatientHistory === true &&
      !isNonInpatientTrack &&
      !params.hasClearedFitToFly &&
      !hasStrictAdminOverride
    ) {
      return {
        ok: false,
        message:
          'Cannot close a case with inpatient history before Fit-to-Fly clearance is granted without an administrative override reason',
      };
    }

    const isInpatientOrPostTreatmentClosure =
      (!isNonInpatientTrack && INPATIENT_SURGICAL_STATUSES.has(params.currentStatus)) ||
      params.hasInpatientHistory === true ||
      params.currentStatus === 'FIT_TO_FLY_CLEARED' ||
      (!isSecondOpinionTrack && params.currentStatus === 'REMOTE_REHAB');

    if (
      isInpatientOrPostTreatmentClosure &&
      params.hasDischargeSummary === false &&
      !hasStrictAdminOverride
    ) {
      return {
        ok: false,
        message:
          'Cannot close an inpatient or post-treatment case without a discharge summary unless an administrator provides an override reason',
      };
    }
  }

  return { ok: true };
}

export type FormCSlaStatus =
  | 'NOT_ARRIVED'
  | 'SUBMITTED_ON_TIME'
  | 'SUBMITTED_LATE'
  | 'DUE_WITHIN_24H'
  | 'OVERDUE_STATUTORY';

export function computeFormCSlaStatus(
  arrivalAt?: string | Date | null,
  formCSubmittedAt?: string | Date | null,
  referenceNow: Date = new Date()
): FormCSlaStatus {
  if (!arrivalAt) return 'NOT_ARRIVED';
  const arrivalDate = arrivalAt instanceof Date ? arrivalAt : new Date(arrivalAt);
  if (Number.isNaN(arrivalDate.getTime())) return 'NOT_ARRIVED';

  const twentyFourHoursMs = 24 * 60 * 60 * 1000;

  if (formCSubmittedAt) {
    const submittedDate =
      formCSubmittedAt instanceof Date ? formCSubmittedAt : new Date(formCSubmittedAt);
    if (!Number.isNaN(submittedDate.getTime())) {
      return submittedDate.getTime() - arrivalDate.getTime() <= twentyFourHoursMs
        ? 'SUBMITTED_ON_TIME'
        : 'SUBMITTED_LATE';
    }
  }

  if (referenceNow.getTime() < arrivalDate.getTime()) {
    return 'NOT_ARRIVED';
  }

  const elapsedMs = referenceNow.getTime() - arrivalDate.getTime();
  return elapsedMs > twentyFourHoursMs ? 'OVERDUE_STATUTORY' : 'DUE_WITHIN_24H';
}

export function validateFitToFlySafetyChecklist(
  isCleared: boolean,
  checklist?: FitToFlyChecklistPayload | null
): { ok: true } | { ok: false; message: string } {
  if (!isCleared) {
    return { ok: true };
  }

  if (!checklist) {
    return {
      ok: false,
      message: 'Physiological safety checklist is required to certify Fit-to-Fly clearance',
    };
  }

  const allPassed =
    checklist.woundStable === true &&
    checklist.noTrappedGasRisk === true &&
    checklist.cardioRespiratoryStable === true &&
    checklist.hemoglobinCleared === true &&
    checklist.dvtProphylaxisPlan === true;

  if (!allPassed) {
    return {
      ok: false,
      message:
        'All physiological safety criteria must be confirmed to certify Fit-to-Fly clearance',
    };
  }

  return { ok: true };
}

// ─── Patient Roadmap & Dynamic Next-Action Engine ───────────────────

const CERTIFICATE_ACTION_TO_CATEGORY: Record<string, string> = {
  ISSUE_VIL: 'VISA_INVITATION_LETTER',
  SIGN_FIT_TO_FLY: 'FIT_TO_FLY_CERTIFICATE',
  DISCHARGE_SUMMARY: 'DISCHARGE_SUMMARY',
};

export function canShowRoadmapCertificateDownload(
  step: { actionType?: string | null; status?: string | null },
  issuedDocCategories?: ReadonlySet<string> | readonly string[] | null
): boolean {
  if (!step.actionType || step.status !== 'COMPLETED') return false;
  const requiredCategory = CERTIFICATE_ACTION_TO_CATEGORY[step.actionType];
  if (!requiredCategory || !issuedDocCategories) return false;

  if (issuedDocCategories instanceof Set) {
    return issuedDocCategories.has(requiredCategory);
  }
  if (Array.isArray(issuedDocCategories)) {
    return issuedDocCategories.includes(requiredCategory);
  }
  return (issuedDocCategories as ReadonlySet<string>).has(requiredCategory);
}

export interface PatientDocumentSummary {
  category: string;
  verificationStatus: string;
  verificationNotes?: string | null;
}

export interface PatientNextActionContext {
  caseStatus: string;
  carePathType?: string | null;
  documents: PatientDocumentSummary[];
  treatmentPlan?: TreatmentPlanPayload | null;
  travelLogistics?: TravelLogisticsPayload | null;
  unpaidBillCount: number;
  unpaidInvoicesCount?: number;
  postReturnFollowUps?: FollowUpMilestone[] | null;
  passportExpiry?: string | Date | null;
}

export type PatientNextActionKey =
  | 'REUPLOAD_REJECTED_DOC'
  | 'ACCEPT_TREATMENT_PLAN'
  | 'UPLOAD_DIAGNOSTICS'
  | 'UPLOAD_PASSPORT'
  | 'UPLOAD_APPROVED_VISA'
  | 'SUBMIT_FLIGHT_DETAILS'
  | 'SETTLE_HOSPITAL_BILLS'
  | 'COMPLETE_FOLLOW_UP_CHECKIN';

export interface PatientNextActionItem {
  key: PatientNextActionKey;
  title: string;
  description: string;
  ctaLabel: string;
  titleKey?: string;
  descriptionKey?: string;
  ctaLabelKey?: string;
  params?: Record<string, string | number>;
  href?: string;
  modalAction?: 'TREATMENT_PLAN_MODAL' | 'FOLLOW_UP_MODAL';
  priority: 'CRITICAL' | 'HIGH' | 'NORMAL';
  meta?: Record<string, unknown>;
}

const PRE_ARRIVAL_CASE_STATUSES = new Set<string>([
  'INQUIRY_RECEIVED',
  'UNDER_REVIEW',
  'PRE_OP_CLEARANCE',
  'PLAN_CONFIRMED',
]);

export function derivePatientNextActions(
  input: PatientNextActionContext
): PatientNextActionItem[] {
  if (input.caseStatus === 'CLOSED') {
    return [];
  }

  const actions: PatientNextActionItem[] = [];
  const docs = input.documents || [];
  const isPreArrivalPhase = PRE_ARRIVAL_CASE_STATUSES.has(input.caseStatus);

  const hasValidCategoryDoc = (category: string) =>
    docs.some(
      (d) =>
        d.category === category &&
        d.verificationStatus !== 'REJECTED'
    );

  // 1. Highest priority: any REJECTED document that has not been replaced yet (deduplicated by category)
  const seenRejectedCategories = new Set<string>();
  const unresolvedRejectedDocs = docs.filter((d) => {
    if (d.verificationStatus !== 'REJECTED' || hasValidCategoryDoc(d.category)) {
      return false;
    }
    if (seenRejectedCategories.has(d.category)) {
      return false;
    }
    seenRejectedCategories.add(d.category);
    return true;
  });
  for (const rejected of unresolvedRejectedDocs) {
    const categoryLabel =
      DOCUMENT_CATEGORY_LABELS[rejected.category] || rejected.category;
    actions.push({
      key: 'REUPLOAD_REJECTED_DOC',
      title: `Replace Rejected ${categoryLabel}`,
      description: rejected.verificationNotes
        ? `Coordinator note: ${rejected.verificationNotes}`
        : `Your uploaded ${categoryLabel.toLowerCase()} requires a clearer replacement copy.`,
      ctaLabel: 'Replace Document',
      titleKey: 'dynamic.reuploadRejectedTitle',
      descriptionKey: rejected.verificationNotes
        ? 'dynamic.reuploadRejectedWithNoteDesc'
        : 'dynamic.reuploadRejectedDesc',
      ctaLabelKey: 'dynamic.reuploadRejectedCta',
      params: {
        category: categoryLabel,
        categoryCode: rejected.category,
        ...(rejected.verificationNotes ? { note: rejected.verificationNotes } : {}),
      },
      href: '/patient/documents',
      priority: 'CRITICAL',
      meta: {
        category: rejected.category,
        verificationNotes: rejected.verificationNotes ?? null,
      },
    });
  }

  // 2. Published Treatment Plan awaiting Patient Informed Consent (pre-arrival stages only, cost > 0)
  if (
    isPreArrivalPhase &&
    input.treatmentPlan &&
    (input.treatmentPlan.publishedAt || input.treatmentPlan.procedureName) &&
    Number(input.treatmentPlan.estimatedCostUsd || 0) > 0 &&
    !input.treatmentPlan.consentAcceptedAt &&
    !input.treatmentPlan.rejectedAt
  ) {
    const currency = input.treatmentPlan.currency || 'USD';
    const rawAmount = Number(input.treatmentPlan.estimatedCostUsd || 0);
    const formattedFallbackAmount = new Intl.NumberFormat('en-US').format(rawAmount);
    actions.push({
      key: 'ACCEPT_TREATMENT_PLAN',
      title: 'Review & Accept Hospital Treatment Plan',
      description: `${input.treatmentPlan.procedureName} — All-in estimate ${currency} ${formattedFallbackAmount} (${input.treatmentPlan.hospitalLosDays}d hospital + ${
        input.treatmentPlan.recoveryStayDays
      }d recovery stay).`,
      ctaLabel: 'Review Treatment Plan',
      titleKey: 'dynamic.acceptPlanTitle',
      descriptionKey: 'dynamic.acceptPlanDesc',
      ctaLabelKey: 'dynamic.acceptPlanCta',
      params: {
        procedureName: input.treatmentPlan.procedureName,
        currency,
        amount: rawAmount,
        hospitalDays: input.treatmentPlan.hospitalLosDays,
        recoveryDays: input.treatmentPlan.recoveryStayDays,
      },
      href: '/patient/dashboard#treatment-plan',
      modalAction: 'TREATMENT_PLAN_MODAL',
      priority: 'HIGH',
    });
  }

  // 3. Stage 1 / 2 Pre-Travel Intake: Diagnostic reports & Passport
  if (
    input.caseStatus === 'INQUIRY_RECEIVED' ||
    input.caseStatus === 'UNDER_REVIEW'
  ) {
    if (!hasValidCategoryDoc('MEDICAL_REPORT')) {
      actions.push({
        key: 'UPLOAD_DIAGNOSTICS',
        title: 'Upload Diagnostic Reports & Scans',
        description:
          'Share recent MRI/CT summaries, lab reports, or cardiology evaluations so your assigned specialist can issue a treatment plan.',
        ctaLabel: 'Upload Medical Records',
        titleKey: 'dynamic.uploadDiagnosticsTitle',
        descriptionKey: 'dynamic.uploadDiagnosticsDesc',
        ctaLabelKey: 'dynamic.uploadDiagnosticsCta',
        href: '/patient/documents',
        priority: 'HIGH',
      });
    }

    const isSecondOpinionOnly = input.carePathType === 'SECOND_OPINION';
    const passportAlreadyFlagged = unresolvedRejectedDocs.some(
      (d) => d.category === 'PASSPORT'
    );
    if (!isSecondOpinionOnly && !hasValidCategoryDoc('PASSPORT') && !passportAlreadyFlagged) {
      actions.push({
        key: 'UPLOAD_PASSPORT',
        title: 'Upload Passport Bio-Page',
        description:
          'Required with at least 6 months validity to sponsor your official Hospital Visa Invitation Letter (VIL).',
        ctaLabel: 'Upload Passport',
        titleKey: 'dynamic.uploadPassportTitle',
        descriptionKey: 'dynamic.uploadPassportDesc',
        ctaLabelKey: 'dynamic.uploadPassportCta',
        href: '/patient/documents',
        priority: 'NORMAL',
      });
    }
  }

  // 4. Stage 3 Visa Sponsorship & Flight Concierge (gated to pre-arrival stages)
  const hasIssuedVil = docs.some(
    (d) =>
      d.category === 'VISA_INVITATION_LETTER' &&
      d.verificationStatus !== 'REJECTED'
  );
  if (
    isPreArrivalPhase &&
    input.carePathType !== 'SECOND_OPINION' &&
    (input.caseStatus === 'PRE_OP_CLEARANCE' ||
      input.caseStatus === 'PLAN_CONFIRMED' ||
      hasIssuedVil)
  ) {
    if (!hasValidCategoryDoc('VISA') && (hasIssuedVil || input.caseStatus === 'PLAN_CONFIRMED')) {
      actions.push({
        key: 'UPLOAD_APPROVED_VISA',
        title: 'Upload Approved e-Medical Visa (MED)',
        description:
          'Upload your approved Indian Medical Visa once issued so our coordinator can finalize admission & FRRO compliance.',
        ctaLabel: 'Upload Visa',
        titleKey: 'dynamic.uploadVisaTitle',
        descriptionKey: 'dynamic.uploadVisaDesc',
        ctaLabelKey: 'dynamic.uploadVisaCta',
        href: '/patient/documents',
        priority: 'HIGH',
      });
    }

    if (
      !input.travelLogistics?.arrivalFlightNo ||
      !input.travelLogistics?.arrivalAt
    ) {
      actions.push({
        key: 'SUBMIT_FLIGHT_DETAILS',
        title: 'Submit Flight Itinerary & MED-X Companion Details',
        description:
          'Share your inbound flight schedule and any accompanying medical attendants for airport reception.',
        ctaLabel: 'Add Travel Details',
        titleKey: 'dynamic.submitFlightTitle',
        descriptionKey: 'dynamic.submitFlightDesc',
        ctaLabelKey: 'dynamic.submitFlightCta',
        href: '/patient/documents#travel-concierge',
        priority: 'HIGH',
      });
    }
  }

  // 5. Unpaid Hospital Invoices (both MedicalBill and formal Invoice ledgers)
  const totalUnpaidCount = input.unpaidBillCount + (input.unpaidInvoicesCount ?? 0);
  if (totalUnpaidCount > 0) {
    actions.push({
      key: 'SETTLE_HOSPITAL_BILLS',
      title: `Review & Settle ${totalUnpaidCount} Pending Hospital Invoice${
        totalUnpaidCount === 1 ? '' : 's'
      }`,
      description:
        'Hospital billing clearance is required prior to final discharge and return flight sign-off.',
      ctaLabel: 'Review Billing',
      titleKey: 'dynamic.settleBillsTitle',
      descriptionKey: 'dynamic.settleBillsDesc',
      ctaLabelKey: 'dynamic.settleBillsCta',
      params: { count: totalUnpaidCount },
      href: '/patient/billing',
      priority: 'HIGH',
    });
  }

  // 6. Stage 7 Post-Return Recovery Check-Ins (Day 7 / Day 30 / Day 90)
  if (
    input.caseStatus === 'FIT_TO_FLY_CLEARED' ||
    input.caseStatus === 'REMOTE_REHAB' ||
    input.caseStatus === 'OUTPATIENT_RECUPERATION'
  ) {
    const pendingFollowUp = (input.postReturnFollowUps || []).find(
      (m) => m.status === 'PENDING'
    );
    if (pendingFollowUp) {
      const label =
        FOLLOW_UP_MILESTONE_LABELS[pendingFollowUp.milestone] ||
        pendingFollowUp.milestone;
      actions.push({
        key: 'COMPLETE_FOLLOW_UP_CHECKIN',
        title: `Complete ${label}`,
        description:
          'Log your current pain level, surgical site healing status, and recovery notes for your treating specialist.',
        ctaLabel: 'Submit Recovery Check-In',
        titleKey: 'dynamic.followUpTitle',
        descriptionKey: 'dynamic.followUpDesc',
        ctaLabelKey: 'dynamic.followUpCta',
        params: {
          milestone: pendingFollowUp.milestone,
          label,
        },
        modalAction: 'FOLLOW_UP_MODAL',
        priority: 'HIGH',
        meta: {
          milestone: pendingFollowUp.milestone,
          dueAt: pendingFollowUp.dueAt,
        },
      });
    }
  }

  return actions;
}

// ─── Progressive Onboarding & Roadmap UI Helpers ────────────────────

export interface RegistrationStepOneInput {
  fullName: string;
  email: string;
  password: string;
  phone?: string;
}

export type RegistrationStepOneField = 'fullName' | 'email' | 'password' | 'phone';

const registrationStepOneSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(100, 'Full name must be at most 100 characters'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*])/,
      'Password must include uppercase, lowercase, number, and special character (!@#$%^&*)'
    ),
  phone: z
    .string()
    .optional()
    .transform((val) => {
      const trimmed = val?.trim() ?? '';
      return trimmed.length > 0 ? trimmed : undefined;
    })
    .refine((val) => !val || /^\+?[1-9]\d{7,14}$/.test(val), {
      message: 'Enter a valid international phone number (e.g., +96891234567)',
    }),
});

export function validateRegistrationStepOne(
  input: RegistrationStepOneInput
):
  | { ok: true }
  | {
      ok: false;
      fieldErrors: Partial<Record<RegistrationStepOneField, string>>;
      message: string;
    } {
  const parsed = registrationStepOneSchema.safeParse(input);
  if (parsed.success) {
    return { ok: true };
  }

  const fieldErrors: Partial<Record<RegistrationStepOneField, string>> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0] as RegistrationStepOneField | undefined;
    if (field && !fieldErrors[field]) {
      fieldErrors[field] = issue.message;
    }
  }

  return {
    ok: false,
    fieldErrors,
    message: parsed.error.issues[0]?.message || 'Please complete your account details',
  };
}

export function validatePassportSixMonthValidity(
  passportExpiry?: string | null,
  referenceDate: Date = new Date()
): { ok: true } | { ok: false; message: string } {
  const trimmed = passportExpiry?.trim();
  if (!trimmed) {
    return { ok: true };
  }

  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) {
    return { ok: false, message: 'Enter a valid passport expiry date' };
  }

  const expiryDate = new Date(parsedMs);
  const expiryUtcMs = Date.UTC(
    expiryDate.getUTCFullYear(),
    expiryDate.getUTCMonth(),
    expiryDate.getUTCDate()
  );

  const minExpiryDate = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth() + 6,
      referenceDate.getUTCDate()
    )
  );

  if (expiryUtcMs < minExpiryDate.getTime()) {
    return {
      ok: false,
      message:
        'Passport must have at least 6 months validity remaining for Indian Medical Visa (e-MED) sponsorship.',
    };
  }

  return { ok: true };
}

export type RoadmapStepActionState =
  | { kind: 'WAITING_ON_HOSPITAL'; label: string; labelKey?: string }
  | { kind: 'CERTIFICATE_DOWNLOAD'; label: string; href: string; labelKey?: string }
  | {
      kind: 'OPEN_MODAL';
      modalAction: 'TREATMENT_PLAN_MODAL' | 'FOLLOW_UP_MODAL';
      label: string;
      labelKey?: string;
    }
  | {
      kind: 'LINK';
      label: string;
      href: string;
      variant?: 'primary' | 'secondary';
      labelKey?: string;
    };

const CERTIFICATE_ACTION_LABELS: Record<string, string> = {
  ISSUE_VIL: 'Download Visa Letter',
  SIGN_FIT_TO_FLY: 'Fit-to-Fly Certificate',
  DISCHARGE_SUMMARY: 'Discharge Summary',
};

const CERTIFICATE_ACTION_KEYS: Record<string, string> = {
  ISSUE_VIL: 'actions.ISSUE_VIL',
  SIGN_FIT_TO_FLY: 'actions.SIGN_FIT_TO_FLY',
  DISCHARGE_SUMMARY: 'actions.DISCHARGE_SUMMARY',
};

export function resolveRoadmapStepActionState(params: {
  step: { actionType?: string | null; status?: string | null };
  issuedDocCategories?: ReadonlySet<string> | readonly string[] | null;
  unpaidBillCount?: number;
  hasTreatmentPlan?: boolean;
  treatmentPlanAccepted?: boolean;
  hasPendingFollowUp?: boolean;
  includeI18nKeys?: boolean;
}): RoadmapStepActionState | null {
  const actionType = params.step.actionType;
  if (!actionType) return null;

  const withKey = <T extends RoadmapStepActionState>(state: T, key: string): T =>
    params.includeI18nKeys ? { ...state, labelKey: key } : state;

  if (actionType in CERTIFICATE_ACTION_LABELS) {
    if (canShowRoadmapCertificateDownload(params.step, params.issuedDocCategories)) {
      return withKey(
        {
          kind: 'CERTIFICATE_DOWNLOAD',
          label: CERTIFICATE_ACTION_LABELS[actionType],
          href: '/patient/documents',
        },
        CERTIFICATE_ACTION_KEYS[actionType]
      );
    }
    return withKey(
      {
        kind: 'WAITING_ON_HOSPITAL',
        label: 'Waiting on Hospital',
      },
      'actions.WAITING_ON_HOSPITAL'
    );
  }

  switch (actionType) {
    case 'ISSUE_PROFORMA':
      if ((params.unpaidBillCount ?? 0) > 0) {
        return withKey(
          {
            kind: 'LINK',
            label: 'Review Invoice',
            href: '/patient/billing',
          },
          'actions.REVIEW_INVOICE'
        );
      }
      if (params.hasTreatmentPlan) {
        return withKey(
          {
            kind: 'OPEN_MODAL',
            modalAction: 'TREATMENT_PLAN_MODAL',
            label: params.treatmentPlanAccepted
              ? 'View Treatment Plan'
              : 'Review Treatment Plan',
          },
          params.treatmentPlanAccepted
            ? 'actions.VIEW_TREATMENT_PLAN'
            : 'actions.REVIEW_TREATMENT_PLAN'
        );
      }
      if (params.step.status !== 'COMPLETED') {
        return withKey(
          {
            kind: 'WAITING_ON_HOSPITAL',
            label: 'Waiting on Hospital',
          },
          'actions.WAITING_ON_HOSPITAL'
        );
      }
      return withKey(
        {
          kind: 'LINK',
          label: 'Review Invoice',
          href: '/patient/billing',
        },
        'actions.REVIEW_INVOICE'
      );
    case 'SETTLE_BILL':
      return withKey(
        {
          kind: 'LINK',
          label: 'Review Invoice',
          href: '/patient/billing',
        },
        'actions.REVIEW_INVOICE'
      );
    case 'ARRANGE_LOGISTICS':
      return withKey(
        {
          kind: 'LINK',
          label: 'Travel & Attendants',
          href: '/patient/documents#travel-concierge',
        },
        'actions.TRAVEL_ATTENDANTS'
      );
    case 'SCHEDULE_TELE_REHAB':
      if (params.hasPendingFollowUp) {
        return withKey(
          {
            kind: 'OPEN_MODAL',
            modalAction: 'FOLLOW_UP_MODAL',
            label: 'Recovery Check-In',
          },
          'actions.RECOVERY_CHECKIN'
        );
      }
      return withKey(
        {
          kind: 'LINK',
          label: 'View Appointments',
          href: '/patient/appointments',
        },
        'actions.VIEW_APPOINTMENTS'
      );
    case 'UPLOAD_DOCS':
      return withKey(
        {
          kind: 'LINK',
          label: 'Upload Records',
          href: '/patient/documents',
          variant: 'primary',
        },
        'actions.UPLOAD_RECORDS'
      );
    default:
      return null;
  }
}

