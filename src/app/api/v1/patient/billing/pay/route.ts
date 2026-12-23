/**
 * Afzal Healthcare — Patient Medical Bill Payment API Endpoint
 * POST /api/v1/patient/billing/pay — Submit wire/bank payment claim (default) or simulated payment on own bill
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import {
  GATEWAY_VERIFIED_PAYMENT_METHODS,
  PATIENT_PAYMENT_METHODS,
  isDirectPatientPaymentSimulationEnabled,
  notifyPaymentReferenceClaim,
  payPatientMedicalBill,
  roundCurrencyAmount,
} from '@/lib/services/billing.service';

const REFERENCE_REQUIRED_METHODS = new Set<string>([
  'WIRE_TRANSFER',
  'BANK_TRANSFER',
  'INTERNATIONAL_WIRE',
  'INSURANCE_DIRECT',
]);
const DECIMAL_12_2_MAX = 9_999_999_999.99;

const payBillBodySchema = z.object({
  billId: z.string().trim().min(1, 'billId is required'),
  amount: z.coerce
    .number()
    .finite('Payment amount must be a finite number')
    .positive('Payment amount must be greater than zero')
    .min(0.01, 'Payment amount must be at least 0.01')
    .max(DECIMAL_12_2_MAX, `Payment amount cannot exceed ${DECIMAL_12_2_MAX}`),
  paymentMethod: z.enum(PATIENT_PAYMENT_METHODS),
  referenceNo: z.string().max(120).optional(),
  notes: z.string().trim().max(2000).optional(),
});

function sanitizeReferenceNo(value: string): string {
  return Array.from(value)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join('')
    .trim();
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    const ipAddress = getClientIP(request);
    const userAgent = request.headers.get('user-agent') || 'Unknown';
    const route = '/api/v1/patient/billing/pay';

    if (authUser!.role !== 'PATIENT') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Patient access required', 403);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body', 400);
    }
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Request body must be a JSON object', 400);
    }

    const parsed = payBillBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        parsed.error.issues[0]?.message || 'Invalid payment payload',
        400
      );
    }

    const { billId, amount, paymentMethod, referenceNo, notes } = parsed.data;
    const sanitizedRef = referenceNo ? sanitizeReferenceNo(referenceNo) : '';

    if (isDirectPatientPaymentSimulationEnabled()) {
      const result = await payPatientMedicalBill({
        billId,
        amount,
        paymentMethod,
        referenceNo: sanitizedRef || undefined,
        actor: {
          userId: authUser!.userId,
          role: authUser!.role,
          ipAddress,
        },
      });

      if (!result.ok) {
        return apiError(result.code, result.message, result.status);
      }

      await createChainedAuditLog({
        actorId: authUser!.userId,
        action: 'PATIENT_BILL_PAYMENT_SIMULATED',
        entityType: 'MedicalBill',
        entityId: billId,
        newValue: {
          amount: roundCurrencyAmount(amount),
          paymentMethod,
          referenceNo: sanitizedRef || null,
          isSimulated: true,
        },
        ipAddress,
        userAgent,
        requestMethod: 'POST',
        route,
      });

      return apiSuccess(result.data, undefined, result.status);
    }

    const patient = await prisma.patient.findFirst({
      where: { userId: authUser!.userId },
      select: { id: true },
    });
    if (!patient) {
      return apiError(ERROR_CODES.PATIENT_NOT_FOUND, 'Patient profile not found', 404);
    }

    const bill = await prisma.medicalBill.findUnique({
      where: { id: billId },
      include: {
        case: { select: { id: true, status: true, managerId: true } },
        patient: { select: { id: true, assignedManagerId: true } },
      },
    });
    if (!bill) {
      return apiError(ERROR_CODES.NOT_FOUND, 'Medical bill not found', 404);
    }
    if (bill.patientId !== patient.id) {
      return apiError(ERROR_CODES.FORBIDDEN, 'You are not authorized to pay this medical bill', 403);
    }
    if (bill.case?.status === 'CLOSED') {
      return apiError(ERROR_CODES.CASE_ALREADY_CLOSED, 'Cannot pay a medical bill on a closed case', 400);
    }
    if (bill.status === 'CANCELLED' || bill.status === 'PAID') {
      return apiError(ERROR_CODES.BAD_REQUEST, `Cannot pay a bill with status ${bill.status}`, 400);
    }

    const totalAmount = Number(bill.totalAmount);
    const currentPaid = Number(bill.paidAmount);
    const remainingBalance = Math.max(0, roundCurrencyAmount(totalAmount - currentPaid));
    if (amount > remainingBalance + 0.005) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Payment amount exceeds remaining balance', 400);
    }

    const claimedAmount = roundCurrencyAmount(Math.min(amount, remainingBalance));
    const currency = (bill.currency || 'USD').toUpperCase();

    if (GATEWAY_VERIFIED_PAYMENT_METHODS.has(paymentMethod)) {
      await createChainedAuditLog({
        actorId: authUser!.userId,
        action: 'PATIENT_PAYMENT_VERIFICATION_REQUIRED',
        entityType: 'MedicalBill',
        entityId: bill.id,
        newValue: {
          billNumber: bill.billNumber,
          attemptedAmount: claimedAmount,
          currency,
          paymentMethod,
        },
        ipAddress,
        userAgent,
        requestMethod: 'POST',
        route,
        status: 'DENIED',
      });

      return apiError(
        'PAYMENT_VERIFICATION_REQUIRED',
        'Direct online self-settlement is disabled. Card and UPI payments must be verified via a configured payment gateway webhook, or please submit a wire/bank transfer reference for coordinator confirmation.',
        402
      );
    }

    if (REFERENCE_REQUIRED_METHODS.has(paymentMethod) && !sanitizedRef) {
      return apiError(
        ERROR_CODES.BAD_REQUEST,
        `A non-empty referenceNo (UTR / SWIFT / claim reference) is required for ${paymentMethod}`,
        400
      );
    }

    const claimReference = generateVerificationCode('CLM');
    const storedReference = sanitizedRef || claimReference;

    const duplicateClaim = await prisma.paymentClaim.findFirst({
      where: {
        medicalBillId: bill.id,
        referenceNo: storedReference,
        status: 'PENDING_VERIFICATION',
      },
      select: { id: true },
    });
    if (duplicateClaim) {
      return apiError(
        ERROR_CODES.CONFLICT,
        'A pending payment claim with this reference number already exists for this bill',
        409
      );
    }

    const paymentClaim = await prisma.paymentClaim.create({
      data: {
        medicalBillId: bill.id,
        patientId: patient.id,
        caseId: bill.caseId,
        amount: claimedAmount,
        currency,
        paymentMethod,
        referenceNo: storedReference,
        notes: notes || null,
        status: 'PENDING_VERIFICATION',
      },
      select: {
        id: true,
        medicalBillId: true,
        caseId: true,
        amount: true,
        currency: true,
        paymentMethod: true,
        referenceNo: true,
        notes: true,
        status: true,
        createdAt: true,
      },
    });

    await notifyPaymentReferenceClaim({
      patientUserId: authUser!.userId,
      managerId: bill.case?.managerId || bill.patient?.assignedManagerId || null,
      referenceLabel: bill.billNumber || bill.id,
      claimReference,
      claimedAmount,
      currency,
      paymentMethod,
      externalReference: storedReference,
    });

    await createChainedAuditLog({
      actorId: authUser!.userId,
      action: 'PATIENT_PAYMENT_REFERENCE_SUBMITTED',
      entityType: 'PaymentClaim',
      entityId: paymentClaim.id,
      newValue: {
        status: 'PENDING_VERIFICATION',
        claimReference,
        medicalBillId: bill.id,
        billNumber: bill.billNumber,
        claimedAmount,
        currency,
        paymentMethod,
        referenceNo: storedReference,
      },
      ipAddress,
      userAgent,
      requestMethod: 'POST',
      route,
    });

    return apiSuccess(
      {
        status: 'PENDING_VERIFICATION',
        claimReference,
        paymentClaim,
        billId: bill.id,
        billNumber: bill.billNumber,
        claimedAmount,
        currency,
        paymentMethod,
        referenceNo: storedReference,
        message:
          'Your payment reference has been submitted for verification. Your bill balance will update once our coordinator confirms receipt.',
      },
      undefined,
      202
    );
  } catch (err) {
    console.error('[Patient Billing Pay POST Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to process bill payment', 500);
  }
}
