/**
 * MediRoute India — Milestone Installment Invoicing Engine
 * Automatically splits a medical travel treatment package into 3 statutory installments.
 */

import prisma from '@/lib/prisma';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import { appendChainedAuditEntry } from '@/lib/legal/audit-chain';
import { roundCurrencyAmount, syncCaseInvoiceTotals } from '@/lib/services/billing.service';
import {
  calculateSplitBreakdown,
  createPartnerSettlements,
  type SplitBreakdownResult,
} from './commission-engine';

export class DuplicateMilestoneInvoicesError extends Error {
  readonly status = 409;
  readonly code = 'CONFLICT';

  constructor(caseId: string) {
    super(`Active invoice(s) already exist for case ${caseId}`);
    this.name = 'DuplicateMilestoneInvoicesError';
  }
}

export interface MilestoneConfig {
  caseId: string;
  hospitalId?: string | null;
  hotelId?: string | null;
  logisticsPartnerId?: string | null;
  logisticsPartnerName?: string | null;
  totalPackageCost: number;
  hotelAmount?: number;
  logisticsAmount?: number;
  taxRate?: number;
  idempotencyKey?: string | null;
  currency?: string;
  procedureTitle: string;
  createdById: string;
  allowDuplicates?: boolean;
}

interface MilestoneLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  category: string;
}

/**
 * Proportionally allocate a package-level total across 3 milestone weights,
 * placing any rounding remainder on the last milestone with a positive weight.
 */
function allocateAcrossMilestones(
  totalAmount: number,
  weights: [number, number, number]
): [number, number, number] {
  const roundedTotal = roundCurrencyAmount(totalAmount);
  const weightSum = weights[0] + weights[1] + weights[2];
  if (roundedTotal <= 0 || weightSum <= 0) {
    return [0, 0, 0];
  }

  let lastPositiveIdx = -1;
  for (let i = 0; i < 3; i++) {
    if (weights[i] > 0) lastPositiveIdx = i;
  }

  const out: [number, number, number] = [0, 0, 0];
  let allocated = 0;
  for (let i = 0; i < 3; i++) {
    if (weights[i] <= 0) {
      out[i] = 0;
    } else if (i === lastPositiveIdx) {
      out[i] = roundCurrencyAmount(Math.max(0, roundedTotal - allocated));
    } else {
      out[i] = roundCurrencyAmount((roundedTotal * weights[i]) / weightSum);
      allocated = roundCurrencyAmount(allocated + out[i]);
    }
  }
  return out;
}

function allocateAmountBackwards(
  amount: number,
  caps: [number, number, number],
  order: [number, number, number]
): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  let remaining = roundCurrencyAmount(amount);
  for (const idx of order) {
    if (remaining <= 0) break;
    const take = roundCurrencyAmount(Math.min(remaining, caps[idx]));
    out[idx] = take;
    remaining = roundCurrencyAmount(remaining - take);
  }
  return out;
}

export async function generate3StageMilestoneInvoices({
  caseId,
  hospitalId,
  hotelId,
  logisticsPartnerId,
  logisticsPartnerName,
  totalPackageCost,
  hotelAmount = 0,
  logisticsAmount = 0,
  taxRate: taxRateOverride,
  idempotencyKey,
  currency = 'USD',
  procedureTitle,
  createdById,
  allowDuplicates = false,
}: MilestoneConfig) {
  if (!Number.isFinite(totalPackageCost) || totalPackageCost <= 0) {
    throw new Error('totalPackageCost must be a finite positive number');
  }
  if (!Number.isFinite(hotelAmount) || hotelAmount < 0) {
    throw new Error('hotelAmount must be a finite non-negative number');
  }
  if (!Number.isFinite(logisticsAmount) || logisticsAmount < 0) {
    throw new Error('logisticsAmount must be a finite non-negative number');
  }
  if (
    taxRateOverride !== undefined &&
    (!Number.isFinite(taxRateOverride) || taxRateOverride < 0 || taxRateOverride > 100)
  ) {
    throw new Error('taxRate must be a finite number between 0 and 100');
  }

  const normalizedCost = roundCurrencyAmount(totalPackageCost);
  const normalizedHotelAmount = roundCurrencyAmount(hotelAmount);
  const normalizedLogisticsAmount = roundCurrencyAmount(logisticsAmount);

  if (normalizedHotelAmount + normalizedLogisticsAmount > normalizedCost) {
    throw new Error('hotelAmount + logisticsAmount cannot exceed totalPackageCost');
  }

  const normalizedCurrency = (currency || 'USD').trim().toUpperCase();
  const m1Amount = roundCurrencyAmount(normalizedCost * 0.2); // 20%
  const m2Amount = roundCurrencyAmount(normalizedCost * 0.5); // 50%
  const m3Amount = roundCurrencyAmount(normalizedCost - m1Amount - m2Amount); // 30% remainder

  if (m1Amount < 0.01 || m2Amount < 0.01 || m3Amount < 0.01) {
    throw new Error(
      'totalPackageCost is too small to split into 3 positive milestone installments (each must be > 0.00).'
    );
  }

  const caps: [number, number, number] = [m1Amount, m2Amount, m3Amount];
  // Prioritize hotel recovery stay on Milestone 3, spilling backwards only if needed
  const hotelAlloc = allocateAmountBackwards(normalizedHotelAmount, caps, [2, 1, 0]);
  const capsAfterHotel: [number, number, number] = [
    roundCurrencyAmount(caps[0] - hotelAlloc[0]),
    roundCurrencyAmount(caps[1] - hotelAlloc[1]),
    roundCurrencyAmount(caps[2] - hotelAlloc[2]),
  ];
  // Prioritize logistics/airport transfers on Milestone 1, spilling forward only if needed
  const logisticsAlloc = allocateAmountBackwards(normalizedLogisticsAmount, capsAfterHotel, [0, 1, 2]);
  const hospitalAlloc: [number, number, number] = [
    roundCurrencyAmount(capsAfterHotel[0] - logisticsAlloc[0]),
    roundCurrencyAmount(capsAfterHotel[1] - logisticsAlloc[1]),
    roundCurrencyAmount(capsAfterHotel[2] - logisticsAlloc[2]),
  ];

  const treatmentTotal = roundCurrencyAmount(
    hospitalAlloc[0] + hospitalAlloc[1] + hospitalAlloc[2]
  );

  const now = new Date();
  const milestonesData = [
    {
      installmentNumber: 1,
      name: 'Milestone 1: Deposit & Visa Invitation Letter (VIL) Authorization (20%)',
      amount: m1Amount,
      dueDate: new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000),
      treatmentDescription: `Initial deposit (20%) for ${procedureTitle} covering Visa Invitation Letter generation and operating surgeon scheduling.`,
      treatmentCategory: 'TREATMENT',
    },
    {
      installmentNumber: 2,
      name: 'Milestone 2: Hospital Inpatient Check-In & Pre-Op Surgical Clearance (50%)',
      amount: m2Amount,
      dueDate: new Date(now.getTime() + 20 * 24 * 60 * 60 * 1000),
      treatmentDescription: `Hospital admission installment (50%) for ${procedureTitle} covering OT charges, surgeon fees, and inpatient room accommodation.`,
      treatmentCategory: 'PROCEDURE',
    },
    {
      installmentNumber: 3,
      name: 'Milestone 3: Post-Operative Review & Discharge Clearance (30%)',
      amount: m3Amount,
      dueDate: new Date(now.getTime() + 35 * 24 * 60 * 60 * 1000),
      treatmentDescription:
        normalizedHotelAmount > 0
          ? `Discharge installment (30%) for ${procedureTitle} covering post-op rehabilitation and medical handoff reports.`
          : `Discharge installment (30%) for ${procedureTitle} covering post-op rehabilitation, recovery hotel stay, and medical handoff reports.`,
      treatmentCategory: 'TREATMENT',
    },
  ];

  const normalizedIdempotencyBase = idempotencyKey?.trim() || null;

  return await prisma.$transaction(async (tx) => {
    if (!allowDuplicates) {
      // Block duplicates if ANY active single OR milestone invoice exists on this case
      const existingInvoice = await tx.invoice.findFirst({
        where: {
          caseId,
          status: { notIn: ['CANCELLED', 'REFUNDED'] },
        },
        select: { id: true },
      });
      if (existingInvoice) {
        throw new DuplicateMilestoneInvoicesError(caseId);
      }
    }

    let taxRate: number;
    let taxRateSource: 'OVERRIDE' | 'SYSTEM_CONFIG' | 'DEFAULT';
    if (taxRateOverride !== undefined) {
      taxRate = taxRateOverride;
      taxRateSource = 'OVERRIDE';
    } else {
      const taxConfig =
        typeof tx.systemConfig?.findUnique === 'function'
          ? await tx.systemConfig.findUnique({ where: { key: 'taxRate' }, select: { value: true } })
          : null;
      const parsedTaxRate = taxConfig?.value !== undefined ? Number.parseFloat(taxConfig.value) : NaN;
      if (Number.isFinite(parsedTaxRate) && parsedTaxRate >= 0 && parsedTaxRate <= 100) {
        taxRate = parsedTaxRate;
        taxRateSource = 'SYSTEM_CONFIG';
      } else {
        taxRate = 18;
        taxRateSource = 'DEFAULT';
      }
    }

    // Compute split breakdown ONCE against the full package total so flat/min/max fees are not tripled
    const fullPackageItems: Array<{ category: string; totalPrice: number }> = [];
    if (treatmentTotal > 0) {
      fullPackageItems.push({ category: 'TREATMENT', totalPrice: treatmentTotal });
    }
    if (normalizedHotelAmount > 0) {
      fullPackageItems.push({ category: 'HOTEL', totalPrice: normalizedHotelAmount });
    }
    if (normalizedLogisticsAmount > 0) {
      fullPackageItems.push({ category: 'LOGISTICS', totalPrice: normalizedLogisticsAmount });
    }

    const fullBreakdown = await calculateSplitBreakdown(
      fullPackageItems,
      hospitalId,
      hotelId,
      normalizedCurrency,
      tx,
      { logisticsPartnerId, logisticsPartnerName }
    );

    const hospCommAlloc = allocateAcrossMilestones(
      fullBreakdown.hospitalShare.commissionAmount,
      hospitalAlloc
    );
    const hotelCommAlloc = allocateAcrossMilestones(
      fullBreakdown.hotelShare.commissionAmount,
      hotelAlloc
    );
    const logCommAlloc = allocateAcrossMilestones(
      fullBreakdown.logisticsShare.commissionAmount,
      logisticsAlloc
    );

    const generatedInvoices = [];

    for (let i = 0; i < milestonesData.length; i++) {
      const m = milestonesData[i];
      const invNumber = generateVerificationCode('MR-INV');
      const lineItems: MilestoneLineItem[] = [];

      if (hospitalAlloc[i] > 0) {
        lineItems.push({
          description: m.treatmentDescription,
          quantity: 1,
          unitPrice: hospitalAlloc[i],
          totalPrice: hospitalAlloc[i],
          category: m.treatmentCategory,
        });
      }
      if (hotelAlloc[i] > 0) {
        lineItems.push({
          description: `Recovery hotel accommodation stay for ${procedureTitle} (Milestone ${m.installmentNumber})`,
          quantity: 1,
          unitPrice: hotelAlloc[i],
          totalPrice: hotelAlloc[i],
          category: 'HOTEL',
        });
      }
      if (logisticsAlloc[i] > 0) {
        lineItems.push({
          description: `Airport transfer & medical logistics support for ${procedureTitle} (Milestone ${m.installmentNumber})`,
          quantity: 1,
          unitPrice: logisticsAlloc[i],
          totalPrice: logisticsAlloc[i],
          category: 'LOGISTICS',
        });
      }

      const subtotal = m.amount;
      const taxAmount = roundCurrencyAmount(subtotal * (taxRate / 100));
      const totalAmount = roundCurrencyAmount(subtotal + taxAmount);

      const milestoneBreakdown: SplitBreakdownResult = {
        ...fullBreakdown,
        grossTotal: m.amount,
        hospitalShare: {
          ...fullBreakdown.hospitalShare,
          gross: hospitalAlloc[i],
          commissionAmount: hospCommAlloc[i],
          netPayable: roundCurrencyAmount(Math.max(0, hospitalAlloc[i] - hospCommAlloc[i])),
        },
        hotelShare: {
          ...fullBreakdown.hotelShare,
          gross: hotelAlloc[i],
          commissionAmount: hotelCommAlloc[i],
          netPayable: roundCurrencyAmount(Math.max(0, hotelAlloc[i] - hotelCommAlloc[i])),
        },
        logisticsShare: {
          ...fullBreakdown.logisticsShare,
          gross: logisticsAlloc[i],
          commissionAmount: logCommAlloc[i],
          netPayable: roundCurrencyAmount(Math.max(0, logisticsAlloc[i] - logCommAlloc[i])),
        },
        facilitationFee: 0,
        totalMedRouteMargin: roundCurrencyAmount(
          hospCommAlloc[i] + hotelCommAlloc[i] + logCommAlloc[i]
        ),
      };

      const invoice = await tx.invoice.create({
        data: {
          caseId,
          hospitalId: hospitalId || null,
          hotelId: hotelId || null,
          invoiceNumber: invNumber,
          idempotencyKey: normalizedIdempotencyBase
            ? `${normalizedIdempotencyBase}-m${m.installmentNumber}`
            : null,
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
          commissionRate: milestoneBreakdown.hospitalShare.commissionRate,
          commissionAmount: milestoneBreakdown.hospitalShare.commissionAmount,
          hotelCommissionRate: milestoneBreakdown.hotelShare.commissionRate,
          hotelCommissionAmount: milestoneBreakdown.hotelShare.commissionAmount,
          facilitationFeeAmount: milestoneBreakdown.facilitationFee,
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

      await createPartnerSettlements(invoice.id, milestoneBreakdown, tx);

      generatedInvoices.push(invoice);
    }

    await syncCaseInvoiceTotals(tx, caseId);

    if (typeof tx.auditLog?.create === 'function') {
      await appendChainedAuditEntry(tx, {
        actorId: createdById,
        action: 'MILESTONE_INVOICES_GENERATED',
        entityType: 'Case',
        entityId: caseId,
        newValue: {
          totalPackageCost: normalizedCost,
          hotelAmount: normalizedHotelAmount,
          logisticsAmount: normalizedLogisticsAmount,
          currency: normalizedCurrency,
          taxRate,
          taxRateSource,
          invoicesCount: generatedInvoices.length,
          invoiceIds: generatedInvoices.map((inv) => inv.id),
          procedureTitle,
        },
        route: '/api/v1/finance/invoices/milestones',
      });
    }

    return generatedInvoices;
  });
}
