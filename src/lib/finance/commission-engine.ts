/**
 * Afzal Healthcare — Automated Dynamic Commission Engine
 * Configurable multi-party revenue splitting across Hospitals, Partner Hotels, Logistics, and Facilitation.
 */

import prisma from '@/lib/prisma';
import { CommissionCategory, Prisma } from '@prisma/client';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import {
  convertCurrencyAmount,
  loadExchangeRates,
  roundCurrencyAmount,
} from '@/lib/services/billing.service';

type CommissionDbClient = Pick<
  typeof prisma,
  'commissionRule' | 'commissionOverride' | 'hospital' | 'hotel' | 'systemConfig' | 'partnerSettlement'
>;

export interface ActiveCommissionRule {
  ratePercent: number;
  flatFee: number;
  minFee: number | null;
  maxFee: number | null;
  currency: string;
}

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

async function normalizeRuleFees(
  rule: {
    ratePercent: DecimalLike | number;
    flatFee?: DecimalLike | number | null;
    minFee?: DecimalLike | number | null;
    maxFee?: DecimalLike | number | null;
    currency?: string | null;
  },
  invoiceCurrency: string
): Promise<ActiveCommissionRule> {
  const sourceCurrency = (rule.currency || 'INR').toUpperCase();
  const targetCurrency = (invoiceCurrency || 'INR').toUpperCase();

  const rawFlat = rule.flatFee !== null && rule.flatFee !== undefined ? Number(rule.flatFee) : 0;
  const rawMin = rule.minFee !== null && rule.minFee !== undefined ? Number(rule.minFee) : null;
  const rawMax = rule.maxFee !== null && rule.maxFee !== undefined ? Number(rule.maxFee) : null;

  const needsFx =
    sourceCurrency !== targetCurrency &&
    ((Number.isFinite(rawFlat) && rawFlat !== 0) ||
      (rawMin !== null && Number.isFinite(rawMin)) ||
      (rawMax !== null && Number.isFinite(rawMax)));

  const fxRates = needsFx ? await loadExchangeRates() : undefined;
  const toInvoiceCurrency = (amount: number): number => {
    if (!needsFx) return roundCurrencyAmount(amount);
    return roundCurrencyAmount(convertCurrencyAmount(amount, sourceCurrency, targetCurrency, fxRates));
  };

  return {
    ratePercent: Number(rule.ratePercent),
    flatFee: Number.isFinite(rawFlat) ? toInvoiceCurrency(rawFlat) : 0,
    minFee: rawMin !== null && Number.isFinite(rawMin) ? toInvoiceCurrency(rawMin) : null,
    maxFee: rawMax !== null && Number.isFinite(rawMax) ? toInvoiceCurrency(rawMax) : null,
    currency: targetCurrency,
  };
}

function computeCommissionFromRule(
  grossAmount: number,
  rule: ActiveCommissionRule
): { commissionAmount: number; netPayable: number } {
  const roundedGross = roundCurrencyAmount(grossAmount);
  if (roundedGross <= 0) {
    return { commissionAmount: 0, netPayable: 0 };
  }

  let raw = roundedGross * (rule.ratePercent / 100) + rule.flatFee;
  if (rule.minFee !== null && Number.isFinite(rule.minFee) && raw < rule.minFee) {
    raw = rule.minFee;
  }
  if (rule.maxFee !== null && Number.isFinite(rule.maxFee) && raw > rule.maxFee) {
    raw = rule.maxFee;
  }

  const commissionAmount = roundCurrencyAmount(Math.min(roundedGross, Math.max(0, raw)));
  const netPayable = roundCurrencyAmount(Math.max(0, roundedGross - commissionAmount));
  return { commissionAmount, netPayable };
}

/**
 * Fetches the active commission rule for a given category and optional partnerId.
 * Priority:
 *  1. Partner-specific CommissionRule
 *  2. Active date-bound CommissionOverride (hospital surgical)
 *  3. Hospital.commissionRate (hospital surgical)
 *  4. Global category default CommissionRule (partnerId: null)
 *  5. SystemConfig.defaultCommissionRate (hospital surgical) -> category fallback
 *
 * Fails closed on database errors rather than silently substituting a fabricated rate.
 */
export async function getActiveCommissionRule(
  category: CommissionCategory,
  partnerId?: string | null,
  invoiceCurrency: string = 'INR',
  db: CommissionDbClient = prisma
): Promise<ActiveCommissionRule> {
  try {
    const now = new Date();
    const targetCurrency = (invoiceCurrency || 'INR').toUpperCase();

    // 1. Partner-specific CommissionRule
    if (partnerId) {
      const specificRule = await db.commissionRule.findFirst({
        where: {
          category,
          partnerId,
          isActive: true,
          AND: [
            { OR: [{ startDate: null }, { startDate: { lte: now } }] },
            { OR: [{ endDate: null }, { endDate: { gte: now } }] },
          ],
        },
        orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
      });
      if (specificRule) {
        return await normalizeRuleFees(specificRule, targetCurrency);
      }
    }

    // 2. Active date-bound CommissionOverride (hospitals)
    if (category === 'HOSPITAL_SURGICAL' && partnerId) {
      if (typeof db.commissionOverride?.findFirst === 'function') {
        const activeOverride = await db.commissionOverride.findFirst({
          where: {
            hospitalId: partnerId,
            startDate: { lte: now },
            endDate: { gte: now },
          },
          orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
          select: { rate: true },
        });
        if (activeOverride) {
          return {
            ratePercent: Number(activeOverride.rate),
            flatFee: 0,
            minFee: null,
            maxFee: null,
            currency: targetCurrency,
          };
        }
      }

      // 3. Hospital.commissionRate
      if (typeof db.hospital?.findUnique === 'function') {
        const hospital = await db.hospital.findUnique({
          where: { id: partnerId },
          select: { commissionRate: true },
        });
        if (
          hospital?.commissionRate !== null &&
          hospital?.commissionRate !== undefined &&
          Number.isFinite(Number(hospital.commissionRate))
        ) {
          return {
            ratePercent: Number(hospital.commissionRate),
            flatFee: 0,
            minFee: null,
            maxFee: null,
            currency: targetCurrency,
          };
        }
      }
    }

    // 4. Global category default CommissionRule (partnerId: null)
    const defaultRule = await db.commissionRule.findFirst({
      where: {
        category,
        partnerId: null,
        isActive: true,
        AND: [
          { OR: [{ startDate: null }, { startDate: { lte: now } }] },
          { OR: [{ endDate: null }, { endDate: { gte: now } }] },
        ],
      },
      orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
    });

    if (defaultRule) {
      return await normalizeRuleFees(defaultRule, targetCurrency);
    }

    // 5. SystemConfig.defaultCommissionRate (hospital surgical)
    if (category === 'HOSPITAL_SURGICAL' && typeof db.systemConfig?.findUnique === 'function') {
      const defaultConfig = await db.systemConfig.findUnique({
        where: { key: 'defaultCommissionRate' },
        select: { value: true },
      });
      const configuredRate = defaultConfig ? Number.parseFloat(defaultConfig.value) : NaN;
      if (Number.isFinite(configuredRate) && configuredRate >= 0 && configuredRate <= 100) {
        return {
          ratePercent: configuredRate,
          flatFee: 0,
          minFee: null,
          maxFee: null,
          currency: targetCurrency,
        };
      }
    }

    // Static baseline defaults when no DB rule/override/config row exists
    switch (category) {
      case 'HOSPITAL_SURGICAL':
        return { ratePercent: 12.5, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
      case 'HOTEL_ACCOMMODATION':
        return { ratePercent: 15.0, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
      case 'LOGISTICS_TRANSFER':
        return { ratePercent: 20.0, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
      case 'FACILITATION_FEE':
        return { ratePercent: 5.0, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
      case 'AFFILIATE_BROKER':
        return { ratePercent: 5.0, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
      default:
        return { ratePercent: 10.0, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
    }
  } catch (err) {
    console.error('[CRITICAL] Error fetching active commission rule:', {
      category,
      partnerId: partnerId ?? null,
      invoiceCurrency,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

/**
 * Calculates full multi-party split breakdown across hospital, accommodation, logistics, and tech margin.
 */
export async function calculateSplitBreakdown(
  lineItems: { category?: string | null; totalPrice: number | string | DecimalLike }[],
  hospitalId?: string | null,
  hotelId?: string | null,
  currency: string = 'INR',
  db: CommissionDbClient | Prisma.TransactionClient = prisma
): Promise<SplitBreakdownResult> {
  const client = db as CommissionDbClient;
  const normalizedCurrency = (currency || 'INR').toUpperCase();

  const [hospitalRule, hotelRule, logisticsRule] = await Promise.all([
    getActiveCommissionRule('HOSPITAL_SURGICAL', hospitalId, normalizedCurrency, client),
    getActiveCommissionRule('HOTEL_ACCOMMODATION', hotelId, normalizedCurrency, client),
    getActiveCommissionRule('LOGISTICS_TRANSFER', null, normalizedCurrency, client),
  ]);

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

  hospitalGross = roundCurrencyAmount(hospitalGross);
  hotelGross = roundCurrencyAmount(hotelGross);
  logisticsGross = roundCurrencyAmount(logisticsGross);
  facilitationFee = roundCurrencyAmount(facilitationFee);

  const grossTotal = roundCurrencyAmount(
    hospitalGross + hotelGross + logisticsGross + facilitationFee
  );

  const hospitalResult = computeCommissionFromRule(hospitalGross, hospitalRule);
  const hotelResult = computeCommissionFromRule(hotelGross, hotelRule);
  const logisticsResult = computeCommissionFromRule(logisticsGross, logisticsRule);

  const totalMedRouteMargin = roundCurrencyAmount(
    hospitalResult.commissionAmount +
      hotelResult.commissionAmount +
      logisticsResult.commissionAmount +
      facilitationFee
  );

  let hospitalName = 'Partner Hospital';
  if (hospitalId) {
    const h = await client.hospital.findUnique({ where: { id: hospitalId }, select: { name: true } });
    if (h) hospitalName = h.name;
  }

  let hotelName = 'Partner Recovery Hotel';
  if (hotelId) {
    const htl = await client.hotel.findUnique({ where: { id: hotelId }, select: { name: true } });
    if (htl) hotelName = htl.name;
  }

  return {
    grossTotal,
    currency: normalizedCurrency,
    hospitalShare: {
      hospitalId: hospitalId || null,
      hospitalName,
      gross: hospitalGross,
      commissionRate: hospitalRule.ratePercent,
      commissionAmount: hospitalResult.commissionAmount,
      netPayable: hospitalResult.netPayable,
    },
    hotelShare: {
      hotelId: hotelId || null,
      hotelName,
      gross: hotelGross,
      commissionRate: hotelRule.ratePercent,
      commissionAmount: hotelResult.commissionAmount,
      netPayable: hotelResult.netPayable,
    },
    logisticsShare: {
      gross: logisticsGross,
      commissionRate: logisticsRule.ratePercent,
      commissionAmount: logisticsResult.commissionAmount,
      netPayable: logisticsResult.netPayable,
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
  breakdown: SplitBreakdownResult,
  db: CommissionDbClient | Prisma.TransactionClient = prisma
) {
  const client = db as CommissionDbClient;
  const settlements = [];

  // 1. Hospital Settlement Voucher
  if (breakdown.hospitalShare.gross > 0 && breakdown.hospitalShare.hospitalId) {
    const settNo = generateVerificationCode('MR-SET-HSP');
    const s = await client.partnerSettlement.create({
      data: {
        settlementNumber: settNo,
        partnerType: 'HOSPITAL',
        partnerId: breakdown.hospitalShare.hospitalId,
        partnerName: breakdown.hospitalShare.hospitalName,
        invoiceId,
        grossAmount: roundCurrencyAmount(breakdown.hospitalShare.gross),
        commissionRate: breakdown.hospitalShare.commissionRate,
        commissionAmount: roundCurrencyAmount(breakdown.hospitalShare.commissionAmount),
        netPayable: roundCurrencyAmount(breakdown.hospitalShare.netPayable),
        currency: breakdown.currency,
        status: 'PENDING',
      },
    });
    settlements.push(s);
  }

  // 2. Hotel Settlement Voucher
  if (breakdown.hotelShare.gross > 0 && breakdown.hotelShare.hotelId) {
    const settNo = generateVerificationCode('MR-SET-HTL');
    const s = await client.partnerSettlement.create({
      data: {
        settlementNumber: settNo,
        partnerType: 'HOTEL',
        partnerId: breakdown.hotelShare.hotelId,
        partnerName: breakdown.hotelShare.hotelName,
        invoiceId,
        grossAmount: roundCurrencyAmount(breakdown.hotelShare.gross),
        commissionRate: breakdown.hotelShare.commissionRate,
        commissionAmount: roundCurrencyAmount(breakdown.hotelShare.commissionAmount),
        netPayable: roundCurrencyAmount(breakdown.hotelShare.netPayable),
        currency: breakdown.currency,
        status: 'PENDING',
      },
    });
    settlements.push(s);
  }

  return settlements;
}

type DecimalLike = { toNumber?: () => number; toString?: () => string };
