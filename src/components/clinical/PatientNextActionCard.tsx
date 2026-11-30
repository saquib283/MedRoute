'use client';

/**
 * Afzal Healthcare — Dynamic Stage-Aware Patient Next Action Card
 * Surfaces the top 1–3 stage-gated patient actions and embeds native <Modal> dialogs
 * for Informed Treatment Plan Acceptance and Post-Return Recovery Check-Ins.
 * IMPORTANT: Imports pure helpers ONLY from `@/lib/validation/lifecycle-schemas` (never Prisma).
 */

import React, { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { PriceTag } from '@/components/ui/PriceTag';
import { Select, type SelectOption } from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { FOLLOW_UP_MILESTONE_LABELS } from '@/lib/constants';
import type { CurrencyCode } from '@/lib/currency/types';
import {
  derivePatientNextActions,
  type FollowUpMilestone,
  type PatientDocumentSummary,
  type PatientNextActionItem,
  type TravelLogisticsPayload,
  type TreatmentPlanPayload,
} from '@/lib/validation/lifecycle-schemas';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileText,
  HeartPulse,
  PhoneCall,
  Plane,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';

export interface PatientNextActionCardProps {
  caseId?: string | null;
  caseStatus: string;
  treatmentPlan?: TreatmentPlanPayload | null;
  postReturnFollowUps?: FollowUpMilestone[] | null;
  documents: PatientDocumentSummary[];
  travelLogistics?: TravelLogisticsPayload | null;
  unpaidBillCount: number;
  hospitalName?: string | null;
  doctorName?: string | null;
  externalModal?: 'TREATMENT_PLAN_MODAL' | 'FOLLOW_UP_MODAL' | null;
  className?: string;
  onExternalModalClose?: () => void;
  onUpdated?: (snapshot: Record<string, unknown>) => void;
}

const WOUND_STATUS_OPTIONS: SelectOption[] = [
  {
    value: 'CLEAN_DRY',
    label: 'Clean, dry & healing well',
    description: 'No redness, swelling, or discharge around incision',
  },
  {
    value: 'MILD_SWELLING',
    label: 'Mild swelling or tenderness',
    description: 'Expected post-op soreness without fever',
  },
  {
    value: 'REDNESS_WARMTH',
    label: 'Noticeable redness or warmth',
    description: 'Requires specialist review of incision site',
  },
  {
    value: 'DRAINAGE_FEVER',
    label: 'Discharge, bleeding, or fever (Urgent)',
    description: 'Immediate coordinator and clinical team attention',
  },
  {
    value: 'NOT_APPLICABLE',
    label: 'Not applicable (non-surgical recovery)',
    description: 'Medical / oncology / conservative follow-up',
  },
];

function getActionIcon(action: PatientNextActionItem) {
  switch (action.key) {
    case 'REUPLOAD_REJECTED_DOC':
      return <AlertCircle className="w-4 h-4 text-danger-600" aria-hidden="true" />;
    case 'ACCEPT_TREATMENT_PLAN':
      return <ClipboardCheck className="w-4 h-4 text-primary-600" aria-hidden="true" />;
    case 'UPLOAD_DIAGNOSTICS':
    case 'UPLOAD_PASSPORT':
    case 'UPLOAD_APPROVED_VISA':
      return <UploadCloud className="w-4 h-4 text-primary-600" aria-hidden="true" />;
    case 'SUBMIT_FLIGHT_DETAILS':
      return <Plane className="w-4 h-4 text-primary-600" aria-hidden="true" />;
    case 'SETTLE_HOSPITAL_BILLS':
      return <CreditCard className="w-4 h-4 text-warning-700" aria-hidden="true" />;
    case 'COMPLETE_FOLLOW_UP_CHECKIN':
      return <HeartPulse className="w-4 h-4 text-primary-600" aria-hidden="true" />;
    default:
      return <FileText className="w-4 h-4 text-surface-600" aria-hidden="true" />;
  }
}

export function PatientNextActionCard({
  caseId,
  caseStatus,
  treatmentPlan,
  postReturnFollowUps,
  documents,
  travelLogistics,
  unpaidBillCount,
  hospitalName,
  doctorName,
  externalModal = null,
  className = 'lg:col-span-2',
  onExternalModalClose,
  onUpdated,
}: PatientNextActionCardProps) {
  const [internalModal, setInternalModal] = useState<
    'TREATMENT_PLAN_MODAL' | 'FOLLOW_UP_MODAL' | null
  >(null);

  // Treatment Plan Consent Modal state (3-checkbox + typed e-signature parity with journey page)
  const [consent1, setConsent1] = useState(false);
  const [consent2, setConsent2] = useState(false);
  const [consent3, setConsent3] = useState(false);
  const [signerFullName, setSignerFullName] = useState('');
  const [consentNotes, setConsentNotes] = useState('');
  const [isSubmittingConsent, setIsSubmittingConsent] = useState(false);
  const [consentError, setConsentError] = useState('');
  const signerInputId = useId();

  // Post-Return Recovery Check-In Modal state
  const [selectedMilestone, setSelectedMilestone] = useState<
    'DAY_7' | 'DAY_30' | 'DAY_90' | null
  >(null);
  const [painScore, setPainScore] = useState<number>(2);
  const [woundStatus, setWoundStatus] = useState<string>('CLEAN_DRY');
  const [recoveryNotes, setRecoveryNotes] = useState<string>('');
  const [isSubmittingFollowUp, setIsSubmittingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState('');
  const [showAllActions, setShowAllActions] = useState(false);

  const activeModal = externalModal ?? internalModal;

  const allActions = useMemo(
    () =>
      derivePatientNextActions({
        caseStatus,
        documents,
        treatmentPlan: treatmentPlan ?? null,
        travelLogistics: travelLogistics ?? null,
        unpaidBillCount,
        postReturnFollowUps: postReturnFollowUps ?? [],
      }),
    [caseStatus, documents, treatmentPlan, travelLogistics, unpaidBillCount, postReturnFollowUps]
  );

  const topActions = useMemo(
    () => (showAllActions ? allActions : allActions.slice(0, 3)),
    [allActions, showAllActions]
  );

  const pendingFollowUp = useMemo(
    () => (postReturnFollowUps || []).find((m) => m.status === 'PENDING') ?? null,
    [postReturnFollowUps]
  );

  const activeMilestone: 'DAY_7' | 'DAY_30' | 'DAY_90' =
    selectedMilestone ?? pendingFollowUp?.milestone ?? 'DAY_7';

  const milestoneOptions: SelectOption[] = useMemo(
    () =>
      (['DAY_7', 'DAY_30', 'DAY_90'] as const).map((code) => {
        const record = (postReturnFollowUps || []).find((m) => m.milestone === code);
        const statusSuffix =
          record?.status === 'REVIEWED'
            ? 'Reviewed by Doctor'
            : record?.status === 'SUBMITTED'
            ? 'Submitted'
            : 'Pending Check-In';
        return {
          value: code,
          label: FOLLOW_UP_MILESTONE_LABELS[code],
          description: statusSuffix,
        };
      }),
    [postReturnFollowUps]
  );

  const closeModal = () => {
    setInternalModal(null);
    setConsentError('');
    setFollowUpError('');
    setConsent1(false);
    setConsent2(false);
    setConsent3(false);
    setSignerFullName('');
    setConsentNotes('');
    setSelectedMilestone(null);
    onExternalModalClose?.();
  };

  const openModal = (modalAction: 'TREATMENT_PLAN_MODAL' | 'FOLLOW_UP_MODAL') => {
    setConsentError('');
    setFollowUpError('');
    if (modalAction === 'TREATMENT_PLAN_MODAL') {
      setConsent1(false);
      setConsent2(false);
      setConsent3(false);
      setSignerFullName('');
      setConsentNotes('');
    } else if (pendingFollowUp) {
      setSelectedMilestone(pendingFollowUp.milestone);
    }
    setInternalModal(modalAction);
  };

  const handleAcceptTreatmentPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseId) return;
    if (!consent1 || !consent2 || !consent3) {
      setConsentError(
        'Please review and confirm all three legal & clinical consent acknowledgements before accepting.'
      );
      return;
    }
    if (signerFullName.trim().length < 2) {
      setConsentError(
        'Please type your full legal name (at least 2 characters) as your electronic signature.'
      );
      return;
    }

    setConsentError('');
    setIsSubmittingConsent(true);
    try {
      const res = await fetch(`/api/v1/cases/${caseId}/lifecycle`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ACCEPT_TREATMENT_PLAN',
          informedConsentAccepted: true,
          signerFullName: signerFullName.trim(),
          patientNotes: consentNotes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        const msg = json.error?.message || 'Could not confirm treatment plan consent.';
        setConsentError(msg);
        toast.error(msg);
        return;
      }

      toast.success('Treatment plan accepted! Your coordinator can now issue your Visa Letter.');
      onUpdated?.(json.data as Record<string, unknown>);
      closeModal();
    } catch {
      const msg = 'Network error while accepting treatment plan. Please try again.';
      setConsentError(msg);
      toast.error(msg);
    } finally {
      setIsSubmittingConsent(false);
    }
  };

  const handleSubmitFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseId) return;

    setFollowUpError('');
    setIsSubmittingFollowUp(true);
    try {
      const res = await fetch(`/api/v1/cases/${caseId}/lifecycle`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SUBMIT_FOLLOW_UP',
          milestone: activeMilestone,
          painScore,
          woundStatus,
          patientNotes: recoveryNotes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        const msg = json.error?.message || 'Unable to submit recovery check-in.';
        setFollowUpError(msg);
        toast.error(msg);
        return;
      }

      toast.success(
        `${FOLLOW_UP_MILESTONE_LABELS[activeMilestone]} submitted for your specialist's review.`
      );
      setRecoveryNotes('');
      onUpdated?.(json.data as Record<string, unknown>);
      closeModal();
    } catch {
      const msg = 'Network error while submitting recovery check-in. Please try again.';
      setFollowUpError(msg);
      toast.error(msg);
    } finally {
      setIsSubmittingFollowUp(false);
    }
  };

  const hasCriticalAction = topActions.some((a) => a.priority === 'CRITICAL');

  return (
    <div id="treatment-plan" className={className}>
      <Card className="p-5 space-y-4 h-full">
        <div className="border-b border-surface-100 pb-3 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-sm font-semibold text-surface-900">Your Next Care Actions</h2>
            <p className="text-xs font-normal text-surface-500 mt-0.5">
              Stage-specific actions to keep your visa, hospital scheduling, and recovery on track.
            </p>
          </div>
          <Badge
            variant={
              hasCriticalAction ? 'danger' : topActions.length > 0 ? 'primary' : 'success'
            }
            dot
          >
            {topActions.length > 0 ? (
              <span className="tabular-nums">
                {topActions.length} Action{topActions.length === 1 ? '' : 's'} Needed
              </span>
            ) : (
              'Up to Date'
            )}
          </Badge>
        </div>

        {topActions.length > 0 ? (
          <div className="divide-y divide-surface-100">
            {topActions.map((action, idx) => (
              <div
                key={`${action.key}-${idx}`}
                className="py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-md border flex items-center justify-center shrink-0 ${
                      action.priority === 'CRITICAL'
                        ? 'bg-danger-50 border-danger-200'
                        : action.priority === 'HIGH'
                        ? 'bg-primary-50 border-primary-200'
                        : 'bg-surface-100 border-surface-200'
                    }`}
                  >
                    {getActionIcon(action)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-medium text-surface-900">{action.title}</h3>
                      {action.priority === 'CRITICAL' && (
                        <Badge variant="danger" size="sm">
                          Urgent
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs font-normal text-surface-500 mt-0.5 leading-relaxed">
                      {action.description}
                    </p>
                  </div>
                </div>

                {action.modalAction && caseId ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={action.priority === 'NORMAL' ? 'secondary' : 'primary'}
                    onClick={() => openModal(action.modalAction!)}
                    className="self-start sm:self-auto shrink-0"
                  >
                    <span>{action.ctaLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
                  </Button>
                ) : action.href ? (
                  <Link
                    href={action.href}
                    className={`inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 rounded-md border text-xs font-medium transition-colors self-start sm:self-auto shrink-0 ${
                      action.priority === 'CRITICAL'
                        ? 'bg-danger-600 hover:bg-danger-700 text-white border-danger-700/20'
                        : action.priority === 'HIGH'
                        ? 'bg-primary-600 hover:bg-primary-700 text-white border-primary-700/20'
                        : 'bg-white hover:bg-surface-100 text-surface-700 border-surface-400'
                    }`}
                  >
                    <span>{action.ctaLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
                  </Link>
                ) : null}
              </div>
            ))}
            {allActions.length > 3 && (
              <div className="pt-2.5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowAllActions((v) => !v)}
                  className="text-xs font-semibold text-primary-700 hover:text-primary-800 underline min-h-[36px] px-1"
                >
                  {showAllActions
                    ? 'Show top 3 actions'
                    : `Show all ${allActions.length} actions`}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="py-5 px-4 rounded-md bg-surface-50 border border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-md bg-success-50 text-success-700 border border-success-200 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-medium text-surface-900">
                  All current patient milestones are up to date
                </h3>
                <p className="text-xs font-normal text-surface-500 mt-0.5 leading-relaxed">
                  {caseStatus === 'CLOSED'
                    ? 'Your medical journey has concluded. Your documents remain safely accessible in your vault.'
                    : 'Your clinical team and case coordinator are actively reviewing the next stage of your care.'}
                </p>
              </div>
            </div>

            {treatmentPlan?.publishedAt ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => openModal('TREATMENT_PLAN_MODAL')}
                className="self-start sm:self-auto shrink-0"
              >
                View Treatment Plan
              </Button>
            ) : (
              <Link
                href="/patient/profile"
                className="inline-flex items-center justify-center min-h-11 px-3.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-300 text-xs font-medium transition-colors self-start sm:self-auto shrink-0"
              >
                Medical Profile
              </Link>
            )}
          </div>
        )}
      </Card>

      {/* ─── Modal 1: Review & Accept Treatment Plan & All-In Estimate ─────── */}
      <Modal
        open={activeModal === 'TREATMENT_PLAN_MODAL'}
        onClose={closeModal}
        preventClose={isSubmittingConsent}
        title="Hospital Treatment Plan & Cost Estimate"
        subtitle="Legal confirmation under IT Act § 10A & HIPAA Standards prior to Visa Letter issuance."
        icon={<ShieldCheck className="w-5 h-5" />}
        maxWidthClass="max-w-xl"
      >
        {treatmentPlan ? (
          <form onSubmit={handleAcceptTreatmentPlan} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-lg bg-surface-50 border border-surface-200 text-sm">
              <div>
                <span className="text-xs font-medium text-surface-500 block">Partner Hospital</span>
                <span className="font-semibold text-surface-900 mt-0.5 block">
                  {hospitalName || 'Assigned Partner Hospital'}
                </span>
              </div>
              <div>
                <span className="text-xs font-medium text-surface-500 block">Attending Specialist</span>
                <span className="font-semibold text-surface-900 mt-0.5 block">
                  {doctorName || 'Assigned Specialist Physician'}
                </span>
              </div>
              <div>
                <span className="text-xs font-medium text-surface-500 block">Clinical Diagnosis</span>
                <span className="font-medium text-surface-900 mt-0.5 block">
                  {treatmentPlan.diagnosis}
                </span>
              </div>
              <div>
                <span className="text-xs font-medium text-surface-500 block">Proposed Procedure</span>
                <span className="font-medium text-surface-900 mt-0.5 block">
                  {treatmentPlan.procedureName}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-lg border border-surface-200 bg-white">
                <span className="text-xs font-medium text-surface-500 block">
                  Hospital Stay
                </span>
                <span className="text-base font-semibold text-surface-900 tabular-nums mt-0.5 block">
                  {treatmentPlan.hospitalLosDays} nights
                </span>
              </div>
              <div className="p-3 rounded-lg border border-surface-200 bg-white">
                <span className="text-xs font-medium text-surface-500 block">
                  Hotel / Recovery Stay
                </span>
                <span className="text-base font-semibold text-surface-900 tabular-nums mt-0.5 block">
                  {treatmentPlan.recoveryStayDays} nights
                </span>
              </div>
              <div className="p-3 rounded-lg border border-primary-200 bg-primary-50/60">
                <span className="text-xs font-medium text-primary-800 block">
                  All-In Estimate
                </span>
                <div className="mt-0.5">
                  <PriceTag
                    amountInINR={Number(treatmentPlan.estimatedCostUsd || 0)}
                    sourceCurrency={(treatmentPlan.currency as CurrencyCode) || 'USD'}
                    size="md"
                    showOriginalINR
                    className="text-primary-900"
                  />
                </div>
                {typeof treatmentPlan.depositRequiredUsd === 'number' &&
                  treatmentPlan.depositRequiredUsd > 0 && (
                    <div className="text-xs font-normal text-primary-800 mt-0.5 flex items-center gap-1 flex-wrap">
                      <span>Booking deposit:</span>
                      <PriceTag
                        amountInINR={treatmentPlan.depositRequiredUsd}
                        sourceCurrency={(treatmentPlan.currency as CurrencyCode) || 'USD'}
                        size="xs"
                        className="text-primary-900 font-semibold"
                      />
                    </div>
                  )}
              </div>
            </div>

            {((treatmentPlan.inclusions && treatmentPlan.inclusions.length > 0) ||
              (treatmentPlan.exclusions && treatmentPlan.exclusions.length > 0)) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                {treatmentPlan.inclusions && treatmentPlan.inclusions.length > 0 && (
                  <div className="p-3 rounded-lg border border-surface-200 bg-white space-y-1.5">
                    <p className="font-medium text-surface-900">Package Inclusions</p>
                    <ul className="list-disc pl-4 space-y-1 text-surface-600 font-normal">
                      {treatmentPlan.inclusions.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {treatmentPlan.exclusions && treatmentPlan.exclusions.length > 0 && (
                  <div className="p-3 rounded-lg border border-surface-200 bg-white space-y-1.5">
                    <p className="font-medium text-surface-900">Exclusions</p>
                    <ul className="list-disc pl-4 space-y-1 text-surface-600 font-normal">
                      {treatmentPlan.exclusions.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {treatmentPlan.doctorOpinionNotes && (
              <div className="p-3.5 rounded-md bg-surface-50 border border-surface-200 text-sm text-surface-700">
                <span className="text-[13px] font-medium text-surface-900 block mb-1">
                  Specialist Clinical Notes
                </span>
                <p className="font-normal leading-relaxed">{treatmentPlan.doctorOpinionNotes}</p>
              </div>
            )}

            {treatmentPlan.consentAcceptedAt ? (
              <div className="p-3.5 rounded-md bg-success-50 border border-success-200 text-sm text-success-900 flex items-start gap-2.5">
                <CheckCircle2
                  className="w-4 h-4 text-success-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-medium">Informed Consent Confirmed</p>
                  <p className="font-normal text-success-800 mt-0.5 tabular-nums leading-relaxed">
                    Accepted
                    {treatmentPlan.signerFullName
                      ? ` by ${treatmentPlan.signerFullName}`
                      : ''}{' '}
                    on{' '}
                    {new Date(treatmentPlan.consentAcceptedAt).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                    . Your case coordinator can now issue your Hospital Visa Invitation Letter.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {consentError && (
                  <div
                    role="alert"
                    className="p-3 rounded-md bg-danger-50 border border-danger-200 text-danger-800 text-sm flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{consentError}</span>
                  </div>
                )}

                <div className="space-y-3 text-base text-surface-800 leading-relaxed max-w-prose">
                  <label className="flex items-start gap-3 p-3 min-h-11 rounded-md border border-surface-200 bg-white hover:bg-surface-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consent1}
                      onChange={(e) => {
                        setConsent1(e.target.checked);
                        if (consentError) setConsentError('');
                      }}
                      className="mt-1.5 rounded border-surface-400 text-primary-600 focus:ring-primary-500 w-4 h-4 shrink-0"
                    />
                    <span>
                      I acknowledge that <strong>Afzal Healthcare (MediRoute India)</strong> is a
                      medical facilitator and concierge, and clinical responsibility rests solely
                      with the treating hospital.
                    </span>
                  </label>

                  <label className="flex items-start gap-3 p-3 min-h-11 rounded-md border border-surface-200 bg-white hover:bg-surface-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consent2}
                      onChange={(e) => {
                        setConsent2(e.target.checked);
                        if (consentError) setConsentError('');
                      }}
                      className="mt-1.5 rounded border-surface-400 text-primary-600 focus:ring-primary-500 w-4 h-4 shrink-0"
                    />
                    <span>
                      I authorize Afzal Healthcare (MediRoute India) to transmit my medical records
                      and diagnostic scans to the hospital medical board for clinical facilitation.
                    </span>
                  </label>

                  <label className="flex items-start gap-3 p-3 min-h-11 rounded-md border border-surface-200 bg-white hover:bg-surface-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consent3}
                      onChange={(e) => {
                        setConsent3(e.target.checked);
                        if (consentError) setConsentError('');
                      }}
                      className="mt-1.5 rounded border-surface-400 text-primary-600 focus:ring-primary-500 w-4 h-4 shrink-0"
                    />
                    <span>
                      I agree to the estimated cost breakdown and understand final billing is
                      determined after in-person hospital diagnostics per the{' '}
                      <Link href="/terms" target="_blank" className="text-primary-600 underline">
                        Terms of Service
                      </Link>
                      .
                    </span>
                  </label>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-surface-100">
                  <label htmlFor={signerInputId} className="block text-[13px] font-semibold text-surface-700">
                    Signer Full Legal Name <span className="text-danger-600">*</span>
                  </label>
                  <input
                    id={signerInputId}
                    type="text"
                    required
                    minLength={2}
                    maxLength={160}
                    value={signerFullName}
                    onChange={(e) => {
                      setSignerFullName(e.target.value);
                      if (consentError) setConsentError('');
                    }}
                    placeholder="Type your full legal name to e-sign"
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-surface-400 rounded-md text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="consent-patient-notes"
                    className="block text-[13px] font-medium text-surface-700"
                  >
                    Questions or scheduling preferences (optional)
                  </label>
                  <textarea
                    id="consent-patient-notes"
                    rows={2}
                    placeholder="Preferred travel dates, dietary requirements, or questions for your doctor..."
                    value={consentNotes}
                    onChange={(e) => setConsentNotes(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-surface-400 hover:border-surface-600 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors"
                  />
                </div>
              </>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-surface-100">
              <Button type="button" variant="secondary" onClick={closeModal} disabled={isSubmittingConsent}>
                Close
              </Button>
              {!treatmentPlan.consentAcceptedAt && (
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={isSubmittingConsent}
                  disabled={
                    !consent1 ||
                    !consent2 ||
                    !consent3 ||
                    signerFullName.trim().length < 2 ||
                    isSubmittingConsent
                  }
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Sign &amp; Confirm Acceptance</span>
                </Button>
              )}
            </div>
          </form>
        ) : (
          <div className="space-y-4 text-sm text-surface-600 leading-relaxed">
            <p>
              Your assigned specialist has not published a structured treatment plan yet. Your case
              coordinator will notify you as soon as it is ready.
            </p>
            <div className="flex justify-end">
              <Button type="button" variant="secondary" onClick={closeModal}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* ─── Modal 2: Post-Return Recovery Check-In (Day 7 / 30 / 90) ──────── */}
      <Modal
        open={activeModal === 'FOLLOW_UP_MODAL'}
        onClose={closeModal}
        preventClose={isSubmittingFollowUp}
        title="Post-Return Recovery Check-In"
        subtitle="Share your recovery progress with your treating specialist after returning home."
        icon={<HeartPulse className="w-5 h-5" />}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSubmitFollowUp} className="space-y-4">
          {followUpError && (
            <div
              role="alert"
              className="p-3 rounded-md bg-danger-50 border border-danger-200 text-danger-800 text-sm flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{followUpError}</span>
            </div>
          )}

          <Select
            label="Recovery Milestone"
            options={milestoneOptions}
            value={activeMilestone}
            onChange={(val) => setSelectedMilestone(val as 'DAY_7' | 'DAY_30' | 'DAY_90')}
            required
          />

          <div className="space-y-2 p-3.5 rounded-lg border border-surface-200 bg-surface-50">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="recovery-pain-scale" className="text-[13px] font-medium text-surface-700">
                Current Pain Level (0 = None, 10 = Severe)
              </label>
              <span className="px-2 py-0.5 rounded-md bg-white border border-surface-200 text-xs font-semibold text-surface-900 tabular-nums">
                {painScore} / 10
              </span>
            </div>
            <input
              id="recovery-pain-scale"
              type="range"
              min={0}
              max={10}
              step={1}
              value={painScore}
              onChange={(e) => setPainScore(Number(e.target.value))}
              className="w-full accent-primary-600 min-h-11 cursor-pointer"
            />
            <div className="flex justify-between text-xs text-surface-600 tabular-nums">
              <span>0 (No pain)</span>
              <span>5 (Moderate)</span>
              <span>10 (Severe)</span>
            </div>
          </div>

          <Select
            label="Surgical Site / Wound Healing Status"
            options={WOUND_STATUS_OPTIONS}
            value={woundStatus}
            onChange={setWoundStatus}
            required
          />

          {(woundStatus === 'DRAINAGE_FEVER' || painScore >= 9) && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-danger-50 border-2 border-danger-500 text-danger-900 space-y-2"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-danger-900">
                    Seek Immediate Medical Attention
                  </h3>
                  <p className="text-sm text-danger-800 leading-relaxed">
                    Fever, wound discharge/bleeding, or severe pain (9–10/10) should be evaluated immediately by a doctor in person—not via this check-in form. Go to the nearest Emergency Room or call our 24/7 clinical desk now.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 ps-7">
                <a
                  href="tel:112"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-danger-600 text-white text-sm font-semibold hover:bg-danger-700"
                >
                  <PhoneCall className="w-4 h-4" aria-hidden="true" />
                  <span>Emergency: 112 / Local ER</span>
                </a>
                <a
                  href="tel:+911140501122"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-white border border-danger-300 text-danger-800 text-sm font-semibold hover:bg-danger-100"
                >
                  <PhoneCall className="w-4 h-4" aria-hidden="true" />
                  <span>24/7 Clinical Desk: +91 11 4050 1122</span>
                </a>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="recovery-patient-notes"
              className="block text-[13px] font-medium text-surface-700"
            >
              Recovery Notes &amp; Mobility Update
            </label>
            <textarea
              id="recovery-patient-notes"
              rows={3}
              placeholder="Describe how you are feeling, mobility progress, appetite, medications, or any questions for your specialist..."
              value={recoveryNotes}
              onChange={(e) => setRecoveryNotes(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-white border border-surface-400 hover:border-surface-600 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors"
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-surface-100">
            <Button type="button" variant="secondary" onClick={closeModal}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={woundStatus === 'DRAINAGE_FEVER' || painScore >= 9 ? 'danger' : 'primary'}
              isLoading={isSubmittingFollowUp}
            >
              {woundStatus === 'DRAINAGE_FEVER' || painScore >= 9
                ? 'Log Check-In for Doctor Alert'
                : 'Submit Recovery Check-In'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
