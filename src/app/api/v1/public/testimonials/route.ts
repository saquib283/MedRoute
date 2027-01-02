/**
 * Afzal Healthcare — Public Consented Patient Stories API
 * GET /api/v1/public/testimonials
 * Returns strictly APPROVED testimonials where consentToPublish = true.
 * Zero emails, phones, passports, or full clinical histories exposed.
 */

import { NextRequest, NextResponse } from 'next/server';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiError } from '@/lib/api/response';
import { listPublicApprovedTestimonials } from '@/lib/services/testimonials.service';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const limitParam = Number(searchParams.get('limit') || '20');
    const safeLimit = Number.isFinite(limitParam) ? limitParam : 20;

    const testimonials = await listPublicApprovedTestimonials(safeLimit);

    const response = NextResponse.json({
      success: true,
      data: { testimonials },
    });
    response.headers.set(
      'Cache-Control',
      'public, s-maxage=3600, stale-while-revalidate=86400'
    );
    return response;
  } catch (err) {
    console.error('[Public Testimonials GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to load public stories', 500);
  }
}
