function parseStrictDate(raw: string): Date {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('Invalid check-in or check-out date');
  }
  const trimmed = raw.trim();
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('Invalid check-in or check-out date');
  }
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymdMatch) {
    const [, y, m, d] = ymdMatch;
    if (
      parsed.getUTCFullYear() !== Number(y) ||
      parsed.getUTCMonth() + 1 !== Number(m) ||
      parsed.getUTCDate() !== Number(d)
    ) {
      throw new Error('Invalid check-in or check-out date');
    }
  }
  return parsed;
}

export function calculateHotelStayNights(
  checkInStr: string,
  checkOutStr: string
): { start: Date; end: Date; numNights: number } {
  const start = parseStrictDate(checkInStr);
  const end = parseStrictDate(checkOutStr);
  const diffMs = end.getTime() - start.getTime();
  if (diffMs <= 0) {
    throw new Error('Check-out date must be after check-in date');
  }
  const numNights = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return { start, end, numNights };
}

function formatUtcYmd(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDefaultStayDates(now: Date = new Date()): {
  checkInDate: string;
  checkOutDate: string;
} {
  const utcMidnightMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const oneDayMs = 24 * 60 * 60 * 1000;
  return {
    checkInDate: formatUtcYmd(new Date(utcMidnightMs + oneDayMs)),
    checkOutDate: formatUtcYmd(new Date(utcMidnightMs + 6 * oneDayMs)),
  };
}

export function previewHotelStayCost(
  checkInStr: string,
  checkOutStr: string,
  nightlyRateUsd: number
): { valid: boolean; numNights: number; totalUsd: number; error?: string } {
  if (!Number.isFinite(nightlyRateUsd) || nightlyRateUsd < 0) {
    return {
      valid: false,
      numNights: 0,
      totalUsd: 0,
      error: 'Invalid nightly hotel rate',
    };
  }
  try {
    const { numNights } = calculateHotelStayNights(checkInStr, checkOutStr);
    const totalUsd = Math.round(numNights * nightlyRateUsd * 100) / 100;
    return { valid: true, numNights, totalUsd };
  } catch (err) {
    return {
      valid: false,
      numNights: 0,
      totalUsd: 0,
      error:
        err instanceof Error
          ? err.message
          : 'Check-out date must be after check-in date',
    };
  }
}

const IST_WEEKDAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  weekday: 'short',
});

export const ALLOWED_APPOINTMENT_TRANSITIONS: Record<string, readonly string[]> = {
  SCHEDULED: ['CONFIRMED', 'IN_PROGRESS', 'RESCHEDULED', 'CANCELLED'],
  CONFIRMED: ['IN_PROGRESS', 'COMPLETED', 'RESCHEDULED', 'CANCELLED'],
  RESCHEDULED: ['CONFIRMED', 'IN_PROGRESS', 'RESCHEDULED', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function isValidAppointmentTransition(
  currentStatus: string,
  nextStatus: string
): boolean {
  if (currentStatus === nextStatus) return true;
  const allowed = ALLOWED_APPOINTMENT_TRANSITIONS[currentStatus];
  return Array.isArray(allowed) && allowed.includes(nextStatus);
}

export function formatDoctorDisplayName(fullName: string): string {
  const trimmed = (fullName || '').trim();
  if (!trimmed) return 'Dr.';
  if (/^dr\.?\s+/i.test(trimmed)) {
    return trimmed.replace(/^dr\.?\s+/i, 'Dr. ');
  }
  return `Dr. ${trimmed}`;
}

export function isDoctorAvailableOnDate(
  availableDays: unknown,
  scheduledAt: Date
): boolean {
  if (!Array.isArray(availableDays) || availableDays.length === 0) {
    return true;
  }
  if (!(scheduledAt instanceof Date) || Number.isNaN(scheduledAt.getTime())) {
    return false;
  }
  const normalized = availableDays
    .filter((d): d is string => typeof d === 'string')
    .map((d) => d.trim().toUpperCase());
  if (normalized.length === 0) return true;
  const istDay = IST_WEEKDAY_FORMATTER.format(scheduledAt).toUpperCase().slice(0, 3);
  return normalized.includes(istDay);
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Enforces the 6-month (180-day) minimum passport validity window required
 * for Indian e-Medical (MED) visa sponsorship relative to a travel/reference date.
 */
export function isPassportValidForMedicalVisa(
  passportExpiryIso: string | Date | null | undefined,
  referenceDate: Date = new Date()
): boolean {
  if (!passportExpiryIso) return false;
  const expiryDate =
    passportExpiryIso instanceof Date
      ? passportExpiryIso
      : new Date(passportExpiryIso.trim());
  if (Number.isNaN(expiryDate.getTime()) || Number.isNaN(referenceDate.getTime())) {
    return false;
  }

  const expiryUtcMs = Date.UTC(
    expiryDate.getUTCFullYear(),
    expiryDate.getUTCMonth(),
    expiryDate.getUTCDate()
  );
  const refUtcMs = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate()
  );

  const remainingDays = Math.floor((expiryUtcMs - refUtcMs) / ONE_DAY_MS);
  return remainingDays >= 180;
}

export interface DualTimezoneScheduleLabel {
  istLabel: string;
  localLabel: string;
}

/**
 * Formats a consultation timestamp into both IST (Hospital Time) and viewer local time.
 */
export function formatConsultationScheduleDualTz(
  isoDate: string | Date,
  intlTag: string = 'en-US',
  istSuffix: string = 'IST (Hospital)'
): DualTimezoneScheduleLabel {
  const date = isoDate instanceof Date ? isoDate : new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return { istLabel: '—', localLabel: '—' };
  }

  const istFormatted = new Intl.DateTimeFormat(intlTag, {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: intlTag.startsWith('en'),
  }).format(date);

  const localFormatted = new Intl.DateTimeFormat(intlTag === 'en-US' ? undefined : intlTag, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: intlTag.startsWith('en'),
    timeZoneName: 'short',
  }).format(date);

  return {
    istLabel: `${istFormatted} ${istSuffix}`,
    localLabel: localFormatted,
  };
}

/**
 * Ensures external URLs (e.g. teleconsultation meeting links) use only http: or https: schemes,
 * blocking javascript:, data:, or other non-HTTP(S) URIs.
 */
export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isGoogleMeetUrl(url: string | null | undefined): boolean {
  if (!url || !isSafeHttpUrl(url)) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'meet.google.com';
  } catch {
    return false;
  }
}

/**
 * Parses a datetime-local string (`YYYY-MM-DDTHH:mm` or `YYYY-MM-DD`) strictly as
 * India Standard Time (IST / UTC+05:30) and returns an ISO UTC string, preserving
 * inputs that already include an explicit timezone offset (`Z` or `±HH:MM`).
 */
export function parseIstDateTimeInputToIso(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/Z$|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const normalized =
    /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? `${trimmed}T00:00:00+05:30`
      : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
      ? `${trimmed}:00+05:30`
      : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)
      ? `${trimmed}+05:30`
      : trimmed;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Formats an ISO timestamp into a `YYYY-MM-DDTHH:mm` value in Asia/Kolkata (IST)
 * so international users always view/edit India flight and pickup times accurately.
 */
export function formatDateTimeLocalInIst(raw: string | Date | null | undefined): string {
  if (!raw) return '';
  const date = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const hour = pick('hour') === '24' ? '00' : pick('hour');
  return `${pick('year')}-${pick('month')}-${pick('day')}T${hour}:${pick('minute')}`;
}
