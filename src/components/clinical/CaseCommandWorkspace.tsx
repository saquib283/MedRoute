'use client';

/**
 * Afzal Healthcare — Unified Coordinator & Admin Case Command Workspace
 * Organizes the complete single-case MVT lifecycle across 5 tabs:
 * 1. Triage & Specialist Assignment
 * 2. Treatment Plan & Cost Estimate
 * 3. Visa (VIL), FRRO Form C & Travel Concierge
 * 4. Clinical Pathway & Recovery Stay
 * 5. Discharge, Fit-to-Fly & Remote Follow-Up
 *
 * IMPORTANT: Never imports `@/lib/services/*` — uses only `@/lib/validation/*` and `@/lib/constants`.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, CaseStatusBadge } from '@/components/ui/Badge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PriceTag } from '@/components/ui/PriceTag';
import { Input } from '@/components/ui/Input';
import { Select, type SelectOption } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { VisaAndTravelConciergeCard } from '@/components/clinical/VisaAndTravelConciergeCard';
import { CaseTransfersPanel } from '@/components/clinical/CaseTransfersPanel';
import { CaseDocumentsManagerPanel } from '@/components/clinical/CaseDocumentsManagerPanel';
import { PathwayBuilderEditor } from '@/components/clinical/PathwayBuilderEditor';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';
import {
  CARE_PATH_TYPES,
  CASE_PHASE_GROUPS,
  CASE_STATUS_ORDER,
  FOLLOW_UP_MILESTONES,
  getCasePhaseIndex,
} from '@/lib/constants';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  CLEAN_PRESET_TEMPLATES,
  computeFormCSlaStatus,
  getRecommendedNextStatuses,
  validateCaseStatusTransition,
  type FitToFlyChecklistPayload,
  type FollowUpMilestone,
  type FormCSlaStatus,
  type TravelLogisticsPayload,
  type TreatmentPlanPayload,
} from '@/lib/validation/lifecycle-schemas';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Hotel,
  Pencil,
  Plane,
  Plus,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  UserCheck,
} from 'lucide-react';

export interface CaseCommandWorkspaceProps {
  caseId: string;
  role: 'MANAGER' | 'ADMIN';
  backHref: string;
}

type WorkspaceTabKey =
  | 'triage'
  | 'treatment_plan'
  | 'visa_travel'
  | 'pathway_stay'
  | 'discharge_followup';

type FormHydrationScope = 'ALL' | 'TRIAGE' | 'PLAN' | 'FORMC' | 'NONE';

type PendingCaseConfirmAction =
  | { kind: 'ASSIGN_TEAM' }
  | {
      kind: 'SAVE_STATUS';
      isClosing: boolean;
      isOverride: boolean;
      isRollback: boolean;
      isStatusChange: boolean;
      isUrgencyChange: boolean;
    }
  | {
      kind: 'PUBLISH_PLAN';
      parsedCost: number;
      parsedDeposit: number | null;
      inclusions: string[];
      exclusions: string[];
    }
  | { kind: 'RECORD_FORM_C' }
  | {
      kind: 'QUOTE_DECISION';
      quote: HospitalQuoteSummary;
      status: 'ACCEPTED_BY_PATIENT' | 'REJECTED';
    };

interface HospitalDirectoryItem {
  id: string;
  name: string;
  city: string;
  accreditation?: string | null;
}

interface DoctorDirectoryItem {
  id: string;
  fullName: string;
  hospitalId: string;
  qualification?: string | null;
  specialisation?: { id: string; name: string } | null;
}

interface CaseDocumentSummary {
  id: string;
  category: string;
  fileName: string;
  fileUrl: string;
  verificationStatus: string;
  verificationNotes?: string | null;
  createdAt: string;
}

interface MedicalBillSummary {
  id: string;
  billNumber: string;
  title: string;
  category: string;
  totalAmount: number | string;
  paidAmount: number | string;
  currency: string;
  status: string;
  dueDate?: string | null;
  fileUrl?: string | null;
  createdAt: string;
  hospital?: { name: string; city: string } | null;
}

interface HotelBookingSummary {
  id: string;
  bookingNo: string;
  roomType: string;
  numGuests: number;
  numNights: number;
  totalAmountUsd: number | string;
  status: string;
  checkInDate: string;
  checkOutDate: string;
  specialRequests?: string | null;
  hotel?: {
    id: string;
    name: string;
    city: string;
    distanceKm?: number;
  } | null;
}

interface FitToFlyRecord {
  id: string;
  isCleared: boolean;
  clearedBy?: string | null;
  clearanceDate?: string | null;
  restrictions?: string | null;
  reEvalDate?: string | null;
  checklist?: FitToFlyChecklistPayload | null;
  ssrCode?: string | null;
  requiresMedif?: boolean;
  flightNumber?: string | null;
  departureDate?: string | null;
}

interface CaseRecord {
  id: string;
  patientId: string;
  managerId: string | null;
  hospitalId: string | null;
  primaryDoctorId: string | null;
  status: string;
  carePathType?: string;
  notes: string | null;
  isUrgent: boolean;
  escalationNote: string | null;
  createdAt: string;
  lastUpdatedAt: string;
  patient: {
    id: string;
    dob: string;
    nationality: string;
    passportNo: string;
    passportExpiry?: string | null;
    urgencyLevel?: string;
    user: {
      fullName: string;
      email: string;
      phone?: string | null;
    };
  };
  fitToFlyClearance?: FitToFlyRecord | null;
}

interface HospitalQuoteSummary {
  id: string;
  title: string;
  description?: string | null;
  estimatedStayDays: number;
  icuDays?: number;
  roomCategory?: string | null;
  estimatedCost: number | string;
  currency: string;
  status: string;
  validUntil?: string | null;
  createdAt: string;
  hospital?: { id: string; name: string; city: string } | null;
  doctor?: { id: string; fullName: string; specialisation?: { name: string } | null } | null;
}

interface LifecycleSnapshotData {
  case: CaseRecord;
  hospital: HospitalDirectoryItem | null;
  primaryDoctor: DoctorDirectoryItem | null;
  treatmentPlan: TreatmentPlanPayload | null;
  travelLogistics: TravelLogisticsPayload | null;
  postReturnFollowUps: FollowUpMilestone[];
  formCSlaStatus: FormCSlaStatus;
  unpaidBillCount: number;
  unpaidInvoicesCount?: number;
  documents: CaseDocumentSummary[];
  medicalBills: MedicalBillSummary[];
  hotelBookings: HotelBookingSummary[];
  hospitalQuotes?: HospitalQuoteSummary[];
  availableHospitals?: HospitalDirectoryItem[];
  availableDoctors?: DoctorDirectoryItem[];
}

const WORKSPACE_TAB_ITEMS: Array<{
  key: WorkspaceTabKey;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'triage', Icon: UserCheck },
  { key: 'treatment_plan', Icon: FileText },
  { key: 'visa_travel', Icon: Plane },
  { key: 'pathway_stay', Icon: Hotel },
  { key: 'discharge_followup', Icon: ClipboardCheck },
];

const TAB_ALIASES: Record<string, WorkspaceTabKey> = {
  triage: 'triage',
  overview: 'triage',
  treatment_plan: 'treatment_plan',
  'treatment-plan': 'treatment_plan',
  visa_travel: 'visa_travel',
  visa: 'visa_travel',
  documents: 'visa_travel',
  pathway_stay: 'pathway_stay',
  pathway: 'pathway_stay',
  discharge_followup: 'discharge_followup',
  billing: 'discharge_followup',
};

function resolveWorkspaceTab(raw: string | null): WorkspaceTabKey | null {
  if (!raw) return null;
  return TAB_ALIASES[raw.trim().toLowerCase()] ?? null;
}

const FORM_C_SLA_VARIANT: Record<
  FormCSlaStatus,
  'default' | 'success' | 'warning' | 'danger' | 'info'
> = {
  NOT_ARRIVED: 'default',
  DUE_WITHIN_24H: 'warning',
  OVERDUE_STATUTORY: 'danger',
  SUBMITTED_ON_TIME: 'success',
  SUBMITTED_LATE: 'warning',
};

const GUARDRAIL_MSG_TO_KEY: Record<string, string> = {
  'Cannot reopen a closed case without an explicit administrative override reason':
    'guardrails.reopenOverride',
  'Cannot transition to Fit-to-Fly Cleared without a signed Fit-to-Fly medical clearance':
    'guardrails.fitToFlyRequired',
  'Cannot transition to Remote Tele-Rehab before Fit-to-Fly medical clearance is certified':
    'guardrails.remoteRehabFtfRequired',
  'Cannot transition into inpatient surgical or recovery care without passport verification or an explicit override reason':
    'guardrails.passportRequired',
  'Cannot close case while unpaid hospital bills remain unsettled without an explicit override reason':
    'guardrails.unpaidBillsClosure',
  'Cannot close an inpatient case before Fit-to-Fly clearance is granted without an explicit override reason':
    'guardrails.inpatientFtfClosure',
};

function toDateInputValue(val?: string | null): string {
  if (!val) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return val.trim();
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
}

function toDateTimeLocalValue(val?: string | null): string {
  if (!val) return '';
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(
    parsed.getDate()
  )}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

export function CaseCommandWorkspace({
  caseId,
  role,
  backHref,
}: CaseCommandWorkspaceProps) {
  const t = useTranslations('clinical.clinicalWorkspace');
  const tClinical = useTranslations('clinical');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const intlTag = LOCALE_META[normalizeLocale(locale)].intlTag;
  const { convert, formatExact, currentCurrency } = useCurrency();

  const [snapshot, setSnapshot] = useState<LifecycleSnapshotData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadErrorState, setLoadErrorState] = useState<{
    raw?: unknown;
    fallbackKey: 'loadFailed' | 'loadNetError';
  } | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTabKey>('triage');

  useEffect(() => {
    const timer = setTimeout(() => {
      const rawTab = new URLSearchParams(window.location.search).get('tab');
      const resolved = resolveWorkspaceTab(rawTab);
      if (resolved) {
        setActiveTab(resolved);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const handleSelectTab = useCallback((tabKey: WorkspaceTabKey) => {
    setActiveTab(tabKey);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (tabKey === 'triage') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', tabKey);
      }
      window.history.replaceState(window.history.state, '', url.toString());
    }
  }, []);

  // Tab 1 — Triage & Specialist Assignment state
  const [selectedHospitalId, setSelectedHospitalId] = useState('');
  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  const [selectedSpecialtyId, setSelectedSpecialtyId] = useState('');
  const [assignmentNotes, setAssignmentNotes] = useState('');
  const [isAssigningTeam, setIsAssigningTeam] = useState(false);

  // Tab 1 — Case Status, Urgency & Escalation state
  const [targetStatus, setTargetStatus] = useState('INQUIRY_RECEIVED');
  const [targetCarePath, setTargetCarePath] = useState('UNDECIDED');
  const [isUrgent, setIsUrgent] = useState(false);
  const [caseNotes, setCaseNotes] = useState('');
  const [escalationNote, setEscalationNote] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [isSavingStatus, setIsSavingStatus] = useState(false);

  // Tab 2 — Treatment Plan & Quote state
  const [diagnosis, setDiagnosis] = useState('');
  const [procedureName, setProcedureName] = useState('');
  const [planSpecialty, setPlanSpecialty] = useState('');
  const [hospitalLosDays, setHospitalLosDays] = useState('3');
  const [recoveryStayDays, setRecoveryStayDays] = useState('5');
  const [estimatedCostUsd, setEstimatedCostUsd] = useState('');
  const [depositRequiredUsd, setDepositRequiredUsd] = useState('');
  const [inclusionsText, setInclusionsText] = useState('');
  const [exclusionsText, setExclusionsText] = useState('');
  const [doctorOpinionNotes, setDoctorOpinionNotes] = useState('');
  const [isPublishingPlan, setIsPublishingPlan] = useState(false);

  // Tab 3 — Statutory FRRO Form C state
  const [formCSubmittedAtInput, setFormCSubmittedAtInput] = useState('');
  const [frroNumberInput, setFrroNumberInput] = useState('');
  const [formCVisaExpiryInput, setFormCVisaExpiryInput] = useState('');
  const [isRecordingFormC, setIsRecordingFormC] = useState(false);
  const [quoteActionId, setQuoteActionId] = useState<string | null>(null);

  // Confirmation gate & progressive disclosure UI state
  const [pendingConfirm, setPendingConfirm] = useState<PendingCaseConfirmAction | null>(null);
  const [isEditingTeam, setIsEditingTeam] = useState(false);
  const [showStagePicker, setShowStagePicker] = useState(false);
  const [showNotesEditor, setShowNotesEditor] = useState(false);
  const [showEscalationInput, setShowEscalationInput] = useState(false);
  const [isEditingPlan, setIsEditingPlan] = useState(false);
  const [isEditingFormC, setIsEditingFormC] = useState(false);

  const hydrateFormsFromSnapshot = useCallback(
    (data: LifecycleSnapshotData, scope: FormHydrationScope = 'ALL') => {
      if (scope === 'NONE') return;

      if (scope === 'ALL' || scope === 'TRIAGE') {
        const c = data.case;
        setSelectedHospitalId(c.hospitalId || '');
        setSelectedDoctorId(c.primaryDoctorId || '');
        setTargetStatus(c.status || 'INQUIRY_RECEIVED');
        setTargetCarePath(c.carePathType || 'UNDECIDED');
        setIsUrgent(Boolean(c.isUrgent));
        setCaseNotes(c.notes || '');
        setEscalationNote(c.escalationNote || '');
        setOverrideReason('');
      }

      if (scope === 'ALL' || scope === 'PLAN') {
        const plan = data.treatmentPlan;
        setDiagnosis(plan?.diagnosis || '');
        setProcedureName(plan?.procedureName || '');
        setPlanSpecialty(plan?.specialty || '');
        setHospitalLosDays(String(plan?.hospitalLosDays ?? 3));
        setRecoveryStayDays(String(plan?.recoveryStayDays ?? 5));
        setEstimatedCostUsd(
          plan?.estimatedCostUsd !== undefined && plan?.estimatedCostUsd !== null
            ? String(plan.estimatedCostUsd)
            : ''
        );
        setDepositRequiredUsd(
          plan?.depositRequiredUsd !== undefined && plan?.depositRequiredUsd !== null
            ? String(plan.depositRequiredUsd)
            : ''
        );
        setInclusionsText(Array.isArray(plan?.inclusions) ? plan.inclusions.join('\n') : '');
        setExclusionsText(Array.isArray(plan?.exclusions) ? plan.exclusions.join('\n') : '');
        setDoctorOpinionNotes(plan?.doctorOpinionNotes || '');
      }

      if (scope === 'ALL' || scope === 'FORMC') {
        const logistics = data.travelLogistics;
        setFormCSubmittedAtInput(toDateTimeLocalValue(logistics?.formCSubmittedAt));
        setFrroNumberInput(logistics?.frroNumber || '');
        setFormCVisaExpiryInput(toDateInputValue(logistics?.visaExpiryDate));
      }
    },
    []
  );

  const fetchLifecycle = useCallback(
    async (options?: {
      silent?: boolean;
      hydrateScope?: FormHydrationScope;
      isCancelled?: () => boolean;
    }) => {
      const silent = Boolean(options?.silent);
      const hydrateScope = options?.hydrateScope ?? 'ALL';
      const isCancelled = options?.isCancelled;
      try {
        if (!silent) {
          setLoadErrorState(null);
        }
        const res = await fetch(`/api/v1/cases/${caseId}/lifecycle`);
        const json = await res.json();
        if (isCancelled?.()) return;

        if (!res.ok || !json.success || !json.data) {
          if (silent) {
            toast.error(
              translateApiError(json, tErrors, t('loadFailed')),
              t('refreshFailedTitle')
            );
          } else {
            setLoadErrorState({ raw: json, fallbackKey: 'loadFailed' });
          }
          return;
        }

        const data = json.data as LifecycleSnapshotData;
        setSnapshot(data);
        hydrateFormsFromSnapshot(data, hydrateScope);
      } catch (err) {
        if (isCancelled?.()) return;
        console.error('Failed to load case lifecycle:', err);
        if (silent) {
          toast.error(
            translateApiError(err, tErrors, t('refreshFailed')),
            t('refreshFailedTitle')
          );
        } else {
          setLoadErrorState({ raw: err, fallbackKey: 'loadNetError' });
        }
      } finally {
        if (!silent && !isCancelled?.()) {
          setIsLoading(false);
        }
      }
    },
    [caseId, hydrateFormsFromSnapshot, t, tErrors]
  );

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void fetchLifecycle({ hydrateScope: 'ALL', isCancelled: () => cancelled });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [fetchLifecycle]);

  const hospitalOptions: SelectOption[] = useMemo(() => {
    const list = snapshot?.availableHospitals || [];
    return list.map((h) => ({
      value: h.id,
      label: `${h.name} (${h.city})`,
      description: h.accreditation || undefined,
    }));
  }, [snapshot?.availableHospitals]);

  const filteredDoctors = useMemo(() => {
    const allDoctors = snapshot?.availableDoctors || [];
    if (!selectedHospitalId) return allDoctors;
    return allDoctors.filter((d) => d.hospitalId === selectedHospitalId);
  }, [snapshot?.availableDoctors, selectedHospitalId]);

  const doctorOptions: SelectOption[] = useMemo(() => {
    return filteredDoctors.map((d) => ({
      value: d.id,
      label: formatDoctorDisplayName(d.fullName),
      description: [d.specialisation?.name, d.qualification].filter(Boolean).join(' • ') || undefined,
    }));
  }, [filteredDoctors]);

  const specialtyPresetOptions: SelectOption[] = useMemo(() => {
    return [
      { value: '', label: t('keepCurrentSteps') },
      ...CLEAN_PRESET_TEMPLATES.map((tpl) => ({
        value: tpl.id,
        label: tpl.specialtyName,
      })),
    ];
  }, [t]);

  const hasVerifiedPassport = useMemo(() => {
    return (snapshot?.documents || []).some(
      (d) => d.category === 'PASSPORT' && d.verificationStatus === 'VERIFIED'
    );
  }, [snapshot?.documents]);

  const hasClearedFitToFly = Boolean(snapshot?.case?.fitToFlyClearance?.isCleared === true);
  const unpaidBillCount = snapshot?.unpaidBillCount ?? 0;
  const unpaidInvoicesCount = snapshot?.unpaidInvoicesCount ?? 0;
  const totalUnpaidCount = unpaidBillCount + unpaidInvoicesCount;

  const currentCaseStatus = snapshot?.case?.status ?? '';

  const recommendedNextStatuses = useMemo(
    () => getRecommendedNextStatuses(currentCaseStatus, targetCarePath),
    [currentCaseStatus, targetCarePath]
  );

  const carePathOptions = useMemo(
    () =>
      CARE_PATH_TYPES.map((track) => ({
        value: track,
        label: localizeEnumLabel(track, tEnums, 'status'),
      })),
    [tEnums]
  );

  const rawGuardWithoutOverride = useMemo(() => {
    if (!currentCaseStatus) return { ok: true as const };
    return validateCaseStatusTransition({
      currentStatus: currentCaseStatus,
      nextStatus: targetStatus,
      carePathType: targetCarePath,
      isAdmin: role === 'ADMIN',
      hasVerifiedPassport,
      hasClearedFitToFly,
      unpaidBillCount,
      unpaidInvoicesCount,
      overrideReason: null,
    });
  }, [
    currentCaseStatus,
    targetCarePath,
    role,
    targetStatus,
    hasVerifiedPassport,
    hasClearedFitToFly,
    unpaidBillCount,
    unpaidInvoicesCount,
  ]);

  const liveTransitionGuard = useMemo(() => {
    if (!currentCaseStatus) return { ok: true as const };
    if (currentCaseStatus === 'CLOSED' && role === 'MANAGER' && targetStatus !== 'CLOSED') {
      return {
        ok: false as const,
        message: t('guardrails.managerClosedLocked'),
      };
    }
    const rawResult = validateCaseStatusTransition({
      currentStatus: currentCaseStatus,
      nextStatus: targetStatus,
      carePathType: targetCarePath,
      isAdmin: role === 'ADMIN',
      hasVerifiedPassport,
      hasClearedFitToFly,
      unpaidBillCount,
      unpaidInvoicesCount,
      overrideReason: role === 'ADMIN' ? overrideReason.trim() || null : null,
    });
    if (rawResult.ok) return rawResult;
    const translatedKey = GUARDRAIL_MSG_TO_KEY[rawResult.message];
    return {
      ok: false as const,
      message: translatedKey ? t(translatedKey) : rawResult.message,
    };
  }, [
    currentCaseStatus,
    targetCarePath,
    role,
    targetStatus,
    hasVerifiedPassport,
    hasClearedFitToFly,
    unpaidBillCount,
    unpaidInvoicesCount,
    overrideReason,
    t,
  ]);

  const liveFormCSlaStatus = useMemo(() => {
    return computeFormCSlaStatus(
      snapshot?.travelLogistics?.arrivalAt ?? null,
      snapshot?.travelLogistics?.formCSubmittedAt ?? null
    );
  }, [snapshot?.travelLogistics?.arrivalAt, snapshot?.travelLogistics?.formCSubmittedAt]);

  const arrivalDeadlineLabel = useMemo(() => {
    const arrivalAt = snapshot?.travelLogistics?.arrivalAt;
    if (!arrivalAt) return null;
    const dt = new Date(arrivalAt);
    if (Number.isNaN(dt.getTime())) return null;
    return formatLocalizedDate(
      new Date(dt.getTime() + 24 * 60 * 60 * 1000).toISOString(),
      locale,
      'dateTime'
    );
  }, [snapshot?.travelLogistics?.arrivalAt, locale]);

  const billMetrics = useMemo(() => {
    const bills = (snapshot?.medicalBills || []).filter((b) => b.status !== 'CANCELLED');
    const totalAmountDisplay = bills.reduce(
      (sum, b) => sum + convert(Number(b.totalAmount) || 0, currentCurrency, b.currency || 'USD'),
      0
    );
    const paidAmountDisplay = bills.reduce(
      (sum, b) => sum + convert(Number(b.paidAmount) || 0, currentCurrency, b.currency || 'USD'),
      0
    );
    const remainingDisplay = Math.max(0, totalAmountDisplay - paidAmountDisplay);
    return {
      count: snapshot?.medicalBills?.length || 0,
      activeCount: bills.length,
      totalAmountDisplay,
      paidAmountDisplay,
      remainingDisplay,
    };
  }, [snapshot?.medicalBills, convert, currentCurrency]);

  const isDirty = useMemo(() => {
    if (!snapshot) return false;
    const snapCase = snapshot.case;
    const plan = snapshot.treatmentPlan;
    const logistics = snapshot.travelLogistics;

    const assignmentDirty =
      selectedHospitalId !== (snapCase.hospitalId || '') ||
      selectedDoctorId !== (snapCase.primaryDoctorId || '') ||
      Boolean(selectedSpecialtyId) ||
      Boolean(assignmentNotes.trim());

    const statusDirty =
      targetStatus !== (snapCase.status || 'INQUIRY_RECEIVED') ||
      isUrgent !== Boolean(snapCase.isUrgent) ||
      caseNotes !== (snapCase.notes || '') ||
      escalationNote !== (snapCase.escalationNote || '') ||
      Boolean(overrideReason.trim());

    const baselineCost =
      plan?.estimatedCostUsd !== undefined && plan?.estimatedCostUsd !== null
        ? String(plan.estimatedCostUsd)
        : '';
    const baselineDeposit =
      plan?.depositRequiredUsd !== undefined && plan?.depositRequiredUsd !== null
        ? String(plan.depositRequiredUsd)
        : '';
    const baselineInclusions = Array.isArray(plan?.inclusions) ? plan.inclusions.join('\n') : '';
    const baselineExclusions = Array.isArray(plan?.exclusions) ? plan.exclusions.join('\n') : '';

    const planDirty =
      diagnosis !== (plan?.diagnosis || '') ||
      procedureName !== (plan?.procedureName || '') ||
      planSpecialty !== (plan?.specialty || '') ||
      hospitalLosDays !== String(plan?.hospitalLosDays ?? 3) ||
      recoveryStayDays !== String(plan?.recoveryStayDays ?? 5) ||
      estimatedCostUsd !== baselineCost ||
      depositRequiredUsd !== baselineDeposit ||
      inclusionsText !== baselineInclusions ||
      exclusionsText !== baselineExclusions ||
      doctorOpinionNotes !== (plan?.doctorOpinionNotes || '');

    const formCDirty =
      formCSubmittedAtInput !== toDateTimeLocalValue(logistics?.formCSubmittedAt) ||
      frroNumberInput !== (logistics?.frroNumber || '') ||
      formCVisaExpiryInput !== toDateInputValue(logistics?.visaExpiryDate);

    return assignmentDirty || statusDirty || planDirty || formCDirty;
  }, [
    snapshot,
    selectedHospitalId,
    selectedDoctorId,
    selectedSpecialtyId,
    assignmentNotes,
    targetStatus,
    isUrgent,
    caseNotes,
    escalationNote,
    overrideReason,
    diagnosis,
    procedureName,
    planSpecialty,
    hospitalLosDays,
    recoveryStayDays,
    estimatedCostUsd,
    depositRequiredUsd,
    inclusionsText,
    exclusionsText,
    doctorOpinionNotes,
    formCSubmittedAtInput,
    frroNumberInput,
    formCVisaExpiryInput,
  ]);

  useUnsavedChangesGuard(isDirty, t('unsavedGuard'));

  const executeAssignClinicalTeam = async () => {
    setIsAssigningTeam(true);
    try {
      const res = await fetch(`/api/v1/cases/${caseId}/lifecycle`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ASSIGN_CLINICAL_TEAM',
          hospitalId: selectedHospitalId,
          primaryDoctorId: selectedDoctorId,
          ...(selectedSpecialtyId ? { specialtyId: selectedSpecialtyId } : {}),
          ...(assignmentNotes.trim() ? { notes: assignmentNotes.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(
          translateApiError(json, tErrors, t('toasts.assignFailed')),
          t('toasts.assignErrorTitle')
        );
        return;
      }

      toast.success(t('toasts.assignSuccess'), t('toasts.assignSuccessTitle'));
      setAssignmentNotes('');
      setSelectedSpecialtyId('');
      setIsEditingTeam(false);
      await fetchLifecycle({ silent: true, hydrateScope: 'TRIAGE' });
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('toasts.assignNetError')),
        t('toasts.connectionErrorTitle')
      );
    } finally {
      setIsAssigningTeam(false);
      setPendingConfirm(null);
    }
  };

  const handleAssignClinicalTeam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedHospitalId || !selectedDoctorId) {
      toast.error(t('toasts.selectionRequired'), t('toasts.selectionRequiredTitle'));
      return;
    }
    setPendingConfirm({ kind: 'ASSIGN_TEAM' });
  };

  const executeSaveCaseStatusAndNotes = async () => {
    if (!snapshot?.case) return;
    setIsSavingStatus(true);
    try {
      const endpoint = role === 'ADMIN' ? '/api/v1/admin/cases' : '/api/v1/manager/cases';
      const bodyPayload =
        role === 'ADMIN'
          ? {
              id: caseId,
              status: targetStatus,
              carePathType: targetCarePath,
              notes: caseNotes,
              isUrgent,
              escalationNote: escalationNote.trim() || null,
              ...(overrideReason.trim() ? { overrideReason: overrideReason.trim() } : {}),
            }
          : {
              caseId,
              status: targetStatus,
              carePathType: targetCarePath,
              notes: caseNotes,
              isUrgent,
              escalationNote: escalationNote.trim() || null,
            };

      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const json = await res.json();

      if (!res.ok || (role === 'ADMIN' && !json.success)) {
        toast.error(
          translateApiError(json, tErrors, t('toasts.statusUpdateFailed')),
          t('toasts.transitionBlockedTitle')
        );
        return;
      }

      toast.success(
        t('toasts.caseUpdated', {
          status: localizeEnumLabel(targetStatus, tEnums, 'status'),
        }),
        t('toasts.caseUpdatedTitle')
      );
      setOverrideReason('');
      setShowStagePicker(false);
      setShowNotesEditor(false);
      await fetchLifecycle({ silent: true, hydrateScope: 'TRIAGE' });
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('toasts.statusNetError')),
        t('toasts.connectionErrorTitle')
      );
    } finally {
      setIsSavingStatus(false);
      setPendingConfirm(null);
    }
  };

  const handleSaveCaseStatusAndNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot?.case) return;

    if (!liveTransitionGuard.ok) {
      toast.error(liveTransitionGuard.message, t('toasts.guardrailTitle'));
      return;
    }

    const currentIdx = CASE_STATUS_ORDER.indexOf(
      currentCaseStatus as (typeof CASE_STATUS_ORDER)[number]
    );
    const nextIdx = CASE_STATUS_ORDER.indexOf(
      targetStatus as (typeof CASE_STATUS_ORDER)[number]
    );
    const isRollback = currentIdx >= 0 && nextIdx >= 0 && nextIdx < currentIdx;
    const isOverride = Boolean(overrideReason.trim());
    const isClosing = targetStatus === 'CLOSED' && currentCaseStatus !== 'CLOSED';
    const isStatusChange = targetStatus !== currentCaseStatus;
    const isTrackChange = targetCarePath !== (snapshot.case.carePathType || 'UNDECIDED');
    const isUrgencyChange =
      isUrgent !== Boolean(snapshot.case.isUrgent) ||
      (escalationNote.trim() !== (snapshot.case.escalationNote || '').trim() &&
        Boolean(escalationNote.trim()));

    if (isClosing || isOverride || isRollback || isStatusChange || isTrackChange || isUrgencyChange) {
      setPendingConfirm({
        kind: 'SAVE_STATUS',
        isClosing,
        isOverride,
        isRollback,
        isStatusChange,
        isUrgencyChange,
      });
      return;
    }

    await executeSaveCaseStatusAndNotes();
  };

  const executePublishTreatmentPlan = async (params: {
    parsedCost: number;
    parsedDeposit: number | null;
    inclusions: string[];
    exclusions: string[];
  }) => {
    setIsPublishingPlan(true);
    try {
      const res = await fetch(`/api/v1/cases/${caseId}/lifecycle`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'PUBLISH_TREATMENT_PLAN',
          diagnosis: diagnosis.trim(),
          procedureName: procedureName.trim(),
          specialty: planSpecialty.trim() || null,
          hospitalLosDays: Number(hospitalLosDays) || 0,
          recoveryStayDays: Number(recoveryStayDays) || 0,
          estimatedCostUsd: params.parsedCost,
          depositRequiredUsd: params.parsedDeposit,
          currency: snapshot?.treatmentPlan?.currency || 'USD',
          inclusions: params.inclusions,
          exclusions: params.exclusions,
          ...(role === 'ADMIN' ? { doctorOpinionNotes: doctorOpinionNotes.trim() || null } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(
          translateApiError(json, tErrors, t('toasts.publishFailed')),
          t('toasts.publishFailedTitle')
        );
        return;
      }

      toast.success(t('toasts.planPublished'), t('toasts.planPublishedTitle'));
      setIsEditingPlan(false);
      await fetchLifecycle({ silent: true, hydrateScope: 'PLAN' });
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('toasts.planNetError')),
        t('toasts.connectionErrorTitle')
      );
    } finally {
      setIsPublishingPlan(false);
      setPendingConfirm(null);
    }
  };

  const handlePublishTreatmentPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!diagnosis.trim() || !procedureName.trim()) {
      toast.error(t('toasts.diagnosisRequired'), t('toasts.validationTitle'));
      return;
    }

    const parsedCost = Number(estimatedCostUsd);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      toast.error(t('toasts.costInvalid'), t('toasts.validationTitle'));
      return;
    }

    const inclusions = inclusionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const exclusions = exclusionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const parsedDeposit = depositRequiredUsd.trim() ? Number(depositRequiredUsd) : null;
    if (parsedDeposit !== null && (!Number.isFinite(parsedDeposit) || parsedDeposit < 0)) {
      toast.error(t('toasts.depositInvalid'), t('toasts.validationTitle'));
      return;
    }

    setPendingConfirm({
      kind: 'PUBLISH_PLAN',
      parsedCost,
      parsedDeposit,
      inclusions,
      exclusions,
    });
  };

  const executeRecordFormC = async () => {
    setIsRecordingFormC(true);
    try {
      const res = await fetch(`/api/v1/cases/${caseId}/lifecycle`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'RECORD_FORM_C',
          formCSubmittedAt: formCSubmittedAtInput
            ? new Date(
                /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(formCSubmittedAtInput)
                  ? `${formCSubmittedAtInput}:00+05:30`
                  : formCSubmittedAtInput
              ).toISOString()
            : new Date().toISOString(),
          frroNumber: frroNumberInput.trim() || null,
          visaExpiryDate: formCVisaExpiryInput.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(
          translateApiError(json, tErrors, t('toasts.formCFailed')),
          t('toasts.complianceErrorTitle')
        );
        return;
      }

      toast.success(t('toasts.formCRecorded'), t('toasts.formCRecordedTitle'));
      setIsEditingFormC(false);
      await fetchLifecycle({ silent: true, hydrateScope: 'FORMC' });
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('toasts.formCNetError')),
        t('toasts.connectionErrorTitle')
      );
    } finally {
      setIsRecordingFormC(false);
      setPendingConfirm(null);
    }
  };

  const handleRecordFormC = (e: React.FormEvent) => {
    e.preventDefault();
    setPendingConfirm({ kind: 'RECORD_FORM_C' });
  };

  const executeQuoteDecision = async (
    quote: HospitalQuoteSummary,
    status: 'ACCEPTED_BY_PATIENT' | 'REJECTED'
  ) => {
    setQuoteActionId(quote.id);
    try {
      const res = await fetch(`/api/v1/manager/cases/${caseId}/quotes/${quote.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(
          translateApiError(
            json,
            tErrors,
            status === 'ACCEPTED_BY_PATIENT'
              ? 'Failed to accept hospital quote'
              : 'Failed to reject hospital quote'
          ),
          'Quote Update Failed'
        );
        return;
      }

      toast.success(
        status === 'ACCEPTED_BY_PATIENT'
          ? `Accepted quote from ${quote.hospital?.name || 'partner hospital'}.`
          : `Rejected quote from ${quote.hospital?.name || 'partner hospital'}.`,
        status === 'ACCEPTED_BY_PATIENT' ? 'Quote Accepted' : 'Quote Rejected'
      );
      await fetchLifecycle({ silent: true, hydrateScope: 'TRIAGE' });
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, 'Network error updating hospital quote'),
        t('toasts.connectionErrorTitle')
      );
    } finally {
      setQuoteActionId(null);
      setPendingConfirm(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[420px] gap-3">
        <div
          role="status"
          className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin"
        >
          <span className="sr-only">{t('loading')}</span>
        </div>
        <p className="text-xs font-medium text-surface-500">{t('loading')}</p>
      </div>
    );
  }

  if (loadErrorState || !snapshot) {
    return (
      <div className="space-y-4">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 min-h-11 text-xs font-medium text-surface-600 hover:text-surface-900"
        >
          <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
          <span>{t('backToCases')}</span>
        </Link>
        <Card className="p-6 border-danger-200 bg-danger-50 text-center space-y-2">
          <h1 className="text-lg font-semibold text-danger-900">
            {t('unableTitle')}
          </h1>
          <p className="text-xs font-normal text-danger-700">
            {loadErrorState
              ? translateApiError(
                  loadErrorState.raw,
                  tErrors,
                  t(loadErrorState.fallbackKey)
                )
              : t('unableFallback')}
          </p>
        </Card>
      </div>
    );
  }

  const c = snapshot.case;
  const isClosed = c.status === 'CLOSED';
  const formCBadgeVariant = FORM_C_SLA_VARIANT[liveFormCSlaStatus];
  const formCBadgeLabel = t(`formCSla.${liveFormCSlaStatus}`);
  const dischargeDoc = snapshot.documents.find(
    (d) => d.category === 'DISCHARGE_SUMMARY' && d.verificationStatus !== 'REJECTED'
  );
  const fitToFlyDoc = snapshot.documents.find(
    (d) => d.category === 'FIT_TO_FLY_CERTIFICATE' && d.verificationStatus !== 'REJECTED'
  );
  const ftf = c.fitToFlyClearance ?? null;
  const checklist = ftf?.checklist ?? null;
  const followUps: FollowUpMilestone[] =
    snapshot.postReturnFollowUps && snapshot.postReturnFollowUps.length > 0
      ? snapshot.postReturnFollowUps
      : FOLLOW_UP_MILESTONES.map((milestone) => ({
          milestone,
          dueAt: '',
          status: 'PENDING',
        }));

  const accommodationsHref =
    role === 'ADMIN' ? '/admin/accommodations' : '/manager/accommodations';
  const billingHref =
    role === 'ADMIN' ? '/admin/billing' : `/manager/billing?caseId=${caseId}`;
  const hasAssignedTeam = Boolean(snapshot.hospital && snapshot.primaryDoctor);
  const hasPublishedPlan = Boolean(snapshot.treatmentPlan?.publishedAt);
  const hasRecordedFormC = Boolean(snapshot.travelLogistics?.formCSubmittedAt);
  const currentPhaseIdx = getCasePhaseIndex(currentCaseStatus);

  const travelArrivalGate = (() => {
    const logistics = snapshot.travelLogistics;
    if (hasRecordedFormC) {
      return { variant: 'success' as const, label: t('triage.travelArrivedFormC') };
    }
    if (liveFormCSlaStatus === 'OVERDUE_STATUTORY') {
      return { variant: 'danger' as const, label: t('triage.travelArrivedFormCOverdue') };
    }
    if (liveFormCSlaStatus === 'DUE_WITHIN_24H') {
      return { variant: 'warning' as const, label: t('triage.travelArrivedFormCDue') };
    }
    if (logistics?.pickupConfirmed) {
      return { variant: 'primary' as const, label: t('triage.travelPickupConfirmed') };
    }
    if (logistics?.arrivalAt || logistics?.arrivalFlightNo) {
      return { variant: 'info' as const, label: t('triage.travelFlightScheduled') };
    }
    if (logistics?.visaNumber) {
      return { variant: 'info' as const, label: t('triage.travelVisaIssued') };
    }
    return { variant: 'default' as const, label: t('triage.travelNotScheduled') };
  })();

  const confirmConfig = (() => {
    if (!pendingConfirm) return null;

    if (pendingConfirm.kind === 'ASSIGN_TEAM') {
      const selectedHospital = (snapshot.availableHospitals || []).find(
        (h) => h.id === selectedHospitalId
      );
      const selectedDoctor = (snapshot.availableDoctors || []).find(
        (d) => d.id === selectedDoctorId
      );
      const selectedPreset = CLEAN_PRESET_TEMPLATES.find((tpl) => tpl.id === selectedSpecialtyId);
      const details: ConfirmDialogDetail[] = [
        { label: t('confirm.caseRefLabel'), value: c.id },
        {
          label: t('confirm.hospitalLabel'),
          value: selectedHospital
            ? `${selectedHospital.name} (${selectedHospital.city})`
            : selectedHospitalId,
        },
        {
          label: t('confirm.specialistLabel'),
          value: selectedDoctor
            ? formatDoctorDisplayName(selectedDoctor.fullName)
            : selectedDoctorId,
        },
      ];
      if (selectedPreset) {
        details.push({ label: t('confirm.presetLabel'), value: selectedPreset.specialtyName });
      }
      return {
        title: t('confirm.assignTitle'),
        message: t('confirm.assignMessage'),
        details,
        confirmLabel: t('confirm.assignConfirmBtn'),
        variant: (snapshot.hospital || snapshot.primaryDoctor ? 'warning' : 'primary') as
          | 'warning'
          | 'primary',
        loading: isAssigningTeam,
        onConfirm: () => void executeAssignClinicalTeam(),
      };
    }

    if (pendingConfirm.kind === 'SAVE_STATUS') {
      const fromLabel = localizeEnumLabel(currentCaseStatus, tEnums, 'status');
      const toLabel = localizeEnumLabel(targetStatus, tEnums, 'status');
      const details: ConfirmDialogDetail[] = [
        { label: t('confirm.caseRefLabel'), value: c.id },
      ];
      if (pendingConfirm.isStatusChange) {
        details.push({ label: t('confirm.transitionLabel'), value: `${fromLabel} → ${toLabel}` });
      }
      if (pendingConfirm.isUrgencyChange) {
        details.push({
          label: t('confirm.urgencyStatusLabel'),
          value: isUrgent ? t('confirm.urgentActiveValue') : t('confirm.urgentNormalValue'),
        });
      }
      if (overrideReason.trim()) {
        details.push({ label: t('confirm.overrideReasonLabel'), value: overrideReason.trim() });
      }
      if (pendingConfirm.isClosing && totalUnpaidCount > 0) {
        details.push({
          label: t('confirm.unpaidInvoicesLabel'),
          value: t('confirm.unpaidOverrideValue', { count: totalUnpaidCount }),
        });
      }

      const title = pendingConfirm.isClosing
        ? t('confirm.closeTitle')
        : pendingConfirm.isRollback
        ? t('confirm.rollbackTitle')
        : pendingConfirm.isOverride
        ? t('confirm.overrideTitle')
        : pendingConfirm.isStatusChange
        ? t('confirm.transitionTitle')
        : t('confirm.urgentChangeTitle');

      const message = pendingConfirm.isClosing
        ? t('confirm.closeMessage')
        : pendingConfirm.isRollback
        ? t('confirm.rollbackMessage')
        : pendingConfirm.isOverride
        ? t('confirm.overrideMessage')
        : pendingConfirm.isStatusChange
        ? t('confirm.transitionMessage')
        : t('confirm.urgentChangeMessage');

      const confirmVariant: 'danger' | 'warning' | 'primary' = pendingConfirm.isClosing
        ? 'danger'
        : pendingConfirm.isRollback || pendingConfirm.isOverride || (pendingConfirm.isUrgencyChange && isUrgent)
        ? 'warning'
        : 'primary';

      return {
        title,
        message,
        details,
        confirmLabel: pendingConfirm.isClosing
          ? t('confirm.closeConfirmBtn')
          : t('confirm.saveStatusConfirmBtn'),
        variant: confirmVariant,
        loading: isSavingStatus,
        onConfirm: () => void executeSaveCaseStatusAndNotes(),
      };
    }

    if (pendingConfirm.kind === 'PUBLISH_PLAN') {
      const hasSignedConsent = Boolean(snapshot.treatmentPlan?.consentAcceptedAt);
      const isAlreadyPublished = Boolean(snapshot.treatmentPlan?.publishedAt);
      const details: ConfirmDialogDetail[] = [
        { label: t('confirm.caseRefLabel'), value: c.id },
        {
          label: t('confirm.planTitleLabel'),
          value: `${procedureName.trim()} — ${diagnosis.trim()}`,
        },
        {
          label: t('confirm.totalCostLabel'),
          value: `$${pendingConfirm.parsedCost.toLocaleString(intlTag, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })} USD`,
        },
        {
          label: t('confirm.consentImpactLabel'),
          value: hasSignedConsent
            ? t('confirm.consentResetImpact')
            : isAlreadyPublished
            ? t('confirm.consentReviseImpact')
            : t('confirm.consentInitialImpact'),
        },
      ];
      return {
        title: hasSignedConsent
          ? t('confirm.publishResetTitle')
          : isAlreadyPublished
          ? t('confirm.publishReviseTitle')
          : t('confirm.publishNewTitle'),
        message: hasSignedConsent
          ? t('confirm.publishResetMessage')
          : isAlreadyPublished
          ? t('confirm.publishReviseMessage')
          : t('confirm.publishNewMessage'),
        details,
        confirmLabel: isAlreadyPublished
          ? t('confirm.publishReviseBtn')
          : t('confirm.publishNewBtn'),
        variant: (hasSignedConsent
          ? 'danger'
          : isAlreadyPublished
          ? 'warning'
          : 'primary') as 'danger' | 'warning' | 'primary',
        loading: isPublishingPlan,
        onConfirm: () =>
          void executePublishTreatmentPlan({
            parsedCost: pendingConfirm.parsedCost,
            parsedDeposit: pendingConfirm.parsedDeposit,
            inclusions: pendingConfirm.inclusions,
            exclusions: pendingConfirm.exclusions,
          }),
      };
    }

    if (pendingConfirm.kind === 'QUOTE_DECISION') {
      const isAccept = pendingConfirm.status === 'ACCEPTED_BY_PATIENT';
      const hospitalLabel = pendingConfirm.quote.hospital?.name || 'Partner Hospital';
      return {
        title: isAccept ? 'Accept Hospital Quote' : 'Reject Hospital Quote',
        message: isAccept
          ? `Accept "${pendingConfirm.quote.title}" from ${hospitalLabel}? Other submitted quotes for this case will be marked rejected and the hospital will be linked to the case.`
          : `Reject "${pendingConfirm.quote.title}" from ${hospitalLabel}?`,
        details: [
          { label: t('confirm.caseRefLabel'), value: c.id },
          { label: t('confirm.hospitalLabel'), value: hospitalLabel },
          {
            label: 'Estimate',
            value: `${pendingConfirm.quote.currency || 'USD'} ${Number(
              pendingConfirm.quote.estimatedCost
            ).toLocaleString(intlTag, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`,
          },
        ],
        confirmLabel: isAccept ? 'Accept Quote' : 'Reject Quote',
        variant: (isAccept ? 'primary' : 'danger') as 'primary' | 'danger',
        loading: quoteActionId === pendingConfirm.quote.id,
        onConfirm: () =>
          void executeQuoteDecision(pendingConfirm.quote, pendingConfirm.status),
      };
    }

    // RECORD_FORM_C
    const activeBooking =
      snapshot.hotelBookings.find(
        (b) => b.status === 'CHECKED_IN' || b.status === 'CONFIRMED'
      ) ||
      snapshot.hotelBookings.find((b) => b.status !== 'CANCELLED') ||
      snapshot.hotelBookings[0];
    const hotelLabel = activeBooking?.hotel?.name
      ? `${activeBooking.hotel.name}${activeBooking.hotel.city ? ` (${activeBooking.hotel.city})` : ''}`
      : t('confirm.noHotelLinked');
    const arrivalLabel = snapshot.travelLogistics?.arrivalAt
      ? formatLocalizedDate(snapshot.travelLogistics.arrivalAt, locale, 'dateTime')
      : t('confirm.arrivalNotLogged');

    const formCDetails: ConfirmDialogDetail[] = [{ label: t('confirm.caseRefLabel'), value: c.id }];
    if (frroNumberInput.trim()) {
      formCDetails.push({ label: t('confirm.frroRefLabel'), value: frroNumberInput.trim() });
    }
    formCDetails.push(
      { label: t('confirm.hotelArrivalLabel'), value: `${hotelLabel} · ${arrivalLabel}` },
      {
        label: t('confirm.filingTimestampLabel'),
        value: formCSubmittedAtInput
          ? formatLocalizedDate(formCSubmittedAtInput, locale, 'dateTime')
          : t('confirm.currentTimestamp'),
      }
    );

    return {
      title: t('confirm.formCTitle'),
      message: t('confirm.formCMessage'),
      details: formCDetails,
      confirmLabel: t('confirm.formCConfirmBtn'),
      variant: 'warning' as const,
      loading: isRecordingFormC,
      onConfirm: () => void executeRecordFormC(),
    };
  })();

  return (
    <div className="space-y-6">
      {/* ─── Unified Case Header Sheet (zero cramped mini-boxes) ────────── */}
      <div className="bg-white border border-surface-200 rounded-lg p-5 sm:p-6 shadow-2xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 min-h-11 px-2 -ms-2 rounded-md text-xs font-medium text-surface-600 hover:text-surface-900 hover:bg-surface-100 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
            <span>{role === 'ADMIN' ? t('backToAllCases') : t('backToPipeline')}</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={
                role === 'ADMIN'
                  ? `/admin/cases/${caseId}/pathway`
                  : `/manager/cases/${caseId}/pathway`
              }
              className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-md border border-surface-400 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('fullPathwayView')}</span>
            </Link>
            <Link
              href={billingHref}
              className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-md border border-surface-400 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
            >
              <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('billingDesk')}</span>
            </Link>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.025em] leading-[1.15] text-surface-900">
              {c.patient.user.fullName}
            </h1>
            <CaseStatusBadge status={c.status} />
            {c.isUrgent && (
              <Badge variant="danger" dot>
                {t('urgentBadge')}
              </Badge>
            )}
            <Badge variant={formCBadgeVariant} dot>
              {formCBadgeLabel}
            </Badge>
          </div>
          <p className="text-[13px] text-surface-500 flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums">
            <span>{c.patient.user.email}</span>
            <span aria-hidden="true">·</span>
            <span>{t('nationalityLabel', { country: c.patient.nationality })}</span>
            <span aria-hidden="true">·</span>
            <span>{t('passportLabel', { passport: c.patient.passportNo })}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-xs text-surface-600">{t('caseLabel', { caseId: c.id })}</span>
          </p>
        </div>

        {/* Flat hairline metadata strip (strong uppercase meta label vs 15px bold value) */}
        <dl className="pt-4 border-t border-surface-200 grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-3">
          <div className="min-w-0">
            <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
              {t('hospitalCardLabel')}
            </dt>
            <dd className="text-[15px] font-semibold text-surface-900 mt-1 break-words">
              {snapshot.hospital?.name || t('unassigned')}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
              {t('specialistCardLabel')}
            </dt>
            <dd className="text-[15px] font-semibold text-surface-900 mt-1 break-words">
              {snapshot.primaryDoctor
                ? formatDoctorDisplayName(snapshot.primaryDoctor.fullName)
                : t('unassigned')}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
              {t('unpaidInvoicesCardLabel')}
            </dt>
            <dd className="mt-1">
              <Link
                href={billingHref}
                className={`text-[15px] font-bold tabular-nums hover:underline ${
                  totalUnpaidCount === 0 ? 'text-success-700' : 'text-warning-700'
                }`}
              >
                {totalUnpaidCount === 0
                  ? t('allSettledCount')
                  : t('pendingCount', { count: totalUnpaidCount })}
              </Link>
            </dd>
          </div>
        </dl>
      </div>

      {/* ─── 5-Tab Horizontal Navigation (2px underline, min-h-11) ──────── */}
      <div
        role="tablist"
        aria-label={t('tablistAria')}
        className="border-b border-surface-200 flex items-center gap-1 overflow-x-auto edge-fade-scroller no-scrollbar"
      >
        {WORKSPACE_TAB_ITEMS.map((tab) => {
          const isActive = activeTab === tab.key;
          const TabIcon = tab.Icon;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleSelectTab(tab.key)}
              className={`inline-flex items-center gap-2 px-4 min-h-11 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                isActive
                  ? 'border-primary-600 text-primary-700'
                  : 'border-transparent text-surface-600 hover:text-surface-900'
              }`}
            >
              <TabIcon
                className={`w-4 h-4 shrink-0 ${
                  isActive ? 'text-primary-600' : 'text-surface-500'
                }`}
                aria-hidden="true"
              />
              <span>{t(`tabs.${tab.key}`)}</span>
            </button>
          );
        })}
      </div>

      {/* ─── Tab 1: Care Team & Stage Control (generous 5/7 split, single primary CTA) ── */}
      {activeTab === 'triage' && (() => {
        const hasPendingStageChanges =
          targetStatus !== currentCaseStatus ||
          targetCarePath !== (c.carePathType || 'UNDECIDED') ||
          caseNotes !== (c.notes || '') ||
          isUrgent !== Boolean(c.isUrgent) ||
          escalationNote.trim() !== (c.escalationNote || '').trim() ||
          Boolean(overrideReason.trim());

        const noteParagraphs = caseNotes
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean);

        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
            {/* Care Team Sheet (5/12, sticky on desktop) */}
            <Card padding="none" className="lg:col-span-5 lg:sticky lg:top-24 overflow-hidden">
              <div className="px-6 py-5 border-b border-surface-200 flex items-center justify-between gap-3">
                <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2.5 min-w-0">
                  <Stethoscope className="w-[18px] h-[18px] text-primary-600 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t('triage.assignTitle')}</span>
                </h2>
                {hasAssignedTeam && !isEditingTeam && !isClosed && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setIsEditingTeam(true)}
                    className="shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('triage.reassignTeamBtn')}</span>
                  </Button>
                )}
              </div>

              {hasAssignedTeam && !isEditingTeam ? (
                <div className="px-6 py-2">
                  <dl className="divide-y divide-surface-200">
                    <div className="py-5 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                          {t('triage.hospitalField')}
                        </dt>
                        <dd className="text-[15px] font-semibold text-surface-900">
                          {snapshot.hospital?.name}
                        </dd>
                        {(snapshot.hospital?.city || snapshot.hospital?.accreditation) && (
                          <p className="text-[13px] text-surface-500">
                            {[snapshot.hospital?.city, snapshot.hospital?.accreditation]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </div>
                      <Badge variant="success" size="sm" dot>
                        {t('triage.assignedBadge')}
                      </Badge>
                    </div>

                    <div className="py-5 space-y-1">
                      <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('triage.doctorField')}
                      </dt>
                      <dd className="text-[15px] font-semibold text-surface-900">
                        {snapshot.primaryDoctor
                          ? formatDoctorDisplayName(snapshot.primaryDoctor.fullName)
                          : t('unassigned')}
                      </dd>
                      {snapshot.primaryDoctor && (
                        <p className="text-[13px] text-surface-500">
                          {[
                            snapshot.primaryDoctor.specialisation?.name,
                            snapshot.primaryDoctor.qualification,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                  </dl>

                  {Boolean(c.escalationNote?.trim()) && (
                    <div className="border-t border-surface-200 py-5 space-y-1.5">
                      <p className="text-xs font-semibold text-danger-700 flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{t('triage.escalationField')}</span>
                      </p>
                      <p className="text-sm text-surface-800 leading-relaxed">
                        {c.escalationNote}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleAssignClinicalTeam} className="flex flex-col">
                  <div className="p-6 space-y-5">
                    <p className="text-[13px] text-surface-500 leading-relaxed">
                      {t('triage.assignSubtitle')}
                    </p>

                    <div className="space-y-5">
                      <Select
                        label={t('triage.hospitalField')}
                        searchable
                        required
                        options={hospitalOptions}
                        value={selectedHospitalId}
                        onChange={(val) => {
                          setSelectedHospitalId(val);
                          const stillValid = (snapshot.availableDoctors || []).some(
                            (d) => d.id === selectedDoctorId && d.hospitalId === val
                          );
                          if (!stillValid) setSelectedDoctorId('');
                        }}
                        placeholder={t('triage.hospitalPlaceholder')}
                        disabled={isClosed}
                      />

                      <Select
                        label={t('triage.doctorField')}
                        searchable
                        required
                        options={doctorOptions}
                        value={selectedDoctorId}
                        onChange={setSelectedDoctorId}
                        placeholder={
                          selectedHospitalId
                            ? t('triage.doctorPlaceholderHospital')
                            : t('triage.doctorPlaceholderFirst')
                        }
                        helperText={
                          selectedHospitalId && doctorOptions.length === 0
                            ? t('triage.doctorHelperEmpty')
                            : t('triage.doctorHelperFiltered')
                        }
                        disabled={isClosed || !selectedHospitalId}
                      />

                      <Select
                        label={t('triage.presetField')}
                        options={specialtyPresetOptions}
                        value={selectedSpecialtyId}
                        onChange={setSelectedSpecialtyId}
                        helperText={t('triage.presetHelper')}
                        disabled={isClosed}
                      />

                      <div className="space-y-1.5">
                        <label
                          htmlFor="triage-assignment-notes"
                          className="block text-xs font-semibold text-surface-700"
                        >
                          {t('triage.handoffNotesField')}
                        </label>
                        <textarea
                          id="triage-assignment-notes"
                          rows={3}
                          value={assignmentNotes}
                          onChange={(e) => setAssignmentNotes(e.target.value)}
                          disabled={isClosed}
                          placeholder={t('triage.handoffNotesPlaceholder')}
                          className="w-full p-3 rounded-md border border-surface-300 hover:border-surface-400 bg-white text-sm leading-relaxed text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none disabled:bg-surface-100 transition-colors"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="px-6 py-4 bg-surface-50/80 border-t border-surface-200 flex items-center justify-end gap-2.5">
                    {hasAssignedTeam && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isAssigningTeam}
                        onClick={() => {
                          setSelectedHospitalId(c.hospitalId || '');
                          setSelectedDoctorId(c.primaryDoctorId || '');
                          setSelectedSpecialtyId('');
                          setAssignmentNotes('');
                          setIsEditingTeam(false);
                        }}
                      >
                        {t('triage.cancelReassignBtn')}
                      </Button>
                    )}
                    <Button
                      type="submit"
                      size="sm"
                      variant={hasAssignedTeam ? 'secondary' : 'primary'}
                      isLoading={isAssigningTeam}
                      disabled={isClosed || !selectedHospitalId || !selectedDoctorId}
                    >
                      {isAssigningTeam ? t('triage.assigningBtn') : t('triage.assignBtn')}
                    </Button>
                  </div>
                </form>
              )}
            </Card>

            {/* Stage, Readiness & Notes Sheet (7/12, open breathing room, single primary CTA) */}
            <Card padding="none" className="lg:col-span-7 overflow-hidden">
              <div className="px-6 py-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2.5">
                    <ShieldCheck className="w-[18px] h-[18px] text-primary-600 shrink-0" aria-hidden="true" />
                    <span>{t('triage.statusTitle')}</span>
                  </h2>
                  <p className="text-[13px] text-surface-500">
                    {t('triage.currentStageLabel')} · {t(`triage.phases.${CASE_PHASE_GROUPS[currentPhaseIdx].key}`)}
                  </p>
                </div>
                <div className="w-32 grid grid-cols-6 gap-1.5 shrink-0" aria-hidden="true">
                  {CASE_PHASE_GROUPS.map((phase, idx) => (
                    <div
                      key={phase.key}
                      className={`h-1.5 rounded-full ${
                        idx < currentPhaseIdx
                          ? 'bg-primary-500'
                          : idx === currentPhaseIdx
                          ? 'bg-primary-700'
                          : 'bg-surface-200'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Clean open Readiness Gate strip (no cramped mini-boxes) */}
              <div className="px-6 py-4 bg-surface-50/70 border-y border-surface-200 flex flex-wrap items-center gap-x-8 gap-y-3">
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-surface-500">
                    {t('triage.passportGateLabel')}
                  </span>
                  <Badge variant={hasVerifiedPassport ? 'success' : 'warning'} dot size="sm" className="w-fit">
                    {hasVerifiedPassport ? t('triage.verified') : t('triage.unverified')}
                  </Badge>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectTab('visa_travel')}
                  title={t('triage.travelGateJumpTitle')}
                  className="group flex flex-col gap-1 min-w-0 text-start rounded-md -m-1.5 p-1.5 hover:bg-surface-100/90 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
                >
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-surface-500 group-hover:text-primary-700 inline-flex items-center gap-1 transition-colors">
                    <Plane className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{t('triage.travelGateLabel')}</span>
                  </span>
                  <Badge variant={travelArrivalGate.variant} dot size="sm" className="w-fit">
                    {travelArrivalGate.label}
                  </Badge>
                </button>
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-surface-500">
                    {t('triage.ftfGateLabel')}
                  </span>
                  <Badge variant={hasClearedFitToFly ? 'success' : 'default'} dot size="sm" className="w-fit">
                    {hasClearedFitToFly ? t('triage.cleared') : t('triage.pending')}
                  </Badge>
                </div>
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-surface-500">
                    {t('triage.billingGateLabel')}
                  </span>
                  <Badge
                    variant={totalUnpaidCount === 0 ? 'success' : 'warning'}
                    dot
                    size="sm"
                    className="w-fit"
                  >
                    {totalUnpaidCount === 0
                      ? t('triage.settled')
                      : t('triage.unpaidCount', { count: totalUnpaidCount })}
                  </Badge>
                </div>
              </div>

              <form onSubmit={handleSaveCaseStatusAndNotes} className="divide-y divide-surface-200">
                {/* Care Track & Stage Transition */}
                <div className="p-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 items-end">
                    {!(isClosed && role === 'MANAGER') ? (
                      <Select
                        label={t('triage.carePathLabel')}
                        value={targetCarePath}
                        onChange={setTargetCarePath}
                        options={carePathOptions}
                      />
                    ) : (
                      <div />
                    )}

                    <div className="space-y-1.5 min-w-0 pb-1">
                      <span className="block text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('triage.currentStageLabel')}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 min-h-9">
                        <CaseStatusBadge status={currentCaseStatus} />
                        {targetStatus !== currentCaseStatus && (
                          <>
                            <ArrowRight className="w-3.5 h-3.5 text-primary-600 shrink-0 rtl-flip" aria-hidden="true" />
                            <CaseStatusBadge status={targetStatus} />
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {recommendedNextStatuses.length > 0 && !(isClosed && role === 'MANAGER') && (
                    <div className="space-y-2.5 pt-1">
                      <span className="block text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('triage.recommendedNextLabel')}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {recommendedNextStatuses.map((nextOpt) => {
                          const isSelected = targetStatus === nextOpt;
                          return isSelected ? (
                            <Badge key={nextOpt} variant="info" size="sm" dot>
                              {t('triage.nextStageSelectedBadge')} · {localizeEnumLabel(nextOpt, tEnums, 'status')}
                            </Badge>
                          ) : (
                            <Button
                              key={nextOpt}
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => setTargetStatus(nextOpt)}
                            >
                              <span>
                                {t('triage.selectNextStageBtn', {
                                  stage: localizeEnumLabel(nextOpt, tEnums, 'status'),
                                })}
                              </span>
                              <ArrowRight className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {isClosed && role === 'MANAGER' ? (
                    <p className="text-xs text-surface-500">{t('triage.closedLockedHelper')}</p>
                  ) : (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => setShowStagePicker((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 min-h-9 text-xs font-semibold text-primary-700 hover:text-primary-800 transition-colors"
                      >
                        {showStagePicker ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {showStagePicker
                            ? t('triage.hideStageListBtn')
                            : t('triage.chooseOtherStageBtn')}
                        </span>
                      </button>

                      {showStagePicker && (() => {
                        const currentStatusIdx = CASE_STATUS_ORDER.indexOf(
                          currentCaseStatus as (typeof CASE_STATUS_ORDER)[number]
                        );
                        return (
                          <div
                            role="group"
                            aria-label={t('triage.lifecycleStatusField')}
                            className="mt-3 rounded-lg border border-surface-200 bg-surface-50/50 divide-y divide-surface-200 overflow-hidden"
                          >
                            {CASE_PHASE_GROUPS.map((group, groupIdx) => {
                              const isPastPhase = groupIdx < currentPhaseIdx;
                              const isActivePhase = groupIdx === currentPhaseIdx;
                              return (
                                <div
                                  key={group.key}
                                  className={`flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-4 py-3 ${
                                    isActivePhase ? 'bg-white' : ''
                                  }`}
                                >
                                  <div className="sm:w-44 shrink-0 flex items-center gap-2.5 min-w-0">
                                    {isPastPhase ? (
                                      <CheckCircle2
                                        className="w-3.5 h-3.5 text-primary-600 shrink-0"
                                        aria-hidden="true"
                                      />
                                    ) : isActivePhase ? (
                                      <span
                                        className="w-2.5 h-2.5 mx-0.5 rounded-full bg-primary-600 ring-4 ring-primary-100 shrink-0"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <span
                                        className="w-2.5 h-2.5 mx-0.5 rounded-full border border-surface-300 bg-white shrink-0"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span
                                      className={`text-xs font-semibold truncate ${
                                        isActivePhase
                                          ? 'text-surface-900'
                                          : isPastPhase
                                          ? 'text-surface-700'
                                          : 'text-surface-500'
                                      }`}
                                    >
                                      {t(`triage.phases.${group.key}`)}
                                    </span>
                                  </div>

                                  <div className="flex-1 flex flex-wrap gap-1.5 min-w-0">
                                    {group.statuses.map((st) => {
                                      const isSelected = targetStatus === st;
                                      const isCurrent = currentCaseStatus === st;
                                      const stIdx = CASE_STATUS_ORDER.indexOf(
                                        st as (typeof CASE_STATUS_ORDER)[number]
                                      );
                                      const isPastStage =
                                        currentStatusIdx >= 0 && stIdx >= 0 && stIdx < currentStatusIdx;

                                      return (
                                        <button
                                          key={st}
                                          type="button"
                                          aria-pressed={isSelected}
                                          onClick={() => setTargetStatus(st)}
                                          className={`inline-flex items-center gap-1.5 min-h-9 px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                                            isSelected
                                              ? 'bg-primary-600 text-white border border-primary-600 shadow-2xs'
                                              : isCurrent
                                              ? 'bg-primary-50 text-primary-800 border border-primary-200 hover:bg-primary-100'
                                              : isPastStage
                                              ? 'bg-white text-surface-600 border border-surface-200 hover:bg-surface-100 hover:text-surface-900'
                                              : 'bg-white text-surface-700 border border-surface-200 hover:bg-surface-100 hover:border-surface-300 hover:text-surface-900'
                                          }`}
                                        >
                                          {isSelected && (
                                            <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                                          )}
                                          {!isSelected && isCurrent && (
                                            <span
                                              className="w-1.5 h-1.5 rounded-full bg-primary-600 shrink-0"
                                              aria-hidden="true"
                                            />
                                          )}
                                          <span>{localizeEnumLabel(st, tEnums, 'status')}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {!liveTransitionGuard.ok && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-md bg-warning-50 border border-warning-200 text-warning-900 text-sm flex items-start gap-2.5"
                    >
                      <AlertTriangle className="w-4 h-4 text-warning-600 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="space-y-0.5">
                        <p className="font-semibold text-xs">{t('triage.guardrailActiveTitle')}</p>
                        <p className="text-sm text-warning-800">{liveTransitionGuard.message}</p>
                      </div>
                    </div>
                  )}

                  {role === 'ADMIN' &&
                    (!rawGuardWithoutOverride.ok ||
                      Boolean(overrideReason.trim()) ||
                      (isClosed && targetStatus !== 'CLOSED')) && (
                      <Input
                        label={t('triage.overrideField')}
                        type="text"
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        placeholder={t('triage.overridePlaceholder')}
                        helperText={t('triage.overrideHelper')}
                      />
                    )}
                </div>

                {/* Clean Coordinator Case Assessment Notes */}
                <div className="p-6 space-y-3">
                  {!showNotesEditor && caseNotes === (c.notes || '') ? (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                          {t('triage.caseNotesField')}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setShowNotesEditor(true)}
                          className="shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{caseNotes.trim() ? t('triage.editNotesBtn') : t('triage.addNotesBtn')}</span>
                        </Button>
                      </div>
                      {noteParagraphs.length > 0 ? (
                        <div className="space-y-2 text-sm text-surface-800 leading-relaxed max-w-[65ch]">
                          {noteParagraphs.map((para, idx) => (
                            <p key={idx} className="whitespace-pre-line">
                              {para}
                            </p>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-surface-500">{t('triage.caseNotesPlaceholder')}</p>
                      )}
                    </>
                  ) : (
                    <div className="space-y-2">
                      <label
                        htmlFor="case-triage-notes"
                        className="block text-xs font-semibold uppercase tracking-[0.05em] text-surface-600"
                      >
                        {t('triage.caseNotesField')}
                      </label>
                      <textarea
                        id="case-triage-notes"
                        rows={4}
                        value={caseNotes}
                        onChange={(e) => setCaseNotes(e.target.value)}
                        placeholder={t('triage.caseNotesPlaceholder')}
                        className="w-full p-3 rounded-md border border-surface-300 hover:border-surface-400 bg-white text-sm leading-relaxed text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none transition-colors"
                      />
                    </div>
                  )}
                </div>

                {/* Urgency & Escalation Controls */}
                <div className="px-6 py-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex items-center gap-2.5 min-h-9 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isUrgent}
                        onChange={(e) => setIsUrgent(e.target.checked)}
                        className="h-4 w-4 rounded border-surface-400 text-primary-600 focus:ring-primary-600"
                      />
                      <span className="text-sm font-medium text-surface-800">
                        {t('triage.urgentCheckbox')}
                      </span>
                    </label>

                    {!isUrgent && !escalationNote.trim() && !showEscalationInput && (
                      <button
                        type="button"
                        onClick={() => setShowEscalationInput(true)}
                        className="inline-flex items-center gap-1 min-h-9 text-xs font-semibold text-surface-600 hover:text-danger-700 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('triage.addEscalationBtn')}</span>
                      </button>
                    )}
                  </div>

                  {(isUrgent || Boolean(escalationNote.trim()) || showEscalationInput) && (
                    <div className="space-y-1.5 pt-1">
                      <label
                        htmlFor="case-escalation-note"
                        className="block text-xs font-semibold text-danger-700"
                      >
                        {t('triage.escalationField')}
                      </label>
                      <textarea
                        id="case-escalation-note"
                        rows={2}
                        value={escalationNote}
                        onChange={(e) => setEscalationNote(e.target.value)}
                        placeholder={t('triage.escalationPlaceholder')}
                        className="w-full p-3 rounded-md border border-danger-200 bg-danger-50/40 text-sm leading-relaxed text-danger-900 placeholder:text-danger-700/60 focus:border-danger-400 focus:outline-none transition-colors"
                      />
                    </div>
                  )}
                </div>

                {/* Crisp Single-CTA Footer */}
                <div className="px-6 py-4 bg-surface-50/80 flex items-center justify-end gap-3">
                  <Button
                    type="submit"
                    size="sm"
                    variant={hasPendingStageChanges ? 'primary' : 'secondary'}
                    isLoading={isSavingStatus}
                    disabled={!liveTransitionGuard.ok}
                  >
                    {isSavingStatus ? t('triage.savingStatusBtn') : t('triage.saveStatusBtn')}
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        );
      })()}

      {/* ─── Tab 2: Treatment Plan & Cost Estimate ─────────────────────── */}
      {activeTab === 'treatment_plan' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
          <div className="xl:col-span-2 space-y-6">
            {/* Single unified Treatment Plan card (merged status strip eliminates competing banner card) */}
            {hasPublishedPlan && !isEditingPlan && snapshot.treatmentPlan ? (
              <Card padding="none" className="overflow-hidden">
                <div
                  className={`px-6 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 ${
                    snapshot.treatmentPlan.consentAcceptedAt
                      ? 'bg-success-50/60 border-success-200'
                      : 'bg-warning-50/60 border-warning-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {snapshot.treatmentPlan.consentAcceptedAt ? (
                      <CheckCircle2 className="w-4 h-4 text-success-700 shrink-0" aria-hidden="true" />
                    ) : (
                      <Clock className="w-4 h-4 text-warning-700 shrink-0" aria-hidden="true" />
                    )}
                    <p className="text-[13px] font-medium text-surface-800 tabular-nums">
                      {snapshot.treatmentPlan.consentAcceptedAt
                        ? t('plan.consentAcceptedDesc', {
                            date: formatLocalizedDate(
                              snapshot.treatmentPlan.consentAcceptedAt,
                              locale,
                              'dateTime'
                            ),
                          })
                        : t('plan.consentAwaitingDesc', {
                            date: formatLocalizedDate(
                              snapshot.treatmentPlan.publishedAt!,
                              locale,
                              'dateTime'
                            ),
                          })}
                    </p>
                  </div>
                  <Badge
                    variant={snapshot.treatmentPlan.consentAcceptedAt ? 'success' : 'warning'}
                    dot
                    size="sm"
                  >
                    {snapshot.treatmentPlan.consentAcceptedAt
                      ? t('plan.badgeSigned')
                      : t('plan.badgePendingConsent')}
                  </Badge>
                </div>

                <div className="p-6 space-y-6">
                  <div className="pb-4 border-b border-surface-200 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-semibold tracking-[-0.02em] text-surface-900">
                        {t('plan.publishedDossierTitle')}
                      </h2>
                      <p className="text-[13px] text-surface-500 mt-1">
                        {snapshot.treatmentPlan.specialty || snapshot.primaryDoctor?.specialisation?.name || ''}
                      </p>
                    </div>
                    {!isClosed && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setIsEditingPlan(true)}
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('plan.revisePlanBtn')}</span>
                      </Button>
                    )}
                  </div>

                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('plan.diagnosisField')}
                      </dt>
                      <dd className="text-[15px] font-semibold text-surface-900 mt-1">
                        {snapshot.treatmentPlan.diagnosis}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('plan.procedureField')}
                      </dt>
                      <dd className="text-[15px] font-semibold text-surface-900 mt-1">
                        {snapshot.treatmentPlan.procedureName}
                      </dd>
                    </div>
                  </dl>

                  <dl className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-surface-200 border border-surface-200 rounded-md overflow-hidden tabular-nums">
                    <div className="bg-surface-50/70 px-4 py-3.5">
                      <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('plan.costField')}
                      </dt>
                      <dd className="text-xl font-bold tracking-[-0.02em] text-surface-900 mt-1">
                        ${Number(snapshot.treatmentPlan.estimatedCostUsd || 0).toLocaleString(intlTag, {
                          minimumFractionDigits: 2,
                        })}
                      </dd>
                    </div>
                    <div className="bg-surface-50/70 px-4 py-3.5">
                      <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('plan.depositField')}
                      </dt>
                      <dd className="text-base font-bold text-surface-900 mt-1">
                        {snapshot.treatmentPlan.depositRequiredUsd
                          ? `$${Number(snapshot.treatmentPlan.depositRequiredUsd).toLocaleString(
                              intlTag,
                              { minimumFractionDigits: 2 }
                            )}`
                          : t('plan.noneListed')}
                      </dd>
                    </div>
                    <div className="bg-surface-50/70 px-4 py-3.5">
                      <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('plan.hospitalLosField')}
                      </dt>
                      <dd className="text-base font-bold text-surface-900 mt-1">
                        {t('plan.daysUnit', { count: snapshot.treatmentPlan.hospitalLosDays ?? 0 })}
                      </dd>
                    </div>
                    <div className="bg-surface-50/70 px-4 py-3.5">
                      <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('plan.recoveryLosField')}
                      </dt>
                      <dd className="text-base font-bold text-surface-900 mt-1">
                        {t('plan.daysUnit', { count: snapshot.treatmentPlan.recoveryStayDays ?? 0 })}
                      </dd>
                    </div>
                  </dl>

                  <div className="pt-4 border-t border-surface-200 grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <h3 className="text-[15px] font-semibold text-surface-900">
                        {t('plan.inclusionsField')}
                      </h3>
                      {snapshot.treatmentPlan.inclusions &&
                      snapshot.treatmentPlan.inclusions.length > 0 ? (
                        <ul className="space-y-2 text-sm text-surface-700">
                          {snapshot.treatmentPlan.inclusions.map((inc, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <CheckCircle2 className="w-4 h-4 text-success-600 shrink-0 mt-0.5" aria-hidden="true" />
                              <span>{inc}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[13px] text-surface-500">{t('plan.noneListed')}</p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <h3 className="text-[15px] font-semibold text-surface-900">
                        {t('plan.exclusionsField')}
                      </h3>
                      {snapshot.treatmentPlan.exclusions &&
                      snapshot.treatmentPlan.exclusions.length > 0 ? (
                        <ul className="space-y-2 text-sm text-surface-700">
                          {snapshot.treatmentPlan.exclusions.map((exc, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <AlertCircle className="w-4 h-4 text-surface-500 shrink-0 mt-0.5" aria-hidden="true" />
                              <span>{exc}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[13px] text-surface-500">{t('plan.noneListed')}</p>
                      )}
                    </div>
                  </div>

                  {snapshot.treatmentPlan.doctorOpinionNotes && (
                    <div className="pt-4 border-t border-surface-200 space-y-1.5">
                      <h3 className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('plan.opinionField')}
                      </h3>
                      <p className="text-sm text-surface-800 leading-relaxed whitespace-pre-line max-w-[62ch]">
                        {snapshot.treatmentPlan.doctorOpinionNotes}
                      </p>
                    </div>
                  )}
                </div>
              </Card>
            ) : (
              <Card padding="none" className="overflow-hidden">
                <div className="px-6 py-3.5 bg-surface-50 border-b border-surface-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Clock className="w-4 h-4 text-warning-700 shrink-0" aria-hidden="true" />
                    <p className="text-[13px] text-surface-600">
                      <strong className="font-semibold text-surface-900">
                        {snapshot.treatmentPlan?.publishedAt
                          ? t('plan.consentAwaitingTitle')
                          : t('plan.planNotPublishedTitle')}
                        .
                      </strong>{' '}
                      {snapshot.treatmentPlan?.publishedAt
                        ? t('plan.consentAwaitingDesc', {
                            date: formatLocalizedDate(
                              snapshot.treatmentPlan.publishedAt,
                              locale,
                              'dateTime'
                            ),
                          })
                        : t('plan.planNotPublishedDesc')}
                    </p>
                  </div>
                  <Badge variant={snapshot.treatmentPlan?.publishedAt ? 'warning' : 'default'} dot size="sm">
                    {snapshot.treatmentPlan?.publishedAt
                      ? t('plan.badgePendingConsent')
                      : t('plan.badgeDraft')}
                  </Badge>
                </div>

                <div className="p-6 space-y-6">
                  <div className="pb-4 border-b border-surface-200">
                    <h2 className="text-xl font-semibold tracking-[-0.02em] text-surface-900">
                      {t('plan.formTitle')}
                    </h2>
                    <p className="text-[13px] text-surface-500 mt-1 max-w-[60ch]">
                      {t('plan.formSubtitle')}
                    </p>
                  </div>

                  <form onSubmit={handlePublishTreatmentPlan} className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Input
                        label={t('plan.diagnosisField')}
                        type="text"
                        required
                        placeholder={t('plan.diagnosisPlaceholder')}
                        value={diagnosis}
                        onChange={(e) => setDiagnosis(e.target.value)}
                        disabled={isClosed}
                      />
                      <Input
                        label={t('plan.procedureField')}
                        type="text"
                        required
                        placeholder={t('plan.procedurePlaceholder')}
                        value={procedureName}
                        onChange={(e) => setProcedureName(e.target.value)}
                        disabled={isClosed}
                      />
                    </div>

                    <div className="pt-5 border-t border-surface-200 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <Input
                          label={t('plan.specialtyField')}
                          type="text"
                          placeholder={t('plan.specialtyPlaceholder')}
                          value={planSpecialty}
                          onChange={(e) => setPlanSpecialty(e.target.value)}
                          disabled={isClosed}
                        />
                        <Input
                          label={t('plan.hospitalLosField')}
                          type="number"
                          min={0}
                          max={365}
                          required
                          value={hospitalLosDays}
                          onChange={(e) => setHospitalLosDays(e.target.value)}
                          disabled={isClosed}
                          className="tabular-nums"
                        />
                        <Input
                          label={t('plan.recoveryLosField')}
                          type="number"
                          min={0}
                          max={365}
                          required
                          value={recoveryStayDays}
                          onChange={(e) => setRecoveryStayDays(e.target.value)}
                          disabled={isClosed}
                          className="tabular-nums"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Input
                          label={t('plan.costField')}
                          type="number"
                          min={0}
                          step="0.01"
                          required
                          placeholder={t('plan.costPlaceholder')}
                          value={estimatedCostUsd}
                          onChange={(e) => setEstimatedCostUsd(e.target.value)}
                          disabled={isClosed}
                          className="tabular-nums"
                        />
                        <Input
                          label={t('plan.depositField')}
                          type="number"
                          min={0}
                          step="0.01"
                          placeholder={t('plan.depositPlaceholder')}
                          value={depositRequiredUsd}
                          onChange={(e) => setDepositRequiredUsd(e.target.value)}
                          disabled={isClosed}
                          className="tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="pt-5 border-t border-surface-200 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="plan-inclusions"
                          className="block text-xs font-semibold text-surface-600"
                        >
                          {t('plan.inclusionsField')}
                        </label>
                        <textarea
                          id="plan-inclusions"
                          rows={4}
                          value={inclusionsText}
                          onChange={(e) => setInclusionsText(e.target.value)}
                          disabled={isClosed}
                          placeholder={t('plan.inclusionsPlaceholder')}
                          className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm leading-relaxed text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none disabled:bg-surface-100"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label
                          htmlFor="plan-exclusions"
                          className="block text-xs font-semibold text-surface-600"
                        >
                          {t('plan.exclusionsField')}
                        </label>
                        <textarea
                          id="plan-exclusions"
                          rows={4}
                          value={exclusionsText}
                          onChange={(e) => setExclusionsText(e.target.value)}
                          disabled={isClosed}
                          placeholder={t('plan.exclusionsPlaceholder')}
                          className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm leading-relaxed text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none disabled:bg-surface-100"
                        />
                      </div>
                    </div>

                    {role === 'ADMIN' ? (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="plan-doctor-opinion"
                          className="block text-xs font-semibold text-surface-600"
                        >
                          {t('plan.opinionField')}
                        </label>
                        <textarea
                          id="plan-doctor-opinion"
                          rows={3}
                          value={doctorOpinionNotes}
                          onChange={(e) => setDoctorOpinionNotes(e.target.value)}
                          disabled={isClosed}
                          placeholder={t('plan.opinionPlaceholder')}
                          className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm leading-relaxed text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none disabled:bg-surface-100"
                        />
                      </div>
                    ) : doctorOpinionNotes.trim() ? (
                      <div className="pt-4 border-t border-surface-200 space-y-1">
                        <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                          {t('plan.opinionField')}
                        </span>
                        <p className="text-sm text-surface-800 leading-relaxed whitespace-pre-line">
                          {doctorOpinionNotes}
                        </p>
                      </div>
                    ) : null}

                    <div className="pt-4 border-t border-surface-200 flex items-center justify-end gap-2">
                      {hasPublishedPlan && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isPublishingPlan}
                          onClick={() => {
                            hydrateFormsFromSnapshot(snapshot, 'PLAN');
                            setIsEditingPlan(false);
                          }}
                        >
                          {t('plan.cancelReviseBtn')}
                        </Button>
                      )}
                      <Button type="submit" size="sm" isLoading={isPublishingPlan} disabled={isClosed}>
                        {isPublishingPlan ? t('plan.publishingBtn') : t('plan.publishBtn')}
                      </Button>
                    </div>
                  </form>
                </div>
              </Card>
            )}

            {/* Read-only Submitted Partner Hospital Quotes */}
            <Card padding="none" className="overflow-hidden">
              <div className="px-6 py-4 border-b border-surface-200">
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2">
                  <Building2 className="w-[18px] h-[18px] text-primary-600 shrink-0" aria-hidden="true" />
                  <span>Hospital Quotes ({snapshot.hospitalQuotes?.length ?? 0})</span>
                </h2>
                <p className="text-[13px] text-surface-500 mt-1">
                  Quotations submitted by partner hospitals for this case. Review and accept or reject submitted quotes.
                </p>
              </div>

              {!snapshot.hospitalQuotes || snapshot.hospitalQuotes.length === 0 ? (
                <p className="px-6 py-8 text-center text-[13px] text-surface-500">
                  No partner hospital quotes submitted yet.
                </p>
              ) : (
                <div className="divide-y divide-surface-200">
                  {snapshot.hospitalQuotes.map((quote) => (
                    <div key={quote.id} className="px-6 py-5 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <h3 className="text-[15px] font-semibold text-surface-900">{quote.title}</h3>
                          <p className="text-[13px] text-surface-500">
                            {quote.hospital?.name || 'Partner Hospital'}
                            {quote.hospital?.city ? ` (${quote.hospital.city})` : ''}
                            {quote.doctor?.fullName
                              ? ` · ${formatDoctorDisplayName(quote.doctor.fullName)}`
                              : ''}
                          </p>
                        </div>
                        <div className="text-end shrink-0 space-y-1">
                          <div className="text-lg font-bold tracking-[-0.015em] text-surface-900 tabular-nums">
                            <PriceTag
                              amountInINR={quote.estimatedCost}
                              sourceCurrency={quote.currency || 'USD'}
                              showCode
                            />
                          </div>
                          <StatusBadge status={quote.status} />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-surface-500 tabular-nums">
                        <span>Stay: {quote.estimatedStayDays}d</span>
                        {quote.icuDays !== undefined && quote.icuDays > 0 && (
                          <span>ICU: {quote.icuDays}d</span>
                        )}
                        {quote.roomCategory && <span>Room: {quote.roomCategory}</span>}
                        {quote.validUntil && (
                          <span>
                            Valid until: {formatLocalizedDate(quote.validUntil, locale, 'short')}
                          </span>
                        )}
                      </div>
                      {quote.description && (
                        <p className="text-sm text-surface-700 leading-relaxed whitespace-pre-line pt-1">
                          {quote.description}
                        </p>
                      )}
                      {quote.status === 'SUBMITTED' &&
                        !isClosed &&
                        (role === 'MANAGER' || role === 'ADMIN') && (
                          <div className="pt-2 flex items-center justify-end gap-2">
                            <Button
                              type="button"
                              variant="danger"
                              size="sm"
                              disabled={quoteActionId !== null}
                              isLoading={quoteActionId === quote.id}
                              onClick={() =>
                                setPendingConfirm({
                                  kind: 'QUOTE_DECISION',
                                  quote,
                                  status: 'REJECTED',
                                })
                              }
                            >
                              Reject
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              disabled={quoteActionId !== null}
                              isLoading={quoteActionId === quote.id}
                              onClick={() =>
                                setPendingConfirm({
                                  kind: 'QUOTE_DECISION',
                                  quote,
                                  status: 'ACCEPTED_BY_PATIENT',
                                })
                              }
                            >
                              Accept Quote
                            </Button>
                          </div>
                        )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Right Column: Flat Formal Billing Ledger (clear label vs bold numeral jump) */}
          <Card padding="none" className="xl:sticky xl:top-20 overflow-hidden">
            <div className="px-5 py-4 border-b border-surface-200">
              <h3 className="text-base font-semibold text-surface-900 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
                <span>{t('plan.billingCardTitle')}</span>
              </h3>
              <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                {t('plan.billingCardSubtitle')}
              </p>
            </div>

            <dl className="px-5 divide-y divide-surface-200 tabular-nums">
              <div className="py-3.5 flex items-baseline justify-between gap-3">
                <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                  {t('plan.invoicesCountLabel')}
                </dt>
                <dd className="text-lg font-bold text-surface-900">{billMetrics.count}</dd>
              </div>
              {unpaidInvoicesCount > 0 && (
                <div className="py-3.5 flex items-baseline justify-between gap-3">
                  <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                    {t('plan.formalUnpaidLabel')}
                  </dt>
                  <dd className="text-lg font-bold text-warning-700">{unpaidInvoicesCount}</dd>
                </div>
              )}
              <div className="py-3.5 flex items-baseline justify-between gap-3">
                <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                  {t('plan.totalBilledLabel')}
                </dt>
                <dd className="text-xl font-bold tracking-[-0.02em] text-surface-900">
                  {formatExact(billMetrics.totalAmountDisplay, currentCurrency)}
                </dd>
              </div>
              <div className="py-3.5 flex items-baseline justify-between gap-3">
                <dt className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                  {t('plan.outstandingLabel')}
                </dt>
                <dd className="text-xl font-bold tracking-[-0.02em] text-danger-700">
                  {formatExact(billMetrics.remainingDisplay, currentCurrency)}
                </dd>
              </div>
            </dl>

            <div className="p-5 border-t border-surface-200 bg-surface-50/50">
              <Link
                href={billingHref}
                className="w-full inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-[13px] font-semibold border border-primary-700/20 shadow-2xs transition-colors"
              >
                <Receipt className="w-4 h-4" aria-hidden="true" />
                <span>{t('plan.issueBillBtn')}</span>
              </Link>
            </div>
          </Card>
        </div>
      )}

      {/* ─── Tab 3: Visa (VIL), FRRO Form C & Travel Concierge ─────────── */}
      {activeTab === 'visa_travel' && (
        <div className="space-y-6">
          {/* Statutory Form C (<24h SLA) Compliance Card */}
          <Card className="p-5 space-y-4">
            <div className="pb-3 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2">
                  <ShieldAlert className="w-[18px] h-[18px] text-primary-600 shrink-0" aria-hidden="true" />
                  <span>{t('visaTravel.formCTitle')}</span>
                </h2>
                <p className="text-[13px] text-surface-500 mt-1 leading-relaxed max-w-[60ch]">
                  {t('visaTravel.formCSubtitle')}
                </p>
              </div>
              <Badge variant={formCBadgeVariant} dot>
                {formCBadgeLabel}
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-surface-200 border border-surface-200 rounded-md overflow-hidden tabular-nums">
              <div className="bg-surface-50/70 px-4 py-3.5">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('visaTravel.arrivalLabel')}
                </span>
                <span className="text-[15px] font-semibold text-surface-900 mt-1 block">
                  {snapshot.travelLogistics?.arrivalAt
                    ? formatLocalizedDate(snapshot.travelLogistics.arrivalAt, locale, 'dateTime')
                    : '—'}
                </span>
              </div>
              <div className="bg-surface-50/70 px-4 py-3.5">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('visaTravel.deadlineLabel')}
                </span>
                <span className="text-[15px] font-semibold text-surface-900 mt-1 block">
                  {arrivalDeadlineLabel || t('visaTravel.deadlinePending')}
                </span>
              </div>
              <div className="bg-surface-50/70 px-4 py-3.5">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('visaTravel.attendantsLabel')}
                </span>
                <span className="text-[15px] font-semibold text-surface-900 mt-1 block">
                  {t('visaTravel.attendantsCount', {
                    count: snapshot.travelLogistics?.attendants?.length || 0,
                  })}
                </span>
              </div>
            </div>

            {hasRecordedFormC && !isEditingFormC ? (
              <div className="p-3.5 rounded-md bg-success-50/70 border border-success-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm tabular-nums">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-surface-800">
                  <span>
                    <strong className="font-medium text-surface-900">
                      {t('visaTravel.submittedAtField')}:
                    </strong>{' '}
                    {formatLocalizedDate(
                      snapshot.travelLogistics!.formCSubmittedAt!,
                      locale,
                      'dateTime'
                    )}
                  </span>
                  {snapshot.travelLogistics?.frroNumber && (
                    <span>
                      <strong className="font-medium text-surface-900">
                        {t('visaTravel.frroRefField')}:
                      </strong>{' '}
                      {snapshot.travelLogistics.frroNumber}
                    </span>
                  )}
                  {snapshot.travelLogistics?.visaExpiryDate && (
                    <span>
                      <strong className="font-medium text-surface-900">
                        {t('visaTravel.visaExpiryField')}:
                      </strong>{' '}
                      {formatLocalizedDate(
                        snapshot.travelLogistics.visaExpiryDate,
                        locale,
                        'short'
                      )}
                    </span>
                  )}
                </div>
                {!isClosed && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setIsEditingFormC(true)}
                    className="shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('visaTravel.updateFilingBtn')}</span>
                  </Button>
                )}
              </div>
            ) : (
              <form onSubmit={handleRecordFormC} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <DatePicker
                    label={t('visaTravel.submittedAtField')}
                    includeTime
                    value={formCSubmittedAtInput}
                    onChange={(val) => setFormCSubmittedAtInput(val)}
                    disabled={isClosed}
                    helperText={t('visaTravel.submittedAtHelper')}
                  />
                  <Input
                    label={t('visaTravel.frroRefField')}
                    type="text"
                    placeholder={t('visaTravel.frroRefPlaceholder')}
                    value={frroNumberInput}
                    onChange={(e) => setFrroNumberInput(e.target.value)}
                    disabled={isClosed}
                  />
                  <DatePicker
                    label={t('visaTravel.visaExpiryField')}
                    value={formCVisaExpiryInput}
                    onChange={(val) => setFormCVisaExpiryInput(val)}
                    disabled={isClosed}
                  />
                </div>

                <div className="pt-2 border-t border-surface-100 flex items-center justify-end gap-2">
                  {hasRecordedFormC && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isRecordingFormC}
                      onClick={() => {
                        hydrateFormsFromSnapshot(snapshot, 'FORMC');
                        setIsEditingFormC(false);
                      }}
                    >
                      {t('visaTravel.cancelFilingEditBtn')}
                    </Button>
                  )}
                  <Button type="submit" size="sm" isLoading={isRecordingFormC} disabled={isClosed}>
                    {isRecordingFormC ? t('visaTravel.recordingBtn') : t('visaTravel.recordBtn')}
                  </Button>
                </div>
              </form>
            )}
          </Card>

          {/* MED-X Attendants, Flights & Airport Pickup Confirmation */}
          <VisaAndTravelConciergeCard
            caseId={caseId}
            passportExpiry={c.patient.passportExpiry}
            travelLogistics={snapshot.travelLogistics}
            role="STAFF"
            onSaved={() => void fetchLifecycle({ silent: true, hydrateScope: 'NONE' })}
          />

          <CaseTransfersPanel caseId={caseId} role={role === 'ADMIN' ? 'ADMIN' : 'MANAGER'} />

          {/* Case Documents Verification & VIL / FRRO Certificate Issuance */}
          <CaseDocumentsManagerPanel
            caseId={caseId}
            canVerify
            patientName={c.patient.user.fullName}
            onDocumentIssued={() => void fetchLifecycle({ silent: true, hydrateScope: 'NONE' })}
            onOpenFitToFly={() => handleSelectTab('discharge_followup')}
          />
        </div>
      )}

      {/* ─── Tab 4: Clinical Pathway & Recovery Stay ───────────────────── */}
      {activeTab === 'pathway_stay' && (
        <div className="space-y-6">
          <PathwayBuilderEditor
            caseId={caseId}
            backHref={backHref}
            backLabel={t('backToCases')}
            embedded
            role={role}
          />

          {/* Linked HotelBooking Vouchers Summary */}
          <Card className="p-5 space-y-4">
            <div className="pb-3 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2">
                  <Hotel className="w-[18px] h-[18px] text-primary-600 shrink-0" aria-hidden="true" />
                  <span>{t('pathwayStay.vouchersTitle', { count: snapshot.hotelBookings.length })}</span>
                </h2>
                <p className="text-[13px] text-surface-500 mt-1 leading-normal">
                  {t('pathwayStay.vouchersSubtitle')}
                </p>
              </div>
              <Link
                href={accommodationsHref}
                className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-md border border-surface-400 bg-white hover:bg-surface-100 text-[13px] font-medium text-surface-700 transition-colors shrink-0"
              >
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('pathwayStay.manageHotelsBtn')}</span>
              </Link>
            </div>

            {snapshot.hotelBookings.length === 0 ? (
              <div className="p-6 rounded-lg bg-surface-50 border border-dashed border-surface-300 text-center text-sm text-surface-500">
                {t('pathwayStay.emptyVouchers')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden">
                {snapshot.hotelBookings.map((booking) => (
                  <div
                    key={booking.id}
                    className="p-4 bg-white space-y-2.5 text-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs text-surface-600 block">
                          {booking.bookingNo}
                        </span>
                        <p className="text-sm font-semibold text-surface-900 mt-0.5">
                          {booking.hotel?.name || t('pathwayStay.hotelFallback')}
                        </p>
                        {booking.hotel?.city && (
                          <p className="text-xs text-surface-600">
                            {booking.hotel.city}
                            {booking.hotel.distanceKm !== undefined
                              ? ` • ${t('pathwayStay.distanceSuffix', {
                                  distance: booking.hotel.distanceKm,
                                })}`
                              : ''}
                          </p>
                        )}
                      </div>
                      <Badge
                        variant={
                          booking.status === 'CONFIRMED' || booking.status === 'CHECKED_IN'
                            ? 'success'
                            : booking.status === 'CANCELLED'
                            ? 'danger'
                            : 'info'
                        }
                        dot
                      >
                        {localizeEnumLabel(booking.status, tEnums, 'status')}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-surface-200 tabular-nums">
                      <div>
                        <span className="text-xs text-surface-600 block">
                          {t('pathwayStay.checkInLabel')}
                        </span>
                        <span className="font-medium text-surface-900">
                          {formatLocalizedDate(booking.checkInDate, locale, 'short')}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-surface-600 block">
                          {t('pathwayStay.checkOutLabel')}
                        </span>
                        <span className="font-medium text-surface-900">
                          {formatLocalizedDate(booking.checkOutDate, locale, 'short')}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-surface-600 block">
                          {t('pathwayStay.roomStayLabel')}
                        </span>
                        <span className="font-medium text-surface-900">
                          {t('pathwayStay.roomStayValue', {
                            roomType: booking.roomType,
                            nights: booking.numNights,
                            guests: booking.numGuests,
                          })}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-surface-600 block">
                          {t('pathwayStay.voucherTotalLabel')}
                        </span>
                        <span className="font-semibold text-surface-900">
                          ${Number(booking.totalAmountUsd || 0).toLocaleString(intlTag, {
                            minimumFractionDigits: 2,
                          })}
                        </span>
                      </div>
                    </div>

                    {booking.specialRequests && (
                      <p className="pt-2.5 border-t border-surface-200 text-sm text-surface-700 leading-relaxed">
                        <span className="font-medium text-surface-900">
                          {t('pathwayStay.requestsPrefix')}
                        </span>{' '}
                        {booking.specialRequests}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ─── Tab 5: Discharge, Fit-to-Fly & Remote Follow-Up ───────────── */}
      {activeTab === 'discharge_followup' && (
        <div className="space-y-6">
          {/* 5A. Hospital Bill Settlement Progress */}
          <Card className="p-5 space-y-4">
            <div className="pb-3 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2">
                  <Receipt className="w-[18px] h-[18px] text-primary-600 shrink-0" aria-hidden="true" />
                  <span>{t('discharge.billsTitle')}</span>
                </h2>
                <p className="text-[13px] text-surface-500 mt-1 leading-normal">
                  {t('discharge.billsSubtitle')}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={totalUnpaidCount === 0 ? 'success' : 'warning'} dot>
                  {totalUnpaidCount === 0
                    ? t('discharge.allSettledBadge')
                    : totalUnpaidCount === 1
                    ? t('discharge.unpaidOne')
                    : t('discharge.unpaidMany', { count: totalUnpaidCount })}
                </Badge>
                <Link
                  href={billingHref}
                  className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-md border border-surface-400 bg-white hover:bg-surface-100 text-xs font-medium text-surface-700 transition-colors"
                >
                  <span>{t('discharge.openBillingDesk')}</span>
                </Link>
              </div>
            </div>

            {unpaidInvoicesCount > 0 && (
              <div className="p-3 rounded-md bg-warning-50 border border-warning-200 text-xs text-warning-900 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-warning-700 shrink-0" aria-hidden="true" />
                <span>{t('discharge.unpaidFormalInvoicesNotice', { count: unpaidInvoicesCount })}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-surface-200 border border-surface-200 rounded-md overflow-hidden tabular-nums">
              <div className="bg-surface-50/70 px-4 py-4">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('discharge.totalInvoiced')}
                </span>
                <span className="text-2xl font-bold tracking-[-0.02em] text-surface-900 mt-1 block">
                  {formatExact(billMetrics.totalAmountDisplay, currentCurrency)}
                </span>
              </div>
              <div className="bg-surface-50/70 px-4 py-4">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('discharge.paidToDate')}
                </span>
                <span className="text-2xl font-bold tracking-[-0.02em] text-success-700 mt-1 block">
                  {formatExact(billMetrics.paidAmountDisplay, currentCurrency)}
                </span>
              </div>
              <div className="bg-surface-50/70 px-4 py-4">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('discharge.remainingBalance')}
                </span>
                <span className="text-2xl font-bold tracking-[-0.02em] text-danger-700 mt-1 block">
                  {formatExact(billMetrics.remainingDisplay, currentCurrency)}
                </span>
              </div>
            </div>

            {snapshot.medicalBills.length === 0 ? (
              <div className="p-5 rounded-lg bg-surface-50 border border-dashed border-surface-300 text-center text-sm text-surface-500">
                {t('discharge.emptyBills')}
              </div>
            ) : (
              <div className="space-y-2.5">
                {snapshot.medicalBills.map((bill) => (
                  <div
                    key={bill.id}
                    className="p-3.5 rounded-lg border border-surface-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs text-surface-600">
                          {bill.billNumber}
                        </span>
                        <Badge
                          variant={
                            bill.status === 'PAID'
                              ? 'success'
                              : bill.status === 'OVERDUE'
                              ? 'danger'
                              : bill.status === 'CANCELLED'
                              ? 'default'
                              : 'warning'
                          }
                          size="sm"
                        >
                          {localizeEnumLabel(bill.status, tEnums, 'status')}
                        </Badge>
                      </div>
                      <p className="font-semibold text-surface-900">{bill.title}</p>
                      <p className="text-xs text-surface-600 tabular-nums">
                        {t('discharge.issuedDate', {
                          date: formatLocalizedDate(bill.createdAt, locale, 'short'),
                        })}
                        {bill.dueDate
                          ? ` • ${t('discharge.dueDate', {
                              date: formatLocalizedDate(bill.dueDate, locale, 'short'),
                            })}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 tabular-nums">
                      <div className="text-end">
                        <p className="font-semibold text-surface-900">
                          {bill.currency}{' '}
                          {Number(bill.totalAmount).toLocaleString(intlTag, {
                            minimumFractionDigits: 2,
                          })}
                        </p>
                        <p className="text-xs text-surface-600">
                          {t('discharge.paidPrefix')} {bill.currency}{' '}
                          {Number(bill.paidAmount).toLocaleString(intlTag, {
                            minimumFractionDigits: 2,
                          })}
                        </p>
                      </div>
                      {bill.fileUrl && (
                        <a
                          href={bill.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 min-h-11 px-3 rounded-md border border-surface-400 bg-white hover:bg-surface-100 text-xs font-medium text-surface-700"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t('discharge.pdfBtn')}</span>
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* 5B. Discharge Summary & Fit-to-Fly / MEDIF Clearance Status */}
          <Card className="p-5 space-y-4">
            <div className="pb-3 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2">
                  <FileCheck2 className="w-[18px] h-[18px] text-primary-600 shrink-0" aria-hidden="true" />
                  <span>{t('discharge.ftfTitle')}</span>
                </h2>
                <p className="text-[13px] text-surface-500 mt-1 leading-normal">
                  {t('discharge.ftfSubtitle')}
                </p>
              </div>
              <Badge variant={hasClearedFitToFly ? 'success' : 'warning'} dot>
                {hasClearedFitToFly
                  ? t('discharge.ftfClearedBadge')
                  : t('discharge.ftfPendingBadge')}
              </Badge>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden text-sm">
              <div className="p-4 bg-white space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-surface-900">
                    {t('discharge.dischargeSummaryTitle')}
                  </span>
                  <Badge variant={dischargeDoc ? 'success' : 'default'} size="sm">
                    {dischargeDoc
                      ? t('discharge.issuedBadge')
                      : t('discharge.notIssuedBadge')}
                  </Badge>
                </div>
                {dischargeDoc ? (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-surface-600 truncate">{dischargeDoc.fileName}</span>
                    <a
                      href={dischargeDoc.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 min-h-11 px-2.5 rounded-md border border-surface-400 bg-white hover:bg-surface-100 text-[13px] font-medium text-surface-700 shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('discharge.download')}</span>
                    </a>
                  </div>
                ) : (
                  <p className="text-surface-600 font-normal leading-relaxed">
                    {t('discharge.awaitingDischarge')}
                  </p>
                )}
              </div>

              <div className="p-4 bg-white space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-surface-900">
                    {t('discharge.ftfCertTitle')}
                  </span>
                  <Badge variant={fitToFlyDoc ? 'success' : 'default'} size="sm">
                    {fitToFlyDoc
                      ? t('discharge.issuedBadge')
                      : t('discharge.notIssuedBadge')}
                  </Badge>
                </div>
                {fitToFlyDoc ? (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-surface-600 truncate">{fitToFlyDoc.fileName}</span>
                    <a
                      href={fitToFlyDoc.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 min-h-11 px-2.5 rounded-md border border-surface-400 bg-white hover:bg-surface-100 text-[13px] font-medium text-surface-700 shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('discharge.download')}</span>
                    </a>
                  </div>
                ) : (
                  <p className="text-surface-600 font-normal leading-relaxed">
                    {t('discharge.awaitingFtfCert')}
                  </p>
                )}
              </div>
            </div>

            {ftf ? (
              <div className="p-4 rounded-lg border border-surface-200 bg-white space-y-3 text-sm">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 tabular-nums">
                  <div>
                    <span className="text-xs text-surface-600 block">
                      {t('discharge.clearedDateLabel')}
                    </span>
                    <span className="font-medium text-surface-900">
                      {ftf.clearanceDate
                        ? formatLocalizedDate(ftf.clearanceDate, locale, 'short')
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-surface-600 block">
                      {t('discharge.airlineSsrLabel')}
                    </span>
                    <span className="font-medium text-surface-900">
                      {ftf.ssrCode
                        ? tClinical(`travelConcierge.ssrOptions.${ftf.ssrCode}`)
                        : tClinical('travelConcierge.ssrOptions.NONE')}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-surface-600 block">
                      {t('discharge.medifStatusLabel')}
                    </span>
                    <Badge variant={ftf.requiresMedif ? 'warning' : 'success'} size="sm">
                      {ftf.requiresMedif
                        ? t('discharge.medifRequired')
                        : t('discharge.medifNotRequired')}
                    </Badge>
                  </div>
                  <div>
                    <span className="text-xs text-surface-600 block">
                      {t('discharge.returnFlightLabel')}
                    </span>
                    <span className="font-medium text-surface-900">
                      {ftf.flightNumber ||
                        snapshot.travelLogistics?.departureFlightNo ||
                        t('discharge.tbd')}
                    </span>
                  </div>
                </div>

                {checklist && (
                  <div className="pt-3 border-t border-surface-200 flex flex-wrap gap-2">
                    {[
                      { label: t('discharge.checkWoundStable'), ok: checklist.woundStable },
                      { label: t('discharge.checkNoTrappedGas'), ok: checklist.noTrappedGasRisk },
                      { label: t('discharge.checkCardioResp'), ok: checklist.cardioRespiratoryStable },
                      { label: t('discharge.checkHemoglobin'), ok: checklist.hemoglobinCleared },
                      { label: t('discharge.checkDvtPlan'), ok: checklist.dvtProphylaxisPlan },
                    ].map((item) => (
                      <Badge key={item.label} variant={item.ok ? 'success' : 'danger'} size="sm">
                        {item.label}: {item.ok ? t('discharge.pass') : t('discharge.pending')}
                      </Badge>
                    ))}
                  </div>
                )}

                {ftf.restrictions && (
                  <p className="pt-3 border-t border-surface-200 text-sm text-surface-800 leading-relaxed">
                    <span className="font-medium text-surface-900">
                      {t('discharge.travelRestrictionsPrefix')}
                    </span>{' '}
                    {ftf.restrictions}
                  </p>
                )}
              </div>
            ) : (
              <div className="pt-1 text-sm text-surface-600 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-surface-500 shrink-0" aria-hidden="true" />
                <span>{t('discharge.noFtfChecklist')}</span>
              </div>
            )}
          </Card>

          {/* 5C. Day-7 / Day-30 / Day-90 Post-Return Recovery Check-Ins */}
          <Card className="p-5 space-y-4">
            <div className="pb-3 border-b border-surface-200">
              <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2">
                <Calendar className="w-[18px] h-[18px] text-primary-600 shrink-0" aria-hidden="true" />
                <span>{t('discharge.followUpTitle')}</span>
              </h2>
              <p className="text-[13px] text-surface-500 mt-1 leading-normal">
                {t('discharge.followUpSubtitle')}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden">
              {followUps.map((item) => {
                const label = FOLLOW_UP_MILESTONES.includes(item.milestone)
                  ? t(`discharge.followUpMilestones.${item.milestone}`)
                  : item.milestone;
                return (
                  <div
                    key={item.milestone}
                    className="p-4 bg-white space-y-2.5 text-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-surface-900">{label}</p>
                        <p className="text-xs text-surface-600 tabular-nums mt-0.5">
                          {t('discharge.duePrefix')}{' '}
                          {item.dueAt
                            ? formatLocalizedDate(item.dueAt, locale, 'short')
                            : t('discharge.uponFitToFly')}
                        </p>
                      </div>
                      <Badge
                        variant={
                          item.status === 'REVIEWED'
                            ? 'success'
                            : item.status === 'SUBMITTED'
                            ? 'info'
                            : 'default'
                        }
                        size="sm"
                        dot
                      >
                        {localizeEnumLabel(item.status, tEnums, 'status')}
                      </Badge>
                    </div>

                    {item.painScore !== undefined && (
                      <p className="text-surface-700 tabular-nums">
                        <span className="font-medium text-surface-900">
                          {t('discharge.painScoreLabel')}
                        </span>{' '}
                        {item.painScore} / 10
                        {item.woundStatus
                          ? ` • ${t('discharge.woundPrefix')} ${localizeEnumLabel(
                              item.woundStatus,
                              tEnums,
                              'label'
                            )}`
                          : ''}
                      </p>
                    )}

                    {item.patientNotes && (
                      <p className="pt-2 border-t border-surface-200 text-surface-700 leading-relaxed">
                        <span className="font-medium text-surface-900 block mb-0.5">
                          {t('discharge.patientReportLabel')}
                        </span>
                        {item.patientNotes}
                      </p>
                    )}

                    {item.doctorFeedback && (
                      <p className="p-2.5 rounded-md bg-success-50 border border-success-200 text-success-900 leading-relaxed">
                        <span className="font-medium block mb-0.5">
                          {t('discharge.specialistFeedbackLabel')}
                        </span>
                        {item.doctorFeedback}
                      </p>
                    )}

                    {!item.patientNotes && !item.doctorFeedback && (
                      <p className="text-sm text-surface-600 font-normal">
                        {t('discharge.awaitingCheckIn')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmConfig)}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        details={confirmConfig?.details}
        confirmLabel={confirmConfig?.confirmLabel}
        variant={confirmConfig?.variant}
        loading={confirmConfig?.loading}
        onConfirm={() => confirmConfig?.onConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
