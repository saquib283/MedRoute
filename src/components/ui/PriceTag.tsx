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
  tone?: 'default' | 'success' | 'danger' | 'muted';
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
  md: 'text-base font-semibold',
  lg: 'text-lg font-semibold',
  xl: 'text-xl font-semibold',
  '2xl': 'text-2xl font-semibold tracking-tight',
  inherit: 'text-[inherit] font-[inherit] tracking-[inherit]',
};

const toneClasses: Record<NonNullable<PriceTagProps['tone']>, string> = {
  default: 'text-surface-900',
  success: 'text-success-700',
  danger: 'text-danger-600',
  muted: 'text-surface-600',
};

const TEXT_COLOR_CLASS_RE =
  /(?:^|\s)(?:[a-z0-9-]+:)*text-(?!(?:xs|sm|base|lg|xl|2xl|3xl|4xl|5xl|6xl|left|right|center|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|\[inherit\]|[0-9]+(?:\.[0-9]+)?(?:px|rem|em))\b)(?:white|black|inherit|current|transparent|[a-z]+-[0-9]{2,3}(?:\/[0-9]+)?|\[(?:#|rgb|hsl|var\())/;

export function PriceTag({
  amountInINR,
  sourceCurrency = 'INR',
  currency,
  size = 'md',
  tone,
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
  const hasCallerTextColor = TEXT_COLOR_CLASS_RE.test(className);
  const resolvedColorClass = tone
    ? toneClasses[tone]
    : hasCallerTextColor
    ? ''
    : toneClasses.default;
  const secondaryToneClass =
    (tone && tone !== 'default') || hasCallerTextColor ? 'opacity-80' : 'text-surface-600';
  const subtleToneClass =
    (tone && tone !== 'default') || hasCallerTextColor ? 'opacity-75' : 'text-surface-500';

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
      className={`inline-flex items-baseline gap-1 ${resolvedColorClass} tabular-nums ${sizeClasses[size]} ${className}`}
      title={isConverted ? `Original (${normalizedSource}): ${originalSourceFormatted}` : undefined}
    >
      {prefix && <span className={`font-normal ${secondaryToneClass}`}>{prefix}</span>}
      {approximate && isConverted && <span className={`font-normal ${subtleToneClass}`}>~</span>}
      <span>{formatted}</span>
      {showCode && <span className={`text-[0.75em] font-semibold ${secondaryToneClass} uppercase ms-0.5`}>{activeCurrency}</span>}
      {suffix && <span className={`font-normal ${secondaryToneClass} text-[0.85em]`}>{suffix}</span>}
      {showOriginalINR && isConverted && (
        <span className={`text-xs font-normal ${subtleToneClass} ms-1`}>
          ({originalSourceFormatted})
        </span>
      )}
    </span>
  );
}
