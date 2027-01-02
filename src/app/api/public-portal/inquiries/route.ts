import { NextRequest, NextResponse } from 'next/server';
import { getClientIP } from '@/lib/api/auth-helper';
import { capturePublicInquiry } from '@/lib/services/leads-crm.service';
import { localeToLanguageName } from '@/marketing/i18n/config';
import { inquiryBffSchema } from '@/marketing/lib/schemas/inquiry';

function extractVisitorIp(request: NextRequest): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  return getClientIP(request);
}

async function verifyTurnstile(
  token: string | undefined,
  remoteIp: string
): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return true;
  }
  if (!token || token.trim().length === 0) {
    return false;
  }

  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token.trim());
    if (remoteIp && remoteIp !== 'unknown') {
      form.set('remoteip', remoteIp);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: controller.signal,
      }
    );
    clearTimeout(timeout);

    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        {
          success: false,
          error: { code: 'BAD_REQUEST', message: 'Invalid JSON request body.' },
        },
        { status: 400 }
      );
    }

    const parsed = inquiryBffSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message || 'Please check the form fields.',
            details: parsed.error.flatten().fieldErrors,
          },
        },
        { status: 422 }
      );
    }

    const visitorIp = extractVisitorIp(request);
    const { locale, turnstileToken, ...inquiryFields } = parsed.data;

    // Silent honeypot drop before Turnstile or DB/rate-limit work
    if (inquiryFields.websiteUrl && inquiryFields.websiteUrl.trim().length > 0) {
      return NextResponse.json(
        {
          success: true,
          data: {
            referenceNo: 'LD-RECEIVED',
            slaMinutes: 60,
            temperature: 'WARM',
          },
        },
        { status: 200 }
      );
    }

    const turnstileOk = await verifyTurnstile(turnstileToken, visitorIp);
    if (!turnstileOk) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'TURNSTILE_FAILED',
            message: 'Please complete the security verification and try again.',
          },
        },
        { status: 403 }
      );
    }

    const result = await capturePublicInquiry(
      {
        ...inquiryFields,
        preferredLanguage:
          inquiryFields.preferredLanguage || localeToLanguageName(locale),
      },
      { ipAddress: visitorIp }
    );

    if (!result.ok) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: result.code,
            message:
              result.status === 429
                ? 'Too many inquiry submissions. Please try again in 15 minutes.'
                : result.message,
            details: result.status === 422 ? result.details : undefined,
          },
        },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          referenceNo: result.data.referenceNo,
          slaMinutes: result.data.slaMinutes,
          temperature: result.data.temperature,
        },
      },
      { status: result.isHoneypotDrop ? 200 : 201 }
    );
  } catch (err) {
    console.error('[Public Portal Inquiry POST Error]', err);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'INTERNAL_ERROR',
          message:
            'Unable to submit your inquiry right now. Please try again shortly.',
        },
      },
      { status: 500 }
    );
  }
}
