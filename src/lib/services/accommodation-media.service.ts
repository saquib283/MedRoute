/**
 * Afzal Healthcare — Isolated Accommodation Media Storage Service
 * Persists partner hotel photography (JPEG, PNG, WebP) in storage/uploads/accommodations/
 * strictly separated from patient ePHI in storage/uploads/.
 */

import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import {
  ACCOMMODATION_MEDIA_FILENAME_REGEX,
  ACCOMMODATION_MEDIA_URL_PREFIX,
  ALLOWED_HOTEL_IMAGE_EXTENSIONS,
  ALLOWED_HOTEL_IMAGE_MIME_TYPES,
  MAX_HOTEL_IMAGE_SIZE_BYTES,
  extractAccommodationMediaFilename,
} from '@/lib/validation/hotel-form';

const DEFAULT_ACCOMMODATION_UPLOAD_DIR = path.join(
  process.cwd(),
  'storage',
  'uploads',
  'accommodations'
);

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export type AccommodationCanonicalMime = 'image/jpeg' | 'image/png' | 'image/webp';
export type AccommodationCanonicalExt = '.jpg' | '.png' | '.webp';

export type ValidateAccommodationImageResult =
  | {
      valid: true;
      canonicalMime: AccommodationCanonicalMime;
      ext: AccommodationCanonicalExt;
    }
  | {
      valid: false;
      message: string;
    };

export type SaveAccommodationImageResult =
  | {
      ok: true;
      filename: string;
      url: string;
      canonicalMime: AccommodationCanonicalMime;
      fileSize: number;
    }
  | {
      ok: false;
      message: string;
    };

export interface AccommodationMediaOptions {
  uploadDir?: string;
}

export function isValidAccommodationMediaFilename(filename: string | null | undefined): boolean {
  if (!filename) return false;
  if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
    return false;
  }
  return ACCOMMODATION_MEDIA_FILENAME_REGEX.test(filename);
}

function resolveUploadDir(options?: AccommodationMediaOptions): string {
  return options?.uploadDir || DEFAULT_ACCOMMODATION_UPLOAD_DIR;
}

export function inferAccommodationMimeFromFilename(
  filename: string
): AccommodationCanonicalMime | null {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return null;
}

/**
 * Validates an uploaded image buffer by size, extension, declared MIME type, and binary magic bytes.
 * Strictly allows JPEG, PNG, and WebP — rejecting SVG, PDF, HTML, or spoofed payloads.
 */
export function validateAccommodationImageBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): ValidateAccommodationImageResult {
  if (buffer.length === 0) {
    return { valid: false, message: 'Uploaded image file is empty' };
  }

  if (buffer.length > MAX_HOTEL_IMAGE_SIZE_BYTES) {
    return { valid: false, message: 'Image size exceeds 10MB limit' };
  }

  const ext = path.extname(fileName || '').toLowerCase();
  if (!(ALLOWED_HOTEL_IMAGE_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      valid: false,
      message: 'Unsupported image format. Allowed: JPG, JPEG, PNG, WebP',
    };
  }

  const normalizedMime = (mimeType || '').toLowerCase().trim();
  if (
    !normalizedMime ||
    !(ALLOWED_HOTEL_IMAGE_MIME_TYPES as readonly string[]).includes(normalizedMime)
  ) {
    return {
      valid: false,
      message: 'Unsupported MIME type. Allowed: image/jpeg, image/png, image/webp',
    };
  }

  let canonicalMime: AccommodationCanonicalMime | null = null;
  let canonicalExt: AccommodationCanonicalExt | null = null;

  if (ext === '.jpg' || ext === '.jpeg') {
    if (
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    ) {
      canonicalMime = 'image/jpeg';
      canonicalExt = '.jpg';
    }
  } else if (ext === '.png') {
    if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_MAGIC)) {
      canonicalMime = 'image/png';
      canonicalExt = '.png';
    }
  } else if (ext === '.webp') {
    if (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      canonicalMime = 'image/webp';
      canonicalExt = '.webp';
    }
  }

  if (!canonicalMime || !canonicalExt) {
    return {
      valid: false,
      message: 'Image content does not match its declared extension',
    };
  }

  if (normalizedMime !== canonicalMime) {
    return {
      valid: false,
      message: 'Declared MIME type does not match image content',
    };
  }

  return { valid: true, canonicalMime, ext: canonicalExt };
}

/**
 * Validates and persists a hotel image File into storage/uploads/accommodations/
 * using an opaque UUID filename.
 */
export async function saveAccommodationImage(
  file: File,
  options?: AccommodationMediaOptions
): Promise<SaveAccommodationImageResult> {
  if (!file || file.size <= 0) {
    return { ok: false, message: 'Uploaded image file is empty' };
  }

  if (file.size > MAX_HOTEL_IMAGE_SIZE_BYTES) {
    return { ok: false, message: 'Image size exceeds 10MB limit' };
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const validation = validateAccommodationImageBuffer(buffer, file.name, file.type);
  if (!validation.valid) {
    return { ok: false, message: validation.message };
  }

  const filename = `hotel_${crypto.randomUUID()}${validation.ext}`;
  const uploadDir = resolveUploadDir(options);
  await fs.mkdir(uploadDir, { recursive: true });
  await fs.writeFile(path.join(uploadDir, filename), buffer);

  return {
    ok: true,
    filename,
    url: `${ACCOMMODATION_MEDIA_URL_PREFIX}${filename}`,
    canonicalMime: validation.canonicalMime,
    fileSize: buffer.length,
  };
}

/**
 * Safely reads a managed accommodation image by validated UUID filename.
 * Returns null if the filename fails the strict regex or does not exist on disk.
 */
export async function readAccommodationImage(
  filename: string,
  options?: AccommodationMediaOptions
): Promise<{ buffer: Buffer; mimeType: AccommodationCanonicalMime; filename: string } | null> {
  if (!isValidAccommodationMediaFilename(filename)) {
    return null;
  }

  const mimeType = inferAccommodationMimeFromFilename(filename);
  if (!mimeType) {
    return null;
  }

  const uploadDir = resolveUploadDir(options);
  const resolvedPath = path.join(uploadDir, filename);

  try {
    const buffer = await fs.readFile(resolvedPath);
    return { buffer, mimeType, filename };
  } catch {
    return null;
  }
}

/**
 * Deletes local managed accommodation image files only if no Hotel.images array in the
 * database still references them. External HTTPS URLs are always ignored.
 */
export async function cleanupOrphanedAccommodationMedia(
  candidateUrls: string[],
  options?: AccommodationMediaOptions
): Promise<{ deleted: string[]; retained: string[] }> {
  const uniqueFilenames = Array.from(
    new Set(
      candidateUrls
        .map((url) => extractAccommodationMediaFilename(url))
        .filter((name): name is string => Boolean(name))
    )
  );

  if (uniqueFilenames.length === 0) {
    return { deleted: [], retained: [] };
  }

  const referencedFilenames = new Set<string>();
  try {
    if (typeof prisma?.hotel?.findMany === 'function') {
      const hotels = await prisma.hotel.findMany({
        select: { images: true },
      });
      for (const hotel of hotels) {
        const list = Array.isArray(hotel.images) ? hotel.images : [];
        for (const item of list) {
          if (typeof item === 'string') {
            const fname = extractAccommodationMediaFilename(item);
            if (fname) referencedFilenames.add(fname);
          }
        }
      }
    }
  } catch (err) {
    console.error('[Accommodation Media Cleanup Query Error]', err);
    // Conservative: retain all if DB lookup fails
    return { deleted: [], retained: uniqueFilenames };
  }

  const uploadDir = resolveUploadDir(options);
  const deleted: string[] = [];
  const retained: string[] = [];

  for (const filename of uniqueFilenames) {
    if (referencedFilenames.has(filename)) {
      retained.push(filename);
      continue;
    }
    try {
      await fs.unlink(path.join(uploadDir, filename));
      deleted.push(filename);
    } catch {
      // Already absent on disk; treat as cleaned up
    }
  }

  return { deleted, retained };
}

