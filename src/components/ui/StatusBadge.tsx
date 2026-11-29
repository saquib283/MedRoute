'use client';

import React from 'react';
import { CASE_STATUS_LABELS } from '@/lib/constants';

type BadgeVariant = 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

interface StatusBadgeProps {
  status: string;
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
}

const statusVariantMap: Record<string, BadgeVariant> = {
  // Case statuses (all 12 Prisma CaseStatus enum values)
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
  // Treatment plan statuses
  DRAFT: 'default',
  SENT_TO_PATIENT: 'info',
  ACCEPTED: 'success',
  REJECTED: 'danger',
  REVISED: 'warning',
  // Invoice statuses
  SENT: 'info',
  PARTIALLY_PAID: 'warning',
  PAID: 'success',
  APPROVED: 'info',
  PROCESSED: 'success',
  DISPUTED: 'danger',
  OVERDUE: 'danger',
  CANCELLED: 'default',
  REFUNDED: 'info',
  // FRRO Form C statuses
  PENDING_SUBMISSION: 'warning',
  SUBMITTED_TO_BOI: 'info',
  ACKNOWLEDGED: 'success',
  // Appointment statuses
  SCHEDULED: 'info',
  CONFIRMED: 'primary',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
  RESCHEDULED: 'warning',
  // Transfer/follow-up/pathway statuses
  MISSED: 'danger',
  ACTION_REQUIRED: 'warning',
  SUBMITTED: 'info',
  QUEUED: 'default',
  // Visa statuses
  REQUESTED: 'warning',
  GENERATED: 'info',
  EXPIRED: 'danger',
  // Accommodation & grievance
  PENDING: 'warning',
  BOOKED: 'info',
  CHECKED_IN: 'primary',
  CHECKED_OUT: 'success',
  OPEN: 'warning',
  IN_REVIEW: 'info',
  RESOLVED: 'success',
  ESCALATED: 'danger',
  // Generic
  ACTIVE: 'success',
  INACTIVE: 'default',
  NEW: 'info',
  CONTACTED: 'primary',
  CONVERTED: 'success',
  // Discharge
  STABLE: 'success',
  IMPROVED: 'success',
  CRITICAL: 'danger',
  UNCHANGED: 'warning',
};

const variantStyles: Record<BadgeVariant, string> = {
  default: 'bg-surface-100 text-surface-700 border-surface-200',
  primary: 'bg-primary-50 text-primary-800 border-primary-200',
  success: 'bg-success-50 text-success-800 border-success-200',
  warning: 'bg-warning-50 text-warning-800 border-warning-200',
  danger: 'bg-danger-50 text-danger-800 border-danger-200',
  info: 'bg-info-50 text-info-800 border-info-200',
};

const dotStyles: Record<BadgeVariant, string> = {
  default: 'bg-surface-500',
  primary: 'bg-primary-600',
  success: 'bg-success-600',
  warning: 'bg-warning-600',
  danger: 'bg-danger-600',
  info: 'bg-info-600',
};

function formatLabel(status: string): string {
  if (CASE_STATUS_LABELS[status]) return CASE_STATUS_LABELS[status];
  return status
    .replace(/_/g, ' ')
    .replace(/\b\w/g, l => l.toUpperCase())
    .replace('To Patient', 'to Patient');
}

export function StatusBadge({ status, label, size = 'sm', className = '' }: StatusBadgeProps) {
  const variant = statusVariantMap[status] || 'default';
  const displayLabel = label || formatLabel(status);
  const sizeClass = size === 'md' ? 'px-3 py-1 text-xs' : 'px-2.5 py-0.5 text-xs';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border font-medium ${sizeClass} ${variantStyles[variant]} ${className}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotStyles[variant]}`} aria-hidden="true" />
      {displayLabel}
    </span>
  );
}
