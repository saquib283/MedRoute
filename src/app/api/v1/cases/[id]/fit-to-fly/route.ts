/**
 * Afzal Healthcare — Case Fit-to-Fly Clearance API
 * GET /api/v1/cases/[id]/fit-to-fly — Fetch FitToFlyClearance and certificate document
 * PUT /api/v1/cases/[id]/fit-to-fly — Certify or update Fit-to-Fly clearance (treating DOCTOR or ADMIN)
 */

import { NextRequest } from 'next/server';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseFormData, parseJsonBody } from '@/lib/api/request';
import { ERROR_CODES } from '@/lib/api/errors';
import { apiError, apiSuccess } from '@/lib/api/response';
import { authorizeCaseClinicalAccess } from '@/lib/services/clinical-pathway.service';
import {
  getCaseFitToFly,
  upsertCaseFitToFly,
} from '@/lib/services/clinical-certificate.service';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    const { id: caseId } = await params;
    const result = await getCaseFitToFly(caseId, {
      userId: authUser.userId,
      role: authUser.role,
    });

    if (!result.ok) {
      return apiError(result.code, result.message, result.status);
    }

    return apiSuccess(result.data);
  } catch (err) {
    console.error('[Case Fit-to-Fly GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch Fit-to-Fly clearance', 500);
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser.role !== 'DOCTOR' && authUser.role !== 'ADMIN') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Only the treating doctor or admin can certify Fit-to-Fly clearance',
        403
      );
    }

    const { id: caseId } = await params;
    const access = await authorizeCaseClinicalAccess(caseId, {
      userId: authUser.userId,
      role: authUser.role,
    });
    if (!access.ok) {
      return apiError(access.code, access.message, access.status);
    }

    const contentType = (request.headers.get('content-type') || '').toLowerCase();

    let isCleared: unknown;
    let restrictions: unknown;
    let reEvalDate: unknown;
    let checklist: unknown;
    let ssrCode: unknown;
    let requiresMedif: unknown;
    let flightNumber: unknown;
    let departureDate: unknown;
    let file: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const parsedForm = await parseFormData(request);
      if (!parsedForm.ok) return parsedForm.response;
      const formData = parsedForm.data;
      const rawCleared = formData.get('isCleared');
      if (rawCleared === 'true') isCleared = true;
      else if (rawCleared === 'false') isCleared = false;
      else isCleared = rawCleared;

      const rawRestrictions = formData.get('restrictions');
      restrictions = typeof rawRestrictions === 'string' ? rawRestrictions : undefined;

      const rawReEval = formData.get('reEvalDate');
      reEvalDate = typeof rawReEval === 'string' && rawReEval.trim() ? rawReEval : null;

      const rawChecklist = formData.get('checklist');
      if (typeof rawChecklist === 'string' && rawChecklist.trim()) {
        try {
          checklist = JSON.parse(rawChecklist);
        } catch {
          return apiError(
            ERROR_CODES.BAD_REQUEST,
            'Invalid Fit-to-Fly checklist JSON payload',
            400
          );
        }
      }

      const rawSsr = formData.get('ssrCode');
      ssrCode = typeof rawSsr === 'string' && rawSsr.trim() ? rawSsr.trim() : undefined;

      const rawMedif = formData.get('requiresMedif');
      if (rawMedif === 'true') requiresMedif = true;
      else if (rawMedif === 'false') requiresMedif = false;
      else if (typeof rawMedif === 'string' && rawMedif.trim() !== '') requiresMedif = rawMedif;

      const rawFlight = formData.get('flightNumber');
      flightNumber = typeof rawFlight === 'string' ? rawFlight : undefined;

      const rawDeparture = formData.get('departureDate');
      if (typeof rawDeparture === 'string') {
        departureDate = rawDeparture.trim() ? rawDeparture.trim() : null;
      }

      const rawFile = formData.get('file');
      file = rawFile instanceof File && rawFile.size > 0 ? rawFile : null;
    } else {
      const parsedBody = await parseJsonBody(request, 'Invalid request body');
      if (!parsedBody.ok) return parsedBody.response;
      const body = parsedBody.data;
      isCleared = body.isCleared;
      restrictions = body.restrictions;
      reEvalDate = body.reEvalDate;
      checklist = body.checklist;
      ssrCode = body.ssrCode;
      requiresMedif = body.requiresMedif;
      flightNumber = body.flightNumber;
      departureDate = body.departureDate;
    }

    const result = await upsertCaseFitToFly({
      caseId,
      isCleared,
      restrictions,
      reEvalDate,
      checklist,
      ssrCode,
      requiresMedif,
      flightNumber,
      departureDate,
      file,
      actor: {
        userId: authUser.userId,
        role: authUser.role,
        ipAddress: getClientIP(request),
      },
    });

    if (!result.ok) {
      return apiError(result.code, result.message, result.status);
    }

    return apiSuccess(result.data);
  } catch (err) {
    console.error('[Case Fit-to-Fly PUT Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update Fit-to-Fly clearance', 500);
  }
}
