/**
 * Afzal Healthcare — Accommodation Media Streaming & Orphan Cleanup Endpoint
 * GET / HEAD /api/v1/accommodations/media/[filename] — Serve cached hotel photo
 * DELETE /api/v1/accommodations/media/[filename] — Delete unreferenced uploaded hotel photo
 */

import { NextRequest, NextResponse } from 'next/server';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { ACCOMMODATION_MEDIA_URL_PREFIX } from '@/lib/validation/hotel-form';
import {
  cleanupOrphanedAccommodationMedia,
  isValidAccommodationMediaFilename,
  readAccommodationImage,
} from '@/lib/services/accommodation-media.service';

function buildMediaHeaders(filename: string, mimeType: string, byteLength: number): Headers {
  const headers = new Headers();
  headers.set('Content-Type', mimeType);
  headers.set('Content-Length', String(byteLength));
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('ETag', `W/"${filename}"`);
  return headers;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await params;
    const image = await readAccommodationImage(filename);
    if (!image) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Accommodation photo not found', 404);
    }

    const etag = `W/"${image.filename}"`;
    if (request.headers.get('if-none-match') === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    }

    return new NextResponse(new Uint8Array(image.buffer), {
      status: 200,
      headers: buildMediaHeaders(image.filename, image.mimeType, image.buffer.length),
    });
  } catch (err) {
    console.error('[Accommodations Media GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to serve accommodation photo', 500);
  }
}

export async function HEAD(
  _request: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await params;
    const image = await readAccommodationImage(filename);
    if (!image) {
      return new NextResponse(null, { status: 404 });
    }

    return new NextResponse(null, {
      status: 200,
      headers: buildMediaHeaders(image.filename, image.mimeType, image.buffer.length),
    });
  } catch (err) {
    console.error('[Accommodations Media HEAD Error]', err);
    return new NextResponse(null, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser.role !== 'ADMIN' && authUser.role !== 'HOTEL') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Unauthorized to remove accommodation media', 403);
    }

    const { filename } = await params;
    if (!isValidAccommodationMediaFilename(filename)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid accommodation media filename', 400);
    }

    const url = `${ACCOMMODATION_MEDIA_URL_PREFIX}${filename}`;
    const result = await cleanupOrphanedAccommodationMedia([url]);
    const deleted = result.deleted.includes(filename);

    if (deleted) {
      await createAuditLog({
        actorId: authUser.userId,
        action: AUDIT_ACTIONS.DELETE,
        entityType: 'HotelMedia',
        entityId: filename,
        oldValue: { filename, url },
        ipAddress: getClientIP(request),
      });
    }

    return apiSuccess({
      filename,
      deleted,
      retained: result.retained.includes(filename),
    });
  } catch (err) {
    console.error('[Accommodations Media DELETE Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to delete accommodation media', 500);
  }
}

