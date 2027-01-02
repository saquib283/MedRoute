'use client';

/**
 * Afzal Healthcare — Shared Client-Safe Leads CRM UI Types & Badges
 * Zero `@/lib/services/*` or Prisma runtime imports.
 */

import React from 'react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import {
  computeLeadSlaState,
  type LeadSlaState,
} from '@/lib/validation/leads-crm-schemas';

export interface ReferralPartnerOption {
  id: string;
  name: string;
  code: string;
  partnerType: string;
  country: string;
  isActive?: boolean;
  commissionPercent?: number | string;
}

export interface HospitalDirectoryItem {
  id: string;
  name: string;
  city: string;
  accreditation?: string | null;
}

export interface DoctorDirectoryItem {
  id: string;
  fullName: string;
  hospitalId: string;
  qualification?: string | null;
  specialisation?: { id: string; name: string } | null;
}

export interface CoordinatorOption {
  id: string;
  fullName: string;
  email: string;
}

export interface LeadActivityItem {
  id: string;
  leadId: string;
  actorId: string | null;
  activityType: string;
  summary: string;
  details?: Record<string, unknown> | null;
  dueAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  actor?: {
    id: string;
    fullName: string;
    role: string;
  } | null;
}

export interface DuplicateMatchItem {
  kind: 'LEAD' | 'PATIENT';
  id: string;
  referenceNo?: string;
  fullName: string;
  maskedEmail: string | null;
  maskedPhone: string | null;
  status: string;
  matchedBy: ('EMAIL' | 'PHONE')[];
  createdAt: string;
}

export interface LeadRecord {
  id: string;
  referenceNo: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  nationality: string;
  countryOfResidence: string | null;
  preferredLanguage: string | null;
  medicalCondition: string;
  specialtyInterest: string | null;
  urgencyLevel: string;
  hasDiagnosticReports: boolean;
  passportReady: boolean;
  preferredTravelWindow: string | null;
  estimatedBudgetUsd: number | string | null;
  preliminaryQuoteUsd: number | string | null;
  preliminaryQuoteNotes: string | null;
  targetHospitalId: string | null;
  targetDoctorId: string | null;
  status: string;
  source: string;
  leadScore: number;
  temperature: string;
  assignedManagerId: string | null;
  referralPartnerId: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  firstResponseDueAt: string;
  firstRespondedAt: string | null;
  lastContactedAt: string | null;
  nextFollowUpAt: string | null;
  lostReason: string | null;
  lostNotes: string | null;
  convertedPatientId: string | null;
  convertedCaseId: string | null;
  convertedAt: string | null;
  createdAt: string;
  updatedAt: string;
  assignedManager?: { id: string; fullName: string; email: string } | null;
  referralPartner?: ReferralPartnerOption | null;
  _count?: { activities: number };
  activities?: LeadActivityItem[];
  slaState?: LeadSlaState;
  scoreBreakdown?: string[];
  whatsappUrl?: string | null;
}

export interface LeadsKpiSummary {
  newUnclaimed: number;
  slaAttention: number;
  followUpsDue: number;
  hotCount: number;
  quoteSharedCount: number;
  convertedCount: number;
}

export function formatCurrencyUsd(
  value: number | string | null | undefined,
  intlTag: string = 'en-US'
): string {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return `$${num.toLocaleString(intlTag, { maximumFractionDigits: 0 })} USD`;
}

export function formatDateTimeShort(
  iso: string | null | undefined,
  locale: string = 'en'
): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const intlTag = LOCALE_META[normalizeLocale(locale)].intlTag;
  return dt.toLocaleString(intlTag, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function toDateTimeLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

export function LeadStatusBadge({ status }: { status: string }) {
  const t = useTranslations('clinical.crm');
  const variantMap: Record<string, 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info'> = {
    NEW: 'info',
    CONTACTED: 'primary',
    MEDICAL_RECORDS_REQUESTED: 'warning',
    CLINICAL_REVIEW: 'info',
    QUOTE_SHARED: 'primary',
    NURTURING: 'default',
    QUALIFIED: 'success',
    CONVERTED: 'success',
    LOST: 'danger',
  };

  const label = status in variantMap ? t(`statuses.${status}`) : status;

  return (
    <Badge variant={variantMap[status] || 'default'} dot>
      {label}
    </Badge>
  );
}

export function LeadTemperatureBadge({
  temperature,
  score,
  compact = false,
}: {
  temperature: string;
  score: number;
  compact?: boolean;
}) {
  const t = useTranslations('clinical.crm');
  const variantMap: Record<string, 'danger' | 'warning' | 'info' | 'default'> = {
    HOT: 'danger',
    WARM: 'warning',
    COLD: 'info',
  };
  const label =
    temperature === 'HOT' || temperature === 'WARM' || temperature === 'COLD'
      ? t(`temperatures.${temperature}`)
      : temperature;

  if (compact) {
    return (
      <span
        className="inline-flex shrink-0"
        title={t('badges.tempScore', { label, score })}
      >
        <Badge
          variant={variantMap[temperature] || 'default'}
          size="sm"
          dot
          className="tabular-nums font-semibold"
        >
          {score}/100
        </Badge>
      </span>
    );
  }

  return (
    <Badge variant={variantMap[temperature] || 'default'} className="tabular-nums">
      {t('badges.tempScore', { label, score })}
    </Badge>
  );
}

function formatDurationMinutes(totalMinutes: number): string {
  const abs = Math.max(1, Math.round(Math.abs(totalMinutes)));
  if (abs < 60) return `${abs}m`;
  const totalHours = Math.floor(abs / 60);
  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24);
    const remHours = totalHours % 24;
    return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  }
  const mins = abs % 60;
  return mins > 0 ? `${totalHours}h ${mins}m` : `${totalHours}h`;
}

export function LeadSlaBadge({
  firstResponseDueAt,
  firstRespondedAt,
  status,
  slaState,
  nowMs,
}: {
  firstResponseDueAt: string;
  firstRespondedAt?: string | null;
  status: string;
  slaState?: LeadSlaState;
  nowMs?: number | null;
}) {
  const t = useTranslations('clinical.crm.badges');

  if (status === 'CONVERTED' || status === 'LOST') {
    if (firstRespondedAt) {
      const state = computeLeadSlaState({ firstResponseDueAt, firstRespondedAt, status });
      return (
        <Badge variant={state === 'RESPONDED_ON_TIME' ? 'success' : 'default'} size="sm">
          {state === 'RESPONDED_ON_TIME' ? t('slaMet') : t('respondedLate')}
        </Badge>
      );
    }
    return (
      <Badge variant="default" size="sm">
        {t('closed')}
      </Badge>
    );
  }

  const effectiveState =
    nowMs !== null && nowMs !== undefined
      ? computeLeadSlaState({
          firstResponseDueAt,
          firstRespondedAt,
          status,
          now: new Date(nowMs),
        })
      : slaState || computeLeadSlaState({ firstResponseDueAt, firstRespondedAt, status });

  if (effectiveState === 'RESPONDED_ON_TIME') {
    return (
      <Badge variant="success" size="sm" dot>
        {t('respondedOnTime')}
      </Badge>
    );
  }
  if (effectiveState === 'RESPONDED_LATE') {
    return (
      <Badge variant="warning" size="sm" dot>
        {t('respondedLate')}
      </Badge>
    );
  }

  const dueMs = new Date(firstResponseDueAt).getTime();
  const diffLabel =
    nowMs !== null && nowMs !== undefined && Number.isFinite(dueMs)
      ? formatDurationMinutes((dueMs - nowMs) / 60_000)
      : null;

  if (effectiveState === 'BREACHED') {
    return (
      <Badge variant="danger" size="sm" dot className="tabular-nums">
        {diffLabel ? t('slaBreachedWithDiff', { diff: diffLabel }) : t('slaBreached')}
      </Badge>
    );
  }
  if (effectiveState === 'DUE_SOON') {
    return (
      <Badge variant="warning" size="sm" dot className="tabular-nums">
        {diffLabel ? t('slaDueIn', { diff: diffLabel }) : t('slaDueSoon')}
      </Badge>
    );
  }

  return (
    <Badge variant="info" size="sm" dot className="tabular-nums">
      {diffLabel ? t('slaTimeLeft', { diff: diffLabel }) : t('activeSla')}
    </Badge>
  );
}
