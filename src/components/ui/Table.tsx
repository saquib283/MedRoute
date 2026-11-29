'use client';

/**
 * Afzal Healthcare — Institutional Data Table Primitive
 * Provides consistent horizontal scroll containment, accessible headers,
 * tabular numeral support, and optional mobile card stacking.
 */

import React from 'react';

interface TableProps {
  children: React.ReactNode;
  className?: string;
  stackedOnMobile?: boolean;
  caption?: string;
}

export function Table({
  children,
  className = '',
  stackedOnMobile = false,
  caption,
}: TableProps) {
  return (
    <div
      className={`overflow-x-auto max-w-full ${
        stackedOnMobile ? 'invoice-table-region' : ''
      } ${className}`}
    >
      <table className="w-full text-sm text-start border-collapse">
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}

export function TableHeader({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <thead
      className={`bg-surface-50 border-b border-surface-200 text-xs font-semibold uppercase tracking-wider text-surface-600 ${className}`}
    >
      {children}
    </thead>
  );
}

export function TableBody({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <tbody className={`divide-y divide-surface-200 bg-white ${className}`}>{children}</tbody>;
}

export function TableRow({
  children,
  className = '',
  hover = true,
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
  onClick?: () => void;
}) {
  return (
    <tr
      onClick={onClick}
      className={`${hover ? 'hover:bg-surface-50 transition-colors' : ''} ${
        onClick ? 'cursor-pointer' : ''
      } ${className}`}
    >
      {children}
    </tr>
  );
}

export function TableHead({
  children,
  className = '',
  align = 'start',
}: {
  children: React.ReactNode;
  className?: string;
  align?: 'start' | 'end' | 'center';
}) {
  const alignClass =
    align === 'end' ? 'text-end' : align === 'center' ? 'text-center' : 'text-start';
  return (
    <th scope="col" className={`px-4 py-3 font-semibold ${alignClass} ${className}`}>
      {children}
    </th>
  );
}

export function TableCell({
  children,
  className = '',
  align = 'start',
  numeric = false,
  dataLabel,
}: {
  children: React.ReactNode;
  className?: string;
  align?: 'start' | 'end' | 'center';
  numeric?: boolean;
  dataLabel?: string;
}) {
  const alignClass =
    align === 'end' ? 'text-end' : align === 'center' ? 'text-center' : 'text-start';
  return (
    <td
      data-label={dataLabel}
      className={`px-4 py-3 text-surface-800 ${numeric ? 'tabular-nums' : ''} ${alignClass} ${className}`}
    >
      {children}
    </td>
  );
}
