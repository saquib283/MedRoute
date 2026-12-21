import { NextResponse, NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DEFAULT_EXCHANGE_RATES, SUPPORTED_CURRENCIES, COUNTRIES, BASE_CURRENCY } from '@/lib/currency/currencies';
import { detectCountryFromHeaders } from '@/lib/currency/detector';
import { createChainedAuditLog } from '@/lib/legal/audit-chain';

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
      Number.isFinite(parsedGlobalMarkup) && parsedGlobalMarkup >= 0 && parsedGlobalMarkup <= 25
        ? parsedGlobalMarkup
        : 0;

    // 3. Build base & spread-adjusted rates maps (1 INR = rate target; markup adds upward buffer when set, falling back to globalMarkup when record markupPercent === 0)
    const ratesMap: Record<string, number> = {};
    const baseRatesMap: Record<string, number> = {};
    for (const record of ratesFromDb) {
      const rateNum = Number(record.rate);
      baseRatesMap[record.toCurrency] = rateNum;
      const recordMarkup = Number(record.markupPercent);
      const markup =
        Number.isFinite(recordMarkup) && recordMarkup > 0
          ? recordMarkup
          : globalMarkup;
      const adjustedRate = markup > 0 ? rateNum * (1 + markup / 100) : rateNum;
      ratesMap[record.toCurrency] = adjustedRate;
    }

    // Ensure baseline is 1.0
    ratesMap['INR'] = 1.0;
    baseRatesMap['INR'] = 1.0;

    // 4. Detect visitor country from request headers
    const detectedCountry = detectCountryFromHeaders(request.headers);

    return NextResponse.json({
      success: true,
      data: {
        baseCurrency: BASE_CURRENCY,
        rates: ratesMap,
        baseRates: baseRatesMap,
        ratesDetail: ratesFromDb.map(r => ({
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
      },
    });
  } catch (err) {
    console.error('Failed to fetch exchange rates:', err);
    // Fallback to static in-memory table
    return NextResponse.json({
      success: true,
      data: {
        baseCurrency: BASE_CURRENCY,
        rates: DEFAULT_EXCHANGE_RATES,
        baseRates: DEFAULT_EXCHANGE_RATES,
        supportedCurrencies: SUPPORTED_CURRENCIES,
        countries: COUNTRIES,
        detectedCountry: COUNTRIES['US'],
        globalMarkupPercent: 0,
      },
    });
  }
}

export async function POST(request: NextRequest) {
  try {
    const userRole = request.headers.get('x-user-role');
    const userId = request.headers.get('x-user-id');

    if (!userId) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
    }

    const body = await request.json();
    const { action, currencyCode, manualRate, markupPercent, isLocked } = body;

    // Action: Update individual currency rate / lock / markup
    if (action === 'UPDATE_CURRENCY') {
      if (!currencyCode || typeof currencyCode !== 'string' || !currencyCode.trim()) {
        return NextResponse.json({ error: 'currencyCode is required' }, { status: 400 });
      }
      const normalizedCode = currencyCode.trim().toUpperCase();

      let parsedRate: number | undefined;
      if (manualRate !== undefined && manualRate !== null && manualRate !== '') {
        parsedRate = Number(manualRate);
        if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
          return NextResponse.json(
            { error: 'manualRate must be a finite number greater than 0' },
            { status: 400 }
          );
        }
      }

      let parsedMarkup: number | undefined;
      if (markupPercent !== undefined && markupPercent !== null && markupPercent !== '') {
        parsedMarkup = Number(markupPercent);
        if (!Number.isFinite(parsedMarkup) || parsedMarkup < 0 || parsedMarkup > 25) {
          return NextResponse.json(
            { error: 'markupPercent must be a finite number between 0 and 25' },
            { status: 400 }
          );
        }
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
      if (isLocked !== undefined) {
        updateData.isLocked = Boolean(isLocked);
      }

      const createRate = parsedRate ?? DEFAULT_EXCHANGE_RATES[normalizedCode] ?? 1;
      const updated = await prisma.exchangeRate.upsert({
        where: { toCurrency: normalizedCode },
        update: updateData,
        create: {
          fromCurrency: BASE_CURRENCY,
          toCurrency: normalizedCode,
          rate: createRate,
          inverseRate: createRate > 0 ? 1 / createRate : 0,
          source: 'MANUAL_OVERRIDE',
          isLocked: Boolean(isLocked),
          markupPercent: parsedMarkup ?? 0,
        },
      });

      void createChainedAuditLog({
        actorId: userId,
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
        requestMethod: 'POST',
        route: '/api/v1/currency/rates',
      });

      return NextResponse.json({ success: true, data: { rate: updated } });
    }

    // Action: Sync live rates from public forex feed
    if (action === 'SYNC_RATES') {
      try {
        const res = await fetch('https://open.er-api.com/v6/latest/INR', {
          headers: { 'User-Agent': 'MedRoute-India/1.0' },
          next: { revalidate: 3600 },
        });

        if (!res.ok) {
          console.warn('Live rate sync returned non-OK status:', res.status);
          return NextResponse.json(
            { success: false, error: 'Upstream forex API returned an error' },
            { status: 502 }
          );
        }

        const liveData = await res.json();
        if (!liveData || !liveData.rates || typeof liveData.rates !== 'object') {
          return NextResponse.json(
            { success: false, error: 'Upstream forex API returned invalid data' },
            { status: 502 }
          );
        }

        const liveRates = liveData.rates as Record<string, number>;
        const updates = [];

        for (const [code] of Object.entries(SUPPORTED_CURRENCIES)) {
          if (code === 'INR') continue;
          const newRate = Number(liveRates[code]);
          if (Number.isFinite(newRate) && newRate > 0) {
            // Only update if not locked by admin
            const existing = await prisma.exchangeRate.findUnique({ where: { toCurrency: code } });
            if (!existing || !existing.isLocked) {
              updates.push(
                prisma.exchangeRate.upsert({
                  where: { toCurrency: code },
                  update: {
                    rate: newRate,
                    inverseRate: 1 / newRate,
                    source: 'AUTO_FEED',
                    lastFetchedAt: new Date(),
                  },
                  create: {
                    fromCurrency: BASE_CURRENCY,
                    toCurrency: code,
                    rate: newRate,
                    inverseRate: 1 / newRate,
                    source: 'AUTO_FEED',
                    isLocked: false,
                    markupPercent: 0,
                  },
                })
              );
            }
          }
        }

        await Promise.all(updates);
        return NextResponse.json({ success: true, message: `Synced ${updates.length} exchange rates.` });
      } catch (syncErr) {
        console.warn('Live rate sync failed, keeping current rates:', syncErr);
        return NextResponse.json({ success: false, error: 'Failed to contact external forex API' }, { status: 502 });
      }
    }

    // Action: Update global markup buffer
    if (action === 'UPDATE_GLOBAL_MARKUP' && markupPercent !== undefined) {
      const parsedMarkup = Number(markupPercent);
      if (!Number.isFinite(parsedMarkup) || parsedMarkup < 0 || parsedMarkup > 25) {
        return NextResponse.json(
          { error: 'markupPercent must be a finite number between 0 and 25' },
          { status: 400 }
        );
      }
      await prisma.systemConfig.upsert({
        where: { key: 'forexMarkupPercent' },
        update: { value: String(parsedMarkup) },
        create: { key: 'forexMarkupPercent', value: String(parsedMarkup) },
      });
      return NextResponse.json({ success: true, message: 'Global forex markup updated.' });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err) {
    console.error('Failed to update exchange rate:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
