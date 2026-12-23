import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { sanitizeInvoiceForViewer } from '@/lib/services/billing.service';

function stripInternalMarkers(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const cleaned = text
    .replace(/\[idempotency:[^\]]*\]/gi, '')
    .replace(/\[SIMULATED[^\]]*\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned || null;
}

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient portal access required', 403);
    }

    const patient = await prisma.patient.findUnique({
      where: { userId: authUser!.userId },
      select: { id: true },
    });
    if (!patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient not found', 404);
    }

    const invoices = await prisma.invoice.findMany({
      where: { case: { patientId: patient.id }, status: { not: 'DRAFT' } },
      select: {
        id: true,
        caseId: true,
        hospitalId: true,
        hotelId: true,
        quoteId: true,
        invoiceNumber: true,
        invoiceType: true,
        status: true,
        subtotal: true,
        taxRate: true,
        taxAmount: true,
        milestoneName: true,
        installmentNumber: true,
        totalInstallments: true,
        totalAmount: true,
        paidAmount: true,
        balanceDue: true,
        currency: true,
        notes: true,
        dueDate: true,
        issuedAt: true,
        createdAt: true,
        updatedAt: true,
        lineItems: {
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            invoiceId: true,
            description: true,
            quantity: true,
            unitPrice: true,
            totalPrice: true,
            category: true,
            sortOrder: true,
            createdAt: true,
          },
        },
        payments: {
          orderBy: { paidAt: 'desc' },
          select: {
            id: true,
            invoiceId: true,
            amount: true,
            paymentMethod: true,
            referenceNo: true,
            isSimulated: true,
            paidAt: true,
            notes: true,
            createdAt: true,
          },
        },
        hospital: { select: { id: true, name: true, city: true } },
        hotel: { select: { id: true, name: true, city: true } },
        case: { select: { id: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const sanitizedInvoices = invoices.map((inv) => {
      const viewerClean = sanitizeInvoiceForViewer(
        inv as unknown as Record<string, unknown>,
        authUser!.role
      );
      const {
        createdBy: _createdBy,
        idempotencyKey: _idempotencyKey,
        requestHash: _requestHash,
        notes,
        payments,
        ...rest
      } = viewerClean;
      void _createdBy;
      void _idempotencyKey;
      void _requestHash;

      const cleanedPayments = Array.isArray(payments)
        ? payments.map((p) => {
            if (!p || typeof p !== 'object') return p;
            const { recordedBy: _recordedBy, notes: pNotes, ...pRest } = p as Record<string, unknown>;
            void _recordedBy;
            return { ...pRest, notes: stripInternalMarkers(pNotes) };
          })
        : payments;

      return {
        ...rest,
        notes: stripInternalMarkers(notes),
        ...(cleanedPayments !== undefined ? { payments: cleanedPayments } : {}),
      };
    });

    return apiSuccess({ invoices: sanitizedInvoices });
  } catch (err) {
    console.error('Failed to load patient invoices:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to load invoices', 500);
  }
}
