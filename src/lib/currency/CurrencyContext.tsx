'use client';

/**
 * MediRoute India — Global Currency Context & Hook
 * Provides seamless currency conversion, formatting, country detection, and persistence.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useLocale } from 'next-intl';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import {
  CurrencyCode,
  CountryCode,
  CurrencyMeta,
  CountryMeta,
  FormatCurrencyOptions,
} from './types';
import {
  BASE_CURRENCY,
  SUPPORTED_CURRENCIES,
  COUNTRIES,
  DEFAULT_EXCHANGE_RATES,
  DEFAULT_EXCHANGE_RATES_AS_OF,
  getCurrencyMeta,
} from './currencies';
import { detectClientCountry } from './detector';

interface CurrencyContextValue {
  currentCurrency: CurrencyCode;
  currentCountry: CountryMeta;
  currencyMeta: CurrencyMeta;
  rates: Record<string, number>;
  isLoading: boolean;
  isFallback: boolean;
  ratesAsOf: string | null;
  supportedCurrencies: Record<CurrencyCode, CurrencyMeta>;
  countries: Record<CountryCode, CountryMeta>;
  setCurrency: (currency: CurrencyCode) => void;
  setCountry: (countryCode: CountryCode) => void;
  refreshRates: () => Promise<void>;
  convert: (
    amountInINR: number | string | null | undefined,
    targetCurrency?: CurrencyCode,
    sourceCurrency?: CurrencyCode
  ) => number;
  format: (
    amountInINR: number | string | null | undefined,
    targetCurrency?: CurrencyCode,
    options?: FormatCurrencyOptions
  ) => string;
  formatExact: (amount: number | string | null | undefined, currencyCode: CurrencyCode) => string;
  getInverseRate: (currencyCode?: CurrencyCode) => number;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

const STORAGE_KEY_CURRENCY = 'medroute_preferred_currency';
const STORAGE_KEY_COUNTRY = 'medroute_detected_country';
const COOKIE_KEY_CURRENCY = 'medroute_currency';
const COOKIE_KEY_COUNTRY = 'medroute_country';

const FRACTIONAL_CURRENCIES = new Set<string>([
  'USD',
  'EUR',
  'GBP',
  'INR',
  'AED',
  'SAR',
  'QAR',
  'CAD',
  'AUD',
  'BDT',
  'OMR',
  'KWD',
  'BHD',
]);

function hasOwn<T extends object>(obj: T, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  try {
    const prefix = `${name}=`;
    for (const part of document.cookie.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length)).trim() || null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function writeCookie(name: string, value: string): void {
  if (typeof document === 'undefined') return;
  const secureFlag =
    typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; SameSite=Lax${secureFlag}`;
}

function safeGetStorageItem(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function resolvePositiveRate(
  code: string,
  primary: Record<string, number>,
  fallback: Record<string, number>
): number | null {
  if (code === BASE_CURRENCY) return 1;
  if (hasOwn(primary, code)) {
    const val = primary[code];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  }
  if (hasOwn(fallback, code)) {
    const val = fallback[code];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  }
  return null;
}

export function CurrencyProvider({
  children,
  locale: localeProp,
}: {
  children: React.ReactNode;
  locale?: string;
}) {
  const intlLocaleRaw = useLocale();
  const appLocale = normalizeLocale(localeProp || intlLocaleRaw);

  const [currentCurrency, setCurrentCurrencyState] = useState<CurrencyCode>('USD');
  const [currentCountry, setCurrentCountryState] = useState<CountryMeta>(
    COUNTRIES['US'] || COUNTRIES['IN']
  );
  const [rates, setRates] = useState<Record<string, number>>(DEFAULT_EXCHANGE_RATES);
  const [baseRates, setBaseRates] = useState<Record<string, number>>(DEFAULT_EXCHANGE_RATES);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isFallback, setIsFallback] = useState<boolean>(true);
  const [ratesAsOf, setRatesAsOf] = useState<string | null>(DEFAULT_EXCHANGE_RATES_AS_OF);
  const latestRatesReqRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const getNumberLocaleTag = useCallback(
    (target: CurrencyCode): string => {
      if (target === 'INR' && appLocale === 'en') {
        return 'en-IN';
      }
      return LOCALE_META[appLocale].intlTag;
    },
    [appLocale]
  );

  // Initialize currency & country from localStorage, cookie fallback, or heuristics after hydration
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const savedCurrency = (
          safeGetStorageItem(STORAGE_KEY_CURRENCY) || readCookie(COOKIE_KEY_CURRENCY)
        )
          ?.trim()
          .toUpperCase();
        const savedCountryCode = (
          safeGetStorageItem(STORAGE_KEY_COUNTRY) || readCookie(COOKIE_KEY_COUNTRY)
        )
          ?.trim()
          .toUpperCase();

        if (savedCountryCode && hasOwn(COUNTRIES, savedCountryCode)) {
          setCurrentCountryState(COUNTRIES[savedCountryCode]);
        } else {
          setCurrentCountryState(detectClientCountry());
        }

        if (savedCurrency && hasOwn(SUPPORTED_CURRENCIES, savedCurrency)) {
          setCurrentCurrencyState(savedCurrency);
        } else if (savedCountryCode && hasOwn(COUNTRIES, savedCountryCode)) {
          setCurrentCurrencyState(COUNTRIES[savedCountryCode].defaultCurrency);
        } else {
          setCurrentCurrencyState(detectClientCountry().defaultCurrency);
        }
      } catch (e) {
        console.warn('Currency preference initialization issue:', e);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch live exchange rates and server geo-detection
  const fetchRates = useCallback(async (signal?: AbortSignal) => {
    const reqId = ++latestRatesReqRef.current;
    try {
      const res = await fetch('/api/v1/currency/rates', {
        signal,
        cache: 'no-store',
      });
      if (!isMountedRef.current || reqId !== latestRatesReqRef.current) return;
      if (!res.ok) {
        setIsFallback(true);
        return;
      }

      const data = await res.json();
      if (!isMountedRef.current || reqId !== latestRatesReqRef.current) return;

      if (data?.success && data?.data?.rates && typeof data.data.rates === 'object') {
        setRates(data.data.rates);

        let hasCleanBaseRates = false;
        if (data.data.baseRates && typeof data.data.baseRates === 'object') {
          setBaseRates(data.data.baseRates);
          hasCleanBaseRates = true;
        } else if (Array.isArray(data.data.ratesDetail)) {
          const derivedBase: Record<string, number> = { ...DEFAULT_EXCHANGE_RATES, INR: 1 };
          for (const row of data.data.ratesDetail as Array<{
            toCurrency?: string;
            rate?: number;
          }>) {
            const code = row.toCurrency?.trim().toUpperCase();
            const rateVal = Number(row.rate);
            if (code && Number.isFinite(rateVal) && rateVal > 0) {
              derivedBase[code] = rateVal;
            }
          }
          setBaseRates(derivedBase);
          hasCleanBaseRates = true;
        }
        // Never overwrite baseRates with marked-up display rates when baseRates/ratesDetail are absent

        setIsFallback(Boolean(data.data.isFallback) || !hasCleanBaseRates);
        setRatesAsOf(
          typeof data.data.asOfDate === 'string'
            ? data.data.asOfDate
            : DEFAULT_EXCHANGE_RATES_AS_OF
        );

        // If user hasn't explicitly chosen yet, update with server-detected country
        const savedCurrency =
          safeGetStorageItem(STORAGE_KEY_CURRENCY) || readCookie(COOKIE_KEY_CURRENCY);
        if (!savedCurrency && data.data.detectedCountry) {
          const detected = data.data.detectedCountry as CountryMeta;
          if (detected.code && hasOwn(COUNTRIES, detected.code)) {
            setCurrentCountryState(COUNTRIES[detected.code]);
            setCurrentCurrencyState(COUNTRIES[detected.code].defaultCurrency);
          }
        }
      } else {
        setIsFallback(true);
      }
    } catch (err) {
      if ((err as { name?: string } | null)?.name === 'AbortError') {
        return;
      }
      console.warn('Using fallback exchange rates:', err);
      if (isMountedRef.current && reqId === latestRatesReqRef.current) {
        setIsFallback(true);
      }
    } finally {
      if (isMountedRef.current && reqId === latestRatesReqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  const refreshRates = useCallback(async () => {
    await fetchRates();
  }, [fetchRates]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        void fetchRates(controller.signal);
      }
    });

    return () => {
      controller.abort();
    };
  }, [fetchRates]);

  const setCurrency = useCallback((code: CurrencyCode) => {
    const upper = code.trim().toUpperCase();
    if (!hasOwn(SUPPORTED_CURRENCIES, upper)) {
      console.warn(`[Currency] Ignored unsupported currency code: "${code}"`);
      return;
    }
    setCurrentCurrencyState(upper);
    try {
      window.localStorage.setItem(STORAGE_KEY_CURRENCY, upper);
      writeCookie(COOKIE_KEY_CURRENCY, upper);
    } catch (e) {
      console.warn('Failed to save currency:', e);
    }
  }, []);

  const setCountry = useCallback((code: CountryCode) => {
    const upper = code.trim().toUpperCase();
    if (!hasOwn(COUNTRIES, upper)) return;
    const found = COUNTRIES[upper];
    setCurrentCountryState(found);
    setCurrentCurrencyState(found.defaultCurrency);
    try {
      window.localStorage.setItem(STORAGE_KEY_COUNTRY, upper);
      window.localStorage.setItem(STORAGE_KEY_CURRENCY, found.defaultCurrency);
      writeCookie(COOKIE_KEY_COUNTRY, upper);
      writeCookie(COOKIE_KEY_CURRENCY, found.defaultCurrency);
    } catch (e) {
      console.warn('Failed to save country:', e);
    }
  }, []);

  /**
   * Converts an amount in INR (or an explicit sourceCurrency) to target currency.
   * Refuses silent 1:1 INR distortion on unknown currencies (warns and returns unconverted).
   */
  const convert = useCallback(
    (
      amountInINR: number | string | null | undefined,
      targetCurrency?: CurrencyCode,
      sourceCurrency: CurrencyCode = BASE_CURRENCY
    ): number => {
      if (amountInINR === null || amountInINR === undefined || amountInINR === '') return 0;
      const num = typeof amountInINR === 'string' ? parseFloat(amountInINR) : amountInINR;
      if (!Number.isFinite(num)) return 0;

      const source = (sourceCurrency || BASE_CURRENCY).trim().toUpperCase();
      const target = (targetCurrency || currentCurrency).trim().toUpperCase();
      if (target === source) return num;

      // Use un-marked-up baseRate when converting foreign -> INR so upward FX spread is not inverted
      const sourceBaseRate = resolvePositiveRate(source, baseRates, DEFAULT_EXCHANGE_RATES);
      if (sourceBaseRate === null) {
        console.warn(`[Currency] Unknown source currency "${source}", returning unconverted amount.`);
        return num;
      }

      const normalizedInr = num / sourceBaseRate;
      if (target === BASE_CURRENCY) return normalizedInr;

      const targetRate = resolvePositiveRate(target, rates, DEFAULT_EXCHANGE_RATES);
      if (targetRate === null) {
        console.warn(`[Currency] Unknown target currency "${target}", returning unconverted amount.`);
        return num;
      }

      return normalizedInr * targetRate;
    },
    [baseRates, currentCurrency, rates]
  );

  /**
   * Formats an amount already in the target currency, preserving cents/fils for decimal currencies.
   */
  const formatExact = useCallback(
    (amount: number | string | null | undefined, currencyCode: CurrencyCode): string => {
      if (amount === null || amount === undefined || amount === '') return '—';
      const num = typeof amount === 'string' ? parseFloat(amount) : amount;
      if (!Number.isFinite(num)) return '—';

      const target = currencyCode.trim().toUpperCase();
      const meta = getCurrencyMeta(target);
      const hasFraction = Math.abs(num - Math.trunc(num)) > 1e-6;
      const preserveCents = hasFraction && FRACTIONAL_CURRENCIES.has(target);
      const fractionDigits = preserveCents ? Math.max(meta.decimals, 2) : meta.decimals;

      const formattedNumber = new Intl.NumberFormat(getNumberLocaleTag(target), {
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
      }).format(num);

      const symbol = meta.symbol;
      const space = meta.spaceAfterSymbol ? ' ' : '';
      return meta.symbolPosition === 'suffix'
        ? `${formattedNumber} ${symbol}`
        : `${symbol}${space}${formattedNumber}`;
    },
    [getNumberLocaleTag]
  );

  /**
   * Formats an amount in INR (or options.sourceCurrency if specified) into the target currency string.
   */
  const format = useCallback(
    (
      amountInINR: number | string | null | undefined,
      targetCurrency?: CurrencyCode,
      options?: FormatCurrencyOptions
    ): string => {
      if (amountInINR === null || amountInINR === undefined || amountInINR === '') return '—';
      const num = typeof amountInINR === 'string' ? parseFloat(amountInINR) : amountInINR;
      if (!Number.isFinite(num)) return '—';

      const source = (options?.sourceCurrency || BASE_CURRENCY).trim().toUpperCase();
      const target = (targetCurrency || currentCurrency).trim().toUpperCase();
      const meta = getCurrencyMeta(target);
      const converted = convert(num, target, source);

      const hasFraction = Math.abs(converted - Math.trunc(converted)) > 1e-6;
      const defaultMinDigits =
        hasFraction && FRACTIONAL_CURRENCIES.has(target)
          ? Math.max(meta.decimals, 2)
          : meta.decimals;

      const minFractionDigits =
        options?.minimumFractionDigits !== undefined
          ? options.minimumFractionDigits
          : defaultMinDigits;
      const maxFractionDigits =
        options?.maximumFractionDigits !== undefined
          ? Math.max(minFractionDigits, options.maximumFractionDigits)
          : minFractionDigits;

      const formattedNumber = new Intl.NumberFormat(getNumberLocaleTag(target), {
        minimumFractionDigits: minFractionDigits,
        maximumFractionDigits: maxFractionDigits,
      }).format(converted);

      const symbol = meta.symbol;
      const space = meta.spaceAfterSymbol ? ' ' : '';
      const approxPrefix = options?.useApproximation && target !== source ? '~' : '';
      let formatted =
        meta.symbolPosition === 'suffix'
          ? `${approxPrefix}${formattedNumber} ${symbol}`
          : `${approxPrefix}${symbol}${space}${formattedNumber}`;

      if (options?.showCode && meta.symbol.trim().toUpperCase() !== target) {
        formatted = `${formatted} ${target}`;
      }

      if (options?.showOriginalINR && target !== source) {
        const originalFormatted =
          source === BASE_CURRENCY
            ? new Intl.NumberFormat(getNumberLocaleTag(BASE_CURRENCY), {
                style: 'currency',
                currency: 'INR',
                maximumFractionDigits: Math.abs(num - Math.trunc(num)) > 1e-6 ? 2 : 0,
              }).format(num)
            : formatExact(num, source);
        return `${formatted} (${originalFormatted})`;
      }

      return formatted;
    },
    [convert, currentCurrency, formatExact, getNumberLocaleTag]
  );

  const getInverseRate = useCallback(
    (currencyCode?: CurrencyCode): number => {
      const target = (currencyCode || currentCurrency).trim().toUpperCase();
      if (target === BASE_CURRENCY) return 1.0;
      const rate = resolvePositiveRate(target, rates, DEFAULT_EXCHANGE_RATES);
      if (rate === null) {
        console.warn(`[Currency] Unknown currency "${target}" in getInverseRate.`);
        return 0;
      }
      return 1 / rate;
    },
    [currentCurrency, rates]
  );

  const value: CurrencyContextValue = {
    currentCurrency,
    currentCountry,
    currencyMeta: getCurrencyMeta(currentCurrency),
    rates,
    isLoading,
    isFallback,
    ratesAsOf,
    supportedCurrencies: SUPPORTED_CURRENCIES,
    countries: COUNTRIES,
    setCurrency,
    setCountry,
    refreshRates,
    convert,
    format,
    formatExact,
    getInverseRate,
  };

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency(): CurrencyContextValue {
  const context = useContext(CurrencyContext);
  if (!context) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return context;
}
