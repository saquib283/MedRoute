import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    hotel: {
      findMany: jest.fn(),
    },
  },
}));

import prisma from '@/lib/prisma';
import {
  cleanupOrphanedAccommodationMedia,
  isValidAccommodationMediaFilename,
  readAccommodationImage,
  saveAccommodationImage,
  validateAccommodationImageBuffer,
} from '@/lib/services/accommodation-media.service';
import {
  ACCOMMODATION_MEDIA_URL_PREFIX,
  MAX_HOTEL_IMAGE_SIZE_BYTES,
  extractAccommodationMediaFilename,
  isManagedAccommodationMediaUrl,
} from '@/lib/validation/hotel-form';

const mockedPrisma = prisma as unknown as {
  hotel: { findMany: jest.Mock };
};

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

describe('accommodation-media.service', () => {
  let tempDir: string;

  beforeEach(async () => {
    jest.clearAllMocks();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'medroute-hotel-media-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('validates JPEG, PNG, and WebP magic bytes and rejects SVG, PDF, spoofing, empty, and oversized buffers', () => {
    expect(validateAccommodationImageBuffer(JPEG_BYTES, 'suite.jpeg', 'image/jpeg')).toEqual({
      valid: true,
      canonicalMime: 'image/jpeg',
      ext: '.jpg',
    });
    expect(validateAccommodationImageBuffer(PNG_BYTES, 'lobby.png', 'image/png')).toEqual({
      valid: true,
      canonicalMime: 'image/png',
      ext: '.png',
    });
    expect(validateAccommodationImageBuffer(WEBP_BYTES, 'exterior.webp', 'image/webp')).toEqual({
      valid: true,
      canonicalMime: 'image/webp',
      ext: '.webp',
    });

    // Rejects SVG XSS
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(validateAccommodationImageBuffer(svg, 'evil.svg', 'image/svg+xml').valid).toBe(false);

    // Rejects PDF
    const pdf = Buffer.from('%PDF-1.4\n%...');
    expect(validateAccommodationImageBuffer(pdf, 'doc.pdf', 'application/pdf').valid).toBe(false);

    // Rejects extension/magic-byte mismatch (PNG bytes declared as JPEG)
    expect(validateAccommodationImageBuffer(PNG_BYTES, 'fake.jpg', 'image/jpeg').valid).toBe(false);

    // Rejects MIME/content mismatch
    expect(validateAccommodationImageBuffer(JPEG_BYTES, 'photo.jpg', 'image/png').valid).toBe(false);

    // Rejects empty buffer
    expect(validateAccommodationImageBuffer(Buffer.alloc(0), 'empty.jpg', 'image/jpeg').valid).toBe(
      false
    );

    // Rejects oversized buffer (> 10MB)
    const oversized = Buffer.alloc(MAX_HOTEL_IMAGE_SIZE_BYTES + 1);
    JPEG_BYTES.copy(oversized);
    expect(validateAccommodationImageBuffer(oversized, 'huge.jpg', 'image/jpeg').valid).toBe(false);
  });

  it('recognizes managed accommodation media URLs and rejects traversal filenames', () => {
    const validFile = 'hotel_123e4567-e89b-12d3-a456-426614174000.webp';
    const validUrl = `${ACCOMMODATION_MEDIA_URL_PREFIX}${validFile}`;

    expect(isValidAccommodationMediaFilename(validFile)).toBe(true);
    expect(isManagedAccommodationMediaUrl(validUrl)).toBe(true);
    expect(extractAccommodationMediaFilename(validUrl)).toBe(validFile);

    expect(isValidAccommodationMediaFilename('../doc_123.pdf')).toBe(false);
    expect(isValidAccommodationMediaFilename('doc_123e4567-e89b-12d3-a456-426614174000.jpg')).toBe(
      false
    );
    expect(isValidAccommodationMediaFilename('hotel_123e4567-e89b-12d3-a456-426614174000.svg')).toBe(
      false
    );
    expect(isManagedAccommodationMediaUrl('https://images.unsplash.com/photo-1.jpg')).toBe(false);
    expect(extractAccommodationMediaFilename('/api/v1/accommodations/media/../secret.jpg')).toBeNull();
  });

  it('persists validated images to isolated directory, reads them back safely, and blocks traversal reads', async () => {
    const file = new File([WEBP_BYTES], 'recovery-suite.webp', { type: 'image/webp' });
    const saved = await saveAccommodationImage(file, { uploadDir: tempDir });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    expect(saved.url).toBe(`${ACCOMMODATION_MEDIA_URL_PREFIX}${saved.filename}`);
    expect(saved.filename).toMatch(/^hotel_[0-9a-f-]{36}\.webp$/);
    expect(saved.canonicalMime).toBe('image/webp');
    expect(saved.fileSize).toBe(WEBP_BYTES.length);

    const loaded = await readAccommodationImage(saved.filename, { uploadDir: tempDir });
    expect(loaded).not.toBeNull();
    expect(loaded?.mimeType).toBe('image/webp');
    expect(loaded?.buffer.equals(WEBP_BYTES)).toBe(true);

    // Traversal and non-hotel prefix reads always return null
    expect(await readAccommodationImage('../passport.jpg', { uploadDir: tempDir })).toBeNull();
    expect(
      await readAccommodationImage('doc_123e4567-e89b-12d3-a456-426614174000.jpg', {
        uploadDir: tempDir,
      })
    ).toBeNull();
  });

  it('cleans up only unreferenced managed local images and leaves external URLs and referenced images intact', async () => {
    const fileA = new File([JPEG_BYTES], 'a.jpg', { type: 'image/jpeg' });
    const fileB = new File([PNG_BYTES], 'b.png', { type: 'image/png' });
    const savedA = await saveAccommodationImage(fileA, { uploadDir: tempDir });
    const savedB = await saveAccommodationImage(fileB, { uploadDir: tempDir });
    expect(savedA.ok && savedB.ok).toBe(true);
    if (!savedA.ok || !savedB.ok) return;

    // Hotel still references savedA, but savedB is orphaned
    mockedPrisma.hotel.findMany.mockResolvedValue([
      {
        id: 'hotel-1',
        images: [savedA.url, 'https://images.unsplash.com/photo-1.jpg'],
      },
    ]);

    const result = await cleanupOrphanedAccommodationMedia(
      [savedA.url, savedB.url, 'https://images.unsplash.com/photo-2.jpg'],
      { uploadDir: tempDir }
    );

    expect(result.deleted).toEqual([savedB.filename]);
    expect(result.retained).toEqual([savedA.filename]);

    // savedA still exists on disk; savedB was removed
    expect(await readAccommodationImage(savedA.filename, { uploadDir: tempDir })).not.toBeNull();
    expect(await readAccommodationImage(savedB.filename, { uploadDir: tempDir })).toBeNull();
  });
});

