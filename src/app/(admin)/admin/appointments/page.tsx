'use client';

/**
 * Afzal Healthcare — Admin Appointments Management
 * Paginated appointments list with search, filters, status progression, clinical notes, cancel, and reschedule actions.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  AlertCircle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Play,
  Save,
  Stethoscope,
  User,
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { DatePicker } from '@/components/ui/DatePicker';
import { Select } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { APPOINTMENT_TYPE_LABELS } from '@/lib/constants';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { ALLOWED_APPOINTMENT_TRANSITIONS, formatDoctorDisplayName } from '@/lib/validation/booking-helpers';

interface Appointment {
  id: string;
  scheduledAt: string;
  status: string;
  appointmentType: string;
  clinicalNotes: string | null;
  cancellationReason: string | null;
  patient: { user: { fullName: string } };
  doctor: { fullName: string };
  hospital: { name: string; city: string };
}

interface HospitalOption {
  id: string;
  name: string;
}

const STATUS_OPTIONS = ['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'RESCHEDULED'];
const STATUS_BADGE: Record<string, 'primary' | 'success' | 'warning' | 'danger' | 'default'> = {
  SCHEDULED: 'primary',
  CONFIRMED: 'success',
  IN_PROGRESS: 'warning',
  COMPLETED: 'default',
  CANCELLED: 'danger',
  RESCHEDULED: 'warning',
};

function formatIsoAsIstDateTimeInput(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

function parseIstDateTimeInputToIso(istDateTime: string): string | null {
  const trimmed = istDateTime.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}:00+05:30`)
    : new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export default function AdminAppointmentsPage() {
  const t = useTranslations('admin.appointments');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();

  const getStatusLabel = (status: string) =>
    t.has(`statuses.${status}`) ? t(`statuses.${status}`) : localizeEnumLabel(status, tEnums, 'status');
  const getTypeLabel = (type: string) =>
    t.has(`types.${type}`) ? t(`types.${type}`) : localizeEnumLabel(type, tEnums, 'label');

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [hospitalFilter, setHospitalFilter] = useState('');
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });

  // Detail drawer
  const [selectedAppt, setSelectedAppt] = useState<Appointment | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [pendingQuickConfirm, setPendingQuickConfirm] = useState<{
    appt: Appointment;
    targetStatus: 'CONFIRMED' | 'COMPLETED';
  } | null>(null);

  // Cancel dialog
  const [cancelModal, setCancelModal] = useState({ open: false, id: '', reason: '' });
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

  // Reschedule dialog
  const [rescheduleModal, setRescheduleModal] = useState({ open: false, id: '', dateStr: '' });
  const cancelReasonId = useId();
  const clinicalNotesId = useId();

  const fetchAppointments = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (search) params.set('search', search);
      if (statusFilter) params.set('status', statusFilter);
      if (typeFilter) params.set('type', typeFilter);
      if (hospitalFilter) params.set('hospitalId', hospitalFilter);

      const res = await fetch(`/api/v1/admin/appointments?${params}`);
      const data = await res.json();
      if (data.success) {
        setAppointments(data.data.appointments);
        setPagination(data.data.pagination);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, typeFilter, hospitalFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchAppointments();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchAppointments]);

  useEffect(() => {
    fetch('/api/v1/admin/hospitals')
      .then((r) => r.json())
      .then((d) => {
        if (d.success) {
          setHospitals(d.data.hospitals.map((h: { id: string; name: string }) => ({ id: h.id, name: h.name })));
        }
      })
      .catch(() => {});
  }, []);

  const openDetailModal = (appt: Appointment) => {
    setSelectedAppt(appt);
    setNotesDraft(appt.clinicalNotes || '');
  };

  const handleUpdateDetails = async (status?: string) => {
    if (!selectedAppt) return;
    setActionLoading(true);
    try {
      const payload: Record<string, unknown> = {
        id: selectedAppt.id,
        clinicalNotes: notesDraft,
      };
      if (status) payload.status = status;

      const res = await fetch('/api/v1/admin/appointments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data.error, tErrors, t('updateFailed')));
        return;
      }
      toast.success(status ? t('markedStatusToast', { status: getStatusLabel(status) }) : t('notesSavedToast'));
      setSelectedAppt((prev) =>
        prev
          ? {
              ...prev,
              status: status || prev.status,
              clinicalNotes: notesDraft,
            }
          : null
      );
      fetchAppointments(pagination.page);
    } catch {
      toast.error(t('errorOccurred'));
    } finally {
      setActionLoading(false);
      setPendingQuickConfirm(null);
    }
  };

  const handleCancel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelModal.reason.trim()) {
      toast.error(t('reasonRequired'));
      return;
    }
    setConfirmCancelOpen(true);
  };

  const executeCancel = async () => {
    if (!cancelModal.reason.trim()) return;
    setActionLoading(true);
    try {
      const res = await fetch('/api/v1/admin/appointments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: cancelModal.id,
          status: 'CANCELLED',
          cancellationReason: cancelModal.reason.trim(),
        }),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data.error, tErrors, t('cancelFailed')));
        return;
      }
      toast.success(t('cancelSuccess'));
      setCancelModal({ open: false, id: '', reason: '' });
      setSelectedAppt(null);
      fetchAppointments(pagination.page);
    } catch {
      toast.error(t('errorOccurred'));
    } finally {
      setActionLoading(false);
      setConfirmCancelOpen(false);
      setPendingQuickConfirm(null);
    }
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleModal.dateStr) {
      toast.error(t('dateTimeRequired'));
      return;
    }
    const scheduledAtIso = parseIstDateTimeInputToIso(rescheduleModal.dateStr);
    if (!scheduledAtIso) {
      toast.error(t('dateTimeRequired'));
      return;
    }
    setActionLoading(true);
    try {
      const res = await fetch('/api/v1/admin/appointments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: rescheduleModal.id,
          status: 'RESCHEDULED',
          scheduledAt: scheduledAtIso,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(translateApiError(data.error, tErrors, t('rescheduleFailed')));
        return;
      }
      toast.success(t('rescheduleSuccess'));
      setRescheduleModal({ open: false, id: '', dateStr: '' });
      setSelectedAppt(null);
      fetchAppointments(pagination.page);
    } catch {
      toast.error(t('errorOccurred'));
    } finally {
      setActionLoading(false);
      setPendingQuickConfirm(null);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">{t('subtitle')}</p>
        </div>
        <Button
          variant="secondary"
          onClick={async () => {
            try {
              const params = new URLSearchParams();
              if (search) params.set('search', search);
              if (statusFilter) params.set('status', statusFilter);
              if (typeFilter) params.set('type', typeFilter);
              if (hospitalFilter) params.set('hospitalId', hospitalFilter);
              const qs = params.toString();
              const res = await fetch(`/api/v1/admin/export/appointments${qs ? `?${qs}` : ''}`);
              if (!res.ok) {
                const errJson = await res.json().catch(() => null);
                toast.error(translateApiError(errJson, tErrors, t('loadError')));
                return;
              }
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = `appointments-export-${new Date().toISOString().split('T')[0]}.csv`;
              document.body.appendChild(link);
              link.click();
              link.remove();
              URL.revokeObjectURL(url);
              toast.success(t('exportStarted'));
            } catch {
              toast.error(t('loadError'));
            }
          }}
        >
          ↓ {t('exportCsvBtn')}
        </Button>
      </div>

      {/* Filters */}
      <Card padding="sm" className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          aria-label={t('searchAria')}
          placeholder={t('searchPlaceholder')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
        />
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: '', label: t('allStatuses') },
            ...STATUS_OPTIONS.map((s) => ({ value: s, label: getStatusLabel(s) }))
          ]}
          placeholder={t('allStatuses')}
          className="w-full sm:w-48"
        />
        <Select
          value={typeFilter}
          onChange={setTypeFilter}
          options={[
            { value: '', label: t('allTypes') },
            ...Object.keys(APPOINTMENT_TYPE_LABELS).map((k) => ({ value: k, label: getTypeLabel(k) }))
          ]}
          placeholder={t('allTypes')}
          className="w-full sm:w-48"
        />
        <Select
          value={hospitalFilter}
          onChange={setHospitalFilter}
          options={[
            { value: '', label: t('allHospitals') },
            ...hospitals.map((h) => ({ value: h.id, label: h.name }))
          ]}
          placeholder={t('allHospitals')}
          className="w-full sm:w-48"
        />
        <Button variant="secondary" size="sm" onClick={() => fetchAppointments()}>
          {t('searchBtn')}
        </Button>
      </Card>

      {/* Table */}
      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead className="px-5">{t('thPatient')}</TableHead>
                <TableHead className="px-5">{t('thDoctorHospital')}</TableHead>
                <TableHead className="px-5">{t('thDateTime')}</TableHead>
                <TableHead className="px-5">{t('thStatus')}</TableHead>
                <TableHead align="end" className="px-5">{t('thActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {appointments.length === 0 ? (
                <TableRow hover={false}>
                  <TableCell colSpan={5} align="center" className="px-5 py-12 text-surface-500">
                    {t('empty')}
                  </TableCell>
                </TableRow>
              ) : (
                appointments.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell dataLabel={t('thPatient')} className="px-5 py-3.5 font-medium text-surface-900">{a.patient.user.fullName}</TableCell>
                    <TableCell dataLabel={t('thDoctorHospital')} className="px-5 py-3.5">
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-medium text-surface-900">{formatDoctorDisplayName(a.doctor.fullName)}</p>
                        <p className="text-xs text-surface-500">
                          {a.hospital.name}, {a.hospital.city}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('thDateTime')} numeric className="px-5 py-3.5 text-surface-700">
                      <div className="space-y-0.5 min-w-0">
                        <p>{formatLocalizedDate(a.scheduledAt, locale, 'dateTime')}</p>
                        <p className="text-xs text-surface-500 mt-0.5">{getTypeLabel(a.appointmentType)}</p>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('thStatus')} className="px-5 py-3.5">
                      <Badge variant={STATUS_BADGE[a.status] || 'default'}>
                        {getStatusLabel(a.status)}
                      </Badge>
                    </TableCell>
                    <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5">
                      <Button variant="ghost" size="sm" onClick={() => openDetailModal(a)}>
                        {t('manageBtn')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
        {pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm">
            <span className="text-surface-500 tabular-nums">
              {t('pageOf', { page: pagination.page, totalPages: pagination.totalPages, total: pagination.total })}
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={pagination.page <= 1}
                onClick={() => fetchAppointments(pagination.page - 1)}
              >
                {t('previousBtn')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => fetchAppointments(pagination.page + 1)}
              >
                {t('nextBtn')}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Appointment Detail Modal */}
      <Modal
        open={Boolean(selectedAppt)}
        onClose={() => {
          setPendingQuickConfirm(null);
          setSelectedAppt(null);
        }}
        preventClose={actionLoading || Boolean(pendingQuickConfirm)}
        title={t('detailTitle')}
        subtitle={
          selectedAppt
            ? `${getTypeLabel(selectedAppt.appointmentType)} · ${formatLocalizedDate(selectedAppt.scheduledAt, locale, 'dateTime')}`
            : undefined
        }
        icon={<CalendarClock className="w-5 h-5" />}
        maxWidth="xl"
        footer={
          selectedAppt
            ? (() => {
                const allowedTransitions = ALLOWED_APPOINTMENT_TRANSITIONS[selectedAppt.status] ?? [];
                if (allowedTransitions.length === 0) return undefined;
                const canConfirm = allowedTransitions.includes('CONFIRMED');
                const canStartProgress = allowedTransitions.includes('IN_PROGRESS');
                const canComplete = allowedTransitions.includes('COMPLETED');
                const canCancel = allowedTransitions.includes('CANCELLED');
                const canReschedule = allowedTransitions.includes('RESCHEDULED');

                const hasPrimaryProgress = canComplete || canConfirm;

                return (
                  <div className="w-full flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {canCancel && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={actionLoading}
                          className="text-danger-700 hover:bg-danger-50 hover:text-danger-800"
                          onClick={() => {
                            const apptId = selectedAppt.id;
                            setSelectedAppt(null);
                            setCancelModal({ open: true, id: apptId, reason: '' });
                          }}
                        >
                          {t('cancelAppointmentBtn')}
                        </Button>
                      )}
                      {canReschedule && (
                        <Button
                          type="button"
                          variant={hasPrimaryProgress ? 'secondary' : 'primary'}
                          size="sm"
                          disabled={actionLoading}
                          onClick={() => {
                            const apptId = selectedAppt.id;
                            const dtStr = formatIsoAsIstDateTimeInput(selectedAppt.scheduledAt);
                            setSelectedAppt(null);
                            setRescheduleModal({
                              open: true,
                              id: apptId,
                              dateStr: dtStr,
                            });
                          }}
                        >
                          <CalendarClock className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>{t('rescheduleBtn')}</span>
                        </Button>
                      )}
                    </div>

                    {(canConfirm || canStartProgress || canComplete) && (
                      <div className="flex flex-wrap items-center sm:justify-end gap-2">
                        {canStartProgress && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            isLoading={actionLoading}
                            onClick={() => handleUpdateDetails('IN_PROGRESS')}
                          >
                            <Play className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{t('markInProgressBtn')}</span>
                          </Button>
                        )}
                        {canConfirm && (
                          <Button
                            type="button"
                            variant={canComplete ? 'secondary' : 'primary'}
                            size="sm"
                            isLoading={actionLoading}
                            onClick={() =>
                              setPendingQuickConfirm({
                                appt: selectedAppt,
                                targetStatus: 'CONFIRMED',
                              })
                            }
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>{t('confirmBtn')}</span>
                          </Button>
                        )}
                        {canComplete && (
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            isLoading={actionLoading}
                            onClick={() =>
                              setPendingQuickConfirm({
                                appt: selectedAppt,
                                targetStatus: 'COMPLETED',
                              })
                            }
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>{t('markCompletedBtn')}</span>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()
            : undefined
        }
      >
        {selectedAppt && (() => {
          const notesDirty = notesDraft !== (selectedAppt.clinicalNotes || '');
          return (
            <div className="space-y-5">
              {/* Top status strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-surface-200">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={STATUS_BADGE[selectedAppt.status] || 'default'} dot>
                    {getStatusLabel(selectedAppt.status)}
                  </Badge>
                  <Badge variant="default">
                    {getTypeLabel(selectedAppt.appointmentType)}
                  </Badge>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-surface-600 tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                  <span>{formatLocalizedDate(selectedAppt.scheduledAt, locale, 'dateTime')}</span>
                </span>
              </div>

              {/* Clean 2-column summary grid (flat surface, zero nested borders) */}
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 p-4 rounded-lg bg-surface-50 border border-surface-200">
                <div className="min-w-0 space-y-1">
                  <dt className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                    <User className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('labelPatient')}</span>
                  </dt>
                  <dd className="text-sm font-semibold text-surface-900 break-words">
                    {selectedAppt.patient.user.fullName}
                  </dd>
                </div>

                <div className="min-w-0 space-y-1">
                  <dt className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                    <Stethoscope className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('labelDoctor')}</span>
                  </dt>
                  <dd className="text-sm font-semibold text-surface-900 break-words">
                    {formatDoctorDisplayName(selectedAppt.doctor.fullName)}
                  </dd>
                </div>

                <div className="min-w-0 sm:col-span-2 pt-3 border-t border-surface-200 space-y-1">
                  <dt className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                    <Building2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('labelHospital')}</span>
                  </dt>
                  <dd className="text-sm text-surface-800 break-words">
                    <span className="font-medium text-surface-900">{selectedAppt.hospital.name}</span>
                    {selectedAppt.hospital.city ? (
                      <span className="text-surface-500"> · {selectedAppt.hospital.city}</span>
                    ) : null}
                  </dd>
                </div>
              </dl>

              {selectedAppt.cancellationReason && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 rounded-md bg-danger-50 border border-danger-200"
                >
                  <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-danger-800">
                      {t('labelCancellationReason')}
                    </p>
                    <p className="text-sm text-danger-700 leading-relaxed break-words">
                      {selectedAppt.cancellationReason}
                    </p>
                  </div>
                </div>
              )}

              {/* Clinical Notes with inline aligned Save trigger */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor={clinicalNotesId}
                    className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-600"
                  >
                    {t('labelClinicalNotes')}
                  </label>
                  <Button
                    type="button"
                    variant={notesDirty ? 'secondary' : 'ghost'}
                    size="sm"
                    disabled={!notesDirty || actionLoading}
                    isLoading={actionLoading && notesDirty}
                    onClick={() => handleUpdateDetails()}
                  >
                    <Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('saveNotesBtn')}</span>
                  </Button>
                </div>
                <textarea
                  id={clinicalNotesId}
                  rows={4}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder={t('notesPlaceholder')}
                  className="w-full p-3 border border-surface-300 hover:border-surface-400 rounded-md bg-white text-sm text-surface-900 placeholder:text-surface-500 leading-relaxed focus:outline-none focus:border-primary-600 transition-colors"
                />
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Cancel Dialog */}
      <Modal
        open={cancelModal.open}
        onClose={() => {
          setConfirmCancelOpen(false);
          setCancelModal({ open: false, id: '', reason: '' });
        }}
        preventClose={actionLoading || confirmCancelOpen}
        title={t('cancelTitle')}
        subtitle={t('cancelSubtitle')}
        maxWidth="sm"
      >
        <form onSubmit={handleCancel} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={cancelReasonId} className="block text-xs font-semibold text-surface-600">
              {t('cancelReasonLabel')}
            </label>
            <textarea
              id={cancelReasonId}
              value={cancelModal.reason}
              onChange={(e) => setCancelModal({ ...cancelModal, reason: e.target.value })}
              required
              rows={3}
              placeholder={t('cancelReasonPlaceholder')}
              className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>
          <div className="flex gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              disabled={actionLoading}
              onClick={() => {
                setConfirmCancelOpen(false);
                setCancelModal({ open: false, id: '', reason: '' });
              }}
            >
              {t('goBackBtn')}
            </Button>
            <Button type="submit" className="flex-1" variant="danger" isLoading={actionLoading}>
              {t('confirmCancelBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reschedule Dialog */}
      <Modal
        open={rescheduleModal.open}
        onClose={() => setRescheduleModal({ open: false, id: '', dateStr: '' })}
        preventClose={actionLoading}
        title={t('rescheduleTitle')}
        subtitle={t('rescheduleSubtitle')}
        maxWidth="sm"
      >
        <form onSubmit={handleReschedule} className="space-y-4">
          <DatePicker
            label={t('newDateTimeLabel')}
            timezoneLabel={t('timezoneIst')}
            value={rescheduleModal.dateStr}
            onChange={(dateStr) => setRescheduleModal({ ...rescheduleModal, dateStr })}
            showTimePicker={true}
            placeholder={t('selectDateTimePlaceholder')}
            required
          />
          <div className="flex gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              onClick={() => setRescheduleModal({ open: false, id: '', dateStr: '' })}
            >
              {t('cancelModalBtn')}
            </Button>
            <Button type="submit" className="flex-1" variant="primary" isLoading={actionLoading}>
              {t('rescheduleSubmitBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingQuickConfirm)}
        title={
          pendingQuickConfirm?.targetStatus === 'CONFIRMED'
            ? t('confirmApptTitle')
            : t('completeApptTitle')
        }
        message={
          pendingQuickConfirm?.targetStatus === 'CONFIRMED'
            ? t('confirmApptMsg')
            : t('completeApptMsg')
        }
        details={
          pendingQuickConfirm
            ? ([
                {
                  label: t('labelPatient'),
                  value: pendingQuickConfirm.appt.patient.user.fullName,
                },
                {
                  label: t('labelDoctor'),
                  value: formatDoctorDisplayName(
                    pendingQuickConfirm.appt.doctor.fullName
                  ),
                },
                {
                  label: t('labelScheduledTime'),
                  value: formatLocalizedDate(
                    pendingQuickConfirm.appt.scheduledAt,
                    locale,
                    'dateTime'
                  ),
                },
                {
                  label: t('detailAction'),
                  value:
                    pendingQuickConfirm.targetStatus === 'CONFIRMED'
                      ? t('actionConfirmLabel')
                      : t('actionCompleteLabel'),
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={
          pendingQuickConfirm?.targetStatus === 'CONFIRMED'
            ? t('confirmApptBtn')
            : t('markCompletedBtn')
        }
        variant={
          pendingQuickConfirm?.targetStatus === 'COMPLETED' ? 'warning' : 'primary'
        }
        loading={actionLoading}
        onConfirm={() => {
          if (!pendingQuickConfirm) return;
          void handleUpdateDetails(pendingQuickConfirm.targetStatus);
        }}
        onCancel={() => setPendingQuickConfirm(null)}
      />

      <ConfirmDialog
        open={confirmCancelOpen}
        title={t('cancelTitle')}
        message={t('cancelSubtitle')}
        details={(() => {
          const appt = appointments.find((a) => a.id === cancelModal.id);
          return [
            ...(appt
              ? [
                  { label: t('labelPatient'), value: appt.patient.user.fullName },
                  { label: t('labelDoctor'), value: formatDoctorDisplayName(appt.doctor.fullName) },
                  {
                    label: t('labelScheduledTime'),
                    value: formatLocalizedDate(appt.scheduledAt, locale, 'dateTime'),
                  },
                ]
              : []),
            {
              label: t('labelCancellationReason'),
              value: cancelModal.reason.trim(),
            },
          ] satisfies ConfirmDialogDetail[];
        })()}
        confirmLabel={t('confirmCancelBtn')}
        variant="danger"
        loading={actionLoading}
        onConfirm={() => void executeCancel()}
        onCancel={() => setConfirmCancelOpen(false)}
      />
    </div>
  );
}
