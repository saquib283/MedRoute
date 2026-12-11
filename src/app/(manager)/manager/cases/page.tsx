'use client';

/**
 * Afzal Healthcare — Manager Case Files Pipeline Board
 * Tab-filtered pipeline with contextual stage guardrails and quick triage pane.
 */

import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge, CaseStatusBadge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { CASE_STATUS_ORDER, CASE_PHASE_GROUPS, getCasePhaseIndex } from '@/lib/constants';
import { validateCaseStatusTransition } from '@/lib/validation/lifecycle-schemas';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  MessageSquare,
  MoreVertical,
  Plane,
  Receipt,
  Route,
  Search,
} from 'lucide-react';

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

interface Case {
  id: string;
  patientId: string;
  managerId: string | null;
  status: string;
  notes: string | null;
  isUrgent: boolean;
  escalationNote: string | null;
  createdAt: string;
  lastUpdatedAt: string;
  patient: {
    dob: string;
    nationality: string;
    user: {
      fullName: string;
      email: string;
    };
  };
}

interface CaseGateSnapshot {
  caseId: string;
  hasVerifiedPassport: boolean;
  hasClearedFitToFly: boolean;
  unpaidBillCount: number;
  documentCount: number;
}

export default function CasesPipeline() {
  const locale = useLocale();
  const t = useTranslations('portals.manager.cases');
  const tWorkspace = useTranslations('clinical.clinicalWorkspace');
  const tDocs = useTranslations('clinical.documentsPanel');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const [cases, setCases] = useState<Case[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [editingCase, setEditingCase] = useState<Case | null>(null);
  const [openMenuCaseId, setOpenMenuCaseId] = useState<string | null>(null);
  const openMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuCaseId) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (openMenuRef.current && !openMenuRef.current.contains(e.target as Node)) {
        setOpenMenuCaseId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuCaseId(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuCaseId]);

  // Form fields
  const [caseNotes, setCaseNotes] = useState('');
  const [isUrgent, setIsUrgent] = useState(false);
  const [escalationNote, setEscalationNote] = useState('');
  const [escalationLatchedOpen, setEscalationLatchedOpen] = useState(false);
  const [targetStatus, setTargetStatus] = useState<string>('INQUIRY_RECEIVED');
  const [overrideReason, setOverrideReason] = useState('');
  const [showStagePicker, setShowStagePicker] = useState(false);
  const [gateSnapshot, setGateSnapshot] = useState<CaseGateSnapshot | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingSaveConfirm, setPendingSaveConfirm] = useState<{
    caseRecord: Case;
    isClosing: boolean;
    isRollback: boolean;
    isOverride: boolean;
    isStatusChange: boolean;
    isUrgencyChange: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadCases() {
      try {
        const res = await fetch('/api/v1/manager/cases');
        if (res.ok && !cancelled) {
          const data = await res.json();
          if (!cancelled) {
            setCases(data.cases);
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to load cases:', err);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    const timer = setTimeout(() => {
      void loadCases();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!editingCase) {
      setGateSnapshot(null);
      return;
    }
    const activeCaseId = editingCase.id;
    let cancelled = false;

    async function loadGateSnapshot() {
      try {
        const res = await fetch(`/api/v1/cases/${activeCaseId}/lifecycle`);
        const json = await res.json().catch(() => null);
        if (cancelled || !res.ok || !json?.success || !json.data) return;

        const docs: Array<{ category?: string; verificationStatus?: string }> = Array.isArray(
          json.data.documents
        )
          ? json.data.documents
          : [];
        const hasVerifiedPassport = docs.some(
          (d) => d.category === 'PASSPORT' && d.verificationStatus === 'VERIFIED'
        );
        const hasClearedFitToFly = Boolean(
          json.data.case?.fitToFlyClearance?.isCleared === true
        );
        const unpaidBillCount =
          typeof json.data.unpaidBillCount === 'number' ? json.data.unpaidBillCount : 0;

        setGateSnapshot({
          caseId: activeCaseId,
          hasVerifiedPassport,
          hasClearedFitToFly,
          unpaidBillCount,
          documentCount: docs.length,
        });
      } catch {
        // Fallback to server-side validation if lifecycle prefetch fails
      }
    }

    void loadGateSnapshot();
    return () => {
      cancelled = true;
    };
  }, [editingCase]);

  const selectCaseForEdit = (c: Case) => {
    setEditingCase(c);
    setCaseNotes(c.notes || '');
    setIsUrgent(c.isUrgent);
    setEscalationNote(c.escalationNote || '');
    setEscalationLatchedOpen(Boolean(c.escalationNote && c.escalationNote.trim()));
    setTargetStatus(c.status);
    setOverrideReason('');
    setShowStagePicker(false);
    setErrorMsg(null);
    setPendingSaveConfirm(null);
  };

  const currentCaseStatus = editingCase?.status ?? '';
  const isClosed = currentCaseStatus === 'CLOSED';
  const currentPhaseIdx = getCasePhaseIndex(currentCaseStatus || 'INQUIRY_RECEIVED');

  const recommendedNextStatus = useMemo(() => {
    if (!currentCaseStatus) return null;
    const idx = CASE_STATUS_ORDER.indexOf(
      currentCaseStatus as (typeof CASE_STATUS_ORDER)[number]
    );
    if (idx >= 0 && idx < CASE_STATUS_ORDER.length - 1) {
      return CASE_STATUS_ORDER[idx + 1];
    }
    return null;
  }, [currentCaseStatus]);

  const activeGateState = useMemo(() => {
    if (gateSnapshot && editingCase && gateSnapshot.caseId === editingCase.id) {
      return gateSnapshot;
    }
    return {
      hasVerifiedPassport: true,
      hasClearedFitToFly: currentCaseStatus === 'FIT_TO_FLY_CLEARED' || currentCaseStatus === 'REMOTE_REHAB',
      unpaidBillCount: 0,
      documentCount: 0,
    };
  }, [gateSnapshot, editingCase, currentCaseStatus]);

  const rawGuardWithoutOverride = useMemo(() => {
    if (!currentCaseStatus) return { ok: true as const };
    return validateCaseStatusTransition({
      currentStatus: currentCaseStatus,
      nextStatus: targetStatus,
      hasVerifiedPassport: activeGateState.hasVerifiedPassport,
      hasClearedFitToFly: activeGateState.hasClearedFitToFly,
      unpaidBillCount: activeGateState.unpaidBillCount,
      overrideReason: null,
    });
  }, [currentCaseStatus, targetStatus, activeGateState]);

  const liveTransitionGuard = useMemo(() => {
    if (!currentCaseStatus) return { ok: true as const };
    if (currentCaseStatus === 'CLOSED' && targetStatus !== 'CLOSED') {
      return {
        ok: false as const,
        message: tWorkspace('guardrails.managerClosedLocked'),
      };
    }
    const effectiveEscalationNote =
      isUrgent || escalationLatchedOpen || Boolean(escalationNote.trim())
        ? escalationNote.trim()
        : '';
    const rawResult = validateCaseStatusTransition({
      currentStatus: currentCaseStatus,
      nextStatus: targetStatus,
      hasVerifiedPassport: activeGateState.hasVerifiedPassport,
      hasClearedFitToFly: activeGateState.hasClearedFitToFly,
      unpaidBillCount: activeGateState.unpaidBillCount,
      overrideReason: overrideReason.trim() || effectiveEscalationNote || null,
    });
    if (rawResult.ok) return rawResult;
    const translatedKey = GUARDRAIL_MSG_TO_KEY[rawResult.message];
    return {
      ok: false as const,
      message: translatedKey ? tWorkspace(translatedKey) : rawResult.message,
    };
  }, [
    currentCaseStatus,
    targetStatus,
    activeGateState,
    overrideReason,
    escalationNote,
    isUrgent,
    escalationLatchedOpen,
    tWorkspace,
  ]);

  const executeUpdateCase = async () => {
    if (!editingCase) return;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/v1/manager/cases', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId: editingCase.id,
          status: targetStatus,
          notes: caseNotes,
          isUrgent,
          escalationNote: escalationNote.trim() || null,
          ...(overrideReason.trim() ? { overrideReason: overrideReason.trim() } : {}),
        }),
      });

      const data = await res.json();
      if (res.ok) {
        setCases((prev) =>
          prev.map((c) => (c.id === editingCase.id ? { ...c, ...data.case } : c))
        );
        toast.success(t('updateSuccess'));
        setEditingCase(null);
        setOverrideReason('');
        setShowStagePicker(false);
      } else {
        const msg = translateApiError(data, tErrors, t('updateFailed'));
        setErrorMsg(msg);
        toast.error(msg);
      }
    } catch (err) {
      console.error('Failed to update case file:', err);
      setErrorMsg(t('updateFailed'));
      toast.error(t('updateFailed'));
    } finally {
      setSubmitting(false);
      setPendingSaveConfirm(null);
    }
  };

  const handleUpdateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCase) return;

    if (!liveTransitionGuard.ok) {
      setErrorMsg(liveTransitionGuard.message);
      toast.error(liveTransitionGuard.message, tWorkspace('toasts.guardrailTitle'));
      return;
    }

    const currentIdx = CASE_STATUS_ORDER.indexOf(
      editingCase.status as (typeof CASE_STATUS_ORDER)[number]
    );
    const nextIdx = CASE_STATUS_ORDER.indexOf(
      targetStatus as (typeof CASE_STATUS_ORDER)[number]
    );
    const isRollback = currentIdx >= 0 && nextIdx >= 0 && nextIdx < currentIdx;
    const isClosing = targetStatus === 'CLOSED' && editingCase.status !== 'CLOSED';
    const isStatusChange = targetStatus !== editingCase.status;
    const isUrgencyChange =
      isUrgent !== editingCase.isUrgent ||
      escalationNote.trim() !== (editingCase.escalationNote || '').trim();
    const isOverride = Boolean(overrideReason.trim());

    if (isStatusChange || isUrgencyChange || isOverride) {
      setPendingSaveConfirm({
        caseRecord: editingCase,
        isClosing,
        isRollback,
        isOverride,
        isStatusChange,
        isUrgencyChange,
      });
      return;
    }

    await executeUpdateCase();
  };

  const tabs: { key: string; label: string; statuses: readonly string[] | null }[] = [
    { key: 'ALL', label: t('allCasesTab'), statuses: null },
    ...CASE_PHASE_GROUPS.map((g) => ({
      key: g.key,
      label: t(`phases.${g.key}`),
      statuses: g.statuses,
    })),
  ];

  const activePhase = CASE_PHASE_GROUPS.find((g) => g.key === activeTab);
  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cases.filter((c) => {
      if (activePhase && !(activePhase.statuses as readonly string[]).includes(c.status)) return false;
      if (urgentOnly && !c.isUrgent) return false;
      if (!q) return true;
      return (
        c.patient.user.fullName.toLowerCase().includes(q) ||
        c.patient.nationality.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q)
      );
    });
  }, [cases, activePhase, urgentOnly, searchQuery]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="flex flex-col items-center gap-3">
          <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-medium text-surface-500">{t('loading')}</span>
        </div>
      </div>
    );
  }

  const showEscalationField =
    isUrgent || Boolean(escalationNote.trim()) || escalationLatchedOpen;

  const confirmDialogConfig = pendingSaveConfirm
    ? (() => {
        const fromLabel = localizeEnumLabel(pendingSaveConfirm.caseRecord.status, tEnums, 'status');
        const toLabel = localizeEnumLabel(targetStatus, tEnums, 'status');
        const details: ConfirmDialogDetail[] = [
          { label: t('detailCaseRef'), value: pendingSaveConfirm.caseRecord.id },
          {
            label: t('patientLabel'),
            value: pendingSaveConfirm.caseRecord.patient.user.fullName,
          },
        ];

        if (pendingSaveConfirm.isStatusChange) {
          details.push({
            label: tWorkspace('confirm.transitionLabel'),
            value: `${fromLabel} → ${toLabel}`,
          });
        } else {
          details.push({
            label: t('detailNewStatus'),
            value: toLabel,
          });
        }

        if (pendingSaveConfirm.isUrgencyChange) {
          details.push({
            label: tWorkspace('confirm.urgencyStatusLabel'),
            value: isUrgent
              ? tWorkspace('confirm.urgentActiveValue')
              : tWorkspace('confirm.urgentNormalValue'),
          });
        }

        if (escalationNote.trim()) {
          details.push({
            label: t('detailEscalationNote'),
            value: escalationNote.trim(),
          });
        }

        if (overrideReason.trim()) {
          details.push({
            label: tWorkspace('confirm.overrideReasonLabel'),
            value: overrideReason.trim(),
          });
        }

        const title = pendingSaveConfirm.isClosing
          ? t('confirmCloseTitle')
          : pendingSaveConfirm.isRollback
          ? tWorkspace('confirm.rollbackTitle')
          : pendingSaveConfirm.isOverride
          ? tWorkspace('confirm.overrideTitle')
          : pendingSaveConfirm.isStatusChange
          ? tWorkspace('confirm.transitionTitle')
          : isUrgent || Boolean(escalationNote.trim())
          ? t('confirmEscalateTitle')
          : tWorkspace('confirm.urgentChangeTitle');

        const message = pendingSaveConfirm.isClosing
          ? t('confirmCloseMsg')
          : pendingSaveConfirm.isRollback
          ? tWorkspace('confirm.rollbackMessage')
          : pendingSaveConfirm.isOverride
          ? tWorkspace('confirm.overrideMessage')
          : pendingSaveConfirm.isStatusChange
          ? tWorkspace('confirm.transitionMessage')
          : isUrgent || Boolean(escalationNote.trim())
          ? t('confirmEscalateMsg')
          : tWorkspace('confirm.urgentChangeMessage');

        const confirmLabel = pendingSaveConfirm.isClosing
          ? t('confirmCloseBtn')
          : pendingSaveConfirm.isStatusChange || pendingSaveConfirm.isOverride
          ? tWorkspace('confirm.saveStatusConfirmBtn')
          : isUrgent || Boolean(escalationNote.trim())
          ? t('confirmEscalateBtn')
          : tWorkspace('confirm.saveStatusConfirmBtn');

        const variant: 'danger' | 'warning' | 'primary' = pendingSaveConfirm.isClosing
          ? 'danger'
          : pendingSaveConfirm.isRollback ||
            pendingSaveConfirm.isOverride ||
            (pendingSaveConfirm.isUrgencyChange && (isUrgent || Boolean(escalationNote.trim())))
          ? 'warning'
          : 'primary';

        return { title, message, details, confirmLabel, variant };
      })()
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <>
            <div className="relative w-full sm:w-64">
              <Search
                className="w-4 h-4 text-surface-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={t('searchAria')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full min-h-11 ps-9 pe-3 py-2 rounded-md border border-surface-400 bg-white text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>

            <button
              type="button"
              aria-pressed={urgentOnly}
              onClick={() => setUrgentOnly((v) => !v)}
              className={`min-h-11 px-3.5 rounded-md border text-xs font-medium transition-colors ${
                urgentOnly
                  ? 'bg-danger-50 text-danger-800 border-danger-300'
                  : 'bg-white text-surface-700 border-surface-400 hover:bg-surface-50'
              }`}
            >
              {t('urgentOnly')}
            </button>
          </>
        }
      />

      {/* Phase Tabs navigation — wraps cleanly with zero horizontal scroll */}
      <div className="border-b border-surface-200 flex flex-wrap items-center gap-1">
        {tabs.map((tab) => {
          const count = tab.statuses
            ? cases.filter((c) => tab.statuses!.includes(c.status)).length
            : cases.length;
          return (
            <button
              key={tab.key}
              type="button"
              className={`min-h-11 px-3 py-2 text-xs font-medium whitespace-nowrap border-b-2 transition-colors flex items-center gap-1.5 ${
                activeTab === tab.key
                  ? 'border-primary-600 text-primary-700'
                  : 'border-transparent text-surface-500 hover:text-surface-800'
              }`}
              onClick={() => setActiveTab(tab.key)}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 text-xs rounded font-medium tabular-nums ${
                  activeTab === tab.key
                    ? 'bg-primary-50 text-primary-700 border border-primary-200'
                    : 'bg-surface-100 text-surface-600'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Cases List */}
        <div className="xl:col-span-2 min-w-0 space-y-3.5">
          {filteredCases.length === 0 ? (
            <Card className="p-10 text-center">
              <p className="text-xs text-surface-500 font-medium">
                {t('emptyCases')}
              </p>
            </Card>
          ) : (
            filteredCases.map((c, idx) => {
              const flipMenuUp =
                filteredCases.length >= 3 && idx === filteredCases.length - 1;
              const isMenuOpen = openMenuCaseId === c.id;

              return (
                <Card
                  key={c.id}
                  className={`p-5 transition-colors relative ${
                    isMenuOpen ? 'z-20' : ''
                  } ${
                    c.isUrgent
                      ? 'border-danger-300 bg-danger-50/20'
                      : editingCase?.id === c.id
                      ? 'border-primary-400'
                      : 'hover:border-surface-300'
                  }`}
                >
                  <div className="flex justify-between items-start gap-4 flex-wrap sm:flex-nowrap">
                    <div className="min-w-0">
                      <div className="flex items-center flex-wrap gap-2">
                        <h2 className="font-semibold text-surface-900 text-sm sm:text-base">
                          <button
                            type="button"
                            onClick={() => selectCaseForEdit(c)}
                            className="min-h-10 inline-flex items-center text-start hover:text-primary-700 transition-colors focus-visible:underline"
                          >
                            {c.patient.user.fullName}
                          </button>
                        </h2>
                        <CaseStatusBadge status={c.status} />
                        {c.isUrgent && (
                          <span className="bg-danger-50 text-danger-800 border border-danger-200 text-xs px-2 py-0.5 rounded font-medium">
                            {t('urgentBadge')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-surface-500 mt-1">
                        {t('nationalityDob', {
                          nationality: c.patient.nationality,
                          dob: formatLocalizedDate(c.patient.dob, locale, 'short'),
                        })}
                      </p>
                    </div>
                    <div className="text-start sm:text-end shrink-0">
                      <p className="text-xs text-surface-500 font-medium">{t('lastActionLabel')}</p>
                      <p className="text-xs text-surface-700 mt-0.5 font-medium tabular-nums">
                        {formatLocalizedDate(c.lastUpdatedAt, locale, 'dateTime')}
                      </p>
                    </div>
                  </div>

                  {c.notes && (
                    <div className="mt-3 bg-surface-50 p-3 rounded-md border border-surface-200 text-xs text-surface-700 leading-relaxed break-words">
                      {c.notes}
                    </div>
                  )}

                  {c.escalationNote && (
                    <div className="mt-2 bg-danger-50/60 p-3 rounded-md border border-danger-200 text-xs text-danger-800 flex gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-danger-600" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="font-semibold">{t('escalationTagNotes')}</p>
                        <p className="mt-0.5 break-words">{c.escalationNote}</p>
                      </div>
                    </div>
                  )}

                  <div className="flex justify-between items-center mt-4 pt-3 border-t border-surface-200 text-xs gap-2 flex-wrap">
                    <span className="text-surface-500 font-mono text-xs truncate max-w-full sm:max-w-[260px]">
                      {t('caseIdPrefix', { id: c.id })}
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link
                        href={`/manager/cases/${c.id}`}
                        className="inline-flex items-center justify-center min-h-11 px-3.5 text-xs font-medium rounded-md bg-primary-600 text-white hover:bg-primary-700 border border-primary-700/20 shadow-2xs transition-colors"
                      >
                        {t('openCaseWorkspace')}
                      </Link>
                      <Button type="button" size="sm" variant="secondary" onClick={() => selectCaseForEdit(c)}>
                        {t('quickEdit')}
                      </Button>
                      <div
                        className="relative"
                        ref={isMenuOpen ? openMenuRef : undefined}
                      >
                        <button
                          type="button"
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                          aria-label={t('moreActionsAria', { name: c.patient.user.fullName })}
                          onClick={() =>
                            setOpenMenuCaseId((prev) => (prev === c.id ? null : c.id))
                          }
                          className="inline-flex items-center justify-center min-h-11 w-11 rounded-md border border-surface-300 bg-white text-surface-600 hover:bg-surface-50 hover:text-surface-900 transition-colors"
                        >
                          <MoreVertical className="w-4 h-4" aria-hidden="true" />
                        </button>
                        {isMenuOpen && (
                          <div
                            role="menu"
                            aria-label={t('quickJumpsAria', { name: c.patient.user.fullName })}
                            className={`absolute right-0 z-30 w-52 rounded-lg border border-surface-200 bg-white shadow-lg py-1 ${
                              flipMenuUp ? 'bottom-full mb-1' : 'top-full mt-1'
                            }`}
                          >
                            <Link
                              role="menuitem"
                              href={`/manager/cases/${c.id}?tab=treatment_plan`}
                              onClick={() => setOpenMenuCaseId(null)}
                              className="flex items-center gap-2.5 min-h-11 px-3 text-xs font-medium text-surface-700 hover:bg-surface-50 hover:text-surface-900 transition-colors"
                            >
                              <FileText className="w-4 h-4 text-surface-500" aria-hidden="true" />
                              <span>{t('menuTreatmentPlan')}</span>
                            </Link>
                            <Link
                              role="menuitem"
                              href={`/manager/cases/${c.id}?tab=visa_travel`}
                              onClick={() => setOpenMenuCaseId(null)}
                              className="flex items-center gap-2.5 min-h-11 px-3 text-xs font-medium text-surface-700 hover:bg-surface-50 hover:text-surface-900 transition-colors"
                            >
                              <Plane className="w-4 h-4 text-surface-500" aria-hidden="true" />
                              <span>{t('menuVisaTravel')}</span>
                            </Link>
                            <Link
                              role="menuitem"
                              href={`/manager/cases/${c.id}/pathway`}
                              onClick={() => setOpenMenuCaseId(null)}
                              className="flex items-center gap-2.5 min-h-11 px-3 text-xs font-medium text-surface-700 hover:bg-surface-50 hover:text-surface-900 transition-colors"
                            >
                              <Route className="w-4 h-4 text-surface-500" aria-hidden="true" />
                              <span>{t('menuClinicalPathway')}</span>
                            </Link>
                            <Link
                              role="menuitem"
                              href={`/manager/cases/${c.id}?tab=discharge_followup`}
                              onClick={() => setOpenMenuCaseId(null)}
                              className="flex items-center gap-2.5 min-h-11 px-3 text-xs font-medium text-surface-700 hover:bg-surface-50 hover:text-surface-900 transition-colors"
                            >
                              <Receipt className="w-4 h-4 text-surface-500" aria-hidden="true" />
                              <span>{t('menuBillingDischarge')}</span>
                            </Link>
                            <Link
                              role="menuitem"
                              href="/manager/chat"
                              onClick={() => setOpenMenuCaseId(null)}
                              className="flex items-center gap-2.5 min-h-11 px-3 text-xs font-medium text-surface-700 hover:bg-surface-50 hover:text-surface-900 border-t border-surface-100 transition-colors"
                            >
                              <MessageSquare className="w-4 h-4 text-surface-500" aria-hidden="true" />
                              <span>{t('menuMessages')}</span>
                            </Link>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>

        {/* Quick Triage Side Pane */}
        <div className="xl:col-span-1 min-w-0">
          {editingCase ? (
            <Card className="p-5 space-y-4 sticky top-6">
              <div className="flex justify-between items-center pb-3 border-b border-surface-200 gap-2">
                <h2 className="font-semibold text-surface-900 text-sm sm:text-base">
                  {t('modifyTitle')}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingCase(null)}
                  className="min-h-10 px-2 rounded-md text-surface-500 hover:text-surface-800 hover:bg-surface-100 text-xs font-medium transition-colors"
                >
                  {t('clearSelection')}
                </button>
              </div>

              <form onSubmit={handleUpdateCase} className="space-y-4 text-xs">
                {/* Patient Summary & Workspace Quick Links */}
                <div className="bg-surface-50 p-3 rounded-md border border-surface-200 space-y-2.5">
                  <div className="min-w-0">
                    <p className="text-surface-500 font-medium">{t('patientLabel')}</p>
                    <p className="text-sm font-semibold text-surface-900 mt-0.5 truncate">
                      {editingCase.patient.user.fullName}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Link
                      href={`/manager/cases/${editingCase.id}`}
                      className="inline-flex items-center justify-center min-h-10 px-2.5 text-xs font-medium rounded-md bg-primary-600 text-white hover:bg-primary-700 border border-primary-700/20 shadow-2xs transition-colors"
                    >
                      {t('linkWorkspace')}
                    </Link>
                    <Link
                      href={`/manager/cases/${editingCase.id}/pathway`}
                      className="inline-flex items-center justify-center min-h-10 px-2.5 text-xs font-medium rounded-md bg-primary-50 text-primary-700 hover:bg-primary-100 border border-primary-200 transition-colors"
                    >
                      {t('linkPathway')}
                    </Link>
                    <Link
                      href={`/manager/cases/${editingCase.id}?tab=treatment_plan`}
                      className="inline-flex items-center justify-center min-h-10 px-2.5 text-xs font-medium rounded-md bg-white text-surface-700 hover:bg-surface-50 border border-surface-300 transition-colors"
                    >
                      {t('linkPlan')}
                    </Link>
                    <Link
                      href={`/manager/cases/${editingCase.id}?tab=discharge_followup`}
                      className="inline-flex items-center justify-center min-h-10 px-2.5 text-xs font-medium rounded-md bg-white text-surface-700 hover:bg-surface-50 border border-surface-300 transition-colors"
                    >
                      {t('linkBilling')}
                    </Link>
                  </div>
                </div>

                {/* Contextual & Guarded Pipeline Stage Selector */}
                <div className="p-3 rounded-md bg-surface-50 border border-surface-200 space-y-3">
                  <div>
                    <span className="text-xs font-medium text-surface-500 block">
                      {tWorkspace('triage.currentStageLabel')} ·{' '}
                      {t(`phases.${CASE_PHASE_GROUPS[currentPhaseIdx].key}`)}
                    </span>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <CaseStatusBadge status={currentCaseStatus} />
                      {targetStatus !== currentCaseStatus && (
                        <>
                          <ArrowRight className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />
                          <CaseStatusBadge status={targetStatus} />
                        </>
                      )}
                    </div>
                  </div>

                  {/* 6-Phase Visual Progress Bar */}
                  <div className="grid grid-cols-6 gap-1" aria-hidden="true">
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

                  {/* Recommended Next Stage Quick Button */}
                  {recommendedNextStatus && !isClosed && (
                    <div className="p-2.5 rounded-md bg-white border border-surface-200 space-y-2">
                      <div className="min-w-0">
                        <span className="text-xs font-medium text-surface-500 block">
                          {tWorkspace('triage.recommendedNextLabel')}
                        </span>
                        <span className="text-xs font-semibold text-surface-900 block mt-0.5">
                          {localizeEnumLabel(recommendedNextStatus, tEnums, 'status')}
                        </span>
                      </div>
                      {targetStatus === recommendedNextStatus ? (
                        <Badge variant="info" size="sm" dot>
                          {tWorkspace('triage.nextStageSelectedBadge')}
                        </Badge>
                      ) : (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          fullWidth
                          onClick={() => setTargetStatus(recommendedNextStatus)}
                        >
                          {tWorkspace('triage.selectNextStageBtn', {
                            stage: localizeEnumLabel(recommendedNextStatus, tEnums, 'status'),
                          })}
                        </Button>
                      )}
                    </div>
                  )}

                  {isClosed ? (
                    <p className="text-xs text-surface-500">
                      {tWorkspace('triage.closedLockedHelper')}
                    </p>
                  ) : (
                    <div>
                      <button
                        type="button"
                        aria-expanded={showStagePicker}
                        onClick={() => setShowStagePicker((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 min-h-10 text-xs font-medium text-primary-700 hover:text-primary-800 transition-colors"
                      >
                        {showStagePicker ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {showStagePicker
                            ? tWorkspace('triage.hideStageListBtn')
                            : tWorkspace('triage.chooseOtherStageBtn')}
                        </span>
                      </button>

                      {showStagePicker && (
                        <div className="mt-2.5 space-y-2.5 pt-2.5 border-t border-surface-200">
                          {CASE_PHASE_GROUPS.map((group) => (
                            <div key={group.key} className="space-y-1">
                              <span className="text-xs font-medium text-surface-500 block">
                                {t(`phases.${group.key}`)}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {group.statuses.map((st) => {
                                  const isSelected = targetStatus === st;
                                  const isCurrent = currentCaseStatus === st;
                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() => setTargetStatus(st)}
                                      className={`min-h-10 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                                        isSelected
                                          ? 'bg-primary-600 text-white border-primary-600'
                                          : isCurrent
                                          ? 'bg-primary-50 text-primary-800 border-primary-200'
                                          : 'bg-white text-surface-700 border-surface-300 hover:bg-surface-100'
                                      }`}
                                    >
                                      {localizeEnumLabel(st, tEnums, 'status')}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Inline Guardrail Alert */}
                {!liveTransitionGuard.ok && (
                  <div
                    role="alert"
                    className="p-3 rounded-md bg-warning-50 border border-warning-200 text-warning-900 text-xs flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-warning-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-semibold">{tWorkspace('triage.guardrailActiveTitle')}</p>
                      <p className="text-warning-800 leading-relaxed">{liveTransitionGuard.message}</p>
                    </div>
                  </div>
                )}

                {!isClosed && (!rawGuardWithoutOverride.ok || Boolean(overrideReason.trim())) && (
                  <Input
                    label={tWorkspace('triage.overrideField')}
                    type="text"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder={tWorkspace('triage.overridePlaceholder')}
                    helperText={tWorkspace('triage.overrideHelper')}
                  />
                )}

                {/* Case Assessment Notes */}
                <div className="space-y-1">
                  <label htmlFor="notes" className="font-medium text-surface-700 block">
                    {t('notesLabel')}
                  </label>
                  <textarea
                    id="notes"
                    rows={3}
                    className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none"
                    placeholder={t('notesPlaceholder')}
                    value={caseNotes}
                    onChange={(e) => setCaseNotes(e.target.value)}
                  />
                </div>

                {/* Urgent Checkbox & Progressive Disclosure Escalation Note */}
                <div className="space-y-2">
                  <label htmlFor="isUrgent" className="min-h-11 flex items-center gap-2.5 py-1 cursor-pointer">
                    <input
                      type="checkbox"
                      id="isUrgent"
                      className="w-4 h-4 rounded border-surface-400 accent-primary-600"
                      checked={isUrgent}
                      onChange={(e) => setIsUrgent(e.target.checked)}
                    />
                    <span className="font-medium text-surface-800">
                      {t('flagUrgentLabel')}
                    </span>
                  </label>

                  {showEscalationField && (
                    <div className="space-y-1">
                      <label htmlFor="escalation" className="font-medium text-danger-800 block">
                        {t('escalationLabel')}
                      </label>
                      <textarea
                        id="escalation"
                        rows={2}
                        className="w-full p-2.5 rounded-md border border-danger-300 bg-danger-50/40 text-danger-900 placeholder:text-danger-700/70 focus:border-danger-500 focus:outline-none"
                        placeholder={t('escalationPlaceholder')}
                        value={escalationNote}
                        onChange={(e) => {
                          setEscalationNote(e.target.value);
                          if (e.target.value.trim()) {
                            setEscalationLatchedOpen(true);
                          }
                        }}
                        onBlur={() => {
                          if (!escalationNote.trim()) {
                            setEscalationLatchedOpen(false);
                          }
                        }}
                      />
                    </div>
                  )}
                </div>

                {errorMsg && (
                  <div role="alert" className="p-3 rounded-md bg-danger-50 border border-danger-200 text-danger-800 text-xs font-medium">
                    {errorMsg}
                  </div>
                )}

                <div className="pt-1">
                  <Button
                    className="w-full"
                    type="submit"
                    disabled={submitting || !liveTransitionGuard.ok}
                  >
                    {submitting ? t('savingBtn') : t('saveBtn')}
                  </Button>
                </div>
              </form>

              {/* Dedicated Full-Tab Link for Case Documents & Visa Letters */}
              <div className="pt-3 border-t border-surface-200">
                <Link
                  href={`/manager/cases/${editingCase.id}?tab=visa_travel`}
                  className="w-full min-h-11 px-3 py-2.5 rounded-md border border-surface-300 bg-surface-50 hover:bg-surface-100 text-surface-800 flex items-center justify-between gap-2.5 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Plane className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-surface-900 block truncate">
                        {tDocs('title')}
                      </span>
                      <span className="text-xs text-surface-500 block truncate">
                        {gateSnapshot && gateSnapshot.caseId === editingCase.id
                          ? gateSnapshot.documentCount === 1
                            ? tDocs('documentsCountOne')
                            : tDocs('documentsCountMany', { count: gateSnapshot.documentCount })
                          : tWorkspace('tabs.visa_travel')}
                      </span>
                    </div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                </Link>
              </div>
            </Card>
          ) : (
            <Card className="bg-surface-50 border border-dashed border-surface-400 text-center py-16 px-6 shadow-none sticky top-6">
              <FileText className="w-9 h-9 text-surface-500 mx-auto mb-3" strokeWidth={1.5} aria-hidden="true" />
              <h2 className="text-sm font-semibold text-surface-700 mb-1">{t('noCaseTitle')}</h2>
              <p className="text-xs text-surface-500 max-w-xs mx-auto">
                {t('noCaseSubtitle')}
              </p>
            </Card>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingSaveConfirm)}
        title={confirmDialogConfig?.title ?? ''}
        message={confirmDialogConfig?.message ?? ''}
        details={confirmDialogConfig?.details}
        confirmLabel={confirmDialogConfig?.confirmLabel}
        variant={confirmDialogConfig?.variant ?? 'primary'}
        loading={submitting}
        onConfirm={() => void executeUpdateCase()}
        onCancel={() => setPendingSaveConfirm(null)}
      />
    </div>
  );
}
