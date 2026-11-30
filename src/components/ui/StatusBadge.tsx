'use client';

import React from 'react';
import { CASE_STATUS_LABELS } from '@/lib/constants';
import { Badge, type BadgeVariant } from './Badge';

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

function formatLabel(status: string): string {
  if (CASE_STATUS_LABELS[status]) return CASE_STATUS_LABELS[status];
  return status
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (l) => l.toUpperCase())
    .replace('To Patient', 'to Patient');
}

export function StatusBadge({ status, label, size = 'sm', className = '' }: StatusBadgeProps) {
  const variant = statusVariantMap[status] || 'default';
  const displayLabel = label || formatLabel(status);

  return (
    <Badge variant={variant} size={size} dot className={className}>
      {displayLabel}
    </Badge>
  );
}
