/**
 * MediRoute India — Milestone Installment Invoicing Engine
 * Automatically splits a medical travel treatment package into 3 statutory installments.
 */

import prisma from '@/lib/prisma';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import { roundCurrencyAmount, syncCaseInvoiceTotals } from '@/lib/services/billing.service';
import { calculateSplitBreakdown, createPartnerSettlements } from './commission-engine';

export class DuplicateMilestoneInvoicesError extends Error {
  readonly status = 409;
  readonly code = 'CONFLICT';

  constructor(caseId: string) {
    super(`Milestone invoices already exist for case ${caseId}`);
    this.name = 'DuplicateMilestoneInvoicesError';
  }
}

export interface MilestoneConfig {
  caseId: string;
  hospitalId?: string | null;
  hotelId?: string | null;
  totalPackageCost: number;
  currency?: string;
  procedureTitle: string;
  createdById: string;
  allowDuplicates?: boolean;
}

export async function generate3StageMilestoneInvoices({
  caseId,
  hospitalId,
  hotelId,
  totalPackageCost,
  currency = 'USD',
  procedureTitle,
  createdById,
  allowDuplicates = false,
}: MilestoneConfig) {
  if (!Number.isFinite(totalPackageCost) || totalPackageCost <= 0) {
    throw new Error('totalPackageCost must be a finite positive number');
  }

  const normalizedCost = roundCurrencyAmount(totalPackageCost);
  const normalizedCurrency = (currency || 'USD').toUpperCase();
  const m1Amount = roundCurrencyAmount(normalizedCost * 0.20); // 20%
  const m2Amount = roundCurrencyAmount(normalizedCost * 0.50); // 50%
  const m3Amount = roundCurrencyAmount(normalizedCost - m1Amount - m2Amount); // 30% remainder

  const now = new Date();
  const m1DueDate = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000); // 5 days
  const m2DueDate = new Date(now.getTime() + 20 * 24 * 60 * 60 * 1000); // 20 days
  const m3DueDate = new Date(now.getTime() + 35 * 24 * 60 * 60 * 1000); // 35 days

  const milestonesData = [
    {
      installmentNumber: 1,
      name: 'Milestone 1: Deposit & Visa Invitation Letter (VIL) Authorization (20%)',
      amount: m1Amount,
      dueDate: m1DueDate,
      description: `Initial deposit (20%) for ${procedureTitle} covering Visa Invitation Letter generation and operating surgeon scheduling.`,
      category: 'TREATMENT',
    },
    {
      installmentNumber: 2,
      name: 'Milestone 2: Hospital Inpatient Check-In & Pre-Op Surgical Clearance (50%)',
      amount: m2Amount,
      dueDate: m2DueDate,
      description: `Hospital admission installment (50%) for ${procedureTitle} covering OT charges, surgeon fees, and inpatient room accommodation.`,
      category: 'PROCEDURE',
    },
    {
      installmentNumber: 3,
      name: 'Milestone 3: Post-Operative Review & Discharge Clearance (30%)',
      amount: m3Amount,
      dueDate: m3DueDate,
      description: `Discharge installment (30%) for ${procedureTitle} covering post-op rehabilitation, recovery hotel stay, and medical handoff reports.`,
      category: 'TREATMENT',
    },
  ];

  return await prisma.$transaction(async (tx) => {
    if (!allowDuplicates) {
      const existingMilestone = await tx.invoice.findFirst({
        where: {
          caseId,
          totalInstallments: { gt: 1 },
          status: { notIn: ['CANCELLED', 'REFUNDED'] },
        },
        select: { id: true },
      });
      if (existingMilestone) {
        throw new DuplicateMilestoneInvoicesError(caseId);
      }
    }

    const taxConfig =
      typeof tx.systemConfig?.findUnique === 'function'
        ? await tx.systemConfig.findUnique({ where: { key: 'taxRate' }, select: { value: true } })
        : null;
    const parsedTaxRate = taxConfig?.value !== undefined ? Number.parseFloat(taxConfig.value) : NaN;
    const taxRate =
      Number.isFinite(parsedTaxRate) && parsedTaxRate >= 0 && parsedTaxRate <= 100
        ? parsedTaxRate
        : 18;

    const generatedInvoices = [];

    for (const m of milestonesData) {
      const invNumber = generateVerificationCode('MR-INV');
      const lineItems = [
        {
          description: m.description,
          quantity: 1,
          unitPrice: m.amount,
          totalPrice: m.amount,
          category: m.category,
        },
      ];

      const subtotal = m.amount;
      const taxAmount = roundCurrencyAmount(subtotal * (taxRate / 100));
      const totalAmount = roundCurrencyAmount(subtotal + taxAmount);

      const breakdown = await calculateSplitBreakdown(
        lineItems,
        hospitalId,
        hotelId,
        normalizedCurrency,
        tx
      );

      const invoice = await tx.invoice.create({
        data: {
          caseId,
          hospitalId: hospitalId || null,
          invoiceNumber: invNumber,
          invoiceType: 'TREATMENT',
          status: 'SENT',
          subtotal,
          taxRate,
          taxAmount,
          totalAmount,
          paidAmount: 0,
          balanceDue: totalAmount,
          currency: normalizedCurrency,
          milestoneName: m.name,
          installmentNumber: m.installmentNumber,
          totalInstallments: 3,
          commissionRate: breakdown.hospitalShare.commissionRate,
          commissionAmount: breakdown.hospitalShare.commissionAmount,
          hotelCommissionRate: breakdown.hotelShare.commissionRate,
          hotelCommissionAmount: breakdown.hotelShare.commissionAmount,
          facilitationFeeAmount: breakdown.facilitationFee,
          notes: `Milestone installment ${m.installmentNumber} of 3 for ${procedureTitle}.`,
          dueDate: m.dueDate,
          issuedAt: now,
          createdBy: createdById,
          lineItems: {
            create: lineItems.map((item, idx) => ({
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              totalPrice: item.totalPrice,
              category: item.category,
              sortOrder: idx,
            })),
          },
        },
      });

      await createPartnerSettlements(invoice.id, breakdown, tx);

      generatedInvoices.push(invoice);
    }

    await syncCaseInvoiceTotals(tx, caseId);

    return generatedInvoices;
  });
}
