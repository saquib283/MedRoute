'use client';

/**
 * Afzal Healthcare — Badge Component
 * Restrained rectangular status indicators (6px radius) with subtle semantic tints.
 */

import React from 'react';
import { useTranslations } from 'next-intl';
import { CASE_STATUS_LABELS } from '@/lib/constants';
import { localizeEnumLabel } from '@/lib/i18n/format';

export type BadgeVariant =
  | 'default'
  | 'primary'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info';

export interface BadgeProps {
  children: React.ReactNode;
  variant?: BadgeVariant;
  size?: 'sm' | 'md';
  dot?: boolean;
  className?: string;
}

const variantStyles: Record<BadgeVariant, string> = {
  default: 'bg-surface-100 text-surface-700 border-surface-200',
  primary: 'bg-primary-50 text-primary-800 border-primary-200',
  success: 'bg-success-50 text-success-800 border-success-200',
  warning: 'bg-warning-50 text-warning-800 border-warning-200',
  danger: 'bg-danger-50 text-danger-800 border-danger-200',
  info: 'bg-info-50 text-info-800 border-info-200',
};

const dotColors: Record<BadgeVariant, string> = {
  default: 'bg-surface-400',
  primary: 'bg-primary-600',
  success: 'bg-success-600',
  warning: 'bg-warning-500',
  danger: 'bg-danger-500',
  info: 'bg-info-500',
};

const sizeStyles: Record<string, string> = {
  sm: 'px-2 py-0.5 text-xs',
  md: 'px-2.5 py-0.5 text-xs',
};

export function Badge({
  children,
  variant = 'default',
  size = 'md',
  dot = false,
  className = '',
}: BadgeProps) {
  return (
    <span
      className={`
        inline-flex items-center gap-1.5
        font-medium rounded-md border
        ${variantStyles[variant]}
        ${sizeStyles[size]}
        ${className}
      `}
    >
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColors[variant]}`}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
}

export function CaseStatusBadge({ status }: { status: string }) {
  const tEnums = useTranslations('enums');
  const variantMap: Record<string, BadgeVariant> = {
    INQUIRY_RECEIVED: 'info',
    UNDER_REVIEW: 'warning',
    PRE_OP_CLEARANCE: 'info',
    PLAN_CONFIRMED: 'primary',
    IN_TREATMENT: 'warning',
    ICU_RECOVERY: 'danger',
    WARD_RECOVERY: 'warning',
    POST_TREATMENT: 'success',
    OUTPATIENT_RECUPERATION: 'info',
    FIT_TO_FLY_CLEARED: 'success',
    REMOTE_REHAB: 'primary',
    CLOSED: 'default',
  };

  const variant = variantMap[status] || 'default';
  const label = localizeEnumLabel(status, tEnums, 'status') || CASE_STATUS_LABELS[status] || status;

  return (
    <Badge variant={variant} dot>
      {label}
    </Badge>
  );
}

export function UrgencyBadge({ level }: { level: string }) {
  const tEnums = useTranslations('enums');
  const config: Record<string, { variant: BadgeVariant; fallback: string }> = {
    ROUTINE: { variant: 'default', fallback: 'Routine' },
    SEMI_URGENT: { variant: 'warning', fallback: 'Semi-Urgent' },
    URGENT: { variant: 'danger', fallback: 'Urgent' },
  };

  const { variant, fallback } = config[level] || {
    variant: 'default' as BadgeVariant,
    fallback: level,
  };
  const label = localizeEnumLabel(level, tEnums, 'label') || fallback;

  return (
    <Badge variant={variant} dot>
      {label}
    </Badge>
  );
}
