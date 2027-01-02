'use client';

/**
 * Afzal Healthcare — Admin Cases Management
 * Full case oversight with search, filters, status transitions, and manager reassignment.
 */

import { useState, useEffect, useCallback, useMemo, useId } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { RowActionsMenu } from '@/components/ui/RowActionsMenu';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { CASE_STATUS_ORDER } from '@/lib/constants';
import { validateCaseStatusTransition } from '@/lib/validation/lifecycle-schemas';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { AlertTriangle, ExternalLink, FileCheck2, Settings2 } from 'lucide-react';

interface AdminCase {
  id: string;
  status: string;
  carePathType?: string | null;
  unpaidInvoicesCount?: number;
  isUrgent: boolean;
  escalationNote: string | null;
  notes: string | null;
  createdAt: string;
  patient: { user: { fullName: string; email: string } };
  manager: { id: string; fullName: string } | null;
  _count: { appointments: number };
}

interface ManagerOption { id: string; fullName: string; }

const STATUS_OPTIONS = CASE_STATUS_ORDER;
const STATUS_BADGE: Record<string, 'primary' | 'warning' | 'success' | 'danger' | 'info' | 'default'> = {
  INQUIRY_RECEIVED: 'info',
  UNDER_REVIEW: 'warning',
  PRE_OP_CLEARANCE: 'info',
  PLAN_CONFIRMED: 'primary',
  IN_TREATMENT: 'warning',
  ICU_RECOVERY: 'danger',
  WARD_RECOVERY: 'warning',
  POST_TREATMENT: 'success',
  OUTPATIENT_RECUPERATION: 'info',
  FIT_TO_FLY_CLEARED: 'success',
  REMOTE_REHAB: 'primary',
  CLOSED: 'default',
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

export default function AdminCasesPage() {
  const t = useTranslations('admin.cases');
  const tWorkspace = useTranslations('clinical.clinicalWorkspace');
  const tDocs = useTranslations('clinical.documentsPanel');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const notesFieldId = useId();
  const urgentCheckboxId = useId();
  const escalationFieldId = useId();
  const overrideFieldId = useId();

  const [cases, setCases] = useState<AdminCase[]>([]);
  const [managers, setManagers] = useState<ManagerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [managerFilter, setManagerFilter] = useState('');
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });

  // Quick-edit modal state
  const [selectedCase, setSelectedCase] = useState<AdminCase | null>(null);
  const [targetStatus, setTargetStatus] = useState<string>('INQUIRY_RECEIVED');
  const [isUrgent, setIsUrgent] = useState(false);
  const [escalationNote, setEscalationNote] = useState('');
  const [caseNotes, setCaseNotes] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [gateContext, setGateContext] = useState<{
    hasVerifiedPassport: boolean;
    hasClearedFitToFly: boolean;
    unpaidBillCount: number;
    unpaidInvoicesCount: number;
    carePathType: string | null;
  }>({
    hasVerifiedPassport: false,
    hasClearedFitToFly: false,
    unpaidBillCount: 0,
    unpaidInvoicesCount: 0,
    carePathType: null,
  });
  const [updating, setUpdating] = useState(false);
  const [pendingCaseMutation, setPendingCaseMutation] = useState<
    | {
        kind: 'QUICK_SAVE';
        caseItem: AdminCase;
        newStatus: string;
        newIsUrgent: boolean;
        newEscalationNote: string;
        newNotes: string;
        newOverrideReason: string;
      }
    | { kind: 'REASSIGN'; caseItem: AdminCase; newManagerId: string }
    | null
  >(null);

  const openQuickEditModal = (c: AdminCase) => {
    setSelectedCase(c);
    setTargetStatus(c.status);
    setIsUrgent(c.isUrgent);
    setEscalationNote(c.escalationNote || '');
    setCaseNotes(c.notes || '');
    setOverrideReason('');
    setGateContext({
      hasVerifiedPassport: false,
      hasClearedFitToFly: false,
      unpaidBillCount: 0,
      unpaidInvoicesCount: c.unpaidInvoicesCount ?? 0,
      carePathType: c.carePathType ?? null,
    });
    setPendingCaseMutation(null);
  };

  useEffect(() => {
    if (!selectedCase?.id) return;
    let cancelled = false;
    fetch(`/api/v1/cases/${selectedCase.id}/lifecycle`)
      .then((res) => res.json())
      .then((json) => {
        if (cancelled || !json.success || !json.data) return;
        const docs: Array<{ category: string; verificationStatus: string }> =
          json.data.documents || [];
        setGateContext({
          hasVerifiedPassport: docs.some(
            (d) => d.category === 'PASSPORT' && d.verificationStatus === 'VERIFIED'
          ),
          hasClearedFitToFly: Boolean(json.data.case?.fitToFlyClearance?.isCleared === true),
          unpaidBillCount: Number(json.data.unpaidBillCount || 0),
          unpaidInvoicesCount: Number(json.data.unpaidInvoicesCount ?? 0),
          carePathType:
            typeof json.data.case?.carePathType === 'string'
              ? json.data.case.carePathType
              : null,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedCase?.id]);

  const fetchCases = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (statusFilter) params.set('status', statusFilter);
      if (urgentOnly) params.set('urgent', 'true');
      if (search) params.set('search', search);
      if (managerFilter) params.set('managerId', managerFilter);
      const res = await fetch(`/api/v1/admin/cases?${params}`);
      const data = await res.json();
      if (data.success) { setCases(data.data.cases); setPagination(data.data.pagination); }
    } catch (err) { console.error(err); } finally { setLoading(false); }
  }, [statusFilter, urgentOnly, search, managerFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchCases();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchCases]);

  useEffect(() => {
    fetch('/api/v1/admin/users?role=MANAGER&limit=100')
      .then(r => r.json())
      .then(d => { if (d.success) setManagers(d.data.users.map((u: { id: string; fullName: string }) => ({ id: u.id, fullName: u.fullName }))); })
      .catch(() => {});
  }, []);

  const rawGuardWithoutOverride = useMemo(() => {
    if (!selectedCase) return { ok: true as const };
    return validateCaseStatusTransition({
      currentStatus: selectedCase.status,
      nextStatus: targetStatus,
      carePathType: gateContext.carePathType ?? selectedCase.carePathType ?? null,
      isAdmin: true,
      hasVerifiedPassport: gateContext.hasVerifiedPassport,
      hasClearedFitToFly: gateContext.hasClearedFitToFly,
      unpaidBillCount: gateContext.unpaidBillCount,
      unpaidInvoicesCount: gateContext.unpaidInvoicesCount,
      overrideReason: null,
    });
  }, [selectedCase, targetStatus, gateContext]);

  const liveTransitionGuard = useMemo(() => {
    if (!selectedCase) return { ok: true as const };
    const rawResult = validateCaseStatusTransition({
      currentStatus: selectedCase.status,
      nextStatus: targetStatus,
      carePathType: gateContext.carePathType ?? selectedCase.carePathType ?? null,
      isAdmin: true,
      hasVerifiedPassport: gateContext.hasVerifiedPassport,
      hasClearedFitToFly: gateContext.hasClearedFitToFly,
      unpaidBillCount: gateContext.unpaidBillCount,
      unpaidInvoicesCount: gateContext.unpaidInvoicesCount,
      overrideReason: overrideReason.trim() || null,
    });
    if (rawResult.ok) return rawResult;
    const translatedKey = GUARDRAIL_MSG_TO_KEY[rawResult.message];
    return {
      ok: false as const,
      message: translatedKey ? tWorkspace(translatedKey) : rawResult.message,
    };
  }, [selectedCase, targetStatus, gateContext, overrideReason, tWorkspace]);

  const executeCaseUpdate = async (payload: {
    caseId: string;
    newStatus: string;
    newIsUrgent: boolean;
    newEscalationNote: string;
    newNotes: string;
    newOverrideReason: string;
  }) => {
    setUpdating(true);
    try {
      const res = await fetch('/api/v1/admin/cases', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: payload.caseId,
          status: payload.newStatus,
          isUrgent: payload.newIsUrgent,
          escalationNote: payload.newEscalationNote.trim() || null,
          notes: payload.newNotes,
          ...(payload.newOverrideReason.trim()
            ? { overrideReason: payload.newOverrideReason.trim() }
            : {}),
        }),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data.error, tErrors, t('statusUpdateFailed')));
        return;
      }
      toast.success(
        t('statusUpdated', { status: localizeEnumLabel(payload.newStatus, tEnums, 'status') })
      );
      setSelectedCase(null);
      fetchCases(pagination.page);
    } catch {
      toast.error(t('caseUpdateFailed'));
    } finally {
      setUpdating(false);
      setPendingCaseMutation(null);
    }
  };

  const requestQuickSave = (overrideNextStatus?: string) => {
    if (!selectedCase) return;
    const desiredStatus = overrideNextStatus ?? targetStatus;
    const guard = validateCaseStatusTransition({
      currentStatus: selectedCase.status,
      nextStatus: desiredStatus,
      carePathType: gateContext.carePathType ?? selectedCase.carePathType ?? null,
      isAdmin: true,
      hasVerifiedPassport: gateContext.hasVerifiedPassport,
      hasClearedFitToFly: gateContext.hasClearedFitToFly,
      unpaidBillCount: gateContext.unpaidBillCount,
      unpaidInvoicesCount: gateContext.unpaidInvoicesCount,
      overrideReason: overrideReason.trim() || null,
    });

    if (!guard.ok) {
      if (overrideNextStatus) {
        setTargetStatus(overrideNextStatus);
      }
      const key = GUARDRAIL_MSG_TO_KEY[guard.message];
      toast.error(
        key ? tWorkspace(key) : guard.message,
        tWorkspace('toasts.guardrailTitle')
      );
      return;
    }

    const statusChanged = desiredStatus !== selectedCase.status;
    const urgencyChanged =
      isUrgent !== selectedCase.isUrgent ||
      escalationNote.trim() !== (selectedCase.escalationNote || '').trim();

    if (statusChanged || urgencyChanged) {
      setPendingCaseMutation({
        kind: 'QUICK_SAVE',
        caseItem: selectedCase,
        newStatus: desiredStatus,
        newIsUrgent: isUrgent,
        newEscalationNote: escalationNote,
        newNotes: caseNotes,
        newOverrideReason: overrideReason,
      });
      return;
    }

    void executeCaseUpdate({
      caseId: selectedCase.id,
      newStatus: desiredStatus,
      newIsUrgent: isUrgent,
      newEscalationNote: escalationNote,
      newNotes: caseNotes,
      newOverrideReason: overrideReason,
    });
  };

  const handleReassign = async (caseId: string, managerId: string) => {
    setUpdating(true);
    try {
      const res = await fetch('/api/v1/admin/cases', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: caseId, managerId: managerId || null }),
      });
      const data = await res.json();
      if (!data.success) { toast.error(translateApiError(data.error, tErrors, t('actionFailed'))); return; }
      toast.success(t('reassignedSuccess'));
      setSelectedCase(null);
      fetchCases(pagination.page);
    } catch { toast.error(t('reassignFailed')); } finally { setUpdating(false); setPendingCaseMutation(null); }
  };

  const getNextStatus = (current: string): string | null => {
    const idx = CASE_STATUS_ORDER.indexOf(current as typeof CASE_STATUS_ORDER[number]);
    if (idx < 0 || idx >= CASE_STATUS_ORDER.length - 1) return null;
    return CASE_STATUS_ORDER[idx + 1];
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">{t('title')}</h1>
          <p className="text-[13px] sm:text-sm text-surface-500 mt-1 leading-relaxed">{t('subtitle')}</p>
        </div>
        <Button
          variant="secondary"
          onClick={async () => {
            try {
              const params = new URLSearchParams();
              if (search) params.set('search', search);
              if (statusFilter) params.set('status', statusFilter);
              if (managerFilter) params.set('managerId', managerFilter);
              if (urgentOnly) params.set('urgent', 'true');
              const qs = params.toString();
              const res = await fetch(`/api/v1/admin/export/cases${qs ? `?${qs}` : ''}`);
              if (!res.ok) {
                const errJson = await res.json().catch(() => null);
                toast.error(translateApiError(errJson, tErrors, t('caseUpdateFailed')));
                return;
              }
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = `cases-export-${new Date().toISOString().split('T')[0]}.csv`;
              document.body.appendChild(link);
              link.click();
              link.remove();
              URL.revokeObjectURL(url);
              toast.success(t('exportStarted'));
            } catch {
              toast.error(t('caseUpdateFailed'));
            }
          }}
        >
          ↓ {t('exportCsvBtn')}
        </Button>
      </div>

      <Card padding="sm" className="flex flex-col sm:flex-row gap-3 items-center">
        <input
          type="text"
          aria-label={t('searchAria')}
          placeholder={t('searchPlaceholder')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full sm:flex-1 min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
        />
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: '', label: t('allStatuses') },
            ...STATUS_OPTIONS.map((s) => ({ value: s, label: localizeEnumLabel(s, tEnums, 'status') }))
          ]}
          placeholder={t('allStatuses')}
          className="w-full sm:w-48"
        />
        <Select
          value={managerFilter}
          onChange={setManagerFilter}
          options={[
            { value: '', label: t('allCoordinators') },
            ...managers.map((m) => ({ value: m.id, label: m.fullName }))
          ]}
          placeholder={t('allCoordinators')}
          className="w-full sm:w-48"
        />
        <label className="flex items-center gap-2 min-h-11 px-2 text-sm font-medium text-surface-700 whitespace-nowrap self-start sm:self-center cursor-pointer">
          <input type="checkbox" checked={urgentOnly} onChange={(e) => setUrgentOnly(e.target.checked)} className="w-4 h-4 rounded accent-primary-600" /> {t('urgentLabel')}
        </label>
      </Card>

      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16"><div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead className="px-5">{t('thPatient')}</TableHead>
                <TableHead className="px-5">{t('thCoordinator')}</TableHead>
                <TableHead className="px-5">{t('thStatus')}</TableHead>
                <TableHead className="px-5">{t('thAppts')}</TableHead>
                <TableHead className="px-5">{t('thCreated')}</TableHead>
                <TableHead className="px-5">{t('thFlags')}</TableHead>
                <TableHead align="end" className="px-5">{t('thActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cases.length === 0 ? (
                <TableRow hover={false}>
                  <TableCell colSpan={7} align="center" className="px-5 py-12 text-surface-500">{t('empty')}</TableCell>
                </TableRow>
              ) : (
                cases.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell dataLabel={t('thPatient')} className="px-5 py-3.5">
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-medium text-surface-900">{c.patient.user.fullName}</p>
                        <p className="text-xs text-surface-500">{c.patient.user.email}</p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('thCoordinator')} className="px-5 py-3.5 text-surface-600">{c.manager?.fullName || '—'}</TableCell>
                    <TableCell dataLabel={t('thStatus')} className="px-5 py-3.5"><Badge variant={STATUS_BADGE[c.status] || 'default'}>{localizeEnumLabel(c.status, tEnums, 'status')}</Badge></TableCell>
                    <TableCell dataLabel={t('thAppts')} numeric className="px-5 py-3.5 text-surface-600">{c._count.appointments}</TableCell>
                    <TableCell dataLabel={t('thCreated')} numeric className="px-5 py-3.5 text-xs text-surface-600">{formatLocalizedDate(c.createdAt, locale, 'short')}</TableCell>
                    <TableCell dataLabel={t('thFlags')} className="px-5 py-3.5">
                      <div className="flex gap-1">
                        {c.isUrgent && <Badge variant="danger" dot>{t('urgentLabel')}</Badge>}
                        {c.escalationNote && <Badge variant="warning" dot>{t('escalatedBadge')}</Badge>}
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5">
                      <RowActionsMenu
                        ariaLabel={`${t('thActions')} — ${c.patient.user.fullName}`}
                        items={[
                          {
                            key: 'open',
                            label: t('openWorkspaceBtn'),
                            href: `/admin/cases/${c.id}`,
                            icon: <ExternalLink className="w-4 h-4 text-primary-600" />,
                            variant: 'primary',
                          },
                          {
                            key: 'manage',
                            label: t('manageBtn'),
                            icon: <Settings2 className="w-4 h-4 text-surface-500" />,
                            onClick: () => openQuickEditModal(c),
                          },
                        ]}
                      />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
        {pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm">
            <span className="text-surface-500 tabular-nums">{t('pageOf', { page: pagination.page, totalPages: pagination.totalPages })}</span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={pagination.page <= 1} onClick={() => fetchCases(pagination.page - 1)}>{t('previousBtn')}</Button>
              <Button variant="secondary" size="sm" disabled={pagination.page >= pagination.totalPages} onClick={() => fetchCases(pagination.page + 1)}>{t('nextBtn')}</Button>
            </div>
          </div>
        )}
      </Card>

      {/* Case Quick-Edit Modal */}
      <Modal
        open={Boolean(selectedCase)}
        onClose={() => {
          setPendingCaseMutation(null);
          setSelectedCase(null);
        }}
        preventClose={updating || Boolean(pendingCaseMutation)}
        title={t('modalTitle')}
        maxWidth="xl"
      >
        {selectedCase && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden">
              <div className="bg-white px-3.5 py-3">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('labelPatient')}</p>
                <p className="text-sm font-semibold text-surface-900 mt-0.5">{selectedCase.patient.user.fullName}</p>
                <p className="text-xs text-surface-500">{selectedCase.patient.user.email}</p>
              </div>
              <div className="bg-white px-3.5 py-3">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('labelCoordinator')}</p>
                <p className="text-sm text-surface-700 mt-0.5">{selectedCase.manager?.fullName || t('unassigned')}</p>
              </div>
              <div className="bg-white px-3.5 py-3">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('labelStatus')}</p>
                <p className="mt-1">
                  <Badge variant={STATUS_BADGE[selectedCase.status] || 'default'}>
                    {localizeEnumLabel(selectedCase.status, tEnums, 'status')}
                  </Badge>
                </p>
              </div>
              <div className="bg-white px-3.5 py-3">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('labelAppointments')}</p>
                <p className="text-sm text-surface-700 tabular-nums mt-0.5">{selectedCase._count.appointments}</p>
              </div>
            </div>

            {/* Reassign Coordinator */}
            <div className="space-y-2">
              <Select
                label={t('reassignCoordinatorLabel')}
                value={selectedCase.manager?.id || ''}
                onChange={(val) => {
                  if (val === (selectedCase.manager?.id || '')) return;
                  setPendingCaseMutation({
                    kind: 'REASSIGN',
                    caseItem: selectedCase,
                    newManagerId: val,
                  });
                }}
                options={[
                  { value: '', label: t('selectCoordinatorEmpty') },
                  ...managers.map((m) => ({ value: m.id, label: m.fullName })),
                ]}
                placeholder={t('selectCoordinatorPlaceholder')}
                disabled={updating}
              />
            </div>

            {/* Quick-Edit Stage, Notes & Urgency */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                requestQuickSave();
              }}
              className="pt-4 border-t border-surface-200 space-y-4"
            >
              <div className="space-y-2.5">
                <Select
                  label={tWorkspace('triage.lifecycleStatusField')}
                  value={targetStatus}
                  onChange={setTargetStatus}
                  options={STATUS_OPTIONS.map((s) => ({
                    value: s,
                    label: localizeEnumLabel(s, tEnums, 'status'),
                  }))}
                  disabled={updating}
                />

                {selectedCase.status !== 'CLOSED' && (() => {
                  const next = getNextStatus(selectedCase.status);
                  return next && targetStatus === selectedCase.status ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="w-full"
                      onClick={() => requestQuickSave(next)}
                      disabled={updating}
                    >
                      {t('moveToBtn', { status: localizeEnumLabel(next, tEnums, 'status') })}
                    </Button>
                  ) : null;
                })()}

                {!rawGuardWithoutOverride.ok && (
                  <div className="p-3 rounded-md bg-warning-50 border border-warning-200 space-y-2">
                    <div className="flex items-start gap-2 text-xs text-warning-900">
                      <AlertTriangle className="w-4 h-4 text-warning-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">{tWorkspace('triage.guardrailActiveTitle')}</p>
                        <p className="mt-0.5 text-warning-800">
                          {GUARDRAIL_MSG_TO_KEY[rawGuardWithoutOverride.message]
                            ? tWorkspace(GUARDRAIL_MSG_TO_KEY[rawGuardWithoutOverride.message])
                            : rawGuardWithoutOverride.message}
                        </p>
                      </div>
                    </div>

                    {targetStatus !== 'FIT_TO_FLY_CLEARED' && (
                      <div className="space-y-1 pt-1">
                        <label htmlFor={overrideFieldId} className="block text-xs font-semibold text-surface-600">
                          {tWorkspace('triage.overrideField')}
                        </label>
                        <input
                          id={overrideFieldId}
                          type="text"
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder={tWorkspace('triage.overridePlaceholder')}
                          className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                        />
                        <p className="text-xs text-surface-600">{tWorkspace('triage.overrideHelper')}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor={notesFieldId} className="block text-xs font-semibold text-surface-600">
                  {t('notesLabel')}
                </label>
                <textarea
                  id={notesFieldId}
                  rows={3}
                  value={caseNotes}
                  onChange={(e) => setCaseNotes(e.target.value)}
                  placeholder={tWorkspace('triage.caseNotesPlaceholder')}
                  className="w-full p-2.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                />
              </div>

              <label
                htmlFor={urgentCheckboxId}
                className="flex items-center gap-2.5 min-h-11 cursor-pointer select-none"
              >
                <input
                  id={urgentCheckboxId}
                  type="checkbox"
                  checked={isUrgent}
                  onChange={(e) => setIsUrgent(e.target.checked)}
                  className="w-4 h-4 rounded border-surface-400 accent-primary-600"
                />
                <span className="text-sm font-medium text-surface-800">
                  {tWorkspace('triage.urgentCheckbox')}
                </span>
              </label>

              {(isUrgent || escalationNote.trim().length > 0 || Boolean(selectedCase.escalationNote)) && (
                <div className="space-y-1.5">
                  <label htmlFor={escalationFieldId} className="block text-xs font-semibold text-warning-800">
                    {t('escalationNoteLabel')}
                  </label>
                  <textarea
                    id={escalationFieldId}
                    rows={2}
                    value={escalationNote}
                    onChange={(e) => setEscalationNote(e.target.value)}
                    placeholder={tWorkspace('triage.escalationPlaceholder')}
                    className="w-full p-2.5 bg-warning-50/50 border border-warning-300 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-warning-600"
                  />
                </div>
              )}

              <Button
                type="submit"
                size="sm"
                className="w-full"
                isLoading={updating}
                disabled={updating || !liveTransitionGuard.ok}
              >
                {updating ? tWorkspace('triage.savingStatusBtn') : tWorkspace('triage.saveStatusBtn')}
              </Button>
            </form>

            {/* Clean Link to Case Documents & Visa Vault + Workspace Navigation */}
            <div className="pt-4 border-t border-surface-200 space-y-2.5">
              <Link
                href={`/admin/cases/${selectedCase.id}?tab=visa_travel`}
                className="flex items-center justify-between gap-3 w-full min-h-11 px-3.5 py-2.5 rounded-md bg-surface-50 hover:bg-surface-100 border border-surface-200 text-surface-800 transition-colors"
              >
                <span className="inline-flex items-center gap-2 text-xs font-medium">
                  <FileCheck2 className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
                  <span>{tDocs('title')}</span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary-700 shrink-0">
                  <span>{tWorkspace('tabs.visa_travel')}</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </Link>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Link
                  href={`/admin/cases/${selectedCase.id}`}
                  className="inline-flex items-center justify-center w-full min-h-11 px-4 text-xs font-medium rounded-md bg-primary-600 text-white hover:bg-primary-700 border border-primary-700/20 shadow-2xs transition-colors"
                >
                  {t('openWorkspaceBtn')}
                </Link>
                <Link
                  href={`/admin/cases/${selectedCase.id}/pathway`}
                  className="inline-flex items-center justify-center w-full min-h-11 px-4 text-xs font-medium rounded-md bg-primary-50 text-primary-700 hover:bg-primary-100 border border-primary-200 transition-colors"
                >
                  {t('configurePathwayBtn')}
                </Link>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {(() => {
        if (!pendingCaseMutation) {
          return (
            <ConfirmDialog
              open={false}
              title=""
              message=""
              onConfirm={() => {}}
              onCancel={() => setPendingCaseMutation(null)}
            />
          );
        }

        if (pendingCaseMutation.kind === 'QUICK_SAVE') {
          const {
            caseItem,
            newStatus,
            newIsUrgent,
            newEscalationNote,
            newNotes,
            newOverrideReason,
          } = pendingCaseMutation;
          const oldLabel = localizeEnumLabel(caseItem.status, tEnums, 'status');
          const newLabel = localizeEnumLabel(newStatus, tEnums, 'status');
          const statusChanged = newStatus !== caseItem.status;
          const isClosing = statusChanged && newStatus === 'CLOSED';
          const hasOverride = Boolean(newOverrideReason.trim());

          const title = isClosing
            ? t('closeCaseTitle')
            : hasOverride && statusChanged
              ? tWorkspace('confirm.overrideTitle')
              : statusChanged
                ? t('advanceStageTitle')
                : tWorkspace('confirm.urgentChangeTitle');
          const message = isClosing
            ? t('closeCaseMessage')
            : hasOverride && statusChanged
              ? tWorkspace('confirm.overrideMessage')
              : statusChanged
                ? t('advanceStageMessage')
                : tWorkspace('confirm.urgentChangeMessage');

          const details: ConfirmDialogDetail[] = [
            {
              label: t('caseRefLabel'),
              value: `${caseItem.patient.user.fullName} · ${caseItem.id}`,
            },
          ];
          if (statusChanged) {
            details.push({ label: t('transitionLabel'), value: `${oldLabel} → ${newLabel}` });
          }
          details.push({
            label: tWorkspace('confirm.urgencyStatusLabel'),
            value: newIsUrgent
              ? tWorkspace('confirm.urgentActiveValue')
              : tWorkspace('confirm.urgentNormalValue'),
          });
          if (hasOverride) {
            details.push({
              label: tWorkspace('confirm.overrideReasonLabel'),
              value: newOverrideReason.trim(),
            });
          }

          return (
            <ConfirmDialog
              open
              title={title}
              message={message}
              details={details}
              confirmLabel={
                isClosing
                  ? t('confirmCloseBtn')
                  : statusChanged
                    ? t('moveToConfirmBtn', { status: newLabel })
                    : tWorkspace('confirm.saveStatusConfirmBtn')
              }
              variant={isClosing ? 'danger' : 'warning'}
              loading={updating}
              onConfirm={() =>
                void executeCaseUpdate({
                  caseId: caseItem.id,
                  newStatus,
                  newIsUrgent,
                  newEscalationNote,
                  newNotes,
                  newOverrideReason,
                })
              }
              onCancel={() => setPendingCaseMutation(null)}
            />
          );
        }

        const { caseItem, newManagerId } = pendingCaseMutation;
        const oldManager = caseItem.manager?.fullName || t('unassigned');
        const newManager =
          managers.find((m) => m.id === newManagerId)?.fullName || t('unassigned');

        return (
          <ConfirmDialog
            open
            title={t('reassignTitle')}
            message={t('reassignMessage')}
            details={[
              {
                label: t('caseRefLabel'),
                value: `${caseItem.patient.user.fullName} · ${caseItem.id}`,
              },
              { label: t('fieldChangedLabel'), value: t('assignedCoordinatorField') },
              { label: t('transitionLabel'), value: `${oldManager} → ${newManager}` },
            ] satisfies ConfirmDialogDetail[]}
            confirmLabel={t('confirmReassignBtn')}
            variant="warning"
            loading={updating}
            onConfirm={() => void handleReassign(caseItem.id, newManagerId)}
            onCancel={() => setPendingCaseMutation(null)}
          />
        );
      })()}
    </div>
  );
}
