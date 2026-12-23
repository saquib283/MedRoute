/**
 * Afzal Healthcare — Google Meet Integration via Google Calendar API v3
 *
 * Uses a Google Workspace Service Account with Domain-Wide Delegation
 * (RS256 JWT assertion, zero external dependencies beyond Node `crypto`)
 * to create, reschedule, and cancel calendar events with `hangoutsMeet`
 * conference links.
 *
 * Privacy rule (HIPAA / DPDP): Never place patient names, diagnoses,
 * passport details, or clinical notes into Google Calendar payloads.
 */

import crypto from 'crypto';
import { isGoogleMeetUrl, isSafeHttpUrl } from '@/lib/validation/booking-helpers';

export { isGoogleMeetUrl };

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3/calendars';
const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const DEFAULT_TIMEZONE = 'Asia/Kolkata';
const DEFAULT_DURATION_MINUTES = 30;
const REQUEST_TIMEOUT_MS = 10_000;

export const MEETING_PROVIDER_GOOGLE_MEET = 'GOOGLE_MEET';
export const MEETING_PROVIDER_MANUAL = 'MANUAL';

export interface GoogleMeetConfig {
  serviceAccountEmail: string;
  privateKeyPem: string;
  calendarOwnerEmail: string;
  calendarId: string;
  durationMinutes: number;
}

export type GoogleMeetSyncStatus = 'synced' | 'not_configured' | 'failed';

export interface CreateGoogleMeetResult {
  status: GoogleMeetSyncStatus;
  meetingUrl?: string;
  eventId?: string;
  provider?: typeof MEETING_PROVIDER_GOOGLE_MEET;
  message?: string;
}

export interface UpdateGoogleMeetResult {
  status: GoogleMeetSyncStatus;
  message?: string;
}

export interface DeleteGoogleMeetResult {
  status: GoogleMeetSyncStatus;
  message?: string;
}

interface TokenCacheEntry {
  cacheKey: string;
  accessToken: string;
  expiresAtMs: number;
}

let cachedToken: TokenCacheEntry | null = null;

export function resetGoogleMeetTokenCache(): void {
  cachedToken = null;
}

export function getGoogleMeetConfig(): GoogleMeetConfig | null {
  const serviceAccountEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  const rawPrivateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.trim();
  const calendarOwnerEmail = process.env.GOOGLE_WORKSPACE_CALENDAR_OWNER?.trim();

  if (!serviceAccountEmail || !rawPrivateKey || !calendarOwnerEmail) {
    return null;
  }

  const privateKeyPem = rawPrivateKey.replace(/\\n/g, '\n');
  const calendarId = process.env.GOOGLE_CALENDAR_ID?.trim() || 'primary';
  const rawDuration = parseInt(process.env.GOOGLE_MEET_DEFAULT_DURATION_MINUTES || '', 10);
  const durationMinutes =
    Number.isFinite(rawDuration) && rawDuration >= 10 && rawDuration <= 240
      ? rawDuration
      : DEFAULT_DURATION_MINUTES;

  return {
    serviceAccountEmail,
    privateKeyPem,
    calendarOwnerEmail,
    calendarId,
    durationMinutes,
  };
}

export function isGoogleMeetConfigured(): boolean {
  return getGoogleMeetConfig() !== null;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function normalizeAttendees(emails: Array<string | null | undefined>): Array<{ email: string }> {
  const unique = new Set<string>();
  const result: Array<{ email: string }> = [];
  for (const raw of emails) {
    const email = raw?.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
    if (unique.has(email)) continue;
    unique.add(email);
    result.push({ email });
  }
  return result;
}

function buildNeutralEventText(appointmentId: string): { summary: string; description: string } {
  const ref = appointmentId.replace(/[^a-zA-Z0-9_-]/g, '').slice(-8).toUpperCase() || 'VISIT';
  return {
    summary: `Afzal Healthcare Video Consultation (Ref ${ref})`,
    description:
      'Online medical consultation scheduled via Afzal Healthcare (MediRoute India). Use the attached Google Meet link to join. Review visit details and clinical documents inside the secure portal.',
  };
}

function buildEventWindow(scheduledAt: Date, durationMinutes: number) {
  const endAt = new Date(scheduledAt.getTime() + durationMinutes * 60 * 1000);
  return {
    start: {
      dateTime: scheduledAt.toISOString(),
      timeZone: DEFAULT_TIMEZONE,
    },
    end: {
      dateTime: endAt.toISOString(),
      timeZone: DEFAULT_TIMEZONE,
    },
  };
}

function signServiceAccountJwt(config: GoogleMeetConfig, nowMs: number): string {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + 3600;

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: config.serviceAccountEmail,
      sub: config.calendarOwnerEmail,
      scope: GOOGLE_CALENDAR_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat,
      exp,
    })
  );

  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(config.privateKeyPem);

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

async function fetchAccessToken(config: GoogleMeetConfig): Promise<string> {
  const nowMs = Date.now();
  const cacheKey = `${config.serviceAccountEmail}:${config.calendarOwnerEmail}`;
  if (cachedToken && cachedToken.cacheKey === cacheKey && cachedToken.expiresAtMs > nowMs + 60_000) {
    return cachedToken.accessToken;
  }

  const assertion = signServiceAccountJwt(config, nowMs);
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => '');
      throw new Error(`Google OAuth token exchange failed (${res.status}): ${errorText.slice(0, 200)}`);
    }

    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) {
      throw new Error('Google OAuth token response did not include access_token');
    }

    const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
    cachedToken = {
      cacheKey,
      accessToken: data.access_token,
      expiresAtMs: nowMs + expiresInSec * 1000,
    };

    return data.access_token;
  } finally {
    clearTimeout(timeout);
  }
}

function extractMeetUrl(eventData: {
  hangoutLink?: string;
  conferenceData?: {
    entryPoints?: Array<{ entryPointType?: string; uri?: string }>;
  };
}): string | null {
  if (eventData.hangoutLink && isSafeHttpUrl(eventData.hangoutLink)) {
    return eventData.hangoutLink;
  }
  const videoEntry = eventData.conferenceData?.entryPoints?.find(
    (entry) => entry.entryPointType === 'video' && entry.uri && isSafeHttpUrl(entry.uri)
  );
  return videoEntry?.uri ?? null;
}

export async function createGoogleMeetEvent(params: {
  appointmentId: string;
  scheduledAt: Date;
  attendeeEmails: Array<string | null | undefined>;
  durationMinutes?: number;
}): Promise<CreateGoogleMeetResult> {
  const config = getGoogleMeetConfig();
  if (!config) {
    return {
      status: 'not_configured',
      message: 'Google Workspace Meet integration is not configured on this server.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const accessToken = await fetchAccessToken(config);
    const attendees = normalizeAttendees(params.attendeeEmails);
    const sendUpdates = attendees.length > 0 ? 'all' : 'none';
    const url = `${GOOGLE_CALENDAR_API_BASE}/${encodeURIComponent(config.calendarId)}/events?conferenceDataVersion=1&sendUpdates=${sendUpdates}`;
    const { summary, description } = buildNeutralEventText(params.appointmentId);
    const window = buildEventWindow(params.scheduledAt, params.durationMinutes ?? config.durationMinutes);

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary,
        description,
        ...window,
        attendees,
        guestsCanInviteOthers: false,
        guestsCanModify: false,
        guestsCanSeeOtherGuests: false,
        conferenceData: {
          createRequest: {
            requestId: `medroute-${params.appointmentId}-${Date.now()}`,
            conferenceSolutionKey: {
              type: 'hangoutsMeet',
            },
          },
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => '');
      return {
        status: 'failed',
        message: `Google Calendar event creation failed (${res.status}): ${errorText.slice(0, 200)}`,
      };
    }

    const eventData = (await res.json()) as {
      id?: string;
      hangoutLink?: string;
      conferenceData?: {
        entryPoints?: Array<{ entryPointType?: string; uri?: string }>;
      };
    };

    const meetingUrl = extractMeetUrl(eventData);
    if (!eventData.id || !meetingUrl) {
      return {
        status: 'failed',
        message: 'Google Calendar event was created without a Google Meet video link.',
      };
    }

    return {
      status: 'synced',
      eventId: eventData.id,
      meetingUrl,
      provider: MEETING_PROVIDER_GOOGLE_MEET,
    };
  } catch (err) {
    console.error('[GoogleMeet] createGoogleMeetEvent failed:', err);
    return {
      status: 'failed',
      message: err instanceof Error ? err.message : 'Unable to reach Google Calendar API.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function rescheduleGoogleMeetEvent(params: {
  eventId: string;
  scheduledAt: Date;
  attendeeEmails?: Array<string | null | undefined>;
  durationMinutes?: number;
}): Promise<UpdateGoogleMeetResult> {
  const config = getGoogleMeetConfig();
  if (!config) {
    return {
      status: 'not_configured',
      message: 'Google Workspace Meet integration is not configured on this server.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const accessToken = await fetchAccessToken(config);
    const attendees = params.attendeeEmails ? normalizeAttendees(params.attendeeEmails) : undefined;
    const url = `${GOOGLE_CALENDAR_API_BASE}/${encodeURIComponent(config.calendarId)}/events/${encodeURIComponent(params.eventId)}?sendUpdates=all`;
    const window = buildEventWindow(params.scheduledAt, params.durationMinutes ?? config.durationMinutes);

    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...window,
        ...(attendees ? { attendees } : {}),
      }),
      signal: controller.signal,
    });

    if (res.status === 404 || res.status === 410) {
      return { status: 'synced', message: 'Google Calendar event no longer existed.' };
    }

    if (!res.ok) {
      const errorText = await res.text().catch(() => '');
      return {
        status: 'failed',
        message: `Google Calendar reschedule failed (${res.status}): ${errorText.slice(0, 200)}`,
      };
    }

    return { status: 'synced' };
  } catch (err) {
    console.error('[GoogleMeet] rescheduleGoogleMeetEvent failed:', err);
    return {
      status: 'failed',
      message: err instanceof Error ? err.message : 'Unable to reschedule Google Calendar event.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function cancelGoogleMeetEvent(eventId: string): Promise<DeleteGoogleMeetResult> {
  const config = getGoogleMeetConfig();
  if (!config) {
    return {
      status: 'not_configured',
      message: 'Google Workspace Meet integration is not configured on this server.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const accessToken = await fetchAccessToken(config);
    const url = `${GOOGLE_CALENDAR_API_BASE}/${encodeURIComponent(config.calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`;

    const res = await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal: controller.signal,
    });

    if (res.ok || res.status === 204 || res.status === 404 || res.status === 410) {
      return { status: 'synced' };
    }

    const errorText = await res.text().catch(() => '');
    return {
      status: 'failed',
      message: `Google Calendar cancellation failed (${res.status}): ${errorText.slice(0, 200)}`,
    };
  } catch (err) {
    console.error('[GoogleMeet] cancelGoogleMeetEvent failed:', err);
    return {
      status: 'failed',
      message: err instanceof Error ? err.message : 'Unable to cancel Google Calendar event.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
