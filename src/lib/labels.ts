/**
 * Afzal Healthcare — MediRoute India
 * Centralized human-readable enum labels and plain-language patient glossary helpers.
 */

import {
  APPOINTMENT_MODE_LABELS,
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TYPE_LABELS,
  CASE_STATUS_LABELS,
  DISCHARGE_CONDITION_LABELS,
  DOCUMENT_CATEGORY_LABELS,
  FOLLOW_UP_STATUS_LABELS,
  FOLLOW_UP_TYPE_LABELS,
  INVOICE_STATUS_LABELS,
  INVOICE_TYPE_LABELS,
  LEAD_LOST_REASON_LABELS,
  LEAD_SOURCE_LABELS,
  LEAD_STATUS_LABELS,
  PARTNER_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  TRANSFER_STATUS_LABELS,
  TRANSFER_TYPE_LABELS,
  TREATMENT_PLAN_ITEM_TYPE_LABELS,
  TREATMENT_PLAN_STATUS_LABELS,
  URGENCY_LEVEL_LABELS,
  VISA_LETTER_STATUS_LABELS,
} from './constants';

export const STATUS_LABELS: Record<string, string> = {
  ...CASE_STATUS_LABELS,
  ...TREATMENT_PLAN_STATUS_LABELS,
  ...INVOICE_STATUS_LABELS,
  ...APPOINTMENT_STATUS_LABELS,
  ...TRANSFER_STATUS_LABELS,
  ...VISA_LETTER_STATUS_LABELS,
  ...FOLLOW_UP_STATUS_LABELS,
  ...DISCHARGE_CONDITION_LABELS,
  ...LEAD_STATUS_LABELS,
  QUEUED: 'Waiting to Send',
  SENDING: 'Sending Now',
  ACTION_REQUIRED: 'Action Needed',
  SUBMITTED: 'Submitted',
  PENDING: 'Pending Review',
  PENDING_REVIEW: 'Pending Review',
  PENDING_DOCUMENTS: 'Documents Required',
  APPROVED: 'Approved',
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  BOOKED: 'Booked',
  CHECKED_IN: 'Checked In',
  CHECKED_OUT: 'Checked Out',
  OPEN: 'Open',
  IN_REVIEW: 'Under Review',
  RESOLVED: 'Resolved',
  ESCALATED: 'Escalated',
  DUE_WITHIN_24H: 'Due Within 24h',
  OVERDUE_STATUTORY: 'Overdue (>24h)',
  SUBMITTED_ON_TIME: 'Submitted On Time',
  SUBMITTED_LATE: 'Submitted Late',
  NOT_ARRIVED: 'Awaiting Arrival',
};

export const ROLE_LABELS: Record<string, string> = {
  PATIENT: 'Patient',
  DOCTOR: 'Doctor',
  ADMIN: 'Administrator',
  MANAGER: 'Case Coordinator',
  HOSPITAL: 'Hospital Desk',
  HOTEL: 'Partner Hotel',
  LEADS_ACTIVE: 'Active Prospective Patients',
  ALL_PATIENTS: 'All Registered Patients',
  ALL_STAFF: 'All Clinical & Operations Staff',
};

export const TEMPERATURE_LABELS: Record<string, string> = {
  HOT: 'High Priority',
  WARM: 'Warm Follow-Up',
  COLD: 'Long-Term Nurture',
};

export const URGENCY_LABELS: Record<string, string> = {
  ...URGENCY_LEVEL_LABELS,
  EMERGENCY: 'Emergency',
};

export const CONSENT_TYPE_LABELS: Record<string, string> = {
  HIPAA_AUTHORIZATION: 'Medical Privacy Authorization (HIPAA)',
  TREATMENT_PLAN_ACCEPTANCE: 'Treatment Plan Agreement',
  MEDICAL_VISA_DECLARATION: 'Medical Visa Support Declaration',
  TELEMEDICINE_CONSENT: 'Video Consultation Consent',
  DATA_PROCESSING_DPDP: 'Personal Data Protection Consent (DPDP)',
  ORGAN_TRANSPLANT_NOC: 'Organ Transplant Regulatory NOC (THOTA)',
};

export const COMBINED_DOMAIN_LABELS: Record<string, string> = {
  ...STATUS_LABELS,
  ...ROLE_LABELS,
  ...TEMPERATURE_LABELS,
  ...URGENCY_LABELS,
  ...CONSENT_TYPE_LABELS,
  ...APPOINTMENT_TYPE_LABELS,
  ...APPOINTMENT_MODE_LABELS,
  ...DOCUMENT_CATEGORY_LABELS,
  ...INVOICE_TYPE_LABELS,
  ...PAYMENT_METHOD_LABELS,
  ...TRANSFER_TYPE_LABELS,
  ...FOLLOW_UP_TYPE_LABELS,
  ...TREATMENT_PLAN_ITEM_TYPE_LABELS,
  ...PARTNER_TYPE_LABELS,
  ...LEAD_SOURCE_LABELS,
  ...LEAD_LOST_REASON_LABELS,
};

function titleCaseFallback(raw: string): string {
  return raw
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function humanizeStatus(status: string | null | undefined): string {
  if (!status) return '—';
  return COMBINED_DOMAIN_LABELS[status] || titleCaseFallback(status);
}

export function humanizeRole(role: string | null | undefined): string {
  if (!role) return '—';
  return ROLE_LABELS[role] || titleCaseFallback(role);
}

export function humanizeLabel(value: string | null | undefined): string {
  if (!value) return '—';
  return COMBINED_DOMAIN_LABELS[value] || titleCaseFallback(value);
}

/**
 * Plain-language patient glossary for cross-border healthcare & Indian regulatory terms.
 */
export const MEDICAL_GLOSSARY: Record<string, { term: string; plainEnglish: string }> = {
  FRRO: {
    term: 'FRRO Form C',
    plainEnglish:
      'Mandatory foreign patient registration with India’s Foreigners Regional Registration Office (handled by your hospital & coordinator within 24 hours of arrival).',
  },
  THOTA: {
    term: 'THOTA Compliance',
    plainEnglish:
      'Government approval under India’s Transplantation of Human Organs and Tissues Act verifying legal family-donor eligibility before transplant surgery.',
  },
  PAC: {
    term: 'PAC (Pre-Anaesthesia Check)',
    plainEnglish:
      'Standard fitness exam with the anaesthesiologist before surgery to confirm heart, lung, and blood test readiness.',
  },
  VIL: {
    term: 'VIL (Visa Invitation Letter)',
    plainEnglish:
      'Official stamped letter from your Indian hospital needed by the Indian Embassy to issue your Medical Visa.',
  },
  MDT: {
    term: 'MDT Review',
    plainEnglish:
      'Multi-disciplinary team review where surgeons, physicians, and anaesthesiologists jointly verify your treatment plan.',
  },
  DICOM: {
    term: 'DICOM Scans',
    plainEnglish:
      'Original high-resolution CT, MRI, or X-ray hospital imaging files (or exported PDF/image copies of your scan reports).',
  },
  DAPT: {
    term: 'DAPT',
    plainEnglish:
      'Dual Antiplatelet Therapy — two blood-thinning medicines prescribed after heart stents to keep arteries open.',
  },
  DES: {
    term: 'DES (Drug-Eluting Stent)',
    plainEnglish:
      'A tiny medicine-coated mesh tube placed inside a narrowed heart artery to restore healthy blood flow.',
  },
  WCHR: {
    term: 'Airport Assistance Codes (WCHR / WCHS / WCHC / MEDA)',
    plainEnglish:
      'Standard airline assistance codes ranging from ramp wheelchair help (WCHR) to full cabin support or medical oxygen clearance (MEDA).',
  },
  DSAR: {
    term: 'Personal Health Data Export',
    plainEnglish:
      'A downloadable archive of all records, consents, and case history stored on the platform for your personal review.',
  },
  FIT_TO_FLY: {
    term: 'Fit-to-Fly Clearance (IATA MEDIF)',
    plainEnglish:
      'Your treating surgeon’s written medical clearance confirming you are safe to fly home commercially after recovery.',
  },
  ePHI: {
    term: 'Protected Health Information (ePHI)',
    plainEnglish:
      'Your encrypted medical reports, prescriptions, and passport identity stored with strict healthcare privacy controls.',
  },
};
