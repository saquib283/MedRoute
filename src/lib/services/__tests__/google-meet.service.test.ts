import crypto from 'crypto';
import {
  MEETING_PROVIDER_GOOGLE_MEET,
  cancelGoogleMeetEvent,
  createGoogleMeetEvent,
  getGoogleMeetConfig,
  isGoogleMeetUrl,
  rescheduleGoogleMeetEvent,
  resetGoogleMeetTokenCache,
} from '@/lib/services/google-meet.service';

const originalEnv = process.env;
const originalFetch = global.fetch;

const { privateKey: TEST_PRIVATE_KEY_PEM } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function configureEnv() {
  process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = 'medroute-meet@test-project.iam.gserviceaccount.com';
  process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = TEST_PRIVATE_KEY_PEM.replace(/\n/g, '\\n');
  process.env.GOOGLE_WORKSPACE_CALENDAR_OWNER = 'appointments@afzalhealthcare.in';
  process.env.GOOGLE_CALENDAR_ID = 'primary';
  process.env.GOOGLE_MEET_DEFAULT_DURATION_MINUTES = '45';
}

describe('google-meet.service', () => {
  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    delete process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
    delete process.env.GOOGLE_WORKSPACE_CALENDAR_OWNER;
    delete process.env.GOOGLE_CALENDAR_ID;
    delete process.env.GOOGLE_MEET_DEFAULT_DURATION_MINUTES;
    resetGoogleMeetTokenCache();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = originalEnv;
  });

  it('validates Google Meet URLs strictly', () => {
    expect(isGoogleMeetUrl('https://meet.google.com/abc-defg-hij')).toBe(true);
    expect(isGoogleMeetUrl('http://meet.google.com/abc-defg-hij')).toBe(false);
    expect(isGoogleMeetUrl('https://evil.example/meet.google.com/abc')).toBe(false);
    expect(isGoogleMeetUrl('https://zoom.us/j/123456')).toBe(false);
    expect(isGoogleMeetUrl('javascript:alert(1)')).toBe(false);
    expect(isGoogleMeetUrl(null)).toBe(false);
  });

  it('returns not_configured without calling fetch when env vars are missing', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    expect(getGoogleMeetConfig()).toBeNull();
    const res = await createGoogleMeetEvent({
      appointmentId: 'appt_12345678',
      scheduledAt: new Date('2027-01-15T10:00:00.000Z'),
      attendeeEmails: ['patient@example.com'],
    });

    expect(res.status).toBe('not_configured');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('creates, caches token, reschedules, and cancels a Google Meet event with neutral metadata', async () => {
    configureEnv();
    const fetchMock = jest.fn(async (url: string | URL, init?: RequestInit) => {
      const target = url.toString();
      if (target === 'https://oauth2.googleapis.com/token') {
        const body = String(init?.body || '');
        expect(body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
        const assertion = new URLSearchParams(body).get('assertion') || '';
        const [hdrB64, payloadB64] = assertion.split('.');
        const hdr = JSON.parse(Buffer.from(hdrB64, 'base64url').toString('utf8'));
        const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
        expect(hdr.alg).toBe('RS256');
        expect(payload.iss).toBe('medroute-meet@test-project.iam.gserviceaccount.com');
        expect(payload.sub).toBe('appointments@afzalhealthcare.in');
        expect(payload.scope).toBe('https://www.googleapis.com/auth/calendar.events');
        return new Response(JSON.stringify({ access_token: 'tok-123', expires_in: 3600 }), {
          status: 200,
        });
      }

      if (target.includes('/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all')) {
        expect(init?.method).toBe('POST');
        const body = JSON.parse(String(init?.body || '{}'));
        expect(body.summary).toBe('Afzal Healthcare Video Consultation (Ref 12345678)');
        expect(body.conferenceData.createRequest.conferenceSolutionKey.type).toBe('hangoutsMeet');
        expect(body.guestsCanSeeOtherGuests).toBe(false);
        expect(body.attendees).toEqual([
          { email: 'patient@example.com' },
          { email: 'doctor@afzalhealthcare.in' },
        ]);
        const startMs = new Date(body.start.dateTime).getTime();
        const endMs = new Date(body.end.dateTime).getTime();
        expect(endMs - startMs).toBe(45 * 60 * 1000);
        return new Response(
          JSON.stringify({
            id: 'gcal-evt-1',
            hangoutLink: 'https://meet.google.com/abc-defg-hij',
          }),
          { status: 200 }
        );
      }

      if (target.includes('/calendars/primary/events/gcal-evt-1?sendUpdates=all')) {
        if (init?.method === 'PATCH') {
          return new Response(JSON.stringify({ id: 'gcal-evt-1' }), { status: 200 });
        }
        if (init?.method === 'DELETE') {
          return new Response(null, { status: 204 });
        }
      }

      throw new Error(`Unexpected fetch URL: ${target}`);
    });

    global.fetch = fetchMock as unknown as typeof fetch;

    const created = await createGoogleMeetEvent({
      appointmentId: 'appt_12345678',
      scheduledAt: new Date('2027-01-15T10:00:00.000Z'),
      attendeeEmails: ['Patient@Example.com', 'patient@example.com', 'invalid', 'doctor@afzalhealthcare.in'],
    });
    expect(created).toEqual({
      status: 'synced',
      eventId: 'gcal-evt-1',
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      provider: MEETING_PROVIDER_GOOGLE_MEET,
    });

    const rescheduled = await rescheduleGoogleMeetEvent({
      eventId: 'gcal-evt-1',
      scheduledAt: new Date('2027-01-16T11:30:00.000Z'),
      attendeeEmails: ['patient@example.com'],
    });
    expect(rescheduled.status).toBe('synced');

    const cancelled = await cancelGoogleMeetEvent('gcal-evt-1');
    expect(cancelled.status).toBe('synced');

    // Token endpoint should have been called only once across all 3 operations
    const tokenCalls = fetchMock.mock.calls.filter(
      ([u]) => u.toString() === 'https://oauth2.googleapis.com/token'
    );
    expect(tokenCalls).toHaveLength(1);
  });

  it('returns failed when Google Calendar responds without a Meet link', async () => {
    configureEnv();
    global.fetch = jest.fn(async (url: string | URL) => {
      if (url.toString() === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'tok-xyz', expires_in: 3600 }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ id: 'gcal-evt-no-link' }), { status: 200 });
    }) as unknown as typeof fetch;

    const res = await createGoogleMeetEvent({
      appointmentId: 'appt_nolink',
      scheduledAt: new Date('2027-01-15T10:00:00.000Z'),
      attendeeEmails: ['patient@example.com'],
    });

    expect(res.status).toBe('failed');
    expect(res.message).toMatch(/without a Google Meet video link/i);
  });

  it('treats 404/410 as synced on reschedule and cancel', async () => {
    configureEnv();
    global.fetch = jest.fn(async (url: string | URL) => {
      if (url.toString() === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'tok-404', expires_in: 3600 }), {
          status: 200,
        });
      }
      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    expect(
      (
        await rescheduleGoogleMeetEvent({
          eventId: 'missing-evt',
          scheduledAt: new Date('2027-01-16T10:00:00.000Z'),
        })
      ).status
    ).toBe('synced');
    expect((await cancelGoogleMeetEvent('missing-evt')).status).toBe('synced');
  });
});
