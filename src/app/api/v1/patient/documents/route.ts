/**
 * Afzal Healthcare — Patient Documents API Endpoint
 * GET /api/v1/patient/documents — List all documents
 * POST /api/v1/patient/documents — Upload new document (validated & stored privately)
 * DELETE /api/v1/patient/documents?id=... — Delete a document
 */

import path from 'path';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseFormData } from '@/lib/api/request';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { DOCUMENT_CATEGORY_LABELS, NOTIFICATION_TRIGGERS } from '@/lib/constants';
import {
  removeStoredFile,
  saveValidatedUpload,
} from '@/lib/services/document-storage.service';
import type { DocumentCategory } from '@prisma/client';

const PATIENT_UPLOAD_CATEGORIES = [
  'PASSPORT',
  'VISA',
  'MEDICAL_REPORT',
  'PRESCRIPTION',
  'INSURANCE',
  'FRRO_REGISTRATION',
] as const;

function sanitizeUploadedFileName(rawName: string): string {
  const normalized = (rawName || 'document').replace(/\\/g, '/');
  const base = path.basename(normalized);
  const cleaned = base
    .replace(/[\u0000-\u001F\u007F"<>|:*?]/g, '')
    .trim()
    .slice(0, 200);
  return cleaned || 'document';
}

function stripInternalDocumentFields<T extends Record<string, unknown>>(
  doc: T
): Omit<T, 'storageKey' | 'verifiedBy'> {
  const copy = { ...doc };
  delete copy.storageKey;
  delete copy.verifiedBy;
  return copy as Omit<T, 'storageKey' | 'verifiedBy'>;
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    // Locate patient
    const patient = await prisma.patient.findFirst({
      where: { userId: authUser!.userId },
    });

    if (!patient) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'Patient profile not found', 404);
    }

    const documents = await prisma.document.findMany({
      where: { patientId: patient.id },
      orderBy: { createdAt: 'desc' },
    });

    return apiSuccess({
      documents: documents.map((d) =>
        stripInternalDocumentFields(d as unknown as Record<string, unknown>)
      ),
    });
  } catch (err) {
    console.error('[Patient Documents GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch documents', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    // Locate patient
    const patient = await prisma.patient.findFirst({
      where: { userId: authUser!.userId },
    });

    if (!patient) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'Patient profile not found', 404);
    }

    // Parse form data
    const parsedForm = await parseFormData(request);
    if (!parsedForm.ok) return parsedForm.response;
    const formData = parsedForm.data;
    const rawFile = formData.get('file');
    const file = rawFile instanceof File ? rawFile : null;
    const rawCategory = formData.get('category');
    const categoryRaw = typeof rawCategory === 'string' ? rawCategory : null;

    if (!file || !categoryRaw) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'File and category are required', 400);
    }

    if (
      !(PATIENT_UPLOAD_CATEGORIES as readonly string[]).includes(categoryRaw)
    ) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid document category', 400);
    }

    const category = categoryRaw as DocumentCategory;

    const saved = await saveValidatedUpload(file, 'doc');
    if (!saved.ok) {
      return apiError(ERROR_CODES.BAD_REQUEST, saved.message, 400);
    }

    const sanitizedFileName = sanitizeUploadedFileName(file.name);

    // Create database document record preserving storageKey and sha256Hash
    let document;
    try {
      document = await prisma.document.create({
        data: {
          patientId: patient.id,
          uploadedBy: authUser!.userId,
          category,
          fileUrl: '',
          storageKey: saved.storageKey,
          fileName: sanitizedFileName,
          fileSize: saved.fileSize,
          mimeType: saved.canonicalMime,
          sha256Hash: saved.sha256Hash,
        },
      });
    } catch (dbErr) {
      await removeStoredFile(saved.storageKey);
      throw dbErr;
    }

    // Update fileUrl to point to unified authenticated download API
    const downloadUrl = `/api/v1/documents/${document.id}/download`;
    const updatedDocument = await prisma.document.update({
      where: { id: document.id },
      data: { fileUrl: downloadUrl },
    });

    // Notify assigned coordinator(s) of new patient upload
    try {
      const coordinatorIds = new Set<string>();
      if (patient.assignedManagerId) {
        coordinatorIds.add(patient.assignedManagerId);
      }
      if (prisma.case?.findMany) {
        const activeCases = await prisma.case.findMany({
          where: {
            patientId: patient.id,
            status: { not: 'CLOSED' },
            managerId: { not: null },
          },
          select: { managerId: true },
        });
        for (const c of activeCases) {
          if (c.managerId) coordinatorIds.add(c.managerId);
        }
      }

      if (coordinatorIds.size > 0) {
        const categoryLabel = DOCUMENT_CATEGORY_LABELS[category] || category;
        const rows = Array.from(coordinatorIds).map((userId) => ({
          userId,
          channel: 'IN_APP' as const,
          title: `New Patient Document Uploaded (${categoryLabel})`,
          body: `A patient uploaded "${sanitizedFileName}" (${categoryLabel}) for coordinator review.`,
          triggerEvent: NOTIFICATION_TRIGGERS.DOCUMENT_REQUIRED,
        }));
        if (prisma.notification?.createMany) {
          await prisma.notification.createMany({ data: rows });
        } else if (prisma.notification?.create) {
          for (const row of rows) {
            await prisma.notification.create({ data: row });
          }
        }
      }
    } catch (notifyErr) {
      console.error('[Patient Documents POST Notification Error]', notifyErr);
    }

    return apiSuccess({
      document: stripInternalDocumentFields(
        updatedDocument as unknown as Record<string, unknown>
      ),
    });
  } catch (err) {
    console.error('[Patient Documents POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to upload document', 500);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Document ID is required', 400);
    }

    // Fetch document details
    const document = await prisma.document.findUnique({
      where: { id },
      include: {
        patient: {
          select: { userId: true },
        },
      },
    });

    if (!document) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Document not found', 404);
    }

    // Enforce strict patient ownership and verification guards
    if (document.patient.userId !== authUser!.userId) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Unauthorized access to document', 403);
    }
    if (
      document.verificationStatus === 'VERIFIED' ||
      document.verificationStatus === 'ISSUED_BY_HOSPITAL'
    ) {
      return apiError(
        ERROR_CODES.FORBIDDEN,
        'Verified or hospital-issued documents cannot be deleted',
        403
      );
    }

    // Delete database record first; only remove physical file after DB commit succeeds
    await prisma.document.delete({
      where: { id },
    });

    await removeStoredFile(document.storageKey, document.fileUrl);

    await createAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.DELETE,
      entityType: 'Document',
      entityId: document.id,
      oldValue: {
        fileName: document.fileName,
        category: document.category,
        verificationStatus: document.verificationStatus,
      },
      ipAddress: getClientIP(request),
    });

    return apiSuccess({ message: 'Document deleted successfully' });
  } catch (err) {
    console.error('[Patient Documents DELETE Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to delete document', 500);
  }
}
