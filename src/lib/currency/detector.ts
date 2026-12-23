/**
 * MediRoute India — Country & Currency Detection Engine
 * Multi-tier resolution: User choice (Cookie/Storage) -> Logged-in Patient Nationality -> GeoIP / Headers -> Timezone heuristic -> Default.
 */

import { COUNTRIES, SUPPORTED_CURRENCIES, getCountryForNationality } from './currencies';
import { CountryMeta, CurrencyCode } from './types';

/**
 * Timezone-to-Country mapping heuristic for browser client detection
 */
const TIMEZONE_COUNTRY_MAP: Record<string, string> = {
  'Africa/Lagos': 'NG',
  'Africa/Nairobi': 'KE',
  'Africa/Dar_es_Salaam': 'TZ',
  'Africa/Accra': 'GH',
  'Africa/Johannesburg': 'ZA',
  'Africa/Addis_Ababa': 'ET',
  'Asia/Dubai': 'AE',
  'Asia/Riyadh': 'SA',
  'Asia/Muscat': 'OM',
  'Asia/Qatar': 'QA',
  'Asia/Kuwait': 'KW',
  'Asia/Bahrain': 'BH',
  'Asia/Dhaka': 'BD',
  'Asia/Kathmandu': 'NP',
  'Asia/Colombo': 'LK',
  'Indian/Maldives': 'MV',
  'Europe/London': 'GB',
  'Europe/Berlin': 'DE',
  'Europe/Paris': 'FR',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Los_Angeles': 'US',
  'America/Toronto': 'CA',
  'Australia/Sydney': 'AU',
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Tashkent': 'UZ',
  'Asia/Samarkand': 'UZ',
  'Europe/Moscow': 'RU',
  'Asia/Yekaterinburg': 'RU',
  'Asia/Novosibirsk': 'RU',
  'Asia/Vladivostok': 'RU',
};

const INVALID_GEO_COUNTRY_CODES = new Set(['XX', 'T1', 'A1', 'A2', 'O1']);

function hasOwn<T extends object>(obj: T, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Detect user's country from request headers (Server-side, display-only heuristic).
 */
export function detectCountryFromHeaders(headers: Headers): CountryMeta {
  // Check standard GeoIP proxy headers in priority order
  const candidates = [
    headers.get('cf-ipcountry'),
    headers.get('x-vercel-ip-country'),
    headers.get('x-country-code'),
    headers.get('x-geo-country'),
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const code = raw.trim().toUpperCase();
    if (!code || !/^[A-Z]{2}$/.test(code) || INVALID_GEO_COUNTRY_CODES.has(code)) {
      continue;
    }
    if (hasOwn(COUNTRIES, code)) {
      return COUNTRIES[code];
    }
  }

  // Fallback to default display country
  return COUNTRIES['US'] || COUNTRIES['IN'];
}

/**
 * Client-side detection heuristic using Intl.DateTimeFormat timezone
 */
export function detectClientCountry(): CountryMeta {
  if (typeof window === 'undefined') {
    return COUNTRIES['US'] || COUNTRIES['IN'];
  }

  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZone && hasOwn(TIMEZONE_COUNTRY_MAP, timeZone)) {
      const code = TIMEZONE_COUNTRY_MAP[timeZone];
      if (hasOwn(COUNTRIES, code)) return COUNTRIES[code];
    }

    // Check timezone prefix
    if (timeZone?.startsWith('Asia/Dubai') || timeZone?.includes('Emirates')) return COUNTRIES['AE'];
    if (timeZone?.startsWith('Africa/Lagos') || timeZone?.includes('Nigeria')) return COUNTRIES['NG'];
    if (timeZone?.startsWith('Asia/Riyadh') || timeZone?.includes('Saudi')) return COUNTRIES['SA'];
    if (timeZone?.startsWith('Asia/Dhaka')) return COUNTRIES['BD'];
    if (timeZone?.startsWith('Europe/London')) return COUNTRIES['GB'];
    if (timeZone?.startsWith('America/')) return COUNTRIES['US'];
  } catch (e) {
    console.warn('Failed to detect client timezone:', e);
  }

  return COUNTRIES['US'] || COUNTRIES['IN'];
}

/**
 * Resolve preferred currency from country code or nationality
 */
export function resolveCurrency(countryCodeOrNationality?: string): CurrencyCode {
  if (!countryCodeOrNationality) return 'USD';

  const trimmed = countryCodeOrNationality.trim();
  if (!trimmed) return 'USD';

  const upper = trimmed.toUpperCase();
  if (INVALID_GEO_COUNTRY_CODES.has(upper)) return 'USD';

  if (hasOwn(COUNTRIES, upper)) {
    return COUNTRIES[upper].defaultCurrency;
  }

  const fromNat = getCountryForNationality(trimmed);
  if (fromNat) return fromNat.defaultCurrency;

  if (hasOwn(SUPPORTED_CURRENCIES, upper)) {
    return upper;
  }

  return 'USD';
}
