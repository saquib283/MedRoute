/**
 * Afzal Healthcare — Constants & Enum Definitions
 * Single source of truth for all application constants.
 */

// ─── User Roles ──────────────────────────────────────────────────────

export const USER_ROLES = {
  PATIENT: 'PATIENT',
  MANAGER: 'MANAGER',
  ADMIN: 'ADMIN',
  DOCTOR: 'DOCTOR',
  HOSPITAL: 'HOSPITAL',
  HOTEL: 'HOTEL',
} as const;

export type UserRoleType = (typeof USER_ROLES)[keyof typeof USER_ROLES];

// ─── Case Statuses ───────────────────────────────────────────────────

export const CASE_STATUSES = {
  INQUIRY_RECEIVED: 'INQUIRY_RECEIVED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  PRE_OP_CLEARANCE: 'PRE_OP_CLEARANCE',
  PLAN_CONFIRMED: 'PLAN_CONFIRMED',
  IN_TREATMENT: 'IN_TREATMENT',
  ICU_RECOVERY: 'ICU_RECOVERY',
  WARD_RECOVERY: 'WARD_RECOVERY',
  POST_TREATMENT: 'POST_TREATMENT',
  OUTPATIENT_RECUPERATION: 'OUTPATIENT_RECUPERATION',
  FIT_TO_FLY_CLEARED: 'FIT_TO_FLY_CLEARED',
  REMOTE_REHAB: 'REMOTE_REHAB',
  CLOSED: 'CLOSED',
} as const;

export const CASE_STATUS_ORDER = [
  CASE_STATUSES.INQUIRY_RECEIVED,
  CASE_STATUSES.UNDER_REVIEW,
  CASE_STATUSES.PRE_OP_CLEARANCE,
  CASE_STATUSES.PLAN_CONFIRMED,
  CASE_STATUSES.IN_TREATMENT,
  CASE_STATUSES.ICU_RECOVERY,
  CASE_STATUSES.WARD_RECOVERY,
  CASE_STATUSES.POST_TREATMENT,
  CASE_STATUSES.OUTPATIENT_RECUPERATION,
  CASE_STATUSES.FIT_TO_FLY_CLEARED,
  CASE_STATUSES.REMOTE_REHAB,
  CASE_STATUSES.CLOSED,
] as const;

export const CARE_PATH_TYPES = [
  'UNDECIDED',
  'SECOND_OPINION',
  'DIAGNOSTIC_EVALUATION',
  'NON_SURGICAL_CARE',
  'SURGICAL_PROCEDURE',
] as const;

export type CarePathTypeValue = (typeof CARE_PATH_TYPES)[number];

export const CARE_PATH_LABELS: Record<CarePathTypeValue, string> = {
  UNDECIDED: 'Undecided (Review First)',
  SECOND_OPINION: 'Second Opinion Only',
  DIAGNOSTIC_EVALUATION: 'Tests & Evaluation',
  NON_SURGICAL_CARE: 'Non-Surgical Care',
  SURGICAL_PROCEDURE: 'Surgical / Procedure',
};

export const CASE_STATUS_LABELS: Record<string, string> = {
  INQUIRY_RECEIVED: 'Inquiry Received',
  UNDER_REVIEW: 'Under Review',
  PRE_OP_CLEARANCE: 'Tests & Pre-Treatment Check',
  PLAN_CONFIRMED: 'Plan Confirmed',
  IN_TREATMENT: 'In Treatment',
  ICU_RECOVERY: 'ICU / CCU Recovery',
  WARD_RECOVERY: 'Ward Recovery',
  POST_TREATMENT: 'Post-Treatment',
  OUTPATIENT_RECUPERATION: 'Outpatient Recuperation',
  FIT_TO_FLY_CLEARED: 'Fit-to-Fly Cleared',
  REMOTE_REHAB: 'Remote Tele-Rehab',
  CLOSED: 'Closed',
};

export const CASE_PHASE_GROUPS = [
  { key: 'INQUIRY', label: 'Inquiry & Triage', desc: 'Medical inquiry & specialist review', statuses: ['INQUIRY_RECEIVED', 'UNDER_REVIEW'] },
  { key: 'PRE_OP', label: 'Evaluation, Tests & Plan', desc: 'Diagnostics, opinion & confirmed care plan', statuses: ['PRE_OP_CLEARANCE', 'PLAN_CONFIRMED'] },
  { key: 'TREATMENT', label: 'In Treatment', desc: 'Active therapy, procedure, or clinical care', statuses: ['IN_TREATMENT'] },
  { key: 'RECOVERY', label: 'Hospital Recovery', desc: 'ICU, inpatient ward & post-treatment monitoring', statuses: ['ICU_RECOVERY', 'WARD_RECOVERY', 'POST_TREATMENT'] },
  { key: 'DISCHARGE', label: 'Discharge & Rehab', desc: 'Outpatient care, Fit-to-Fly & remote follow-up', statuses: ['OUTPATIENT_RECUPERATION', 'FIT_TO_FLY_CLEARED', 'REMOTE_REHAB'] },
  { key: 'CLOSED', label: 'Closed', desc: 'Medical journey concluded', statuses: ['CLOSED'] },
] as const;

export function getCasePhaseIndex(status: string): number {
  const idx = CASE_PHASE_GROUPS.findIndex((g) => (g.statuses as readonly string[]).includes(status));
  return idx >= 0 ? idx : 0;
}

// ─── Appointment Types ──────────────────────────────────────────────

export const APPOINTMENT_TYPES = {
  CONSULTATION: 'CONSULTATION',
  SECOND_OPINION: 'SECOND_OPINION',
  DIAGNOSTIC_TESTS: 'DIAGNOSTIC_TESTS',
  PRE_OP_ASSESSMENT: 'PRE_OP_ASSESSMENT',
  THERAPY_SESSION: 'THERAPY_SESSION',
  SURGERY: 'SURGERY',
  POST_OP_REVIEW: 'POST_OP_REVIEW',
} as const;

export const APPOINTMENT_TYPE_LABELS: Record<string, string> = {
  CONSULTATION: 'Consultation',
  SECOND_OPINION: 'Second Opinion',
  DIAGNOSTIC_TESTS: 'Tests & Scans',
  PRE_OP_ASSESSMENT: 'Pre-Treatment Checkup',
  THERAPY_SESSION: 'Therapy / Non-Surgical Care',
  SURGERY: 'Surgery',
  POST_OP_REVIEW: 'Follow-Up Review',
};

// ─── Appointment Statuses ───────────────────────────────────────────

export const APPOINTMENT_STATUSES = {
  SCHEDULED: 'SCHEDULED',
  CONFIRMED: 'CONFIRMED',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  RESCHEDULED: 'RESCHEDULED',
} as const;

export const APPOINTMENT_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: 'Scheduled',
  CONFIRMED: 'Confirmed',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  RESCHEDULED: 'Rescheduled',
};

// ─── Appointment Modes ──────────────────────────────────────────────

export const APPOINTMENT_MODES = {
  TELECONSULTATION: 'TELECONSULTATION',
  IN_PERSON: 'IN_PERSON',
} as const;

export type AppointmentModeType = (typeof APPOINTMENT_MODES)[keyof typeof APPOINTMENT_MODES];

export const APPOINTMENT_MODE_LABELS: Record<string, string> = {
  TELECONSULTATION: 'Video Teleconsultation',
  IN_PERSON: 'In-Person Hospital Visit',
};

// ─── Airline SSR Assistance & Post-Return Follow-Ups ────────────────

export const SSR_ASSISTANCE_CODES = [
  'NONE',
  'WCHR',
  'WCHS',
  'WCHC',
  'MEDA',
] as const;

export type SsrAssistanceCode = (typeof SSR_ASSISTANCE_CODES)[number];

export const SSR_ASSISTANCE_LABELS: Record<SsrAssistanceCode, string> = {
  NONE: 'No Special Airport Assistance',
  WCHR: 'WCHR — Wheelchair (Ramp / Long Distance)',
  WCHS: 'WCHS — Wheelchair (Steps / Cannot Climb Stairs)',
  WCHC: 'WCHC — Wheelchair (Cabin Seat / Immobile)',
  MEDA: 'MEDA — Medical Clearance / Oxygen Support',
};

export const FOLLOW_UP_MILESTONES = [
  'DAY_7',
  'DAY_30',
  'DAY_90',
] as const;

export type FollowUpMilestoneCode = (typeof FOLLOW_UP_MILESTONES)[number];

export const FOLLOW_UP_MILESTONE_LABELS: Record<FollowUpMilestoneCode, string> = {
  DAY_7: 'Day 7 Post-Return Check-In',
  DAY_30: 'Day 30 Recovery Review',
  DAY_90: 'Day 90 Long-Term Outcome Check-In',
};

// ─── Document Categories ────────────────────────────────────────────

export const DOCUMENT_CATEGORIES = {
  PASSPORT: 'PASSPORT',
  VISA: 'VISA',
  VISA_INVITATION_LETTER: 'VISA_INVITATION_LETTER',
  PROFORMA_INVOICE: 'PROFORMA_INVOICE',
  MEDICAL_OPINION: 'MEDICAL_OPINION',
  MEDICAL_REPORT: 'MEDICAL_REPORT',
  PRESCRIPTION: 'PRESCRIPTION',
  FIT_TO_FLY_CERTIFICATE: 'FIT_TO_FLY_CERTIFICATE',
  FRRO_REGISTRATION: 'FRRO_REGISTRATION',
  INSURANCE: 'INSURANCE',
  DISCHARGE_SUMMARY: 'DISCHARGE_SUMMARY',
  TREATMENT_PLAN: 'TREATMENT_PLAN',
  INVOICE: 'INVOICE',
  VISA_LETTER: 'VISA_LETTER',
} as const;

/**
 * Strictly clinical document categories accessible to treating DOCTOR accounts.
 * Excludes KYC/immigration files (PASSPORT, VISA, FRRO_REGISTRATION) and commercial/billing docs.
 */
export const DOCTOR_CLINICAL_DOCUMENT_CATEGORIES = [
  'MEDICAL_REPORT',
  'MEDICAL_OPINION',
  'PRESCRIPTION',
  'DISCHARGE_SUMMARY',
  'FIT_TO_FLY_CERTIFICATE',
  'TREATMENT_PLAN',
] as const;

export function isClinicalDocumentCategory(category: string | null | undefined): boolean {
  return Boolean(
    category &&
      (DOCTOR_CLINICAL_DOCUMENT_CATEGORIES as readonly string[]).includes(category)
  );
}

/**
 * Document categories accessible to linked HOSPITAL IPS desks:
 * clinical care documents plus passport, travel visa, visa invitation letter (VIL),
 * and insurance for intake/VIL workflows.
 * Strictly excludes commercial invoices, proforma estimates, FRRO, and external visa letters.
 */
export const HOSPITAL_ALLOWED_DOCUMENT_CATEGORIES = [
  ...DOCTOR_CLINICAL_DOCUMENT_CATEGORIES,
  'PASSPORT',
  'VISA',
  'VISA_INVITATION_LETTER',
  'INSURANCE',
] as const;

export function isHospitalAllowedDocumentCategory(
  category: string | null | undefined
): boolean {
  return Boolean(
    category &&
      (HOSPITAL_ALLOWED_DOCUMENT_CATEGORIES as readonly string[]).includes(category)
  );
}

export const DOCUMENT_CATEGORY_LABELS: Record<string, string> = {
  PASSPORT: 'Passport',
  VISA: 'Travel Visa',
  VISA_INVITATION_LETTER: 'Visa Invitation Letter (VIL)',
  PROFORMA_INVOICE: 'Pro-Forma Cost Estimate',
  MEDICAL_OPINION: 'Hospital Medical Opinion',
  MEDICAL_REPORT: 'Medical Diagnostic Report',
  PRESCRIPTION: 'Prescription',
  FIT_TO_FLY_CERTIFICATE: 'Fit-to-Fly Certificate',
  FRRO_REGISTRATION: 'FRRO Registration',
  INSURANCE: 'Medical Insurance',
  DISCHARGE_SUMMARY: 'Hospital Discharge Summary',
  TREATMENT_PLAN: 'Treatment Plan',
  INVOICE: 'Invoice',
  VISA_LETTER: 'Visa Letter',
};

// ─── Urgency Levels ─────────────────────────────────────────────────

export const URGENCY_LEVELS = {
  ROUTINE: 'ROUTINE',
  SEMI_URGENT: 'SEMI_URGENT',
  URGENT: 'URGENT',
} as const;

export const URGENCY_LEVEL_LABELS: Record<string, string> = {
  ROUTINE: 'Routine',
  SEMI_URGENT: 'Semi-Urgent',
  URGENT: 'Urgent',
};

// ─── Notification Triggers ──────────────────────────────────────────

export const NOTIFICATION_TRIGGERS = {
  CASE_CREATED: 'CASE_CREATED',
  APPOINTMENT_BOOKED: 'APPOINTMENT_BOOKED',
  APPOINTMENT_REMINDER_24H: 'APPOINTMENT_REMINDER_24H',
  APPOINTMENT_REMINDER_2H: 'APPOINTMENT_REMINDER_2H',
  APPOINTMENT_CANCELLED: 'APPOINTMENT_CANCELLED',
  CASE_STATUS_CHANGE: 'CASE_STATUS_CHANGE',
  DOCUMENT_REQUIRED: 'DOCUMENT_REQUIRED',
  ESCALATION_RAISED: 'ESCALATION_RAISED',
  ARRIVAL_PREFERENCE_UPDATED: 'ARRIVAL_PREFERENCE_UPDATED',
  URGENT_ARRIVAL_REQUESTED: 'URGENT_ARRIVAL_REQUESTED',
  DIRECT_ARRIVAL_ALERT: 'DIRECT_ARRIVAL_ALERT',
  TRANSFER_SCHEDULED: 'TRANSFER_SCHEDULED',
  TRANSFER_UPDATED: 'TRANSFER_UPDATED',
  TRANSFER_REDIRECTED: 'TRANSFER_REDIRECTED',
  TRANSFER_EN_ROUTE: 'TRANSFER_EN_ROUTE',
  TRANSFER_COMPLETED: 'TRANSFER_COMPLETED',
  HOTEL_ARRIVAL_SCHEDULED: 'HOTEL_ARRIVAL_SCHEDULED',
  HOTEL_ARRIVAL_DELAYED: 'HOTEL_ARRIVAL_DELAYED',
  HOTEL_ARRIVAL_EN_ROUTE: 'HOTEL_ARRIVAL_EN_ROUTE',
} as const;

// ─── System Limits ──────────────────────────────────────────────────

export const SYSTEM_LIMITS = {
  MAX_FILE_SIZE_BYTES: 25 * 1024 * 1024, // 25 MB per PRD
  MAX_PATIENTS_PER_MANAGER: 25,
  RATE_LIMIT_GENERAL: 100, // requests per minute
  RATE_LIMIT_AUTH: 20, // requests per minute
  MIN_BCRYPT_ROUNDS: 12,
  JWT_ACCESS_EXPIRY: '15m',
  JWT_REFRESH_EXPIRY_DAYS: 7,
  OTP_LENGTH: 6,
  OTP_EXPIRY_SECONDS: 300,
  MIN_TOUCH_TARGET_PX: 44,
} as const;

// ─── Allowed File Types ─────────────────────────────────────────────

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'application/pdf',
] as const;

export const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.pdf'] as const;

// ─── Days of Week ───────────────────────────────────────────────────

export const DAYS_OF_WEEK = [
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
  'SUN',
] as const;

// ─── Treatment Plan Statuses ────────────────────────────────────────

export const TREATMENT_PLAN_STATUSES = {
  DRAFT: 'DRAFT',
  SENT_TO_PATIENT: 'SENT_TO_PATIENT',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  REVISED: 'REVISED',
} as const;

export const TREATMENT_PLAN_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  SENT_TO_PATIENT: 'Sent to Patient',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
  REVISED: 'Revised',
};

export const TREATMENT_PLAN_ITEM_TYPES = {
  PROCEDURE: 'PROCEDURE',
  CONSULTATION: 'CONSULTATION',
  TEST: 'TEST',
  MEDICATION: 'MEDICATION',
  ROOM_CHARGE: 'ROOM_CHARGE',
  OTHER: 'OTHER',
} as const;

export const TREATMENT_PLAN_ITEM_TYPE_LABELS: Record<string, string> = {
  PROCEDURE: 'Procedure',
  CONSULTATION: 'Consultation',
  TEST: 'Test / Diagnostic',
  MEDICATION: 'Medication',
  ROOM_CHARGE: 'Room Charge',
  OTHER: 'Other',
};

// ─── Invoice Statuses & Types ───────────────────────────────────────

export const INVOICE_STATUSES = {
  DRAFT: 'DRAFT',
  SENT: 'SENT',
  PARTIALLY_PAID: 'PARTIALLY_PAID',
  PAID: 'PAID',
  OVERDUE: 'OVERDUE',
  CANCELLED: 'CANCELLED',
  REFUNDED: 'REFUNDED',
} as const;

export const INVOICE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  SENT: 'Sent',
  PARTIALLY_PAID: 'Partially Paid',
  PAID: 'Paid',
  OVERDUE: 'Overdue',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};

export const INVOICE_TYPES = {
  TREATMENT: 'TREATMENT',
  ACCOMMODATION: 'ACCOMMODATION',
  LOGISTICS: 'LOGISTICS',
  FACILITATION_FEE: 'FACILITATION_FEE',
} as const;

export const INVOICE_TYPE_LABELS: Record<string, string> = {
  TREATMENT: 'Treatment',
  ACCOMMODATION: 'Accommodation',
  LOGISTICS: 'Logistics & Transport',
  FACILITATION_FEE: 'Facilitation Fee',
};

// ─── Payment Methods ────────────────────────────────────────────────

export const PAYMENT_METHODS = {
  CASH: 'CASH',
  BANK_TRANSFER: 'BANK_TRANSFER',
  CARD: 'CARD',
  UPI: 'UPI',
  INTERNATIONAL_WIRE: 'INTERNATIONAL_WIRE',
} as const;

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank Transfer (NEFT/RTGS)',
  CARD: 'Credit / Debit Card',
  UPI: 'UPI',
  INTERNATIONAL_WIRE: 'International Wire Transfer',
};

// ─── Transfer Types & Statuses ──────────────────────────────────────

export const TRANSFER_TYPES = {
  AIRPORT_PICKUP: 'AIRPORT_PICKUP',
  AIRPORT_DROP: 'AIRPORT_DROP',
  HOSPITAL_TRANSFER: 'HOSPITAL_TRANSFER',
  HOTEL_TRANSFER: 'HOTEL_TRANSFER',
} as const;

export const TRANSFER_TYPE_LABELS: Record<string, string> = {
  AIRPORT_PICKUP: 'Airport Pickup',
  AIRPORT_DROP: 'Airport Drop',
  HOSPITAL_TRANSFER: 'Hospital Transfer',
  HOTEL_TRANSFER: 'Hotel Transfer',
};

export const TRANSFER_STATUSES = {
  SCHEDULED: 'SCHEDULED',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;

export const TRANSFER_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const VEHICLE_TYPES = ['SEDAN', 'SUV', 'AMBULANCE', 'VAN', 'MINIBUS'] as const;

export const TRANSFER_DESTINATION_TYPES = [
  'GUEST_HOUSE',
  'HOTEL',
  'HOSPITAL_DIRECT',
  'AIRPORT',
  'OTHER',
] as const;

export type TransferDestinationTypeValue = (typeof TRANSFER_DESTINATION_TYPES)[number];

export const TRANSFER_DESTINATION_LABELS: Record<TransferDestinationTypeValue, string> = {
  GUEST_HOUSE: 'Guest House',
  HOTEL: 'Recovery Hotel',
  HOSPITAL_DIRECT: 'Direct to Hospital / Doctor',
  AIRPORT: 'Airport',
  OTHER: 'Other Location',
};

export const TRANSFER_ROUTING_REASONS = [
  'STANDARD_RECOVERY_STAY',
  'PATIENT_REQUEST',
  'CLINICAL_URGENCY',
  'SAME_DAY_APPOINTMENT',
  'COORDINATOR_DECISION',
] as const;

export type TransferRoutingReasonValue = (typeof TRANSFER_ROUTING_REASONS)[number];

export const TRANSFER_ROUTING_REASON_LABELS: Record<TransferRoutingReasonValue, string> = {
  STANDARD_RECOVERY_STAY: 'Standard Stay Check-in',
  PATIENT_REQUEST: 'Requested by Patient',
  CLINICAL_URGENCY: 'Urgent Medical Review',
  SAME_DAY_APPOINTMENT: 'Same-Day Appointment',
  COORDINATOR_DECISION: 'Coordinator Decision',
};

// ─── Visa Letter Statuses ───────────────────────────────────────────

export const VISA_LETTER_STATUSES = {
  REQUESTED: 'REQUESTED',
  GENERATED: 'GENERATED',
  SENT: 'SENT',
  EXPIRED: 'EXPIRED',
} as const;

export const VISA_LETTER_STATUS_LABELS: Record<string, string> = {
  REQUESTED: 'Requested',
  GENERATED: 'Generated',
  SENT: 'Sent to Patient',
  EXPIRED: 'Expired',
};

// ─── Follow-Up Types & Statuses ─────────────────────────────────────

export const FOLLOW_UP_TYPES = {
  IN_PERSON: 'IN_PERSON',
  VIDEO_CALL: 'VIDEO_CALL',
  PHONE_CALL: 'PHONE_CALL',
} as const;

export const FOLLOW_UP_TYPE_LABELS: Record<string, string> = {
  IN_PERSON: 'In-Person Visit',
  VIDEO_CALL: 'Video Consultation',
  PHONE_CALL: 'Phone Call',
};

export const FOLLOW_UP_STATUSES = {
  SCHEDULED: 'SCHEDULED',
  COMPLETED: 'COMPLETED',
  MISSED: 'MISSED',
  CANCELLED: 'CANCELLED',
} as const;

export const FOLLOW_UP_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: 'Scheduled',
  COMPLETED: 'Completed',
  MISSED: 'Missed',
  CANCELLED: 'Cancelled',
};

// ─── Discharge Condition ────────────────────────────────────────────

export const DISCHARGE_CONDITIONS = ['STABLE', 'IMPROVED', 'CRITICAL', 'UNCHANGED'] as const;

export const DISCHARGE_CONDITION_LABELS: Record<string, string> = {
  STABLE: 'Stable',
  IMPROVED: 'Improved',
  CRITICAL: 'Critical',
  UNCHANGED: 'Unchanged',
};

// ─── Accommodation Partner Types ────────────────────────────────────

export const PARTNER_TYPES = {
  HOTEL: 'HOTEL',
} as const;

export const PARTNER_TYPE_LABELS: Record<string, string> = {
  HOTEL: 'Partner Hotel',
};

// ─── Currency Formatting ────────────────────────────────────────────

export function formatCurrency(amount: number | string, currency = 'INR'): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  if (isNaN(num)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(num);
}

// ─── Invoice Number Generator ───────────────────────────────────────

export function generateInvoiceNumber(prefix: string, sequenceNum: number): string {
  const year = new Date().getFullYear();
  const padded = String(sequenceNum).padStart(5, '0');
  return `${prefix}-${year}-${padded}`;
}

// ─── Leads CRM & B2B Referral Partners ──────────────────────────────

export const LEAD_STATUS_LABELS: Record<string, string> = {
  NEW: 'New Inquiry',
  CONTACTED: 'Contacted',
  MEDICAL_RECORDS_REQUESTED: 'Records Requested',
  CLINICAL_REVIEW: 'Clinical Review',
  QUOTE_SHARED: 'Quote Shared',
  NURTURING: 'Nurturing',
  QUALIFIED: 'Qualified',
  CONVERTED: 'Converted',
  LOST: 'Lost',
};

export const LEAD_SOURCE_LABELS: Record<string, string> = {
  WEBSITE_INQUIRY: 'Website Inquiry',
  WHATSAPP: 'WhatsApp',
  PHONE_CALL: 'Phone Call',
  B2B_PARTNER: 'B2B Partner',
  DOCTOR_REFERRAL: 'Doctor Referral',
  EMBASSY_SPONSOR: 'Embassy / Ministry',
  META_GOOGLE_ADS: 'Meta / Google Ads',
  EMAIL_CAMPAIGN: 'Email Campaign',
  WALK_IN: 'Walk-In',
};

export const LEAD_LOST_REASON_LABELS: Record<string, string> = {
  PRICE_TOO_HIGH: 'Treatment / Travel Cost Too High',
  CHOSE_COMPETITOR: 'Chose Another Hospital / Country',
  VISA_DENIED_OR_PASSPORT: 'Visa Denied or Passport Unavailable',
  MEDICAL_UNFIT: 'Medically Unfit for Travel / Surgery',
  NO_RESPONSE: 'Unresponsive After Follow-Ups',
  DUPLICATE: 'Duplicate Inquiry',
  TIMELINE_POSTPONED: 'Treatment Postponed Indefinitely',
  OTHER: 'Other',
};

export const MVT_SPECIALTY_OPTIONS = [
  { value: 'CARDIOLOGY', label: 'Cardiology & Cardiac Surgery' },
  { value: 'ONCOLOGY', label: 'Oncology & Surgical Oncology' },
  { value: 'ORTHOPEDICS', label: 'Orthopedics & Joint Replacement' },
  { value: 'NEUROSURGERY', label: 'Neurosurgery & Spine' },
  { value: 'TRANSPLANT', label: 'Organ & Bone Marrow Transplant' },
  { value: 'IVF', label: 'IVF & Reproductive Medicine' },
  { value: 'GENERAL', label: 'General Surgery & Multi-Specialty' },
] as const;

export const COMMON_LANGUAGES = [
  'English',
  'Uzbek',
  'Russian',
  'Arabic',
  'French',
  'Hindi',
  'Urdu',
  'Bengali',
  'Swahili',
  'Somali',
  'Amharic',
  'Portuguese',
  'Spanish',
] as const;
