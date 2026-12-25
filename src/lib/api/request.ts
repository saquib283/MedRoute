/**
 * Afzal Healthcare — Shared API Request Body Parsing Helpers
 * Ensures malformed JSON, non-object JSON payloads, and invalid multipart bodies
 * consistently return HTTP 400 BAD_REQUEST instead of bubbling to HTTP 500.
 */

import type { NextRequest, NextResponse } from 'next/server';
import { apiError, type ApiErrorResponse } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';

export type ParseJsonObjectResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; response: NextResponse<ApiErrorResponse> };

export type ParseFormDataResult =
  | { ok: true; data: FormData }
  | { ok: false; response: NextResponse<ApiErrorResponse> };

/**
 * Safely parse a JSON request body and verify it is a non-null plain object (not an array or primitive).
 */
export async function parseJsonBody(
  request: NextRequest,
  errorMessage = 'Invalid JSON request body'
): Promise<ParseJsonObjectResult> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: apiError(ERROR_CODES.BAD_REQUEST, errorMessage, 400),
    };
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      response: apiError(ERROR_CODES.BAD_REQUEST, 'Request body must be a JSON object', 400),
    };
  }

  return { ok: true, data: raw as Record<string, unknown> };
}

/**
 * Safely parse a multipart/form-data request body, returning 400 on malformed or truncated payloads.
 */
export async function parseFormData(
  request: NextRequest,
  errorMessage = 'Expected valid multipart/form-data request body'
): Promise<ParseFormDataResult> {
  try {
    const data = await request.formData();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: apiError(ERROR_CODES.BAD_REQUEST, errorMessage, 400),
    };
  }
}
