/**
 * Afzal Healthcare — Automated Dynamic Commission Engine
 * Configurable multi-party revenue splitting across Hospitals, Partner Hotels, Logistics, and Facilitation.
 */

import prisma from '@/lib/prisma';
import { CommissionCategory } from '@prisma/client';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';

export interface CommissionCalculationResult {
  category: CommissionCategory;
  partnerId: string | null;
  grossAmount: number;
  ratePercent: number;
  commissionAmount: number;
  netPayableToPartner: number;
}

export interface SplitBreakdownResult {
  grossTotal: number;
  currency: string;
  hospitalShare: {
    hospitalId: string | null;
    hospitalName: string;
    gross: number;
    commissionRate: number;
    commissionAmount: number;
    netPayable: number;
  };
  hotelShare: {
    hotelId: string | null;
    hotelName: string;
    gross: number;
    commissionRate: number;
    commissionAmount: number;
    netPayable: number;
  };
  logisticsShare: {
    gross: number;
    commissionRate: number;
    commissionAmount: number;
    netPayable: number;
  };
  facilitationFee: number;
  totalMedRouteMargin: number;
}

/**
 * Fetches the active commission rule for a given category and optional partnerId.
 * Prioritizes partner-specific override -> falls back to category default -> falls back to hardcoded safety margin.
 */
export async function getActiveCommissionRule(
  category: CommissionCategory,
  partnerId?: string | null
): Promise<{ ratePercent: number; flatFee: number }> {
  try {
    const now = new Date();

    // 1. Check for specific partner override
    if (partnerId) {
      const specificRule = await prisma.commissionRule.findFirst({
        where: {
          category,
          partnerId,
          isActive: true,
          OR: [{ startDate: null }, { startDate: { lte: now } }],
          AND: [{ OR: [{ endDate: null }, { endDate: { gte: now } }] }],
        },
      });
      if (specificRule) {
        return {
          ratePercent: Number(specificRule.ratePercent),
          flatFee: Number(specificRule.flatFee || 0),
        };
      }
    }

    // 2. Check for global category default rule (respecting optional date window)
    const defaultRule = await prisma.commissionRule.findFirst({
      where: {
        category,
        partnerId: null,
        isActive: true,
        OR: [{ startDate: null }, { startDate: { lte: now } }],
        AND: [{ OR: [{ endDate: null }, { endDate: { gte: now } }] }],
      },
    });

    if (defaultRule) {
      return {
        ratePercent: Number(defaultRule.ratePercent),
        flatFee: Number(defaultRule.flatFee || 0),
      };
    }

    // 3. For hospital surgical items without a matching CommissionRule, honor
    //    active CommissionOverride -> Hospital.commissionRate -> SystemConfig.defaultCommissionRate
    if (category === 'HOSPITAL_SURGICAL') {
      if (partnerId) {
        if (typeof prisma.commissionOverride?.findFirst === 'function') {
          const activeOverride = await prisma.commissionOverride.findFirst({
            where: {
              hospitalId: partnerId,
              startDate: { lte: now },
              endDate: { gte: now },
            },
            orderBy: [{ createdAt: 'desc' }, { startDate: 'desc' }],
            select: { rate: true },
          });
          if (activeOverride) {
            return { ratePercent: Number(activeOverride.rate), flatFee: 0 };
          }
        }

        if (typeof prisma.hospital?.findUnique === 'function') {
          const hospital = await prisma.hospital.findUnique({
            where: { id: partnerId },
            select: { commissionRate: true },
          });
          if (
            hospital?.commissionRate !== null &&
            hospital?.commissionRate !== undefined &&
            Number.isFinite(Number(hospital.commissionRate))
          ) {
            return { ratePercent: Number(hospital.commissionRate), flatFee: 0 };
          }
        }
      }

      if (typeof prisma.systemConfig?.findUnique === 'function') {
        const defaultConfig = await prisma.systemConfig.findUnique({
          where: { key: 'defaultCommissionRate' },
          select: { value: true },
        });
        const configuredRate = defaultConfig ? Number.parseFloat(defaultConfig.value) : NaN;
        if (Number.isFinite(configuredRate) && configuredRate >= 0 && configuredRate <= 100) {
          return { ratePercent: configuredRate, flatFee: 0 };
        }
      }
    }

    // 4. Fallback defaults if no rule or hospital/config override in DB
    switch (category) {
      case 'HOSPITAL_SURGICAL':
        return { ratePercent: 12.5, flatFee: 0 };
      case 'HOTEL_ACCOMMODATION':
        return { ratePercent: 15.0, flatFee: 0 };
      case 'LOGISTICS_TRANSFER':
        return { ratePercent: 20.0, flatFee: 0 };
      case 'FACILITATION_FEE':
        return { ratePercent: 5.0, flatFee: 0 };
      case 'AFFILIATE_BROKER':
        return { ratePercent: 5.0, flatFee: 0 };
      default:
        return { ratePercent: 10.0, flatFee: 0 };
    }
  } catch (err) {
    console.error('Error fetching commission rule:', err);
    return { ratePercent: 10.0, flatFee: 0 };
  }
}

/**
 * Calculates full multi-party split breakdown across hospital, accommodation, logistics, and tech margin.
 */
export async function calculateSplitBreakdown(
  lineItems: { category?: string | null; totalPrice: number | string | DecimalLike }[],
  hospitalId?: string | null,
  hotelId?: string | null,
  currency: string = 'INR'
): Promise<SplitBreakdownResult> {
  const hospitalRule = await getActiveCommissionRule('HOSPITAL_SURGICAL', hospitalId);
  const hotelRule = await getActiveCommissionRule('HOTEL_ACCOMMODATION', hotelId);
  const logisticsRule = await getActiveCommissionRule('LOGISTICS_TRANSFER');

  let hospitalGross = 0;
  let hotelGross = 0;
  let logisticsGross = 0;
  let facilitationFee = 0;

  for (const item of lineItems) {
    const amount = Number(item.totalPrice) || 0;
    const cat = (item.category || '').toUpperCase();

    if (cat === 'PROCEDURE' || cat === 'SURGERY' || cat === 'CLINICAL' || cat === 'TREATMENT') {
      hospitalGross += amount;
    } else if (cat === 'ROOM' || cat === 'ACCOMMODATION' || cat === 'HOTEL') {
      hotelGross += amount;
    } else if (cat === 'TRANSPORT' || cat === 'LOGISTICS' || cat === 'AIRPORT_TRANSFER') {
      logisticsGross += amount;
    } else if (cat === 'FEE' || cat === 'FACILITATION' || cat === 'TECH') {
      facilitationFee += amount;
    } else {
      // Default to hospital if unspecified
      hospitalGross += amount;
    }
  }

  // If no specific line item breakdown, calculate hospital from total
  const grossTotal = hospitalGross + hotelGross + logisticsGross + facilitationFee;

  const hospitalCommAmount = hospitalGross * (hospitalRule.ratePercent / 100) + hospitalRule.flatFee;
  const hospitalNet = Math.max(0, hospitalGross - hospitalCommAmount);

  const hotelCommAmount = hotelGross * (hotelRule.ratePercent / 100) + hotelRule.flatFee;
  const hotelNet = Math.max(0, hotelGross - hotelCommAmount);

  const logisticsCommAmount = logisticsGross * (logisticsRule.ratePercent / 100) + logisticsRule.flatFee;
  const logisticsNet = Math.max(0, logisticsGross - logisticsCommAmount);

  const totalMedRouteMargin = hospitalCommAmount + hotelCommAmount + logisticsCommAmount + facilitationFee;

  let hospitalName = 'Partner Hospital';
  if (hospitalId) {
    const h = await prisma.hospital.findUnique({ where: { id: hospitalId }, select: { name: true } });
    if (h) hospitalName = h.name;
  }

  let hotelName = 'Partner Recovery Hotel';
  if (hotelId) {
    const htl = await prisma.hotel.findUnique({ where: { id: hotelId }, select: { name: true } });
    if (htl) hotelName = htl.name;
  }

  return {
    grossTotal,
    currency,
    hospitalShare: {
      hospitalId: hospitalId || null,
      hospitalName,
      gross: hospitalGross,
      commissionRate: hospitalRule.ratePercent,
      commissionAmount: hospitalCommAmount,
      netPayable: hospitalNet,
    },
    hotelShare: {
      hotelId: hotelId || null,
      hotelName,
      gross: hotelGross,
      commissionRate: hotelRule.ratePercent,
      commissionAmount: hotelCommAmount,
      netPayable: hotelNet,
    },
    logisticsShare: {
      gross: logisticsGross,
      commissionRate: logisticsRule.ratePercent,
      commissionAmount: logisticsCommAmount,
      netPayable: logisticsNet,
    },
    facilitationFee,
    totalMedRouteMargin,
  };
}

/**
 * Creates B2B Partner Settlement records from a generated invoice.
 */
export async function createPartnerSettlements(
  invoiceId: string,
  breakdown: SplitBreakdownResult
) {
  const settlements = [];

  // 1. Hospital Settlement Voucher
  if (breakdown.hospitalShare.gross > 0 && breakdown.hospitalShare.hospitalId) {
    const settNo = generateVerificationCode('MR-SET-HSP');
    const s = await prisma.partnerSettlement.create({
      data: {
        settlementNumber: settNo,
        partnerType: 'HOSPITAL',
        partnerId: breakdown.hospitalShare.hospitalId,
        partnerName: breakdown.hospitalShare.hospitalName,
        invoiceId,
        grossAmount: breakdown.hospitalShare.gross,
        commissionRate: breakdown.hospitalShare.commissionRate,
        commissionAmount: breakdown.hospitalShare.commissionAmount,
        netPayable: breakdown.hospitalShare.netPayable,
        currency: breakdown.currency,
        status: 'PENDING',
      },
    });
    settlements.push(s);
  }

  // 2. Hotel Settlement Voucher
  if (breakdown.hotelShare.gross > 0 && breakdown.hotelShare.hotelId) {
    const settNo = generateVerificationCode('MR-SET-HTL');
    const s = await prisma.partnerSettlement.create({
      data: {
        settlementNumber: settNo,
        partnerType: 'HOTEL',
        partnerId: breakdown.hotelShare.hotelId,
        partnerName: breakdown.hotelShare.hotelName,
        invoiceId,
        grossAmount: breakdown.hotelShare.gross,
        commissionRate: breakdown.hotelShare.commissionRate,
        commissionAmount: breakdown.hotelShare.commissionAmount,
        netPayable: breakdown.hotelShare.netPayable,
        currency: breakdown.currency,
        status: 'PENDING',
      },
    });
    settlements.push(s);
  }

  return settlements;
}

type DecimalLike = { toNumber?: () => number; toString?: () => string };
