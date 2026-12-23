import { NextRequest } from 'next/server';

jest.mock('@/lib/services/accommodation-media.service', () => ({
  saveAccommodationImage: jest.fn(),
  readAccommodationImage: jest.fn(),
  cleanupOrphanedAccommodationMedia: jest.fn(),
  isValidAccommodationMediaFilename: jest.fn((name: string) =>
    /^hotel_[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/i.test(name)
  ),
}));

jest.mock('@/lib/api/audit-logger', () => ({
  AUDIT_ACTIONS: { UPDATE: 'UPDATE', DELETE: 'DELETE' },
  createAuditLog: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    hotel: {
      findFirst: jest.fn(),
    },
  },
}));

import {
  cleanupOrphanedAccommodationMedia,
  readAccommodationImage,
  saveAccommodationImage,
} from '@/lib/services/accommodation-media.service';
import { POST as postAdminMedia } from '@/app/api/v1/accommodations/media/route';
import {
  DELETE as deleteMedia,
  GET as getMedia,
  HEAD as headMedia,
} from '@/app/api/v1/accommodations/media/[filename]/route';
import { POST as postHotelMedia } from '@/app/api/v1/hotel/property/media/route';

const mockSave = saveAccommodationImage as jest.Mock;
const mockRead = readAccommodationImage as jest.Mock;
const mockCleanup = cleanupOrphanedAccommodationMedia as jest.Mock;

const VALID_FILENAME = 'hotel_123e4567-e89b-12d3-a456-426614174000.webp';
const SAMPLE_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

function createUploadRequest(
  url: string,
  files: File[],
  headers: Record<string, string>
): NextRequest {
  const formData = new FormData();
  for (const f of files) {
    formData.append('files', f);
  }
  return new NextRequest(url, {
    method: 'POST',
    headers,
    body: formData,
  });
}

describe('Accommodation Media API Routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('POST /api/v1/accommodations/media enforces ADMIN role and returns 201 with uploaded media', async () => {
    const file = new File([SAMPLE_BYTES], 'suite.webp', { type: 'image/webp' });

    const mgrReq = createUploadRequest('http://localhost/api/v1/accommodations/media', [file], {
      'x-user-id': 'mgr-1',
      'x-user-email': 'mgr@example.com',
      'x-user-role': 'MANAGER',
    });
    expect((await postAdminMedia(mgrReq)).status).toBe(403);

    mockSave.mockResolvedValueOnce({
      ok: true,
      filename: VALID_FILENAME,
      url: `/api/v1/accommodations/media/${VALID_FILENAME}`,
      canonicalMime: 'image/webp',
      fileSize: SAMPLE_BYTES.length,
    });

    const admReq = createUploadRequest('http://localhost/api/v1/accommodations/media', [file], {
      'x-user-id': 'adm-1',
      'x-user-email': 'admin@example.com',
      'x-user-role': 'ADMIN',
    });
    const res = await postAdminMedia(admReq);
    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.success).toBe(true);
    expect(json.data.media).toEqual([
      {
        url: `/api/v1/accommodations/media/${VALID_FILENAME}`,
        filename: VALID_FILENAME,
        mimeType: 'image/webp',
        fileSize: SAMPLE_BYTES.length,
      },
    ]);
  });

  it('POST /api/v1/hotel/property/media allows scoped HOTEL staff and rejects PATIENT', async () => {
    const file = new File([SAMPLE_BYTES], 'lobby.webp', { type: 'image/webp' });

    const patReq = createUploadRequest('http://localhost/api/v1/hotel/property/media', [file], {
      'x-user-id': 'pat-1',
      'x-user-email': 'p@example.com',
      'x-user-role': 'PATIENT',
    });
    expect((await postHotelMedia(patReq)).status).toBe(403);

    mockSave.mockResolvedValueOnce({
      ok: true,
      filename: VALID_FILENAME,
      url: `/api/v1/accommodations/media/${VALID_FILENAME}`,
      canonicalMime: 'image/webp',
      fileSize: SAMPLE_BYTES.length,
    });

    const hotelReq = createUploadRequest('http://localhost/api/v1/hotel/property/media', [file], {
      'x-user-id': 'hot-u-1',
      'x-user-email': 'taj@example.com',
      'x-user-role': 'HOTEL',
      'x-user-hotel-id': 'hotel-1',
    });
    const res = await postHotelMedia(hotelReq);
    expect(res.status).toBe(201);
  });

  it('GET and HEAD /api/v1/accommodations/media/[filename] stream immutable images and return 404 for invalid files', async () => {
    mockRead.mockResolvedValueOnce({
      buffer: SAMPLE_BYTES,
      mimeType: 'image/webp',
      filename: VALID_FILENAME,
    });

    const req = new NextRequest(`http://localhost/api/v1/accommodations/media/${VALID_FILENAME}`);
    const res = await getMedia(req, { params: Promise.resolve({ filename: VALID_FILENAME }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/webp');
    expect(res.headers.get('Cache-Control')).toContain('immutable');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');

    mockRead.mockResolvedValueOnce({
      buffer: SAMPLE_BYTES,
      mimeType: 'image/webp',
      filename: VALID_FILENAME,
    });
    const headRes = await headMedia(req, { params: Promise.resolve({ filename: VALID_FILENAME }) });
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get('Content-Type')).toBe('image/webp');

    mockRead.mockResolvedValueOnce(null);
    const missingRes = await getMedia(
      new NextRequest('http://localhost/api/v1/accommodations/media/..%2Fsecret.pdf'),
      { params: Promise.resolve({ filename: '../secret.pdf' }) }
    );
    expect(missingRes.status).toBe(404);
  });

  it('DELETE /api/v1/accommodations/media/[filename] enforces ADMIN/HOTEL auth and runs orphan cleanup', async () => {
    const patReq = new NextRequest(`http://localhost/api/v1/accommodations/media/${VALID_FILENAME}`, {
      method: 'DELETE',
      headers: {
        'x-user-id': 'pat-1',
        'x-user-email': 'p@example.com',
        'x-user-role': 'PATIENT',
      },
    });
    expect(
      (await deleteMedia(patReq, { params: Promise.resolve({ filename: VALID_FILENAME }) })).status
    ).toBe(403);

    mockCleanup.mockResolvedValueOnce({ deleted: [VALID_FILENAME], retained: [] });
    const admReq = new NextRequest(`http://localhost/api/v1/accommodations/media/${VALID_FILENAME}`, {
      method: 'DELETE',
      headers: {
        'x-user-id': 'adm-1',
        'x-user-email': 'a@example.com',
        'x-user-role': 'ADMIN',
      },
    });
    const res = await deleteMedia(admReq, {
      params: Promise.resolve({ filename: VALID_FILENAME }),
    });
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.deleted).toBe(true);
    expect(mockCleanup).toHaveBeenCalledWith([`/api/v1/accommodations/media/${VALID_FILENAME}`]);
  });
});

