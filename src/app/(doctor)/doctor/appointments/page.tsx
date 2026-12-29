'use client';

/**
 * Afzal Healthcare — Doctor Appointments Console
 * Filter upcoming/past/all encounters, update encounter statuses, record clinical notes,
 * and jump directly into the patient's Case Workspace.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, CaseStatusBadge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { Tabs } from '@/components/ui/Tabs';
import { PageHeader } from '@/components/ui/PageHeader';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { APPOINTMENT_MODES } from '@/lib/constants';
import {
  ALLOWED_APPOINTMENT_TRANSITIONS,
  formatConsultationScheduleDualTz,
  isGoogleMeetUrl,
  isSafeHttpUrl,
} from '@/lib/validation/booking-helpers';
import {
  Calendar,
  MapPin,
  FileText,
  ExternalLink,
  AlertTriangle,
  Save,
  X,
  Video,
  Languages,
  Search,
} from 'lucide-react';

type FilterTab = 'upcoming' | 'past' | 'all';

interface DoctorAppointment {
  id: string;
  caseId: string;
  appointmentType: string;
  mode?: string;
  meetingUrl?: string | null;
  interpreterLanguage?: string | null;
  scheduledAt: string;
  status: string;
  clinicalNotes: string | null;
  patient: {
    user: { fullName: string };
    nationality: string;
  };
  case?: {
    id: string;
    isUrgent: boolean;
    status: string;
  } | null;
  hospital?: {
    name: string;
    city: string;
  } | null;
}

const STATUS_VALUES = [
  'SCHEDULED',
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
] as const;

export default function DoctorAppointmentsPage() {
  const t = useTranslations('portals.doctor.appointments');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const intlTag = LOCALE_META[normalizeLocale(locale)].intlTag;
  const tRef = useRef(t);
  const tErrorsRef = useRef(tErrors);
  useEffect(() => {
    tRef.current = t;
    tErrorsRef.current = tErrors;
  }, [t, tErrors]);

  const [filter, setFilter] = useState<FilterTab>('upcoming');
  const [searchQuery, setSearchQuery] = useState('');
  const [appointments, setAppointments] = useState<DoctorAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Inline clinical notes editor
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');

  // Status transition confirmation state
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    appt: DoctorAppointment;
    newStatus: string;
  } | null>(null);

  const loadAppointments = useCallback(
    async (activeFilter: FilterTab, isCancelled?: () => boolean) => {
      try {
        setLoading(true);
        setErrorMessage(null);
        const res = await fetch(`/api/v1/doctor/appointments?filter=${activeFilter}`);
        const json = await res.json().catch(() => ({}));
        if (isCancelled?.()) return;

        if (!res.ok || !json.success) {
          const msg = translateApiError(
            json,
            tErrorsRef.current,
            tRef.current('loadFailed')
          );
          setErrorMessage(msg);
          toast.error(msg);
          return;
        }
        setAppointments(json.data?.appointments ?? []);
      } catch (err) {
        if (!isCancelled?.()) {
          const msg = translateApiError(
            err,
            tErrorsRef.current,
            tRef.current('loadNetworkError')
          );
          setErrorMessage(msg);
          toast.error(msg);
        }
      } finally {
        if (!isCancelled?.()) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void loadAppointments(filter, () => cancelled);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [filter, loadAppointments]);

  const handleUpdateAppointment = async (
    appt: DoctorAppointment,
    newStatus: string,
    clinicalNotes?: string
  ) => {
    setUpdatingId(appt.id);
    try {
      const payload: { status: string; clinicalNotes?: string } = { status: newStatus };
      if (clinicalNotes !== undefined) {
        payload.clinicalNotes = clinicalNotes;
      }

      const res = await fetch(`/api/v1/doctor/appointments?id=${appt.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        toast.error(translateApiError(json, tErrors, t('updateFailed')));
        return;
      }

      const updated = json.data?.appointment;
      setAppointments((prev) =>
        prev.map((item) =>
          item.id === appt.id
            ? {
                ...item,
                status: updated?.status ?? newStatus,
                clinicalNotes:
                  updated?.clinicalNotes !== undefined
                    ? updated.clinicalNotes
                    : clinicalNotes ?? item.clinicalNotes,
              }
            : item
        )
      );
      setEditingNotesId(null);
      setPendingStatusChange(null);
      toast.success(t('updatedToast'), t('updatedTitle'));
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('updateNetworkError')));
    } finally {
      setUpdatingId(null);
    }
  };

  const getStatusBadgeVariant = (status: string) => {
    switch (status) {
      case 'COMPLETED':
        return 'success';
      case 'CONFIRMED':
      case 'IN_PROGRESS':
        return 'primary';
      case 'CANCELLED':
        return 'danger';
      case 'RESCHEDULED':
        return 'warning';
      default:
        return 'info';
    }
  };

  const filteredAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return appointments;
    return appointments.filter(
      (a) =>
        a.patient.user.fullName.toLowerCase().includes(q) ||
        a.patient.nationality.toLowerCase().includes(q) ||
        (a.hospital?.name || '').toLowerCase().includes(q) ||
        localizeEnumLabel(a.appointmentType, tEnums, 'label').toLowerCase().includes(q)
    );
  }, [appointments, searchQuery, tEnums]);

  const istSuffix = t('istSuffix');

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header & Filter Tabs */}
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-surface-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                aria-label={t('searchAria')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full min-h-11 ps-9 pe-3 py-2 rounded-md border border-surface-400 bg-white text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>

            <Tabs
              variant="pills"
              activeTab={filter}
              onChange={(val) => setFilter(val as FilterTab)}
              tabs={(['upcoming', 'past', 'all'] as FilterTab[]).map((tab) => ({
                id: tab,
                label: t(`tabLabels.${tab}`),
              }))}
            />
          </>
        }
      />

      {/* Appointments List */}
      {loading ? (
        <div role="status" aria-busy="true" className="flex items-center justify-center py-20">
          <div className="flex flex-col items-center gap-3">
            <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" aria-hidden="true" />
            <span className="text-sm font-medium text-surface-500">{t('loading')}</span>
          </div>
        </div>
      ) : errorMessage ? (
        <Card className="p-5 border-danger-200 bg-danger-50/50">
          <div role="alert" className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-medium text-danger-800">{errorMessage}</p>
            <Button size="sm" variant="secondary" onClick={() => void loadAppointments(filter)}>
              {t('retry')}
            </Button>
          </div>
        </Card>
      ) : filteredAppointments.length === 0 ? (
        <Card className="p-10 text-center text-sm text-surface-500">
          {appointments.length === 0
            ? filter === 'upcoming'
              ? t('emptyUpcoming')
              : filter === 'past'
              ? t('emptyPast')
              : t('emptyAll')
            : t('emptySearch')}
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredAppointments.map((appt) => {
            const targetCaseId = appt.case?.id || appt.caseId;
            const allowedNext = ALLOWED_APPOINTMENT_TRANSITIONS[appt.status] ?? [];
            const apptStatusOptions = STATUS_VALUES.filter(
              (val) => val === appt.status || allowedNext.includes(val)
            ).map((value) => ({
              value,
              label: t(`statusOptions.${value}`),
            }));
            const hasSelectableTransition = allowedNext.some((status) =>
              (STATUS_VALUES as readonly string[]).includes(status)
            );
            const isLocked =
              appt.status === 'COMPLETED' ||
              appt.status === 'CANCELLED' ||
              appt.case?.status === 'CLOSED';
            const isEditingNotes = !isLocked && editingNotesId === appt.id;
            const isSaving = updatingId === appt.id;
            const dualTz = formatConsultationScheduleDualTz(appt.scheduledAt, intlTag, istSuffix);
            const isTeleconsult = appt.mode === APPOINTMENT_MODES.TELECONSULTATION;
            const canJoinVideo =
              isTeleconsult &&
              isSafeHttpUrl(appt.meetingUrl) &&
              appt.status !== 'CANCELLED' &&
              appt.status !== 'COMPLETED';

            return (
              <Card key={appt.id} className="p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-surface-900">
                        {appt.patient.user.fullName}
                      </h3>
                      <span className="text-xs font-medium text-surface-500">
                        ({appt.patient.nationality})
                      </span>
                      <Badge variant={getStatusBadgeVariant(appt.status)} dot>
                        {localizeEnumLabel(appt.status, tEnums, 'status')}
                      </Badge>
                      <Badge variant={isTeleconsult ? 'primary' : 'default'}>
                        {isTeleconsult && <Video className="w-3 h-3" aria-hidden="true" />}
                        <span>
                          {localizeEnumLabel(appt.mode || 'IN_PERSON', tEnums, 'label')}
                        </span>
                      </Badge>
                      {appt.interpreterLanguage && (
                        <Badge variant="info">
                          <Languages className="w-3 h-3" aria-hidden="true" />
                          <span>{t('interpreterPrefix')} {appt.interpreterLanguage}</span>
                        </Badge>
                      )}
                      {appt.case?.status && <CaseStatusBadge status={appt.case.status} />}
                      {appt.case?.isUrgent && (
                        <Badge variant="danger" size="sm">
                          <AlertTriangle className="w-3 h-3" /> {t('urgentCase')}
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-surface-600">
                      <span className="inline-flex items-center gap-1.5 font-medium text-primary-700 tabular-nums">
                        <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {localizeEnumLabel(appt.appointmentType, tEnums, 'label')} —{' '}
                          {dualTz.istLabel}
                        </span>
                      </span>
                      <span className="text-xs text-surface-500 tabular-nums">
                        {t('localTimePrefix')} {dualTz.localLabel}
                      </span>
                      {appt.hospital?.name && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                          {appt.hospital.name}
                          {appt.hospital.city ? `, ${appt.hospital.city}` : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Quick Actions & Status Control */}
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    {canJoinVideo && appt.meetingUrl && (
                      <a
                        href={appt.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium transition-colors"
                      >
                        <Video className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{isGoogleMeetUrl(appt.meetingUrl) ? t('joinGoogleMeet') : t('joinVideo')}</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    )}
                    <div className="w-44">
                      <Select
                        ariaLabel={t('statusAria', { name: appt.patient.user.fullName })}
                        value={appt.status}
                        placeholder={localizeEnumLabel(appt.status, tEnums, 'status')}
                        onChange={(newStatus) => {
                          if (isLocked || newStatus === appt.status) return;
                          setPendingStatusChange({ appt, newStatus });
                        }}
                        options={apptStatusOptions}
                        disabled={isSaving || isLocked || !hasSelectableTransition}
                      />
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={isSaving || isLocked}
                      onClick={() => {
                        if (isLocked) return;
                        if (isEditingNotes) {
                          setEditingNotesId(null);
                          setNotesDraft('');
                        } else {
                          setEditingNotesId(appt.id);
                          setNotesDraft(appt.clinicalNotes || '');
                        }
                      }}
                    >
                      <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                      {appt.clinicalNotes ? t('editNotes') : t('addNotes')}
                    </Button>

                    {targetCaseId && (
                      <Link
                        href={`/doctor/cases/${targetCaseId}`}
                        className="inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium transition-colors"
                      >
                        <span>{t('caseWorkspace')}</span>
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </div>

                {/* Existing Notes Preview */}
                {!isEditingNotes && appt.clinicalNotes && (
                  <div className="p-3 rounded-md bg-surface-50 text-xs text-surface-700">
                    <span className="font-semibold text-surface-900 block mb-1">{t('notesModal.title')}</span>
                    <p className="whitespace-pre-wrap">{appt.clinicalNotes}</p>
                  </div>
                )}

                {/* Inline Clinical Notes Editor */}
                {isEditingNotes && (
                  <div className="p-4 rounded-md bg-surface-50 space-y-3">
                    <label htmlFor={`notes-${appt.id}`} className="block text-xs font-semibold text-surface-600">
                      {t('notesModal.label')}
                    </label>
                    <textarea
                      id={`notes-${appt.id}`}
                      rows={3}
                      value={notesDraft}
                      onChange={(e) => setNotesDraft(e.target.value)}
                      placeholder={t('notesModal.placeholder')}
                      className="w-full p-3 rounded-md border border-surface-400 bg-white text-sm text-surface-900 focus:border-primary-600 focus:outline-none"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingNotesId(null);
                          setNotesDraft('');
                        }}
                        disabled={isSaving}
                      >
                        <X className="w-3.5 h-3.5" /> {t('notesModal.cancel')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        isLoading={isSaving}
                        onClick={() =>
                          void handleUpdateAppointment(appt, appt.status, notesDraft)
                        }
                      >
                        <Save className="w-3.5 h-3.5" /> {t('notesModal.save')}
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingStatusChange)}
        title={
          pendingStatusChange?.newStatus === 'COMPLETED'
            ? t('confirmStatus.completedTitle')
            : t('confirmStatus.changeTitle')
        }
        message={
          pendingStatusChange?.newStatus === 'COMPLETED'
            ? t('confirmStatus.completedMessage')
            : t('confirmStatus.changeMessage')
        }
        details={
          pendingStatusChange
            ? ([
                {
                  label: t('confirmStatus.patientLabel'),
                  value: pendingStatusChange.appt.patient.user.fullName,
                },
                {
                  label: t('confirmStatus.scheduledTimeLabel'),
                  value: formatConsultationScheduleDualTz(
                    pendingStatusChange.appt.scheduledAt,
                    intlTag,
                    istSuffix
                  ).istLabel,
                },
                {
                  label: t('confirmStatus.statusChangeLabel'),
                  value: `${localizeEnumLabel(
                    pendingStatusChange.appt.status,
                    tEnums,
                    'status'
                  )} → ${localizeEnumLabel(
                    pendingStatusChange.newStatus,
                    tEnums,
                    'status'
                  )}`,
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={
          pendingStatusChange
            ? t('confirmStatus.confirmPrefix', {
                status: localizeEnumLabel(pendingStatusChange.newStatus, tEnums, 'status'),
              })
            : t('confirmStatus.updateFallback')
        }
        variant={
          pendingStatusChange?.newStatus === 'COMPLETED' ? 'primary' : 'warning'
        }
        loading={
          Boolean(pendingStatusChange) &&
          updatingId === pendingStatusChange?.appt.id
        }
        onConfirm={() => {
          if (!pendingStatusChange) return;
          void handleUpdateAppointment(
            pendingStatusChange.appt,
            pendingStatusChange.newStatus
          );
        }}
        onCancel={() => {
          if (!updatingId) setPendingStatusChange(null);
        }}
      />
    </div>
  );
}
