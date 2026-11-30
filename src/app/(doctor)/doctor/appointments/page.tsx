'use client';

/**
 * Afzal Healthcare — Doctor Appointments Console
 * Filter upcoming/past/all encounters, update encounter statuses, record clinical notes,
 * and jump directly into the patient's Case Workspace.
 */

import { useState, useEffect, useCallback, useMemo, useId } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, CaseStatusBadge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import {
  APPOINTMENT_MODES,
  APPOINTMENT_MODE_LABELS,
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TYPE_LABELS,
} from '@/lib/constants';
import {
  formatConsultationScheduleDualTz,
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

const STATUS_OPTIONS = [
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'RESCHEDULED', label: 'Rescheduled' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export default function DoctorAppointmentsPage() {
  const [filter, setFilter] = useState<FilterTab>('upcoming');
  const [searchQuery, setSearchQuery] = useState('');
  const [appointments, setAppointments] = useState<DoctorAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Inline clinical notes editor
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');

  // Status transition confirmation & cancellation reason modal state
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    appt: DoctorAppointment;
    newStatus: string;
  } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{
    appt: DoctorAppointment;
    reason: string;
  } | null>(null);
  const cancelReasonId = useId();

  const loadAppointments = useCallback(
    async (activeFilter: FilterTab, isCancelled?: () => boolean) => {
      try {
        setLoading(true);
        const res = await fetch(`/api/v1/doctor/appointments?filter=${activeFilter}`);
        const json = await res.json();
        if (isCancelled?.()) return;

        if (!res.ok || !json.success) {
          toast.apiError(json, 'Failed to load appointments');
          return;
        }
        setAppointments(json.data?.appointments ?? []);
      } catch (err) {
        if (!isCancelled?.()) {
          toast.apiError(err, 'Network error loading appointments');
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
        toast.apiError(json, 'Failed to update appointment');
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
      toast.success('Appointment record updated.', 'Encounter Updated');
    } catch (err) {
      toast.apiError(err, 'Network error updating appointment');
    } finally {
      setUpdatingId(null);
      setPendingStatusChange(null);
      setCancelTarget(null);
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
        (APPOINTMENT_TYPE_LABELS[a.appointmentType] || a.appointmentType).toLowerCase().includes(q)
    );
  }, [appointments, searchQuery]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header & Filter Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold text-surface-900 tracking-tight">Clinical schedule</h1>
          <p className="text-sm text-surface-500 mt-0.5">
            Manage encounter statuses, document clinical observations, and open patient case workspaces.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-surface-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search clinical encounters"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter patient or hospital..."
              className="w-full min-h-11 ps-9 pe-3 py-2 rounded-md border border-surface-400 bg-white text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>

          <div className="inline-flex p-1 bg-surface-100 border border-surface-200 rounded-md self-start">
            {(['upcoming', 'past', 'all'] as FilterTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`min-h-10 px-3.5 py-1.5 rounded text-xs font-medium capitalize transition-colors ${
                  filter === tab
                    ? 'bg-white text-surface-900 shadow-2xs font-semibold'
                    : 'text-surface-600 hover:text-surface-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Appointments List */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="flex flex-col items-center gap-3">
            <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm font-medium text-surface-500">Loading encounters...</span>
          </div>
        </div>
      ) : filteredAppointments.length === 0 ? (
        <Card className="p-10 text-center text-sm text-surface-500">
          {appointments.length === 0
            ? `No ${filter === 'all' ? '' : `${filter} `}appointments found.`
            : 'No encounters match your search filter.'}
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredAppointments.map((appt) => {
            const targetCaseId = appt.case?.id || appt.caseId;
            const isEditingNotes = editingNotesId === appt.id;
            const isSaving = updatingId === appt.id;
            const dualTz = formatConsultationScheduleDualTz(appt.scheduledAt);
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
                        {APPOINTMENT_STATUS_LABELS[appt.status] || appt.status}
                      </Badge>
                      <Badge variant={isTeleconsult ? 'primary' : 'default'}>
                        {isTeleconsult && <Video className="w-3 h-3" aria-hidden="true" />}
                        <span>
                          {APPOINTMENT_MODE_LABELS[appt.mode || 'IN_PERSON'] || 'In-Person Hospital Visit'}
                        </span>
                      </Badge>
                      {appt.interpreterLanguage && (
                        <Badge variant="info">
                          <Languages className="w-3 h-3" aria-hidden="true" />
                          <span>Interpreter: {appt.interpreterLanguage}</span>
                        </Badge>
                      )}
                      {appt.case?.status && <CaseStatusBadge status={appt.case.status} />}
                      {appt.case?.isUrgent && (
                        <Badge variant="danger" size="sm">
                          <AlertTriangle className="w-3 h-3" /> Urgent Case
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-surface-600">
                      <span className="inline-flex items-center gap-1.5 font-medium text-primary-700 tabular-nums">
                        <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {APPOINTMENT_TYPE_LABELS[appt.appointmentType] || appt.appointmentType} —{' '}
                          {dualTz.istLabel}
                        </span>
                      </span>
                      <span className="text-xs text-surface-500 tabular-nums">
                        Local: {dualTz.localLabel}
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
                        <span>Join Video Consultation</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    )}
                    <div className="w-44">
                      <Select
                        aria-label={`Encounter status for ${appt.patient.user.fullName}`}
                        value={appt.status}
                        onChange={(newStatus) => {
                          if (newStatus === appt.status) return;
                          if (newStatus === 'CANCELLED') {
                            setCancelTarget({ appt, reason: '' });
                          } else {
                            setPendingStatusChange({ appt, newStatus });
                          }
                        }}
                        options={STATUS_OPTIONS}
                        disabled={isSaving}
                      />
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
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
                      {appt.clinicalNotes ? 'Edit Notes' : 'Add Notes'}
                    </Button>

                    {targetCaseId && (
                      <Link
                        href={`/doctor/cases/${targetCaseId}`}
                        className="inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium transition-colors"
                      >
                        <span>Case Workspace</span>
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </div>

                {/* Existing Notes Preview */}
                {!isEditingNotes && appt.clinicalNotes && (
                  <div className="p-3 rounded-md bg-surface-50 border border-surface-200 text-xs text-surface-700">
                    <span className="font-semibold text-surface-900 block mb-1">Clinical notes</span>
                    <p className="whitespace-pre-wrap">{appt.clinicalNotes}</p>
                  </div>
                )}

                {/* Inline Clinical Notes Editor */}
                {isEditingNotes && (
                  <div className="p-4 rounded-md bg-surface-50 border border-surface-200 space-y-3">
                    <label htmlFor={`notes-${appt.id}`} className="block text-xs font-medium text-surface-700">
                      Clinical encounter notes
                    </label>
                    <textarea
                      id={`notes-${appt.id}`}
                      rows={3}
                      value={notesDraft}
                      onChange={(e) => setNotesDraft(e.target.value)}
                      placeholder="Document assessment findings, vitals, operative summary, or post-op instructions..."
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
                        <X className="w-3.5 h-3.5" /> Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        isLoading={isSaving}
                        onClick={() =>
                          void handleUpdateAppointment(appt, appt.status, notesDraft)
                        }
                      >
                        <Save className="w-3.5 h-3.5" /> Save Clinical Notes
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
            ? 'Mark Encounter Completed?'
            : 'Confirm Encounter Status Change?'
        }
        message={
          pendingStatusChange?.newStatus === 'COMPLETED'
            ? 'Marking this consultation completed concludes the active clinical slot and records completion in the patient journey.'
            : 'Updating the encounter status notifies care coordination and updates the clinical schedule.'
        }
        details={
          pendingStatusChange
            ? ([
                {
                  label: 'Patient',
                  value: pendingStatusChange.appt.patient.user.fullName,
                },
                {
                  label: 'Scheduled Time',
                  value: formatConsultationScheduleDualTz(
                    pendingStatusChange.appt.scheduledAt
                  ).istLabel,
                },
                {
                  label: 'Status Change',
                  value: `${
                    APPOINTMENT_STATUS_LABELS[pendingStatusChange.appt.status] ||
                    pendingStatusChange.appt.status
                  } → ${
                    APPOINTMENT_STATUS_LABELS[pendingStatusChange.newStatus] ||
                    pendingStatusChange.newStatus
                  }`,
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={`Confirm ${
          pendingStatusChange
            ? APPOINTMENT_STATUS_LABELS[pendingStatusChange.newStatus] ||
              pendingStatusChange.newStatus
            : 'Update'
        }`}
        variant={pendingStatusChange?.newStatus === 'COMPLETED' ? 'primary' : 'warning'}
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
        onCancel={() => setPendingStatusChange(null)}
      />

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        preventClose={
          Boolean(cancelTarget) && updatingId === cancelTarget?.appt.id
        }
        title="Cancel Clinical Encounter"
        subtitle="Provide a clinical or scheduling cancellation reason before committing."
        maxWidth="md"
      >
        {cancelTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmedReason = cancelTarget.reason.trim();
              if (!trimmedReason) {
                toast.error('Please enter a cancellation reason.', 'Reason Required');
                return;
              }
              const existingNotes = cancelTarget.appt.clinicalNotes?.trim();
              const combinedNotes = existingNotes
                ? `${existingNotes}\n\nCancellation reason: ${trimmedReason}`
                : `Cancellation reason: ${trimmedReason}`;
              void handleUpdateAppointment(
                cancelTarget.appt,
                'CANCELLED',
                combinedNotes
              );
            }}
            className="space-y-4"
          >
            <dl className="bg-surface-50 border border-surface-200 rounded-md p-3 space-y-1.5 text-xs">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-surface-500">Patient</dt>
                <dd className="text-surface-900 font-medium text-end">
                  {cancelTarget.appt.patient.user.fullName}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-surface-500">Scheduled Time</dt>
                <dd className="text-surface-900 font-medium tabular-nums text-end">
                  {formatConsultationScheduleDualTz(cancelTarget.appt.scheduledAt).istLabel}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-surface-500">Transition</dt>
                <dd className="text-danger-700 font-medium text-end">
                  {APPOINTMENT_STATUS_LABELS[cancelTarget.appt.status] ||
                    cancelTarget.appt.status}{' '}
                  → Cancelled
                </dd>
              </div>
            </dl>

            <div className="space-y-1.5">
              <label
                htmlFor={cancelReasonId}
                className="block text-xs font-medium text-surface-700"
              >
                Cancellation Reason <span className="text-danger-600">*</span>
              </label>
              <textarea
                id={cancelReasonId}
                rows={3}
                required
                value={cancelTarget.reason}
                onChange={(e) =>
                  setCancelTarget((prev) =>
                    prev ? { ...prev, reason: e.target.value } : null
                  )
                }
                placeholder="Explain why this encounter is being cancelled or needs rescheduling..."
                className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-surface-200">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setCancelTarget(null)}
                disabled={updatingId === cancelTarget.appt.id}
              >
                Keep Encounter
              </Button>
              <Button
                type="submit"
                variant="danger"
                size="sm"
                isLoading={updatingId === cancelTarget.appt.id}
              >
                Confirm Cancellation
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
