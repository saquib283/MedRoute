/**
 * Afzal Healthcare — Admin Accommodation Media Upload Endpoint
 * POST /api/v1/accommodations/media — Upload one or more partner hotel photos (ADMIN only)
 */

import { NextRequest } from 'next/server';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { MAX_HOTEL_IMAGES } from '@/lib/validation/hotel-form';
import {
  cleanupOrphanedAccommodationMedia,
  saveAccommodationImage,
} from '@/lib/services/accommodation-media.service';

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser.role !== 'ADMIN') {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Only Admins can upload partner hotel media via this endpoint',
        403
      );
    }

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

    const hotelIdRaw = formData.get('hotelId');
    const entityId =
      typeof hotelIdRaw === 'string' && hotelIdRaw.trim().length > 0
        ? hotelIdRaw.trim()
        : 'new-hotel';

    await createAuditLog({
      actorId: authUser.userId,
      action: AUDIT_ACTIONS.UPDATE,
      entityType: 'HotelMedia',
      entityId,
      newValue: {
        uploadedCount: uploaded.length,
        filenames: uploaded.map((item) => item.filename),
      },
      ipAddress: getClientIP(request),
    });

    return apiSuccess({ media: uploaded }, undefined, 201);
  } catch (err) {
    console.error('[Accommodations Media POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to upload accommodation photos', 500);
  }
}

