/**
 * MediRoute India — Patient Billing API Endpoint
 * GET  /api/v1/patient/billing — Retrieve invoices, summary, and itemized medical bills
 * POST /api/v1/patient/billing — Record international wire payment against an invoice
 */

import { NextRequest } from 'next/server';
import type { PaymentMethod } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createAuditLog } from '@/lib/api/audit-logger';
import { generateVerificationCode, computeSha256 } from '@/lib/legal/crypto-proof';
import { sanitizeInvoiceForViewer, syncCaseSettleBillSteps } from '@/lib/services/billing.service';

const ALLOWED_BILLING_PAYMENT_METHODS = [
  'CARD',
  'BANK_TRANSFER',
  'WIRE_TRANSFER',
  'INTERNATIONAL_WIRE',
  'UPI',
  'INSURANCE_DIRECT',
  'CASH',
] as const;

type BillingPaymentMethodInput = (typeof ALLOWED_BILLING_PAYMENT_METHODS)[number];

function toPrismaPaymentMethod(method: BillingPaymentMethodInput): PaymentMethod {
  if (method === 'WIRE_TRANSFER') return 'INTERNATIONAL_WIRE';
  if (method === 'INSURANCE_DIRECT') return 'BANK_TRANSFER';
  return method;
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
      include: {
        cases: {
          include: {
            invoices: {
              where: { status: { not: 'DRAFT' } },
              include: {
                hospital: { select: { name: true, city: true } },
                lineItems: { orderBy: { sortOrder: 'asc' } },
                payments: { orderBy: { paidAt: 'desc' } },
              },
              orderBy: { installmentNumber: 'asc' },
            },
          },
        },
        medicalBills: {
          include: {
            hospital: { select: { id: true, name: true, city: true } },
            items: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient record not found', 404);
    }

    const allInvoices = patient.cases.flatMap((c) => c.invoices);
    const sanitizedInvoices = allInvoices.map((inv) =>
      sanitizeInvoiceForViewer(inv as unknown as Record<string, unknown>, authUser!.role)
    );
    const activeInvoices = allInvoices.filter(
      (inv) => inv.status !== 'CANCELLED' && inv.status !== 'REFUNDED'
    );
    const totalBilled = activeInvoices.reduce((sum, inv) => sum + Number(inv.totalAmount), 0);
    const totalPaid = activeInvoices.reduce((sum, inv) => sum + Number(inv.paidAmount), 0);
    const totalBalanceDue = activeInvoices.reduce((sum, inv) => sum + Number(inv.balanceDue), 0);

    const paidMilestonesCount = activeInvoices.filter((inv) => inv.status === 'PAID').length;
    const totalMilestonesCount = activeInvoices.length;

    return apiSuccess({
      invoices: sanitizedInvoices,
      bills: patient.medicalBills,
      summary: {
        totalBilled,
        totalPaid,
        totalBalanceDue,
        currency: activeInvoices[0]?.currency || 'USD',
        paidMilestonesCount,
        totalMilestonesCount,
        progressPercent: totalMilestonesCount > 0 ? Math.round((paidMilestonesCount / totalMilestonesCount) * 100) : 0,
      },
    });
  } catch (err) {
    console.error('Failed to fetch patient billing ledger:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch billing data', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Only patients can submit patient invoice payments', 403);
    }

    const patient = await prisma.patient.findUnique({
      where: { userId: authUser!.userId },
      select: { id: true },
    });
    if (!patient) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Patient record not found', 404);
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON body', 400);
    }

    const { invoiceId, amount, paymentMethod = 'INTERNATIONAL_WIRE', notes } = body as {
      invoiceId?: unknown;
      amount?: unknown;
      paymentMethod?: unknown;
      notes?: unknown;
    };

    if (typeof invoiceId !== 'string' || !invoiceId.trim() || amount === undefined || amount === null) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'invoiceId and amount are required', 400);
    }

    const paidAmountNumber = Number(amount);
    if (!Number.isFinite(paidAmountNumber) || paidAmountNumber <= 0) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Payment amount must be a finite number greater than zero', 400);
    }

    if (
      typeof paymentMethod !== 'string' ||
      !(ALLOWED_BILLING_PAYMENT_METHODS as readonly string[]).includes(paymentMethod)
    ) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `Invalid paymentMethod. Allowed values: ${ALLOWED_BILLING_PAYMENT_METHODS.join(', ')}`,
        400
      );
    }

    const normalizedMethod = paymentMethod as BillingPaymentMethodInput;
    const prismaPaymentMethod = toPrismaPaymentMethod(normalizedMethod);
    const trimmedNotes = typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 2000) : null;
    const paymentNote =
      trimmedNotes ||
      (normalizedMethod === 'INSURANCE_DIRECT'
        ? 'Insurance direct settlement submission (pending verification)'
        : 'Online international patient settlement');

    const transactionRef = generateVerificationCode('TXN');
    const signedAt = new Date();

    const txResult = await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findUnique({
        where: { id: invoiceId.trim() },
        include: { case: { select: { id: true, patientId: true } } },
      });

      if (!invoice) {
        return {
          ok: false as const,
          code: ERROR_CODES.NOT_FOUND,
          message: 'Invoice not found',
          status: 404,
        };
      }

      if (invoice.case.patientId !== patient.id) {
        return {
          ok: false as const,
          code: ERROR_CODES.FORBIDDEN,
          message: 'You do not have permission to pay this invoice',
          status: 403,
        };
      }

      if (['DRAFT', 'PAID', 'CANCELLED', 'REFUNDED'].includes(invoice.status)) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Cannot pay an invoice in ${invoice.status} status`,
          status: 400,
        };
      }

      const currentBalanceDue = Number(invoice.balanceDue);
      if (paidAmountNumber > currentBalanceDue + 0.01) {
        return {
          ok: false as const,
          code: ERROR_CODES.BAD_REQUEST,
          message: `Payment amount exceeds remaining balance (${invoice.currency} ${currentBalanceDue.toFixed(2)})`,
          status: 400,
        };
      }

      const cappedPayment = Math.min(paidAmountNumber, currentBalanceDue);
      const newPaidTotal = Number(invoice.paidAmount) + cappedPayment;
      const newBalanceDue = Math.max(0, Number(invoice.totalAmount) - newPaidTotal);
      const newStatus = newBalanceDue <= 0.01 ? 'PAID' : 'PARTIALLY_PAID';
      const normalizedBalanceDue = newStatus === 'PAID' ? 0 : Number(newBalanceDue.toFixed(2));

      const createdPayment = await tx.payment.create({
        data: {
          invoiceId: invoice.id,
          amount: cappedPayment,
          paymentMethod: prismaPaymentMethod,
          referenceNo: transactionRef,
          paidAt: signedAt,
          notes: paymentNote,
          recordedBy: authUser!.userId,
        },
      });

      const inv = await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: newPaidTotal,
          balanceDue: normalizedBalanceDue,
          status: newStatus,
        },
      });

      const caseInvoices = await tx.invoice.findMany({
        where: { caseId: invoice.caseId, status: { not: 'CANCELLED' } },
        select: { totalAmount: true, paidAmount: true },
      });
      await tx.case.update({
        where: { id: invoice.caseId },
        data: {
          totalBilledAmount: caseInvoices.reduce((s, item) => s + Number(item.totalAmount), 0),
          totalPaidAmount: caseInvoices.reduce((s, item) => s + Number(item.paidAmount), 0),
        },
      });

      if (newStatus === 'PAID') {
        await syncCaseSettleBillSteps(tx, invoice.caseId);
      }

      // PartnerSettlement intentionally remains PENDING until verified by finance/admin.

      return {
        ok: true as const,
        invoice,
        payment: createdPayment,
        updatedInvoice: inv,
        cappedPayment,
        newStatus,
      };
    });

    if (!txResult.ok) {
      return apiError(txResult.code, txResult.message, txResult.status);
    }

    const { invoice, payment, updatedInvoice, cappedPayment, newStatus } = txResult;

    // Generate cryptographic payment proof receipt
    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'Unknown';
    const geoCountry = request.headers.get('cf-ipcountry') || request.headers.get('x-vercel-ip-country') || null;

    const statement = `Payment of ${invoice.currency} ${cappedPayment} settled for invoice ${invoice.invoiceNumber}. Milestone: ${invoice.milestoneName || 'Full Payment'}. Reference: ${transactionRef}.`;
    const documentHash = computeSha256({
      invoiceNumber: invoice.invoiceNumber,
      transactionRef,
      amountPaid: cappedPayment,
      currency: invoice.currency,
      timestamp: signedAt.toISOString(),
      signerEmail: authUser!.email,
    });
    const verificationCode = generateVerificationCode('MR-RCPT');

    const proofReceipt = await prisma.legalConsent.create({
      data: {
        verificationCode,
        consentType: 'FINANCIAL_TERMS_AGREEMENT',
        caseId: invoice.caseId,
        patientId: invoice.case.patientId,
        entityType: 'Invoice',
        entityId: invoice.id,
        documentHash,
        signerFullName: authUser!.fullName || 'International Patient',
        signerEmail: authUser!.email,
        signerRole: authUser!.role,
        statement,
        ipAddress,
        userAgent,
        geoCountry,
        signedAt,
      },
    });

    void createAuditLog({
      actorId: authUser!.userId,
      action: 'PATIENT_PAYMENT_PROCESSED',
      entityType: 'Payment',
      entityId: payment.id,
      newValue: {
        invoiceNumber: invoice.invoiceNumber,
        amount: cappedPayment,
        currency: invoice.currency,
        paymentMethod: normalizedMethod,
        newStatus,
        proofCode: proofReceipt.verificationCode,
      },
      route: '/api/v1/patient/billing',
    });

    return apiSuccess({
      payment,
      invoice: sanitizeInvoiceForViewer(
        updatedInvoice as unknown as Record<string, unknown>,
        authUser!.role
      ),
      proofReceipt,
    }, undefined, 201);
  } catch (err) {
    console.error('Failed to process patient payment:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to process payment', 500);
  }
}
