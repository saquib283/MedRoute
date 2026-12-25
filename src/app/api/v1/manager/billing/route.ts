/**
 * Afzal Healthcare — Manager Billing & Itemized Invoicing API
 * GET /api/v1/manager/billing — List all patient medical bills with line items (and optional ?meta=true)
 * POST /api/v1/manager/billing — Create a new bill with itemized cost breakdowns
 * PATCH /api/v1/manager/billing — Record payments or update bill status, due date, notes, or hospital
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { parseFormData, parseJsonBody } from '@/lib/api/request';
import { SYSTEM_LIMITS } from '@/lib/constants';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import { SUPPORTED_CURRENCIES } from '@/lib/currency/currencies';
import {
  removeStoredFile,
  saveValidatedUpload,
} from '@/lib/services/document-storage.service';
import {
  deriveBillStatus,
  getManagerBillingMetadata,
  roundCurrencyAmount,
  syncCaseSettleBillSteps,
  updateMedicalBill,
} from '@/lib/services/billing.service';

const BILL_STATUS_VALUES = ['PENDING', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'] as const;
const BILL_CATEGORY_VALUES = [
  'HOSPITAL_SURGERY',
  'PHARMACY',
  'DIAGNOSTICS',
  'CONSULTATION',
  'GENERAL',
  'ACCOMMODATION',
  'LOGISTICS',
  'OTHER',
] as const;

const SUPPORTED_CURRENCY_SET = new Set(Object.keys(SUPPORTED_CURRENCIES));
const DECIMAL_10_2_MAX = 99_999_999.99;
const DECIMAL_12_2_MAX = 9_999_999_999.99;

const getQuerySchema = z.object({
  caseId: z.string().trim().min(1).optional(),
  patientId: z.string().trim().min(1).optional(),
  status: z.enum(BILL_STATUS_VALUES).optional(),
});

const billItemSchema = z.object({
  description: z.string().trim().min(1, 'Line item description is required').max(500),
  quantity: z.coerce
    .number()
    .finite('Line item quantity must be finite')
    .int('Line item quantity must be a positive integer')
    .positive('Line item quantity must be a positive integer')
    .max(1_000_000, 'Line item quantity exceeds maximum allowed'),
  unitPrice: z.coerce
    .number()
    .finite('Line item unitPrice must be finite')
    .positive('Line item unitPrice must be greater than zero')
    .max(DECIMAL_10_2_MAX, `Line item unitPrice cannot exceed ${DECIMAL_10_2_MAX}`),
  category: z.string().trim().max(60).optional(),
});

const createBillSchema = z
  .object({
    caseId: z.string().trim().min(1, 'caseId is required'),
    patientId: z.string().trim().min(1, 'patientId is required'),
    hospitalId: z.string().trim().min(1).nullable().optional(),
    title: z.string().trim().min(1, 'title is required').max(200),
    category: z
      .string()
      .trim()
      .transform((c) => c.toUpperCase())
      .pipe(z.enum(BILL_CATEGORY_VALUES))
      .default('HOSPITAL_SURGERY'),
    paidAmount: z.coerce
      .number()
      .finite('paidAmount must be finite')
      .min(0, 'Paid amount cannot be negative')
      .max(DECIMAL_12_2_MAX, `Paid amount cannot exceed ${DECIMAL_12_2_MAX}`)
      .default(0),
    currency: z
      .string()
      .trim()
      .transform((c) => c.toUpperCase())
      .refine((c) => SUPPORTED_CURRENCY_SET.has(c), 'Unsupported currency code')
      .default('USD'),
    status: z.enum(BILL_STATUS_VALUES).default('PENDING'),
    dueDate: z.string().trim().nullable().optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
    items: z
      .array(billItemSchema)
      .min(1, 'At least one line item is required')
      .max(200, 'Too many line items'),
  })
  .superRefine((data, ctx) => {
    if (data.status === 'CANCELLED' && data.paidAmount > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Cannot create a pre-cancelled bill with a non-zero paidAmount',
        path: ['status'],
      });
    }
  });

function stripStorageKey<T>(bill: T): T {
  if (!bill || typeof bill !== 'object') return bill;
  const { storageKey: _storageKey, ...rest } = bill as Record<string, unknown>;
  void _storageKey;
  return rest as T;
}

function isPrismaUniqueError(err: unknown): { isP2002: boolean; target: string } {
  if (typeof err !== 'object' || err === null || !('code' in err)) {
    return { isP2002: false, target: '' };
  }
  const e = err as { code?: unknown; meta?: { target?: unknown } };
  if (e.code !== 'P2002') return { isP2002: false, target: '' };
  const target = Array.isArray(e.meta?.target)
    ? e.meta.target.join(',')
    : typeof e.meta?.target === 'string'
      ? e.meta.target
      : '';
  return { isP2002: true, target };
}

class ClosedCaseBillError extends Error {
  constructor() {
    super('Cannot create medical bill for a closed case');
    this.name = 'ClosedCaseBillError';
  }
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser!.role !== 'MANAGER' && authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Manager or Admin access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const parsedQuery = getQuerySchema.safeParse({
      caseId: searchParams.get('caseId') || undefined,
      patientId: searchParams.get('patientId') || undefined,
      status: searchParams.get('status') || undefined,
    });
    if (!parsedQuery.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsedQuery.error.issues[0]?.message || 'Invalid query parameters',
        400
      );
    }

    const { caseId, patientId, status } = parsedQuery.data;
    const includeMeta = searchParams.get('meta') === 'true';

    const where: Prisma.MedicalBillWhereInput = {};
    if (caseId) where.caseId = caseId;
    if (patientId) where.patientId = patientId;
    if (status) where.status = status;
    if (authUser!.role === 'MANAGER') {
      where.case = {
        OR: [
          { managerId: authUser!.userId },
          { patient: { assignedManagerId: authUser!.userId } },
        ],
      };
    }

    const bills = await prisma.medicalBill.findMany({
      where,
      include: {
        patient: {
          select: {
            id: true,
            user: {
              select: { fullName: true, email: true },
            },
          },
        },
        hospital: {
          select: { name: true, city: true },
        },
        items: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const sanitizedBills = bills.map(stripStorageKey);

    if (includeMeta) {
      const metadata = await getManagerBillingMetadata({
        userId: authUser!.userId,
        role: authUser!.role,
      });
      return apiSuccess({ bills: sanitizedBills, metadata });
    }

    return apiSuccess({ bills: sanitizedBills });
  } catch (err) {
    console.error('[Manager Billing GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch medical bills', 500);
  }
}

export async function POST(request: NextRequest) {
  let savedStorageKey: string | null = null;
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    if (authUser!.role !== 'MANAGER' && authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Manager or Admin access required', 403);
    }

    const contentType = request.headers.get('content-type') || '';

    let rawInput: Record<string, unknown>;
    let uploadFile: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const contentLength = Number(request.headers.get('content-length') || '0');
      if (
        Number.isFinite(contentLength) &&
        contentLength > SYSTEM_LIMITS.MAX_FILE_SIZE_BYTES + 1024 * 1024
      ) {
        return apiError(ERROR_CODES.FILE_TOO_LARGE, 'Upload exceeds maximum allowed size', 413);
      }
      const parsedForm = await parseFormData(request);
      if (!parsedForm.ok) return parsedForm.response;
      const formData = parsedForm.data;
      let itemsParsed: unknown = [];
      const itemsJson = formData.get('items');
      if (typeof itemsJson === 'string' && itemsJson.trim()) {
        try {
          itemsParsed = JSON.parse(itemsJson);
        } catch {
          return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid items JSON payload', 400);
        }
      }

      rawInput = {
        caseId: formData.get('caseId') ?? '',
        patientId: formData.get('patientId') ?? '',
        hospitalId: formData.get('hospitalId') ? String(formData.get('hospitalId')) : null,
        title: formData.get('title') ?? '',
        category: formData.get('category') || 'HOSPITAL_SURGERY',
        paidAmount: formData.get('paidAmount') || 0,
        currency: formData.get('currency') || 'USD',
        status: formData.get('status') || 'PENDING',
        dueDate: formData.get('dueDate') ? String(formData.get('dueDate')) : null,
        notes: formData.get('notes') ? String(formData.get('notes')) : null,
        items: itemsParsed,
      };

      const rawFile = formData.get('file');
      uploadFile = rawFile instanceof File && rawFile.size > 0 ? rawFile : null;
    } else {
      const parsedBody = await parseJsonBody(request);
      if (!parsedBody.ok) return parsedBody.response;
      rawInput = parsedBody.data;
    }

    const parsed = createBillSchema.safeParse(rawInput);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid medical bill payload',
        400
      );
    }

    const {
      caseId,
      patientId,
      hospitalId,
      title,
      category,
      paidAmount,
      currency,
      status,
      dueDate: dueDateStr,
      notes,
      items: itemsRaw,
    } = parsed.data;
    const normalizedHospitalId = hospitalId || null;

    // Validate dueDate BEFORE any disk upload
    const dueDate = dueDateStr ? new Date(dueDateStr) : null;
    if (dueDate && Number.isNaN(dueDate.getTime())) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid due date', 400);
    }

    // Verify case existence and ownership BEFORE writing any uploaded file to disk
    const caseRecord = await prisma.case.findUnique({
      where: { id: caseId },
      include: {
        patient: { select: { assignedManagerId: true } },
      },
    });
    if (!caseRecord) {
      return apiError(ERROR_CODES.CASE_NOT_FOUND, 'Case not found', 404);
    }
    if (caseRecord.patientId !== patientId) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Case does not belong to the specified patient', 403);
    }
    if (
      authUser!.role === 'MANAGER' &&
      caseRecord.managerId !== authUser!.userId &&
      caseRecord.patient?.assignedManagerId !== authUser!.userId
    ) {
      return apiError(ERROR_CODES.FORBIDDEN, 'Case is not assigned to you', 403);
    }
    if (authUser!.role === 'MANAGER' && caseRecord.status === 'CLOSED') {
      return apiError(
        ERROR_CODES.CASE_ALREADY_CLOSED,
        'Cannot create medical bill for a closed case',
        400
      );
    }

    // Compute line item totals with strict overflow guard
    let calculatedTotal = 0;
    const processedItems: Array<{
      description: string;
      quantity: number;
      unitPrice: number;
      amount: number;
      category: string;
    }> = [];

    for (const item of itemsRaw) {
      const itemAmount = roundCurrencyAmount(item.quantity * item.unitPrice);
      if (!Number.isFinite(itemAmount) || itemAmount <= 0 || itemAmount > DECIMAL_12_2_MAX) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Line item amount exceeds supported maximum', 400);
      }
      calculatedTotal += itemAmount;
      processedItems.push({
        description: item.description,
        quantity: item.quantity,
        unitPrice: roundCurrencyAmount(item.unitPrice),
        amount: itemAmount,
        category: item.category || 'GENERAL',
      });
    }

    calculatedTotal = roundCurrencyAmount(calculatedTotal);
    if (!Number.isFinite(calculatedTotal) || calculatedTotal <= 0 || calculatedTotal > DECIMAL_12_2_MAX) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Total bill amount exceeds supported maximum', 400);
    }

    if (paidAmount > calculatedTotal + 0.005) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        'Paid amount cannot be negative or exceed total invoice amount',
        400
      );
    }

    const normalizedPaid = Math.min(calculatedTotal, roundCurrencyAmount(paidAmount));
    const normalizedStatus = deriveBillStatus(calculatedTotal, normalizedPaid, status);

    if (normalizedHospitalId) {
      const hospital = await prisma.hospital.findUnique({
        where: { id: normalizedHospitalId },
        select: { id: true },
      });
      if (!hospital) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'Hospital not found', 400);
      }
    }

    let fileName: string | null = null;
    if (uploadFile) {
      const saved = await saveValidatedUpload(uploadFile, 'bill');
      if (!saved.ok) {
        return apiError(ERROR_CODES.BAD_REQUEST, saved.message, 400);
      }
      savedStorageKey = saved.storageKey;
      fileName = uploadFile.name;
    }

    let finalBill: Record<string, unknown> | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const billNumber = generateVerificationCode('MR-BILL');
      try {
        finalBill = await prisma.$transaction(async (tx) => {
          if (typeof tx.case?.findUnique === 'function') {
            const currentCase = await tx.case.findUnique({
              where: { id: caseId },
              select: { status: true },
            });
            if (authUser!.role === 'MANAGER' && currentCase?.status === 'CLOSED') {
              throw new ClosedCaseBillError();
            }
          }

          const newBill = await tx.medicalBill.create({
            data: {
              billNumber,
              caseId,
              patientId,
              hospitalId: normalizedHospitalId,
              title,
              category,
              totalAmount: calculatedTotal,
              paidAmount: normalizedPaid,
              currency,
              status: normalizedStatus,
              dueDate,
              fileUrl: null,
              storageKey: savedStorageKey,
              fileName,
              notes: notes || null,
              createdBy: authUser!.userId,
              items: {
                create: processedItems,
              },
            },
            include: {
              items: true,
              patient: {
                select: {
                  id: true,
                  user: { select: { fullName: true, email: true } },
                },
              },
              hospital: {
                select: { id: true, name: true, city: true },
              },
            },
          });

          const updatedOrCreated = savedStorageKey
            ? await tx.medicalBill.update({
                where: { id: newBill.id },
                data: { fileUrl: `/api/v1/documents/bill/${newBill.id}/download` },
                include: {
                  items: true,
                  patient: {
                    select: {
                      id: true,
                      user: { select: { fullName: true, email: true } },
                    },
                  },
                  hospital: {
                    select: { id: true, name: true, city: true },
                  },
                },
              })
            : newBill;

          if (normalizedStatus === 'PAID') {
            await syncCaseSettleBillSteps(tx, caseId);
          }

          return updatedOrCreated as unknown as Record<string, unknown>;
        });
        break;
      } catch (dbErr) {
        if (dbErr instanceof ClosedCaseBillError) {
          if (savedStorageKey) {
            await removeStoredFile(savedStorageKey);
            savedStorageKey = null;
          }
          return apiError(ERROR_CODES.CASE_ALREADY_CLOSED, dbErr.message, 400);
        }
        const unique = isPrismaUniqueError(dbErr);
        if (
          unique.isP2002 &&
          (unique.target.includes('bill_number') || unique.target.includes('billNumber')) &&
          attempt < 4
        ) {
          continue;
        }
        if (savedStorageKey) {
          await removeStoredFile(savedStorageKey);
          savedStorageKey = null;
        }
        throw dbErr;
      }
    }

    if (!finalBill) {
      throw new Error('Failed to generate unique bill number');
    }

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'MedicalBill',
      entityId: String(finalBill.id ?? ''),
      newValue: {
        billNumber: finalBill.billNumber,
        caseId,
        patientId,
        hospitalId: normalizedHospitalId,
        title,
        category,
        totalAmount: calculatedTotal,
        paidAmount: normalizedPaid,
        currency,
        status: normalizedStatus,
      },
      ipAddress: getClientIP(request),
      userAgent: request.headers.get('user-agent') || 'Unknown',
      requestMethod: 'POST',
      route: '/api/v1/manager/billing',
    });

    return apiSuccess({ bill: stripStorageKey(finalBill) });
  } catch (err) {
    if (savedStorageKey) {
      await removeStoredFile(savedStorageKey);
    }
    console.error('[Manager Billing POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to create medical bill', 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const payload = parsedBody.data;
    const ipAddress = getClientIP(request);
    const userAgent = request.headers.get('user-agent') || 'Unknown';

    const result = await updateMedicalBill({
      billId: payload.billId,
      paymentAmount: payload.paymentAmount,
      paidAmount: payload.paidAmount,
      status: payload.status,
      dueDate: payload.dueDate,
      notes: payload.notes,
      hospitalId: payload.hospitalId,
      actor: {
        userId: authUser!.userId,
        role: authUser!.role,
        ipAddress,
      },
    });

    if (!result.ok) {
      return apiError(result.code, result.message, result.status);
    }

    const billRecord = result.data.bill as Record<string, unknown> | undefined;
    const sanitizedBill = billRecord ? stripStorageKey(billRecord) : result.data.bill;

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: AUDIT_ACTIONS.UPDATE_BILL,
      entityType: 'MedicalBill',
      entityId: String(billRecord?.id ?? payload.billId ?? ''),
      newValue: {
        paidAmount: billRecord?.paidAmount !== undefined ? Number(billRecord.paidAmount) : undefined,
        status: billRecord?.status,
        paymentAmount: payload.paymentAmount,
        dueDate: payload.dueDate,
        hospitalId: payload.hospitalId,
      },
      ipAddress,
      userAgent,
      requestMethod: 'PATCH',
      route: '/api/v1/manager/billing',
    });

    return apiSuccess({ ...result.data, bill: sanitizedBill });
  } catch (err) {
    console.error('[Manager Billing PATCH Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to update medical bill', 500);
  }
}
