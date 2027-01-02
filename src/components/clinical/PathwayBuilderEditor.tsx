'use client';

/**
 * Afzal Healthcare — Shared Configurable Patient Clinical Pathway & Action Orchestration Builder
 * Admins & Managers can apply 7-stage specialty presets (Cardiology, Oncology, Orthopedics)
 * or configure custom stages, action buttons, and responsible roles.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { translateApiError } from '@/lib/i18n/format';
import {
  Plus,
  Trash2,
  Save,
  ArrowLeft,
  MoveUp,
  MoveDown,
  ChevronDown,
  ChevronRight,
  Layers,
  Pencil,
  Check,
} from 'lucide-react';

interface ClinicalStepConfig {
  id?: string;
  stageName: string;
  stageOrder: number;
  stepOrder: number;
  title: string;
  category: string;
  status: string;
  decisionBranch?: string | null;
  doctorNotes?: string | null;
  actionType?: string | null;
  requiredRole?: string | null;
  actionUrl?: string | null;
}

interface CaseDetails {
  id: string;
  status: string;
  patient: {
    user: {
      fullName: string;
      email: string;
    };
  };
  clinicalSteps: ClinicalStepConfig[];
}

interface StageGroup {
  stageName: string;
  stageOrder: number;
  steps: ClinicalStepConfig[];
}

interface PathwayTemplate {
  id?: string;
  specialtyName: string;
  description?: string;
  steps?: ClinicalStepConfig[];
}

interface PathwayBuilderEditorProps {
  caseId: string;
  backHref: string;
  backLabel: string;
  embedded?: boolean;
  role?: 'ADMIN' | 'MANAGER';
}

const CATEGORY_VALUES = ['PRE_OP', 'TREATMENT', 'POST_OP', 'DISCHARGE', 'REHAB'] as const;

const DECISION_BRANCH_PAIRS = [
  { value: '', key: 'NONE' },
  { value: 'APPROVED_FOR_SURGERY', key: 'APPROVED_FOR_SURGERY' },
  { value: 'FIT_FOR_ANESTHESIA', key: 'FIT_FOR_ANESTHESIA' },
  { value: 'UNCOMPLICATED_PROCEDURE', key: 'UNCOMPLICATED_PROCEDURE' },
  { value: 'STABLE_STEARN_HEMODYNAMICS', key: 'STABLE_STEARN_HEMODYNAMICS' },
  { value: 'NORMAL_RECOVERY_TRACK', key: 'NORMAL_RECOVERY_TRACK' },
  { value: 'FIT_TO_FLY_GRANTED', key: 'FIT_TO_FLY_GRANTED' },
] as const;

const ACTION_TYPE_PAIRS = [
  { value: '', key: 'NONE' },
  { value: 'ISSUE_VIL', key: 'ISSUE_VIL' },
  { value: 'SIGN_FIT_TO_FLY', key: 'SIGN_FIT_TO_FLY' },
  { value: 'ISSUE_PROFORMA', key: 'ISSUE_PROFORMA' },
  { value: 'APPROVE_QUOTE', key: 'APPROVE_QUOTE' },
  { value: 'THOTA_CLEARANCE', key: 'THOTA_CLEARANCE' },
  { value: 'UPLOAD_DOCS', key: 'UPLOAD_DOCS' },
  { value: 'RECORD_FORM_C', key: 'RECORD_FORM_C' },
  { value: 'SIGN_PAC', key: 'SIGN_PAC' },
  { value: 'OPERATIVE_SUMMARY', key: 'OPERATIVE_SUMMARY' },
  { value: 'VOTE_MDT', key: 'VOTE_MDT' },
  { value: 'RESERVE_BED', key: 'RESERVE_BED' },
  { value: 'ARRANGE_LOGISTICS', key: 'ARRANGE_LOGISTICS' },
  { value: 'HEMODYNAMICS_CLEARANCE', key: 'HEMODYNAMICS_CLEARANCE' },
  { value: 'DISCHARGE_SUMMARY', key: 'DISCHARGE_SUMMARY' },
  { value: 'SETTLE_BILL', key: 'SETTLE_BILL' },
  { value: 'SCHEDULE_TELE_REHAB', key: 'SCHEDULE_TELE_REHAB' },
] as const;

const ACTION_TYPE_FALLBACK_LABELS: Partial<Record<string, string>> = {
  APPROVE_QUOTE: 'Approve Quote & Treatment Plan',
  THOTA_CLEARANCE: 'THOTA Authorization Clearance',
};

const ROLE_OPTION_PAIRS = [
  { value: '', key: 'ANY' },
  { value: 'PATIENT', key: 'PATIENT' },
  { value: 'MANAGER', key: 'MANAGER' },
  { value: 'DOCTOR', key: 'DOCTOR' },
  { value: 'ADMIN', key: 'ADMIN' },
] as const;

const STEP_STATUS_VALUES = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'ACTION_REQUIRED'] as const;

const INITIAL_DEFAULT_STAGES: StageGroup[] = [
  {
    stageName: 'Stage 1: Pre-Procedure Triage & Medical Clearance',
    stageOrder: 1,
    steps: [
      {
        stageName: 'Stage 1: Pre-Procedure Triage & Medical Clearance',
        stageOrder: 1,
        stepOrder: 1,
        title: 'Inquiry & Initial Medical File Review',
        category: 'PRE_OP',
        status: 'IN_PROGRESS',
        doctorNotes: '',
        actionType: 'UPLOAD_DOCS',
        requiredRole: 'PATIENT',
      },
      {
        stageName: 'Stage 1: Pre-Procedure Triage & Medical Clearance',
        stageOrder: 1,
        stepOrder: 2,
        title: 'Multi-Disciplinary Team (MDT) Board Clearance',
        category: 'PRE_OP',
        status: 'PENDING',
        decisionBranch: '',
        doctorNotes: '',
        actionType: 'VOTE_MDT',
        requiredRole: 'DOCTOR',
      },
    ],
  },
];

function groupStepsIntoStages(steps: ClinicalStepConfig[]): StageGroup[] {
  const map = new Map<string, StageGroup>();
  steps.forEach((s) => {
    const sName = s.stageName || 'Stage 1: Pre-Procedure Triage';
    const sOrder = s.stageOrder || 1;
    if (!map.has(sName)) {
      map.set(sName, { stageName: sName, stageOrder: sOrder, steps: [] });
    }
    map.get(sName)!.steps.push({ ...s });
  });
  return Array.from(map.values()).sort((a, b) => a.stageOrder - b.stageOrder);
}

function serializeStages(stages: StageGroup[]): string {
  return JSON.stringify(
    stages.map((stage, sIdx) => ({
      stageName: stage.stageName,
      stageOrder: sIdx + 1,
      steps: stage.steps.map((step, stIdx) => ({
        stageName: stage.stageName,
        stageOrder: sIdx + 1,
        stepOrder: stIdx + 1,
        title: step.title,
        category: step.category,
        status: step.status,
        decisionBranch: step.decisionBranch || '',
        doctorNotes: step.doctorNotes || '',
        actionType: step.actionType || '',
        requiredRole: step.requiredRole || '',
        actionUrl: step.actionUrl || '',
      })),
    }))
  );
}

type PendingPathwayConfirm =
  | { kind: 'APPLY_PRESET'; template: PathwayTemplate; grouped: StageGroup[] }
  | { kind: 'REMOVE_STAGE'; stageIdx: number; stageName: string; stepCount: number }
  | { kind: 'REMOVE_STEP'; stageIdx: number; stepIdx: number; stageName: string; stepTitle: string }
  | { kind: 'SAVE_PATHWAY'; totalStages: number; totalMilestones: number };

export function PathwayBuilderEditor({
  caseId,
  backHref,
  backLabel,
  embedded = false,
  role = 'MANAGER',
}: PathwayBuilderEditorProps) {
  const t = useTranslations('clinical.pathwayBuilder');
  const tErrors = useTranslations('errors');
  const tRef = useRef(t);
  const tErrorsRef = useRef(tErrors);
  useEffect(() => {
    tRef.current = t;
    tErrorsRef.current = tErrors;
  }, [t, tErrors]);

  const [caseDetails, setCaseDetails] = useState<CaseDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadErrorState, setLoadErrorState] = useState<{ raw?: unknown } | null>(null);
  const [presetTemplates, setPresetTemplates] = useState<PathwayTemplate[]>([]);
  const [savedSnapshotJson, setSavedSnapshotJson] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingPathwayConfirm | null>(null);

  const [stages, setStages] = useState<StageGroup[]>(INITIAL_DEFAULT_STAGES);
  const [showPresetsPanel, setShowPresetsPanel] = useState(false);
  const [expandedStages, setExpandedStages] = useState<Record<number, boolean>>({ 0: true });
  const [editingStepKey, setEditingStepKey] = useState<string | null>(null);

  const isDirty = useMemo(
    () => savedSnapshotJson !== null && serializeStages(stages) !== savedSnapshotJson,
    [stages, savedSnapshotJson]
  );

  useUnsavedChangesGuard(isDirty, t('unsavedGuard'));

  const fetchPresetTemplates = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/pathway-templates');
      const data = await res.json();
      if (data.success && data.data?.templates) {
        setPresetTemplates(data.data.templates);
      }
    } catch (err) {
      console.error('Failed to fetch pathway templates', err);
    }
  }, []);

  const fetchCasePathway = useCallback(async () => {
    try {
      setLoadErrorState(null);
      const res = await fetch(`/api/v1/cases/${caseId}/pathway`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        setLoadErrorState({ raw: data });
        toast.error(
          translateApiError(data, tErrorsRef.current, tRef.current('toasts.loadFailed')),
          tRef.current('toasts.loadErrorTitle')
        );
        return;
      }

      if (data.data?.case) {
        setCaseDetails(data.data.case);
        const steps: ClinicalStepConfig[] = data.data.case.clinicalSteps || [];

        if (steps.length > 0) {
          const grouped = groupStepsIntoStages(steps);
          setStages(grouped);
          setSavedSnapshotJson(serializeStages(grouped));
          const nextExpanded: Record<number, boolean> = {};
          grouped.forEach((st, idx) => {
            if (st.steps.some((s) => s.status === 'IN_PROGRESS' || s.status === 'ACTION_REQUIRED')) {
              nextExpanded[idx] = true;
            }
          });
          if (Object.keys(nextExpanded).length === 0) {
            nextExpanded[0] = true;
          }
          setExpandedStages(nextExpanded);
        } else {
          setSavedSnapshotJson(serializeStages(INITIAL_DEFAULT_STAGES));
          setShowPresetsPanel(true);
        }
      }
    } catch (err) {
      console.error('Failed to load pathway builder', err);
      setLoadErrorState({ raw: err });
      toast.error(
        translateApiError(err, tErrorsRef.current, tRef.current('toasts.loadFailed')),
        tRef.current('toasts.loadErrorTitle')
      );
    } finally {
      setIsLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchCasePathway();
      void fetchPresetTemplates();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchCasePathway, fetchPresetTemplates]);

  const applyPresetTemplate = (template: PathwayTemplate) => {
    const grouped = groupStepsIntoStages(template.steps || []);
    setPendingConfirm({ kind: 'APPLY_PRESET', template, grouped });
  };

  const executeApplyPresetTemplate = (template: PathwayTemplate, grouped: StageGroup[]) => {
    const presetSteps: ClinicalStepConfig[] = template.steps || [];
    setStages(grouped);
    setExpandedStages({ 0: true });
    setEditingStepKey(null);
    setShowPresetsPanel(false);
    setPendingConfirm(null);
    toast.success(
      t('toasts.presetApplied', {
        name: template.specialtyName,
        stages: grouped.length,
        milestones: presetSteps.length,
      }),
      t('toasts.presetAppliedTitle')
    );
  };

  const addCustomStage = (
    customTitle?: string,
    customCategory: string = 'PRE_OP',
    customNotes?: string
  ) => {
    const nextIdx = stages.length;
    const nextOrder = stages.length + 1;
    const newStageName = customTitle
      ? t('titledStageName', { order: nextOrder, title: customTitle })
      : t('customStageName', { order: nextOrder });
    setStages([
      ...stages,
      {
        stageName: newStageName,
        stageOrder: nextOrder,
        steps: [
          {
            stageName: newStageName,
            stageOrder: nextOrder,
            stepOrder: 1,
            title: customTitle
              ? t('evalMilestone', { title: customTitle })
              : t('initialEvalMilestone'),
            category: customCategory,
            status: 'PENDING',
            doctorNotes: customNotes || t('defaultStageNote'),
            requiredRole: '',
          },
        ],
      },
    ]);
    setExpandedStages((prev) => ({ ...prev, [nextIdx]: true }));
    setEditingStepKey(`${nextIdx}-0`);
    toast.info(t('toasts.stageAdded', { name: newStageName }), t('toasts.stageAddedTitle'));
  };

  const moveStageUp = (stageIdx: number) => {
    if (stageIdx === 0) return;
    const updated = stages.map((st) => ({
      ...st,
      steps: st.steps.map((step) => ({ ...step })),
    }));
    const temp = updated[stageIdx];
    updated[stageIdx] = updated[stageIdx - 1];
    updated[stageIdx - 1] = temp;
    updated.forEach((st, idx) => {
      st.stageOrder = idx + 1;
      st.steps.forEach((step) => {
        step.stageOrder = idx + 1;
      });
    });
    setStages(updated);
  };

  const moveStageDown = (stageIdx: number) => {
    if (stageIdx === stages.length - 1) return;
    const updated = stages.map((st) => ({
      ...st,
      steps: st.steps.map((step) => ({ ...step })),
    }));
    const temp = updated[stageIdx];
    updated[stageIdx] = updated[stageIdx + 1];
    updated[stageIdx + 1] = temp;
    updated.forEach((st, idx) => {
      st.stageOrder = idx + 1;
      st.steps.forEach((step) => {
        step.stageOrder = idx + 1;
      });
    });
    setStages(updated);
  };

  const addSubStepToStage = (stageIdx: number) => {
    const nextStepIdx = stages[stageIdx]?.steps.length ?? 0;
    setStages((prev) =>
      prev.map((stage, idx) => {
        if (idx !== stageIdx) return stage;
        const nextStepOrder = stage.steps.length + 1;
        return {
          ...stage,
          steps: [
            ...stage.steps,
            {
              stageName: stage.stageName,
              stageOrder: stage.stageOrder,
              stepOrder: nextStepOrder,
              title: t('subStepDefaultTitle', {
                stageOrder: stage.stageOrder,
                stepOrder: nextStepOrder,
              }),
              category: 'PRE_OP',
              status: 'PENDING',
              doctorNotes: '',
              requiredRole: '',
            },
          ],
        };
      })
    );
    setExpandedStages((prev) => ({ ...prev, [stageIdx]: true }));
    setEditingStepKey(`${stageIdx}-${nextStepIdx}`);
  };

  const updateStageName = (stageIdx: number, newName: string) => {
    setStages((prev) =>
      prev.map((stage, idx) =>
        idx === stageIdx
          ? {
              ...stage,
              stageName: newName,
              steps: stage.steps.map((s) => ({ ...s, stageName: newName })),
            }
          : stage
      )
    );
  };

  const removeStage = (stageIdx: number) => {
    if (stages.length === 1) {
      toast.error(t('toasts.minStageError'), t('toasts.actionBlockedTitle'));
      return;
    }
    const target = stages[stageIdx];
    setPendingConfirm({
      kind: 'REMOVE_STAGE',
      stageIdx,
      stageName: target.stageName,
      stepCount: target.steps.length,
    });
  };

  const executeRemoveStage = (stageIdx: number) => {
    setStages((prev) => {
      if (prev.length <= 1) return prev;
      return prev
        .filter((_, idx) => idx !== stageIdx)
        .map((st, idx) => ({
          ...st,
          stageOrder: idx + 1,
          steps: st.steps.map((s) => ({ ...s, stageOrder: idx + 1 })),
        }));
    });
    setPendingConfirm(null);
  };

  const updateSubStep = <K extends keyof ClinicalStepConfig>(
    stageIdx: number,
    stepIdx: number,
    field: K,
    value: ClinicalStepConfig[K]
  ) => {
    setStages((prev) =>
      prev.map((stage, sIdx) =>
        sIdx === stageIdx
          ? {
              ...stage,
              steps: stage.steps.map((step, stIdx) =>
                stIdx === stepIdx ? { ...step, [field]: value } : step
              ),
            }
          : stage
      )
    );
  };

  const removeSubStep = (stageIdx: number, stepIdx: number) => {
    const targetStage = stages[stageIdx];
    if (targetStage.steps.length === 1) {
      toast.error(t('toasts.minStepError'), t('toasts.actionBlockedTitle'));
      return;
    }
    const targetStep = targetStage.steps[stepIdx];
    setPendingConfirm({
      kind: 'REMOVE_STEP',
      stageIdx,
      stepIdx,
      stageName: targetStage.stageName,
      stepTitle: targetStep.title,
    });
  };

  const executeRemoveSubStep = (stageIdx: number, stepIdx: number) => {
    setStages((prev) =>
      prev.map((stage, sIdx) => {
        if (sIdx !== stageIdx || stage.steps.length <= 1) return stage;
        return {
          ...stage,
          steps: stage.steps
            .filter((_, idx) => idx !== stepIdx)
            .map((step, idx) => ({ ...step, stepOrder: idx + 1 })),
        };
      })
    );
    setPendingConfirm(null);
  };

  const executeSavePathway = async () => {
    setIsSaving(true);
    try {
      const allSteps: ClinicalStepConfig[] = [];
      stages.forEach((stage, sIdx) => {
        stage.steps.forEach((step, stIdx) => {
          allSteps.push({
            ...step,
            stageName: stage.stageName,
            stageOrder: sIdx + 1,
            stepOrder: stIdx + 1,
            requiredRole: step.requiredRole || null,
            actionType: step.actionType || null,
            decisionBranch: step.decisionBranch || null,
            actionUrl: step.actionUrl || null,
          });
        });
      });

      const res = await fetch(`/api/v1/cases/${caseId}/pathway`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ steps: allSteps }),
      });

      const data = await res.json();
      if (data.success) {
        setEditingStepKey(null);
        toast.success(
          t('toasts.saved', { milestones: allSteps.length, stages: stages.length }),
          t('toasts.savedTitle')
        );
        await fetchCasePathway();
      } else {
        toast.error(
          translateApiError(data, tErrors, t('toasts.saveFailed')),
          t('toasts.saveErrorTitle')
        );
      }
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('toasts.saveNetError')),
        t('toasts.connectionErrorTitle')
      );
    } finally {
      setIsSaving(false);
      setPendingConfirm(null);
    }
  };

  const handleSavePathway = () => {
    const totalMilestones = stages.reduce((sum, st) => sum + st.steps.length, 0);
    setPendingConfirm({
      kind: 'SAVE_PATHWAY',
      totalStages: stages.length,
      totalMilestones,
    });
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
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

  if (loadErrorState && !caseDetails) {
    return (
      <div className="space-y-4">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-surface-500 hover:text-surface-900"
        >
          <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" /> {backLabel}
        </Link>
        <Card className="p-6 border-danger-200 bg-danger-50 text-center space-y-1.5">
          <h2 className="text-lg font-semibold tracking-[-0.015em] text-danger-900">{t('unableTitle')}</h2>
          <p className="text-xs text-danger-700">
            {translateApiError(loadErrorState.raw, tErrors, t('toasts.loadFailed'))}
          </p>
        </Card>
      </div>
    );
  }

  const isClosed = caseDetails?.status === 'CLOSED';

  return (
    <div className="space-y-6">
      {embedded ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-surface-200">
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
              {t('embeddedTitle')}
            </h2>
            <p className="text-[13px] font-normal text-surface-500 mt-0.5">
              {t('embeddedSubtitle')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              onClick={() => setShowPresetsPanel((prev) => !prev)}
              variant="secondary"
              size="sm"
              disabled={isClosed}
            >
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>{showPresetsPanel ? t('hideTemplatesBtn') : t('toggleTemplatesBtn')}</span>
            </Button>
            <Button
              onClick={() => addCustomStage()}
              variant="secondary"
              size="sm"
              disabled={isClosed}
            >
              <Plus className="w-4 h-4" /> {t('addCustomStage')}
            </Button>
            <Button
              onClick={handleSavePathway}
              size="sm"
              isLoading={isSaving}
              disabled={isSaving || isClosed}
            >
              {!isSaving && <Save className="w-4 h-4" />}
              <span>{isSaving ? t('savingPathway') : t('savePathway')}</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
          <div>
            <Link
              href={backHref}
              className="min-h-11 inline-flex items-center gap-1.5 text-xs font-medium text-surface-500 hover:text-surface-900 mb-1 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" /> {backLabel}
            </Link>
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">
              {t('pageTitle')}
            </h1>
            <p className="text-xs sm:text-sm text-surface-500 mt-1">
              {t('patientLabel')}{' '}
              <span className="font-medium text-surface-900">{caseDetails?.patient?.user?.fullName}</span> (
              {caseDetails?.patient?.user?.email})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              onClick={() => setShowPresetsPanel((prev) => !prev)}
              variant="secondary"
              size="sm"
              disabled={isClosed}
            >
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>{showPresetsPanel ? t('hideTemplatesBtn') : t('toggleTemplatesBtn')}</span>
            </Button>
            <Button
              onClick={() => addCustomStage()}
              variant="secondary"
              size="sm"
              disabled={isClosed}
            >
              <Plus className="w-4 h-4" /> {t('addCustomStage')}
            </Button>
            <Button
              onClick={handleSavePathway}
              size="sm"
              isLoading={isSaving}
              disabled={isSaving || isClosed}
            >
              {!isSaving && <Save className="w-4 h-4" />}
              <span>{isSaving ? t('savingPathway') : t('savePathway')}</span>
            </Button>
          </div>
        </div>
      )}

      {isClosed && (
        <Card className="p-4 border-warning-200 bg-warning-50 text-xs font-medium text-warning-900">
          {t('closedBanner')}
        </Card>
      )}

      {showPresetsPanel && (
        <Card className="p-5 bg-surface-50 border-surface-200 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
              {t('presetsTitle')}
            </h2>
            <span className="text-xs font-medium text-surface-500">
              {t('presetsScope')}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {presetTemplates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                disabled={isClosed}
                onClick={() => applyPresetTemplate(tpl)}
                className="p-3.5 rounded-md bg-white border border-surface-200 hover:border-primary-400 text-start transition-colors shadow-2xs space-y-1 disabled:opacity-50"
              >
                <h3 className="text-xs font-semibold text-surface-900">{tpl.specialtyName}</h3>
                <p className="text-xs text-surface-500 line-clamp-2 leading-relaxed">
                  {tpl.description}
                </p>
              </button>
            ))}
          </div>

          <div className="pt-3 border-t border-surface-200 flex items-center gap-2 flex-wrap">
            <span className="text-xs font-medium text-surface-600">
              {t('quickAddLabel')}
            </span>
            <button
              type="button"
              disabled={isClosed}
              onClick={() =>
                addCustomStage(
                  t('quickAdd.complicationTitle'),
                  'PRE_OP',
                  t('quickAdd.complicationNotes')
                )
              }
              className="min-h-11 px-3 py-1.5 bg-white hover:bg-surface-100 text-surface-700 rounded-md text-xs font-medium transition-colors border border-surface-400 disabled:opacity-50"
            >
              {t('quickAdd.complicationBtn')}
            </button>
            <button
              type="button"
              disabled={isClosed}
              onClick={() =>
                addCustomStage(
                  t('quickAdd.chemoTitle'),
                  'TREATMENT',
                  t('quickAdd.chemoNotes')
                )
              }
              className="min-h-11 px-3 py-1.5 bg-white hover:bg-surface-100 text-surface-700 rounded-md text-xs font-medium transition-colors border border-surface-400 disabled:opacity-50"
            >
              {t('quickAdd.chemoBtn')}
            </button>
            <button
              type="button"
              disabled={isClosed}
              onClick={() =>
                addCustomStage(
                  t('quickAdd.revisionTitle'),
                  'TREATMENT',
                  t('quickAdd.revisionNotes')
                )
              }
              className="min-h-11 px-3 py-1.5 bg-white hover:bg-surface-100 text-surface-700 rounded-md text-xs font-medium transition-colors border border-surface-400 disabled:opacity-50"
            >
              {t('quickAdd.revisionBtn')}
            </button>
            <button
              type="button"
              disabled={isClosed}
              onClick={() =>
                addCustomStage(
                  t('quickAdd.icuTitle'),
                  'POST_OP',
                  t('quickAdd.icuNotes')
                )
              }
              className="min-h-11 px-3 py-1.5 bg-white hover:bg-surface-100 text-surface-700 rounded-md text-xs font-medium transition-colors border border-surface-400 disabled:opacity-50"
            >
              {t('quickAdd.icuBtn')}
            </button>
          </div>
        </Card>
      )}

      <div className="space-y-4">
        {stages.map((stage, stageIdx) => {
          const isExpanded = Boolean(expandedStages[stageIdx]);
          const completedCount = stage.steps.filter((s) => s.status === 'COMPLETED').length;
          const hasActiveStep = stage.steps.some(
            (s) => s.status === 'IN_PROGRESS' || s.status === 'ACTION_REQUIRED'
          );
          const stageHasLockedCompletedStep =
            role !== 'ADMIN' &&
            stage.steps.some(
              (s) =>
                (s.requiredRole === 'DOCTOR' || s.requiredRole === 'ADMIN') &&
                s.status === 'COMPLETED'
            );
          return (
          <Card key={stageIdx} className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <button
                type="button"
                aria-expanded={isExpanded}
                aria-label={t('expandStageAria', { order: stageIdx + 1 })}
                onClick={() =>
                  setExpandedStages((prev) => ({ ...prev, [stageIdx]: !prev[stageIdx] }))
                }
                className="flex items-center gap-3 flex-1 min-h-11 text-start group"
              >
                <span
                  className={`w-7 h-7 rounded-md font-semibold text-xs tabular-nums flex items-center justify-center shrink-0 border ${
                    completedCount === stage.steps.length && stage.steps.length > 0
                      ? 'bg-success-50 text-success-700 border-success-200'
                      : hasActiveStep
                      ? 'bg-primary-50 text-primary-700 border-primary-200'
                      : 'bg-surface-100 text-surface-700 border-surface-200'
                  }`}
                >
                  {stageIdx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <span className="text-sm font-semibold text-surface-900 group-hover:text-primary-700 transition-colors block truncate">
                    {stage.stageName || t('stageFallback', { order: stageIdx + 1 })}
                  </span>
                  <span className="text-xs text-surface-500 tabular-nums">
                    {t('completedProgress', {
                      completed: completedCount,
                      total: stage.steps.length,
                    })}
                  </span>
                </div>
                {isExpanded ? (
                  <ChevronDown className="w-4 h-4 text-surface-400 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-surface-400 shrink-0 rtl-flip" aria-hidden="true" />
                )}
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => moveStageUp(stageIdx)}
                  disabled={stageIdx === 0 || isClosed}
                  className="inline-flex items-center justify-center w-11 h-11 text-surface-500 hover:text-surface-900 hover:bg-surface-100 rounded-md disabled:opacity-30"
                  aria-label={t('moveUpAria', { order: stageIdx + 1 })}
                  title={t('moveUpTitle')}
                >
                  <MoveUp className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => moveStageDown(stageIdx)}
                  disabled={stageIdx === stages.length - 1 || isClosed}
                  className="inline-flex items-center justify-center w-11 h-11 text-surface-500 hover:text-surface-900 hover:bg-surface-100 rounded-md disabled:opacity-30"
                  aria-label={t('moveDownAria', { order: stageIdx + 1 })}
                  title={t('moveDownTitle')}
                >
                  <MoveDown className="w-4 h-4" aria-hidden="true" />
                </button>

                <Button
                  type="button"
                  size="sm"
                  onClick={() => addSubStepToStage(stageIdx)}
                  variant="secondary"
                  disabled={isClosed}
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {t('addMilestone')}
                </Button>
                {stages.length > 1 && !isClosed && !stageHasLockedCompletedStep && (
                  <button
                    type="button"
                    onClick={() => removeStage(stageIdx)}
                    className="inline-flex items-center justify-center w-11 h-11 text-surface-500 hover:text-danger-700 hover:bg-danger-50 rounded-md transition-colors"
                    aria-label={t('deleteStageAria', { order: stageIdx + 1 })}
                    title={t('deleteStageTitle')}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {isExpanded && (
              <div className="pt-3 border-t border-surface-200 space-y-3">
                <div>
                  <label className="text-xs font-semibold text-surface-600 block mb-1">
                    {t('stageNameLabel')}
                  </label>
                  <input
                    type="text"
                    aria-label={t('stageNameAria', { order: stageIdx + 1 })}
                    value={stage.stageName}
                    onChange={(e) => updateStageName(stageIdx, e.target.value)}
                    disabled={isClosed}
                    className="w-full min-h-11 text-sm font-medium text-surface-900 bg-white border border-surface-400 rounded-md px-3 py-1.5 focus:outline-none focus:border-primary-600 disabled:opacity-60"
                    placeholder={t('stageNamePlaceholder')}
                  />
                </div>

                <div className="space-y-2.5 relative border-s border-surface-200 ms-3 ps-3.5">
                  {stage.steps.map((step, stepIdx) => {
                    const stepKey = `${stageIdx}-${stepIdx}`;
                    const isEditingStep = editingStepKey === stepKey;
                    const isRestrictedRoleStep =
                      role !== 'ADMIN' &&
                      (step.requiredRole === 'DOCTOR' || step.requiredRole === 'ADMIN');
                    const lockRestrictedFields = isClosed || isRestrictedRoleStep;
                    const lockCompletedRestricted = lockRestrictedFields;
                    const statusVariant =
                      step.status === 'COMPLETED'
                        ? 'success'
                        : step.status === 'ACTION_REQUIRED'
                        ? 'danger'
                        : step.status === 'IN_PROGRESS'
                        ? 'info'
                        : 'default';
                    const roleKey =
                      ROLE_OPTION_PAIRS.find((r) => r.value === (step.requiredRole || ''))?.key ||
                      'ANY';

                    if (!isEditingStep) {
                      return (
                        <div
                          key={step.id || stepIdx}
                          className="p-3 bg-surface-50/70 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-surface-500 tabular-nums">
                                {stageIdx + 1}.{stepIdx + 1}
                              </span>
                              <span className="text-sm font-medium text-surface-900">
                                {step.title || t('subStepFallback', { order: stepIdx + 1 })}
                              </span>
                              <Badge variant={statusVariant} size="sm" dot>
                                {t(`stepStatuses.${step.status}`)}
                              </Badge>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-surface-500">
                              <span>{t(`categories.${step.category}`)}</span>
                              <span>•</span>
                              <span>{t(`roles.${roleKey}`)}</span>
                              {step.doctorNotes && (
                                <>
                                  <span>•</span>
                                  <span className="text-surface-600 truncate max-w-md">
                                    {step.doctorNotes}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isClosed && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => setEditingStepKey(stepKey)}
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('editStepBtn')}</span>
                              </Button>
                            )}
                            {stage.steps.length > 1 && !lockCompletedRestricted && (
                              <button
                                type="button"
                                onClick={() => removeSubStep(stageIdx, stepIdx)}
                                aria-label={t('deleteMilestoneAria', {
                                  target: step.title || String(stepIdx + 1),
                                })}
                                title={t('deleteMilestoneTitle')}
                                className="inline-flex items-center justify-center w-11 h-11 text-surface-500 hover:text-danger-700 hover:bg-danger-50 rounded-md"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }

                    return (
                    <div
                      key={step.id || stepIdx}
                      className="p-4 bg-surface-50 rounded-md border border-primary-200 space-y-3 relative"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                        <div className="md:col-span-5 space-y-1">
                          <label className="text-xs font-semibold text-surface-600 block">
                            {t('milestoneTitleLabel')}
                          </label>
                          <input
                            type="text"
                            aria-label={t('milestoneTitleAria', { order: stepIdx + 1 })}
                            value={step.title}
                            onChange={(e) => updateSubStep(stageIdx, stepIdx, 'title', e.target.value)}
                            disabled={lockCompletedRestricted}
                            className="w-full min-h-11 px-3 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600 disabled:opacity-60"
                            placeholder={t('milestoneTitlePlaceholder')}
                            required
                          />
                        </div>

                        <div className="md:col-span-3">
                          <Select
                            label={t('categoryLabel')}
                            ariaLabel={t('categoryAria', { order: stepIdx + 1 })}
                            value={step.category}
                            onChange={(val) => updateSubStep(stageIdx, stepIdx, 'category', val)}
                            disabled={lockCompletedRestricted}
                            options={CATEGORY_VALUES.map((val) => ({
                              value: val,
                              label: t(`categories.${val}`),
                            }))}
                          />
                        </div>

                        <div className="md:col-span-3">
                          <Select
                            label={t('statusLabel')}
                            ariaLabel={t('statusAria', { order: stepIdx + 1 })}
                            value={step.status}
                            onChange={(val) => updateSubStep(stageIdx, stepIdx, 'status', val)}
                            disabled={lockRestrictedFields}
                            options={STEP_STATUS_VALUES.map((val) => ({
                              value: val,
                              label: t(`stepStatuses.${val}`),
                            }))}
                          />
                        </div>

                        <div className="md:col-span-1 flex items-center justify-end gap-1 pt-4">
                          <button
                            type="button"
                            onClick={() => setEditingStepKey(null)}
                            className="inline-flex items-center justify-center w-11 h-11 text-primary-700 hover:bg-primary-50 rounded-md"
                            title={t('doneStepBtn')}
                            aria-label={t('doneStepBtn')}
                          >
                            <Check className="w-4 h-4" aria-hidden="true" />
                          </button>
                          {stage.steps.length > 1 && !lockCompletedRestricted && (
                            <button
                              type="button"
                              onClick={() => removeSubStep(stageIdx, stepIdx)}
                              aria-label={t('deleteMilestoneAria', {
                                target: step.title || String(stepIdx + 1),
                              })}
                              title={t('deleteMilestoneTitle')}
                              className="inline-flex items-center justify-center w-11 h-11 text-surface-500 hover:text-danger-700 hover:bg-danger-50 rounded-md"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2 border-t border-surface-200">
                        <div>
                          <Select
                            label={t('decisionLabel')}
                            ariaLabel={t('decisionAria', { order: stepIdx + 1 })}
                            value={step.decisionBranch || ''}
                            onChange={(val) => updateSubStep(stageIdx, stepIdx, 'decisionBranch', val)}
                            disabled={lockRestrictedFields}
                            options={DECISION_BRANCH_PAIRS.map((b) => ({
                              value: b.value,
                              label: t(`decisionBranches.${b.key}`),
                            }))}
                          />
                        </div>

                        <div>
                          <Select
                            label={t('actionLabel')}
                            ariaLabel={t('actionAria', { order: stepIdx + 1 })}
                            value={step.actionType || ''}
                            onChange={(val) => updateSubStep(stageIdx, stepIdx, 'actionType', val)}
                            disabled={lockCompletedRestricted}
                            options={ACTION_TYPE_PAIRS.map((a) => ({
                              value: a.value,
                              label: t.has(`actionTypes.${a.key}`)
                                ? t(`actionTypes.${a.key}`)
                                : ACTION_TYPE_FALLBACK_LABELS[a.key] || a.key,
                            }))}
                          />
                        </div>

                        <div>
                          <Select
                            label={t('roleLabel')}
                            ariaLabel={t('roleAria', { order: stepIdx + 1 })}
                            value={step.requiredRole || ''}
                            onChange={(val) => updateSubStep(stageIdx, stepIdx, 'requiredRole', val)}
                            disabled={lockCompletedRestricted}
                            options={ROLE_OPTION_PAIRS.map((r) => ({
                              value: r.value,
                              label: t(`roles.${r.key}`),
                            }))}
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-surface-600 block">
                            {t('notesLabel')}
                          </label>
                          <input
                            type="text"
                            aria-label={t('notesAria', { order: stepIdx + 1 })}
                            value={step.doctorNotes || ''}
                            onChange={(e) =>
                              updateSubStep(stageIdx, stepIdx, 'doctorNotes', e.target.value)
                            }
                            disabled={lockRestrictedFields}
                            className="w-full min-h-11 px-3 py-1.5 bg-white border border-surface-400 rounded-md text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 disabled:opacity-60"
                            placeholder={t('notesPlaceholder')}
                          />
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>
          );
        })}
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

        if (pendingConfirm.kind === 'APPLY_PRESET') {
          const details: ConfirmDialogDetail[] = [
            { label: t('confirmPreset.presetLabel'), value: pendingConfirm.template.specialtyName },
            {
              label: t('confirmPreset.replacementLabel'),
              value: t('confirmPreset.replacementValue', {
                currentCount: stages.length,
                templateCount: pendingConfirm.grouped.length,
              }),
            },
            {
              label: t('confirmPreset.milestonesLabel'),
              value: t('confirmPreset.milestonesValue', {
                count: (pendingConfirm.template.steps || []).length,
              }),
            },
          ];

          return (
            <ConfirmDialog
              open
              title={t('confirmPreset.title')}
              message={t('confirmPreset.message')}
              details={details}
              confirmLabel={t('confirmPreset.confirmLabel')}
              variant="warning"
              onConfirm={() =>
                executeApplyPresetTemplate(pendingConfirm.template, pendingConfirm.grouped)
              }
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        if (pendingConfirm.kind === 'REMOVE_STAGE') {
          const details: ConfirmDialogDetail[] = [
            {
              label: t('confirmRemoveStage.stageTitleLabel'),
              value:
                pendingConfirm.stageName.trim() ||
                t('stageFallback', { order: pendingConfirm.stageIdx + 1 }),
            },
            {
              label: t('confirmRemoveStage.subStepsLabel'),
              value: t('confirmRemoveStage.subStepsValue', {
                count: pendingConfirm.stepCount,
              }),
            },
          ];

          return (
            <ConfirmDialog
              open
              title={t('confirmRemoveStage.title')}
              message={t('confirmRemoveStage.message')}
              details={details}
              confirmLabel={t('confirmRemoveStage.confirmLabel')}
              variant="danger"
              onConfirm={() => executeRemoveStage(pendingConfirm.stageIdx)}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        if (pendingConfirm.kind === 'SAVE_PATHWAY') {
          const details: ConfirmDialogDetail[] = [
            {
              label: t('confirmSave.stagesLabel'),
              value: String(pendingConfirm.totalStages),
            },
            {
              label: t('confirmSave.milestonesLabel'),
              value: String(pendingConfirm.totalMilestones),
            },
          ];

          return (
            <ConfirmDialog
              open
              title={t('confirmSave.title')}
              message={t('confirmSave.message')}
              details={details}
              confirmLabel={t('confirmSave.confirmLabel')}
              variant="primary"
              loading={isSaving}
              onConfirm={() => void executeSavePathway()}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        const details: ConfirmDialogDetail[] = [
          {
            label: t('confirmRemoveStep.stageLabel'),
            value:
              pendingConfirm.stageName.trim() ||
              t('stageFallback', { order: pendingConfirm.stageIdx + 1 }),
          },
          {
            label: t('confirmRemoveStep.subStepTitleLabel'),
            value:
              pendingConfirm.stepTitle.trim() ||
              t('subStepFallback', { order: pendingConfirm.stepIdx + 1 }),
          },
        ];

        return (
          <ConfirmDialog
            open
            title={t('confirmRemoveStep.title')}
            message={t('confirmRemoveStep.message')}
            details={details}
            confirmLabel={t('confirmRemoveStep.confirmLabel')}
            variant="danger"
            onConfirm={() =>
              executeRemoveSubStep(pendingConfirm.stageIdx, pendingConfirm.stepIdx)
            }
            onCancel={() => setPendingConfirm(null)}
          />
        );
      })()}
    </div>
  );
}
