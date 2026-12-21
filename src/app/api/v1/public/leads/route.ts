/**
 * Afzal Healthcare — /api/v1/public/leads (Deprecated Compatibility Alias)
 * Forwards external form payloads into the active Lead CRM pipeline via capturePublicInquiry()
 * so zero inquiries land in the orphaned legacy `lead_queries` table.
 * CORS is restricted to origins explicitly listed in MARKETING_SITE_ORIGINS.
 */

import { NextRequest, NextResponse } from 'next/server';
import { resolveTrustedVisitorIP } from '@/lib/api/marketing-ingest';
import { capturePublicInquiry } from '@/lib/services/leads-crm.service';

function getCorsHeaders(request: NextRequest): Record<string, string> {
  const origin = request.headers.get('origin')?.trim();
  const allowlist = (process.env.MARKETING_SITE_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Marketing-Key, X-Visitor-IP',
    Vary: 'Origin',
  };

  if (origin && allowlist.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }

  return headers;
}

export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(request),
  });
}

function pickString(body: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const val = body[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

function parseBooleanField(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'yes';
  }
  return false;
}

export async function POST(request: NextRequest) {
  const corsHeaders = getCorsHeaders(request);

  try {
    const ipResult = resolveTrustedVisitorIP(request);
    if (!ipResult.ok) {
      return NextResponse.json(
        { success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid marketing ingestion key.' } },
        { status: 401, headers: corsHeaders }
      );
    }

    let body: Record<string, unknown> = {};
    const contentType = request.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      body = (await request.json().catch(() => ({}))) ?? {};
    } else if (
      contentType.includes('application/x-www-form-urlencoded') ||
      contentType.includes('multipart/form-data')
    ) {
      const formData = await request.formData().catch(() => new FormData());
      formData.forEach((value, key) => {
        body[key] = value.toString();
      });
    } else {
      body = (await request.json().catch(() => ({}))) ?? {};
    }

    const mappedPayload = {
      fullName: pickString(body, ['fullName', 'name', 'full_name', 'patient_name']) ?? '',
      email: pickString(body, ['email']) ?? undefined,
      phone: pickString(body, ['phone', 'phoneNumber', 'phone_number', 'mobile']) ?? undefined,
      whatsappNumber: pickString(body, ['whatsappNumber', 'whatsapp_number', 'whatsapp']) ?? undefined,
      nationality: pickString(body, ['nationality', 'country']) ?? 'Not Specified',
      countryOfResidence: pickString(body, ['countryOfResidence', 'country_of_residence']) ?? undefined,
      preferredLanguage: pickString(body, ['preferredLanguage', 'preferred_language', 'language']) ?? undefined,
      medicalCondition:
        pickString(body, [
          'medicalCondition',
          'medical_condition',
          'condition',
          'treatment',
          'inquiry',
          'message',
          'comments',
          'notes',
        ]) ?? '',
      specialtyInterest: pickString(body, ['specialtyInterest', 'specialty_interest', 'specialty']) ?? undefined,
      urgencyLevel: pickString(body, ['urgencyLevel', 'urgency_level', 'urgency']) ?? undefined,
      hasDiagnosticReports: parseBooleanField(body.hasDiagnosticReports),
      passportReady: parseBooleanField(body.passportReady),
      preferredTravelWindow: pickString(body, ['preferredTravelWindow', 'preferred_travel_window']) ?? undefined,
      estimatedBudgetUsd: body.estimatedBudgetUsd ?? body.estimatedBudget ?? body.budget ?? undefined,
      referralCode: pickString(body, ['referralCode', 'referral_code', 'ref']) ?? undefined,
      utmSource: pickString(body, ['utmSource', 'utm_source', 'source', 'campaign_source']) ?? 'legacy_public_leads',
      utmMedium: pickString(body, ['utmMedium', 'utm_medium']) ?? undefined,
      utmCampaign: pickString(body, ['utmCampaign', 'utm_campaign']) ?? undefined,
      websiteUrl: pickString(body, ['websiteUrl']) ?? undefined,
    };

    const result = await capturePublicInquiry(mappedPayload, {
      ipAddress: ipResult.ipAddress,
    });

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: { code: result.code, message: result.message, details: result.details } },
        { status: result.status, headers: corsHeaders }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Inquiry received successfully. Our team will reach out shortly.',
        data: {
          ...result.data,
          referenceId: result.data.referenceNo,
        },
      },
      { status: result.isHoneypotDrop ? 200 : 201, headers: corsHeaders }
    );
  } catch (error) {
    console.error('[POST /api/v1/public/leads] Integration Error:', error);
    return NextResponse.json(
      { success: false, error: { code: 'INTERNAL_ERROR', message: 'Something went wrong processing the submission.' } },
      { status: 500, headers: corsHeaders }
    );
  }
}
