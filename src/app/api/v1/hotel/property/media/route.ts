/**
 * Afzal Healthcare — Partner Hotel Portal Media Upload & Cleanup Endpoint
 * POST /api/v1/hotel/property/media — Scoped upload for HOTEL partner staff (and ADMIN)
 * DELETE /api/v1/hotel/property/media?filename=... — Delete unreferenced uploaded hotel photo
 */

import { NextRequest } from 'next/server';
import { getClientIP } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { resolveScopedHotelContext } from '@/lib/hotel/hotel-scope';
import {
  ACCOMMODATION_MEDIA_URL_PREFIX,
  MAX_HOTEL_IMAGES,
} from '@/lib/validation/hotel-form';
import {
  cleanupOrphanedAccommodationMedia,
  isValidAccommodationMediaFilename,
  saveAccommodationImage,
} from '@/lib/services/accommodation-media.service';

export async function POST(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHotelContext(request);
    if (error || !context) return error!;

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Expected multipart/form-data request body', 400);
    }

    const rawEntries = [...formData.getAll('files'), ...formData.getAll('file')];
    const files = rawEntries.filter((entry): entry is File => entry instanceof File);

    if (files.length === 0) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'At least one image file is required', 400);
    }

    if (files.length > MAX_HOTEL_IMAGES) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `You can upload at most ${MAX_HOTEL_IMAGES} photos at once`,
        400
      );
    }

    const uploaded: Array<{
      url: string;
      filename: string;
      mimeType: string;
      fileSize: number;
    }> = [];

    for (const file of files) {
      const saved = await saveAccommodationImage(file);
      if (!saved.ok) {
        if (uploaded.length > 0) {
          await cleanupOrphanedAccommodationMedia(uploaded.map((item) => item.url));
        }
        return apiError(ERROR_CODES.BAD_REQUEST, `${file.name}: ${saved.message}`, 400);
      }
      uploaded.push({
        url: saved.url,
        filename: saved.filename,
        mimeType: saved.canonicalMime,
        fileSize: saved.fileSize,
      });
    }

    await createAuditLog({
      actorId: context.authUser.userId,
      action: AUDIT_ACTIONS.UPDATE,
      entityType: 'HotelMedia',
      entityId: context.hotelId,
      newValue: {
        uploadedCount: uploaded.length,
        filenames: uploaded.map((item) => item.filename),
      },
      ipAddress: getClientIP(request),
    });

    return apiSuccess({ media: uploaded }, undefined, 201);
  } catch (err) {
    console.error('[Hotel Property Media POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to upload hotel photos', 500);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { context, error } = await resolveScopedHotelContext(request);
    if (error || !context) return error!;

    const { searchParams } = new URL(request.url);
    const filename = searchParams.get('filename')?.trim() || '';
    if (!isValidAccommodationMediaFilename(filename)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid accommodation media filename', 400);
    }

    const url = `${ACCOMMODATION_MEDIA_URL_PREFIX}${filename}`;
    const result = await cleanupOrphanedAccommodationMedia([url]);
    const deleted = result.deleted.includes(filename);

    if (deleted) {
      await createAuditLog({
        actorId: context.authUser.userId,
        action: AUDIT_ACTIONS.DELETE,
        entityType: 'HotelMedia',
        entityId: context.hotelId,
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
    console.error('[Hotel Property Media DELETE Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to delete hotel photo', 500);
  }
}

