import { NextResponse, NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { apiError, apiSuccess } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import {
  BASE_CURRENCY,
  COUNTRIES,
  DEFAULT_EXCHANGE_RATES,
  DEFAULT_EXCHANGE_RATES_AS_OF,
  SUPPORTED_CURRENCIES,
} from '@/lib/currency/currencies';
import { detectCountryFromHeaders } from '@/lib/currency/detector';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';

const RATES_ROUTE = '/api/v1/currency/rates';
const MIN_EXCHANGE_RATE = 1e-6;
const MAX_EXCHANGE_RATE = 1e9;
const MAX_MARKUP_PERCENT = 25;
const MAX_SYNC_SWING_RATIO = 0.2;

function hasOwn<T extends object>(obj: T, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isStrictFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export async function GET(request: NextRequest) {
  try {
    // 1. Fetch exchange rates from database
    let ratesFromDb = await prisma.exchangeRate.findMany();

    // If no rates in DB, auto-populate from default baseline table
    if (ratesFromDb.length === 0) {
      const records = Object.entries(DEFAULT_EXCHANGE_RATES).map(([currency, rate]) => ({
        fromCurrency: BASE_CURRENCY,
        toCurrency: currency,
        rate,
        inverseRate: rate > 0 ? 1 / rate : 0,
        source: 'SYSTEM_DEFAULT',
        isLocked: false,
        markupPercent: 0,
      }));

      await prisma.exchangeRate.createMany({
        data: records,
        skipDuplicates: true,
      });

      ratesFromDb = await prisma.exchangeRate.findMany();
    }

    // 2. Fetch global markup setting if configured
    const markupConfig = await prisma.systemConfig.findUnique({
      where: { key: 'forexMarkupPercent' },
    });
    const parsedGlobalMarkup = markupConfig?.value ? parseFloat(markupConfig.value) : 0;
    const globalMarkup =
      Number.isFinite(parsedGlobalMarkup) &&
      parsedGlobalMarkup >= 0 &&
      parsedGlobalMarkup <= MAX_MARKUP_PERCENT
        ? parsedGlobalMarkup
        : 0;

    // 3. Build base & spread-adjusted rates maps (1 INR = rate target; markup falls back to globalMarkup when record markupPercent === 0)
    const ratesMap: Record<string, number> = {};
    const baseRatesMap: Record<string, number> = {};
    let latestFetchMs = 0;
    let allSystemDefaults = ratesFromDb.length > 0;

    for (const record of ratesFromDb) {
      const rateNum = Number(record.rate);
      baseRatesMap[record.toCurrency] = rateNum;
      const recordMarkup = Number(record.markupPercent);
      const markup =
        Number.isFinite(recordMarkup) && recordMarkup > 0 ? recordMarkup : globalMarkup;
      ratesMap[record.toCurrency] = markup > 0 ? rateNum * (1 + markup / 100) : rateNum;

      if (record.source !== 'SYSTEM_DEFAULT') {
        allSystemDefaults = false;
      }
      const fetchedMs = record.lastFetchedAt ? new Date(record.lastFetchedAt).getTime() : 0;
      if (Number.isFinite(fetchedMs) && fetchedMs > latestFetchMs) {
        latestFetchMs = fetchedMs;
      }
    }

    // Ensure baseline is 1.0
    ratesMap[BASE_CURRENCY] = 1.0;
    baseRatesMap[BASE_CURRENCY] = 1.0;

    // 4. Detect visitor country from request headers (display-only)
    const detectedCountry = detectCountryFromHeaders(request.headers);

    const asOfDate =
      allSystemDefaults || latestFetchMs <= 0
        ? DEFAULT_EXCHANGE_RATES_AS_OF
        : new Date(latestFetchMs).toISOString();

    return apiSuccess({
      baseCurrency: BASE_CURRENCY,
      rates: ratesMap,
      baseRates: baseRatesMap,
      ratesDetail: ratesFromDb.map((r) => ({
        toCurrency: r.toCurrency,
        rate: Number(r.rate),
        inverseRate: Number(r.inverseRate),
        source: r.source,
        isLocked: r.isLocked,
        markupPercent: Number(r.markupPercent),
        lastFetchedAt: r.lastFetchedAt,
      })),
      supportedCurrencies: SUPPORTED_CURRENCIES,
      countries: COUNTRIES,
      detectedCountry,
      globalMarkupPercent: globalMarkup,
      isFallback: false,
      asOfDate,
    });
  } catch (err) {
    console.error('Failed to fetch exchange rates:', err);
    return apiSuccess({
      baseCurrency: BASE_CURRENCY,
      rates: { ...DEFAULT_EXCHANGE_RATES },
      baseRates: { ...DEFAULT_EXCHANGE_RATES },
      supportedCurrencies: SUPPORTED_CURRENCIES,
      countries: COUNTRIES,
      detectedCountry: COUNTRIES['US'],
      globalMarkupPercent: 0,
      isFallback: true,
      asOfDate: DEFAULT_EXCHANGE_RATES_AS_OF,
    });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error: authError } = requireAuth(request);
    if (authError) return authError;

    if (authUser!.role !== 'ADMIN') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Unauthorized. Admin access required.', 403);
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid JSON request body.', 400);
    }

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return apiError(ERROR_CODES.BAD_REQUEST, 'Request body must be a JSON object.', 400);
    }

    const body = rawBody as Record<string, unknown>;
    const { action, currencyCode, manualRate, markupPercent, isLocked } = body;
    const ipAddress = getClientIP(request);
    const userAgent = request.headers.get('user-agent') || null;

    // Action: Update individual currency rate / lock / markup
    if (action === 'UPDATE_CURRENCY') {
      if (typeof currencyCode !== 'string' || !currencyCode.trim()) {
        return apiError(ERROR_CODES.BAD_REQUEST, 'currencyCode is required', 400);
      }
      const normalizedCode = currencyCode.trim().toUpperCase();

      if (normalizedCode === BASE_CURRENCY) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          `Base currency ${BASE_CURRENCY} cannot be overridden.`,
          400
        );
      }

      if (!hasOwn(SUPPORTED_CURRENCIES, normalizedCode)) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          `Unsupported currencyCode: ${normalizedCode}`,
          400
        );
      }

      let parsedRate: number | undefined;
      if (manualRate !== undefined && manualRate !== null) {
        if (
          !isStrictFiniteNumber(manualRate) ||
          manualRate < MIN_EXCHANGE_RATE ||
          manualRate > MAX_EXCHANGE_RATE
        ) {
          return apiError(
            ERROR_CODES.BAD_REQUEST,
            `manualRate must be a finite number between ${MIN_EXCHANGE_RATE} and ${MAX_EXCHANGE_RATE}`,
            400
          );
        }
        parsedRate = manualRate;
      }

      let parsedMarkup: number | undefined;
      if (markupPercent !== undefined && markupPercent !== null) {
        if (
          !isStrictFiniteNumber(markupPercent) ||
          markupPercent < 0 ||
          markupPercent > MAX_MARKUP_PERCENT
        ) {
          return apiError(
            ERROR_CODES.BAD_REQUEST,
            `markupPercent must be a finite number between 0 and ${MAX_MARKUP_PERCENT}`,
            400
          );
        }
        parsedMarkup = markupPercent;
      }

      if (isLocked !== undefined && typeof isLocked !== 'boolean') {
        return apiError(ERROR_CODES.BAD_REQUEST, 'isLocked must be a boolean', 400);
      }

      if (parsedRate === undefined && parsedMarkup === undefined && isLocked === undefined) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          'At least one of manualRate, markupPercent, or isLocked must be provided.',
          400
        );
      }

      const existing = await prisma.exchangeRate.findUnique({
        where: { toCurrency: normalizedCode },
      });

      const updateData: Record<string, unknown> = {};
      if (parsedRate !== undefined) {
        updateData.rate = parsedRate;
        updateData.inverseRate = 1 / parsedRate;
        updateData.source = 'MANUAL_OVERRIDE';
        updateData.lastFetchedAt = new Date();
      }
      if (parsedMarkup !== undefined) {
        updateData.markupPercent = parsedMarkup;
      }
      if (typeof isLocked === 'boolean') {
        updateData.isLocked = isLocked;
      }

      const createRate = parsedRate ?? DEFAULT_EXCHANGE_RATES[normalizedCode];
      if (!Number.isFinite(createRate) || createRate <= 0) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          `No baseline rate available for ${normalizedCode}; supply manualRate.`,
          400
        );
      }

      const updated = await prisma.exchangeRate.upsert({
        where: { toCurrency: normalizedCode },
        update: updateData,
        create: {
          fromCurrency: BASE_CURRENCY,
          toCurrency: normalizedCode,
          rate: createRate,
          inverseRate: 1 / createRate,
          source: parsedRate !== undefined ? 'MANUAL_OVERRIDE' : 'SYSTEM_DEFAULT',
          isLocked: typeof isLocked === 'boolean' ? isLocked : false,
          markupPercent: parsedMarkup ?? 0,
        },
      });

      await createChainedAuditLog({
        actorId: authUser!.userId,
        action: 'UPDATE_CURRENCY',
        entityType: 'ExchangeRate',
        entityId: updated.id,
        oldValue: existing
          ? {
              toCurrency: existing.toCurrency,
              rate: Number(existing.rate),
              inverseRate: Number(existing.inverseRate),
              markupPercent: Number(existing.markupPercent),
              isLocked: existing.isLocked,
              source: existing.source,
            }
          : null,
        newValue: {
          toCurrency: updated.toCurrency,
          rate: Number(updated.rate),
          inverseRate: Number(updated.inverseRate),
          markupPercent: Number(updated.markupPercent),
          isLocked: updated.isLocked,
          source: updated.source,
        },
        ipAddress,
        userAgent,
        requestMethod: 'POST',
        route: RATES_ROUTE,
      });

      return apiSuccess({ rate: updated });
    }

    // Action: Sync live rates from public forex feed
    if (action === 'SYNC_RATES') {
      try {
        const res = await fetch('https://open.er-api.com/v6/latest/INR', {
          headers: { 'User-Agent': 'MedRoute-India/1.0' },
          cache: 'no-store',
          signal: AbortSignal.timeout(8000),
        });

        if (!res.ok) {
          console.warn('Live rate sync returned non-OK status:', res.status);
          return apiError(
            ERROR_CODES.SERVICE_UNAVAILABLE,
            'Upstream forex API returned an error',
            502
          );
        }

        const liveData = await res.json();
        if (!liveData || !liveData.rates || typeof liveData.rates !== 'object') {
          return apiError(
            ERROR_CODES.SERVICE_UNAVAILABLE,
            'Upstream forex API returned invalid data',
            502
          );
        }

        const upstreamTimestamp =
          typeof liveData.time_last_update_utc === 'string'
            ? liveData.time_last_update_utc
            : typeof liveData.time_last_update_unix === 'number'
            ? new Date(liveData.time_last_update_unix * 1000).toISOString()
            : null;

        const liveRates = liveData.rates as Record<string, unknown>;
        const existingRows = await prisma.exchangeRate.findMany();
        const existingByCode = new Map(existingRows.map((row) => [row.toCurrency, row]));

        const operations = [];
        const skippedCurrencies: Array<{
          code: string;
          reason: 'LOCKED' | 'SWING_EXCEEDED' | 'INVALID_UPSTREAM_RATE';
          existingRate?: number;
          upstreamRate?: number;
          swingPercent?: number;
        }> = [];
        let lockedCount = 0;

        const syncedAt = new Date();

        for (const code of Object.keys(SUPPORTED_CURRENCIES)) {
          if (code === BASE_CURRENCY) continue;

          const existing = existingByCode.get(code);
          if (existing?.isLocked) {
            lockedCount++;
            skippedCurrencies.push({ code, reason: 'LOCKED', existingRate: Number(existing.rate) });
            continue;
          }

          const rawUpstream = hasOwn(liveRates, code) ? liveRates[code] : undefined;
          const newRate = typeof rawUpstream === 'number' ? rawUpstream : NaN;
          if (
            !Number.isFinite(newRate) ||
            newRate < MIN_EXCHANGE_RATE ||
            newRate > MAX_EXCHANGE_RATE
          ) {
            skippedCurrencies.push({ code, reason: 'INVALID_UPSTREAM_RATE' });
            continue;
          }

          const existingRate = existing ? Number(existing.rate) : NaN;
          if (Number.isFinite(existingRate) && existingRate > 0) {
            const swingRatio = Math.abs(newRate - existingRate) / existingRate;
            if (swingRatio > MAX_SYNC_SWING_RATIO) {
              skippedCurrencies.push({
                code,
                reason: 'SWING_EXCEEDED',
                existingRate,
                upstreamRate: newRate,
                swingPercent: Math.round(swingRatio * 10000) / 100,
              });
              continue;
            }
          }

          operations.push(
            prisma.exchangeRate.upsert({
              where: { toCurrency: code },
              update: {
                rate: newRate,
                inverseRate: 1 / newRate,
                source: 'AUTO_FEED',
                lastFetchedAt: syncedAt,
              },
              create: {
                fromCurrency: BASE_CURRENCY,
                toCurrency: code,
                rate: newRate,
                inverseRate: 1 / newRate,
                source: 'AUTO_FEED',
                isLocked: false,
                markupPercent: 0,
                lastFetchedAt: syncedAt,
              },
            })
          );
        }

        if (operations.length > 0) {
          await prisma.$transaction(operations);
        }

        const updatedCount = operations.length;
        const skippedCount = skippedCurrencies.length;
        const flaggedSwingCount = skippedCurrencies.filter(
          (item) => item.reason === 'SWING_EXCEEDED'
        ).length;
        const message =
          flaggedSwingCount > 0
            ? `Synced ${updatedCount} exchange rates (${skippedCount} skipped; ${flaggedSwingCount} flagged for >20% swing).`
            : `Synced ${updatedCount} exchange rates (${skippedCount} skipped).`;

        await createChainedAuditLog({
          actorId: authUser!.userId,
          action: 'SYNC_RATES',
          entityType: 'ExchangeRate',
          entityId: 'BULK_SYNC',
          newValue: {
            updatedCount,
            skippedCount,
            lockedCount,
            flaggedSwingCount,
            upstreamTimestamp,
            skippedCurrencies,
          },
          ipAddress,
          userAgent,
          requestMethod: 'POST',
          route: RATES_ROUTE,
        });

        return NextResponse.json({
          success: true,
          message,
          data: {
            message,
            updatedCount,
            skippedCount,
            lockedCount,
            flaggedSwingCount,
            skippedCurrencies,
            upstreamTimestamp,
            syncedAt: syncedAt.toISOString(),
          },
        });
      } catch (syncErr) {
        console.warn('Live rate sync failed, keeping current rates:', syncErr);
        return apiError(
          ERROR_CODES.SERVICE_UNAVAILABLE,
          'Failed to contact external forex API',
          502
        );
      }
    }

    // Action: Update global markup buffer
    if (action === 'UPDATE_GLOBAL_MARKUP') {
      if (
        !isStrictFiniteNumber(markupPercent) ||
        markupPercent < 0 ||
        markupPercent > MAX_MARKUP_PERCENT
      ) {
        return apiError(
          ERROR_CODES.BAD_REQUEST,
          `markupPercent must be a finite number between 0 and ${MAX_MARKUP_PERCENT}`,
          400
        );
      }

      const existing = await prisma.systemConfig.findUnique({
        where: { key: 'forexMarkupPercent' },
      });

      const updated = await prisma.systemConfig.upsert({
        where: { key: 'forexMarkupPercent' },
        update: { value: String(markupPercent) },
        create: { key: 'forexMarkupPercent', value: String(markupPercent) },
      });

      await createChainedAuditLog({
        actorId: authUser!.userId,
        action: 'UPDATE_GLOBAL_MARKUP',
        entityType: 'SystemConfig',
        entityId: updated.key,
        oldValue: existing ? { key: existing.key, value: existing.value } : null,
        newValue: { key: updated.key, value: updated.value },
        ipAddress,
        userAgent,
        requestMethod: 'POST',
        route: RATES_ROUTE,
      });

      const message = 'Global forex markup updated.';
      return NextResponse.json({
        success: true,
        message,
        data: { message, globalMarkupPercent: markupPercent },
      });
    }

    return apiError(ERROR_CODES.BAD_REQUEST, 'Invalid action', 400);
  } catch (err) {
    console.error('Failed to update exchange rate:', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Internal Server Error', 500);
  }
}
