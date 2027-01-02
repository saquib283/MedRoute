/**
 * Afzal Healthcare — Patient Discharge Testimonials API
 * GET  /api/v1/patient/testimonials — List own submitted testimonials + eligible cases
 * POST /api/v1/patient/testimonials — Submit or update pending discharge testimonial
 */

import { NextRequest } from 'next/server';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiError, apiSuccess } from '@/lib/api/response';
import {
  listPatientTestimonialsAndEligibleCases,
  submitPatientTestimonial,
} from '@/lib/services/testimonials.service';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const result = await listPatientTestimonialsAndEligibleCases(authUser!.userId);
    if (!result.ok) {
      return apiError(result.code, result.message, result.status);
    }
    return apiSuccess(result.data);
  } catch (err) {
    console.error('[Patient Testimonials GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to load testimonials', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;

    const result = await submitPatientTestimonial({
      userId: authUser!.userId,
      body: parsedBody.data,
      ipAddress: getClientIP(request),
    });
    if (!result.ok) {
      return apiError(result.code, result.message, result.status);
    }
    return apiSuccess(result.data, undefined, 201);
  } catch (err) {
    console.error('[Patient Testimonials POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to submit testimonial', 500);
  }
}
