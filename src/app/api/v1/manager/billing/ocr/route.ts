/**
 * Afzal Healthcare — Multi-Page PDF Stream OCR Medical Bill Extraction API
 * POST /api/v1/manager/billing/ocr — Validate uploaded invoices/scans and extract itemized lines.
 */

import { NextRequest } from 'next/server';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseFormData } from '@/lib/api/request';
import { createAuditLog } from '@/lib/api/audit-logger';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { validateUploadBuffer } from '@/lib/services/document-storage.service';
import {
  MAX_TOTAL_INFLATE_BYTES,
  parseMultiPageMedicalBillOcr,
  type OcrInputFile,
} from '@/lib/services/billing-ocr.service';

const MAX_OCR_FILES = 10;
const MAX_TOTAL_UPLOAD_BYTES = 30 * 1024 * 1024; // 30 MB cumulative upload limit

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser!.role !== 'MANAGER' && authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Manager or Admin access required', 403);
    }

    const parsedForm = await parseFormData(request);
    if (!parsedForm.ok) return parsedForm.response;
    const formData = parsedForm.data;
    const rawFiles = formData.getAll('files');
    const singleFile = formData.get('file');

    const filesToProcess: File[] = [];
    for (const entry of rawFiles) {
      if (entry instanceof File && entry.size > 0) {
        filesToProcess.push(entry);
      }
    }
    if (filesToProcess.length === 0 && singleFile instanceof File && singleFile.size > 0) {
      filesToProcess.push(singleFile);
    }

    if (filesToProcess.length === 0) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Please upload one or more valid medical bill page files to scan',
        400
      );
    }

    if (filesToProcess.length > MAX_OCR_FILES) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `Too many files uploaded; maximum is ${MAX_OCR_FILES} pages per scan`,
        400
      );
    }

    const totalUploadBytes = filesToProcess.reduce((sum, file) => sum + file.size, 0);
    if (totalUploadBytes > MAX_TOTAL_UPLOAD_BYTES) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Combined upload size exceeds the 30 MB OCR limit',
        400
      );
    }

    const preparedFiles: OcrInputFile[] = [];
    let totalBytes = 0;
    for (const file of filesToProcess) {
      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      totalBytes += buffer.byteLength;
      if (totalBytes > MAX_TOTAL_UPLOAD_BYTES) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          'Combined upload size exceeds the 30 MB OCR limit',
          400
        );
      }
      const validation = validateUploadBuffer(buffer, file.name, file.type);
      if (!validation.valid) {
        return apiError(ERROR_CODES.BAD_REQUEST, validation.message, 400);
      }
      preparedFiles.push({
        name: file.name,
        type: validation.canonicalMime,
        buffer,
      });
    }

    const sharedDecompressionBudget = { remainingBytes: MAX_TOTAL_INFLATE_BYTES };
    const result = parseMultiPageMedicalBillOcr(preparedFiles, {
      budget: sharedDecompressionBudget,
    });

    await createAuditLog({
      actorId: authUser!.userId,
      action: 'OCR_SCAN_BILL',
      entityType: 'MedicalBillOcr',
      entityId: 'batch',
      newValue: {
        fileCount: preparedFiles.length,
        totalBytes,
        extractionMode: result.extractionMode,
        pageCount: result.pageCount,
        itemsFound: result.items.length,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || undefined,
      requestMethod: request.method,
      route: '/api/v1/manager/billing/ocr',
    });

    return apiSuccess({ ocr: result });
  } catch (err) {
    console.error('[Multi-Page OCR Billing Route Error]', err);
    return apiError(
      ERROR_CODES.INTERNAL_ERROR,
      'Failed to process multi-page document with OCR engine',
      500
    );
  }
}
