'use client';

/**
 * Afzal Healthcare — Shared Spinner & PageLoader Primitives
 * Standardizes loading indicator dimensions, stroke weight, and container pacing across portals.
 */

import React from 'react';

type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg';

const SPINNER_SIZES: Record<SpinnerSize, string> = {
  xs: 'w-4 h-4 border-2',
  sm: 'w-5 h-5 border-2',
  md: 'w-7 h-7 border-2',
  lg: 'w-8 h-8 border-2',
};

interface SpinnerProps {
  size?: SpinnerSize;
  className?: string;
}

export function Spinner({ size = 'md', className = '' }: SpinnerProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`${SPINNER_SIZES[size]} border-primary-600 border-t-transparent rounded-full animate-spin ${className}`}
    />
  );
}

interface PageLoaderProps {
  label?: string;
  size?: SpinnerSize;
  compact?: boolean;
  fullScreen?: boolean;
  className?: string;
}

export function PageLoader({
  label,
  size = 'md',
  compact = false,
  fullScreen = false,
  className = '',
}: PageLoaderProps) {
  if (fullScreen) {
    return (
      <div className={`min-h-screen bg-surface-100 flex items-center justify-center p-6 ${className}`}>
        <div className="flex items-center gap-3 bg-white border border-surface-200 px-5 py-3.5 rounded-lg shadow-xs text-sm text-surface-600">
          <Spinner size="xs" />
          {label && <span>{label}</span>}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col items-center justify-center gap-2.5 ${
        compact ? 'py-10' : 'py-16'
      } ${className}`}
    >
      <Spinner size={size} />
      {label && <p className="text-sm text-surface-500 font-medium">{label}</p>}
    </div>
  );
}
