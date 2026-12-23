/**
 * Afzal Healthcare — Automated Dynamic Commission Engine
 * Configurable multi-party revenue splitting across Hospitals, Partner Hotels, Logistics,
 * Facilitation, and optional Affiliate Brokers.
 */

import prisma from '@/lib/prisma';
import { CommissionCategory, Prisma } from '@prisma/client';
import { generateVerificationCode } from '@/lib/legal/crypto-proof';
import {
  convertCurrencyAmount,
  ExchangeRateDbClient,
  loadExchangeRates,
  roundCurrencyAmount,
} from '@/lib/services/billing.service';

type CommissionDbClient = Pick<
  typeof prisma,
  'commissionRule' | 'commissionOverride' | 'hospital' | 'hotel' | 'systemConfig' | 'partnerSettlement'
> &
  Partial<Pick<ExchangeRateDbClient, 'exchangeRate'>>;

export interface ActiveCommissionRule {
  ruleId?: string | null;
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

export interface SplitBreakdownOptions {
  logisticsPartnerId?: string | null;
  logisticsPartnerName?: string | null;
  affiliatePartnerId?: string | null;
}

export interface SplitShareRuleMeta {
  flatFee: number;
  minFee: number | null;
  maxFee: number | null;
  ruleId: string | null;
}

export interface SplitBreakdownResult {
  grossTotal: number;
  currency: string;
  medicationGross: number;
  otherGross: number;
  hospitalShare: {
    hospitalId: string | null;
    hospitalName: string;
    gross: number;
    commissionRate: number;
    commissionAmount: number;
    netPayable: number;
  } & SplitShareRuleMeta;
  hotelShare: {
    hotelId: string | null;
    hotelName: string;
    gross: number;
    commissionRate: number;
    commissionAmount: number;
    netPayable: number;
  } & SplitShareRuleMeta;
  logisticsShare: {
    logisticsPartnerId: string | null;
    logisticsPartnerName: string;
    gross: number;
    commissionRate: number;
    commissionAmount: number;
    netPayable: number;
  } & SplitShareRuleMeta;
  facilitationShare: {
    gross: number;
    commissionRate: number;
    commissionAmount: number;
    netPayable: number;
  } & SplitShareRuleMeta;
  affiliateShare: ({
    affiliatePartnerId: string | null;
    commissionRate: number;
    commissionAmount: number;
  } & SplitShareRuleMeta) | null;
  facilitationFee: number;
  totalMedRouteMargin: number;
}

const HOSPITAL_CATEGORIES = new Set([
  'PROCEDURE',
  'SURGERY',
  'CLINICAL',
  'TREATMENT',
  'DIAGNOSTICS',
  'CONSULTATION',
  'INPATIENT',
]);
const MEDICATION_CATEGORIES = new Set(['MEDICATION', 'PHARMACY', 'DRUGS']);
const HOTEL_CATEGORIES = new Set(['ROOM', 'ACCOMMODATION', 'HOTEL']);
const LOGISTICS_CATEGORIES = new Set(['TRANSPORT', 'LOGISTICS', 'AIRPORT_TRANSFER']);
const FACILITATION_CATEGORIES = new Set(['FEE', 'FACILITATION', 'TECH']);

async function normalizeRuleFees(
  rule: {
    id?: string | null;
    ratePercent: DecimalLike | number;
    flatFee?: DecimalLike | number | null;
    minFee?: DecimalLike | number | null;
    maxFee?: DecimalLike | number | null;
    currency?: string | null;
  },
  invoiceCurrency: string,
  client: CommissionDbClient
): Promise<ActiveCommissionRule> {
  const sourceCurrency = (rule.currency || 'INR').trim().toUpperCase();
  const targetCurrency = (invoiceCurrency || 'INR').trim().toUpperCase();

  const rawFlat = rule.flatFee !== null && rule.flatFee !== undefined ? Number(rule.flatFee) : 0;
  const rawMin = rule.minFee !== null && rule.minFee !== undefined ? Number(rule.minFee) : null;
  const rawMax = rule.maxFee !== null && rule.maxFee !== undefined ? Number(rule.maxFee) : null;

  const needsFx =
    sourceCurrency !== targetCurrency &&
    ((Number.isFinite(rawFlat) && rawFlat !== 0) ||
      (rawMin !== null && Number.isFinite(rawMin)) ||
      (rawMax !== null && Number.isFinite(rawMax)));

  // Always pass transaction client and use mid-market base rates (no display markup)
  const fxRates = needsFx ? await loadExchangeRates(client, { useBaseRates: true }) : undefined;
  const toInvoiceCurrency = (amount: number): number => {
    if (!needsFx) return roundCurrencyAmount(amount);
    return roundCurrencyAmount(
      convertCurrencyAmount(amount, sourceCurrency, targetCurrency, fxRates)
    );
  };

  return {
    ruleId: rule.id ?? null,
    ratePercent: Number(rule.ratePercent),
    flatFee: Number.isFinite(rawFlat) ? toInvoiceCurrency(rawFlat) : 0,
    minFee: rawMin !== null && Number.isFinite(rawMin) ? toInvoiceCurrency(rawMin) : null,
    maxFee: rawMax !== null && Number.isFinite(rawMax) ? toInvoiceCurrency(rawMax) : null,
    currency: targetCurrency,
  };
}

function computeCommissionFromRule(
  grossAmount: number,
  rule: ActiveCommissionRule,
  hasPartner: boolean
): { commissionRate: number; commissionAmount: number; netPayable: number } {
  const roundedGross = roundCurrencyAmount(grossAmount);
  if (roundedGross <= 0) {
    return { commissionRate: hasPartner ? rule.ratePercent : 0, commissionAmount: 0, netPayable: 0 };
  }
  if (!hasPartner) {
    return { commissionRate: 0, commissionAmount: 0, netPayable: roundedGross };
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
  return { commissionRate: rule.ratePercent, commissionAmount, netPayable };
}

/**
 * Fetches the active commission rule for a given category and optional partnerId.
 * Priority:
 *  1. Partner-specific CommissionRule
 *  2. Active date-bound CommissionOverride (hospital surgical)
 *  3. Entity default column: Hospital.commissionRate or Hotel.commissionPercent
 *  4. Global category default CommissionRule (partnerId: null)
 *  5. SystemConfig.defaultCommissionRate (hospital surgical) -> category static baseline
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
    const targetCurrency = (invoiceCurrency || 'INR').trim().toUpperCase();

    // 1. Partner-specific CommissionRule (MySQL sorts NULL last on DESC)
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
        return await normalizeRuleFees(specificRule, targetCurrency, db);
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
          select: { id: true, rate: true },
        });
        if (activeOverride) {
          return {
            ruleId: activeOverride.id ?? null,
            ratePercent: Number(activeOverride.rate),
            flatFee: 0,
            minFee: null,
            maxFee: null,
            currency: targetCurrency,
          };
        }
      }

      // 3a. Hospital.commissionRate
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
            ruleId: null,
            ratePercent: Number(hospital.commissionRate),
            flatFee: 0,
            minFee: null,
            maxFee: null,
            currency: targetCurrency,
          };
        }
      }
    }

    // 3b. Hotel.commissionPercent
    if (category === 'HOTEL_ACCOMMODATION' && partnerId) {
      if (typeof db.hotel?.findUnique === 'function') {
        const hotel = await db.hotel.findUnique({
          where: { id: partnerId },
          select: { commissionPercent: true },
        });
        const hotelRate =
          hotel?.commissionPercent !== null && hotel?.commissionPercent !== undefined
            ? Number(hotel.commissionPercent)
            : NaN;
        if (Number.isFinite(hotelRate) && hotelRate >= 0 && hotelRate <= 100) {
          return {
            ruleId: null,
            ratePercent: hotelRate,
            flatFee: 0,
            minFee: null,
            maxFee: null,
            currency: targetCurrency,
          };
        }
      }
    }

    // 4. Global category default CommissionRule (partnerId: null; MySQL sorts NULL last on DESC)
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
      return await normalizeRuleFees(defaultRule, targetCurrency, db);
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
          ruleId: null,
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
        return { ruleId: null, ratePercent: 12.5, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
      case 'HOTEL_ACCOMMODATION':
        return { ruleId: null, ratePercent: 15.0, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
      case 'LOGISTICS_TRANSFER':
        return { ruleId: null, ratePercent: 20.0, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
      case 'FACILITATION_FEE':
        return { ruleId: null, ratePercent: 5.0, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
      case 'AFFILIATE_BROKER':
        return { ruleId: null, ratePercent: 5.0, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
      default:
        return { ruleId: null, ratePercent: 10.0, flatFee: 0, minFee: null, maxFee: null, currency: targetCurrency };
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
 * Calculates full multi-party split breakdown across hospital, accommodation, logistics,
 * facilitation, and optional affiliate broker.
 */
export async function calculateSplitBreakdown(
  lineItems: { category?: string | null; totalPrice: number | string | DecimalLike }[],
  hospitalId?: string | null,
  hotelId?: string | null,
  currency: string = 'INR',
  db: CommissionDbClient | Prisma.TransactionClient = prisma,
  options: SplitBreakdownOptions = {}
): Promise<SplitBreakdownResult> {
  const client = db as CommissionDbClient;
  const normalizedCurrency = (currency || 'INR').trim().toUpperCase();
  const logisticsPartnerId = options.logisticsPartnerId || null;
  const affiliatePartnerId = options.affiliatePartnerId || null;

  const [hospitalRule, hotelRule, logisticsRule, facilitationRule, affiliateRule] =
    await Promise.all([
      getActiveCommissionRule('HOSPITAL_SURGICAL', hospitalId, normalizedCurrency, client),
      getActiveCommissionRule('HOTEL_ACCOMMODATION', hotelId, normalizedCurrency, client),
      getActiveCommissionRule('LOGISTICS_TRANSFER', logisticsPartnerId, normalizedCurrency, client),
      getActiveCommissionRule('FACILITATION_FEE', null, normalizedCurrency, client),
      affiliatePartnerId
        ? getActiveCommissionRule('AFFILIATE_BROKER', affiliatePartnerId, normalizedCurrency, client)
        : Promise.resolve(null),
    ]);

  let hospitalGross = 0;
  let medicationGross = 0;
  let hotelGross = 0;
  let logisticsGross = 0;
  let facilitationFee = 0;
  let otherGross = 0;

  for (const item of lineItems) {
    const rawAmount = Number(item.totalPrice);
    if (!Number.isFinite(rawAmount) || rawAmount < 0) {
      throw new Error(
        `Invalid line item totalPrice: ${String(item.totalPrice)}. Amounts must be finite and non-negative.`
      );
    }

    const cat = (item.category || '').trim().toUpperCase();

    if (HOSPITAL_CATEGORIES.has(cat)) {
      hospitalGross += rawAmount;
    } else if (MEDICATION_CATEGORIES.has(cat)) {
      // Hospital pharmacy/medication billed under hospital partner when present
      medicationGross += rawAmount;
      if (hospitalId) {
        hospitalGross += rawAmount;
      } else {
        otherGross += rawAmount;
      }
    } else if (HOTEL_CATEGORIES.has(cat)) {
      hotelGross += rawAmount;
    } else if (LOGISTICS_CATEGORIES.has(cat)) {
      logisticsGross += rawAmount;
    } else if (FACILITATION_CATEGORIES.has(cat)) {
      facilitationFee += rawAmount;
    } else {
      // Explicit OTHER / uncategorized bucket: do not silently apply surgical hospital commission
      otherGross += rawAmount;
    }
  }

  hospitalGross = roundCurrencyAmount(hospitalGross);
  medicationGross = roundCurrencyAmount(medicationGross);
  hotelGross = roundCurrencyAmount(hotelGross);
  logisticsGross = roundCurrencyAmount(logisticsGross);
  facilitationFee = roundCurrencyAmount(facilitationFee);
  otherGross = roundCurrencyAmount(otherGross);

  const grossTotal = roundCurrencyAmount(
    hospitalGross + hotelGross + logisticsGross + facilitationFee + otherGross
  );

  // Zero out partner commission whenever corresponding partner ID is absent
  const hospitalResult = computeCommissionFromRule(hospitalGross, hospitalRule, Boolean(hospitalId));
  const hotelResult = computeCommissionFromRule(hotelGross, hotelRule, Boolean(hotelId));
  const logisticsResult = computeCommissionFromRule(
    logisticsGross,
    logisticsRule,
    Boolean(logisticsPartnerId)
  );

  const affiliateShare =
    affiliatePartnerId && affiliateRule
      ? (() => {
          const affResult = computeCommissionFromRule(grossTotal, affiliateRule, true);
          return {
            affiliatePartnerId,
            commissionRate: affResult.commissionRate,
            commissionAmount: affResult.commissionAmount,
            flatFee: affiliateRule.flatFee,
            minFee: affiliateRule.minFee,
            maxFee: affiliateRule.maxFee,
            ruleId: affiliateRule.ruleId ?? null,
          };
        })()
      : null;

  const totalMedRouteMargin = roundCurrencyAmount(
    hospitalResult.commissionAmount +
      hotelResult.commissionAmount +
      logisticsResult.commissionAmount +
      facilitationFee
  );

  let hospitalName = 'Partner Hospital';
  if (hospitalId && typeof client.hospital?.findUnique === 'function') {
    const h = await client.hospital.findUnique({ where: { id: hospitalId }, select: { name: true } });
    if (h) hospitalName = h.name;
  }

  let hotelName = 'Partner Recovery Hotel';
  if (hotelId && typeof client.hotel?.findUnique === 'function') {
    const htl = await client.hotel.findUnique({ where: { id: hotelId }, select: { name: true } });
    if (htl) hotelName = htl.name;
  }

  const logisticsPartnerName = options.logisticsPartnerName?.trim() || 'Partner Logistics Provider';

  return {
    grossTotal,
    currency: normalizedCurrency,
    medicationGross,
    otherGross,
    hospitalShare: {
      hospitalId: hospitalId || null,
      hospitalName,
      gross: hospitalGross,
      commissionRate: hospitalResult.commissionRate,
      commissionAmount: hospitalResult.commissionAmount,
      netPayable: hospitalResult.netPayable,
      flatFee: hospitalRule.flatFee,
      minFee: hospitalRule.minFee,
      maxFee: hospitalRule.maxFee,
      ruleId: hospitalRule.ruleId ?? null,
    },
    hotelShare: {
      hotelId: hotelId || null,
      hotelName,
      gross: hotelGross,
      commissionRate: hotelResult.commissionRate,
      commissionAmount: hotelResult.commissionAmount,
      netPayable: hotelResult.netPayable,
      flatFee: hotelRule.flatFee,
      minFee: hotelRule.minFee,
      maxFee: hotelRule.maxFee,
      ruleId: hotelRule.ruleId ?? null,
    },
    logisticsShare: {
      logisticsPartnerId,
      logisticsPartnerName,
      gross: logisticsGross,
      commissionRate: logisticsResult.commissionRate,
      commissionAmount: logisticsResult.commissionAmount,
      netPayable: logisticsResult.netPayable,
      flatFee: logisticsRule.flatFee,
      minFee: logisticsRule.minFee,
      maxFee: logisticsRule.maxFee,
      ruleId: logisticsRule.ruleId ?? null,
    },
    facilitationShare: {
      gross: facilitationFee,
      commissionRate: facilitationRule.ratePercent,
      commissionAmount: facilitationFee,
      netPayable: 0,
      flatFee: facilitationRule.flatFee,
      minFee: facilitationRule.minFee,
      maxFee: facilitationRule.maxFee,
      ruleId: facilitationRule.ruleId ?? null,
    },
    affiliateShare,
    facilitationFee,
    totalMedRouteMargin,
  };
}

async function upsertPartnerSettlement(
  client: CommissionDbClient,
  payload: {
    prefix: string;
    partnerType: 'HOSPITAL' | 'HOTEL' | 'LOGISTICS';
    partnerId: string;
    partnerName: string;
    invoiceId: string;
    grossAmount: number;
    commissionRate: number;
    commissionAmount: number;
    netPayable: number;
    currency: string;
  }
) {
  const createData = {
    settlementNumber: generateVerificationCode(payload.prefix),
    partnerType: payload.partnerType,
    partnerId: payload.partnerId,
    partnerName: payload.partnerName,
    invoiceId: payload.invoiceId,
    grossAmount: roundCurrencyAmount(payload.grossAmount),
    commissionRate: payload.commissionRate,
    commissionAmount: roundCurrencyAmount(payload.commissionAmount),
    netPayable: roundCurrencyAmount(payload.netPayable),
    currency: payload.currency,
    status: 'PENDING' as const,
  };

  if (typeof client.partnerSettlement.upsert === 'function') {
    return client.partnerSettlement.upsert({
      where: {
        invoiceId_partnerType_partnerId: {
          invoiceId: payload.invoiceId,
          partnerType: payload.partnerType,
          partnerId: payload.partnerId,
        },
      },
      update: {},
      create: createData,
    });
  }

  return client.partnerSettlement.create({ data: createData });
}

/**
 * Idempotently creates B2B Partner Settlement records (HOSPITAL, HOTEL, LOGISTICS)
 * from a generated invoice, respecting @@unique([invoiceId, partnerType, partnerId]).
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
    settlements.push(
      await upsertPartnerSettlement(client, {
        prefix: 'MR-SET-HSP',
        partnerType: 'HOSPITAL',
        partnerId: breakdown.hospitalShare.hospitalId,
        partnerName: breakdown.hospitalShare.hospitalName,
        invoiceId,
        grossAmount: breakdown.hospitalShare.gross,
        commissionRate: breakdown.hospitalShare.commissionRate,
        commissionAmount: breakdown.hospitalShare.commissionAmount,
        netPayable: breakdown.hospitalShare.netPayable,
        currency: breakdown.currency,
      })
    );
  }

  // 2. Hotel Settlement Voucher
  if (breakdown.hotelShare.gross > 0 && breakdown.hotelShare.hotelId) {
    settlements.push(
      await upsertPartnerSettlement(client, {
        prefix: 'MR-SET-HTL',
        partnerType: 'HOTEL',
        partnerId: breakdown.hotelShare.hotelId,
        partnerName: breakdown.hotelShare.hotelName,
        invoiceId,
        grossAmount: breakdown.hotelShare.gross,
        commissionRate: breakdown.hotelShare.commissionRate,
        commissionAmount: breakdown.hotelShare.commissionAmount,
        netPayable: breakdown.hotelShare.netPayable,
        currency: breakdown.currency,
      })
    );
  }

  // 3. Logistics Settlement Voucher
  if (breakdown.logisticsShare.gross > 0 && breakdown.logisticsShare.logisticsPartnerId) {
    settlements.push(
      await upsertPartnerSettlement(client, {
        prefix: 'MR-SET-LOG',
        partnerType: 'LOGISTICS',
        partnerId: breakdown.logisticsShare.logisticsPartnerId,
        partnerName: breakdown.logisticsShare.logisticsPartnerName,
        invoiceId,
        grossAmount: breakdown.logisticsShare.gross,
        commissionRate: breakdown.logisticsShare.commissionRate,
        commissionAmount: breakdown.logisticsShare.commissionAmount,
        netPayable: breakdown.logisticsShare.netPayable,
        currency: breakdown.currency,
      })
    );
  }

  return settlements;
}

type DecimalLike = { toNumber?: () => number; toString?: () => string };
