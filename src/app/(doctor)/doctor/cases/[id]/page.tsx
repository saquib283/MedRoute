'use client';

/**
 * Afzal Healthcare — Doctor Clinical Case Workspace
 * Displays patient ePHI allergy/medication safety strip, Fit-to-Fly Travel Clearance
 * certification form + downloadable certificate, Doctor Milestone Sign-offs, and
 * Hospital Clinical Certificate / Opinion / Prescription issuance.
 */

import { use, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { Badge, CaseStatusBadge, UrgencyBadge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { CaseDocumentsManagerPanel } from '@/components/clinical/CaseDocumentsManagerPanel';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';
import {
  FOLLOW_UP_MILESTONES,
  SSR_ASSISTANCE_CODES,
} from '@/lib/constants';
import {
  validateFitToFlySafetyChecklist,
  type FitToFlyChecklistPayload,
  type FollowUpMilestone,
  type TravelLogisticsPayload,
  type TreatmentPlanPayload,
} from '@/lib/validation/lifecycle-schemas';
import {
  ArrowLeft,
  AlertTriangle,
  Pill,
  HeartPulse,
  Droplets,
  Plane,
  CheckCircle2,
  Download,
  Upload,
  Save,
  Lock,
  Layers,
  X,
  ClipboardList,
  Calendar,
  ChevronDown,
  ChevronUp,
  Pencil,
} from 'lucide-react';

interface ClinicalStepItem {
  id: string;
  stageName: string;
  stageOrder: number;
  stepOrder: number;
  title: string;
  category: string;
  status: string;
  decisionBranch: string | null;
  doctorNotes: string | null;
  actionType: string | null;
  requiredRole: string | null;
  completedAt: string | null;
}

interface FitToFlyClearanceItem {
  id: string;
  isCleared: boolean;
  clearedBy: string | null;
  clearanceDate: string | null;
  restrictions: string | null;
  reEvalDate: string | null;
  checklist?: FitToFlyChecklistPayload | null;
  ssrCode?: string | null;
  requiresMedif?: boolean;
  flightNumber?: string | null;
  departureDate?: string | null;
}

const DEFAULT_IATA_CHECKLIST: FitToFlyChecklistPayload = {
  woundStable: false,
  noTrappedGasRisk: false,
  cardioRespiratoryStable: false,
  hemoglobinCleared: false,
  dvtProphylaxisPlan: false,
};

const IATA_CHECKLIST_KEYS: Array<keyof FitToFlyChecklistPayload> = [
  'woundStable',
  'noTrappedGasRisk',
  'cardioRespiratoryStable',
  'hemoglobinCleared',
  'dvtProphylaxisPlan',
];

interface CertificateDocItem {
  id: string;
  fileName: string;
  fileUrl: string;
  createdAt: string;
}

interface CaseDetail {
  id: string;
  status: string;
  isUrgent: boolean;
  notes: string | null;
  patient: {
    id: string;
    nationality: string;
    bloodGroup: string | null;
    medicalCondition: string | null;
    urgencyLevel: string;
    user: {
      fullName: string;
    };
    medicalProfile?: {
      allergies?: unknown[];
      medications?: unknown[];
      surgeries?: unknown[];
      chronicConditions?: unknown[];
    } | null;
  };
  clinicalSteps: ClinicalStepItem[];
  fitToFlyClearance: FitToFlyClearanceItem | null;
}

interface StepDraft {
  status: string;
  decisionBranch: string;
  doctorNotes: string;
}

const STEP_STATUS_VALUES = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'ACTION_REQUIRED'] as const;

const DECISION_BRANCH_VALUES = [
  { value: '', key: 'standard' },
  { value: 'APPROVED_FOR_SURGERY', key: 'APPROVED_FOR_SURGERY' },
  { value: 'FIT_FOR_ANESTHESIA', key: 'FIT_FOR_ANESTHESIA' },
  { value: 'UNCOMPLICATED_PROCEDURE', key: 'UNCOMPLICATED_PROCEDURE' },
  { value: 'STABLE_STEARN_HEMODYNAMICS', key: 'STABLE_STEARN_HEMODYNAMICS' },
  { value: 'NORMAL_RECOVERY_TRACK', key: 'NORMAL_RECOVERY_TRACK' },
  { value: 'FIT_TO_FLY_GRANTED', key: 'FIT_TO_FLY_GRANTED' },
] as const;

const DOCTOR_ISSUE_CATEGORY_VALUES = [
  'DISCHARGE_SUMMARY',
  'MEDICAL_OPINION',
  'PRESCRIPTION',
  'MEDICAL_REPORT',
] as const;

function formatProfileItem(item: unknown): string {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const obj = item as Record<string, unknown>;
    const name = obj.name || obj.title || obj.condition || '';
    const extra = [obj.dosage, obj.frequency, obj.date, obj.notes]
      .filter((v) => typeof v === 'string' && v.trim())
      .join(' • ');
    if (name && extra) return `${String(name)} (${extra})`;
    if (name) return String(name);
    return JSON.stringify(item);
  }
  return String(item ?? '');
}

function normalizeList(items: unknown[] | undefined | null): string[] {
  if (!Array.isArray(items)) return [];
  return items.map(formatProfileItem).filter((v) => v.trim().length > 0);
}

export default function DoctorCaseWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: caseId } = use(params);
  const t = useTranslations('portals.doctor');
  const tCommon = useTranslations('common');
  const tClinical = useTranslations('clinical');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const tRef = useRef(t);
  const tErrorsRef = useRef(tErrors);
  useEffect(() => {
    tRef.current = t;
    tErrorsRef.current = tErrors;
  }, [t, tErrors]);

  const ssrCodeOptions = useMemo(
    () =>
      SSR_ASSISTANCE_CODES.map((code) => ({
        value: code,
        label: tClinical(`travelConcierge.ssrOptions.${code}`),
      })),
    [tClinical]
  );

  const stepStatusOptions = useMemo(
    () =>
      STEP_STATUS_VALUES.map((value) => ({
        value,
        label: t(`caseWorkspace.stepStatuses.${value}`),
      })),
    [t]
  );

  const decisionBranchOptions = useMemo(
    () =>
      DECISION_BRANCH_VALUES.map(({ value, key }) => ({
        value,
        label: t(`caseWorkspace.decisionBranches.${key}`),
      })),
    [t]
  );

  const doctorIssueCategories = useMemo(
    () =>
      DOCTOR_ISSUE_CATEGORY_VALUES.map((value) => ({
        value,
        label: t(`caseWorkspace.issueCategories.${value}`),
      })),
    [t]
  );

  const [caseData, setCaseData] = useState<CaseDetail | null>(null);
  const [fitToFly, setFitToFly] = useState<FitToFlyClearanceItem | null>(null);
  const [certificateDoc, setCertificateDoc] = useState<CertificateDocItem | null>(null);
  const [treatmentPlan, setTreatmentPlan] = useState<TreatmentPlanPayload | null>(null);
  const [travelLogistics, setTravelLogistics] = useState<TravelLogisticsPayload | null>(null);
  const [followUps, setFollowUps] = useState<FollowUpMilestone[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErrorState, setLoadErrorState] = useState<{
    raw?: unknown;
    fallbackKey: 'loadFailed' | 'networkError';
  } | null>(null);

  // Step milestone drafts keyed by step.id + progressive disclosure & confirm state
  const [stepDrafts, setStepDrafts] = useState<Record<string, StepDraft>>({});
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [confirmStepId, setConfirmStepId] = useState<string | null>(null);
  const [savingStepId, setSavingStepId] = useState<string | null>(null);

  // Pre-Travel Treatment Plan & Opinion state
  const [showPlanEditor, setShowPlanEditor] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [expandedStages, setExpandedStages] = useState<Record<number, boolean>>({});
  const [planDiagnosis, setPlanDiagnosis] = useState('');
  const [planProcedure, setPlanProcedure] = useState('');
  const [planSpecialty, setPlanSpecialty] = useState('');
  const [planHospitalLos, setPlanHospitalLos] = useState('3');
  const [planRecoveryLos, setPlanRecoveryLos] = useState('7');
  const [planOpinionNotes, setPlanOpinionNotes] = useState('');
  const [planTravelRec, setPlanTravelRec] = useState<
    'INDIA_TRAVEL_REQUIRED' | 'REMOTE_ONLY' | 'NEEDS_MORE_TESTS' | ''
  >('');
  const [planRecommendedPath, setPlanRecommendedPath] = useState<
    'SECOND_OPINION' | 'DIAGNOSTIC_EVALUATION' | 'NON_SURGICAL_CARE' | 'SURGICAL_PROCEDURE'
  >('DIAGNOSTIC_EVALUATION');
  const [savingPlan, setSavingPlan] = useState(false);

  // Post-return follow-up feedback drafts keyed by milestone
  const [followUpDrafts, setFollowUpDrafts] = useState<Record<string, string>>({});
  const [editingFollowUps, setEditingFollowUps] = useState<Record<string, boolean>>({});
  const [savingFollowUpMilestone, setSavingFollowUpMilestone] = useState<string | null>(null);

  // Fit-to-Fly form state
  const [isEditingFitToFly, setIsEditingFitToFly] = useState(false);
  const [isCleared, setIsCleared] = useState(true);
  const [restrictions, setRestrictions] = useState('');
  const [reEvalDate, setReEvalDate] = useState('');
  const [checklist, setChecklist] = useState<FitToFlyChecklistPayload>(DEFAULT_IATA_CHECKLIST);
  const [ssrCode, setSsrCode] = useState('NONE');
  const [requiresMedif, setRequiresMedif] = useState(false);
  const [flightNumber, setFlightNumber] = useState('');
  const [departureDate, setDepartureDate] = useState('');
  const [fitToFlyFile, setFitToFlyFile] = useState<File | null>(null);
  const [savingFitToFly, setSavingFitToFly] = useState(false);
  const [confirmFitToFlyOpen, setConfirmFitToFlyOpen] = useState(false);
  const fitToFlyFileInputRef = useRef<HTMLInputElement>(null);

  const syncStepDrafts = useCallback((steps: ClinicalStepItem[]) => {
    const nextDrafts: Record<string, StepDraft> = {};
    for (const step of steps) {
      nextDrafts[step.id] = {
        status: step.status,
        decisionBranch: step.decisionBranch || '',
        doctorNotes: step.doctorNotes || '',
      };
    }
    setStepDrafts(nextDrafts);
  }, []);

  const syncFitToFlyForm = useCallback(
    (clearance: FitToFlyClearanceItem | null, logistics?: TravelLogisticsPayload | null) => {
      setFitToFly(clearance);
      setIsCleared(clearance ? clearance.isCleared : true);
      setRestrictions(clearance?.restrictions || '');
      setReEvalDate(
        clearance?.reEvalDate ? new Date(clearance.reEvalDate).toISOString().slice(0, 10) : ''
      );
      setChecklist(
        clearance?.checklist && typeof clearance.checklist === 'object'
          ? {
              woundStable: Boolean(clearance.checklist.woundStable),
              noTrappedGasRisk: Boolean(clearance.checklist.noTrappedGasRisk),
              cardioRespiratoryStable: Boolean(clearance.checklist.cardioRespiratoryStable),
              hemoglobinCleared: Boolean(clearance.checklist.hemoglobinCleared),
              dvtProphylaxisPlan: Boolean(clearance.checklist.dvtProphylaxisPlan),
            }
          : DEFAULT_IATA_CHECKLIST
      );
      setSsrCode(clearance?.ssrCode || logistics?.wheelchairSsrCode || 'NONE');
      setRequiresMedif(Boolean(clearance?.requiresMedif));
      setFlightNumber(
        clearance ? clearance.flightNumber || '' : logistics?.departureFlightNo || ''
      );
      const rawDepDate = clearance
        ? clearance.departureDate || null
        : logistics?.departureAt || null;
      setDepartureDate(rawDepDate ? new Date(rawDepDate).toISOString().slice(0, 10) : '');
    },
    []
  );

  const syncLifecycleState = useCallback(
    (
      plan: TreatmentPlanPayload | null,
      milestones: FollowUpMilestone[],
      caseStatus: string
    ) => {
      setTreatmentPlan(plan);
      setPlanDiagnosis(plan?.diagnosis || '');
      setPlanProcedure(plan?.procedureName || '');
      setPlanSpecialty(plan?.specialty || '');
      setPlanHospitalLos(String(plan?.hospitalLosDays ?? 3));
      setPlanRecoveryLos(String(plan?.recoveryStayDays ?? 7));
      setPlanOpinionNotes(plan?.doctorOpinionNotes || '');
      setPlanTravelRec(plan?.travelRecommendation ?? '');
      if (
        plan?.recommendedCarePath === 'SECOND_OPINION' ||
        plan?.recommendedCarePath === 'DIAGNOSTIC_EVALUATION' ||
        plan?.recommendedCarePath === 'NON_SURGICAL_CARE' ||
        plan?.recommendedCarePath === 'SURGICAL_PROCEDURE'
      ) {
        setPlanRecommendedPath(plan.recommendedCarePath);
      }
      if (!plan?.publishedAt && (caseStatus === 'INQUIRY_RECEIVED' || caseStatus === 'UNDER_REVIEW')) {
        setShowPlanEditor(true);
      }

      setFollowUps(milestones);
      const nextFollowUpDrafts: Record<string, string> = {};
      for (const m of milestones) {
        nextFollowUpDrafts[m.milestone] = m.doctorFeedback || '';
      }
      setFollowUpDrafts(nextFollowUpDrafts);
    },
    []
  );

  const loadCaseWorkspace = useCallback(
    async (opts?: { silent?: boolean; isCancelled?: () => boolean }) => {
      const silent = Boolean(opts?.silent);
      const isCancelled = opts?.isCancelled;
      try {
        if (!silent) {
          setLoadErrorState(null);
          setLoading(true);
        }
        const [pathwayRes, ftfRes, lifecycleRes] = await Promise.all([
          fetch(`/api/v1/cases/${caseId}/pathway`),
          fetch(`/api/v1/cases/${caseId}/fit-to-fly`),
          fetch(`/api/v1/cases/${caseId}/lifecycle`),
        ]);

        const pathwayJson = await pathwayRes.json();
        const ftfJson = await ftfRes.json();
        const lifecycleJson = await lifecycleRes.json().catch(() => null);

        if (isCancelled?.()) return;

        if (!pathwayRes.ok || !pathwayJson.success) {
          if (silent) {
            toast.error(
              translateApiError(
                pathwayJson,
                tErrorsRef.current,
                tRef.current('caseWorkspace.loadFailed')
              ),
              tRef.current('caseWorkspace.refreshFailedTitle')
            );
          } else {
            setLoadErrorState({ raw: pathwayJson, fallbackKey: 'loadFailed' });
          }
          return;
        }

        const loadedCase = pathwayJson.data?.case as CaseDetail;
        setCaseData(loadedCase);
        syncStepDrafts(loadedCase.clinicalSteps || []);

        const loadedLogistics: TravelLogisticsPayload | null =
          lifecycleRes.ok && lifecycleJson?.success
            ? (lifecycleJson.data?.travelLogistics ?? null)
            : null;
        setTravelLogistics(loadedLogistics);

        if (lifecycleRes.ok && lifecycleJson?.success) {
          syncLifecycleState(
            lifecycleJson.data?.treatmentPlan ?? null,
            Array.isArray(lifecycleJson.data?.postReturnFollowUps)
              ? lifecycleJson.data.postReturnFollowUps
              : [],
            loadedCase.status
          );
        }

        if (ftfRes.ok && ftfJson.success) {
          syncFitToFlyForm(
            ftfJson.data?.fitToFlyClearance ?? loadedCase.fitToFlyClearance ?? null,
            loadedLogistics
          );
          setCertificateDoc(ftfJson.data?.certificateDocument ?? null);
        } else {
          syncFitToFlyForm(loadedCase.fitToFlyClearance ?? null, loadedLogistics);
        }
      } catch (err) {
        console.error('Failed to load doctor case workspace:', err);
        if (!isCancelled?.()) {
          if (silent) {
            toast.error(
              translateApiError(
                err,
                tErrorsRef.current,
                tRef.current('caseWorkspace.refreshFailed')
              ),
              tRef.current('caseWorkspace.refreshFailedTitle')
            );
          } else {
            setLoadErrorState({ raw: err, fallbackKey: 'networkError' });
          }
        }
      } finally {
        if (!silent && !isCancelled?.()) {
          setLoading(false);
        }
      }
    },
    [caseId, syncFitToFlyForm, syncLifecycleState, syncStepDrafts]
  );

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void loadCaseWorkspace({ isCancelled: () => cancelled });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [loadCaseWorkspace]);

  const stageGroups = useMemo(() => {
    if (!caseData?.clinicalSteps) return [];
    const grouped = new Map<
      number,
      { stageOrder: number; stageName: string; steps: ClinicalStepItem[] }
    >();
    for (const step of caseData.clinicalSteps) {
      const existing = grouped.get(step.stageOrder);
      if (existing) {
        existing.steps.push(step);
      } else {
        grouped.set(step.stageOrder, {
          stageOrder: step.stageOrder,
          stageName: step.stageName,
          steps: [step],
        });
      }
    }
    return Array.from(grouped.values()).sort((a, b) => a.stageOrder - b.stageOrder);
  }, [caseData]);

  const handleSaveMilestone = async (stepId: string) => {
    const draft = stepDrafts[stepId];
    if (!draft) return;
    setSavingStepId(stepId);
    try {
      const res = await fetch(`/api/v1/cases/${caseId}/pathway`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stepId,
          status: draft.status,
          decisionBranch: draft.decisionBranch || null,
          doctorNotes: draft.doctorNotes.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(
          translateApiError(json, tErrors, t('caseWorkspace.milestoneSaveFailed'))
        );
        return;
      }

      const updatedStep = json.data?.step as ClinicalStepItem | undefined;
      if (updatedStep) {
        setCaseData((prev) =>
          prev
            ? {
                ...prev,
                clinicalSteps: prev.clinicalSteps.map((s) =>
                  s.id === stepId ? updatedStep : s
                ),
              }
            : prev
        );
        setStepDrafts((prev) => ({
          ...prev,
          [stepId]: {
            status: updatedStep.status,
            decisionBranch: updatedStep.decisionBranch || '',
            doctorNotes: updatedStep.doctorNotes || '',
          },
        }));
      }
      setEditingStepId(null);
      setConfirmStepId(null);
      toast.success(
        t('caseWorkspace.milestoneSaved'),
        t('caseWorkspace.milestoneSavedTitle')
      );
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('caseWorkspace.milestoneNetworkError'))
      );
    } finally {
      setSavingStepId(null);
    }
  };

  const handleRequestPublishPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!planDiagnosis.trim() || !planProcedure.trim()) {
      toast.error(
        t('caseWorkspace.validationDiagnosisReq'),
        t('caseWorkspace.validationTitle')
      );
      return;
    }
    setConfirmPublishOpen(true);
  };

  const handleConfirmPublishTreatmentPlan = async () => {
    setSavingPlan(true);
    try {
      const res = await fetch(`/api/v1/cases/${caseId}/lifecycle`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'PUBLISH_TREATMENT_PLAN',
          diagnosis: planDiagnosis.trim(),
          procedureName: planProcedure.trim(),
          specialty: planSpecialty.trim() || null,
          hospitalLosDays: Number(planHospitalLos) || 0,
          recoveryStayDays: Number(planRecoveryLos) || 0,
          inclusions: treatmentPlan?.inclusions ?? [],
          exclusions: treatmentPlan?.exclusions ?? [],
          doctorOpinionNotes: planOpinionNotes.trim() || null,
          travelRecommendation: planTravelRec || null,
          recommendedCarePath:
            planTravelRec === 'INDIA_TRAVEL_REQUIRED'
              ? planRecommendedPath
              : planTravelRec === 'REMOTE_ONLY'
              ? 'SECOND_OPINION'
              : null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(
          translateApiError(json, tErrors, t('caseWorkspace.planSaveFailed'))
        );
        return;
      }

      toast.success(
        t('caseWorkspace.planPublishedToast'),
        t('caseWorkspace.planPublishedTitle')
      );
      setConfirmPublishOpen(false);
      setShowPlanEditor(false);
      await loadCaseWorkspace({ silent: true });
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('caseWorkspace.planNetworkError'))
      );
    } finally {
      setSavingPlan(false);
    }
  };

  const handleSaveFollowUpFeedback = async (milestone: FollowUpMilestone['milestone']) => {
    const feedback = (followUpDrafts[milestone] || '').trim();
    if (!feedback) {
      toast.error(
        t('caseWorkspace.feedbackRequired'),
        t('caseWorkspace.feedbackRequiredTitle')
      );
      return;
    }

    setSavingFollowUpMilestone(milestone);
    try {
      const res = await fetch(`/api/v1/cases/${caseId}/lifecycle`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SUBMIT_FOLLOW_UP',
          milestone,
          doctorFeedback: feedback,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(
          translateApiError(json, tErrors, t('caseWorkspace.followUpSaveFailed'))
        );
        return;
      }

      const milestoneLabel = FOLLOW_UP_MILESTONES.includes(milestone)
        ? t(`caseWorkspace.followUpMilestones.${milestone}`)
        : milestone;
      toast.success(
        t('caseWorkspace.followUpSaved', { milestone: milestoneLabel }),
        t('caseWorkspace.followUpSavedTitle')
      );
      setEditingFollowUps((prev) => ({ ...prev, [milestone]: false }));
      await loadCaseWorkspace({ silent: true });
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('caseWorkspace.followUpNetworkError'))
      );
    } finally {
      setSavingFollowUpMilestone(null);
    }
  };

  const handleFitToFlySubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const safetyCheck = validateFitToFlySafetyChecklist(isCleared, checklist);
    if (!safetyCheck.ok) {
      toast.error(
        t('caseWorkspace.iataSafetyRequiredMsg'),
        t('caseWorkspace.iataSafetyRequiredTitle')
      );
      return;
    }

    setConfirmFitToFlyOpen(true);
  };

  const handleConfirmFitToFly = async () => {
    setSavingFitToFly(true);
    try {
      const formData = new FormData();
      formData.append('isCleared', isCleared ? 'true' : 'false');
      formData.append('checklist', JSON.stringify(checklist));
      formData.append('ssrCode', ssrCode || 'NONE');
      formData.append('requiresMedif', requiresMedif ? 'true' : 'false');
      formData.append('flightNumber', flightNumber.trim());
      formData.append(
        'departureDate',
        departureDate.trim()
          ? new Date(`${departureDate.trim()}T00:00:00.000Z`).toISOString()
          : ''
      );
      formData.append('restrictions', restrictions.trim());
      formData.append('reEvalDate', reEvalDate.trim());
      if (fitToFlyFile) {
        formData.append('file', fitToFlyFile);
      }

      const res = await fetch(`/api/v1/cases/${caseId}/fit-to-fly`, {
        method: 'PUT',
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(
          translateApiError(json, tErrors, t('caseWorkspace.ftfSaveFailed'))
        );
        return;
      }

      syncFitToFlyForm(json.data?.fitToFlyClearance ?? null, travelLogistics);
      setCertificateDoc(json.data?.certificateDocument ?? null);
      setFitToFlyFile(null);
      setIsEditingFitToFly(false);
      setConfirmFitToFlyOpen(false);
      if (fitToFlyFileInputRef.current) {
        fitToFlyFileInputRef.current.value = '';
      }

      toast.success(
        isCleared
          ? t('caseWorkspace.ftfClearedToast')
          : t('caseWorkspace.ftfHoldToast'),
        t('caseWorkspace.ftfUpdatedTitle')
      );

      await loadCaseWorkspace({ silent: true });
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('caseWorkspace.ftfNetworkError'))
      );
    } finally {
      setSavingFitToFly(false);
    }
  };

  if (loading) {
    return (
      <div role="status" aria-busy="true" className="flex items-center justify-center py-20">
        <div className="flex flex-col items-center gap-3">
          <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" aria-hidden="true" />
          <span className="text-sm font-medium text-surface-500">
            {t('caseWorkspace.loading')}
          </span>
        </div>
      </div>
    );
  }

  if (loadErrorState || !caseData) {
    return (
      <Card className="p-5 border-danger-200 bg-danger-50/50">
        <div role="alert" className="space-y-4">
          <p className="text-sm font-medium text-danger-800">
            {loadErrorState
              ? translateApiError(
                  loadErrorState.raw,
                  tErrors,
                  t(`caseWorkspace.${loadErrorState.fallbackKey}`)
                )
              : t('caseWorkspace.caseNotFound')}
          </p>
          <div className="flex items-center gap-3">
            <Link
              href="/doctor/dashboard"
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3.5 py-2 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-surface-800 text-xs font-medium shadow-2xs transition-colors"
            >
              <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" /> {t('caseWorkspace.backDashboard')}
            </Link>
            <Button size="sm" onClick={() => void loadCaseWorkspace()} className="min-h-[44px]">
              {t('caseWorkspace.retry')}
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  const isClosed = caseData.status === 'CLOSED';
  const allergies = normalizeList(caseData.patient.medicalProfile?.allergies);
  const medications = normalizeList(caseData.patient.medicalProfile?.medications);
  const chronicConditions = normalizeList(caseData.patient.medicalProfile?.chronicConditions);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Bar */}
      <PageHeader
        title={caseData.patient.user.fullName}
        subtitle={`${caseData.patient.nationality} · ${t('caseWorkspace.caseLabel')} ${caseData.id}${
          caseData.patient.medicalCondition
            ? ` · ${t('caseWorkspace.presentingCondition', { condition: caseData.patient.medicalCondition })}`
            : ''
        }`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/doctor/dashboard"
              className="min-h-11 inline-flex items-center gap-1.5 px-3 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 hover:text-surface-900 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
              {t('caseWorkspace.backOverview')}
            </Link>
            <CaseStatusBadge status={caseData.status} />
            {caseData.isUrgent && (
              <Badge variant="danger">
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" /> {t('caseWorkspace.urgentCase')}
              </Badge>
            )}
            <UrgencyBadge level={caseData.patient.urgencyLevel} />
            {caseData.patient.bloodGroup && (
              <Badge variant="info">
                <Droplets className="w-3.5 h-3.5" aria-hidden="true" /> {t('caseWorkspace.bloodGroupLabel', { group: caseData.patient.bloodGroup })}
              </Badge>
            )}
          </div>
        }
      />

      {/* Clinical Safety Strip */}
      <Card padding="none" className="overflow-hidden">
        {/* Decrypted ePHI Clinical Safety Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-surface-200 text-xs">
          <div
            className={`p-4 ${
              allergies.length > 0
                ? 'bg-danger-50/70 text-danger-900'
                : 'bg-white text-surface-600'
            }`}
          >
            <p
              className={`text-xs font-semibold uppercase tracking-[0.05em] flex items-center gap-1.5 mb-1.5 ${
                allergies.length > 0 ? 'text-danger-700' : 'text-surface-500'
              }`}
            >
              <AlertTriangle
                className={`w-4 h-4 ${allergies.length > 0 ? 'text-danger-600' : 'text-surface-400'}`}
              />
              {t('caseWorkspace.allergyAlert')}
            </p>
            {allergies.length > 0 ? (
              <p className="font-medium text-danger-800">{allergies.join(', ')}</p>
            ) : (
              <p className="text-surface-500">{t('caseWorkspace.noAllergies')}</p>
            )}
          </div>

          <div className="p-4 bg-white">
            <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 flex items-center gap-1.5 mb-1.5">
              <Pill className="w-4 h-4 text-surface-500" />
              {t('caseWorkspace.activeMedications')}
            </p>
            <p className="text-surface-700">
              {medications.length > 0 ? medications.join(', ') : t('caseWorkspace.noneListed')}
            </p>
          </div>

          <div className="p-4 bg-white">
            <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 flex items-center gap-1.5 mb-1.5">
              <HeartPulse className="w-4 h-4 text-surface-500" />
              {t('caseWorkspace.chronicConditions')}
            </p>
            <p className="text-surface-700">
              {chronicConditions.length > 0 ? chronicConditions.join(', ') : t('caseWorkspace.noneListed')}
            </p>
          </div>
        </div>
      </Card>

      {/* Main Two-Column Clinical Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Left / Main: Clinical Pathway Milestone Sign-Offs */}
        <div className="xl:col-span-2 space-y-6">
          <Card className="p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-surface-200">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-primary-600" />
                  {t('caseWorkspace.milestonesTitle')}
                </h2>
                <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                  {t('caseWorkspace.milestonesSubtitle')}
                </p>
              </div>
              <span className="text-xs font-medium text-surface-500 tabular-nums">
                {t('caseWorkspace.stepsCount', { count: caseData.clinicalSteps.length })}
              </span>
            </div>

            {stageGroups.length === 0 ? (
              <EmptyState
                icon={<Layers className="w-6 h-6" aria-hidden="true" />}
                title={t('caseWorkspace.noSteps')}
                className="py-8"
              />
            ) : (
              <div className="space-y-4">
                {stageGroups.map((stage) => {
                  const completedInStage = stage.steps.filter((s) => s.status === 'COMPLETED').length;
                  const allStageComplete = completedInStage === stage.steps.length;
                  const firstIncompleteStageOrder =
                    stageGroups.find((g) => g.steps.some((s) => s.status !== 'COMPLETED'))?.stageOrder ??
                    stageGroups[0]?.stageOrder;
                  const isStageOpen =
                    expandedStages[stage.stageOrder] ??
                    (stage.stageOrder === firstIncompleteStageOrder || !allStageComplete);

                  return (
                    <div key={stage.stageOrder} className="rounded-md border border-surface-200 overflow-hidden bg-white">
                      <button
                        type="button"
                        aria-expanded={isStageOpen}
                        onClick={() =>
                          setExpandedStages((prev) => ({
                            ...prev,
                            [stage.stageOrder]: !isStageOpen,
                          }))
                        }
                        className="w-full min-h-11 px-4 py-3 flex items-center justify-between gap-3 bg-surface-50 hover:bg-surface-100/70 transition-colors text-start"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-2 py-0.5 rounded text-xs font-medium bg-white text-surface-700 border border-surface-200 tabular-nums shrink-0">
                            {t('caseWorkspace.stageLabel', { order: stage.stageOrder })}
                          </span>
                          <h3 className="text-[15px] font-semibold text-surface-900 truncate">
                            {stage.stageName}
                          </h3>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-medium text-surface-600 tabular-nums">
                            {t('caseWorkspace.stageProgress', { done: completedInStage, total: stage.steps.length })}
                          </span>
                          {isStageOpen ? (
                            <ChevronUp className="w-4 h-4 text-surface-500" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-surface-500" aria-hidden="true" />
                          )}
                        </div>
                      </button>

                      {isStageOpen && (
                        <div className="divide-y divide-surface-200 border-t border-surface-200 bg-white">
                          {stage.steps.map((step) => {
                            const canDoctorModify =
                              !isClosed && (!step.requiredRole || step.requiredRole === 'DOCTOR');
                            const draft = stepDrafts[step.id] ?? {
                              status: step.status,
                              decisionBranch: step.decisionBranch || '',
                              doctorNotes: step.doctorNotes || '',
                            };
                            const isSavingThis = savingStepId === step.id;
                            const isEditingThis = editingStepId === step.id;
                            const decisionOption = step.decisionBranch
                              ? DECISION_BRANCH_VALUES.find((b) => b.value === step.decisionBranch)
                              : null;

                            return (
                              <div
                                key={step.id}
                                className="px-4 py-3.5 space-y-2.5"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2.5">
                                  <div className="space-y-1 min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-semibold text-sm text-surface-900">
                                        {step.title}
                                      </span>
                                      <Badge variant="default" size="sm">
                                        {localizeEnumLabel(step.category, tEnums, 'label')}
                                      </Badge>
                                      {step.requiredRole && (
                                        <Badge
                                          variant={step.requiredRole === 'DOCTOR' ? 'primary' : 'default'}
                                          size="sm"
                                        >
                                          {localizeEnumLabel(step.requiredRole, tEnums, 'role')}
                                        </Badge>
                                      )}
                                      {decisionOption && (
                                        <Badge variant="info" size="sm">
                                          {t(`caseWorkspace.decisionBranches.${decisionOption.key}`)}
                                        </Badge>
                                      )}
                                    </div>
                                    {step.completedAt && (
                                      <p className="text-xs text-success-700 font-medium tabular-nums">
                                        {t('caseWorkspace.completedAt', {
                                          date: formatLocalizedDate(step.completedAt, locale, 'dateTime'),
                                        })}
                                      </p>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <Badge
                                      variant={
                                        step.status === 'COMPLETED'
                                          ? 'success'
                                          : step.status === 'ACTION_REQUIRED'
                                          ? 'danger'
                                          : step.status === 'IN_PROGRESS'
                                          ? 'warning'
                                          : 'default'
                                      }
                                      dot
                                    >
                                      {localizeEnumLabel(step.status, tEnums, 'status')}
                                    </Badge>

                                    {canDoctorModify && !isEditingThis && (
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="secondary"
                                        onClick={() => setEditingStepId(step.id)}
                                      >
                                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>
                                          {step.status === 'COMPLETED' || Boolean(step.doctorNotes)
                                            ? tCommon('actions.edit')
                                            : tCommon('actions.update')}
                                        </span>
                                      </Button>
                                    )}
                                  </div>
                                </div>

                                {!isEditingThis && step.doctorNotes && (
                                  <p className="text-[13px] text-surface-700 leading-relaxed">
                                    {step.doctorNotes}
                                  </p>
                                )}

                                {canDoctorModify ? (
                                  isEditingThis ? (
                                    <div className="pt-3 border-t border-surface-200 space-y-3">
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <Select
                                          label={t('caseWorkspace.milestoneStatusLabel')}
                                          value={draft.status}
                                          onChange={(val) =>
                                            setStepDrafts((prev) => ({
                                              ...prev,
                                              [step.id]: { ...draft, status: val },
                                            }))
                                          }
                                          options={stepStatusOptions}
                                          disabled={isSavingThis}
                                        />

                                        <Select
                                          label={t('caseWorkspace.decisionBranchLabel')}
                                          value={draft.decisionBranch}
                                          onChange={(val) =>
                                            setStepDrafts((prev) => ({
                                              ...prev,
                                              [step.id]: { ...draft, decisionBranch: val },
                                            }))
                                          }
                                          options={decisionBranchOptions}
                                          disabled={isSavingThis}
                                        />
                                      </div>

                                      <div className="space-y-1">
                                        <label htmlFor={`step-notes-${step.id}`} className="block text-xs font-semibold text-surface-600">
                                          {t('caseWorkspace.doctorNotesLabel')}
                                        </label>
                                        <textarea
                                          id={`step-notes-${step.id}`}
                                          rows={2}
                                          value={draft.doctorNotes}
                                          onChange={(e) =>
                                            setStepDrafts((prev) => ({
                                              ...prev,
                                              [step.id]: { ...draft, doctorNotes: e.target.value },
                                            }))
                                          }
                                          placeholder={t('caseWorkspace.doctorNotesPlaceholder')}
                                          className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none"
                                        />
                                      </div>

                                      <div className="flex items-center justify-end gap-2">
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="ghost"
                                          disabled={isSavingThis}
                                          onClick={() => {
                                            setStepDrafts((prev) => ({
                                              ...prev,
                                              [step.id]: {
                                                status: step.status,
                                                decisionBranch: step.decisionBranch || '',
                                                doctorNotes: step.doctorNotes || '',
                                              },
                                            }));
                                            setEditingStepId(null);
                                          }}
                                        >
                                          {tCommon('actions.cancel')}
                                        </Button>
                                        <Button
                                          type="button"
                                          size="sm"
                                          isLoading={isSavingThis}
                                          onClick={() => setConfirmStepId(step.id)}
                                        >
                                          <Save className="w-3.5 h-3.5" aria-hidden="true" />
                                          <span>{t('caseWorkspace.saveMilestone')}</span>
                                        </Button>
                                      </div>
                                    </div>
                                  ) : null
                                ) : (
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-surface-500">
                                    <span className="inline-flex items-center gap-1.5">
                                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                                      {isClosed
                                        ? t('caseWorkspace.caseClosedReadOnly')
                                        : t('caseWorkspace.managedByRole', {
                                            role: step.requiredRole
                                              ? localizeEnumLabel(step.requiredRole, tEnums, 'role')
                                              : t('caseWorkspace.assignedStaffFallback'),
                                          })}
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Pre-Travel Medical Opinion & Structured Treatment Plan */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-surface-200">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-primary-600" />
                  {t('caseWorkspace.planTitle')}
                </h2>
                <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                  {t('caseWorkspace.planSubtitle')}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {treatmentPlan?.consentAcceptedAt ? (
                  <Badge variant="success" size="sm">
                    {t('caseWorkspace.consentConfirmed')}
                  </Badge>
                ) : treatmentPlan?.publishedAt ? (
                  <Badge variant="info" size="sm">
                    {t('caseWorkspace.awaitingConsent')}
                  </Badge>
                ) : (
                  <Badge variant="warning" size="sm">
                    {t('caseWorkspace.pendingOpinion')}
                  </Badge>
                )}
                {!isClosed && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setShowPlanEditor((prev) => !prev)}
                  >
                    <span>
                      {showPlanEditor
                        ? t('caseWorkspace.hideForm')
                        : treatmentPlan?.publishedAt
                        ? t('caseWorkspace.revisePlan')
                        : t('caseWorkspace.draftPlan')}
                    </span>
                    {showPlanEditor ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </Button>
                )}
              </div>
            </div>

            {treatmentPlan?.procedureName && (
              <div className="space-y-3 text-sm">
                {treatmentPlan.travelRecommendation && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        treatmentPlan.travelRecommendation === 'INDIA_TRAVEL_REQUIRED'
                          ? 'primary'
                          : treatmentPlan.travelRecommendation === 'REMOTE_ONLY'
                          ? 'success'
                          : 'warning'
                      }
                      size="sm"
                      dot
                    >
                      {t(`caseWorkspace.travelRecLabels.${treatmentPlan.travelRecommendation}`)}
                    </Badge>
                    {treatmentPlan.recommendedCarePath && (
                      <span className="text-xs text-surface-600">
                        {localizeEnumLabel(treatmentPlan.recommendedCarePath, tEnums, 'label')}
                      </span>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block mb-0.5">{t('caseWorkspace.diagnosisLabel')}</span>
                    <span className="text-[15px] font-semibold text-surface-900">{treatmentPlan.diagnosis}</span>
                  </div>
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block mb-0.5">{t('caseWorkspace.procedureLabel')}</span>
                    <span className="text-[15px] font-semibold text-surface-900">{treatmentPlan.procedureName}</span>
                  </div>
                  <div className="tabular-nums">
                    <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block mb-0.5">{t('caseWorkspace.stayEstimateLabel')}</span>
                    <span className="text-[15px] font-semibold text-surface-900">
                      {t('caseWorkspace.staySummary', {
                        hospital: treatmentPlan.hospitalLosDays,
                        recovery: treatmentPlan.recoveryStayDays,
                      })}
                    </span>
                  </div>
                </div>
                {treatmentPlan.doctorOpinionNotes && (
                  <p className="text-sm leading-relaxed text-surface-700 pt-3 border-t border-surface-200">
                    <span className="font-medium text-surface-900">{t('caseWorkspace.specialistOpinionLabel')}</span>{' '}
                    {treatmentPlan.doctorOpinionNotes}
                  </p>
                )}
              </div>
            )}

            {showPlanEditor && !isClosed && (
              <form onSubmit={handleRequestPublishPlan} className="space-y-3 text-sm pt-2 border-t border-surface-200">
                {treatmentPlan?.consentAcceptedAt && (
                  <div
                    role="alert"
                    className="p-3 rounded-md bg-warning-50 border border-warning-200 text-warning-900 flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-warning-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="font-medium">
                      {t('caseWorkspace.revisionWarning')}
                    </p>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="doc-plan-diagnosis" className="block text-xs font-semibold text-surface-600">
                      {t('caseWorkspace.primaryDiagnosisField')}
                    </label>
                    <input
                      id="doc-plan-diagnosis"
                      type="text"
                      required
                      value={planDiagnosis}
                      onChange={(e) => setPlanDiagnosis(e.target.value)}
                      placeholder={t('caseWorkspace.primaryDiagnosisPlaceholder')}
                      className="w-full min-h-11 px-3 py-2 rounded-md border border-surface-400 bg-white text-sm text-surface-900 focus:border-primary-600 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="doc-plan-procedure" className="block text-xs font-semibold text-surface-600">
                      {t('caseWorkspace.proposedProcedureField')}
                    </label>
                    <input
                      id="doc-plan-procedure"
                      type="text"
                      required
                      value={planProcedure}
                      onChange={(e) => setPlanProcedure(e.target.value)}
                      placeholder={t('caseWorkspace.proposedProcedurePlaceholder')}
                      className="w-full min-h-11 px-3 py-2 rounded-md border border-surface-400 bg-white text-sm text-surface-900 focus:border-primary-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="doc-plan-hlos" className="block text-xs font-semibold text-surface-600">
                      {t('caseWorkspace.hospitalLosField')}
                    </label>
                    <input
                      id="doc-plan-hlos"
                      type="number"
                      min={0}
                      max={365}
                      value={planHospitalLos}
                      onChange={(e) => setPlanHospitalLos(e.target.value)}
                      className="w-full min-h-11 px-3 py-2 rounded-md border border-surface-400 bg-white text-sm text-surface-900 tabular-nums focus:border-primary-600 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="doc-plan-rlos" className="block text-xs font-semibold text-surface-600">
                      {t('caseWorkspace.recoveryStayField')}
                    </label>
                    <input
                      id="doc-plan-rlos"
                      type="number"
                      min={0}
                      max={365}
                      value={planRecoveryLos}
                      onChange={(e) => setPlanRecoveryLos(e.target.value)}
                      className="w-full min-h-11 px-3 py-2 rounded-md border border-surface-400 bg-white text-sm text-surface-900 tabular-nums focus:border-primary-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="doc-plan-opinion" className="block text-xs font-semibold text-surface-600">
                    {t('caseWorkspace.opinionNotesField')}
                  </label>
                  <textarea
                    id="doc-plan-opinion"
                    rows={3}
                    value={planOpinionNotes}
                    onChange={(e) => setPlanOpinionNotes(e.target.value)}
                    placeholder={t('caseWorkspace.opinionNotesPlaceholder')}
                    className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm text-surface-900 leading-relaxed focus:border-primary-600 focus:outline-none"
                  />
                </div>

                {/* Doctor Travel Decision — auto-proceeds case when India travel is recommended */}
                <div className="p-3.5 rounded-lg border border-surface-200 bg-surface-50 space-y-3">
                  <p className="text-xs font-semibold text-surface-800">
                    {t('caseWorkspace.travelRecHeading')}
                  </p>
                  <div
                    role="radiogroup"
                    aria-label={t('caseWorkspace.travelRecHeading')}
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                  >
                    {(
                      [
                        'INDIA_TRAVEL_REQUIRED',
                        'REMOTE_ONLY',
                        'NEEDS_MORE_TESTS',
                      ] as const
                    ).map((option) => {
                      const active = planTravelRec === option;
                      return (
                        <label
                          key={option}
                          className={`flex items-start gap-2 p-2.5 rounded-md border cursor-pointer text-xs transition-colors ${
                            active
                              ? 'border-primary-600 bg-primary-50/80 text-primary-900 font-semibold'
                              : 'border-surface-300 bg-white text-surface-700 hover:bg-surface-100'
                          }`}
                        >
                          <input
                            type="radio"
                            name="doctor-travel-rec"
                            checked={active}
                            onChange={() => setPlanTravelRec(option)}
                            className="mt-0.5 h-4 w-4 text-primary-600 focus:ring-primary-600"
                          />
                          <span>{t(`caseWorkspace.travelRecLabels.${option}`)}</span>
                        </label>
                      );
                    })}
                  </div>
                  {planTravelRec === 'INDIA_TRAVEL_REQUIRED' && (
                    <div className="pt-1 space-y-1">
                      <label
                        htmlFor="doc-rec-care-path"
                        className="block text-xs font-semibold text-surface-600"
                      >
                        {t('caseWorkspace.recommendedTrackLabel')}
                      </label>
                      <select
                        id="doc-rec-care-path"
                        value={planRecommendedPath}
                        onChange={(e) =>
                          setPlanRecommendedPath(
                            e.target.value as
                              | 'DIAGNOSTIC_EVALUATION'
                              | 'NON_SURGICAL_CARE'
                              | 'SURGICAL_PROCEDURE'
                          )
                        }
                        className="w-full sm:w-auto min-h-11 px-3 rounded-md border border-surface-400 bg-white text-xs text-surface-900 focus:border-primary-600 focus:outline-none"
                      >
                        <option value="DIAGNOSTIC_EVALUATION">
                          {t('caseWorkspace.trackOptions.DIAGNOSTIC_EVALUATION')}
                        </option>
                        <option value="NON_SURGICAL_CARE">
                          {t('caseWorkspace.trackOptions.NON_SURGICAL_CARE')}
                        </option>
                        <option value="SURGICAL_PROCEDURE">
                          {t('caseWorkspace.trackOptions.SURGICAL_PROCEDURE')}
                        </option>
                      </select>
                      <p className="text-[11px] text-surface-500">
                        {t('caseWorkspace.travelRecAdvanceHint')}
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <Button type="submit" size="sm" isLoading={savingPlan}>
                    <Save className="w-3.5 h-3.5" />
                    {t('caseWorkspace.publishPlanBtn')}
                  </Button>
                </div>
              </form>
            )}
          </Card>

          {/* Post-Return Remote Follow-Up Reviews (Day-7 / Day-30 / Day-90) */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-surface-200">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-primary-600" />
                  {t('caseWorkspace.followUpTitle')}
                </h2>
                <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                  {t('caseWorkspace.followUpSubtitle')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden">
              {(followUps.length > 0
                ? followUps
                : FOLLOW_UP_MILESTONES.map(
                    (milestone): FollowUpMilestone => ({
                      milestone,
                      dueAt: '',
                      status: 'PENDING',
                    })
                  )
              ).map((item) => {
                const label = FOLLOW_UP_MILESTONES.includes(item.milestone)
                  ? t(`caseWorkspace.followUpMilestones.${item.milestone}`)
                  : item.milestone;
                const isSavingThis = savingFollowUpMilestone === item.milestone;
                const isReviewed = item.status === 'REVIEWED';
                const isSubmitted = item.status === 'SUBMITTED';
                const isEditingReview = Boolean(editingFollowUps[item.milestone]);

                return (
                  <div
                    key={item.milestone}
                    className="p-4 bg-white space-y-2.5 text-sm flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-surface-900">{label}</p>
                          <p className="text-xs text-surface-500 tabular-nums mt-0.5">
                            {t('caseWorkspace.duePrefix')}{' '}
                            {item.dueAt
                              ? formatLocalizedDate(item.dueAt, locale, 'short')
                              : t('caseWorkspace.uponFitToFly')}
                          </p>
                        </div>
                        <Badge
                          variant={
                            isReviewed
                              ? 'success'
                              : isSubmitted
                              ? 'info'
                              : 'default'
                          }
                          size="sm"
                        >
                          {localizeEnumLabel(item.status, tEnums, 'status')}
                        </Badge>
                      </div>

                      {item.painScore !== undefined && (
                        <p className="text-surface-700 tabular-nums">
                          <span className="font-medium text-surface-900">{t('caseWorkspace.painLabel')}</span> {item.painScore}/10
                          {item.woundStatus
                            ? ` • ${t('caseWorkspace.woundLabel')} ${localizeEnumLabel(item.woundStatus, tEnums, 'label')}`
                            : ''}
                        </p>
                      )}

                      {item.patientNotes && (
                        <div className="pt-2 border-t border-surface-200 text-sm text-surface-700 leading-relaxed">
                          <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block mb-0.5">
                            {t('caseWorkspace.patientReport')}
                          </span>
                          {item.patientNotes}
                        </div>
                      )}
                    </div>

                    {item.status === 'PENDING' ? (
                      <p className="text-xs text-surface-500 pt-2 border-t border-surface-200">
                        {tClinical('clinicalWorkspace.discharge.awaitingCheckIn')}
                      </p>
                    ) : isReviewed && !isEditingReview ? (
                      <div className="space-y-2 pt-2 border-t border-surface-200">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-surface-800">
                            {t('caseWorkspace.specialistFeedbackLabel')}
                          </span>
                          {!isClosed && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingFollowUps((prev) => ({
                                  ...prev,
                                  [item.milestone]: true,
                                }))
                              }
                              className="inline-flex items-center gap-1 min-h-11 px-2 rounded-md text-xs font-medium text-primary-700 hover:bg-primary-50 transition-colors"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                              <span>{tCommon('actions.edit')}</span>
                            </button>
                          )}
                        </div>
                        {item.doctorFeedback && (
                          <p className="text-xs text-surface-700 leading-relaxed">
                            {item.doctorFeedback}
                          </p>
                        )}
                      </div>
                    ) : !isClosed && (isSubmitted || isEditingReview) ? (
                      <div className="space-y-2 pt-2 border-t border-surface-200">
                        <label
                          htmlFor={`followup-feedback-${item.milestone}`}
                          className="block text-xs font-semibold text-surface-600"
                        >
                          {t('caseWorkspace.specialistFeedbackLabel')}
                        </label>
                        <textarea
                          id={`followup-feedback-${item.milestone}`}
                          rows={2}
                          value={followUpDrafts[item.milestone] || ''}
                          onChange={(e) =>
                            setFollowUpDrafts((prev) => ({
                              ...prev,
                              [item.milestone]: e.target.value,
                            }))
                          }
                          placeholder={t('caseWorkspace.feedbackPlaceholder')}
                          className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm text-surface-900 focus:border-primary-600 focus:outline-none"
                        />
                        <div className="flex items-center gap-2">
                          {isReviewed && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={isSavingThis}
                              onClick={() => {
                                setFollowUpDrafts((prev) => ({
                                  ...prev,
                                  [item.milestone]: item.doctorFeedback || '',
                                }));
                                setEditingFollowUps((prev) => ({
                                  ...prev,
                                  [item.milestone]: false,
                                }));
                              }}
                            >
                              {tCommon('actions.cancel')}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            fullWidth={!isReviewed}
                            className={isReviewed ? 'flex-1' : ''}
                            variant="secondary"
                            isLoading={isSavingThis}
                            onClick={() => void handleSaveFollowUpFeedback(item.milestone)}
                          >
                            <Save className="w-3.5 h-3.5" />
                            {t('caseWorkspace.saveReview')}
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>

        {/* Right Column: Fit-to-Fly Clearance & Case Documents */}
        <div className="space-y-6">
          {/* Fit-to-Fly Travel Clearance Card */}
          <Card className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-surface-200">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 flex items-center gap-2">
                  <Plane className="w-4 h-4 text-primary-600" />
                  {t('caseWorkspace.ftfTitle')}
                </h2>
                <p className="text-[13px] text-surface-500 mt-1 leading-relaxed">
                  {t('caseWorkspace.ftfSubtitle')}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {fitToFly?.isCleared ? (
                  <Badge variant="success" size="sm">
                    <CheckCircle2 className="w-3 h-3" /> {t('caseWorkspace.clearedBadge')}
                  </Badge>
                ) : (
                  <Badge variant="warning" size="sm">
                    {t('caseWorkspace.pendingHoldBadge')}
                  </Badge>
                )}
                {fitToFly?.isCleared && !isClosed && !isEditingFitToFly && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setIsEditingFitToFly(true)}
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tCommon('actions.edit')}</span>
                  </Button>
                )}
              </div>
            </div>

            {fitToFly && (
              <div
                className={`text-sm space-y-1.5 ${
                  !fitToFly.isCleared || isEditingFitToFly ? 'pb-4 border-b border-surface-200' : ''
                }`}
              >
                <p className="font-semibold text-surface-800">
                  {t('caseWorkspace.statusPrefix')}{' '}
                  {fitToFly.isCleared
                    ? t('caseWorkspace.statusCleared')
                    : t('caseWorkspace.statusNotCleared')}
                </p>
                {fitToFly.clearedBy && (
                  <p className="text-surface-600">{t('caseWorkspace.signedBy', { name: fitToFly.clearedBy })}</p>
                )}
                {fitToFly.clearanceDate && (
                  <p className="text-xs text-surface-600 tabular-nums">
                    {t('caseWorkspace.clearedOn', {
                      date: formatLocalizedDate(fitToFly.clearanceDate, locale, 'short'),
                    })}
                  </p>
                )}
                {(fitToFly.ssrCode || fitToFly.requiresMedif || fitToFly.flightNumber) && (
                  <p className="text-surface-700 tabular-nums">
                    {t('caseWorkspace.ssrLabel')}{' '}
                    <span className="font-medium">
                      {fitToFly.ssrCode
                        ? (SSR_ASSISTANCE_CODES as readonly string[]).includes(fitToFly.ssrCode)
                          ? tClinical(`travelConcierge.ssrOptions.${fitToFly.ssrCode}`)
                          : localizeEnumLabel(fitToFly.ssrCode, tEnums, 'label')
                        : tClinical('travelConcierge.ssrOptions.NONE')}
                    </span>
                    {' • '}
                    {t('caseWorkspace.medifLabel')}{' '}
                    <span className="font-medium">
                      {fitToFly.requiresMedif
                        ? t('caseWorkspace.medifRequired')
                        : t('caseWorkspace.medifNotRequired')}
                    </span>
                    {fitToFly.flightNumber ? ` • ${t('caseWorkspace.flightLabel', { flight: fitToFly.flightNumber })}` : ''}
                  </p>
                )}
                {fitToFly.departureDate && (
                  <p className="text-xs text-surface-600 tabular-nums">
                    {t('caseWorkspace.departureDateField')}:{' '}
                    <span className="font-medium text-surface-800">
                      {formatLocalizedDate(fitToFly.departureDate, locale, 'short')}
                    </span>
                  </p>
                )}
                {fitToFly.restrictions && (
                  <p className="text-surface-700 leading-relaxed">
                    <span className="font-medium">{t('caseWorkspace.restrictionsPrefix')}</span> {fitToFly.restrictions}
                  </p>
                )}
                {fitToFly?.isCleared && certificateDoc?.fileUrl && (
                  <div className="pt-2">
                    <a
                      href={certificateDoc.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-11 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium text-primary-700 bg-white border border-primary-200 hover:bg-primary-50 transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      {t('caseWorkspace.downloadCert')}
                    </a>
                  </div>
                )}
              </div>
            )}

            {(!fitToFly?.isCleared || isEditingFitToFly) && (
              <form onSubmit={handleFitToFlySubmit} className="space-y-3 text-sm">
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-surface-600">
                    {t('caseWorkspace.clearanceDecision')}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isClosed || savingFitToFly}
                      onClick={() => setIsCleared(true)}
                      className={`min-h-11 px-3 py-2 rounded-md border text-sm font-medium transition-colors ${
                        isCleared
                          ? 'bg-success-50 border-success-300 text-success-800'
                          : 'bg-white border-surface-200 text-surface-600 hover:bg-surface-50'
                      }`}
                    >
                      {t('caseWorkspace.clearedToFlyBtn')}
                    </button>
                    <button
                      type="button"
                      disabled={isClosed || savingFitToFly}
                      onClick={() => setIsCleared(false)}
                      className={`min-h-11 px-3 py-2 rounded-md border text-sm font-medium transition-colors ${
                        !isCleared
                          ? 'bg-warning-50 border-warning-300 text-warning-800'
                          : 'bg-white border-surface-200 text-surface-600 hover:bg-surface-50'
                      }`}
                    >
                      {t('caseWorkspace.holdReEvalBtn')}
                    </button>
                  </div>
                </div>

                {/* 5-Point IATA Physiological Flight-Safety Checklist */}
                <div className="pt-3 border-t border-surface-200 space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                    {t('caseWorkspace.iataChecklistTitle')}
                  </p>
                  <div className="space-y-1.5">
                    {IATA_CHECKLIST_KEYS.map((key) => (
                      <label
                        key={key}
                        className="flex items-start gap-2.5 min-h-11 py-2 cursor-pointer text-surface-700 leading-relaxed"
                      >
                        <input
                          type="checkbox"
                          disabled={isClosed || savingFitToFly}
                          checked={checklist[key]}
                          onChange={(e) =>
                            setChecklist((prev) => ({
                              ...prev,
                              [key]: e.target.checked,
                            }))
                          }
                          className="mt-1 h-4 w-4 rounded border-surface-400 text-primary-600 focus:ring-primary-600 shrink-0"
                        />
                        <span>{t(`caseWorkspace.iataChecklist.${key}`)}</span>
                      </label>
                    ))}
                  </div>
                  {isCleared && !validateFitToFlySafetyChecklist(true, checklist).ok && (
                    <p className="text-warning-800 bg-warning-50 border border-warning-200 rounded-md p-2.5 text-sm font-medium">
                      {t('caseWorkspace.iataChecklistWarning')}
                    </p>
                  )}
                </div>

                <Select
                  label={t('caseWorkspace.airlineSsrField')}
                  value={ssrCode}
                  onChange={setSsrCode}
                  options={ssrCodeOptions}
                  disabled={isClosed || savingFitToFly}
                />

                <label className="flex items-center gap-2.5 min-h-11 py-2 border-t border-surface-200 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={isClosed || savingFitToFly}
                    checked={requiresMedif}
                    onChange={(e) => setRequiresMedif(e.target.checked)}
                    className="h-4 w-4 rounded border-surface-400 text-primary-600 focus:ring-primary-600 shrink-0"
                  />
                  <span className="font-medium text-surface-800">
                    {t('caseWorkspace.medifCheckbox')}
                  </span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="ftf-flight-no" className="block text-xs font-semibold text-surface-600">
                      {t('caseWorkspace.returnFlightField')}
                    </label>
                    <input
                      id="ftf-flight-no"
                      type="text"
                      disabled={isClosed || savingFitToFly}
                      value={flightNumber}
                      onChange={(e) => setFlightNumber(e.target.value)}
                      placeholder={t('caseWorkspace.returnFlightPlaceholder')}
                      className="w-full min-h-11 px-3 py-2 rounded-md border border-surface-400 bg-white text-sm text-surface-900 focus:border-primary-600 focus:outline-none disabled:bg-surface-100"
                    />
                  </div>
                  <DatePicker
                    label={t('caseWorkspace.departureDateField')}
                    disabled={isClosed || savingFitToFly}
                    value={departureDate}
                    onChange={(val) => setDepartureDate(val)}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="ftf-restrictions" className="block text-xs font-semibold text-surface-600">
                    {t('caseWorkspace.restrictionsField')}
                  </label>
                  <textarea
                    id="ftf-restrictions"
                    rows={3}
                    disabled={isClosed || savingFitToFly}
                    value={restrictions}
                    onChange={(e) => setRestrictions(e.target.value)}
                    placeholder={t('caseWorkspace.restrictionsPlaceholder')}
                    className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm text-surface-900 leading-relaxed focus:border-primary-600 focus:outline-none disabled:bg-surface-100"
                  />
                </div>

                <DatePicker
                  label={t('caseWorkspace.reEvalDateField')}
                  disabled={isClosed || savingFitToFly}
                  value={reEvalDate}
                  onChange={(val) => setReEvalDate(val)}
                />

                <div className="space-y-1">
                  <label htmlFor="ftf-cert-file" className="block text-xs font-semibold text-surface-600">
                    {t('caseWorkspace.attachmentField')}
                  </label>
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      id="ftf-cert-file"
                      ref={fitToFlyFileInputRef}
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      disabled={isClosed || savingFitToFly}
                      onChange={(e) => setFitToFlyFile(e.target.files?.[0] || null)}
                      className="block w-full text-sm text-surface-600 file:me-3 file:py-2.5 file:px-3 file:rounded-md file:border file:border-surface-400 file:text-xs file:font-medium file:bg-white file:text-surface-700 hover:file:bg-surface-50"
                    />
                    {fitToFlyFile && (
                      <button
                        type="button"
                        onClick={() => {
                          setFitToFlyFile(null);
                          if (fitToFlyFileInputRef.current) fitToFlyFileInputRef.current.value = '';
                        }}
                        className="min-h-11 inline-flex items-center gap-1 text-xs font-medium text-surface-600 hover:text-danger-700"
                      >
                        <X className="w-3.5 h-3.5" /> {t('caseWorkspace.clearFile')}
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-surface-500 flex items-center gap-1">
                    <Upload className="w-3 h-3 shrink-0" />
                    {t('caseWorkspace.autoGenerateHint')}
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  {fitToFly?.isCleared && isEditingFitToFly && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={savingFitToFly}
                      onClick={() => {
                        syncFitToFlyForm(fitToFly, travelLogistics);
                        setFitToFlyFile(null);
                        if (fitToFlyFileInputRef.current) fitToFlyFileInputRef.current.value = '';
                        setIsEditingFitToFly(false);
                      }}
                    >
                      {tCommon('actions.cancel')}
                    </Button>
                  )}
                  <Button
                    type="submit"
                    fullWidth={!(fitToFly?.isCleared && isEditingFitToFly)}
                    className={fitToFly?.isCleared && isEditingFitToFly ? 'flex-1' : ''}
                    size="sm"
                    isLoading={savingFitToFly}
                    disabled={isClosed || (isCleared && !validateFitToFlySafetyChecklist(true, checklist).ok)}
                  >
                    {isCleared
                      ? t('caseWorkspace.certifyPdfBtn')
                      : t('caseWorkspace.saveHoldBtn')}
                  </Button>
                </div>
              </form>
            )}
          </Card>

          {/* Case Documents & Clinical Certificates */}
          <CaseDocumentsManagerPanel
            key={caseId}
            caseId={caseId}
            canVerify={false}
            issueCategories={doctorIssueCategories}
            onDocumentIssued={() => void loadCaseWorkspace({ silent: true })}
          />
        </div>
      </div>

      {(() => {
        const confirmStep = confirmStepId
          ? caseData.clinicalSteps.find((s) => s.id === confirmStepId)
          : null;
        const confirmDraft = confirmStep ? stepDrafts[confirmStep.id] : null;
        const confirmDecisionOption = confirmDraft?.decisionBranch
          ? DECISION_BRANCH_VALUES.find((b) => b.value === confirmDraft.decisionBranch)
          : null;

        return (
          <ConfirmDialog
            open={Boolean(confirmStep && confirmDraft)}
            onCancel={() => setConfirmStepId(null)}
            onConfirm={() => {
              if (confirmStep) {
                void handleSaveMilestone(confirmStep.id);
              }
            }}
            title={t('caseWorkspace.saveMilestone')}
            message={t('caseWorkspace.milestonesSubtitle')}
            details={
              confirmStep && confirmDraft
                ? ([
                    {
                      label: t('caseWorkspace.detailPatientCase'),
                      value: `${caseData.patient.user.fullName} · ${caseData.id}`,
                    },
                    {
                      label: tClinical('pathwayBuilder.milestoneTitleLabel'),
                      value: confirmStep.title,
                    },
                    {
                      label: t('caseWorkspace.milestoneStatusLabel'),
                      value:
                        confirmDraft.status === confirmStep.status
                          ? localizeEnumLabel(confirmDraft.status, tEnums, 'status')
                          : `${localizeEnumLabel(confirmStep.status, tEnums, 'status')} → ${localizeEnumLabel(
                              confirmDraft.status,
                              tEnums,
                              'status'
                            )}`,
                    },
                    ...(confirmDecisionOption
                      ? [
                          {
                            label: t('caseWorkspace.decisionBranchLabel'),
                            value: t(
                              `caseWorkspace.decisionBranches.${confirmDecisionOption.key}`
                            ),
                          },
                        ]
                      : []),
                  ] satisfies ConfirmDialogDetail[])
                : undefined
            }
            confirmLabel={t('caseWorkspace.saveMilestone')}
            variant="primary"
            loading={Boolean(confirmStep && savingStepId === confirmStep.id)}
          />
        );
      })()}

      <ConfirmDialog
        open={confirmPublishOpen}
        onCancel={() => setConfirmPublishOpen(false)}
        onConfirm={() => void handleConfirmPublishTreatmentPlan()}
        title={
          treatmentPlan?.publishedAt
            ? t('caseWorkspace.confirmPublishTitleEdit')
            : t('caseWorkspace.confirmPublishTitleNew')
        }
        message={
          treatmentPlan?.consentAcceptedAt
            ? t('caseWorkspace.confirmPublishMsgReset')
            : t('caseWorkspace.confirmPublishMsgNew')
        }
        confirmLabel={
          treatmentPlan?.publishedAt
            ? t('caseWorkspace.confirmPublishBtnEdit')
            : t('caseWorkspace.confirmPublishBtnNew')
        }
        variant={treatmentPlan?.consentAcceptedAt ? 'warning' : 'primary'}
        loading={savingPlan}
      />

      <ConfirmDialog
        open={confirmFitToFlyOpen}
        onCancel={() => setConfirmFitToFlyOpen(false)}
        onConfirm={() => void handleConfirmFitToFly()}
        title={
          isCleared
            ? t('caseWorkspace.confirmFtfTitleClear')
            : t('caseWorkspace.confirmFtfTitleHold')
        }
        message={
          isCleared
            ? t('caseWorkspace.confirmFtfMsgClear')
            : t('caseWorkspace.confirmFtfMsgHold')
        }
        details={([
          {
            label: t('caseWorkspace.detailPatientCase'),
            value: `${caseData.patient.user.fullName} · ${caseData.id}`,
          },
          {
            label: t('caseWorkspace.detailDecision'),
            value: isCleared
              ? t('caseWorkspace.detailClearedValue')
              : t('caseWorkspace.detailHoldValue'),
          },
          ...(departureDate.trim()
            ? [
                {
                  label: t('caseWorkspace.detailEarliestFlight'),
                  value: flightNumber.trim()
                    ? `${formatLocalizedDate(departureDate.trim(), locale, 'short')} (${flightNumber.trim()})`
                    : formatLocalizedDate(departureDate.trim(), locale, 'short'),
                },
              ]
            : flightNumber.trim()
            ? [{ label: t('caseWorkspace.detailReturnFlight'), value: flightNumber.trim() }]
            : []),
          ...(reEvalDate.trim()
            ? [
                {
                  label: t('caseWorkspace.detailReEvalDate'),
                  value: formatLocalizedDate(reEvalDate.trim(), locale, 'short'),
                },
              ]
            : []),
          ...(restrictions.trim()
            ? [{ label: t('caseWorkspace.detailCabinNotes'), value: restrictions.trim() }]
            : []),
          ...(ssrCode !== 'NONE' || requiresMedif
            ? [
                {
                  label: t('caseWorkspace.detailAirlineSsr'),
                  value: `${
                    ssrCodeOptions.find((opt) => opt.value === ssrCode)?.label ||
                    ssrCode
                  }${requiresMedif ? ` · ${t('caseWorkspace.detailMedifSuffix')}` : ''}`,
                },
              ]
            : []),
        ] satisfies ConfirmDialogDetail[])}
        confirmLabel={
          isCleared
            ? t('caseWorkspace.confirmFtfBtnClear')
            : t('caseWorkspace.confirmFtfBtnHold')
        }
        variant={isCleared ? 'warning' : 'danger'}
        loading={savingFitToFly}
      />
    </div>
  );
}
