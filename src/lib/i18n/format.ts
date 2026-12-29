import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { humanizeLabel, humanizeRole, humanizeStatus } from '@/lib/labels';

export interface SafeTranslator {
  (key: string): string;
  has: (key: string) => boolean;
}

/**
 * Format a date/timestamp using the user's active UI locale (en-US / uz-Latn-UZ / ru-RU).
 */
export function formatLocalizedDate(
  value: string | Date | null | undefined,
  localeRaw: string | null | undefined,
  style: 'short' | 'dateTime' | 'time' = 'short'
): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';

  const locale = normalizeLocale(localeRaw);
  const tag = LOCALE_META[locale].intlTag;

  if (style === 'time') {
    return new Intl.DateTimeFormat(tag, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  if (style === 'dateTime') {
    return new Intl.DateTimeFormat(tag, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  return new Intl.DateTimeFormat(tag, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Resolve localized status / role / domain label from `enums` dictionary,
 * falling back cleanly to humanizeStatus / humanizeRole / humanizeLabel.
 */
export function localizeEnumLabel(
  value: string | null | undefined,
  tEnums: SafeTranslator,
  kind: 'status' | 'role' | 'label' = 'label'
): string {
  if (!value) return '—';
  if (tEnums.has(value)) {
    return tEnums(value);
  }
  if (kind === 'role') return humanizeRole(value);
  if (kind === 'status') return humanizeStatus(value);
  return humanizeLabel(value);
}

const GENERIC_ERROR_CODES = new Set([
  'BAD_REQUEST',
  'CONFLICT',
  'FORBIDDEN',
  'NOT_FOUND',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
]);

function resolveErrorEntry(
  code: unknown,
  message: unknown,
  tErrors: SafeTranslator
): string | null {
  const trimmedMessage = typeof message === 'string' ? message.trim() : '';
  if (typeof code === 'string' && code) {
    if (GENERIC_ERROR_CODES.has(code) && trimmedMessage) {
      return trimmedMessage;
    }
    if (tErrors.has(code)) {
      return tErrors(code);
    }
  }
  if (trimmedMessage) {
    return trimmedMessage;
  }
  return null;
}

/**
 * Translate API error payload `{ code, message }` or thrown unknown error to localized message using `errors` namespace.
 */
export function translateApiError(
  errorObj: unknown,
  tErrors: SafeTranslator,
  fallback = 'Something went wrong. Please try again.'
): string {
  if (!errorObj) return fallback;
  if (typeof errorObj === 'string') {
    return tErrors.has(errorObj) ? tErrors(errorObj) : errorObj;
  }
  if (errorObj instanceof Error) {
    if (errorObj.message && tErrors.has(errorObj.message)) {
      return tErrors(errorObj.message);
    }
    return errorObj.message || (tErrors.has('INTERNAL_ERROR') ? tErrors('INTERNAL_ERROR') : fallback);
  }
  if (typeof errorObj === 'object') {
    const record = errorObj as { code?: unknown; message?: unknown; error?: unknown };
    if (record.error && typeof record.error === 'object') {
      const nested = record.error as { code?: unknown; message?: unknown };
      const resolvedNested = resolveErrorEntry(nested.code, nested.message, tErrors);
      if (resolvedNested) {
        return resolvedNested;
      }
    } else if (typeof record.error === 'string' && record.error) {
      return tErrors.has(record.error) ? tErrors(record.error) : record.error;
    }
    const resolvedTop = resolveErrorEntry(record.code, record.message, tErrors);
    if (resolvedTop) {
      return resolvedTop;
    }
  }
  return tErrors.has('INTERNAL_ERROR') ? tErrors('INTERNAL_ERROR') : fallback;
}
