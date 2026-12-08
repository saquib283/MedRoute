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
import { Button } from '@/components/ui/Button';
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
  | { kind: 'REMOVE_STEP'; stageIdx: number; stepIdx: number; stageName: string; stepTitle: string };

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
        } else {
          setSavedSnapshotJson(serializeStages(INITIAL_DEFAULT_STAGES));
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

  const handleSavePathway = async () => {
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
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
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
          <ArrowLeft className="w-3.5 h-3.5" /> {backLabel}
        </Link>
        <Card className="p-6 border-danger-200 bg-danger-50 text-center space-y-1.5">
          <h2 className="text-sm sm:text-base font-semibold text-danger-900">{t('unableTitle')}</h2>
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
            <h2 className="text-sm sm:text-base font-semibold text-surface-900">
              {t('embeddedTitle')}
            </h2>
            <p className="text-xs font-normal text-surface-500 mt-0.5">
              {t('embeddedSubtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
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
              className="inline-flex items-center gap-1.5 text-xs font-medium text-surface-500 hover:text-surface-900 mb-2 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> {backLabel}
            </Link>
            <h1 className="text-xl font-semibold tracking-tight text-surface-900">
              {t('pageTitle')}
            </h1>
            <p className="text-xs sm:text-sm text-surface-500 mt-1">
              {t('patientLabel')}{' '}
              <span className="font-medium text-surface-900">{caseDetails?.patient?.user?.fullName}</span> (
              {caseDetails?.patient?.user?.email})
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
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

      <Card className="p-5 bg-surface-50 border-surface-200 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-semibold text-surface-900">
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
              className="p-3.5 rounded-lg bg-white border border-surface-200 hover:border-primary-400 text-left transition-colors shadow-2xs space-y-1 disabled:opacity-50"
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

      <div className="space-y-5">
        {stages.map((stage, stageIdx) => {
          const stageHasLockedCompletedStep =
            role !== 'ADMIN' &&
            stage.steps.some(
              (s) =>
                (s.requiredRole === 'DOCTOR' || s.requiredRole === 'ADMIN') &&
                s.status === 'COMPLETED'
            );
          return (
          <Card key={stageIdx} className="p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-surface-200 pb-4">
              <div className="flex items-center gap-3 flex-1">
                <span className="w-8 h-8 rounded-md bg-surface-100 text-surface-700 border border-surface-200 font-semibold text-xs tabular-nums flex items-center justify-center shrink-0">
                  {stageIdx + 1}
                </span>
                <div className="flex-1">
                  <label className="text-xs font-medium text-surface-500 block mb-1">
                    {t('stageNameLabel')}
                  </label>
                  <input
                    type="text"
                    aria-label={t('stageNameAria', { order: stageIdx + 1 })}
                    value={stage.stageName}
                    onChange={(e) => updateStageName(stageIdx, e.target.value)}
                    disabled={isClosed}
                    className="w-full min-h-11 text-sm font-semibold text-surface-900 bg-white border border-surface-400 rounded-md px-3 py-1.5 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                    placeholder={t('stageNamePlaceholder')}
                  />
                </div>
              </div>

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

            <div className="space-y-3 relative border-s border-surface-200 ms-4 ps-4">
              {stage.steps.map((step, stepIdx) => {
                const isRestrictedRoleStep =
                  role !== 'ADMIN' &&
                  (step.requiredRole === 'DOCTOR' || step.requiredRole === 'ADMIN');
                const lockRestrictedFields = isClosed || isRestrictedRoleStep;
                const lockCompletedRestricted =
                  isClosed || (isRestrictedRoleStep && step.status === 'COMPLETED');
                return (
                <div
                  key={step.id || stepIdx}
                  className="p-4 bg-surface-50 rounded-lg border border-surface-200 space-y-3 relative"
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                    <div className="md:col-span-5 space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        {t('milestoneTitleLabel')}
                      </label>
                      <input
                        type="text"
                        aria-label={t('milestoneTitleAria', { order: stepIdx + 1 })}
                        value={step.title}
                        onChange={(e) => updateSubStep(stageIdx, stepIdx, 'title', e.target.value)}
                        disabled={lockCompletedRestricted}
                        className="w-full min-h-11 px-3 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                        placeholder={t('milestoneTitlePlaceholder')}
                        required
                      />
                    </div>

                    <div className="md:col-span-3 space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        {t('categoryLabel')}
                      </label>
                      <select
                        aria-label={t('categoryAria', { order: stepIdx + 1 })}
                        value={step.category}
                        onChange={(e) =>
                          updateSubStep(stageIdx, stepIdx, 'category', e.target.value)
                        }
                        disabled={lockCompletedRestricted}
                        className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                      >
                        {CATEGORY_VALUES.map((val) => (
                          <option key={val} value={val}>
                            {t(`categories.${val}`)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-3 space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        {t('statusLabel')}
                      </label>
                      <select
                        aria-label={t('statusAria', { order: stepIdx + 1 })}
                        value={step.status}
                        onChange={(e) => updateSubStep(stageIdx, stepIdx, 'status', e.target.value)}
                        disabled={lockRestrictedFields}
                        className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                      >
                        {STEP_STATUS_VALUES.map((val) => (
                          <option key={val} value={val}>
                            {t(`stepStatuses.${val}`)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-1 flex items-center justify-end pt-4">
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
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        {t('decisionLabel')}
                      </label>
                      <select
                        aria-label={t('decisionAria', { order: stepIdx + 1 })}
                        value={step.decisionBranch || ''}
                        onChange={(e) =>
                          updateSubStep(stageIdx, stepIdx, 'decisionBranch', e.target.value)
                        }
                        disabled={lockRestrictedFields}
                        className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                      >
                        {DECISION_BRANCH_PAIRS.map((b) => (
                          <option key={b.value} value={b.value}>
                            {t(`decisionBranches.${b.key}`)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        {t('actionLabel')}
                      </label>
                      <select
                        aria-label={t('actionAria', { order: stepIdx + 1 })}
                        value={step.actionType || ''}
                        onChange={(e) =>
                          updateSubStep(stageIdx, stepIdx, 'actionType', e.target.value)
                        }
                        disabled={lockCompletedRestricted}
                        className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-primary-700 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                      >
                        {ACTION_TYPE_PAIRS.map((a) => (
                          <option key={a.value} value={a.value}>
                            {t(`actionTypes.${a.key}`)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        {t('roleLabel')}
                      </label>
                      <select
                        aria-label={t('roleAria', { order: stepIdx + 1 })}
                        value={step.requiredRole || ''}
                        onChange={(e) =>
                          updateSubStep(stageIdx, stepIdx, 'requiredRole', e.target.value)
                        }
                        disabled={lockCompletedRestricted}
                        className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                      >
                        {ROLE_OPTION_PAIRS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {t(`roles.${r.key}`)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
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
                        className="w-full min-h-11 px-3 py-1.5 bg-white border border-surface-400 rounded-md text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                        placeholder={t('notesPlaceholder')}
                      />
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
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
