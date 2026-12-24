'use client';

/**
 * Afzal Healthcare — Coordinator & Admin Leads Pipeline Workspace
 * Defaults to zero-overflow Triage Table view (with optional Kanban Board toggle),
 * 6-metric SLA & KPI Bar, validated stage transitions, ConfirmDialog gates, and Admin CSV Export.
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select, type SelectOption } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { MVT_SPECIALTY_OPTIONS } from '@/lib/constants';
import {
  LEAD_SOURCES,
  LEAD_STATUSES,
  LEAD_TEMPERATURES,
  validateLeadStatusTransition,
} from '@/lib/validation/leads-crm-schemas';
import {
  LeadSlaBadge,
  LeadStatusBadge,
  LeadTemperatureBadge,
  formatCurrencyUsd,
  formatDateTimeShort,
  type CoordinatorOption,
  type LeadRecord,
  type LeadsKpiSummary,
  type ReferralPartnerOption,
} from './crm-helpers';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Flame,
  Kanban,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Table2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';

export interface LeadsPipelineWorkspaceProps {
  role: 'MANAGER' | 'ADMIN';
}

type PendingPipelineConfirm =
  | { kind: 'CLAIM_SINGLE'; lead: LeadRecord }
  | { kind: 'STAGE_MOVE'; lead: LeadRecord; nextStatus: string }
  | { kind: 'BULK_CLAIM'; selectedCount: number; eligibleCount: number }
  | {
      kind: 'BULK_STAGE';
      selectedCount: number;
      eligibleIds: string[];
      blockedCount: number;
      targetStage: string;
    };

const DEFAULT_KPIS: LeadsKpiSummary = {
  newUnclaimed: 0,
  slaAttention: 0,
  followUpsDue: 0,
  hotCount: 0,
  quoteSharedCount: 0,
  convertedCount: 0,
};

const GUARDRAIL_MSG_TO_KEY: Record<string, string> = {
  'Converted leads cannot be moved back into the pre-conversion pipeline.':
    'guardrails.convertedLocked',
  'Leads can only transition to CONVERTED through the Patient & Case conversion workflow.':
    'guardrails.onlyViaConversion',
  'A valid lostReason is required when marking a lead as LOST.':
    'guardrails.lostReasonRequired',
  'Provide a preliminary quote estimate (USD) or target hospital before marking QUOTE_SHARED.':
    'guardrails.quoteOrHospitalRequired',
};

const KNOWN_CRM_LANGUAGES = new Set([
  'English',
  'Uzbek',
  'Russian',
  'Arabic',
  'French',
  'Hindi',
  'Urdu',
  'Bengali',
  'Swahili',
  'Somali',
  'Amharic',
  'Portuguese',
  'Spanish',
]);

export function LeadsPipelineWorkspace({ role }: LeadsPipelineWorkspaceProps) {
  const locale = useLocale();
  const intlTag = LOCALE_META[normalizeLocale(locale)].intlTag;
  const t = useTranslations('clinical.crm');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const basePath = role === 'ADMIN' ? '/admin/leads' : '/manager/leads';

  const getStatusLabel = useCallback(
    (s: string) =>
      (LEAD_STATUSES as readonly string[]).includes(s)
        ? t(`statuses.${s}`)
        : localizeEnumLabel(s, tEnums, 'status'),
    [t, tEnums]
  );

  const getSourceLabel = useCallback(
    (s: string) =>
      (LEAD_SOURCES as readonly string[]).includes(s)
        ? t(`sources.${s}`)
        : localizeEnumLabel(s, tEnums, 'label'),
    [t, tEnums]
  );

  const getSpecialtyLabel = useCallback(
    (s: string) =>
      MVT_SPECIALTY_OPTIONS.some((o) => o.value === s)
        ? t(`specialties.${s}`)
        : localizeEnumLabel(s, tEnums, 'label'),
    [t, tEnums]
  );

  const getLanguageLabel = useCallback(
    (lang: string) => (KNOWN_CRM_LANGUAGES.has(lang) ? t(`languages.${lang}`) : lang),
    [t]
  );

  const translateGuardrailReason = useCallback(
    (reason: string) => {
      const key = GUARDRAIL_MSG_TO_KEY[reason];
      return key ? t(key) : reason;
    },
    [t]
  );

  const [viewMode, setViewMode] = useState<'KANBAN' | 'TABLE'>('TABLE');
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [kpis, setKpis] = useState<LeadsKpiSummary>(DEFAULT_KPIS);
  const [meta, setMeta] = useState({ page: 1, limit: 25, total: 0 });
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [movingStageId, setMovingStageId] = useState<string | null>(null);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkTargetStage, setBulkTargetStage] = useState('CONTACTED');

  // Filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [temperatureFilter, setTemperatureFilter] = useState('');
  const [slaFilter, setSlaFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState('');
  const [partnerFilter, setPartnerFilter] = useState('');
  const [assignedFilter, setAssignedFilter] = useState('');
  const [followUpsDueOnly, setFollowUpsDueOnly] = useState(false);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const moreFiltersContainerRef = useRef<HTMLDivElement>(null);
  const moreFiltersButtonRef = useRef<HTMLButtonElement>(null);
  const moreFiltersPopoverId = useId();

  const fetchSeqRef = useRef(0);

  // Supporting metadata
  const [partners, setPartners] = useState<ReferralPartnerOption[]>([]);
  const [coordinators, setCoordinators] = useState<CoordinatorOption[]>([]);

  // Confirmation gate state
  const [pendingConfirm, setPendingConfirm] = useState<PendingPipelineConfirm | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchLeads = useCallback(
    async (page = 1) => {
      const seq = ++fetchSeqRef.current;
      setLoading(true);
      try {
        const limit = viewMode === 'KANBAN' ? 100 : 25;
        const params = new URLSearchParams({
          page: String(page),
          limit: String(limit),
        });
        if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
        if (statusFilter) params.set('status', statusFilter);
        if (temperatureFilter) params.set('temperature', temperatureFilter);
        if (slaFilter) params.set('slaState', slaFilter);
        if (sourceFilter) params.set('source', sourceFilter);
        if (specialtyFilter) params.set('specialtyInterest', specialtyFilter);
        if (partnerFilter) params.set('referralPartnerId', partnerFilter);
        if (assignedFilter) params.set('assignedManagerId', assignedFilter);
        if (followUpsDueOnly) params.set('followUpsDue', 'true');

        const res = await fetch(`/api/v1/leads?${params.toString()}`);
        const json = await res.json();
        if (seq !== fetchSeqRef.current) return;
        if (!res.ok || !json.success) {
          toast.error(translateApiError(json?.error ?? json, tErrors, t('pipeline.loadFailed')));
          return;
        }
        setLeads(json.data?.leads || []);
        setSelectedLeadIds([]);
        setKpis(json.data?.kpis || DEFAULT_KPIS);
        setMeta(json.meta || { page, limit, total: 0 });
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        toast.error(translateApiError(err, tErrors, t('pipeline.loadNetError')));
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [
      viewMode,
      debouncedSearch,
      statusFilter,
      temperatureFilter,
      slaFilter,
      sourceFilter,
      specialtyFilter,
      partnerFilter,
      assignedFilter,
      followUpsDueOnly,
      t,
      tErrors,
    ]
  );

  const fetchReferenceData = useCallback(async () => {
    try {
      const partnerRes = await fetch('/api/v1/referral-partners');
      if (partnerRes.ok) {
        const partnerJson = await partnerRes.json();
        if (partnerJson.success) {
          setPartners(partnerJson.data?.partners || []);
        }
      }
      if (role === 'ADMIN') {
        const mgrRes = await fetch('/api/v1/admin/users?role=MANAGER&limit=100');
        if (mgrRes.ok) {
          const mgrJson = await mgrRes.json();
          if (mgrJson.success) {
            setCoordinators(
              (mgrJson.data?.users || []).map((u: { id: string; fullName: string; email: string }) => ({
                id: u.id,
                fullName: u.fullName,
                email: u.email,
              }))
            );
          }
        }
      }
    } catch {
      // Non-fatal metadata load failure
    }
  }, [role]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchLeads(1);
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchLeads]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchReferenceData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchReferenceData]);

  useEffect(() => {
    const initTimer = setTimeout(() => setNowMs(Date.now()), 0);
    const interval = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, []);

  const leadsByStatus = useMemo(() => {
    const grouped: Record<string, LeadRecord[]> = {};
    for (const s of LEAD_STATUSES) {
      grouped[s] = [];
    }
    for (const lead of leads) {
      if (grouped[lead.status]) {
        grouped[lead.status].push(lead);
      }
    }
    return grouped;
  }, [leads]);

  const activeSecondaryFilterCount = [
    sourceFilter,
    specialtyFilter,
    partnerFilter,
    temperatureFilter,
  ].filter(Boolean).length;

  const hasActiveFilters = Boolean(
    search.trim() ||
      statusFilter ||
      temperatureFilter ||
      slaFilter ||
      sourceFilter ||
      specialtyFilter ||
      partnerFilter ||
      assignedFilter ||
      followUpsDueOnly
  );

  const clearSecondaryFilters = () => {
    setSourceFilter('');
    setSpecialtyFilter('');
    setPartnerFilter('');
    setTemperatureFilter('');
  };

  const clearAllFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setStatusFilter('');
    setTemperatureFilter('');
    setSlaFilter('');
    setSourceFilter('');
    setSpecialtyFilter('');
    setPartnerFilter('');
    setAssignedFilter('');
    setFollowUpsDueOnly(false);
  };

  useEffect(() => {
    if (!moreFiltersOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        moreFiltersContainerRef.current &&
        !moreFiltersContainerRef.current.contains(event.target as Node)
      ) {
        setMoreFiltersOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMoreFiltersOpen(false);
        moreFiltersButtonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreFiltersOpen]);

  const validateLeadTransitionForRecord = useCallback((lead: LeadRecord, nextStatus: string) => {
    const rawQuote = lead.preliminaryQuoteUsd;
    const parsedQuote =
      rawQuote !== null && rawQuote !== undefined && rawQuote !== '' ? Number(rawQuote) : null;
    return validateLeadStatusTransition({
      currentStatus: lead.status,
      nextStatus,
      lostReason: lead.lostReason,
      preliminaryQuoteUsd:
        parsedQuote !== null && Number.isFinite(parsedQuote) ? parsedQuote : null,
      targetHospitalId: lead.targetHospitalId,
    });
  }, []);

  const requestClaimLead = (lead: LeadRecord) => {
    setPendingConfirm({ kind: 'CLAIM_SINGLE', lead });
  };

  const executeClaimLead = async (leadId: string) => {
    setClaimingId(leadId);
    try {
      const res = await fetch(`/api/v1/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CLAIM' }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json?.error ?? json, tErrors, t('pipeline.claimFailed')));
        return;
      }
      toast.success(t('pipeline.claimSuccessToast'), t('pipeline.claimSuccessTitle'));
      await fetchLeads(meta.page);
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('pipeline.claimNetError')));
    } finally {
      setClaimingId(null);
      setPendingConfirm(null);
    }
  };

  const executeQuickStageMove = async (leadId: string, nextStatus: string) => {
    setMovingStageId(leadId);
    try {
      const res = await fetch(`/api/v1/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json?.error ?? json, tErrors, t('pipeline.stageMoveFailed')));
        return;
      }
      toast.success(
        t('pipeline.stageMoveSuccess', { stage: getStatusLabel(nextStatus) }),
        t('pipeline.stageMoveTitle')
      );
      await fetchLeads(meta.page);
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('pipeline.stageMoveNetError')));
    } finally {
      setMovingStageId(null);
      setPendingConfirm(null);
    }
  };

  const handleQuickStageMove = (lead: LeadRecord, nextStatus: string) => {
    if (!nextStatus || nextStatus === lead.status) return;
    const check = validateLeadTransitionForRecord(lead, nextStatus);
    if (!check.allowed) {
      toast.error(translateGuardrailReason(check.reason), t('dossier.stageGuardrailTitle'));
      return;
    }
    setPendingConfirm({ kind: 'STAGE_MOVE', lead, nextStatus });
  };

  const toggleSelectLead = (leadId: string) => {
    setSelectedLeadIds((prev) =>
      prev.includes(leadId) ? prev.filter((id) => id !== leadId) : [...prev, leadId]
    );
  };

  const selectableLeads = useMemo(
    () => leads.filter((l) => l.status !== 'CONVERTED'),
    [leads]
  );

  const toggleSelectAllVisible = () => {
    if (selectableLeads.length === 0) return;
    if (selectedLeadIds.length === selectableLeads.length) {
      setSelectedLeadIds([]);
    } else {
      setSelectedLeadIds(selectableLeads.map((l) => l.id));
    }
  };

  const executeBulkClaim = async () => {
    const targets = leads.filter(
      (l) =>
        selectedLeadIds.includes(l.id) &&
        !l.assignedManagerId &&
        l.status !== 'CONVERTED' &&
        l.status !== 'LOST'
    );
    if (targets.length === 0) {
      toast.info(t('pipeline.bulkNoUnclaimed'));
      setPendingConfirm(null);
      return;
    }
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(
        targets.map(async (lead) => {
          const res = await fetch(`/api/v1/leads/${lead.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'CLAIM' }),
          });
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json?.error?.message || 'Claim failed');
        })
      );
      const okCount = results.filter((r) => r.status === 'fulfilled').length;
      const failCount = results.length - okCount;
      if (okCount > 0) {
        const skippedText =
          failCount > 0 ? t('pipeline.bulkClaimSkipped', { count: failCount }) : '';
        toast.success(
          t(okCount === 1 ? 'pipeline.bulkClaimSuccessOne' : 'pipeline.bulkClaimSuccessMany', {
            ok: okCount,
            skipped: skippedText,
          }),
          t('pipeline.bulkClaimTitle')
        );
      } else {
        toast.error(t('pipeline.bulkClaimError'));
      }
      setSelectedLeadIds([]);
      await fetchLeads(meta.page);
    } finally {
      setBulkBusy(false);
      setPendingConfirm(null);
    }
  };

  const handleBulkClaim = () => {
    const targets = leads.filter(
      (l) =>
        selectedLeadIds.includes(l.id) &&
        !l.assignedManagerId &&
        l.status !== 'CONVERTED' &&
        l.status !== 'LOST'
    );
    if (targets.length === 0) {
      toast.info(t('pipeline.bulkNoUnclaimed'));
      return;
    }
    setPendingConfirm({
      kind: 'BULK_CLAIM',
      selectedCount: selectedLeadIds.length,
      eligibleCount: targets.length,
    });
  };

  const executeBulkStageMove = async (
    eligibleIds: string[],
    preBlockedCount: number,
    targetStage: string
  ) => {
    const targets = leads.filter((l) => eligibleIds.includes(l.id));
    if (targets.length === 0) {
      toast.error(t('pipeline.bulkStageBlocked'), t('dossier.stageGuardrailTitle'));
      setPendingConfirm(null);
      return;
    }
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(
        targets.map(async (lead) => {
          const res = await fetch(`/api/v1/leads/${lead.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: targetStage }),
          });
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json?.error?.message || 'Update failed');
        })
      );
      const okCount = results.filter((r) => r.status === 'fulfilled').length;
      const failCount = results.length - okCount + preBlockedCount;
      if (okCount > 0 && failCount === 0) {
        const targetStageLabel = getStatusLabel(targetStage);
        toast.success(
          okCount === 1
            ? t('pipeline.bulkStageSuccessOne', { stage: targetStageLabel })
            : t('pipeline.bulkStageSuccessMany', { count: okCount, stage: targetStageLabel }),
          t('pipeline.bulkStageTitle')
        );
      } else if (okCount > 0) {
        toast.warning(
          t('pipeline.bulkStagePartial', { ok: okCount, fail: failCount }),
          t('pipeline.bulkStagePartialTitle')
        );
      } else {
        toast.error(t('pipeline.bulkStageBlocked'), t('dossier.stageGuardrailTitle'));
      }
      setSelectedLeadIds([]);
      await fetchLeads(meta.page);
    } finally {
      setBulkBusy(false);
      setPendingConfirm(null);
    }
  };

  const handleBulkStageMove = () => {
    const candidates = leads.filter(
      (l) =>
        selectedLeadIds.includes(l.id) &&
        l.status !== 'CONVERTED' &&
        l.status !== bulkTargetStage
    );
    if (candidates.length === 0) {
      toast.info(t('pipeline.bulkAlreadyStage'));
      return;
    }

    const eligibleIds: string[] = [];
    let firstBlockedReason: string | null = null;
    for (const lead of candidates) {
      const check = validateLeadTransitionForRecord(lead, bulkTargetStage);
      if (check.allowed) {
        eligibleIds.push(lead.id);
      } else if (!firstBlockedReason) {
        firstBlockedReason = translateGuardrailReason(check.reason);
      }
    }

    if (eligibleIds.length === 0) {
      toast.error(
        firstBlockedReason || t('pipeline.bulkStageBlocked'),
        t('dossier.stageGuardrailTitle')
      );
      return;
    }

    setPendingConfirm({
      kind: 'BULK_STAGE',
      selectedCount: selectedLeadIds.length,
      eligibleIds,
      blockedCount: candidates.length - eligibleIds.length,
      targetStage: bulkTargetStage,
    });
  };

  const handleAdminExportCsv = () => {
    const params = new URLSearchParams();
    if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
    if (statusFilter) params.set('status', statusFilter);
    if (sourceFilter) params.set('source', sourceFilter);
    if (temperatureFilter) params.set('temperature', temperatureFilter);
    if (slaFilter) params.set('slaState', slaFilter);
    if (specialtyFilter) params.set('specialtyInterest', specialtyFilter);
    if (partnerFilter) params.set('referralPartnerId', partnerFilter);
    if (assignedFilter) params.set('assignedManagerId', assignedFilter);
    const qs = params.toString();
    window.open(`/api/v1/admin/export/leads${qs ? `?${qs}` : ''}`, '_blank');
    toast.success(t('pipeline.exportStartedToast'));
  };

  const statusFilterOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('pipeline.allStages') },
      ...LEAD_STATUSES.map((s) => ({ value: s, label: getStatusLabel(s) })),
    ],
    [t, getStatusLabel]
  );

  const temperatureOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('pipeline.allTemperatures') },
      ...LEAD_TEMPERATURES.map((temp) => ({
        value: temp,
        label: t(`temperatures.${temp}`),
      })),
    ],
    [t]
  );

  const slaOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('pipeline.allSlaStates') },
      { value: 'ATTENTION', label: t('pipeline.slaAttention') },
      { value: 'BREACHED', label: t('pipeline.slaBreachedOnly') },
      { value: 'DUE_SOON', label: t('pipeline.slaDue15m') },
    ],
    [t]
  );

  const sourceOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('pipeline.allSources') },
      ...LEAD_SOURCES.map((s) => ({ value: s, label: getSourceLabel(s) })),
    ],
    [t, getSourceLabel]
  );

  const specialtyOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('pipeline.allSpecialties') },
      ...MVT_SPECIALTY_OPTIONS.map((opt) => ({
        value: opt.value,
        label: t(`specialties.${opt.value}`),
      })),
    ],
    [t]
  );

  const partnerOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('pipeline.allPartners') },
      ...partners.map((p) => ({
        value: p.id,
        label: `${p.name} (${p.code})`,
        description: p.country,
      })),
    ],
    [partners, t]
  );

  const coordinatorFilterOptions: SelectOption[] = useMemo(
    () => [
      {
        value: '',
        label: role === 'ADMIN' ? t('pipeline.allCoordinators') : t('pipeline.allAssignedPool'),
      },
      { value: 'UNASSIGNED', label: t('pipeline.unclaimedPoolOnly') },
      ...coordinators.map((c) => ({
        value: c.id,
        label: c.fullName,
        description: c.email,
      })),
    ],
    [coordinators, role, t]
  );

  const totalPages = Math.max(1, Math.ceil((meta.total || 0) / (meta.limit || 25)));

  return (
    <div className="space-y-5">
      {/* ─── Header ─────────────────────────────────────────────────── */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">
            {t('pipeline.title')}
          </h1>
          <p className="text-sm text-surface-500 mt-1">
            {role === 'ADMIN' ? t('pipeline.subtitleAdmin') : t('pipeline.subtitleManager')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void fetchLeads(meta.page)}
            aria-label={t('pipeline.refreshBtn')}
            title={t('pipeline.refreshBtn')}
            className="inline-flex items-center justify-center w-11 h-11 rounded-md bg-white hover:bg-surface-100 text-surface-600 hover:text-surface-900 border border-surface-300 transition-colors"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
          </button>

          {role === 'ADMIN' && (
            <>
              <Link
                href="/admin/leads/import"
                className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-300 hover:border-surface-400 text-[13px] font-medium transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                <span>{t('pipeline.importCsvBtn')}</span>
              </Link>
              <Button type="button" variant="secondary" size="sm" onClick={handleAdminExportCsv}>
                <Download className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                <span>{t('pipeline.exportCsvBtn')}</span>
              </Button>
            </>
          )}

          <Link
            href={`${basePath}/create`}
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white border border-primary-700/20 text-[13px] font-medium shadow-2xs transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t('pipeline.logInquiryBtn')}</span>
          </Link>
        </div>
      </div>

      {/* ─── Unified Hairline KPI & SLA Filter Strip ────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden shadow-2xs">
        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setStatusFilter('NEW');
            setAssignedFilter('UNASSIGNED');
          }}
          className={`text-start px-4 py-3.5 min-h-11 transition-colors cursor-pointer ${
            statusFilter === 'NEW' && assignedFilter === 'UNASSIGNED'
              ? 'bg-primary-50/70 shadow-[inset_0_-2px_0_var(--color-primary-600)]'
              : 'bg-white hover:bg-surface-50'
          }`}
        >
          <p className="text-xs font-medium text-surface-500 truncate">
            {t('pipeline.kpiNewUnclaimed')}
          </p>
          <p className="text-xl font-semibold text-surface-900 mt-1 tabular-nums leading-none">
            {kpis.newUnclaimed}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setSlaFilter('ATTENTION');
          }}
          className={`text-start px-4 py-3.5 min-h-11 transition-colors cursor-pointer ${
            slaFilter === 'ATTENTION'
              ? 'bg-danger-50/70 shadow-[inset_0_-2px_0_var(--color-danger-600)]'
              : kpis.slaAttention > 0
              ? 'bg-danger-50/25 hover:bg-danger-50/50'
              : 'bg-white hover:bg-surface-50'
          }`}
        >
          <p className="text-xs font-medium text-danger-700 flex items-center gap-1.5 min-w-0">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('pipeline.kpiSlaAttention')}</span>
          </p>
          <p className="text-xl font-semibold text-danger-700 mt-1 tabular-nums leading-none">
            {kpis.slaAttention}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setFollowUpsDueOnly(true);
          }}
          className={`text-start px-4 py-3.5 min-h-11 transition-colors cursor-pointer ${
            followUpsDueOnly
              ? 'bg-warning-50/70 shadow-[inset_0_-2px_0_var(--color-warning-600)]'
              : 'bg-white hover:bg-surface-50'
          }`}
        >
          <p className="text-xs font-medium text-surface-500 flex items-center gap-1.5 min-w-0">
            <Clock className="w-3.5 h-3.5 text-warning-600 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('pipeline.kpiFollowUpsDue')}</span>
          </p>
          <p className="text-xl font-semibold text-surface-900 mt-1 tabular-nums leading-none">
            {kpis.followUpsDue}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setTemperatureFilter('HOT');
          }}
          className={`text-start px-4 py-3.5 min-h-11 transition-colors cursor-pointer ${
            temperatureFilter === 'HOT'
              ? 'bg-danger-50/60 shadow-[inset_0_-2px_0_var(--color-danger-500)]'
              : 'bg-white hover:bg-surface-50'
          }`}
        >
          <p className="text-xs font-medium text-surface-500 flex items-center gap-1.5 min-w-0">
            <Flame className="w-3.5 h-3.5 text-danger-600 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('pipeline.kpiHot')}</span>
          </p>
          <p className="text-xl font-semibold text-surface-900 mt-1 tabular-nums leading-none">
            {kpis.hotCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setStatusFilter('QUOTE_SHARED');
          }}
          className={`text-start px-4 py-3.5 min-h-11 transition-colors cursor-pointer ${
            statusFilter === 'QUOTE_SHARED'
              ? 'bg-primary-50/70 shadow-[inset_0_-2px_0_var(--color-primary-600)]'
              : 'bg-white hover:bg-surface-50'
          }`}
        >
          <p className="text-xs font-medium text-surface-500 truncate">
            {t('pipeline.kpiQuoteShared')}
          </p>
          <p className="text-xl font-semibold text-surface-900 mt-1 tabular-nums leading-none">
            {kpis.quoteSharedCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setStatusFilter('CONVERTED');
          }}
          className={`text-start px-4 py-3.5 min-h-11 transition-colors cursor-pointer ${
            statusFilter === 'CONVERTED'
              ? 'bg-success-50/70 shadow-[inset_0_-2px_0_var(--color-success-600)]'
              : 'bg-white hover:bg-surface-50'
          }`}
        >
          <p className="text-xs font-medium text-surface-500 flex items-center gap-1.5 min-w-0">
            <CheckCircle2 className="w-3.5 h-3.5 text-success-600 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('pipeline.kpiConverted')}</span>
          </p>
          <p className="text-xl font-semibold text-success-700 mt-1 tabular-nums leading-none">
            {kpis.convertedCount}
          </p>
        </button>
      </div>

      {/* ─── Unified Sheet: Filter Toolbar + Table / Kanban ─────────── */}
      <div className="bg-white border border-surface-200 rounded-lg shadow-2xs">
        <div className="px-4 py-3 border-b border-surface-200 space-y-2.5 bg-white rounded-t-lg">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                className="w-4 h-4 text-surface-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label={t('pipeline.searchAria')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('pipeline.searchPlaceholder')}
                className="w-full min-h-11 ps-9 pe-3 py-2 text-sm bg-surface-50/60 focus:bg-white border border-surface-300 hover:border-surface-400 focus:border-primary-600 rounded-md text-surface-900 placeholder:text-surface-500 transition-colors"
              />
            </div>

            <div className="w-full sm:w-40">
              <Select
                ariaLabel={t('pipeline.stageFilterAria')}
                value={statusFilter}
                onChange={setStatusFilter}
                options={statusFilterOptions}
                placeholder={t('pipeline.allStages')}
              />
            </div>
            <div className="w-full sm:w-40">
              <Select
                ariaLabel={t('pipeline.slaFilterAria')}
                value={slaFilter}
                onChange={setSlaFilter}
                options={slaOptions}
                placeholder={t('pipeline.allSlaStates')}
              />
            </div>
            <div className="w-full sm:w-44">
              <Select
                ariaLabel={t('pipeline.ownerFilterAria')}
                value={assignedFilter}
                onChange={setAssignedFilter}
                options={coordinatorFilterOptions}
                searchable={role === 'ADMIN'}
                placeholder={t('pipeline.ownerPlaceholder')}
              />
            </div>

            <div className="relative w-full sm:w-auto" ref={moreFiltersContainerRef}>
              <button
                ref={moreFiltersButtonRef}
                type="button"
                aria-expanded={moreFiltersOpen}
                aria-controls={moreFiltersPopoverId}
                onClick={() => setMoreFiltersOpen((prev) => !prev)}
                className={`w-full sm:w-auto inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-11 px-3 rounded-md border text-[13px] font-medium transition-colors whitespace-nowrap ${
                  moreFiltersOpen || activeSecondaryFilterCount > 0
                    ? 'bg-primary-50 border-primary-300 text-primary-800'
                    : 'bg-white border-surface-300 text-surface-700 hover:bg-surface-50 hover:border-surface-400'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('pipeline.moreFiltersBtn')}</span>
                {activeSecondaryFilterCount > 0 && (
                  <span className="px-1.5 py-px rounded-full bg-primary-600 text-white text-xs font-semibold tabular-nums leading-4">
                    {activeSecondaryFilterCount}
                  </span>
                )}
              </button>

              {moreFiltersOpen && (
                <div
                  id={moreFiltersPopoverId}
                  role="region"
                  aria-label={t('pipeline.moreFiltersAria')}
                  className="absolute start-0 sm:start-auto sm:end-0 top-full mt-2 w-[min(22rem,calc(100vw-2rem))] z-30 rounded-lg border border-surface-200 bg-white p-4 shadow-md space-y-3.5"
                >
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-surface-200">
                    <div>
                      <h3 className="text-sm font-semibold text-surface-900">
                        {t('pipeline.moreFiltersBtn')}
                      </h3>
                      <p className="text-xs text-surface-500">
                        {t('pipeline.moreFiltersDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={t('pipeline.closeFiltersAria')}
                      onClick={() => {
                        setMoreFiltersOpen(false);
                        moreFiltersButtonRef.current?.focus();
                      }}
                      className="w-11 h-11 -me-2 inline-flex items-center justify-center rounded-md text-surface-500 hover:text-surface-900 hover:bg-surface-100 transition-colors shrink-0"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    <Select
                      label={t('pipeline.sourceLabel')}
                      value={sourceFilter}
                      onChange={setSourceFilter}
                      options={sourceOptions}
                    />
                    <Select
                      label={t('pipeline.specialtyLabel')}
                      value={specialtyFilter}
                      onChange={setSpecialtyFilter}
                      options={specialtyOptions}
                    />
                    <Select
                      label={t('pipeline.partnerLabel')}
                      value={partnerFilter}
                      onChange={setPartnerFilter}
                      options={partnerOptions}
                      searchable
                    />
                    <Select
                      label={t('pipeline.temperatureLabel')}
                      value={temperatureFilter}
                      onChange={setTemperatureFilter}
                      options={temperatureOptions}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-surface-200">
                    <button
                      type="button"
                      onClick={clearSecondaryFilters}
                      disabled={activeSecondaryFilterCount === 0}
                      className="min-h-11 px-2.5 rounded-md text-xs font-medium text-primary-700 hover:text-primary-800 hover:bg-primary-50 disabled:text-surface-400 disabled:hover:bg-transparent transition-colors"
                    >
                      {t('pipeline.clearSecondaryFilters')}
                    </button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setMoreFiltersOpen(false);
                        moreFiltersButtonRef.current?.focus();
                      }}
                    >
                      {t('pipeline.doneBtn')}
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="inline-flex p-0.5 rounded-md bg-surface-100 border border-surface-200 shrink-0 ms-auto">
              <button
                type="button"
                aria-pressed={viewMode === 'TABLE'}
                onClick={() => setViewMode('TABLE')}
                className={`min-h-11 lg:min-h-9 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  viewMode === 'TABLE'
                    ? 'bg-white text-surface-900 shadow-2xs'
                    : 'text-surface-600 hover:text-surface-900'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('pipeline.tableViewBtn')}</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'KANBAN'}
                onClick={() => setViewMode('KANBAN')}
                className={`min-h-11 lg:min-h-9 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  viewMode === 'KANBAN'
                    ? 'bg-white text-surface-900 shadow-2xs'
                    : 'text-surface-600 hover:text-surface-900'
                }`}
              >
                <Kanban className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('pipeline.kanbanViewBtn')}</span>
              </button>
            </div>
          </div>

          {selectedLeadIds.length > 0 && (
            <div className="px-3 py-2 rounded-md bg-primary-50/70 border border-primary-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold text-primary-900 tabular-nums">
                {selectedLeadIds.length === 1
                  ? t('pipeline.selectedOne')
                  : t('pipeline.selectedMany', { count: selectedLeadIds.length })}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  isLoading={bulkBusy}
                  onClick={handleBulkClaim}
                >
                  <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('pipeline.claimSelectedBtn')}</span>
                </Button>
                <div className="flex items-center gap-1.5">
                  <Select
                    ariaLabel={t('pipeline.bulkStageAria')}
                    value={bulkTargetStage}
                    onChange={(val) => setBulkTargetStage(val)}
                    disabled={bulkBusy}
                    className="min-w-[165px]"
                    options={LEAD_STATUSES.filter((s) => s !== 'CONVERTED' && s !== 'LOST').map((st) => ({
                      value: st,
                      label: getStatusLabel(st),
                    }))}
                  />
                  <Button
                    type="button"
                    size="sm"
                    isLoading={bulkBusy}
                    onClick={handleBulkStageMove}
                  >
                    {t('pipeline.applyStageBtn')}
                  </Button>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={bulkBusy}
                  onClick={() => setSelectedLeadIds([])}
                >
                  {t('pipeline.clearBtn')}
                </Button>
              </div>
            </div>
          )}

          {hasActiveFilters && (
            <div className="flex items-center justify-between text-xs text-surface-600 pt-0.5">
              <span className="tabular-nums">
                {t(meta.total === 1 ? 'pipeline.showingOfTotalOne' : 'pipeline.showingOfTotalMany', {
                  count: leads.length,
                  total: meta.total,
                })}
              </span>
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-primary-700 hover:text-primary-800 font-medium min-h-11 px-3 rounded-md hover:bg-primary-50/70 transition-colors"
              >
                {t('pipeline.clearAllFilters')}
              </button>
            </div>
          )}
        </div>

        {/* ─── Pipeline Content ───────────────────────────────────────── */}
        {loading ? (
          <div className="py-16 text-center">
            <div className="inline-flex items-center gap-2.5 text-xs text-surface-500">
              <div
                role="status"
                className="w-4 h-4 border-2 border-primary-600 border-t-transparent rounded-full animate-spin"
              >
                <span className="sr-only">{t('pipeline.loading')}</span>
              </div>
              <span>{t('pipeline.loading')}</span>
            </div>
          </div>
        ) : viewMode === 'KANBAN' ? (
          <div className="p-4 space-y-3 min-w-0 bg-surface-50/50">
          {meta.total > leads.length && (
            <div className="p-3 rounded-md bg-info-50 border border-info-200 text-xs text-info-900 flex flex-wrap items-center justify-between gap-2">
              <span className="tabular-nums">
                {t('pipeline.kanbanOverflowBanner', {
                  count: leads.length,
                  total: meta.total,
                })}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setViewMode('TABLE')}
              >
                {t('pipeline.switchToTableBtn')}
              </Button>
            </div>
          )}

          <div className="w-full max-w-full overflow-x-auto pb-4 edge-fade-scroller">
            <div className="flex gap-4 items-start snap-x min-w-max">
              {LEAD_STATUSES.map((colStatus) => {
                const columnLeads = leadsByStatus[colStatus] || [];
                return (
                  <div
                    key={colStatus}
                    className="w-76 shrink-0 snap-start rounded-lg border border-surface-200 bg-surface-50/70 flex flex-col max-h-[72vh]"
                  >
                    <div className="px-3.5 py-3 border-b border-surface-200 bg-white rounded-t-lg flex items-center justify-between gap-2 shrink-0">
                      <span className="text-xs font-semibold text-surface-900 truncate">
                        {getStatusLabel(colStatus)}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-surface-100 border border-surface-200 text-xs font-medium text-surface-700 tabular-nums">
                        {columnLeads.length}
                      </span>
                    </div>

                    <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
                      {columnLeads.length === 0 ? (
                        <div className="py-8 px-3 text-center text-xs text-surface-500">
                          {t('pipeline.noLeadsInStage')}
                        </div>
                      ) : (
                        columnLeads.map((lead) => (
                          <div
                            key={lead.id}
                            className="rounded-md border border-surface-200 bg-white p-3.5 space-y-2.5 shadow-2xs"
                          >
                            <div className="flex items-center justify-between gap-1.5 flex-wrap">
                              <div className="flex items-center gap-2">
                                {lead.status !== 'CONVERTED' && (
                                  <input
                                    type="checkbox"
                                    aria-label={t('pipeline.selectLeadAria', { name: lead.fullName })}
                                    checked={selectedLeadIds.includes(lead.id)}
                                    onChange={() => toggleSelectLead(lead.id)}
                                    className="w-4 h-4 rounded accent-primary-600 cursor-pointer"
                                  />
                                )}
                                <span className="font-mono text-xs text-surface-500">
                                  {lead.referenceNo}
                                </span>
                              </div>
                              <LeadTemperatureBadge
                                temperature={lead.temperature}
                                score={lead.leadScore}
                              />
                            </div>

                            <div>
                              <Link
                                href={`${basePath}/${lead.id}`}
                                className="text-sm font-semibold text-surface-900 hover:text-primary-700 transition-colors block truncate"
                              >
                                {lead.fullName}
                              </Link>
                              <p className="text-xs text-surface-500 mt-0.5 truncate">
                                {lead.nationality}
                                {lead.preferredLanguage
                                  ? ` · ${getLanguageLabel(lead.preferredLanguage)}`
                                  : ''}
                              </p>
                            </div>

                            <p className="text-xs text-surface-700 line-clamp-2 leading-relaxed">
                              {lead.medicalCondition}
                            </p>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <LeadSlaBadge
                                firstResponseDueAt={lead.firstResponseDueAt}
                                firstRespondedAt={lead.firstRespondedAt}
                                status={lead.status}
                                slaState={lead.slaState}
                                nowMs={nowMs}
                              />
                              <Badge variant="default" size="sm">
                                {getSourceLabel(lead.source)}
                              </Badge>
                              {lead.referralPartner && (
                                <Badge variant="primary" size="sm">
                                  {lead.referralPartner.code}
                                </Badge>
                              )}
                            </div>

                            {(lead.preliminaryQuoteUsd || lead.specialtyInterest) && (
                              <div className="text-xs text-surface-600 flex items-center justify-between gap-2 pt-1 border-t border-surface-100 tabular-nums">
                                <span className="truncate">
                                  {lead.specialtyInterest
                                    ? getSpecialtyLabel(lead.specialtyInterest)
                                    : t('pipeline.generalLabel')}
                                </span>
                                {lead.preliminaryQuoteUsd && (
                                  <span className="font-medium text-surface-800">
                                    {formatCurrencyUsd(lead.preliminaryQuoteUsd, intlTag)}
                                  </span>
                                )}
                              </div>
                            )}

                            {lead.status !== 'CONVERTED' && (
                              <div className="pt-1">
                                <Select
                                  ariaLabel={t('pipeline.moveStageAria', { name: lead.fullName })}
                                  value={lead.status}
                                  disabled={movingStageId === lead.id}
                                  onChange={(nextVal) => {
                                    if (nextVal && nextVal !== lead.status) {
                                      handleQuickStageMove(lead, nextVal);
                                    }
                                  }}
                                  options={LEAD_STATUSES.filter(
                                    (s) => s !== 'CONVERTED' && (s !== 'LOST' || lead.status === 'LOST')
                                  ).map((st) => ({
                                    value: st,
                                    label: t('pipeline.stagePrefix', { stage: getStatusLabel(st) }),
                                  }))}
                                />
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-surface-100">
                              {!lead.assignedManagerId &&
                              lead.status !== 'CONVERTED' &&
                              lead.status !== 'LOST' ? (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  isLoading={claimingId === lead.id}
                                  onClick={() => requestClaimLead(lead)}
                                  className="flex-1"
                                >
                                  <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t('pipeline.claimBtn')}</span>
                                </Button>
                              ) : (
                                <span className="text-xs text-surface-500 truncate flex-1">
                                  {lead.assignedManager?.fullName || t('pipeline.assignedFallback')}
                                </span>
                              )}

                              <Link
                                href={`${basePath}/${lead.id}`}
                                className="inline-flex items-center justify-center gap-1 min-h-11 lg:min-h-9 px-2.5 rounded-md bg-white hover:bg-surface-100 text-surface-800 text-xs font-medium border border-surface-300 transition-colors shrink-0"
                              >
                                <span>{t('pipeline.openDossierBtn')}</span>
                                <ChevronRight className="w-3.5 h-3.5 text-surface-400 rtl-flip" aria-hidden="true" />
                              </Link>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div>
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead className="w-11 px-1.5">
                  <label className="inline-flex items-center justify-center w-11 h-11 cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label={t('pipeline.selectAllAria')}
                      checked={
                        selectableLeads.length > 0 &&
                        selectedLeadIds.length === selectableLeads.length
                      }
                      onChange={toggleSelectAllVisible}
                      className="w-4 h-4 rounded accent-primary-600 cursor-pointer"
                    />
                  </label>
                </TableHead>
                <TableHead className="px-3">{t('pipeline.colLeadNationality')}</TableHead>
                <TableHead className="px-3">{t('pipeline.colClinicalQuote')}</TableHead>
                <TableHead className="px-3">{t('pipeline.colStageSource')}</TableHead>
                <TableHead className="px-3">{t('pipeline.colSlaFollowUp')}</TableHead>
                <TableHead align="end" className="px-4">
                  {t('pipeline.colActions')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.length === 0 ? (
                <TableRow hover={false}>
                  <TableCell
                    colSpan={6}
                    align="center"
                    dataLabel={t('pipeline.colLeadNationality')}
                    className="px-5 py-12 text-xs text-surface-500"
                  >
                    {t('pipeline.emptyTable')}
                  </TableCell>
                </TableRow>
              ) : (
                leads.map((lead) => {
                  const initials =
                    lead.fullName
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p[0]?.toUpperCase() || '')
                      .join('') || 'L';

                  return (
                    <TableRow key={lead.id}>
                      <TableCell dataLabel={t('pipeline.selectAllAria')} className="px-1.5 py-2 align-middle">
                        {lead.status !== 'CONVERTED' && (
                          <label className="inline-flex items-center justify-center w-11 h-11 cursor-pointer">
                            <input
                              type="checkbox"
                              aria-label={t('pipeline.selectLeadAria', { name: lead.fullName })}
                              checked={selectedLeadIds.includes(lead.id)}
                              onChange={() => toggleSelectLead(lead.id)}
                              className="w-4 h-4 rounded accent-primary-600 cursor-pointer"
                            />
                          </label>
                        )}
                      </TableCell>

                      <TableCell dataLabel={t('pipeline.colLeadNationality')} className="px-3 py-2.5 align-middle max-w-[230px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            aria-hidden="true"
                            className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-md bg-surface-100 border border-surface-200 text-xs font-semibold text-surface-700 shrink-0"
                          >
                            {initials}
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Link
                                href={`${basePath}/${lead.id}`}
                                className="text-sm font-semibold text-surface-900 hover:text-primary-700 transition-colors truncate"
                              >
                                {lead.fullName}
                              </Link>
                            </div>
                            <p className="text-xs text-surface-500 truncate tabular-nums">
                              <span className="font-mono text-surface-500">{lead.referenceNo}</span>
                              {' · '}
                              {lead.nationality}
                              {lead.preferredLanguage
                                ? ` · ${getLanguageLabel(lead.preferredLanguage)}`
                                : ''}
                            </p>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell dataLabel={t('pipeline.colClinicalQuote')} className="px-3 py-2.5 align-middle max-w-[215px]">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <p className="text-[13px] font-medium text-surface-800 truncate">
                              {lead.specialtyInterest
                                ? getSpecialtyLabel(lead.specialtyInterest)
                                : t('pipeline.generalInquiry')}
                            </p>
                            {lead.preliminaryQuoteUsd && (
                              <span className="text-xs font-semibold text-primary-700 tabular-nums shrink-0">
                                {formatCurrencyUsd(lead.preliminaryQuoteUsd, intlTag)}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-surface-500 truncate">
                            {lead.medicalCondition}
                          </p>
                        </div>
                      </TableCell>

                      <TableCell dataLabel={t('pipeline.colStageSource')} className="px-3 py-2.5 align-middle max-w-[200px]">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <LeadStatusBadge status={lead.status} />
                            <LeadTemperatureBadge
                              temperature={lead.temperature}
                              score={lead.leadScore}
                              compact
                            />
                          </div>
                          <p className="text-xs text-surface-500 truncate">
                            {getSourceLabel(lead.source)}
                            {lead.referralPartner ? ` · ${lead.referralPartner.code}` : ''}
                          </p>
                        </div>
                      </TableCell>

                      <TableCell dataLabel={t('pipeline.colSlaFollowUp')} className="px-3 py-2.5 align-middle max-w-[190px]">
                        <div className="space-y-0.5 min-w-0">
                          <div>
                            <LeadSlaBadge
                              firstResponseDueAt={lead.firstResponseDueAt}
                              firstRespondedAt={lead.firstRespondedAt}
                              status={lead.status}
                              slaState={lead.slaState}
                              nowMs={nowMs}
                            />
                          </div>
                          <p className="text-xs text-surface-500 tabular-nums truncate">
                            {lead.assignedManager?.fullName || t('pipeline.unclaimedPoolBadge')}
                            {lead.nextFollowUpAt
                              ? ` · ${formatDateTimeShort(lead.nextFollowUpAt, locale)}`
                              : ''}
                          </p>
                        </div>
                      </TableCell>

                      <TableCell align="end" dataLabel={t('pipeline.colActions')} className="px-4 py-2.5 align-middle">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {!lead.assignedManagerId &&
                            lead.status !== 'CONVERTED' &&
                            lead.status !== 'LOST' && (
                              <button
                                type="button"
                                disabled={claimingId === lead.id}
                                onClick={() => requestClaimLead(lead)}
                                className="inline-flex items-center justify-center min-h-11 lg:min-h-9 px-2.5 rounded-md bg-primary-50 hover:bg-primary-100 text-primary-800 border border-primary-200 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50"
                              >
                                {t('pipeline.claimBtn')}
                              </button>
                            )}
                          <Link
                            href={`${basePath}/${lead.id}`}
                            className="inline-flex items-center justify-center gap-1 min-h-11 lg:min-h-9 px-2.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 hover:text-surface-900 border border-surface-300 hover:border-surface-400 text-xs font-medium transition-colors whitespace-nowrap"
                          >
                            <span>{t('pipeline.openDossierBtn')}</span>
                            <ChevronRight className="w-3.5 h-3.5 text-surface-400 rtl-flip" aria-hidden="true" />
                          </Link>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>

          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-surface-200 bg-surface-50/50 rounded-b-lg flex items-center justify-between text-xs text-surface-600">
              <span className="tabular-nums">
                {t('pipeline.paginationText', {
                  page: meta.page,
                  totalPages,
                  total: meta.total,
                })}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={meta.page <= 1}
                  onClick={() => void fetchLeads(meta.page - 1)}
                >
                  {t('pipeline.previousBtn')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={meta.page >= totalPages}
                  onClick={() => void fetchLeads(meta.page + 1)}
                >
                  {t('pipeline.nextBtn')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      </div>

      {(() => {
        if (!pendingConfirm) {
          return (
            <ConfirmDialog
              open={false}
              title=""
              message=""
              onConfirm={() => {}}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        if (pendingConfirm.kind === 'CLAIM_SINGLE') {
          const details: ConfirmDialogDetail[] = [
            {
              label: t('pipeline.confirmStageMove.leadNameLabel'),
              value: `${pendingConfirm.lead.fullName} (${pendingConfirm.lead.referenceNo})`,
            },
            {
              label: t('pipeline.confirmBulkClaim.actionLabel'),
              value: t('pipeline.confirmBulkClaim.actionValue'),
            },
          ];

          return (
            <ConfirmDialog
              open
              title={t('dossier.claimLead')}
              message={t('pipeline.confirmBulkClaim.message')}
              details={details}
              confirmLabel={t('dossier.claimLead')}
              variant="primary"
              loading={claimingId === pendingConfirm.lead.id}
              onConfirm={() => void executeClaimLead(pendingConfirm.lead.id)}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        if (pendingConfirm.kind === 'STAGE_MOVE') {
          const fromLabel = getStatusLabel(pendingConfirm.lead.status);
          const toLabel = getStatusLabel(pendingConfirm.nextStatus);
          const isTerminal =
            pendingConfirm.nextStatus === 'LOST' ||
            pendingConfirm.nextStatus === 'CONVERTED';
          const details: ConfirmDialogDetail[] = [
            {
              label: t('pipeline.confirmStageMove.leadNameLabel'),
              value: `${pendingConfirm.lead.fullName} (${pendingConfirm.lead.referenceNo})`,
            },
            {
              label: t('pipeline.confirmStageMove.stageChangeLabel'),
              value: `${fromLabel} → ${toLabel}`,
            },
          ];

          return (
            <ConfirmDialog
              open
              title={t('pipeline.confirmStageMove.title')}
              message={
                isTerminal
                  ? t('pipeline.confirmStageMove.msgTerminal')
                  : t('pipeline.confirmStageMove.msgStandard')
              }
              details={details}
              confirmLabel={t('pipeline.confirmStageMove.confirmBtn')}
              variant={isTerminal ? 'danger' : 'warning'}
              loading={movingStageId === pendingConfirm.lead.id}
              onConfirm={() =>
                void executeQuickStageMove(pendingConfirm.lead.id, pendingConfirm.nextStatus)
              }
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        if (pendingConfirm.kind === 'BULK_CLAIM') {
          const details: ConfirmDialogDetail[] = [
            {
              label: t('pipeline.confirmBulkClaim.selectedLabel'),
              value: t('pipeline.confirmBulkClaim.selectedValue', {
                eligible: pendingConfirm.eligibleCount,
                selected: pendingConfirm.selectedCount,
              }),
            },
            {
              label: t('pipeline.confirmBulkClaim.actionLabel'),
              value: t('pipeline.confirmBulkClaim.actionValue'),
            },
          ];

          return (
            <ConfirmDialog
              open
              title={t('pipeline.confirmBulkClaim.title')}
              message={t('pipeline.confirmBulkClaim.message')}
              details={details}
              confirmLabel={t('pipeline.confirmBulkClaim.confirmBtn')}
              variant="primary"
              loading={bulkBusy}
              onConfirm={() => void executeBulkClaim()}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        const targetLabel = getStatusLabel(pendingConfirm.targetStage);
        const details: ConfirmDialogDetail[] = [
          {
            label: t('pipeline.confirmBulkStage.selectedLabel'),
            value: t('pipeline.confirmBulkStage.selectedValue', {
              eligible: pendingConfirm.eligibleIds.length,
              selected: pendingConfirm.selectedCount,
            }),
          },
          {
            label: t('pipeline.confirmBulkStage.targetStageLabel'),
            value: targetLabel,
          },
        ];

        return (
          <ConfirmDialog
            open
            title={t('pipeline.confirmBulkStage.title')}
            message={t('pipeline.confirmBulkStage.message')}
            details={details}
            confirmLabel={t('pipeline.confirmBulkStage.confirmBtn')}
            variant="warning"
            loading={bulkBusy}
            onConfirm={() =>
              void executeBulkStageMove(
                pendingConfirm.eligibleIds,
                pendingConfirm.blockedCount,
                pendingConfirm.targetStage
              )
            }
            onCancel={() => setPendingConfirm(null)}
          />
        );
      })()}
    </div>
  );
}
