/**
 * Afzal Healthcare — Partner Hotel Onboarding Helpers & Validation
 * Shared pure utilities for hotel creation, image URL sanitization,
 * phone country-code decomposition, and commercial fee breakdown.
 */

export const DEFAULT_HOTEL_COVER_IMAGE =
  'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80';

export const MAX_HOTEL_IMAGES = 15;
export const MAX_HOTEL_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per photo
export const ALLOWED_HOTEL_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
export const ALLOWED_HOTEL_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const;
export const ACCOMMODATION_MEDIA_URL_PREFIX = '/api/v1/accommodations/media/';
export const ACCOMMODATION_MEDIA_FILENAME_REGEX =
  /^hotel_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/i;

export interface CuratedHotelPhoto {
  id: 'exterior' | 'recoverySuite' | 'accessibleBath' | 'diningLounge';
  url: string;
}

export const CURATED_HOTEL_PHOTOS: readonly CuratedHotelPhoto[] = [
  {
    id: 'exterior',
    url: 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'recoverySuite',
    url: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'accessibleBath',
    url: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'diningLounge',
    url: 'https://images.unsplash.com/photo-1542314831-068cd1dbfeeb?auto=format&fit=crop&w=1200&q=80',
  },
];

export const CLINICAL_HOTEL_AMENITIES = [
  'Wheelchair Accessible',
  'ICU Nurse On-Call',
  '24/7 Duty Nurse',
  'Post-Op Recliner Beds',
  'Oxygen Cylinder Support',
  'HEPA-Filtered Rooms',
] as const;

export const HOSPITALITY_HOTEL_AMENITIES = [
  'Halal Certified Kitchen',
  'Airport Ambulance Shuttle',
  'Kitchenette',
  'Translator Support',
] as const;

export const PRESET_HOTEL_AMENITIES = [
  ...CLINICAL_HOTEL_AMENITIES,
  ...HOSPITALITY_HOTEL_AMENITIES,
] as const;

const SAFE_IMAGE_URL_REGEX = /^https?:\/\//i;
const SINGLE_SLASH_PATH_REGEX = /^\/(?!\/)/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validate whether an image URL matches the backend safe-URL allowlist
 * (`https://`, `http://`, or root-relative `/path`, blocking `javascript:`, `data:`, `//`).
 */
export function isSafeHotelImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return SAFE_IMAGE_URL_REGEX.test(trimmed) || SINGLE_SLASH_PATH_REGEX.test(trimmed);
}

/**
 * Return a CSS/img-safe image URL or null when invalid.
 */
export function sanitizeHotelImageUrl(url: string | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (isSafeHotelImageUrl(trimmed)) {
    return trimmed.replace(/["'()\\]/g, '');
  }
  return null;
}

/**
 * Extract the validated managed accommodation media filename from a stored URL, or null.
 */
export function extractAccommodationMediaFilename(url: string | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith(ACCOMMODATION_MEDIA_URL_PREFIX)) return null;
  const remainder = trimmed.slice(ACCOMMODATION_MEDIA_URL_PREFIX.length);
  if (!remainder || remainder.includes('/') || remainder.includes('\\') || remainder.includes('..')) {
    return null;
  }
  return ACCOMMODATION_MEDIA_FILENAME_REGEX.test(remainder) ? remainder : null;
}

/**
 * Check whether an image URL points to a locally uploaded accommodation media asset.
 */
export function isManagedAccommodationMediaUrl(url: string | undefined): boolean {
  return extractAccommodationMediaFilename(url) !== null;
}

/**
 * Split a full international phone number (e.g. `+911126110202`) into matching
 * country calling code + local subscriber portion using longest-prefix matching.
 */
export function parseInternationalPhone(
  rawPhone: string,
  knownCodes: ReadonlyArray<{ code: string }>
): { countryCode: string; nationalNumber: string } {
  const compact = rawPhone.trim().replace(/\s+/g, '');
  if (!compact) {
    return { countryCode: '+91', nationalNumber: '' };
  }

  const sortedCodes = [...knownCodes]
    .map((entry) => entry.code)
    .filter((code, idx, arr) => arr.indexOf(code) === idx)
    .sort((a, b) => b.length - a.length);

  for (const code of sortedCodes) {
    if (compact.startsWith(code)) {
      return {
        countryCode: code,
        nationalNumber: compact.slice(code.length).replace(/^[\s-]+/, ''),
      };
    }
  }

  return {
    countryCode: '+91',
    nationalNumber: compact.replace(/^\+/, '').replace(/[^\d\s-]/g, ''),
  };
}

/**
 * Recombine country calling code and national digits into a compact contact string.
 * Returns null if the subscriber digits portion is empty.
 */
export function combineInternationalPhone(
  countryCode: string,
  nationalNumber: string
): string | null {
  const digits = nationalNumber.replace(/[^\d]/g, '');
  if (!digits) return null;
  const normalizedCode = countryCode.startsWith('+') ? countryCode : `+${countryCode}`;
  return `${normalizedCode} ${nationalNumber.trim()}`.replace(/\s+/g, ' ').trim();
}

export interface HotelCommercialSummary {
  validRate: boolean;
  nightlyRateUsd: number;
  commissionPercent: number;
  commissionPerNightUsd: number;
  partnerNetPerNightUsd: number;
  fiveNightGrossUsd: number;
  fiveNightCommissionUsd: number;
  fiveNightPartnerNetUsd: number;
}

function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/**
 * Compute per-night and illustrative 5-night medical recovery stay economics in USD.
 */
export function calculateHotelCommercials(
  rawNightlyRateUsd: string | number,
  rawCommissionPercent: string | number
): HotelCommercialSummary {
  const rate =
    typeof rawNightlyRateUsd === 'number'
      ? rawNightlyRateUsd
      : rawNightlyRateUsd.trim() === ''
        ? NaN
        : Number(rawNightlyRateUsd);
  const fee =
    typeof rawCommissionPercent === 'number'
      ? rawCommissionPercent
      : rawCommissionPercent.trim() === ''
        ? NaN
        : Number(rawCommissionPercent);

  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 0;
  const safeFee = Number.isFinite(fee) ? Math.min(100, Math.max(0, fee)) : 0;

  const commissionPerNightUsd = roundMoney((safeRate * safeFee) / 100);
  const partnerNetPerNightUsd = roundMoney(Math.max(0, safeRate - commissionPerNightUsd));

  return {
    validRate: safeRate > 0,
    nightlyRateUsd: roundMoney(safeRate),
    commissionPercent: roundMoney(safeFee),
    commissionPerNightUsd,
    partnerNetPerNightUsd,
    fiveNightGrossUsd: roundMoney(safeRate * 5),
    fiveNightCommissionUsd: roundMoney(commissionPerNightUsd * 5),
    fiveNightPartnerNetUsd: roundMoney(partnerNetPerNightUsd * 5),
  };
}

export type HotelFormErrorCode =
  | 'nameRequired'
  | 'nameTooLong'
  | 'cityRequired'
  | 'cityTooLong'
  | 'addressRequired'
  | 'addressTooLong'
  | 'distanceInvalid'
  | 'starInvalid'
  | 'rateInvalid'
  | 'feeInvalid'
  | 'emailInvalid'
  | 'descriptionTooLong'
  | 'imagesInvalid'
  | 'imagesTooMany';

export type HotelFormFieldName =
  | 'name'
  | 'city'
  | 'address'
  | 'distanceKm'
  | 'starRating'
  | 'nightlyRateUsd'
  | 'commissionPercent'
  | 'contactEmail'
  | 'description'
  | 'images';

export interface PartnerHotelDraftInput {
  name: string;
  city: string;
  address: string;
  distanceKm: string;
  starRating: string;
  nightlyRateUsd: string;
  commissionPercent: string;
  contactEmail: string;
  description: string;
  images: string[];
}

/**
 * Validate partner hotel draft form fields before submitting to POST /api/v1/accommodations.
 * Returns a map of field names to i18n error code identifiers.
 */
export function validatePartnerHotelDraft(
  draft: PartnerHotelDraftInput
): Partial<Record<HotelFormFieldName, HotelFormErrorCode>> {
  const errors: Partial<Record<HotelFormFieldName, HotelFormErrorCode>> = {};

  const trimmedName = draft.name.trim();
  if (!trimmedName) errors.name = 'nameRequired';
  else if (trimmedName.length > 200) errors.name = 'nameTooLong';

  const trimmedCity = draft.city.trim();
  if (!trimmedCity) errors.city = 'cityRequired';
  else if (trimmedCity.length > 120) errors.city = 'cityTooLong';

  const trimmedAddress = draft.address.trim();
  if (!trimmedAddress) errors.address = 'addressRequired';
  else if (trimmedAddress.length > 500) errors.address = 'addressTooLong';

  if (draft.distanceKm.trim() !== '') {
    const dist = Number(draft.distanceKm);
    if (!Number.isFinite(dist) || dist < 0 || dist > 500) {
      errors.distanceKm = 'distanceInvalid';
    }
  }

  if (draft.starRating.trim() !== '') {
    const stars = Number(draft.starRating);
    if (!Number.isFinite(stars) || stars < 1 || stars > 5) {
      errors.starRating = 'starInvalid';
    }
  }

  const rate = draft.nightlyRateUsd.trim() === '' ? NaN : Number(draft.nightlyRateUsd);
  if (!Number.isFinite(rate) || rate <= 0) {
    errors.nightlyRateUsd = 'rateInvalid';
  }

  if (draft.commissionPercent.trim() !== '') {
    const fee = Number(draft.commissionPercent);
    if (!Number.isFinite(fee) || fee < 0 || fee > 100) {
      errors.commissionPercent = 'feeInvalid';
    }
  }

  const trimmedEmail = draft.contactEmail.trim();
  if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
    errors.contactEmail = 'emailInvalid';
  }

  if (draft.description.trim().length > 5000) {
    errors.description = 'descriptionTooLong';
  }

  if (draft.images.length > MAX_HOTEL_IMAGES) {
    errors.images = 'imagesTooMany';
  } else if (draft.images.some((url) => !isSafeHotelImageUrl(url))) {
    errors.images = 'imagesInvalid';
  }

  return errors;
}
