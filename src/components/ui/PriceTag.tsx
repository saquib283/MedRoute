'use client';

/**
 * MediRoute India — Dynamic PriceTag Component
 * Formats amounts according to user's selected viewing currency with optional base INR indicator.
 */

import React from 'react';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import { CurrencyCode } from '@/lib/currency/types';

interface PriceTagProps {
  amountInINR: number | string | null | undefined;
  sourceCurrency?: CurrencyCode; // Set when amount is denominated in a non-INR currency (e.g. USD)
  currency?: CurrencyCode; // Override currency if explicitly set
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'inherit';
  showOriginalINR?: boolean;
  showCode?: boolean;
  className?: string;
  prefix?: string;
  suffix?: string;
  approximate?: boolean;
}

const sizeClasses = {
  xs: 'text-xs',
  sm: 'text-sm font-semibold',
  md: 'text-base font-bold',
  lg: 'text-lg font-extrabold',
  xl: 'text-xl font-extrabold',
  '2xl': 'text-2xl font-extrabold tracking-tight',
  inherit: 'text-[inherit] font-[inherit] tracking-[inherit]',
};

export function PriceTag({
  amountInINR,
  sourceCurrency = 'INR',
  currency,
  size = 'md',
  showOriginalINR = false,
  showCode = false,
  className = '',
  prefix = '',
  suffix = '',
  approximate = false,
}: PriceTagProps) {
  const { format, formatExact, currentCurrency } = useCurrency();

  const normalizedSource = sourceCurrency.toUpperCase();
  const activeCurrency = (currency || currentCurrency).toUpperCase();
  const isConverted = activeCurrency !== normalizedSource;

  const formatted =
    activeCurrency === normalizedSource
      ? formatExact(amountInINR, normalizedSource)
      : (format as (a: number | string | null | undefined, t?: CurrencyCode, o?: Record<string, unknown>) => string)(
          amountInINR,
          activeCurrency,
          { sourceCurrency: normalizedSource }
        );

  const originalSourceFormatted =
    amountInINR !== null && amountInINR !== undefined && amountInINR !== ''
      ? formatExact(amountInINR, normalizedSource)
      : '—';

  return (
    <span
      className={`inline-flex items-baseline gap-1 text-surface-900 tabular-nums ${sizeClasses[size]} ${className}`}
      title={isConverted ? `Original (${normalizedSource}): ${originalSourceFormatted}` : undefined}
    >
      {prefix && <span className="font-normal text-surface-600">{prefix}</span>}
      {approximate && isConverted && <span className="font-normal text-surface-500">~</span>}
      <span>{formatted}</span>
      {showCode && <span className="text-[0.75em] font-bold text-surface-600 uppercase ms-0.5">{activeCurrency}</span>}
      {suffix && <span className="font-normal text-surface-600 text-[0.85em]">{suffix}</span>}
      {showOriginalINR && isConverted && (
        <span className="text-xs font-normal text-surface-500 ms-1">
          ({originalSourceFormatted})
        </span>
      )}
    </span>
  );
}
