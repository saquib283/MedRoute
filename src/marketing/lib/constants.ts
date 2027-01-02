/**
 * Single source of truth mirrored from MedRoute (src/lib/constants.ts & leads-crm-schemas.ts).
 */

export const SPECIALTY_SLUGS = [
  'cardiology',
  'oncology',
  'orthopedics',
  'neurosurgery',
  'transplant',
  'ivf',
  'general',
] as const;

export type SpecialtySlug = (typeof SPECIALTY_SLUGS)[number];

export const SPECIALTY_CODE_BY_SLUG: Record<SpecialtySlug, SpecialtyCode> = {
  cardiology: 'CARDIOLOGY',
  oncology: 'ONCOLOGY',
  orthopedics: 'ORTHOPEDICS',
  neurosurgery: 'NEUROSURGERY',
  transplant: 'TRANSPLANT',
  ivf: 'IVF',
  general: 'GENERAL',
};

export const MVT_SPECIALTY_CODES = [
  'CARDIOLOGY',
  'ONCOLOGY',
  'ORTHOPEDICS',
  'NEUROSURGERY',
  'TRANSPLANT',
  'IVF',
  'GENERAL',
] as const;

export type SpecialtyCode = (typeof MVT_SPECIALTY_CODES)[number];

export const LEAD_URGENCY_LEVELS = [
  'ROUTINE',
  'SEMI_URGENT',
  'URGENT',
] as const;

export type LeadUrgencyLevel = (typeof LEAD_URGENCY_LEVELS)[number];

export const PREFERRED_TRAVEL_WINDOWS = [
  'IMMEDIATE_7D',
  'WITHIN_30D',
  'WITHIN_90D',
  'EXPLORING',
] as const;

export type PreferredTravelWindow = (typeof PREFERRED_TRAVEL_WINDOWS)[number];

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

export const DIAL_CODE_OPTIONS = [
  { code: '+998', label: 'UZ +998' },
  { code: '+7', label: 'RU/KZ +7' },
  { code: '+971', label: 'AE +971' },
  { code: '+968', label: 'OM +968' },
  { code: '+966', label: 'SA +966' },
  { code: '+974', label: 'QA +974' },
  { code: '+965', label: 'KW +965' },
  { code: '+973', label: 'BH +973' },
  { code: '+992', label: 'TJ +992' },
  { code: '+996', label: 'KG +996' },
  { code: '+254', label: 'KE +254' },
  { code: '+234', label: 'NG +234' },
  { code: '+251', label: 'ET +251' },
  { code: '+880', label: 'BD +880' },
  { code: '+91', label: 'IN +91' },
  { code: '+44', label: 'UK +44' },
  { code: '+1', label: 'US/CA +1' },
] as const;

export const PUBLIC_STATIC_PATHS = [
  '',
  '/treatments',
  '/hospitals',
  '/how-it-works',
  '/estimate',
  '/partners',
  '/contact',
  '/terms',
  '/privacy',
] as const;
