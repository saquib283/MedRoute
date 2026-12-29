'use client';

/**
 * Afzal Healthcare — Omnichannel Lead Dossier Workspace
 * Displays scoring breakdown, live SLA badge, duplicate patient/lead banner,
 * WhatsApp deep-link, activity quick-log & follow-up checklist, right-rail triage/quote editor,
 * and 1-click Patient & Case conversion modal.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Select, type SelectOption } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { MVT_SPECIALTY_OPTIONS } from '@/lib/constants';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  LEAD_LOST_REASONS,
  LEAD_SOURCES,
  LEAD_STATUSES,
  LEAD_URGENCY_LEVELS,
  PREFERRED_TRAVEL_WINDOWS,
  buildWhatsAppFollowUpUrl,
  validateLeadStatusTransition,
} from '@/lib/validation/leads-crm-schemas';
import { ConvertLeadModal } from './ConvertLeadModal';
import {
  LeadSlaBadge,
  LeadStatusBadge,
  LeadTemperatureBadge,
  formatCurrencyUsd,
  formatDateTimeShort,
  toDateTimeLocalInput,
  type CoordinatorOption,
  type DoctorDirectoryItem,
  type DuplicateMatchItem,
  type HospitalDirectoryItem,
  type LeadRecord,
  type ReferralPartnerOption,
} from './crm-helpers';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FileText,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Receipt,
  Sparkles,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';

export interface LeadDossierWorkspaceProps {
  leadId: string;
  role: 'MANAGER' | 'ADMIN';
  backHref: string;
}

type HydrateScope = 'ALL' | 'NONE';

type RightRailField =
  | 'status'
  | 'targetHospitalId'
  | 'targetDoctorId'
  | 'specialtyInterest'
  | 'urgencyLevel'
  | 'preferredTravelWindow'
  | 'preliminaryQuoteUsd'
  | 'preliminaryQuoteNotes'
  | 'referralPartnerId'
  | 'assignedManagerId'
  | 'hasDiagnosticReports'
  | 'passportReady'
  | 'nextFollowUpAt'
  | 'lostReason'
  | 'lostNotes';

type PendingDossierConfirm =
  | { kind: 'CLAIM' }
  | {
      kind: 'SAVE_TRIAGE';
      payload: Record<string, unknown>;
      stageChanged: boolean;
      ownerChanged: boolean;
    };

const COMPOSER_TYPES = [
  { value: 'WHATSAPP', labelKey: 'activityTypes.WHATSAPP', Icon: MessageCircle },
  { value: 'PHONE_CALL', labelKey: 'activityTypes.PHONE_CALL', Icon: Phone },
  { value: 'EMAIL', labelKey: 'activityTypes.EMAIL', Icon: Mail },
  { value: 'QUOTE_ESTIMATE', labelKey: 'activityTypes.QUOTE_ESTIMATE', Icon: Receipt },
  { value: 'FOLLOW_UP_SCHEDULED', labelKey: 'activityTypes.FOLLOW_UP_SHORT', Icon: CalendarClock },
  { value: 'NOTE', labelKey: 'activityTypes.NOTE_SHORT', Icon: FileText },
] as const;

const QUICK_SUMMARY_TEMPLATE_KEYS: Record<string, readonly string[]> = {
  WHATSAPP: ['dossier.quickTemplates.WHATSAPP_1', 'dossier.quickTemplates.WHATSAPP_2'],
  PHONE_CALL: ['dossier.quickTemplates.PHONE_1', 'dossier.quickTemplates.PHONE_2'],
  EMAIL: ['dossier.quickTemplates.EMAIL_1', 'dossier.quickTemplates.EMAIL_2'],
  QUOTE_ESTIMATE: ['dossier.quickTemplates.QUOTE_1'],
  FOLLOW_UP_SCHEDULED: ['dossier.quickTemplates.FOLLOWUP_1'],
  NOTE: ['dossier.quickTemplates.NOTE_1'],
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

const KNOWN_ACTIVITY_TYPES = new Set([
  'WHATSAPP',
  'PHONE_CALL',
  'EMAIL',
  'QUOTE_ESTIMATE',
  'FOLLOW_UP_SCHEDULED',
  'NOTE',
  'STATUS_CHANGE',
  'CONVERSION',
]);

export function LeadDossierWorkspace({ leadId, role, backHref }: LeadDossierWorkspaceProps) {
  const locale = useLocale();
  const intlTag = LOCALE_META[normalizeLocale(locale)].intlTag;
  const t = useTranslations('clinical.crm');
  const tCommon = useTranslations('common');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const basePath = role === 'ADMIN' ? '/admin/leads' : '/manager/leads';
  const caseBasePath = role === 'ADMIN' ? '/admin/cases' : '/manager/cases';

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

  const getLostReasonLabel = useCallback(
    (r: string) =>
      (LEAD_LOST_REASONS as readonly string[]).includes(r)
        ? t(`lostReasons.${r}`)
        : localizeEnumLabel(r, tEnums, 'label'),
    [t, tEnums]
  );

  const getSpecialtyLabel = useCallback(
    (s: string) =>
      MVT_SPECIALTY_OPTIONS.some((o) => o.value === s)
        ? t(`specialties.${s}`)
        : localizeEnumLabel(s, tEnums, 'label'),
    [t, tEnums]
  );

  const getTravelWindowLabel = useCallback(
    (w: string) =>
      (PREFERRED_TRAVEL_WINDOWS as readonly string[]).includes(w)
        ? t(`travelWindows.${w}`)
        : localizeEnumLabel(w, tEnums, 'label'),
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

  const [lead, setLead] = useState<LeadRecord | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateMatchItem[]>([]);
  const [hospitals, setHospitals] = useState<HospitalDirectoryItem[]>([]);
  const [doctors, setDoctors] = useState<DoctorDirectoryItem[]>([]);
  const [coordinators, setCoordinators] = useState<CoordinatorOption[]>([]);
  const [partners, setPartners] = useState<ReferralPartnerOption[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [showScoreBreakdown, setShowScoreBreakdown] = useState(false);

  // Right-rail triage & quote form state (per-field dirty tracking across activity refreshes)
  const dirtyFieldsRef = useRef<Set<RightRailField>>(new Set());
  const [dirtyCount, setDirtyCount] = useState(0);
  const [targetStatus, setTargetStatus] = useState('NEW');
  const [targetHospitalId, setTargetHospitalId] = useState('');
  const [targetDoctorId, setTargetDoctorId] = useState('');
  const [specialtyInterest, setSpecialtyInterest] = useState('');
  const [urgencyLevel, setUrgencyLevel] = useState('ROUTINE');
  const [preferredTravelWindow, setPreferredTravelWindow] = useState('');
  const [preliminaryQuoteUsd, setPreliminaryQuoteUsd] = useState('');
  const [preliminaryQuoteNotes, setPreliminaryQuoteNotes] = useState('');
  const [referralPartnerId, setReferralPartnerId] = useState('');
  const [assignedManagerId, setAssignedManagerId] = useState('');
  const [hasDiagnosticReports, setHasDiagnosticReports] = useState(false);
  const [passportReady, setPassportReady] = useState(false);
  const [nextFollowUpAt, setNextFollowUpAt] = useState('');
  const [lostReason, setLostReason] = useState('');
  const [lostNotes, setLostNotes] = useState('');

  // Composer state (collapsed by default for progressive disclosure)
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [activityType, setActivityType] = useState<string>('WHATSAPP');
  const [activitySummary, setActivitySummary] = useState('');
  const [activityDueAt, setActivityDueAt] = useState('');
  const [markResponded, setMarkResponded] = useState(false);

  // Action busy flags
  const [claiming, setClaiming] = useState(false);
  const [savingTriage, setSavingTriage] = useState(false);
  const [loggingActivity, setLoggingActivity] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingDossierConfirm | null>(null);

  // Convert Modal state
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertInitialMode, setConvertInitialMode] = useState<'NEW_PATIENT' | 'EXISTING_PATIENT'>(
    'NEW_PATIENT'
  );
  const [preselectedPatientId, setPreselectedPatientId] = useState<string | undefined>(undefined);

  const hydrateRightRail = useCallback((loaded: LeadRecord, forceAll: boolean) => {
    const dirty = dirtyFieldsRef.current;
    const shouldSync = (field: RightRailField) => forceAll || !dirty.has(field);

    if (shouldSync('status')) setTargetStatus(loaded.status);
    if (shouldSync('targetHospitalId')) setTargetHospitalId(loaded.targetHospitalId || '');
    if (shouldSync('targetDoctorId')) setTargetDoctorId(loaded.targetDoctorId || '');
    if (shouldSync('specialtyInterest')) setSpecialtyInterest(loaded.specialtyInterest || '');
    if (shouldSync('urgencyLevel')) setUrgencyLevel(loaded.urgencyLevel || 'ROUTINE');
    if (shouldSync('preferredTravelWindow')) {
      setPreferredTravelWindow(loaded.preferredTravelWindow || '');
    }
    if (shouldSync('preliminaryQuoteUsd')) {
      setPreliminaryQuoteUsd(
        loaded.preliminaryQuoteUsd !== null && loaded.preliminaryQuoteUsd !== undefined
          ? String(loaded.preliminaryQuoteUsd)
          : ''
      );
    }
    if (shouldSync('preliminaryQuoteNotes')) {
      setPreliminaryQuoteNotes(loaded.preliminaryQuoteNotes || '');
    }
    if (shouldSync('referralPartnerId')) setReferralPartnerId(loaded.referralPartnerId || '');
    if (shouldSync('assignedManagerId')) setAssignedManagerId(loaded.assignedManagerId || '');
    if (shouldSync('hasDiagnosticReports')) {
      setHasDiagnosticReports(Boolean(loaded.hasDiagnosticReports));
    }
    if (shouldSync('passportReady')) setPassportReady(Boolean(loaded.passportReady));
    if (shouldSync('nextFollowUpAt')) {
      setNextFollowUpAt(toDateTimeLocalInput(loaded.nextFollowUpAt));
    }
    if (shouldSync('lostReason')) setLostReason(loaded.lostReason || '');
    if (shouldSync('lostNotes')) setLostNotes(loaded.lostNotes || '');

    if (forceAll) {
      dirtyFieldsRef.current.clear();
      setDirtyCount(0);
    }
  }, []);

  const fetchDossier = useCallback(
    async (options: { hydrateScope: HydrateScope; silent?: boolean } = { hydrateScope: 'ALL' }) => {
      if (!options.silent) setLoading(true);
      setLoadError(null);
      try {
        const res = await fetch(`/api/v1/leads/${leadId}`);
        const json = await res.json();
        if (!res.ok || !json.success) {
          const msg = translateApiError(json?.error ?? json, tErrors, t('dossier.loadFailed'));
          setLoadError(msg);
          return;
        }

        const loadedLead = json.data.lead as LeadRecord;
        setLead(loadedLead);
        setDuplicates((json.data.potentialDuplicates || []) as DuplicateMatchItem[]);
        setHospitals((json.data.availableHospitals || []) as HospitalDirectoryItem[]);
        setDoctors((json.data.availableDoctors || []) as DoctorDirectoryItem[]);
        setCoordinators((json.data.availableCoordinators || []) as CoordinatorOption[]);

        hydrateRightRail(loadedLead, options.hydrateScope === 'ALL');
      } catch {
        setLoadError(t('dossier.loadNetError'));
      } finally {
        if (!options.silent) setLoading(false);
      }
    },
    [leadId, hydrateRightRail, t, tErrors]
  );

  const fetchPartners = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/referral-partners?activeOnly=true');
      if (!res.ok) return;
      const json = await res.json();
      if (json.success) {
        setPartners(json.data?.partners || []);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchDossier({ hydrateScope: 'ALL' });
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchDossier]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchPartners();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchPartners]);

  useEffect(() => {
    const initTimer = setTimeout(() => setNowMs(Date.now()), 0);
    const interval = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, []);

  const duplicatePatients = useMemo(
    () => duplicates.filter((d) => d.kind === 'PATIENT'),
    [duplicates]
  );
  const duplicateLeads = useMemo(
    () => duplicates.filter((d) => d.kind === 'LEAD'),
    [duplicates]
  );

  const whatsappHref = useMemo(() => {
    if (!lead) return null;
    const candidate =
      lead.whatsappUrl ||
      buildWhatsAppFollowUpUrl({
        phone: lead.whatsappNumber || lead.phone,
        fullName: lead.fullName,
        referenceNo: lead.referenceNo,
        coordinatorName: lead.assignedManager?.fullName,
        specialty: lead.specialtyInterest,
      });
    if (candidate && candidate.startsWith('https://wa.me/')) {
      return candidate;
    }
    return null;
  }, [lead]);

  const filteredDoctors = useMemo(() => {
    if (!targetHospitalId) return doctors;
    return doctors.filter((d) => d.hospitalId === targetHospitalId);
  }, [doctors, targetHospitalId]);

  const hospitalOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('dossier.unassignedHospital') },
      ...hospitals.map((h) => ({
        value: h.id,
        label: h.name,
        description: [h.city, h.accreditation].filter(Boolean).join(' · ') || undefined,
      })),
    ],
    [hospitals, t]
  );

  const doctorOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('dossier.unassignedDoctor') },
      ...filteredDoctors.map((d) => ({
        value: d.id,
        label: formatDoctorDisplayName(d.fullName),
        description: [d.specialisation?.name, d.qualification].filter(Boolean).join(' · ') || undefined,
      })),
    ],
    [filteredDoctors, t]
  );

  const partnerOptions: SelectOption[] = useMemo(() => {
    const options: SelectOption[] = partners.map((p) => ({
      value: p.id,
      label: `${p.name} (${p.code})`,
    }));

    const assignedPartner = lead?.referralPartner;
    if (assignedPartner && !partners.some((p) => p.id === assignedPartner.id)) {
      options.unshift({
        value: assignedPartner.id,
        label: `${assignedPartner.name} (${assignedPartner.code} — ${t('dossier.inactiveSuffix')})`,
      });
    }

    return [{ value: '', label: t('dossier.directNoPartner') }, ...options];
  }, [partners, lead?.referralPartner, t]);

  const statusOptions: SelectOption[] = useMemo(
    () =>
      LEAD_STATUSES.filter((s) => s !== 'CONVERTED' || lead?.status === 'CONVERTED').map((s) => ({
        value: s,
        label: getStatusLabel(s),
      })),
    [lead?.status, getStatusLabel]
  );

  const transitionGuard = useMemo(() => {
    if (!lead || targetStatus === lead.status) return { allowed: true as const };
    const parsedQuote = preliminaryQuoteUsd.trim() ? Number(preliminaryQuoteUsd) : null;
    return validateLeadStatusTransition({
      currentStatus: lead.status,
      nextStatus: targetStatus,
      lostReason: lostReason || null,
      preliminaryQuoteUsd: parsedQuote !== null && Number.isFinite(parsedQuote) ? parsedQuote : null,
      targetHospitalId: targetHospitalId || null,
    });
  }, [lead, targetStatus, lostReason, preliminaryQuoteUsd, targetHospitalId]);

  const translatedGuardReason = useMemo(() => {
    if (transitionGuard.allowed) return null;
    const key = GUARDRAIL_MSG_TO_KEY[transitionGuard.reason];
    return key ? t(key) : transitionGuard.reason;
  }, [transitionGuard, t]);

  const executeClaim = async () => {
    if (!lead) return;
    setClaiming(true);
    try {
      const res = await fetch(`/api/v1/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CLAIM' }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json?.error ?? json, tErrors, t('dossier.claimFailed')));
        return;
      }
      toast.success(t('dossier.claimSuccess'));
      await fetchDossier({ hydrateScope: 'NONE', silent: true });
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('dossier.claimNetError')));
    } finally {
      setClaiming(false);
      setPendingConfirm(null);
    }
  };

  const handleClaim = () => {
    if (!lead) return;
    setPendingConfirm({ kind: 'CLAIM' });
  };

  const handleLogActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lead) return;
    if (activitySummary.trim().length < 2) {
      toast.error(t('dossier.summaryMinError'));
      return;
    }

    setLoggingActivity(true);
    try {
      const dueIso = activityDueAt ? new Date(activityDueAt).toISOString() : null;
      const res = await fetch(`/api/v1/leads/${lead.id}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activityType,
          summary: activitySummary.trim(),
          ...(dueIso ? { dueAt: dueIso, nextFollowUpAt: dueIso } : {}),
          ...(markResponded ? { markResponded: true } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json?.error ?? json, tErrors, t('dossier.logFailed')));
        return;
      }

      toast.success(t('dossier.logSuccess'));
      setActivitySummary('');
      setActivityDueAt('');
      setMarkResponded(false);
      setIsComposerOpen(false);
      await fetchDossier({ hydrateScope: 'NONE', silent: true });
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('dossier.logNetError')));
    } finally {
      setLoggingActivity(false);
    }
  };

  const handleCompleteFollowUp = async (activityId: string) => {
    if (!lead) return;
    setCompletingId(activityId);
    try {
      const res = await fetch(`/api/v1/leads/${lead.id}/activities`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activityId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json?.error ?? json, tErrors, t('dossier.followUpCompleteFailed')));
        return;
      }
      toast.success(t('dossier.followUpCompleteSuccess'));
      await fetchDossier({ hydrateScope: 'NONE', silent: true });
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('dossier.followUpCompleteNetError')));
    } finally {
      setCompletingId(null);
    }
  };

  const isDirty = dirtyCount > 0 || activitySummary.trim().length > 0;
  useUnsavedChangesGuard(isDirty, t('dossier.unsavedGuard'));

  const executeSaveTriage = async (payload: Record<string, unknown>) => {
    if (!lead) return;
    setSavingTriage(true);
    try {
      const res = await fetch(`/api/v1/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json?.error ?? json, tErrors, t('dossier.saveTriageFailed')));
        return;
      }

      dirtyFieldsRef.current.clear();
      setDirtyCount(0);
      toast.success(t('dossier.saveTriageSuccess'), t('dossier.saveTriageTitle'));
      await fetchDossier({ hydrateScope: 'ALL', silent: true });
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('dossier.saveTriageNetError')));
    } finally {
      setSavingTriage(false);
      setPendingConfirm(null);
    }
  };

  const handleSaveTriage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lead) return;
    if (!transitionGuard.allowed) {
      toast.error(translatedGuardReason || transitionGuard.reason, t('dossier.stageGuardrailTitle'));
      return;
    }

    const dirty = dirtyFieldsRef.current;
    if (dirty.size === 0) {
      toast.info(t('dossier.noUnsavedChanges'));
      return;
    }

    const payload: Record<string, unknown> = {};
    if (dirty.has('status')) payload.status = targetStatus;
    if (dirty.has('targetHospitalId')) payload.targetHospitalId = targetHospitalId || null;
    if (dirty.has('targetDoctorId')) payload.targetDoctorId = targetDoctorId || null;
    if (dirty.has('specialtyInterest')) payload.specialtyInterest = specialtyInterest || null;
    if (dirty.has('urgencyLevel')) payload.urgencyLevel = urgencyLevel;
    if (dirty.has('preferredTravelWindow')) {
      payload.preferredTravelWindow = preferredTravelWindow || null;
    }
    if (dirty.has('preliminaryQuoteUsd')) {
      payload.preliminaryQuoteUsd = preliminaryQuoteUsd.trim() ? Number(preliminaryQuoteUsd) : null;
    }
    if (dirty.has('preliminaryQuoteNotes')) {
      payload.preliminaryQuoteNotes = preliminaryQuoteNotes.trim() || null;
    }
    if (dirty.has('referralPartnerId')) payload.referralPartnerId = referralPartnerId || null;
    if (role === 'ADMIN' && dirty.has('assignedManagerId')) {
      payload.assignedManagerId = assignedManagerId || null;
    }
    if (dirty.has('hasDiagnosticReports')) payload.hasDiagnosticReports = hasDiagnosticReports;
    if (dirty.has('passportReady')) payload.passportReady = passportReady;
    if (dirty.has('nextFollowUpAt')) {
      payload.nextFollowUpAt = nextFollowUpAt ? new Date(nextFollowUpAt).toISOString() : null;
    }
    if (dirty.has('lostReason') || (dirty.has('status') && targetStatus === 'LOST')) {
      payload.lostReason = targetStatus === 'LOST' ? lostReason || null : null;
    }
    if (dirty.has('lostNotes') || (dirty.has('status') && targetStatus === 'LOST')) {
      payload.lostNotes = targetStatus === 'LOST' ? lostNotes.trim() || null : null;
    }

    if (Object.keys(payload).length === 0) {
      toast.info(t('dossier.noUnsavedChanges'));
      return;
    }

    const stageChanged = dirty.has('status') && targetStatus !== lead.status;
    const ownerChanged =
      role === 'ADMIN' &&
      dirty.has('assignedManagerId') &&
      (assignedManagerId || '') !== (lead.assignedManagerId || '');

    if (stageChanged || ownerChanged) {
      setPendingConfirm({
        kind: 'SAVE_TRIAGE',
        payload,
        stageChanged,
        ownerChanged,
      });
      return;
    }

    await executeSaveTriage(payload);
  };

  const markFieldDirty = (field: RightRailField) => {
    if (!dirtyFieldsRef.current.has(field)) {
      dirtyFieldsRef.current.add(field);
      setDirtyCount(dirtyFieldsRef.current.size);
    }
  };

  if (loading) {
    return (
      <Card className="py-20 text-center">
        <div className="inline-flex items-center gap-2.5 text-xs text-surface-500">
          <div
            role="status"
            className="w-4 h-4 border-2 border-primary-600 border-t-transparent rounded-full animate-spin"
          >
            <span className="sr-only">{t('dossier.loading')}</span>
          </div>
          <span>{t('dossier.loading')}</span>
        </div>
      </Card>
    );
  }

  if (loadError || !lead) {
    return (
      <Card className="p-8 text-center space-y-4">
        <p className="text-sm font-medium text-danger-700">{loadError || t('dossier.notFound')}</p>
        <Link
          href={backHref}
          className="inline-flex items-center gap-2 min-h-11 px-4 rounded-md bg-white border border-surface-400 text-xs font-medium text-surface-700 hover:bg-surface-50"
        >
          <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
          <span>{t('dossier.backToLeadsPipeline')}</span>
        </Link>
      </Card>
    );
  }

  const isLockedConverted = lead.status === 'CONVERTED';

  return (
    <div className="space-y-5">
      {/* ─── Dossier Header ─────────────────────────────────────────── */}
      <div className="pb-5 border-b border-surface-200 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 min-h-11 px-2 -ms-2 rounded-md text-[13px] font-medium text-surface-600 hover:text-surface-900 hover:bg-surface-100 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
            <span>{t('dossier.backToPipeline')}</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {!lead.assignedManagerId && !isLockedConverted && lead.status !== 'LOST' && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                isLoading={claiming}
                onClick={handleClaim}
              >
                <UserCheck className="w-4 h-4" aria-hidden="true" />
                <span>{t('dossier.claimLead')}</span>
              </Button>
            )}

            {whatsappHref && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-md bg-white hover:bg-success-50 text-success-800 text-[13px] font-medium border border-success-300 transition-colors"
              >
                <MessageCircle className="w-4 h-4 text-success-600" aria-hidden="true" />
                <span>{t('dossier.openWhatsApp')}</span>
                <ExternalLink className="w-3.5 h-3.5 text-success-600/80" aria-hidden="true" />
              </a>
            )}

            {isLockedConverted && lead.convertedCaseId ? (
              <Link
                href={`${caseBasePath}/${lead.convertedCaseId}`}
                className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-[13px] font-medium border border-primary-700/20 shadow-2xs transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>{t('dossier.viewConvertedCase')}</span>
              </Link>
            ) : (
              lead.status !== 'LOST' && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setConvertInitialMode('NEW_PATIENT');
                    setPreselectedPatientId(undefined);
                    setConvertModalOpen(true);
                  }}
                >
                  <UserPlus className="w-4 h-4" aria-hidden="true" />
                  <span>{t('dossier.convertBtn')}</span>
                </Button>
              )
            )}
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">
                {lead.fullName}
              </h1>
              <span className="font-mono text-xs text-surface-500 tabular-nums">
                {lead.referenceNo}
              </span>
            </div>

            <p className="text-[13px] text-surface-600">
              {lead.nationality}
              {lead.countryOfResidence
                ? ` ${t('dossier.residesIn', { country: lead.countryOfResidence })}`
                : ''}
              {lead.preferredLanguage
                ? ` · ${t('dossier.languageMeta', { language: getLanguageLabel(lead.preferredLanguage) })}`
                : ''}
              {lead.assignedManager
                ? ` · ${t('dossier.coordinatorMeta', { name: lead.assignedManager.fullName })}`
                : ` · ${t('dossier.unassignedPool')}`}
            </p>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <LeadStatusBadge status={lead.status} />
              <LeadTemperatureBadge temperature={lead.temperature} score={lead.leadScore} />
              <LeadSlaBadge
                firstResponseDueAt={lead.firstResponseDueAt}
                firstRespondedAt={lead.firstRespondedAt}
                status={lead.status}
                slaState={lead.slaState}
                nowMs={nowMs}
              />
            </div>
          </div>

          {lead.scoreBreakdown && lead.scoreBreakdown.length > 0 && (
            <button
              type="button"
              aria-expanded={showScoreBreakdown}
              onClick={() => setShowScoreBreakdown((prev) => !prev)}
              className="self-start md:self-end inline-flex items-center gap-1.5 min-h-11 px-3 rounded-md bg-white border border-surface-300 hover:border-surface-400 hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
              <span>
                {showScoreBreakdown ? t('dossier.hideScoreBreakdown') : t('dossier.scoreBreakdown')}
              </span>
            </button>
          )}
        </div>

        {showScoreBreakdown && lead.scoreBreakdown && (
          <div className="p-3.5 rounded-lg bg-surface-50 border border-surface-200">
            <p className="text-xs font-semibold text-surface-800 mb-2">
              {t('dossier.scoreBreakdownHeading', { score: lead.leadScore })}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {lead.scoreBreakdown.map((item) => (
                <Badge key={item} variant="default" size="sm">
                  {item}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ─── Duplicate Detection Banner ─────────────────────────────── */}
      {(duplicatePatients.length > 0 || duplicateLeads.length > 0) && (
        <Card className="border-warning-300 bg-warning-50/40 p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-warning-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-semibold text-warning-900">
                {t('dossier.duplicateTitle')}
              </h2>
              <p className="text-xs text-warning-800 mt-0.5">
                {t('dossier.duplicateDesc')}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {duplicatePatients.map((pat) => (
              <div
                key={`pat-${pat.id}`}
                className="p-3 rounded-md bg-white border border-warning-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-xs">
                  <div className="flex items-center gap-2">
                    <Badge variant="primary" size="sm">
                      {t('dossier.existingPatientBadge')}
                    </Badge>
                    <span className="font-semibold text-surface-900">{pat.fullName}</span>
                    <span className="text-surface-500">
                      ({localizeEnumLabel(pat.status, tEnums, 'status')})
                    </span>
                  </div>
                  <p className="text-surface-600 mt-1">
                    {[
                      pat.maskedEmail,
                      pat.maskedPhone,
                    ]
                      .filter(Boolean)
                      .join(' · ')}{' '}
                    · {t('dossier.matchedByLabel', { fields: formatMatchedBy(pat.matchedBy) })}
                  </p>
                </div>

                {!isLockedConverted && lead.status !== 'LOST' && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setConvertInitialMode('EXISTING_PATIENT');
                      setPreselectedPatientId(pat.id);
                      setConvertModalOpen(true);
                    }}
                  >
                    {t('dossier.convertUnderExisting')}
                  </Button>
                )}
              </div>
            ))}

            {duplicateLeads.map((dupLead) => (
              <div
                key={`lead-${dupLead.id}`}
                className="p-3 rounded-md bg-white border border-warning-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-xs">
                  <div className="flex items-center gap-2">
                    <Badge variant="warning" size="sm">
                      {t('dossier.relatedLeadBadge')}
                    </Badge>
                    <span className="font-mono text-surface-600">{dupLead.referenceNo}</span>
                    <span className="font-semibold text-surface-900">{dupLead.fullName}</span>
                    <span className="text-surface-500">({getStatusLabel(dupLead.status)})</span>
                  </div>
                  <p className="text-surface-600 mt-1">
                    {[dupLead.maskedEmail, dupLead.maskedPhone].filter(Boolean).join(' · ')} ·{' '}
                    {t('dossier.matchedByLabel', { fields: formatMatchedBy(dupLead.matchedBy) })}
                  </p>
                </div>

                <Link
                  href={`${basePath}/${dupLead.id}`}
                  className="inline-flex items-center justify-center min-h-11 px-3 rounded-md bg-white border border-surface-400 hover:bg-surface-50 text-xs font-medium text-surface-700 shrink-0"
                >
                  {t('dossier.openLead')}
                </Link>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* ─── Main 2/3 + 1/3 Dossier Grid ────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left Column: Intake Summary + Composer + Activity Timeline */}
        <div className="lg:col-span-2 space-y-5">
          {/* Contact & Clinical Summary (Hairline-First, zero nested boxes) */}
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-surface-200 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                {t('dossier.intakeProfileTitle')}
              </h2>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="default" size="sm">
                  {getSourceLabel(lead.source)}
                </Badge>
                {lead.referralPartner && (
                  <Badge variant="primary" size="sm">
                    {lead.referralPartner.name} ({lead.referralPartner.code})
                  </Badge>
                )}
              </div>
            </div>

            {/* Direct Contact Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-surface-200 border-b border-surface-200 text-xs">
              <div className="bg-surface-50/70 px-5 py-3 min-w-0">
                <p className="text-surface-500 font-medium flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                  <span>{t('dossier.emailLabel')}</span>
                </p>
                {lead.email ? (
                  <a
                    href={`mailto:${lead.email}`}
                    className="block text-[13px] font-medium text-primary-700 hover:text-primary-800 mt-1 truncate"
                    title={lead.email}
                  >
                    {lead.email}
                  </a>
                ) : (
                  <p className="text-[13px] text-surface-500 mt-1">—</p>
                )}
              </div>
              <div className="bg-surface-50/70 px-5 py-3 min-w-0">
                <p className="text-surface-500 font-medium flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                  <span>{t('dossier.phoneLabel')}</span>
                </p>
                {lead.phone ? (
                  <a
                    href={`tel:${lead.phone}`}
                    className="block text-[13px] font-medium text-surface-900 hover:text-primary-700 mt-1 tabular-nums truncate"
                  >
                    {lead.phone}
                  </a>
                ) : (
                  <p className="text-[13px] text-surface-500 mt-1">—</p>
                )}
              </div>
              <div className="bg-surface-50/70 px-5 py-3 min-w-0">
                <p className="text-surface-500 font-medium flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                  <span>{t('dossier.whatsappLabel')}</span>
                </p>
                <p className="text-[13px] font-medium text-surface-900 mt-1 tabular-nums truncate">
                  {lead.whatsappNumber || lead.phone || '—'}
                </p>
              </div>
            </div>

            {/* Commercial & Timestamp Ledger Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-surface-200 border-b border-surface-200 text-xs">
              <div className="bg-white px-5 py-3">
                <p className="text-surface-500 font-medium">{t('dossier.declaredBudgetLabel')}</p>
                <p className="text-sm font-semibold text-surface-900 mt-0.5 tabular-nums">
                  {formatCurrencyUsd(lead.estimatedBudgetUsd, intlTag)}
                </p>
              </div>
              <div className="bg-white px-5 py-3">
                <p className="text-surface-500 font-medium">{t('dossier.preliminaryQuoteLabel')}</p>
                <p className="text-sm font-semibold text-primary-700 mt-0.5 tabular-nums">
                  {formatCurrencyUsd(lead.preliminaryQuoteUsd, intlTag)}
                </p>
              </div>
              <div className="bg-white px-5 py-3">
                <p className="text-surface-500 font-medium">{t('dossier.createdLabel')}</p>
                <p className="text-sm font-medium text-surface-800 mt-0.5 tabular-nums">
                  {formatDateTimeShort(lead.createdAt, locale)}
                </p>
              </div>
            </div>

            {/* Open Medical Condition Summary */}
            <div className="px-5 py-4 space-y-3">
              <p className="text-xs font-medium text-surface-500">
                {t('dossier.conditionSummaryLabel')}
              </p>
              <p className="text-sm text-surface-800 leading-relaxed whitespace-pre-wrap max-w-prose">
                {lead.medicalCondition}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant={lead.hasDiagnosticReports ? 'success' : 'default'} size="sm">
                    {lead.hasDiagnosticReports
                      ? t('dossier.diagnosticsReady')
                      : t('dossier.diagnosticsPending')}
                  </Badge>
                  <Badge variant={lead.passportReady ? 'success' : 'default'} size="sm">
                    {lead.passportReady
                      ? t('dossier.passportReady')
                      : t('dossier.passportPending')}
                  </Badge>
                  {lead.preferredTravelWindow && (
                    <Badge variant="info" size="sm">
                      {getTravelWindowLabel(lead.preferredTravelWindow)}
                    </Badge>
                  )}
                </div>
                {(lead.utmSource || lead.utmMedium || lead.utmCampaign) && (
                  <p className="text-xs text-surface-500 font-mono truncate max-w-full">
                    {t('dossier.utmAttribution', {
                      utm: [lead.utmSource, lead.utmMedium, lead.utmCampaign]
                        .filter(Boolean)
                        .join(' / '),
                    })}
                  </p>
                )}
              </div>
            </div>
          </Card>

          {/* Activity & Touchpoint Composer */}
          <Card padding="none">
            <div className="px-5 py-3.5 border-b border-surface-200 rounded-t-lg flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                  {t('dossier.composerTitle')}
                </h2>
                <p className="text-[13px] text-surface-500 mt-0.5">
                  {t('dossier.composerSubtitle')}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant={isComposerOpen ? 'secondary' : 'primary'}
                aria-expanded={isComposerOpen}
                onClick={() => setIsComposerOpen((prev) => !prev)}
              >
                {isComposerOpen ? (
                  <>
                    <X className="w-4 h-4" aria-hidden="true" />
                    <span>{tCommon('actions.close')}</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>{t('dossier.logTouchpointBtn')}</span>
                  </>
                )}
              </Button>
            </div>

            {isComposerOpen && (
              <form onSubmit={handleLogActivity} className="p-5 space-y-4 bg-surface-50/40">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {COMPOSER_TYPES.map((item) => {
                    const Icon = item.Icon;
                    const active = activityType === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => setActivityType(item.value)}
                        className={`min-h-11 px-3 rounded-md border text-xs font-medium flex items-center gap-2 transition-colors ${
                          active
                            ? 'bg-primary-50 border-primary-300 text-primary-900'
                            : 'bg-white border-surface-200 text-surface-700 hover:bg-surface-50'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{t(item.labelKey)}</span>
                      </button>
                    );
                  })}
                </div>

                {(QUICK_SUMMARY_TEMPLATE_KEYS[activityType] || []).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {(QUICK_SUMMARY_TEMPLATE_KEYS[activityType] || []).map((tplKey) => {
                      const tplText = t(tplKey);
                      return (
                        <button
                          key={tplKey}
                          type="button"
                          onClick={() => setActivitySummary(tplText)}
                          className="inline-flex items-center min-h-11 px-2.5 py-1 rounded-md bg-surface-100 hover:bg-surface-200 text-xs font-medium text-surface-700 transition-colors"
                        >
                          + {tplText}
                        </button>
                      );
                    })}
                  </div>
                )}

                <Input
                  label={t('dossier.touchpointSummaryLabel')}
                  required
                  value={activitySummary}
                  onChange={(e) => setActivitySummary(e.target.value)}
                  placeholder={t('dossier.touchpointPlaceholder')}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
                  <DatePicker
                    label={
                      activityType === 'FOLLOW_UP_SCHEDULED'
                        ? t('dossier.dueDateTimeLabel')
                        : t('dossier.scheduleFollowUpLabel')
                    }
                    includeTime
                    value={activityDueAt}
                    onChange={(val) => setActivityDueAt(val)}
                  />

                  {(activityType === 'NOTE' || activityType === 'FOLLOW_UP_SCHEDULED') &&
                  !lead.firstRespondedAt ? (
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-surface-700 min-h-11 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={markResponded}
                        onChange={(e) => setMarkResponded(e.target.checked)}
                        className="w-4 h-4 rounded accent-primary-600"
                      />
                      <span>{t('dossier.markSlaResponded')}</span>
                    </label>
                  ) : (
                    <div className="flex justify-end">
                      <Button type="submit" isLoading={loggingActivity} className="w-full sm:w-auto">
                        {t('dossier.logTouchpointBtn')}
                      </Button>
                    </div>
                  )}
                </div>

                {(activityType === 'NOTE' || activityType === 'FOLLOW_UP_SCHEDULED') &&
                  !lead.firstRespondedAt && (
                    <div className="flex justify-end">
                      <Button type="submit" isLoading={loggingActivity}>
                        {t('dossier.logTouchpointBtn')}
                      </Button>
                    </div>
                  )}
              </form>
            )}
          </Card>

          {/* Activity & Follow-Up Checklist Timeline (flat hairline rows) */}
          <Card padding="none" className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-surface-200 flex items-center justify-between">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                {t('dossier.timelineTitle')}
              </h2>
              <Badge variant="default" className="tabular-nums">
                {t('dossier.eventsCount', { count: (lead.activities || []).length })}
              </Badge>
            </div>

            {!lead.activities || lead.activities.length === 0 ? (
              <p className="text-xs text-surface-500 py-8 px-5 text-center">
                {t('dossier.emptyActivities')}
              </p>
            ) : (
              <div className="divide-y divide-surface-100">
                {lead.activities.map((act) => {
                  const hasFollowUpTask = Boolean(act.dueAt);
                  const isCompleted = Boolean(act.completedAt);

                  return (
                    <div key={act.id} className="px-5 py-3.5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={
                              act.activityType === 'CONVERSION'
                                ? 'success'
                                : act.activityType === 'FOLLOW_UP_SCHEDULED'
                                ? 'warning'
                                : 'primary'
                            }
                            size="sm"
                          >
                            {KNOWN_ACTIVITY_TYPES.has(act.activityType)
                              ? t(`activityTypes.${act.activityType}`)
                              : localizeEnumLabel(act.activityType, tEnums, 'label')}
                          </Badge>
                          <span className="text-xs font-medium text-surface-700">
                            {act.actor?.fullName || t('dossier.systemActor')}
                          </span>
                        </div>
                        <span className="text-xs text-surface-500 tabular-nums">
                          {formatDateTimeShort(act.createdAt, locale)}
                        </span>
                      </div>

                      <p className="text-sm text-surface-900 leading-relaxed">{act.summary}</p>

                      {hasFollowUpTask && (
                        <div className="pt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-surface-600 tabular-nums">
                            {t('dossier.duePrefix', { date: formatDateTimeShort(act.dueAt, locale) })}
                            {isCompleted && act.completedAt
                              ? ` · ${t('dossier.completedSuffix', {
                                  date: formatDateTimeShort(act.completedAt, locale),
                                })}`
                              : ''}
                          </span>
                          {isCompleted ? (
                            <Badge variant="success" size="sm">
                              {t('dossier.completedBadge')}
                            </Badge>
                          ) : (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              isLoading={completingId === act.id}
                              onClick={() => void handleCompleteFollowUp(act.id)}
                            >
                              {t('dossier.markCompleteBtn')}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        {/* Right Rail: Flattened Inspector Sheet (zero nested bordered boxes) */}
        <div className="lg:col-span-1 lg:sticky lg:top-[4.5rem]">
          <Card padding="none">
            <div className="px-5 py-3.5 border-b border-surface-200 bg-surface-50/50 rounded-t-lg">
              <h2 className="text-[15px] font-semibold text-surface-900">
                {t('dossier.rightRailTitle')}
              </h2>
              <p className="text-[13px] text-surface-500 mt-0.5">
                {t('dossier.rightRailSubtitle')}
              </p>
            </div>

            {isLockedConverted && (
              <div className="mx-4 mt-4 p-3 rounded-md bg-success-50 border border-success-200 text-xs text-success-900">
                {t('dossier.convertedLockedNotice')}
              </div>
            )}

            <form onSubmit={handleSaveTriage} className="divide-y divide-surface-200">
              {/* Section 1: Pipeline & Follow-Up (Open by default) */}
              <details open className="group">
                <summary className="list-none cursor-pointer select-none px-5 py-3 min-h-11 flex items-center justify-between gap-2 text-[13px] font-semibold text-surface-900 hover:bg-surface-50/80 transition-colors">
                  <span className="truncate">{t('dossier.sectionPipelineTitle')}</span>
                  <ChevronDown
                    className="w-4 h-4 text-surface-400 shrink-0 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>

                <div className="px-5 pb-5 pt-1 space-y-3.5">
                  <Select
                    label={t('dossier.pipelineStageLabel')}
                    value={targetStatus}
                    onChange={(val) => {
                      markFieldDirty('status');
                      setTargetStatus(val);
                    }}
                    options={statusOptions}
                    disabled={isLockedConverted}
                  />

                  {targetStatus === 'LOST' && (
                    <div className="p-3 rounded-md bg-danger-50/50 border border-danger-200 space-y-3">
                      <Select
                        label={t('dossier.lostReasonLabel')}
                        required
                        value={lostReason}
                        onChange={(val) => {
                          markFieldDirty('lostReason');
                          setLostReason(val);
                        }}
                        options={[
                          { value: '', label: t('dossier.selectReasonPlaceholder') },
                          ...LEAD_LOST_REASONS.map((r) => ({
                            value: r,
                            label: getLostReasonLabel(r),
                          })),
                        ]}
                        disabled={isLockedConverted}
                      />
                      <div className="space-y-1">
                        <label
                          htmlFor="lost-notes"
                          className="block text-xs font-semibold text-surface-600"
                        >
                          {t('dossier.lostNotesLabel')}
                        </label>
                        <textarea
                          id="lost-notes"
                          rows={2}
                          value={lostNotes}
                          onChange={(e) => {
                            markFieldDirty('lostNotes');
                            setLostNotes(e.target.value);
                          }}
                          disabled={isLockedConverted}
                          className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                        />
                      </div>
                    </div>
                  )}

                  {role === 'ADMIN' ? (
                    <Select
                      label={t('dossier.assignedCoordinatorLabel')}
                      value={assignedManagerId}
                      onChange={(val) => {
                        markFieldDirty('assignedManagerId');
                        setAssignedManagerId(val);
                      }}
                      options={[
                        { value: '', label: t('dossier.unassignedPool') },
                        ...coordinators.map((c) => ({ value: c.id, label: c.fullName })),
                      ]}
                      searchable
                      disabled={isLockedConverted}
                    />
                  ) : (
                    <div className="space-y-1">
                      <span className="block text-xs font-semibold text-surface-600">
                        {t('dossier.ownerCoordinatorLabel')}
                      </span>
                      <div className="min-h-11 px-3 py-2 rounded-md border border-surface-200 bg-surface-50 text-sm text-surface-800 flex items-center">
                        {lead.assignedManager?.fullName || t('dossier.unassignedPool')}
                      </div>
                    </div>
                  )}

                  <DatePicker
                    label={t('dossier.nextFollowUpLabel')}
                    includeTime
                    value={nextFollowUpAt}
                    onChange={(val) => {
                      markFieldDirty('nextFollowUpAt');
                      setNextFollowUpAt(val);
                    }}
                    disabled={isLockedConverted}
                  />
                </div>
              </details>

              {/* Section 2: Clinical Triage & Quote (Collapsed by default) */}
              <details className="group">
                <summary className="list-none cursor-pointer select-none px-5 py-3 min-h-11 flex items-center justify-between gap-2 text-[13px] font-semibold text-surface-900 hover:bg-surface-50/80 transition-colors">
                  <span className="truncate">{t('dossier.sectionTriageQuoteTitle')}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {preliminaryQuoteUsd.trim() ? (
                      <span className="text-xs font-semibold text-primary-700 tabular-nums">
                        {formatCurrencyUsd(Number(preliminaryQuoteUsd), intlTag)}
                      </span>
                    ) : specialtyInterest ? (
                      <span className="text-xs text-surface-500 truncate max-w-[110px]">
                        {getSpecialtyLabel(specialtyInterest)}
                      </span>
                    ) : null}
                    <ChevronDown
                      className="w-4 h-4 text-surface-400 transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </div>
                </summary>

                <div className="px-5 pb-5 pt-1 space-y-3.5">
                  <Select
                    label={t('dossier.targetHospitalLabel')}
                    value={targetHospitalId}
                    onChange={(val) => {
                      markFieldDirty('targetHospitalId');
                      setTargetHospitalId(val);
                      if (
                        val &&
                        targetDoctorId &&
                        !doctors.some((d) => d.id === targetDoctorId && d.hospitalId === val)
                      ) {
                        markFieldDirty('targetDoctorId');
                        setTargetDoctorId('');
                      }
                    }}
                    options={hospitalOptions}
                    searchable
                    disabled={isLockedConverted}
                  />

                  <Select
                    label={t('dossier.targetDoctorLabel')}
                    value={targetDoctorId}
                    onChange={(val) => {
                      markFieldDirty('targetDoctorId');
                      setTargetDoctorId(val);
                    }}
                    options={doctorOptions}
                    searchable
                    disabled={isLockedConverted}
                  />

                  <Input
                    label={t('dossier.preliminaryQuoteUsdLabel')}
                    type="number"
                    min="0"
                    value={preliminaryQuoteUsd}
                    onChange={(e) => {
                      markFieldDirty('preliminaryQuoteUsd');
                      setPreliminaryQuoteUsd(e.target.value);
                    }}
                    placeholder={t('dossier.preliminaryQuotePlaceholder')}
                    disabled={isLockedConverted}
                  />

                  <div className="space-y-1.5">
                    <label
                      htmlFor="quote-notes"
                      className="block text-xs font-semibold text-surface-600"
                    >
                      {t('dossier.quoteBreakdownLabel')}
                    </label>
                    <textarea
                      id="quote-notes"
                      rows={2}
                      value={preliminaryQuoteNotes}
                      onChange={(e) => {
                        markFieldDirty('preliminaryQuoteNotes');
                        setPreliminaryQuoteNotes(e.target.value);
                      }}
                      disabled={isLockedConverted}
                      placeholder={t('dossier.quoteBreakdownPlaceholder')}
                      className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
                    <Select
                      label={t('dossier.specialtyInterestLabel')}
                      value={specialtyInterest}
                      onChange={(val) => {
                        markFieldDirty('specialtyInterest');
                        setSpecialtyInterest(val);
                      }}
                      options={[
                        { value: '', label: t('dossier.generalUnspecified') },
                        ...MVT_SPECIALTY_OPTIONS.map((o) => ({
                          value: o.value,
                          label: t(`specialties.${o.value}`),
                        })),
                      ]}
                      disabled={isLockedConverted}
                    />

                    <Select
                      label={t('dossier.urgencyLevelLabel')}
                      value={urgencyLevel}
                      onChange={(val) => {
                        markFieldDirty('urgencyLevel');
                        setUrgencyLevel(val);
                      }}
                      options={LEAD_URGENCY_LEVELS.map((u) => ({
                        value: u,
                        label: t(`urgencies.${u}`),
                      }))}
                      disabled={isLockedConverted}
                    />

                    <Select
                      label={t('dossier.preferredTravelWindowLabel')}
                      value={preferredTravelWindow}
                      onChange={(val) => {
                        markFieldDirty('preferredTravelWindow');
                        setPreferredTravelWindow(val);
                      }}
                      options={[
                        { value: '', label: t('dossier.notSpecified') },
                        ...PREFERRED_TRAVEL_WINDOWS.map((w) => ({
                          value: w,
                          label: getTravelWindowLabel(w),
                        })),
                      ]}
                      disabled={isLockedConverted}
                    />

                    <Select
                      label={t('dossier.b2bPartnerLabel')}
                      value={referralPartnerId}
                      onChange={(val) => {
                        markFieldDirty('referralPartnerId');
                        setReferralPartnerId(val);
                      }}
                      options={partnerOptions}
                      searchable
                      disabled={isLockedConverted}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-surface-700 min-h-11 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hasDiagnosticReports}
                        onChange={(e) => {
                          markFieldDirty('hasDiagnosticReports');
                          setHasDiagnosticReports(e.target.checked);
                        }}
                        disabled={isLockedConverted}
                        className="w-4 h-4 rounded accent-primary-600"
                      />
                      <span>{t('dossier.reportsUploadedCheck')}</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-surface-700 min-h-11 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={passportReady}
                        onChange={(e) => {
                          markFieldDirty('passportReady');
                          setPassportReady(e.target.checked);
                        }}
                        disabled={isLockedConverted}
                        className="w-4 h-4 rounded accent-primary-600"
                      />
                      <span>{t('dossier.passportReadyCheck')}</span>
                    </label>
                  </div>
                </div>
              </details>

              {!transitionGuard.allowed && (
                <div className="px-5 py-3 bg-warning-50/70 text-xs text-warning-900">
                  {translatedGuardReason}
                </div>
              )}

              {!isLockedConverted && (
                <div className="px-5 py-3.5 bg-surface-50/70 rounded-b-lg flex items-center gap-2">
                  {dirtyCount > 0 && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => hydrateRightRail(lead, true)}
                      disabled={savingTriage}
                    >
                      {t('dossier.resetBtn')}
                    </Button>
                  )}
                  <Button
                    type="submit"
                    fullWidth
                    isLoading={savingTriage}
                    disabled={!transitionGuard.allowed}
                  >
                    {t('dossier.saveTriageBtn')}
                  </Button>
                </div>
              )}
            </form>
          </Card>
        </div>
      </div>

      {/* ─── 1-Click Conversion Modal ───────────────────────────────── */}
      <ConvertLeadModal
        open={convertModalOpen}
        onClose={() => {
          setConvertModalOpen(false);
          void fetchDossier();
        }}
        role={role}
        lead={lead}
        duplicatePatients={duplicatePatients}
        hospitals={hospitals}
        doctors={doctors}
        initialMode={convertInitialMode}
        preselectedPatientId={preselectedPatientId}
      />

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

        if (pendingConfirm.kind === 'CLAIM') {
          const details: ConfirmDialogDetail[] = [
            {
              label: t('dossier.leadNameLabel'),
              value: `${lead.fullName} (${lead.referenceNo})`,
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
              loading={claiming}
              onConfirm={() => void executeClaim()}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        const prevOwnerName = lead.assignedManager?.fullName || t('dossier.unassignedPool');
        const nextOwnerName = assignedManagerId
          ? coordinators.find((c) => c.id === assignedManagerId)?.fullName ||
            t('dossier.unassignedPool')
          : t('dossier.unassignedPool');

        if (pendingConfirm.stageChanged && targetStatus === 'LOST') {
          const details: ConfirmDialogDetail[] = [
            {
              label: t('dossier.leadNameLabel'),
              value: `${lead.fullName} (${lead.referenceNo})`,
            },
            {
              label: t('dossier.lostReasonLabel'),
              value: lostReason ? getLostReasonLabel(lostReason) : t('dossier.notSpecified'),
            },
            {
              label: t('dossier.stageTransitionLabel'),
              value: `${getStatusLabel(lead.status)} → ${getStatusLabel('LOST')}`,
            },
            ...(pendingConfirm.ownerChanged
              ? [
                  {
                    label: t('dossier.assignedCoordinatorLabel'),
                    value: `${prevOwnerName} → ${nextOwnerName}`,
                  },
                ]
              : []),
            ...(lostNotes.trim()
              ? [{ label: t('dossier.lostNotesLabel'), value: lostNotes.trim() }]
              : []),
          ];

          return (
            <ConfirmDialog
              open
              title={t('dossier.confirmLostTitle')}
              message={t('dossier.confirmLostMessage')}
              details={details}
              confirmLabel={t('dossier.confirmLostBtn')}
              variant="danger"
              loading={savingTriage}
              onConfirm={() => void executeSaveTriage(pendingConfirm.payload)}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        if (pendingConfirm.stageChanged) {
          const details: ConfirmDialogDetail[] = [
            {
              label: t('dossier.leadNameLabel'),
              value: `${lead.fullName} (${lead.referenceNo})`,
            },
            {
              label: t('dossier.stageTransitionLabel'),
              value: `${getStatusLabel(lead.status)} → ${getStatusLabel(targetStatus)}`,
            },
            ...(pendingConfirm.ownerChanged
              ? [
                  {
                    label: t('dossier.assignedCoordinatorLabel'),
                    value: `${prevOwnerName} → ${nextOwnerName}`,
                  },
                ]
              : []),
          ];

          return (
            <ConfirmDialog
              open
              title={t('pipeline.confirmStageMove.title')}
              message={t('pipeline.confirmStageMove.msgStandard')}
              details={details}
              confirmLabel={t('pipeline.confirmStageMove.confirmBtn')}
              variant="warning"
              loading={savingTriage}
              onConfirm={() => void executeSaveTriage(pendingConfirm.payload)}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        const details: ConfirmDialogDetail[] = [
          {
            label: t('dossier.leadNameLabel'),
            value: `${lead.fullName} (${lead.referenceNo})`,
          },
          {
            label: t('dossier.ownerCoordinatorLabel'),
            value: `${prevOwnerName} → ${nextOwnerName}`,
          },
        ];

        return (
          <ConfirmDialog
            open
            title={t('dossier.assignedCoordinatorLabel')}
            message={t('dossier.rightRailSubtitle')}
            details={details}
            confirmLabel={tCommon('actions.confirm')}
            variant="primary"
            loading={savingTriage}
            onConfirm={() => void executeSaveTriage(pendingConfirm.payload)}
            onCancel={() => setPendingConfirm(null)}
          />
        );
      })()}
    </div>
  );
}
