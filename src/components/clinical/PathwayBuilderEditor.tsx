'use client';

/**
 * Afzal Healthcare — Shared Configurable Patient Clinical Pathway & Action Orchestration Builder
 * Admins & Managers can apply 7-stage specialty presets (Cardiology, Oncology, Orthopedics)
 * or configure custom stages, action buttons, and responsible roles.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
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
}

const CATEGORY_OPTIONS = [
  { value: 'PRE_OP', label: 'Pre-Procedure & Triage' },
  { value: 'TREATMENT', label: 'Surgery & Intervention' },
  { value: 'POST_OP', label: 'Ward & CCU Recovery' },
  { value: 'DISCHARGE', label: 'Discharge & Fit-to-Fly' },
  { value: 'REHAB', label: 'Outpatient Follow-Up' },
];

const DECISION_BRANCHES = [
  { value: '', label: 'None' },
  { value: 'APPROVED_FOR_SURGERY', label: 'MDT Board Cleared' },
  { value: 'FIT_FOR_ANESTHESIA', label: 'PAC Anesthesia Fit' },
  { value: 'UNCOMPLICATED_PROCEDURE', label: 'Intervention Successful' },
  { value: 'STABLE_STEARN_HEMODYNAMICS', label: 'Hemodynamics Stable' },
  { value: 'NORMAL_RECOVERY_TRACK', label: 'Standard Recovery Track' },
  { value: 'FIT_TO_FLY_GRANTED', label: 'Fit-to-Fly Certified' },
];

const ACTION_TYPES = [
  { value: '', label: 'No Specific Action' },
  { value: 'ISSUE_VIL', label: 'Issue / Download Visa Invitation (VIL)' },
  { value: 'SIGN_FIT_TO_FLY', label: 'Issue / View Fit-to-Fly Certificate' },
  { value: 'ISSUE_PROFORMA', label: 'Pro-Forma Invoice & Billing Settlement' },
  { value: 'UPLOAD_DOCS', label: 'Upload Medical Scans & Reports (PDF/JPG/PNG)' },
  { value: 'RECORD_FORM_C', label: 'Statutory 24h FRRO Form C Filing' },
  { value: 'SIGN_PAC', label: 'Sign Pre-Anesthesia Fitness (PAC)' },
  { value: 'OPERATIVE_SUMMARY', label: 'Record Surgical Operative Summary' },
  { value: 'VOTE_MDT', label: 'MDT Board Consensus Vote' },
  { value: 'RESERVE_BED', label: 'Reserve Hospital Bed / OT' },
  { value: 'ARRANGE_LOGISTICS', label: 'Arrange Flight & Airport Transfer' },
  { value: 'HEMODYNAMICS_CLEARANCE', label: 'CCU Telemetry / Hemodynamics Clearance' },
  { value: 'DISCHARGE_SUMMARY', label: 'Issue / Download Discharge Summary' },
  { value: 'SETTLE_BILL', label: 'Discharge & Final Bill Settlement' },
  { value: 'SCHEDULE_TELE_REHAB', label: 'Schedule Outpatient Tele-Rehab' },
];

const ROLE_OPTIONS = [
  { value: '', label: 'Any Clinical / Staff Role' },
  { value: 'PATIENT', label: 'Patient' },
  { value: 'MANAGER', label: 'Case Manager' },
  { value: 'DOCTOR', label: 'Treating Doctor' },
  { value: 'ADMIN', label: 'Admin' },
];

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
        status: 'COMPLETED',
        doctorNotes: 'Medical records reviewed by lead case physician.',
        actionType: 'UPLOAD_DOCS',
        requiredRole: 'PATIENT',
      },
      {
        stageName: 'Stage 1: Pre-Procedure Triage & Medical Clearance',
        stageOrder: 1,
        stepOrder: 2,
        title: 'Multi-Disciplinary Team (MDT) Board Clearance',
        category: 'PRE_OP',
        status: 'COMPLETED',
        decisionBranch: 'APPROVED_FOR_SURGERY',
        doctorNotes: 'MDT board approved surgical intervention.',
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
}: PathwayBuilderEditorProps) {
  const [caseDetails, setCaseDetails] = useState<CaseDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [presetTemplates, setPresetTemplates] = useState<PathwayTemplate[]>([]);
  const [savedSnapshotJson, setSavedSnapshotJson] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingPathwayConfirm | null>(null);

  const [stages, setStages] = useState<StageGroup[]>(INITIAL_DEFAULT_STAGES);

  const isDirty = useMemo(
    () => savedSnapshotJson !== null && serializeStages(stages) !== savedSnapshotJson,
    [stages, savedSnapshotJson]
  );

  useUnsavedChangesGuard(
    isDirty,
    'You have unsaved clinical pathway stage or milestone edits.'
  );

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
      setLoadError(null);
      const res = await fetch(`/api/v1/cases/${caseId}/pathway`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        const msg = data?.error?.message || 'Failed to load case pathway';
        setLoadError(msg);
        toast.apiError(data, msg, 'Load Error');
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
      setLoadError('Failed to load case pathway');
      toast.apiError(err, 'Failed to load case pathway', 'Load Error');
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
      `Applied ${template.specialtyName} (${grouped.length} Stages, ${presetSteps.length} Milestones)!`,
      'Preset Applied'
    );
  };

  const addCustomStage = (
    customTitle?: string,
    customCategory: string = 'PRE_OP',
    customNotes?: string
  ) => {
    const nextOrder = stages.length + 1;
    const newStageName = customTitle
      ? `Stage ${nextOrder}: ${customTitle}`
      : `Stage ${nextOrder}: Custom Medical Stage`;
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
              ? `${customTitle} Evaluation Milestone`
              : 'Initial Stage Evaluation Milestone',
            category: customCategory,
            status: 'PENDING',
            doctorNotes: customNotes || 'Added by Case Manager/Admin for medical situation.',
            requiredRole: '',
          },
        ],
      },
    ]);
    toast.info(`Added stage: ${newStageName}`, 'Stage Added');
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
              title: `Sub-Step ${stage.stageOrder}.${nextStepOrder}: Clinical Milestone`,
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
      toast.error('At least 1 stage is required for a patient pathway.', 'Action Blocked');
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
      toast.error('Each stage must have at least 1 sub-step.', 'Action Blocked');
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
          `Successfully saved ${allSteps.length} milestones across ${stages.length} custom stages!`,
          'Pathway Saved'
        );
        await fetchCasePathway();
      } else {
        toast.apiError(data, 'Failed to save patient pathway', 'Save Error');
      }
    } catch (err) {
      toast.apiError(err, 'Network error saving pathway', 'Connection Error');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-medium text-surface-500">Loading clinical pathway builder...</p>
      </div>
    );
  }

  if (loadError && !caseDetails) {
    return (
      <div className="space-y-4">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-surface-500 hover:text-surface-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> {backLabel}
        </Link>
        <Card className="p-6 border-danger-200 bg-danger-50 text-center space-y-1.5">
          <h2 className="text-sm sm:text-base font-semibold text-danger-900">Unable to Open Pathway Builder</h2>
          <p className="text-xs text-danger-700">{loadError}</p>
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
              Clinical Pathway &amp; Milestone Orchestration
            </h2>
            <p className="text-xs font-normal text-surface-500 mt-0.5">
              Apply specialty 7-stage presets or customize stage milestones and responsible clinical roles.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <Button
              onClick={() => addCustomStage()}
              variant="secondary"
              size="sm"
              disabled={isClosed}
            >
              <Plus className="w-4 h-4" /> Add Custom Stage
            </Button>
            <Button
              onClick={handleSavePathway}
              size="sm"
              isLoading={isSaving}
              disabled={isSaving || isClosed}
            >
              {!isSaving && <Save className="w-4 h-4" />}
              <span>{isSaving ? 'Saving Pathway...' : 'Save Patient Pathway'}</span>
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
              Configurable Patient Pathway &amp; Action Builder
            </h1>
            <p className="text-xs sm:text-sm text-surface-500 mt-1">
              Patient: <span className="font-medium text-surface-900">{caseDetails?.patient?.user?.fullName}</span> (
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
              <Plus className="w-4 h-4" /> Add Custom Stage
            </Button>
            <Button
              onClick={handleSavePathway}
              size="sm"
              isLoading={isSaving}
              disabled={isSaving || isClosed}
            >
              {!isSaving && <Save className="w-4 h-4" />}
              <span>{isSaving ? 'Saving Pathway...' : 'Save Patient Pathway'}</span>
            </Button>
          </div>
        </div>
      )}

      {isClosed && (
        <Card className="p-4 border-warning-200 bg-warning-50 text-xs font-medium text-warning-900">
          This case is closed. Pathway stages and milestones are read-only.
        </Card>
      )}

      <Card className="p-5 bg-surface-50 border-surface-200 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-semibold text-surface-900">
            Apply Specialty Preset Templates or Add Situational Stages
          </h2>
          <span className="text-xs font-medium text-surface-500">
            Configurable by Admin &amp; Case Manager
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
            Quick-add stage:
          </span>
          <button
            type="button"
            disabled={isClosed}
            onClick={() =>
              addCustomStage(
                'Emergency Complication Triage',
                'PRE_OP',
                'Added for unexpected complication triage.'
              )
            }
            className="min-h-11 px-3 py-1.5 bg-white hover:bg-surface-100 text-surface-700 rounded-md text-xs font-medium transition-colors border border-surface-400 disabled:opacity-50"
          >
            Emergency Complication Stage
          </button>
          <button
            type="button"
            disabled={isClosed}
            onClick={() =>
              addCustomStage(
                'Secondary Chemotherapy Cycle',
                'TREATMENT',
                'Added for additional chemotherapy cycle.'
              )
            }
            className="min-h-11 px-3 py-1.5 bg-white hover:bg-surface-100 text-surface-700 rounded-md text-xs font-medium transition-colors border border-surface-400 disabled:opacity-50"
          >
            Secondary Chemotherapy Stage
          </button>
          <button
            type="button"
            disabled={isClosed}
            onClick={() =>
              addCustomStage(
                'Revision Surgical Procedure',
                'TREATMENT',
                'Added for secondary revision procedure.'
              )
            }
            className="min-h-11 px-3 py-1.5 bg-white hover:bg-surface-100 text-surface-700 rounded-md text-xs font-medium transition-colors border border-surface-400 disabled:opacity-50"
          >
            Revision Surgery Stage
          </button>
          <button
            type="button"
            disabled={isClosed}
            onClick={() =>
              addCustomStage(
                'Extended ICU Care Stay',
                'POST_OP',
                'Added for extended CCU/ICU telemetry monitoring.'
              )
            }
            className="min-h-11 px-3 py-1.5 bg-white hover:bg-surface-100 text-surface-700 rounded-md text-xs font-medium transition-colors border border-surface-400 disabled:opacity-50"
          >
            Extended ICU Telemetry Stage
          </button>
        </div>
      </Card>

      <div className="space-y-5">
        {stages.map((stage, stageIdx) => (
          <Card key={stageIdx} className="p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-surface-200 pb-4">
              <div className="flex items-center gap-3 flex-1">
                <span className="w-8 h-8 rounded-md bg-surface-100 text-surface-700 border border-surface-200 font-semibold text-xs tabular-nums flex items-center justify-center shrink-0">
                  {stageIdx + 1}
                </span>
                <div className="flex-1">
                  <label className="text-xs font-medium text-surface-500 block mb-1">
                    Stage Name
                  </label>
                  <input
                    type="text"
                    aria-label={`Stage ${stageIdx + 1} name`}
                    value={stage.stageName}
                    onChange={(e) => updateStageName(stageIdx, e.target.value)}
                    disabled={isClosed}
                    className="w-full min-h-11 text-sm font-semibold text-surface-900 bg-white border border-surface-400 rounded-md px-3 py-1.5 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                    placeholder="Enter stage title (e.g. Stage 1: Pre-Procedure Triage)"
                  />
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => moveStageUp(stageIdx)}
                  disabled={stageIdx === 0 || isClosed}
                  className="inline-flex items-center justify-center w-11 h-11 text-surface-500 hover:text-surface-900 hover:bg-surface-100 rounded-md disabled:opacity-30"
                  aria-label={`Move stage ${stageIdx + 1} up`}
                  title="Move Stage Up"
                >
                  <MoveUp className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => moveStageDown(stageIdx)}
                  disabled={stageIdx === stages.length - 1 || isClosed}
                  className="inline-flex items-center justify-center w-11 h-11 text-surface-500 hover:text-surface-900 hover:bg-surface-100 rounded-md disabled:opacity-30"
                  aria-label={`Move stage ${stageIdx + 1} down`}
                  title="Move Stage Down"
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
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add Milestone
                </Button>
                {stages.length > 1 && !isClosed && (
                  <button
                    type="button"
                    onClick={() => removeStage(stageIdx)}
                    className="inline-flex items-center justify-center w-11 h-11 text-surface-500 hover:text-danger-700 hover:bg-danger-50 rounded-md transition-colors"
                    aria-label={`Delete stage ${stageIdx + 1}`}
                    title="Delete Stage"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-3 relative border-s border-surface-200 ms-4 ps-4">
              {stage.steps.map((step, stepIdx) => (
                <div
                  key={step.id || stepIdx}
                  className="p-4 bg-surface-50 rounded-lg border border-surface-200 space-y-3 relative"
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                    <div className="md:col-span-5 space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        Milestone Title
                      </label>
                      <input
                        type="text"
                        aria-label={`Milestone ${stepIdx + 1} title`}
                        value={step.title}
                        onChange={(e) => updateSubStep(stageIdx, stepIdx, 'title', e.target.value)}
                        disabled={isClosed}
                        className="w-full min-h-11 px-3 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                        placeholder="e.g. MDT Board Clearance"
                        required
                      />
                    </div>

                    <div className="md:col-span-3 space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        Category
                      </label>
                      <select
                        aria-label={`Milestone ${stepIdx + 1} category`}
                        value={step.category}
                        onChange={(e) =>
                          updateSubStep(stageIdx, stepIdx, 'category', e.target.value)
                        }
                        disabled={isClosed}
                        className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                      >
                        {CATEGORY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-3 space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        Milestone Status
                      </label>
                      <select
                        aria-label={`Milestone ${stepIdx + 1} status`}
                        value={step.status}
                        onChange={(e) => updateSubStep(stageIdx, stepIdx, 'status', e.target.value)}
                        disabled={isClosed}
                        className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                      >
                        <option value="PENDING">Pending</option>
                        <option value="IN_PROGRESS">In Progress (Active)</option>
                        <option value="COMPLETED">Completed</option>
                        <option value="ACTION_REQUIRED">Action Required</option>
                      </select>
                    </div>

                    <div className="md:col-span-1 flex items-center justify-end pt-4">
                      {stage.steps.length > 1 && !isClosed && (
                        <button
                          type="button"
                          onClick={() => removeSubStep(stageIdx, stepIdx)}
                          aria-label={`Delete milestone ${step.title || stepIdx + 1}`}
                          title="Delete Milestone"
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
                        Decision Clearance Tag
                      </label>
                      <select
                        aria-label={`Milestone ${stepIdx + 1} decision clearance tag`}
                        value={step.decisionBranch || ''}
                        onChange={(e) =>
                          updateSubStep(stageIdx, stepIdx, 'decisionBranch', e.target.value)
                        }
                        disabled={isClosed}
                        className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                      >
                        {DECISION_BRANCHES.map((b) => (
                          <option key={b.value} value={b.value}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        Interactive Action Button
                      </label>
                      <select
                        aria-label={`Milestone ${stepIdx + 1} interactive action`}
                        value={step.actionType || ''}
                        onChange={(e) =>
                          updateSubStep(stageIdx, stepIdx, 'actionType', e.target.value)
                        }
                        disabled={isClosed}
                        className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-primary-700 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                      >
                        {ACTION_TYPES.map((a) => (
                          <option key={a.value} value={a.value}>
                            {a.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        Responsible Role
                      </label>
                      <select
                        aria-label={`Milestone ${stepIdx + 1} responsible role`}
                        value={step.requiredRole || ''}
                        onChange={(e) =>
                          updateSubStep(stageIdx, stepIdx, 'requiredRole', e.target.value)
                        }
                        disabled={isClosed}
                        className="w-full min-h-11 px-2.5 py-1.5 bg-white border border-surface-400 rounded-md text-xs font-medium text-surface-900 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                      >
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-medium text-surface-600 block">
                        Doctor&apos;s Clinical Notes
                      </label>
                      <input
                        type="text"
                        aria-label={`Milestone ${stepIdx + 1} clinical notes`}
                        value={step.doctorNotes || ''}
                        onChange={(e) =>
                          updateSubStep(stageIdx, stepIdx, 'doctorNotes', e.target.value)
                        }
                        disabled={isClosed}
                        className="w-full min-h-11 px-3 py-1.5 bg-white border border-surface-400 rounded-md text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 focus:ring-2 focus:ring-primary-500/20 disabled:opacity-60"
                        placeholder="Log clinical notes for patient view..."
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ))}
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
            { label: 'Preset Name', value: pendingConfirm.template.specialtyName },
            {
              label: 'Stage Replacement',
              value: `${stages.length} current stage${stages.length === 1 ? '' : 's'} → ${
                pendingConfirm.grouped.length
              } template stage${pendingConfirm.grouped.length === 1 ? '' : 's'}`,
            },
            {
              label: 'Template Milestones',
              value: `${(pendingConfirm.template.steps || []).length} milestones`,
            },
          ];

          return (
            <ConfirmDialog
              open
              title="Apply Specialty Preset Template?"
              message="Applying this preset template will overwrite all existing custom stages and sub-step milestones currently configured in the pathway builder."
              details={details}
              confirmLabel="Apply & Overwrite"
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
              label: 'Stage Title',
              value:
                pendingConfirm.stageName.trim() || `Stage ${pendingConfirm.stageIdx + 1}`,
            },
            {
              label: 'Sub-Steps Count',
              value: `${pendingConfirm.stepCount} milestone${
                pendingConfirm.stepCount === 1 ? '' : 's'
              }`,
            },
          ];

          return (
            <ConfirmDialog
              open
              title="Remove Pathway Stage?"
              message="Removing this stage deletes the stage and all milestone sub-steps inside it from your current pathway draft."
              details={details}
              confirmLabel="Remove Stage"
              variant="danger"
              onConfirm={() => executeRemoveStage(pendingConfirm.stageIdx)}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        const details: ConfirmDialogDetail[] = [
          {
            label: 'Stage',
            value:
              pendingConfirm.stageName.trim() || `Stage ${pendingConfirm.stageIdx + 1}`,
          },
          {
            label: 'Sub-Step Title',
            value:
              pendingConfirm.stepTitle.trim() || `Sub-Step ${pendingConfirm.stepIdx + 1}`,
          },
        ];

        return (
          <ConfirmDialog
            open
            title="Remove Milestone Sub-Step?"
            message="Deleting this milestone removes it from the stage in your pathway draft."
            details={details}
            confirmLabel="Remove Sub-Step"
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
