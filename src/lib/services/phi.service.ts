/**
 * Afzal Healthcare — Shared ePHI Projection & Safe Decryption Service
 * Normalizes decrypted passport numbers and clinical medicalProfile payloads across portal APIs.
 */

import { decrypt, DecryptionTamperError } from '@/lib/auth/crypto';
import { decryptMedicalProfile } from '@/lib/api/phi-encryption';
import type { TravelLogisticsPayload } from '@/lib/validation/lifecycle-schemas';

/**
 * Safely decrypt an encrypted string field, returning '[DECRYPTION_ERROR]' on GCM tamper failure.
 */
export function safeDecryptString(val: string | null | undefined): string {
  if (!val) return '';
  try {
    return decrypt(val);
  } catch (err) {
    if (err instanceof DecryptionTamperError) {
      console.error('[ePHI Tamper Alert] Failed to decrypt string field');
      return '[DECRYPTION_ERROR]';
    }
    return '';
  }
}

/**
 * Decrypt (if encrypted) and mask a passport number for oversight/list views, revealing at most the last 4 characters.
 */
export function maskPassportNumber(rawOrEncrypted: string | null | undefined): string {
  const plain = safeDecryptString(rawOrEncrypted);
  if (!plain || plain === '[DECRYPTION_ERROR]') return '—';
  if (plain.length <= 4) return '****';
  return `${'*'.repeat(plain.length - 4)}${plain.slice(-4)}`;
}

/**
 * Format a patient record for API responses by decrypting (or masking) passportNo and decrypting medicalProfile arrays.
 */
export function formatPatientForViewer<T extends Record<string, unknown>>(
  patient: T,
  options: { maskPassport?: boolean } = {}
): T {
  const result: Record<string, unknown> = { ...patient };
  if ('passportNo' in result && typeof result.passportNo === 'string') {
    result.passportNo = options.maskPassport
      ? maskPassportNumber(result.passportNo)
      : safeDecryptString(result.passportNo);
  }
  if ('medicalProfile' in result && result.medicalProfile) {
    result.medicalProfile = decryptMedicalProfile(
      result.medicalProfile as Parameters<typeof decryptMedicalProfile>[0]
    );
  }
  return result as T;
}

/**
 * Format Case.travelLogistics for JSON API responses by masking all MED-X attendant passport numbers.
 */
export function formatTravelLogisticsForViewer(
  raw: unknown,
  options: { maskPassport?: boolean } = { maskPassport: true }
): TravelLogisticsPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const parsed = raw as TravelLogisticsPayload;
  const mask = options.maskPassport ?? true;
  if (!Array.isArray(parsed.attendants)) {
    return { ...parsed };
  }

  return {
    ...parsed,
    attendants: parsed.attendants.map((att) => ({
      fullName: att.fullName,
      passportNo: mask ? maskPassportNumber(att.passportNo) : safeDecryptString(att.passportNo),
      relation: att.relation,
    })),
  };
}

/**
 * Mask patient and attendant passport numbers inside a VisaAssistance record for API responses.
 */
export function maskVisaAssistancePassports<T extends Record<string, unknown>>(
  record: T
): T {
  const result: Record<string, unknown> = { ...record };
  if ('passportNumber' in result && typeof result.passportNumber === 'string' && result.passportNumber) {
    result.passportNumber = maskPassportNumber(result.passportNumber);
  }
  if (Array.isArray(result.attendantDetails)) {
    result.attendantDetails = result.attendantDetails.map((entry) => {
      if (!entry || typeof entry !== 'object') return entry;
      const att = entry as Record<string, unknown>;
      return {
        ...att,
        ...(typeof att.passport === 'string' && att.passport
          ? { passport: maskPassportNumber(att.passport) }
          : {}),
      };
    });
  }
  return result as T;
}

/**
 * Project a Patient record for treating DOCTOR viewers:
 * keeps decrypted clinical fields and omits KYC passport numbers, expiry dates,
 * commercial currency, coordinator assignment, direct email/phone, and emergency contact.
 */
export function sanitizePatientForDoctor<T extends Record<string, unknown>>(
  patient: T
): Record<string, unknown> {
  const formatted = formatPatientForViewer(patient, { maskPassport: true });
  const rest: Record<string, unknown> = { ...formatted };
  delete rest.passportNo;
  delete rest.passportExpiry;
  delete rest.countryCode;
  delete rest.preferredCurrency;
  delete rest.assignedManagerId;
  delete rest.emergencyContact;

  if (rest.user && typeof rest.user === 'object' && !Array.isArray(rest.user)) {
    const userObj = rest.user as Record<string, unknown>;
    rest.user = {
      ...(userObj.fullName !== undefined ? { fullName: userObj.fullName } : {}),
    };
  }

  return rest;
}

/**
 * Project Case.travelLogistics for treating DOCTOR viewers:
 * keeps only outbound flight / aviation medical readiness fields required for Fit-to-Fly
 * (strips passport expiry, MED-X attendant names/passports, FRRO/visa numbers, arrival/pickup info).
 */
export function sanitizeTravelLogisticsForDoctor(
  raw: unknown
): Partial<TravelLogisticsPayload> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const parsed = raw as TravelLogisticsPayload;
  const clinicalAviation: Partial<TravelLogisticsPayload> = {};
  if (parsed.departureFlightNo !== undefined) {
    clinicalAviation.departureFlightNo = parsed.departureFlightNo;
  }
  if (parsed.departureAt !== undefined) {
    clinicalAviation.departureAt = parsed.departureAt;
  }
  if (parsed.wheelchairSsrCode !== undefined) {
    clinicalAviation.wheelchairSsrCode = parsed.wheelchairSsrCode;
  }

  return Object.keys(clinicalAviation).length > 0 ? clinicalAviation : null;
}

/**
 * Project TreatmentPlan JSON for treating DOCTOR viewers:
 * removes commercial package pricing (estimatedCostUsd, depositRequiredUsd, currency)
 * while retaining clinical diagnosis, procedure, LOS days, opinion notes, and consent status.
 */
export function sanitizeTreatmentPlanForDoctor<T extends Record<string, unknown>>(
  raw: T | null | undefined
): Omit<T, 'estimatedCostUsd' | 'depositRequiredUsd' | 'currency'> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const copy = { ...raw } as Record<string, unknown>;
  delete copy.estimatedCostUsd;
  delete copy.depositRequiredUsd;
  delete copy.currency;
  return copy as Omit<T, 'estimatedCostUsd' | 'depositRequiredUsd' | 'currency'>;
}

/**
 * Project a full Case record for treating DOCTOR viewers by applying clinical-only scoping
 * across nested patient, treatmentPlan, and travelLogistics while stripping financial,
 * coordinator, escalation, referral, and travel date fields.
 */
export function sanitizeCaseForDoctor<T extends Record<string, unknown>>(
  caseRecord: T
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...caseRecord };
  delete result.managerId;
  delete result.notes;
  delete result.totalEstimatedCost;
  delete result.totalBilledAmount;
  delete result.totalPaidAmount;
  delete result.referralPartnerId;
  delete result.escalationNote;
  delete result.arrivalDate;
  delete result.departureDate;

  if (result.patient && typeof result.patient === 'object' && !Array.isArray(result.patient)) {
    result.patient = sanitizePatientForDoctor(result.patient as Record<string, unknown>);
  }
  if ('treatmentPlan' in result) {
    result.treatmentPlan =
      result.treatmentPlan && typeof result.treatmentPlan === 'object'
        ? sanitizeTreatmentPlanForDoctor(result.treatmentPlan as Record<string, unknown>)
        : null;
  }
  if ('travelLogistics' in result) {
    result.travelLogistics = sanitizeTravelLogisticsForDoctor(result.travelLogistics);
  }
  return result;
}
