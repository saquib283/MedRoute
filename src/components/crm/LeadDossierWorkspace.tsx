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
import { getInitials } from '@/components/chat/ChatPrimitives';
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
  ArrowRightLeft,
  ArrowUpRight,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  FileCheck2,
  FileText,
  History,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Receipt,
  ShieldCheck,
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

function getActivityMeta(activityType: string): {
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  nodeClass: string;
} {
  switch (activityType) {
    case 'WHATSAPP':
      return {
        Icon: MessageCircle,
        nodeClass: 'bg-success-50 text-success-700 border-success-200',
      };
    case 'PHONE_CALL':
      return {
        Icon: Phone,
        nodeClass: 'bg-info-50 text-info-700 border-info-200',
      };
    case 'EMAIL':
      return {
        Icon: Mail,
        nodeClass: 'bg-surface-100 text-surface-700 border-surface-200',
      };
    case 'QUOTE_ESTIMATE':
      return {
        Icon: Receipt,
        nodeClass: 'bg-primary-50 text-primary-700 border-primary-200',
      };
    case 'FOLLOW_UP_SCHEDULED':
      return {
        Icon: CalendarClock,
        nodeClass: 'bg-warning-50 text-warning-700 border-warning-200',
      };
    case 'CONVERSION':
      return {
        Icon: CheckCircle2,
        nodeClass: 'bg-success-50 text-success-700 border-success-200',
      };
    case 'STATUS_CHANGE':
      return {
        Icon: ArrowRightLeft,
        nodeClass: 'bg-surface-100 text-surface-600 border-surface-200',
      };
    default:
      return {
        Icon: FileText,
        nodeClass: 'bg-surface-100 text-surface-600 border-surface-200',
      };
  }
}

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
      <div className="space-y-4 animate-pulse" aria-busy="true">
        <span className="sr-only" role="status">
          {t('dossier.loading')}
        </span>

        {/* Header Skeleton */}
        <div className="pb-4 border-b border-surface-200 space-y-3">
          <div className="h-4 w-28 rounded bg-surface-200/80" />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-full bg-surface-200/80 shrink-0" />
              <div className="space-y-2">
                <div className="h-6 w-52 rounded bg-surface-200" />
                <div className="h-3.5 w-64 rounded bg-surface-200/70" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-10 w-32 rounded-md bg-surface-200/70" />
              <div className="h-10 w-44 rounded-md bg-surface-200" />
            </div>
          </div>
          <div className="flex gap-2">
            <div className="h-6 w-24 rounded-md bg-surface-200/70" />
            <div className="h-6 w-32 rounded-md bg-surface-200/70" />
            <div className="h-6 w-24 rounded-md bg-surface-200/70" />
          </div>
        </div>

        {/* 2-Column Skeleton */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          <div className="lg:col-span-2 space-y-4">
            <div className="rounded-xl border border-surface-200 bg-white overflow-hidden">
              <div className="h-12 px-5 border-b border-surface-150 flex items-center">
                <div className="h-4 w-48 rounded bg-surface-200" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 border-b border-surface-150 bg-surface-50/40">
                <div className="p-4 space-y-2">
                  <div className="h-3 w-12 rounded bg-surface-200/70" />
                  <div className="h-4 w-36 rounded bg-surface-200" />
                </div>
                <div className="p-4 space-y-2">
                  <div className="h-3 w-12 rounded bg-surface-200/70" />
                  <div className="h-4 w-32 rounded bg-surface-200" />
                </div>
                <div className="p-4 space-y-2">
                  <div className="h-3 w-16 rounded bg-surface-200/70" />
                  <div className="h-4 w-32 rounded bg-surface-200" />
                </div>
              </div>
              <div className="p-5 space-y-3">
                <div className="h-3 w-36 rounded bg-surface-200/70" />
                <div className="h-4 w-3/4 rounded bg-surface-200" />
                <div className="flex gap-2 pt-2">
                  <div className="h-6 w-28 rounded-md bg-surface-200/70" />
                  <div className="h-6 w-28 rounded-md bg-surface-200/70" />
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-surface-200 bg-white h-20" />
            <div className="rounded-xl border border-surface-200 bg-white h-40" />
          </div>
          <div className="lg:col-span-1 rounded-xl border border-surface-200 bg-white h-96" />
        </div>
      </div>
    );
  }

  if (loadError || !lead) {
    return (
      <div className="rounded-xl border border-surface-200 bg-white p-10 text-center space-y-4 shadow-2xs">
        <div className="w-10 h-10 mx-auto rounded-full bg-danger-50 text-danger-600 flex items-center justify-center border border-danger-200">
          <AlertTriangle className="w-5 h-5" aria-hidden="true" />
        </div>
        <p className="text-sm font-medium text-surface-900">{loadError || t('dossier.notFound')}</p>
        <Link
          href={backHref}
          className="inline-flex items-center gap-2 min-h-10 px-4 rounded-md bg-white border border-surface-300 hover:border-surface-400 text-xs font-medium text-surface-700 hover:bg-surface-50 transition-colors"
        >
          <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
          <span>{t('dossier.backToLeadsPipeline')}</span>
        </Link>
      </div>
    );
  }

  const isLockedConverted = lead.status === 'CONVERTED';
  const hasPreliminaryQuote =
    lead.preliminaryQuoteUsd !== null &&
    lead.preliminaryQuoteUsd !== undefined &&
    String(lead.preliminaryQuoteUsd).trim() !== '';
  const whatsappDisplay = lead.whatsappNumber || lead.phone || null;

  return (
    <div className="space-y-5">
      {/* ─── Compact Unified Dossier Header ─────────────────────────── */}
      <header className="pb-4 border-b border-surface-200 space-y-3">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 py-1 pe-2 -ms-1 rounded-md text-xs font-medium text-surface-500 hover:text-surface-900 hover:bg-surface-100/80 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
          <span>{t('dossier.backToPipeline')}</span>
        </Link>

        {/* Identity + Actions on a single horizontal baseline */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div
              className="w-11 h-11 rounded-full bg-primary-50 text-primary-800 border border-primary-200/90 flex items-center justify-center text-sm font-semibold tracking-tight shrink-0"
              aria-hidden="true"
            >
              {getInitials(lead.fullName)}
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.025em] leading-[1.15] text-surface-900 truncate">
                  {lead.fullName}
                </h1>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-surface-100 border border-surface-200/90 font-mono text-xs font-medium text-surface-600 tabular-nums shrink-0">
                  {lead.referenceNo}
                </span>
              </div>

              <p className="text-[13px] text-surface-600 truncate">
                {[
                  `${lead.nationality}${
                    lead.countryOfResidence
                      ? ` ${t('dossier.residesIn', { country: lead.countryOfResidence })}`
                      : ''
                  }`,
                  lead.preferredLanguage
                    ? t('dossier.languageMeta', {
                        language: getLanguageLabel(lead.preferredLanguage),
                      })
                    : null,
                  lead.assignedManager
                    ? t('dossier.coordinatorMeta', { name: lead.assignedManager.fullName })
                    : t('dossier.unassignedPool'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-md bg-white hover:bg-success-50 text-success-800 text-[13px] font-medium border border-surface-300 hover:border-success-300 shadow-2xs transition-colors"
              >
                <MessageCircle className="w-4 h-4 text-success-600" aria-hidden="true" />
                <span>{t('dossier.openWhatsApp')}</span>
                <ExternalLink className="w-3.5 h-3.5 text-success-600/75" aria-hidden="true" />
              </a>
            )}

            {isLockedConverted && lead.convertedCaseId ? (
              <Link
                href={`${caseBasePath}/${lead.convertedCaseId}`}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-[13px] font-medium border border-primary-700/20 shadow-2xs transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>{t('dossier.viewConvertedCase')}</span>
              </Link>
            ) : (
              lead.status !== 'LOST' && (
                <Button
                  type="button"
                  size="sm"
                  className="px-4"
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

        {/* Status Strip + Contextual Score Breakdown Trigger */}
        <div className="flex flex-wrap items-center gap-2">
          <LeadStatusBadge status={lead.status} />
          <LeadTemperatureBadge temperature={lead.temperature} score={lead.leadScore} />
          <LeadSlaBadge
            firstResponseDueAt={lead.firstResponseDueAt}
            firstRespondedAt={lead.firstRespondedAt}
            status={lead.status}
            slaState={lead.slaState}
            nowMs={nowMs}
          />

          {lead.scoreBreakdown && lead.scoreBreakdown.length > 0 && (
            <>
              <span className="h-4 w-px bg-surface-200 hidden sm:inline-block" aria-hidden="true" />
              <button
                type="button"
                aria-expanded={showScoreBreakdown}
                onClick={() => setShowScoreBreakdown((prev) => !prev)}
                className="inline-flex items-center gap-1.5 min-h-8 px-2.5 py-1 rounded-md text-xs font-medium text-surface-600 hover:text-primary-800 hover:bg-surface-100 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />
                <span>
                  {showScoreBreakdown
                    ? t('dossier.hideScoreBreakdown')
                    : t('dossier.scoreBreakdown')}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-surface-400 transition-transform duration-150 ${
                    showScoreBreakdown ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
            </>
          )}
        </div>

        {showScoreBreakdown && lead.scoreBreakdown && (
          <div className="px-4 py-3 rounded-xl bg-surface-50 border border-surface-200/90 space-y-2">
            <p className="text-xs font-semibold text-surface-700 tabular-nums">
              {t('dossier.scoreBreakdownHeading', { score: lead.leadScore })}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {lead.scoreBreakdown.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center px-2.5 py-1 rounded-md bg-white border border-surface-200 text-xs font-medium text-surface-700"
                >
                  {item}
                </span>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* ─── Duplicate Detection Banner ─────────────────────────────── */}
      {(duplicatePatients.length > 0 || duplicateLeads.length > 0) && (
        <section
          aria-label={t('dossier.duplicateTitle')}
          className="rounded-xl border border-warning-300 bg-warning-50/50 p-4 space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-full bg-warning-100 text-warning-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-warning-900">
                {t('dossier.duplicateTitle')}
              </h2>
              <p className="text-xs text-warning-800 mt-0.5 leading-relaxed">
                {t('dossier.duplicateDesc')}
              </p>
            </div>
          </div>

          <div className="divide-y divide-warning-200/80 rounded-lg border border-warning-200/90 bg-white overflow-hidden">
            {duplicatePatients.map((pat) => (
              <div
                key={`pat-${pat.id}`}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-xs min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="primary" size="sm">
                      {t('dossier.existingPatientBadge')}
                    </Badge>
                    <span className="font-semibold text-surface-900">{pat.fullName}</span>
                    <span className="text-surface-500">
                      ({localizeEnumLabel(pat.status, tEnums, 'status')})
                    </span>
                  </div>
                  <p className="text-surface-600 mt-1 tabular-nums">
                    {[pat.maskedEmail, pat.maskedPhone].filter(Boolean).join(' · ')} ·{' '}
                    {t('dossier.matchedByLabel', { fields: formatMatchedBy(pat.matchedBy) })}
                  </p>
                </div>

                {!isLockedConverted && lead.status !== 'LOST' && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="border-warning-400 text-warning-900 hover:bg-warning-50 shrink-0"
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
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-xs min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="warning" size="sm">
                      {t('dossier.relatedLeadBadge')}
                    </Badge>
                    <span className="font-mono text-surface-600 tabular-nums">
                      {dupLead.referenceNo}
                    </span>
                    <span className="font-semibold text-surface-900">{dupLead.fullName}</span>
                    <span className="text-surface-500">({getStatusLabel(dupLead.status)})</span>
                  </div>
                  <p className="text-surface-600 mt-1 tabular-nums">
                    {[dupLead.maskedEmail, dupLead.maskedPhone].filter(Boolean).join(' · ')} ·{' '}
                    {t('dossier.matchedByLabel', { fields: formatMatchedBy(dupLead.matchedBy) })}
                  </p>
                </div>

                <Link
                  href={`${basePath}/${dupLead.id}`}
                  className="inline-flex items-center justify-center min-h-10 px-3.5 rounded-md bg-white border border-surface-300 hover:border-surface-400 hover:bg-surface-50 text-xs font-medium text-surface-700 shrink-0 transition-colors"
                >
                  {t('dossier.openLead')}
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ─── Main 2/3 + 1/3 Dossier Workspace ───────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {/* Left Column: Intake Profile + Log Contact + Timeline */}
        <div className="lg:col-span-2 space-y-4">
          {/* Patient Inquiry & Intake Profile Sheet */}
          <section className="rounded-xl border border-surface-200 bg-white overflow-hidden shadow-2xs">
            <div className="px-5 py-3.5 border-b border-surface-150 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-surface-900">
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

            {/* Direct Contact Row (hairline divided, all channels actionable) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 border-b border-surface-150 bg-surface-50/45">
              <div className="px-5 py-3 min-w-0 border-b sm:border-b-0 sm:border-e border-surface-150">
                <p className="text-xs font-medium text-surface-500 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                  <span>{t('dossier.emailLabel')}</span>
                </p>
                {lead.email ? (
                  <a
                    href={`mailto:${lead.email}`}
                    title={lead.email}
                    className="block text-[13.5px] font-medium text-primary-700 hover:text-primary-800 hover:underline underline-offset-2 mt-1 truncate transition-colors"
                  >
                    {lead.email}
                  </a>
                ) : (
                  <p className="text-[13.5px] text-surface-400 mt-1">—</p>
                )}
              </div>

              <div className="px-5 py-3 min-w-0 border-b sm:border-b-0 sm:border-e border-surface-150">
                <p className="text-xs font-medium text-surface-500 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                  <span>{t('dossier.phoneLabel')}</span>
                </p>
                {lead.phone ? (
                  <a
                    href={`tel:${lead.phone}`}
                    className="block text-[13.5px] font-medium text-surface-900 hover:text-primary-700 hover:underline underline-offset-2 mt-1 tabular-nums truncate transition-colors"
                  >
                    {lead.phone}
                  </a>
                ) : (
                  <p className="text-[13.5px] text-surface-400 mt-1">—</p>
                )}
              </div>

              <div className="px-5 py-3 min-w-0">
                <p className="text-xs font-medium text-surface-500 flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                  <span>{t('dossier.whatsappLabel')}</span>
                </p>
                {whatsappDisplay && whatsappHref ? (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 max-w-full text-[13.5px] font-medium text-success-800 hover:text-success-900 hover:underline underline-offset-2 mt-1 tabular-nums transition-colors"
                  >
                    <span className="truncate">{whatsappDisplay}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-success-600/80 shrink-0" aria-hidden="true" />
                  </a>
                ) : whatsappDisplay ? (
                  <a
                    href={`tel:${whatsappDisplay}`}
                    className="block text-[13.5px] font-medium text-surface-900 hover:text-primary-700 mt-1 tabular-nums truncate transition-colors"
                  >
                    {whatsappDisplay}
                  </a>
                ) : (
                  <p className="text-[13.5px] text-surface-400 mt-1">—</p>
                )}
              </div>
            </div>

            {/* Commercial & Created Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 border-b border-surface-150">
              <div className="px-5 py-3 border-b sm:border-b-0 sm:border-e border-surface-150">
                <p className="text-xs font-medium text-surface-500">
                  {t('dossier.declaredBudgetLabel')}
                </p>
                <p
                  className={`text-sm mt-1 tabular-nums ${
                    lead.estimatedBudgetUsd !== null &&
                    lead.estimatedBudgetUsd !== undefined &&
                    String(lead.estimatedBudgetUsd).trim() !== ''
                      ? 'font-semibold text-surface-900'
                      : 'text-surface-400'
                  }`}
                >
                  {formatCurrencyUsd(lead.estimatedBudgetUsd, intlTag)}
                </p>
              </div>

              <div className="px-5 py-3 border-b sm:border-b-0 sm:border-e border-surface-150">
                <p className="text-xs font-medium text-surface-500">
                  {t('dossier.preliminaryQuoteLabel')}
                </p>
                <p
                  className={`text-sm mt-1 tabular-nums ${
                    hasPreliminaryQuote ? 'font-semibold text-primary-700' : 'text-surface-400'
                  }`}
                >
                  {formatCurrencyUsd(lead.preliminaryQuoteUsd, intlTag)}
                </p>
              </div>

              <div className="px-5 py-3">
                <p className="text-xs font-medium text-surface-500">{t('dossier.createdLabel')}</p>
                <p className="text-sm font-medium text-surface-800 mt-1 tabular-nums">
                  {formatDateTimeShort(lead.createdAt, locale)}
                </p>
              </div>
            </div>

            {/* Clinical Summary & Readiness Row */}
            <div className="px-5 py-4 space-y-4">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-surface-500">
                  {t('dossier.conditionSummaryLabel')}
                </p>
                <p className="text-sm text-surface-800 leading-[1.6] whitespace-pre-wrap max-w-prose">
                  {lead.medicalCondition}
                </p>
              </div>

              <div className="pt-3.5 border-t border-surface-150 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium ${
                      lead.hasDiagnosticReports
                        ? 'bg-success-50 text-success-800 border-success-200'
                        : 'bg-surface-50 text-surface-600 border-surface-200'
                    }`}
                  >
                    {lead.hasDiagnosticReports ? (
                      <FileCheck2 className="w-3.5 h-3.5 text-success-600 shrink-0" aria-hidden="true" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {lead.hasDiagnosticReports
                        ? t('dossier.diagnosticsReady')
                        : t('dossier.diagnosticsPending')}
                    </span>
                  </span>

                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium ${
                      lead.passportReady
                        ? 'bg-success-50 text-success-800 border-success-200'
                        : 'bg-surface-50 text-surface-600 border-surface-200'
                    }`}
                  >
                    {lead.passportReady ? (
                      <ShieldCheck className="w-3.5 h-3.5 text-success-600 shrink-0" aria-hidden="true" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {lead.passportReady
                        ? t('dossier.passportReady')
                        : t('dossier.passportPending')}
                    </span>
                  </span>

                  {lead.preferredTravelWindow && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border bg-info-50 text-info-800 border-info-200 text-xs font-medium">
                      <Calendar className="w-3.5 h-3.5 text-info-600 shrink-0" aria-hidden="true" />
                      <span>{getTravelWindowLabel(lead.preferredTravelWindow)}</span>
                    </span>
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
          </section>

          {/* Activity & Touchpoint Composer (demoted trigger keeps single primary CTA) */}
          <section className="rounded-xl border border-surface-200 bg-white overflow-hidden shadow-2xs">
            <div
              className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
                isComposerOpen ? 'border-b border-surface-150 bg-surface-50/40' : ''
              }`}
            >
              <div className="min-w-0 flex-1">
                <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-surface-900">
                  {t('dossier.composerTitle')}
                </h2>
                <p className="text-xs text-surface-500 mt-0.5 leading-relaxed">
                  {t('dossier.composerSubtitle')}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                aria-expanded={isComposerOpen}
                onClick={() => setIsComposerOpen((prev) => !prev)}
                className="shrink-0"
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
              <form onSubmit={handleLogActivity} className="p-5 space-y-4 bg-surface-50/35">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {COMPOSER_TYPES.map((item) => {
                    const Icon = item.Icon;
                    const active = activityType === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => setActivityType(item.value)}
                        className={`min-h-10 px-3 rounded-lg border text-xs font-medium flex items-center gap-2 transition-colors ${
                          active
                            ? 'bg-primary-50 border-primary-400 text-primary-900 shadow-2xs'
                            : 'bg-white border-surface-200 text-surface-700 hover:border-surface-300 hover:bg-surface-50'
                        }`}
                      >
                        <Icon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            active ? 'text-primary-700' : 'text-surface-500'
                          }`}
                          aria-hidden="true"
                        />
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
                          className="inline-flex items-center min-h-9 px-3 py-1 rounded-full bg-white hover:bg-primary-50 border border-surface-200 hover:border-primary-200 text-xs font-medium text-surface-700 hover:text-primary-800 transition-colors"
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
                  <div />
                </div>

                <div className="pt-3 border-t border-surface-150 flex flex-wrap items-center justify-between gap-3">
                  {(activityType === 'NOTE' || activityType === 'FOLLOW_UP_SCHEDULED') &&
                  !lead.firstRespondedAt ? (
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-surface-700 min-h-10 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={markResponded}
                        onChange={(e) => setMarkResponded(e.target.checked)}
                        className="w-4 h-4 rounded accent-primary-600"
                      />
                      <span>{t('dossier.markSlaResponded')}</span>
                    </label>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-2 ms-auto">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsComposerOpen(false)}
                    >
                      {tCommon('actions.close')}
                    </Button>
                    <Button type="submit" size="sm" isLoading={loggingActivity}>
                      {t('dossier.logTouchpointBtn')}
                    </Button>
                  </div>
                </div>
              </form>
            )}
          </section>

          {/* Activity & Follow-Up Timeline Sheet */}
          <section className="rounded-xl border border-surface-200 bg-white overflow-hidden shadow-2xs">
            <div className="px-5 py-3.5 border-b border-surface-150 flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-surface-900">
                {t('dossier.timelineTitle')}
              </h2>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-surface-100 text-xs font-medium text-surface-600 tabular-nums">
                {t('dossier.eventsCount', { count: (lead.activities || []).length })}
              </span>
            </div>

            {!lead.activities || lead.activities.length === 0 ? (
              <div className="py-10 px-5 text-center space-y-2">
                <div className="w-10 h-10 mx-auto rounded-full bg-surface-100 border border-surface-200/80 text-surface-400 flex items-center justify-center">
                  <History className="w-4 h-4" aria-hidden="true" />
                </div>
                <p className="text-xs text-surface-500 max-w-sm mx-auto leading-relaxed">
                  {t('dossier.emptyActivities')}
                </p>
              </div>
            ) : (
              <ol className="px-5 py-4 space-y-0">
                {lead.activities.map((act, idx) => {
                  const hasFollowUpTask = Boolean(act.dueAt);
                  const isCompleted = Boolean(act.completedAt);
                  const isLast = idx === (lead.activities?.length || 0) - 1;
                  const { Icon, nodeClass } = getActivityMeta(act.activityType);

                  return (
                    <li key={act.id} className="relative flex items-start gap-3.5 pb-5 last:pb-0">
                      {!isLast && (
                        <span
                          className="absolute top-8 bottom-0 start-[13px] w-px bg-surface-200"
                          aria-hidden="true"
                        />
                      )}

                      <div
                        className={`relative z-10 w-7 h-7 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${nodeClass}`}
                        aria-hidden="true"
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </div>

                      <div
                        className={`flex-1 min-w-0 ${
                          !isLast ? 'pb-4 border-b border-surface-150/80' : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="text-xs font-semibold text-surface-900">
                              {KNOWN_ACTIVITY_TYPES.has(act.activityType)
                                ? t(`activityTypes.${act.activityType}`)
                                : localizeEnumLabel(act.activityType, tEnums, 'label')}
                            </span>
                            <span className="text-xs text-surface-400" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-xs text-surface-600 truncate">
                              {act.actor?.fullName || t('dossier.systemActor')}
                            </span>
                          </div>
                          <time
                            dateTime={act.createdAt}
                            className="text-xs text-surface-500 tabular-nums shrink-0"
                          >
                            {formatDateTimeShort(act.createdAt, locale)}
                          </time>
                        </div>

                        <p className="text-[13.5px] text-surface-800 leading-[1.55] mt-1 max-w-prose">
                          {act.summary}
                        </p>

                        {hasFollowUpTask && (
                          <div className="mt-2.5 px-3 py-2 rounded-lg bg-surface-50 border border-surface-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 text-surface-600 tabular-nums">
                              <CalendarClock
                                className="w-3.5 h-3.5 text-surface-400 shrink-0"
                                aria-hidden="true"
                              />
                              <span>
                                {t('dossier.duePrefix', {
                                  date: formatDateTimeShort(act.dueAt, locale),
                                })}
                                {isCompleted && act.completedAt
                                  ? ` · ${t('dossier.completedSuffix', {
                                      date: formatDateTimeShort(act.completedAt, locale),
                                    })}`
                                  : ''}
                              </span>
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
                                className="min-h-9 px-3 text-xs"
                                isLoading={completingId === act.id}
                                onClick={() => void handleCompleteFollowUp(act.id)}
                              >
                                {t('dossier.markCompleteBtn')}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        {/* Right Rail: Compact Sticky Inspector Panel */}
        <aside className="lg:col-span-1 lg:sticky lg:top-[4.5rem]">
          <div className="rounded-xl border border-surface-200 bg-white shadow-2xs overflow-visible">
            <div className="px-4 py-3 border-b border-surface-150 bg-surface-50/55 rounded-t-xl">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-surface-900">
                {t('dossier.rightRailTitle')}
              </h2>
              <p className="text-xs text-surface-500 mt-0.5 leading-snug">
                {t('dossier.rightRailSubtitle')}
              </p>
            </div>

            {isLockedConverted && (
              <div className="mx-4 mt-3 px-3 py-2.5 rounded-lg bg-success-50 border border-success-200 text-xs text-success-900 leading-relaxed">
                {t('dossier.convertedLockedNotice')}
              </div>
            )}

            <form onSubmit={handleSaveTriage} className="divide-y divide-surface-150">
              {/* Section 1: Stage & Follow-Up (tight vertical rhythm so all 3 fields fit above fold) */}
              <details open className="group">
                <summary className="list-none cursor-pointer select-none px-4 py-2.5 min-h-10 flex items-center justify-between gap-2 text-[13px] font-semibold text-surface-900 hover:bg-surface-50/80 transition-colors">
                  <span className="truncate">{t('dossier.sectionPipelineTitle')}</span>
                  <ChevronDown
                    className="w-4 h-4 text-surface-400 shrink-0 transition-transform duration-150 group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>

                <div className="px-4 pb-3.5 pt-0.5 space-y-3">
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
                    <div className="p-3 rounded-lg bg-danger-50/50 border border-danger-200 space-y-3">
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
                      <div className="min-h-[44px] px-3 py-2 rounded-md border border-surface-200 bg-surface-50 text-sm text-surface-800 flex items-center">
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

              {/* Section 2: Medical Review & Quote (Collapsed by default with inline preview) */}
              <details className="group">
                <summary className="list-none cursor-pointer select-none px-4 py-2.5 min-h-11 flex items-center justify-between gap-2 text-[13px] font-semibold text-surface-900 hover:bg-surface-50/80 transition-colors">
                  <span className="truncate">{t('dossier.sectionTriageQuoteTitle')}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {preliminaryQuoteUsd.trim() ? (
                      <span className="text-xs font-semibold text-primary-700 tabular-nums">
                        {formatCurrencyUsd(Number(preliminaryQuoteUsd), intlTag)}
                      </span>
                    ) : specialtyInterest ? (
                      <span className="text-xs font-medium text-surface-500 truncate max-w-[116px]">
                        {getSpecialtyLabel(specialtyInterest)}
                      </span>
                    ) : null}
                    <ChevronDown
                      className="w-4 h-4 text-surface-400 transition-transform duration-150 group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </div>
                </summary>

                <div className="px-4 pb-4 pt-1 space-y-3">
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

                  <div className="pt-1 space-y-0.5 border-t border-surface-150">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-surface-700 min-h-10 cursor-pointer w-full">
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
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-surface-700 min-h-10 cursor-pointer w-full">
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
                <div className="px-4 py-2.5 bg-warning-50/75 text-xs text-warning-900 leading-relaxed">
                  {translatedGuardReason}
                </div>
              )}

              {!isLockedConverted && (
                <div className="px-4 py-3 bg-surface-50/70 rounded-b-xl flex items-center gap-2">
                  {dirtyCount > 0 && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => hydrateRightRail(lead, true)}
                      disabled={savingTriage}
                    >
                      {t('dossier.resetBtn')}
                    </Button>
                  )}
                  <Button
                    type="submit"
                    size="sm"
                    variant={dirtyCount > 0 ? 'primary' : 'secondary'}
                    fullWidth
                    isLoading={savingTriage}
                    disabled={!transitionGuard.allowed}
                  >
                    {t('dossier.saveTriageBtn')}
                  </Button>
                </div>
              )}
            </form>
          </div>
        </aside>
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
