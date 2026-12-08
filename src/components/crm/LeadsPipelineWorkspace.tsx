'use client';

/**
 * Afzal Healthcare — Coordinator & Admin Leads Pipeline Workspace
 * Supports Kanban Board & Triage Table views, 6-metric SLA & KPI Bar,
 * + Log Inquiry modal, 1-click Claim, and Admin CSV Export / Bulk Import.
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select, type SelectOption } from '@/components/ui/Select';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { COMMON_LANGUAGES, MVT_SPECIALTY_OPTIONS } from '@/lib/constants';
import {
  LEAD_SOURCES,
  LEAD_STATUSES,
  LEAD_TEMPERATURES,
  LEAD_URGENCY_LEVELS,
  PREFERRED_TRAVEL_WINDOWS,
  createLeadSchema,
} from '@/lib/validation/leads-crm-schemas';
import {
  LeadSlaBadge,
  LeadStatusBadge,
  LeadTemperatureBadge,
  formatCurrencyUsd,
  formatDateTimeShort,
  type CoordinatorOption,
  type DuplicateMatchItem,
  type LeadRecord,
  type LeadsKpiSummary,
  type ReferralPartnerOption,
} from './crm-helpers';
import {
  AlertCircle,
  CheckCircle2,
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

function parseCsvRecords(rawCsv: string): string[][] {
  const input = rawCsv.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField.trim());
      currentField = '';
      if (currentRow.some((cell) => cell.length > 0)) {
        records.push(currentRow);
      }
      currentRow = [];
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      records.push(currentRow);
    }
  }

  return records;
}

function parseCsvToObjects(rawCsv: string): Record<string, string>[] {
  const records = parseCsvRecords(rawCsv);
  if (records.length < 2) return [];
  const headers = records[0];
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < records.length; i += 1) {
    const values = records[i];
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) {
        row[h] = values[idx] ?? '';
      }
    });
    rows.push(row);
  }
  return rows;
}

function parseCsvBooleanPreview(value: unknown): unknown {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return value;
  const lower = value.trim().toLowerCase();
  if (['true', '1', 'yes', 'y'].includes(lower)) return true;
  if (['false', '0', 'no', 'n', ''].includes(lower)) return false;
  return value;
}

type PendingPipelineConfirm =
  | { kind: 'STAGE_MOVE'; lead: LeadRecord; nextStatus: string }
  | { kind: 'BULK_CLAIM'; selectedCount: number; eligibleCount: number }
  | { kind: 'BULK_STAGE'; selectedCount: number; eligibleCount: number; targetStage: string }
  | { kind: 'BULK_IMPORT'; rowCount: number; validCount: number; sourceLabel: string };

const DEFAULT_KPIS: LeadsKpiSummary = {
  newUnclaimed: 0,
  slaAttention: 0,
  followUpsDue: 0,
  hotCount: 0,
  quoteSharedCount: 0,
  convertedCount: 0,
};

const INITIAL_NEW_LEAD = {
  fullName: '',
  nationality: '',
  countryOfResidence: '',
  preferredLanguage: 'English',
  phone: '',
  whatsappNumber: '',
  email: '',
  medicalCondition: '',
  specialtyInterest: '',
  urgencyLevel: 'ROUTINE',
  source: 'PHONE_CALL',
  preferredTravelWindow: '',
  estimatedBudgetUsd: '',
  referralPartnerId: '',
  assignedManagerId: '',
  hasDiagnosticReports: false,
  passportReady: false,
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

  const formatMatchedBy = useCallback(
    (matchedBy: ('EMAIL' | 'PHONE')[]) =>
      matchedBy
        .map((m) =>
          m === 'EMAIL' ? t('dossier.emailLabel') : m === 'PHONE' ? t('dossier.phoneLabel') : m
        )
        .join(' & '),
    [t]
  );

  const [viewMode, setViewMode] = useState<'KANBAN' | 'TABLE'>('KANBAN');
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [kpis, setKpis] = useState<LeadsKpiSummary>(DEFAULT_KPIS);
  const [meta, setMeta] = useState({ page: 1, limit: 100, total: 0 });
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

  // + Log Inquiry Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdDuplicateInfo, setCreatedDuplicateInfo] = useState<{
    leadId: string;
    referenceNo: string;
    duplicates: DuplicateMatchItem[];
  } | null>(null);
  const [newLead, setNewLead] = useState(INITIAL_NEW_LEAD);

  // Admin CSV Import Modal
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvFilename, setCsvFilename] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    createdCount: number;
    skippedCount: number;
    errors: Array<{ row: number; error: string }>;
  } | null>(null);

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
          toast.error(translateApiError(json, tErrors, t('pipeline.loadFailed')));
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

  const openCreateModal = () => {
    setCreateError(null);
    setCreatedDuplicateInfo(null);
    setNewLead(INITIAL_NEW_LEAD);
    setIsCreateOpen(true);
  };

  const handleClaimLead = async (leadId: string) => {
    setClaimingId(leadId);
    try {
      const res = await fetch(`/api/v1/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CLAIM' }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json, tErrors, t('pipeline.claimFailed')));
        return;
      }
      toast.success(t('pipeline.claimSuccessToast'), t('pipeline.claimSuccessTitle'));
      await fetchLeads(meta.page);
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('pipeline.claimNetError')));
    } finally {
      setClaimingId(null);
    }
  };

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createdDuplicateInfo) return;
    setCreateError(null);
    setCreatedDuplicateInfo(null);

    if (!newLead.email.trim() && !newLead.phone.trim() && !newLead.whatsappNumber.trim()) {
      setCreateError(t('pipeline.contactRequiredError'));
      return;
    }

    setCreating(true);
    try {
      const payload: Record<string, unknown> = {
        fullName: newLead.fullName.trim(),
        nationality: newLead.nationality.trim(),
        countryOfResidence: newLead.countryOfResidence.trim() || null,
        preferredLanguage: newLead.preferredLanguage || null,
        phone: newLead.phone.trim() || null,
        whatsappNumber: newLead.whatsappNumber.trim() || null,
        email: newLead.email.trim() || null,
        medicalCondition: newLead.medicalCondition.trim(),
        specialtyInterest: newLead.specialtyInterest || null,
        urgencyLevel: newLead.urgencyLevel,
        source: newLead.source,
        preferredTravelWindow: newLead.preferredTravelWindow || null,
        estimatedBudgetUsd: newLead.estimatedBudgetUsd ? Number(newLead.estimatedBudgetUsd) : null,
        referralPartnerId: newLead.referralPartnerId || null,
        hasDiagnosticReports: newLead.hasDiagnosticReports,
        passportReady: newLead.passportReady,
      };
      if (role === 'ADMIN' && newLead.assignedManagerId) {
        payload.assignedManagerId = newLead.assignedManagerId;
      }

      const res = await fetch('/api/v1/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        const msg = translateApiError(json, tErrors, t('pipeline.createFailedFallback'));
        setCreateError(msg);
        toast.error(msg);
        return;
      }

      const createdLead = json.data?.lead as LeadRecord;
      const duplicates = (json.data?.potentialDuplicates || []) as DuplicateMatchItem[];
      toast.success(
        t('pipeline.createSuccessToast', {
          ref: createdLead.referenceNo,
          score: createdLead.leadScore,
        })
      );
      setNewLead(INITIAL_NEW_LEAD);
      await fetchLeads(1);

      if (duplicates.length > 0) {
        setCreatedDuplicateInfo({
          leadId: createdLead.id,
          referenceNo: createdLead.referenceNo,
          duplicates,
        });
      } else {
        setIsCreateOpen(false);
      }
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('pipeline.createNetError')));
    } finally {
      setCreating(false);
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
        toast.error(translateApiError(json, tErrors, t('pipeline.stageMoveFailed')));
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

  const executeBulkStageMove = async () => {
    const targets = leads.filter(
      (l) =>
        selectedLeadIds.includes(l.id) &&
        l.status !== 'CONVERTED' &&
        l.status !== bulkTargetStage
    );
    if (targets.length === 0) {
      toast.info(t('pipeline.bulkAlreadyStage'));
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
            body: JSON.stringify({ status: bulkTargetStage }),
          });
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json?.error?.message || 'Update failed');
        })
      );
      const okCount = results.filter((r) => r.status === 'fulfilled').length;
      const failCount = results.length - okCount;
      if (okCount > 0 && failCount === 0) {
        const targetStageLabel = getStatusLabel(bulkTargetStage);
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
        toast.error(t('pipeline.bulkStageBlocked'));
      }
      setSelectedLeadIds([]);
      await fetchLeads(meta.page);
    } finally {
      setBulkBusy(false);
      setPendingConfirm(null);
    }
  };

  const handleBulkStageMove = () => {
    const targets = leads.filter(
      (l) =>
        selectedLeadIds.includes(l.id) &&
        l.status !== 'CONVERTED' &&
        l.status !== bulkTargetStage
    );
    if (targets.length === 0) {
      toast.info(t('pipeline.bulkAlreadyStage'));
      return;
    }
    setPendingConfirm({
      kind: 'BULK_STAGE',
      selectedCount: selectedLeadIds.length,
      eligibleCount: targets.length,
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

  const parsedImportRows = useMemo(() => parseCsvToObjects(csvText), [csvText]);

  const validImportRowsCount = useMemo(() => {
    return parsedImportRows.filter((row) => {
      const normalized: Record<string, unknown> = { ...row };
      normalized.hasDiagnosticReports = parseCsvBooleanPreview(row.hasDiagnosticReports);
      normalized.passportReady = parseCsvBooleanPreview(row.passportReady);
      return createLeadSchema.safeParse(normalized).success;
    }).length;
  }, [parsedImportRows]);

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(typeof reader.result === 'string' ? reader.result : '');
      setImportResult(null);
    };
    reader.readAsText(file);
  };

  const executeBulkImport = async () => {
    setImporting(true);
    setImportResult(null);
    try {
      const res = await fetch('/api/v1/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'BULK_IMPORT', rows: parsedImportRows }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json, tErrors, t('pipeline.importModal.importFailed')));
        return;
      }
      setImportResult(json.data);
      toast.success(
        t('pipeline.importModal.importSuccess', {
          created: json.data.createdCount,
          skipped: json.data.skippedCount,
        }),
        t('pipeline.importModal.importCompleteTitle')
      );
      await fetchLeads(1);
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('pipeline.importModal.importNetError')));
    } finally {
      setImporting(false);
      setPendingConfirm(null);
    }
  };

  const handleBulkImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedImportRows.length === 0) {
      toast.error(t('pipeline.importModal.emptyCsvError'));
      return;
    }
    setPendingConfirm({
      kind: 'BULK_IMPORT',
      rowCount: parsedImportRows.length,
      validCount: validImportRowsCount,
      sourceLabel: csvFilename || t('pipeline.importModal.pastedSource'),
    });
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
    <div className="space-y-6">
      {/* ─── Header ─────────────────────────────────────────────────── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">
            {t('pipeline.title')}
          </h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">
            {role === 'ADMIN' ? t('pipeline.subtitleAdmin') : t('pipeline.subtitleManager')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void fetchLeads(meta.page)}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('pipeline.refreshBtn')}</span>
          </Button>

          {role === 'ADMIN' && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setImportResult(null);
                  setIsImportOpen(true);
                }}
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('pipeline.importCsvBtn')}</span>
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={handleAdminExportCsv}>
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('pipeline.exportCsvBtn')}</span>
              </Button>
            </>
          )}

          <Button
            type="button"
            size="sm"
            onClick={openCreateModal}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{t('pipeline.logInquiryBtn')}</span>
          </Button>
        </div>
      </div>

      {/* ─── 6-Metric KPI & SLA Alert Bar ───────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setStatusFilter('NEW');
            setAssignedFilter('UNASSIGNED');
          }}
          className={`text-left p-4 rounded-lg border bg-white transition-colors min-h-11 ${
            statusFilter === 'NEW' && assignedFilter === 'UNASSIGNED'
              ? 'border-primary-500 bg-primary-50/40'
              : 'border-surface-200 hover:border-surface-300'
          }`}
        >
          <p className="text-xs font-medium text-surface-500 uppercase tracking-wide">
            {t('pipeline.kpiNewUnclaimed')}
          </p>
          <p className="text-2xl font-semibold text-surface-900 mt-1 tabular-nums">
            {kpis.newUnclaimed}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setSlaFilter('ATTENTION');
          }}
          className={`text-left p-4 rounded-lg border transition-colors min-h-11 ${
            slaFilter === 'ATTENTION'
              ? 'border-danger-400 bg-danger-50/50'
              : kpis.slaAttention > 0
              ? 'border-danger-200 bg-danger-50/20 hover:border-danger-300'
              : 'border-surface-200 bg-white hover:border-surface-300'
          }`}
        >
          <p className="text-xs font-medium text-danger-700 uppercase tracking-wide flex items-center gap-1">
            <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('pipeline.kpiSlaAttention')}</span>
          </p>
          <p className="text-2xl font-semibold text-danger-700 mt-1 tabular-nums">
            {kpis.slaAttention}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setFollowUpsDueOnly(true);
          }}
          className={`text-left p-4 rounded-lg border bg-white transition-colors min-h-11 ${
            followUpsDueOnly
              ? 'border-warning-400 bg-warning-50/40'
              : 'border-surface-200 hover:border-surface-300'
          }`}
        >
          <p className="text-xs font-medium text-surface-500 uppercase tracking-wide flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-warning-600" aria-hidden="true" />
            <span>{t('pipeline.kpiFollowUpsDue')}</span>
          </p>
          <p className="text-2xl font-semibold text-surface-900 mt-1 tabular-nums">
            {kpis.followUpsDue}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setTemperatureFilter('HOT');
          }}
          className={`text-left p-4 rounded-lg border bg-white transition-colors min-h-11 ${
            temperatureFilter === 'HOT'
              ? 'border-danger-400 bg-danger-50/30'
              : 'border-surface-200 hover:border-surface-300'
          }`}
        >
          <p className="text-xs font-medium text-surface-500 uppercase tracking-wide flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 text-danger-600" aria-hidden="true" />
            <span>{t('pipeline.kpiHot')}</span>
          </p>
          <p className="text-2xl font-semibold text-surface-900 mt-1 tabular-nums">
            {kpis.hotCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setStatusFilter('QUOTE_SHARED');
          }}
          className={`text-left p-4 rounded-lg border bg-white transition-colors min-h-11 ${
            statusFilter === 'QUOTE_SHARED'
              ? 'border-primary-500 bg-primary-50/40'
              : 'border-surface-200 hover:border-surface-300'
          }`}
        >
          <p className="text-xs font-medium text-surface-500 uppercase tracking-wide">
            {t('pipeline.kpiQuoteShared')}
          </p>
          <p className="text-2xl font-semibold text-surface-900 mt-1 tabular-nums">
            {kpis.quoteSharedCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            setStatusFilter('CONVERTED');
          }}
          className={`text-left p-4 rounded-lg border bg-white transition-colors min-h-11 ${
            statusFilter === 'CONVERTED'
              ? 'border-success-500 bg-success-50/40'
              : 'border-surface-200 hover:border-surface-300'
          }`}
        >
          <p className="text-xs font-medium text-surface-500 uppercase tracking-wide flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-success-600" aria-hidden="true" />
            <span>{t('pipeline.kpiConverted')}</span>
          </p>
          <p className="text-2xl font-semibold text-success-700 mt-1 tabular-nums">
            {kpis.convertedCount}
          </p>
        </button>
      </div>

      {/* ─── Filter & View Toolbar ──────────────────────────────────── */}
      <Card padding="sm" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              className="w-4 h-4 text-surface-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label={t('pipeline.searchAria')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('pipeline.searchPlaceholder')}
              className="w-full min-h-11 pl-9 pr-3 py-2 text-sm bg-white border border-surface-400 rounded-md text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
            />
          </div>

          <div className="w-full sm:w-44">
            <Select
              value={statusFilter}
              onChange={setStatusFilter}
              options={statusFilterOptions}
              placeholder={t('pipeline.allStages')}
            />
          </div>
          <div className="w-full sm:w-44">
            <Select
              value={slaFilter}
              onChange={setSlaFilter}
              options={slaOptions}
              placeholder={t('pipeline.allSlaStates')}
            />
          </div>
          <div className="w-full sm:w-48">
            <Select
              value={assignedFilter}
              onChange={setAssignedFilter}
              options={coordinatorFilterOptions}
              searchable={role === 'ADMIN'}
              placeholder={t('pipeline.ownerPlaceholder')}
            />
          </div>

          <div className="relative" ref={moreFiltersContainerRef}>
            <button
              ref={moreFiltersButtonRef}
              type="button"
              aria-expanded={moreFiltersOpen}
              aria-controls={moreFiltersPopoverId}
              onClick={() => setMoreFiltersOpen((prev) => !prev)}
              className={`inline-flex items-center gap-2 min-h-11 px-3.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                moreFiltersOpen || activeSecondaryFilterCount > 0
                  ? 'bg-primary-50 border-primary-300 text-primary-900'
                  : 'bg-white border-surface-400 text-surface-700 hover:bg-surface-50'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('pipeline.moreFiltersBtn')}</span>
              {activeSecondaryFilterCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-primary-600 text-white text-xs font-semibold tabular-nums">
                  {activeSecondaryFilterCount}
                </span>
              )}
            </button>

            {moreFiltersOpen && (
              <div
                id={moreFiltersPopoverId}
                role="region"
                aria-label={t('pipeline.moreFiltersAria')}
                className="absolute left-0 xl:left-auto xl:right-0 top-full mt-2 w-[min(calc(100vw-3rem),30rem)] z-30 rounded-lg border border-surface-200 bg-white p-4 shadow-md space-y-3.5"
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
                    className="w-11 h-11 -mr-2 inline-flex items-center justify-center rounded-md text-surface-500 hover:text-surface-900 hover:bg-surface-100 transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

          <div className="flex items-center gap-2 shrink-0 ms-auto">
            <div className="inline-flex p-1 rounded-md bg-surface-100 border border-surface-200">
              <button
                type="button"
                onClick={() => setViewMode('KANBAN')}
                className={`min-h-11 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  viewMode === 'KANBAN'
                    ? 'bg-white text-primary-900 border border-surface-200 shadow-2xs'
                    : 'text-surface-600 hover:text-surface-900'
                }`}
              >
                <Kanban className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('pipeline.kanbanViewBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('TABLE')}
                className={`min-h-11 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  viewMode === 'TABLE'
                    ? 'bg-white text-primary-900 border border-surface-200 shadow-2xs'
                    : 'text-surface-600 hover:text-surface-900'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('pipeline.tableViewBtn')}</span>
              </button>
            </div>
          </div>
        </div>

        {selectedLeadIds.length > 0 && (
          <div className="p-3 rounded-md bg-primary-50/70 border border-primary-200 flex flex-wrap items-center justify-between gap-3">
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
                <select
                  aria-label={t('pipeline.bulkStageAria')}
                  value={bulkTargetStage}
                  onChange={(e) => setBulkTargetStage(e.target.value)}
                  disabled={bulkBusy}
                  className="min-h-11 px-2.5 bg-white border border-surface-400 rounded-md text-sm font-medium text-surface-900 focus:outline-none focus:border-primary-600"
                >
                  {LEAD_STATUSES.filter((s) => s !== 'CONVERTED' && s !== 'LOST').map((st) => (
                    <option key={st} value={st}>
                      {getStatusLabel(st)}
                    </option>
                  ))}
                </select>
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
          <div className="flex items-center justify-between pt-1 text-xs text-surface-600">
            <span className="tabular-nums">
              {t(meta.total === 1 ? 'pipeline.showingOfTotalOne' : 'pipeline.showingOfTotalMany', {
                count: leads.length,
                total: meta.total,
              })}
            </span>
            <button
              type="button"
              onClick={clearAllFilters}
              className="text-primary-700 hover:text-primary-800 font-medium min-h-11 px-2"
            >
              {t('pipeline.clearAllFilters')}
            </button>
          </div>
        )}
      </Card>

      {/* ─── Pipeline Content ───────────────────────────────────────── */}
      {loading ? (
        <Card className="py-16 text-center">
          <div className="inline-flex items-center gap-2.5 text-xs text-surface-500">
            <div className="w-4 h-4 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
            <span>{t('pipeline.loading')}</span>
          </div>
        </Card>
      ) : viewMode === 'KANBAN' ? (
        <div className="space-y-3">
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

          <div className="flex gap-4 overflow-x-auto pb-4 items-start snap-x edge-fade-scroller">
            {LEAD_STATUSES.map((colStatus) => {
              const columnLeads = leadsByStatus[colStatus] || [];
              return (
                <div
                  key={colStatus}
                  className="w-80 shrink-0 snap-start rounded-lg border border-surface-200 bg-surface-50/70 flex flex-col max-h-[72vh]"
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
                          className="rounded-lg border border-surface-200 bg-white p-3.5 space-y-2.5 shadow-2xs"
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
                              <select
                                aria-label={t('pipeline.moveStageAria', { name: lead.fullName })}
                                value={lead.status}
                                disabled={movingStageId === lead.id}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  if (nextVal && nextVal !== lead.status) {
                                    handleQuickStageMove(lead, nextVal);
                                  }
                                }}
                                className="w-full min-h-11 px-2.5 bg-surface-50 border border-surface-400 rounded-md text-sm font-medium text-surface-800 focus:outline-none focus:border-primary-600"
                              >
                                {LEAD_STATUSES.filter((s) => s !== 'CONVERTED' && (s !== 'LOST' || lead.status === 'LOST')).map((st) => (
                                  <option key={st} value={st}>
                                    {t('pipeline.stagePrefix', { stage: getStatusLabel(st) })}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-surface-100">
                            {!lead.assignedManagerId ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                isLoading={claimingId === lead.id}
                                onClick={() => void handleClaimLead(lead.id)}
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
                              className="inline-flex items-center justify-center min-h-11 px-3 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium border border-primary-700/20 transition-colors shrink-0"
                            >
                              {t('pipeline.openDossierBtn')}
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
      ) : (
        <Card padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-200 bg-surface-100">
                  <th className="px-4 py-3 text-left w-10">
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
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                    {t('pipeline.colLeadNationality')}
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                    {t('pipeline.colClinicalQuote')}
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                    {t('pipeline.colScore')}
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                    {t('pipeline.colSlaFollowUp')}
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                    {t('pipeline.colStageSource')}
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">
                    {t('pipeline.colCoordinator')}
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">
                    {t('pipeline.colActions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {leads.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-12 text-center text-xs text-surface-500">
                      {t('pipeline.emptyTable')}
                    </td>
                  </tr>
                ) : (
                  leads.map((lead) => (
                    <tr key={lead.id} className="hover:bg-surface-50 transition-colors">
                      <td className="px-4 py-3.5 align-top">
                        {lead.status !== 'CONVERTED' && (
                          <input
                            type="checkbox"
                            aria-label={t('pipeline.selectLeadAria', { name: lead.fullName })}
                            checked={selectedLeadIds.includes(lead.id)}
                            onChange={() => toggleSelectLead(lead.id)}
                            className="w-4 h-4 mt-1 rounded accent-primary-600 cursor-pointer"
                          />
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-mono text-xs text-surface-500">{lead.referenceNo}</p>
                        <Link
                          href={`${basePath}/${lead.id}`}
                          className="font-semibold text-surface-900 hover:text-primary-700"
                        >
                          {lead.fullName}
                        </Link>
                        <p className="text-xs text-surface-500 mt-0.5">
                          {lead.nationality}
                          {lead.preferredLanguage
                            ? ` · ${getLanguageLabel(lead.preferredLanguage)}`
                            : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top max-w-xs">
                        <p className="text-xs font-medium text-surface-800">
                          {lead.specialtyInterest
                            ? getSpecialtyLabel(lead.specialtyInterest)
                            : t('pipeline.generalInquiry')}
                        </p>
                        <p className="text-xs text-surface-500 line-clamp-2 mt-0.5">
                          {lead.medicalCondition}
                        </p>
                        {lead.preliminaryQuoteUsd && (
                          <p className="text-xs font-medium text-primary-800 mt-1 tabular-nums">
                            {t('pipeline.estPrefix', {
                              amount: formatCurrencyUsd(lead.preliminaryQuoteUsd, intlTag),
                            })}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <LeadTemperatureBadge
                          temperature={lead.temperature}
                          score={lead.leadScore}
                        />
                      </td>
                      <td className="px-4 py-3.5 align-top space-y-1">
                        <LeadSlaBadge
                          firstResponseDueAt={lead.firstResponseDueAt}
                          firstRespondedAt={lead.firstRespondedAt}
                          status={lead.status}
                          slaState={lead.slaState}
                          nowMs={nowMs}
                        />
                        {lead.nextFollowUpAt && (
                          <p className="text-xs text-surface-500 tabular-nums">
                            {t('pipeline.nextFollowUpPrefix', {
                              date: formatDateTimeShort(lead.nextFollowUpAt, locale),
                            })}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top space-y-1">
                        <div>
                          <LeadStatusBadge status={lead.status} />
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <Badge variant="default" size="sm">
                            {getSourceLabel(lead.source)}
                          </Badge>
                          {lead.referralPartner && (
                            <Badge variant="primary" size="sm">
                              {lead.referralPartner.code}
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-sm text-surface-700">
                        {lead.assignedManager?.fullName || (
                          <Badge variant="warning" size="sm">
                            {t('pipeline.unclaimedPoolBadge')}
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {!lead.assignedManagerId && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              isLoading={claimingId === lead.id}
                              onClick={() => void handleClaimLead(lead.id)}
                            >
                              {t('pipeline.claimBtn')}
                            </Button>
                          )}
                          <Link
                            href={`${basePath}/${lead.id}`}
                            className="inline-flex items-center justify-center min-h-11 px-3 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium border border-primary-700/20 transition-colors whitespace-nowrap"
                          >
                            {t('pipeline.openDossierBtn')}
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-xs text-surface-600">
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
        </Card>
      )}

      {/* ─── + Log Inquiry Modal ────────────────────────────────────── */}
      <Modal
        open={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title={t('pipeline.createModal.title')}
        subtitle={t('pipeline.createModal.subtitle')}
        maxWidthClass="max-w-2xl"
      >
        {createdDuplicateInfo ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-md bg-warning-50 border border-warning-200 text-xs text-warning-900 space-y-2">
              <p className="font-semibold">
                {t('pipeline.createModal.dupAlertTitle', {
                  ref: createdDuplicateInfo.referenceNo,
                })}
              </p>
              <ul className="space-y-1 text-warning-800">
                {createdDuplicateInfo.duplicates.map((dup) => (
                  <li key={`${dup.kind}-${dup.id}`}>
                    {dup.kind === 'LEAD'
                      ? t('pipeline.createModal.dupKindLead')
                      : t('pipeline.createModal.dupKindPatient')}
                    : {dup.fullName} ({formatMatchedBy(dup.matchedBy)}) ·{' '}
                    {dup.kind === 'LEAD'
                      ? getStatusLabel(dup.status)
                      : localizeEnumLabel(dup.status, tEnums, 'status')}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-surface-200">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setIsCreateOpen(false)}
              >
                {t('pipeline.createModal.closeBtn')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setCreatedDuplicateInfo(null);
                  setCreateError(null);
                  setNewLead(INITIAL_NEW_LEAD);
                }}
              >
                {t('pipeline.createModal.logAnotherBtn')}
              </Button>
              <Link
                href={`${basePath}/${createdDuplicateInfo.leadId}`}
                className="inline-flex items-center justify-center min-h-11 px-4 py-2 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium border border-primary-700/20 shadow-2xs transition-colors"
              >
                {t('pipeline.createModal.openDossierBtn')}
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateLead} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label={t('pipeline.createModal.fullNameLabel')}
              required
              value={newLead.fullName}
              onChange={(e) => setNewLead((p) => ({ ...p, fullName: e.target.value }))}
              placeholder={t('pipeline.createModal.fullNamePlaceholder')}
            />
            <Input
              label={t('pipeline.createModal.nationalityLabel')}
              required
              value={newLead.nationality}
              onChange={(e) => setNewLead((p) => ({ ...p, nationality: e.target.value }))}
              placeholder={t('pipeline.createModal.nationalityPlaceholder')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Input
              label={t('pipeline.createModal.phoneLabel')}
              type="tel"
              value={newLead.phone}
              onChange={(e) => setNewLead((p) => ({ ...p, phone: e.target.value }))}
              placeholder={t('pipeline.createModal.phonePlaceholder')}
            />
            <Input
              label={t('pipeline.createModal.whatsappLabel')}
              type="tel"
              value={newLead.whatsappNumber}
              onChange={(e) => setNewLead((p) => ({ ...p, whatsappNumber: e.target.value }))}
              placeholder={t('pipeline.createModal.phonePlaceholder')}
            />
            <Input
              label={t('pipeline.createModal.emailLabel')}
              type="email"
              value={newLead.email}
              onChange={(e) => setNewLead((p) => ({ ...p, email: e.target.value }))}
              placeholder={t('pipeline.createModal.emailPlaceholder')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Select
              label={t('pipeline.createModal.languageLabel')}
              value={newLead.preferredLanguage}
              onChange={(val) => setNewLead((p) => ({ ...p, preferredLanguage: val }))}
              options={COMMON_LANGUAGES.map((l) => ({ value: l, label: getLanguageLabel(l) }))}
            />
            <Select
              label={t('pipeline.createModal.sourceLabel')}
              value={newLead.source}
              onChange={(val) => setNewLead((p) => ({ ...p, source: val }))}
              options={LEAD_SOURCES.map((s) => ({
                value: s,
                label: getSourceLabel(s),
              }))}
            />
            <Select
              label={t('pipeline.createModal.urgencyLabel')}
              value={newLead.urgencyLevel}
              onChange={(val) => setNewLead((p) => ({ ...p, urgencyLevel: val }))}
              options={LEAD_URGENCY_LEVELS.map((u) => ({
                value: u,
                label: t(`urgencies.${u}`),
              }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Select
              label={t('pipeline.createModal.specialtyLabel')}
              value={newLead.specialtyInterest}
              onChange={(val) => setNewLead((p) => ({ ...p, specialtyInterest: val }))}
              options={[
                { value: '', label: t('pipeline.createModal.selectSpecialtyPlaceholder') },
                ...MVT_SPECIALTY_OPTIONS.map((o) => ({
                  value: o.value,
                  label: t(`specialties.${o.value}`),
                })),
              ]}
            />
            <Select
              label={t('pipeline.createModal.travelWindowLabel')}
              value={newLead.preferredTravelWindow}
              onChange={(val) => setNewLead((p) => ({ ...p, preferredTravelWindow: val }))}
              options={[
                { value: '', label: t('pipeline.createModal.notSpecified') },
                ...PREFERRED_TRAVEL_WINDOWS.map((w) => ({
                  value: w,
                  label: t(`travelWindows.${w}`),
                })),
              ]}
            />
            <Input
              label={t('pipeline.createModal.budgetLabel')}
              type="number"
              min="0"
              value={newLead.estimatedBudgetUsd}
              onChange={(e) => setNewLead((p) => ({ ...p, estimatedBudgetUsd: e.target.value }))}
              placeholder="15000"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Select
              label={t('pipeline.createModal.partnerLabel')}
              value={newLead.referralPartnerId}
              onChange={(val) => setNewLead((p) => ({ ...p, referralPartnerId: val }))}
              options={[
                { value: '', label: t('pipeline.createModal.directNoPartner') },
                ...partners
                  .filter((p) => p.isActive !== false)
                  .map((p) => ({ value: p.id, label: `${p.name} (${p.code})` })),
              ]}
              searchable
            />
            {role === 'ADMIN' ? (
              <Select
                label={t('pipeline.createModal.assignCoordinatorLabel')}
                value={newLead.assignedManagerId}
                onChange={(val) => setNewLead((p) => ({ ...p, assignedManagerId: val }))}
                options={[
                  { value: '', label: t('pipeline.createModal.autoRouteOption') },
                  ...coordinators.map((c) => ({ value: c.id, label: c.fullName })),
                ]}
                searchable
              />
            ) : (
              <Input
                label={t('pipeline.createModal.residenceLabel')}
                value={newLead.countryOfResidence}
                onChange={(e) =>
                  setNewLead((p) => ({ ...p, countryOfResidence: e.target.value }))
                }
                placeholder={t('pipeline.createModal.residencePlaceholder')}
              />
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="new-lead-condition" className="block text-xs font-medium text-surface-700">
              {t('pipeline.createModal.conditionLabel')} <span className="text-danger-500">*</span>
            </label>
            <textarea
              id="new-lead-condition"
              required
              rows={3}
              value={newLead.medicalCondition}
              onChange={(e) => setNewLead((p) => ({ ...p, medicalCondition: e.target.value }))}
              placeholder={t('pipeline.createModal.conditionPlaceholder')}
              className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-surface-700 min-h-11 cursor-pointer">
              <input
                type="checkbox"
                checked={newLead.hasDiagnosticReports}
                onChange={(e) =>
                  setNewLead((p) => ({ ...p, hasDiagnosticReports: e.target.checked }))
                }
                className="w-4 h-4 rounded accent-primary-600"
              />
              <span>{t('pipeline.createModal.reportsAvail')}</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-surface-700 min-h-11 cursor-pointer">
              <input
                type="checkbox"
                checked={newLead.passportReady}
                onChange={(e) => setNewLead((p) => ({ ...p, passportReady: e.target.checked }))}
                className="w-4 h-4 rounded accent-primary-600"
              />
              <span>{t('pipeline.createModal.passportReady')}</span>
            </label>
          </div>

          {createError && (
            <div
              role="alert"
              className="p-3 rounded-md bg-danger-50 border border-danger-200 text-xs font-medium text-danger-800"
            >
              {createError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-surface-200">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsCreateOpen(false)}
              disabled={creating}
            >
              {t('pipeline.createModal.cancelBtn')}
            </Button>
            <Button type="submit" isLoading={creating}>
              {t('pipeline.createModal.submitBtn')}
            </Button>
          </div>
          </form>
        )}
      </Modal>

      {/* ─── Admin CSV Bulk Import Modal ────────────────────────────── */}
      {role === 'ADMIN' && (
        <Modal
          open={isImportOpen}
          onClose={() => setIsImportOpen(false)}
          preventClose={importing || pendingConfirm?.kind === 'BULK_IMPORT'}
          title={t('pipeline.importModal.title')}
          subtitle={t('pipeline.importModal.subtitle')}
          maxWidthClass="max-w-2xl"
        >
          <form onSubmit={handleBulkImportSubmit} className="space-y-4">
            <div className="p-3 rounded-md bg-surface-50 border border-surface-200 text-xs text-surface-600 space-y-1">
              <p className="font-medium text-surface-800">{t('pipeline.importModal.headersHeading')}</p>
              <p className="font-mono text-xs break-all">
                fullName,nationality,phone,whatsappNumber,email,medicalCondition,specialtyInterest,urgencyLevel,preferredLanguage,source,preferredTravelWindow,estimatedBudgetUsd,hasDiagnosticReports,passportReady
              </p>
            </div>

            <div>
              <label
                htmlFor="csv-upload-input"
                className="block text-xs font-medium text-surface-700 mb-1.5"
              >
                {t('pipeline.importModal.uploadLabel')}
              </label>
              <input
                id="csv-upload-input"
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvFileUpload}
                className="block w-full text-xs text-surface-600 file:mr-3 file:py-2 file:px-3 file:rounded-md file:border file:border-surface-400 file:text-xs file:font-medium file:bg-white file:text-surface-700 hover:file:bg-surface-50 min-h-11"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="csv-paste-area" className="block text-xs font-medium text-surface-700">
                {parsedImportRows.length === 1
                  ? t('pipeline.importModal.pasteLabelOne')
                  : t('pipeline.importModal.pasteLabelMany', { count: parsedImportRows.length })}
              </label>
              <textarea
                id="csv-paste-area"
                rows={6}
                value={csvText}
                onChange={(e) => {
                  const val = e.target.value;
                  setCsvText(val);
                  if (!val.trim()) setCsvFilename(null);
                  setImportResult(null);
                }}
                placeholder={`fullName,nationality,phone,medicalCondition,source\nDilshod Rakhimov,Uzbekistan,+998901234567,Coronary bypass evaluation,WHATSAPP`}
                className="w-full p-2.5 rounded-md border border-surface-400 bg-white font-mono text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20"
              />
            </div>

            {importResult && (
              <div className="p-3.5 rounded-md bg-surface-50 border border-surface-200 text-xs space-y-2">
                <p className="font-semibold text-surface-900 tabular-nums">
                  {t('pipeline.importModal.resultSummary', {
                    created: importResult.createdCount,
                    skipped: importResult.skippedCount,
                  })}
                </p>
                {importResult.errors.length > 0 && (
                  <ul className="max-h-32 overflow-y-auto space-y-1 text-danger-700">
                    {importResult.errors.map((errItem) => (
                      <li key={errItem.row}>
                        {t('pipeline.importModal.rowError', {
                          row: errItem.row,
                          error: errItem.error,
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-surface-200">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setIsImportOpen(false)}
                disabled={importing}
              >
                {t('pipeline.importModal.closeBtn')}
              </Button>
              <Button type="submit" isLoading={importing} disabled={parsedImportRows.length === 0}>
                {parsedImportRows.length > 0
                  ? t('pipeline.importModal.importRowsBtn', { count: parsedImportRows.length })
                  : t('pipeline.importModal.importCsvBtn')}
              </Button>
            </div>
          </form>
        </Modal>
      )}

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

        if (pendingConfirm.kind === 'BULK_STAGE') {
          const targetLabel = getStatusLabel(pendingConfirm.targetStage);
          const details: ConfirmDialogDetail[] = [
            {
              label: t('pipeline.confirmBulkStage.selectedLabel'),
              value: t('pipeline.confirmBulkStage.selectedValue', {
                eligible: pendingConfirm.eligibleCount,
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
              onConfirm={() => void executeBulkStageMove()}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        const details: ConfirmDialogDetail[] = [
          {
            label: t('pipeline.confirmImport.rowsDetectedLabel'),
            value:
              pendingConfirm.rowCount === 1
                ? t('pipeline.confirmImport.rowsOne')
                : t('pipeline.confirmImport.rowsMany', { count: pendingConfirm.rowCount }),
          },
          {
            label: t('pipeline.confirmImport.validPreviewLabel'),
            value: t('pipeline.confirmImport.validPreviewValue', {
              valid: pendingConfirm.validCount,
              total: pendingConfirm.rowCount,
            }),
          },
          {
            label: t('pipeline.confirmImport.sourceFileLabel'),
            value: pendingConfirm.sourceLabel,
          },
        ];

        return (
          <ConfirmDialog
            open
            title={t('pipeline.confirmImport.title')}
            message={t('pipeline.confirmImport.message')}
            details={details}
            confirmLabel={t('pipeline.confirmImport.confirmBtn')}
            variant="warning"
            loading={importing}
            onConfirm={() => void executeBulkImport()}
            onCancel={() => setPendingConfirm(null)}
          />
        );
      })()}
    </div>
  );
}
