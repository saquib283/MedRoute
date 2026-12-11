'use client';

/**
 * Afzal Healthcare — Institutional Data Table Primitive
 * Provides consistent horizontal scroll containment, accessible headers,
 * tabular numeral support, and optional mobile card stacking.
 */

import React from 'react';

interface TableProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
  stackedOnMobile?: boolean;
  caption?: string;
}

export function Table({
  children,
  className = '',
  stackedOnMobile = true,
  caption,
  ...rest
}: TableProps) {
  return (
    <div
      className={`overflow-x-auto max-w-full ${
        stackedOnMobile ? 'invoice-table-region' : ''
      } ${className}`}
      {...rest}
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

interface TableRowProps extends React.HTMLAttributes<HTMLTableRowElement> {
  children: React.ReactNode;
  hover?: boolean;
}

export function TableRow({
  children,
  className = '',
  hover = true,
  onClick,
  ...rest
}: TableRowProps) {
  return (
    <tr
      onClick={onClick}
      className={`${hover ? 'hover:bg-surface-50 transition-colors' : ''} ${
        onClick ? 'cursor-pointer' : ''
      } ${className}`}
      {...rest}
    >
      {children}
    </tr>
  );
}

interface TableHeadProps extends Omit<React.ThHTMLAttributes<HTMLTableCellElement>, 'align'> {
  children?: React.ReactNode;
  align?: 'start' | 'end' | 'center';
}

export function TableHead({
  children,
  className = '',
  align = 'start',
  scope = 'col',
  ...rest
}: TableHeadProps) {
  const alignClass =
    align === 'end' ? 'text-end' : align === 'center' ? 'text-center' : 'text-start';
  return (
    <th scope={scope} className={`px-3.5 py-3 font-semibold align-middle ${alignClass} ${className}`} {...rest}>
      {children}
    </th>
  );
}

interface TableCellProps extends Omit<React.TdHTMLAttributes<HTMLTableCellElement>, 'align'> {
  children?: React.ReactNode;
  align?: 'start' | 'end' | 'center';
  numeric?: boolean;
  dataLabel?: string;
}

export function TableCell({
  children,
  className = '',
  align = 'start',
  numeric = false,
  dataLabel,
  ...rest
}: TableCellProps) {
  const alignClass =
    align === 'end' ? 'text-end' : align === 'center' ? 'text-center' : 'text-start';
  return (
    <td
      data-label={dataLabel}
      className={`px-3.5 py-3 text-surface-800 align-middle ${numeric ? 'tabular-nums' : ''} ${alignClass} ${className}`}
      {...rest}
    >
      {children}
    </td>
  );
}

export function TableFooter({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <tfoot className={`bg-surface-50 border-t border-surface-200 font-semibold text-surface-900 ${className}`}>
      {children}
    </tfoot>
  );
}
