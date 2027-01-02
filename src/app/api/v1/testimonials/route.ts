/**
 * Afzal Healthcare — Staff Testimonials Review API
 * GET   /api/v1/testimonials — Scoped list (MANAGER = own cohort, ADMIN = all)
 * PATCH /api/v1/testimonials — Approve / reject / toggle consent (ADMIN only)
 */

import { NextRequest } from 'next/server';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiError, apiSuccess } from '@/lib/api/response';
import {
  listTestimonialsForStaff,
  reviewTestimonial,
} from '@/lib/services/testimonials.service';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'ADMIN' && authUser!.role !== 'MANAGER') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Staff access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');

    const result = await listTestimonialsForStaff({
      userId: authUser!.userId,
      role: authUser!.role,
      status,
    });
    if (!result.ok) {
      return apiError(result.code, result.message, result.status);
    }
    return apiSuccess(result.data);
  } catch (err) {
    console.error('[Testimonials GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to load testimonials', 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;

    const result = await reviewTestimonial({
      userId: authUser!.userId,
      role: authUser!.role,
      body: parsedBody.data,
      ipAddress: getClientIP(request),
    });
    if (!result.ok) {
      return apiError(result.code, result.message, result.status);
    }
    return apiSuccess(result.data);
  } catch (err) {
    console.error('[Testimonials PATCH Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to review testimonial', 500);
  }
}
