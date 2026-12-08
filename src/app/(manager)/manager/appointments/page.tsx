'use client';

/**
 * Afzal Healthcare — Manager Appointments scheduler controller
 * Schedule, confirm, complete, reschedule, or cancel patient hospital appointments.
 */

import { useState, useEffect, useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { DatePicker } from '@/components/ui/DatePicker';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { APPOINTMENT_MODES } from '@/lib/constants';
import {
  formatConsultationScheduleDualTz,
  formatDoctorDisplayName,
  isSafeHttpUrl,
} from '@/lib/validation/booking-helpers';
import { Video, Languages, ExternalLink, Search } from 'lucide-react';

enum AppointmentStatus {
  SCHEDULED = 'SCHEDULED',
  CONFIRMED = 'CONFIRMED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  RESCHEDULED = 'RESCHEDULED',
}

enum AppointmentType {
  CONSULTATION = 'CONSULTATION',
  PRE_OP_ASSESSMENT = 'PRE_OP_ASSESSMENT',
  SURGERY = 'SURGERY',
  POST_OP_REVIEW = 'POST_OP_REVIEW',
}

interface Doctor {
  id: string;
  hospitalId?: string;
  fullName: string;
  specialisation: {
    name: string;
  };
}

interface Hospital {
  id: string;
  name: string;
  city: string;
}

interface CaseShort {
  id: string;
  status: string;
}

interface PatientShort {
  id: string;
  user: {
    fullName: string;
  };
  cases: CaseShort[];
}

interface Appointment {
  id: string;
  caseId: string;
  patientId: string;
  hospitalId: string;
  doctorId: string;
  appointmentType: AppointmentType;
  mode?: string;
  meetingUrl?: string | null;
  interpreterLanguage?: string | null;
  scheduledAt: string;
  status: AppointmentStatus;
  cancellationReason: string | null;
  clinicalNotes?: string | null;
  patient: {
    user: {
      fullName: string;
    };
  };
  doctor: {
    fullName: string;
    specialisation: {
      name: string;
    };
  };
  hospital: {
    name: string;
    city: string;
  };
}

export default function AppointmentsManager() {
  const locale = useLocale();
  const intlTag = LOCALE_META[normalizeLocale(locale)].intlTag;
  const t = useTranslations('portals.manager.appointments');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [patients, setPatients] = useState<PatientShort[]>([]);
  const [loading, setLoading] = useState(true);

  // Tab Filtering & Search
  const [activeTab, setActiveTab] = useState<'UPCOMING' | 'PAST'>('UPCOMING');
  const [searchQuery, setSearchQuery] = useState('');
  const [hospitalFilterId, setHospitalFilterId] = useState('');

  // Modals state
  const [isBookModalOpen, setIsBookModalOpen] = useState(false);
  const [reschedulingAppt, setReschedulingAppt] = useState<Appointment | null>(null);
  const [cancellingAppt, setCancellingAppt] = useState<Appointment | null>(null);

  // Form fields: Create
  const [targetPatientId, setTargetPatientId] = useState('');
  const [targetHospitalId, setTargetHospitalId] = useState('');
  const [targetDoctorId, setTargetDoctorId] = useState('');
  const [targetApptType, setTargetApptType] = useState<AppointmentType>(AppointmentType.CONSULTATION);
  const [targetMode, setTargetMode] = useState<string>(APPOINTMENT_MODES.IN_PERSON);
  const [targetMeetingUrl, setTargetMeetingUrl] = useState('');
  const [targetInterpreterLanguage, setTargetInterpreterLanguage] = useState('');
  const [scheduledAtStr, setScheduledAtStr] = useState('');

  // Form fields: Reschedule/Edit/Cancel
  const [rescheduleDateStr, setRescheduleDateStr] = useState('');
  const [editMode, setEditMode] = useState<string>(APPOINTMENT_MODES.IN_PERSON);
  const [editMeetingUrl, setEditMeetingUrl] = useState('');
  const [editInterpreterLanguage, setEditInterpreterLanguage] = useState('');
  const [cancellationReason, setCancellationReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [pendingQuickAction, setPendingQuickAction] = useState<{
    appt: Appointment;
    targetStatus: AppointmentStatus.CONFIRMED | AppointmentStatus.COMPLETED;
  } | null>(null);

  useEffect(() => {
    async function loadData() {
      try {
        const [apptsRes, metaRes] = await Promise.all([
          fetch('/api/v1/manager/appointments'),
          fetch('/api/v1/manager/appointments?meta=true'),
        ]);

        if (apptsRes.ok && metaRes.ok) {
          const apptsData = await apptsRes.json();
          const metaData = await metaRes.json();
          setAppointments(apptsData.appointments);
          setHospitals(metaData.hospitals);
          setDoctors(metaData.doctors);
          setPatients(metaData.patients);
        }
      } catch (err) {
        console.error('Failed to load appointments metadata:', err);
      } finally {
        setLoading(false);
      }
    }
    const timer = setTimeout(() => {
      void loadData();
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        if (params.get('book') === '1') {
          setIsBookModalOpen(true);
        }
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const handleCreateAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const patient = patients.find((p) => p.id === targetPatientId);
    const activeCase = patient?.cases[0];

    if (!activeCase) {
      setFormError(t('bookModal.errNoCase'));
      return;
    }

    if (!targetHospitalId || !targetDoctorId || !scheduledAtStr) {
      setFormError(t('bookModal.errMissingFields'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/manager/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId: activeCase.id,
          patientId: targetPatientId,
          hospitalId: targetHospitalId,
          doctorId: targetDoctorId,
          appointmentType: targetApptType,
          mode: targetMode,
          meetingUrl: targetMode === APPOINTMENT_MODES.TELECONSULTATION ? targetMeetingUrl.trim() || null : null,
          interpreterLanguage: targetInterpreterLanguage.trim() || null,
          scheduledAt: scheduledAtStr,
        }),
      });

      if (res.ok) {
        const reloadRes = await fetch('/api/v1/manager/appointments');
        if (reloadRes.ok) {
          const reloadData = await reloadRes.json();
          setAppointments(reloadData.appointments);
        }
        setIsBookModalOpen(false);
        setTargetPatientId('');
        setTargetHospitalId('');
        setTargetDoctorId('');
        setTargetApptType(AppointmentType.CONSULTATION);
        setTargetMode(APPOINTMENT_MODES.IN_PERSON);
        setTargetMeetingUrl('');
        setTargetInterpreterLanguage('');
        setScheduledAtStr('');
      } else {
        const errData = await res.json().catch(() => null);
        setFormError(translateApiError(errData, tErrors, t('bookModal.errCreateFailed')));
      }
    } catch (err) {
      console.error('Appointment schedule failed:', err);
      setFormError(t('bookModal.errCreateNet'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickStatus = async (appointmentId: string, status: AppointmentStatus) => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/manager/appointments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId, status }),
      });

      if (res.ok) {
        setAppointments((prev) =>
          prev.map((a) => (a.id === appointmentId ? { ...a, status } : a))
        );
      }
    } catch (err) {
      console.error('Quick status update failed:', err);
    } finally {
      setSubmitting(false);
      setPendingQuickAction(null);
    }
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reschedulingAppt) return;
    setFormError('');
    setSubmitting(true);

    const hasNewDate = Boolean(rescheduleDateStr);
    const normalizedMeetingUrl =
      editMode === APPOINTMENT_MODES.TELECONSULTATION ? editMeetingUrl.trim() || null : null;
    const normalizedInterpreter = editInterpreterLanguage.trim() || null;

    try {
      const res = await fetch('/api/v1/manager/appointments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId: reschedulingAppt.id,
          mode: editMode,
          meetingUrl: normalizedMeetingUrl,
          interpreterLanguage: normalizedInterpreter,
          ...(hasNewDate
            ? {
                scheduledAt: rescheduleDateStr,
                status: AppointmentStatus.RESCHEDULED,
              }
            : {}),
        }),
      });

      const data = await res.json().catch(() => null);
      if (res.ok) {
        const updated = data?.appointment as
          | {
              scheduledAt?: string;
              status?: AppointmentStatus;
              mode?: string;
              meetingUrl?: string | null;
              interpreterLanguage?: string | null;
            }
          | undefined;
        setAppointments((prev) =>
          prev.map((a) =>
            a.id === reschedulingAppt.id
              ? {
                  ...a,
                  mode: updated?.mode ?? editMode,
                  meetingUrl:
                    updated?.meetingUrl !== undefined
                      ? updated.meetingUrl
                      : normalizedMeetingUrl,
                  interpreterLanguage:
                    updated?.interpreterLanguage !== undefined
                      ? updated.interpreterLanguage
                      : normalizedInterpreter,
                  ...(hasNewDate
                    ? {
                        scheduledAt: updated?.scheduledAt ?? rescheduleDateStr,
                        status: updated?.status ?? AppointmentStatus.RESCHEDULED,
                      }
                    : {}),
                }
              : a
          )
        );
        setReschedulingAppt(null);
        setRescheduleDateStr('');
        setEditMeetingUrl('');
        setEditInterpreterLanguage('');
        setFormError('');
      } else {
        setFormError(translateApiError(data, tErrors, t('rescheduleModal.errUpdateFailed')));
      }
    } catch (err) {
      console.error('Reschedule failed:', err);
      setFormError(t('rescheduleModal.errNetwork'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancellingAppt || !cancellationReason) return;
    setSubmitting(true);

    try {
      const res = await fetch('/api/v1/manager/appointments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId: cancellingAppt.id,
          status: AppointmentStatus.CANCELLED,
          cancellationReason,
        }),
      });

      if (res.ok) {
        setAppointments((prev) =>
          prev.map((a) => (a.id === cancellingAppt.id ? { ...a, status: AppointmentStatus.CANCELLED, cancellationReason } : a))
        );
        setCancellingAppt(null);
        setCancellationReason('');
      }
    } catch (err) {
      console.error('Cancellation failed:', err);
    } finally {
      setSubmitting(false);
    }
  };

  const upcomingAppointments = appointments.filter(
    (a) => new Date(a.scheduledAt).getTime() >= new Date().getTime() && a.status !== 'CANCELLED' && a.status !== 'COMPLETED'
  );

  const pastAppointments = appointments.filter(
    (a) => new Date(a.scheduledAt).getTime() < new Date().getTime() || a.status === 'CANCELLED' || a.status === 'COMPLETED'
  );

  const baseRoster = activeTab === 'UPCOMING' ? upcomingAppointments : pastAppointments;
  const activeRoster = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return baseRoster.filter((appt) => {
      if (hospitalFilterId && appt.hospital.name !== hospitalFilterId) return false;
      if (!q) return true;
      return (
        appt.patient.user.fullName.toLowerCase().includes(q) ||
        appt.doctor.fullName.toLowerCase().includes(q) ||
        appt.hospital.name.toLowerCase().includes(q) ||
        appt.caseId.toLowerCase().includes(q)
      );
    });
  }, [baseRoster, searchQuery, hospitalFilterId]);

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">
            {t('subtitle')}
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setFormError('');
            setIsBookModalOpen(true);
          }}
        >
          {t('bookBtn')}
        </Button>
      </div>

      {/* Tabs navigation + Search / Hospital Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-surface-200 pb-3">
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            className={`min-h-11 px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors flex items-center gap-2 ${
              activeTab === 'UPCOMING'
                ? 'border-primary-600 text-primary-700'
                : 'border-transparent text-surface-500 hover:text-surface-800'
            }`}
            onClick={() => setActiveTab('UPCOMING')}
          >
            <span>{t('tabUpcoming')}</span>
            <span
              className={`px-1.5 py-0.5 text-xs rounded font-medium tabular-nums ${
                activeTab === 'UPCOMING'
                  ? 'bg-primary-50 text-primary-700 border border-primary-200'
                  : 'bg-surface-100 text-surface-600'
              }`}
            >
              {upcomingAppointments.length}
            </span>
          </button>
          <button
            type="button"
            className={`min-h-11 px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors flex items-center gap-2 ${
              activeTab === 'PAST'
                ? 'border-primary-600 text-primary-700'
                : 'border-transparent text-surface-500 hover:text-surface-800'
            }`}
            onClick={() => setActiveTab('PAST')}
          >
            <span>{t('tabPast')}</span>
            <span
              className={`px-1.5 py-0.5 text-xs rounded font-medium tabular-nums ${
                activeTab === 'PAST'
                  ? 'bg-primary-50 text-primary-700 border border-primary-200'
                  : 'bg-surface-100 text-surface-600'
              }`}
            >
              {pastAppointments.length}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-56">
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
              className="w-full min-h-11 ps-9 pe-3 py-2 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>

          <select
            aria-label={t('filterHospitalAria')}
            value={hospitalFilterId}
            onChange={(e) => setHospitalFilterId(e.target.value)}
            className="min-h-11 px-3 py-2 rounded-md border border-surface-400 bg-white text-sm font-medium text-surface-800 focus:outline-none focus:border-primary-600"
          >
            <option value="">{t('allHospitals')}</option>
            {hospitals.map((h) => (
              <option key={h.id} value={h.name}>
                {h.name} ({h.city})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table list */}
      <Card padding="none" className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-surface-50 border-b border-surface-200">
                <th className="px-5 py-3 text-xs font-medium uppercase tracking-wide text-surface-500">{t('colPatient')}</th>
                <th className="px-5 py-3 text-xs font-medium uppercase tracking-wide text-surface-500">{t('colDoctorHospital')}</th>
                <th className="px-5 py-3 text-xs font-medium uppercase tracking-wide text-surface-500">{t('colTypeMode')}</th>
                <th className="px-5 py-3 text-xs font-medium uppercase tracking-wide text-surface-500">{t('colSchedule')}</th>
                <th className="px-5 py-3 text-xs font-medium uppercase tracking-wide text-surface-500">{t('colStatusNotes')}</th>
                <th className="px-5 py-3 text-xs font-medium uppercase tracking-wide text-surface-500 text-center">{t('colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-200">
              {activeRoster.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-sm text-surface-500">
                    {t('emptyTable')}
                  </td>
                </tr>
              ) : (
                activeRoster.map((appt) => {
                  const dualTz = formatConsultationScheduleDualTz(
                    appt.scheduledAt,
                    intlTag,
                    t('istSuffix')
                  );
                  const isTeleconsult = appt.mode === APPOINTMENT_MODES.TELECONSULTATION;
                  return (
                    <tr key={appt.id} className="hover:bg-surface-50 transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="text-sm font-semibold text-surface-900">{appt.patient.user.fullName}</p>
                        <p className="text-xs text-surface-500 font-mono">
                          {t('caseIdPrefix', { id: appt.caseId })}
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="text-sm font-medium text-surface-900">{formatDoctorDisplayName(appt.doctor.fullName)}</p>
                        <p className="text-xs text-surface-500">
                          {appt.doctor.specialisation.name} • {appt.hospital.name} ({appt.hospital.city})
                        </p>
                      </td>
                      <td className="px-5 py-3.5 space-y-1.5">
                        <div className="flex flex-wrap gap-1.5">
                          <span className="inline-flex items-center bg-surface-100 text-surface-700 px-2 py-0.5 rounded-md text-xs font-medium border border-surface-200">
                            {localizeEnumLabel(appt.appointmentType, tEnums, 'label')}
                          </span>
                          <Badge variant={isTeleconsult ? 'primary' : 'default'} size="sm">
                            {isTeleconsult && <Video className="w-3 h-3" aria-hidden="true" />}
                            <span>{localizeEnumLabel(appt.mode || 'IN_PERSON', tEnums, 'label')}</span>
                          </Badge>
                        </div>
                        {appt.interpreterLanguage && (
                          <Badge variant="info" size="sm">
                            <Languages className="w-3 h-3" aria-hidden="true" />
                            <span>{t('interpreterLabel', { language: appt.interpreterLanguage })}</span>
                          </Badge>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-surface-700 tabular-nums">
                        <p className="font-medium text-surface-900">{dualTz.istLabel}</p>
                        <p className="text-xs text-surface-500">
                          {t('localPrefix', { time: dualTz.localLabel })}
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-md border ${
                            appt.status === 'CANCELLED'
                              ? 'bg-danger-50 text-danger-700 border-danger-200'
                              : appt.status === 'COMPLETED'
                              ? 'bg-surface-100 text-surface-600 border-surface-200'
                              : 'bg-primary-50 text-primary-700 border-primary-200'
                          }`}
                        >
                          {localizeEnumLabel(appt.status, tEnums, 'status')}
                        </span>
                        {appt.cancellationReason && (
                          <p className="text-xs text-danger-600 mt-1 max-w-[180px] truncate" title={appt.cancellationReason}>
                            {t('reasonPrefix', { reason: appt.cancellationReason })}
                          </p>
                        )}
                        {appt.clinicalNotes && (
                          <p className="text-xs text-surface-600 mt-1 max-w-[200px] truncate" title={appt.clinicalNotes}>
                            {t('notesPrefix', { notes: appt.clinicalNotes })}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <div className="flex flex-wrap justify-center gap-1.5">
                          {isTeleconsult &&
                            isSafeHttpUrl(appt.meetingUrl) &&
                            appt.meetingUrl &&
                            appt.status !== 'CANCELLED' &&
                            appt.status !== 'COMPLETED' && (
                              <a
                                href={appt.meetingUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 min-h-11 px-3 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium transition-colors"
                              >
                                <Video className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('joinVideoBtn')}</span>
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                          {appt.status !== 'CANCELLED' && appt.status !== 'COMPLETED' && (
                            <>
                              {(appt.status === 'SCHEDULED' || appt.status === 'RESCHEDULED') && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={submitting}
                                  onClick={() =>
                                    setPendingQuickAction({
                                      appt,
                                      targetStatus: AppointmentStatus.CONFIRMED,
                                    })
                                  }
                                >
                                  {t('confirmBtn')}
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={submitting}
                                onClick={() =>
                                  setPendingQuickAction({
                                    appt,
                                    targetStatus: AppointmentStatus.COMPLETED,
                                  })
                                }
                              >
                                {t('completeBtn')}
                              </Button>
                              <Button
                                size="sm"
                                onClick={() => {
                                  setFormError('');
                                  setReschedulingAppt(appt);
                                  setRescheduleDateStr('');
                                  setEditMode(appt.mode || APPOINTMENT_MODES.IN_PERSON);
                                  setEditMeetingUrl(appt.meetingUrl || '');
                                  setEditInterpreterLanguage(appt.interpreterLanguage || '');
                                }}
                              >
                                {t('rescheduleVideoBtn')}
                              </Button>
                              <Button size="sm" variant="secondary" onClick={() => setCancellingAppt(appt)}>
                                {t('cancelBtn')}
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Booking Modal */}
      <Modal
        open={isBookModalOpen}
        onClose={() => {
          setFormError('');
          setIsBookModalOpen(false);
        }}
        preventClose={submitting}
        title={t('bookModal.title')}
        subtitle={t('bookModal.subtitle')}
        maxWidth="md"
      >
        <form onSubmit={handleCreateAppointment} className="space-y-4 text-sm text-surface-700">
          {formError && (
            <div role="alert" className="bg-danger-50 text-danger-800 p-3 rounded-md border border-danger-200 text-sm font-medium">
              {formError}
            </div>
          )}

          <Select
            label={t('bookModal.patientLabel')}
            value={targetPatientId}
            onChange={setTargetPatientId}
            options={[
              { value: '', label: t('bookModal.choosePatient') },
              ...patients.map((p) => ({
                value: p.id,
                label: `${p.user.fullName}${p.cases.length === 0 ? ` ${t('bookModal.noActiveCases')}` : ''}`,
              })),
            ]}
            searchable
            required
          />

          <Select
            label={t('bookModal.hospitalLabel')}
            value={targetHospitalId}
            onChange={(val) => {
              setTargetHospitalId(val);
              setTargetDoctorId('');
            }}
            options={[
              { value: '', label: t('bookModal.chooseHospital') },
              ...hospitals.map((h) => ({
                value: h.id,
                label: `${h.name} (${h.city})`,
              })),
            ]}
            searchable
            required
          />

          <Select
            label={t('bookModal.doctorLabel')}
            value={targetDoctorId}
            onChange={(val) => {
              setTargetDoctorId(val);
              const matched = doctors.find((d) => d.id === val);
              if (matched && matched.hospitalId && matched.hospitalId !== targetHospitalId) {
                setTargetHospitalId(matched.hospitalId);
              }
            }}
            options={[
              { value: '', label: t('bookModal.chooseDoctor') },
              ...doctors
                .filter((d) => !targetHospitalId || d.hospitalId === targetHospitalId)
                .map((d) => ({
                  value: d.id,
                  label: `${formatDoctorDisplayName(d.fullName)} (${d.specialisation.name})`,
                })),
            ]}
            searchable
            required
          />

          <Select
            label={t('bookModal.typeLabel')}
            value={targetApptType}
            onChange={(val) => setTargetApptType(val as AppointmentType)}
            options={[
              { value: AppointmentType.CONSULTATION, label: localizeEnumLabel('CONSULTATION', tEnums, 'label') },
              { value: AppointmentType.PRE_OP_ASSESSMENT, label: localizeEnumLabel('PRE_OP_ASSESSMENT', tEnums, 'label') },
              { value: AppointmentType.SURGERY, label: localizeEnumLabel('SURGERY', tEnums, 'label') },
              { value: AppointmentType.POST_OP_REVIEW, label: localizeEnumLabel('POST_OP_REVIEW', tEnums, 'label') },
            ]}
            required
          />

          <Select
            label={t('bookModal.modeLabel')}
            value={targetMode}
            onChange={setTargetMode}
            options={[
              {
                value: APPOINTMENT_MODES.IN_PERSON,
                label: localizeEnumLabel('IN_PERSON', tEnums, 'label'),
              },
              {
                value: APPOINTMENT_MODES.TELECONSULTATION,
                label: localizeEnumLabel('TELECONSULTATION', tEnums, 'label'),
              },
            ]}
            required
          />

          {targetMode === APPOINTMENT_MODES.TELECONSULTATION && (
            <Input
              label={t('bookModal.urlLabel')}
              type="url"
              placeholder={t('bookModal.urlPlaceholder')}
              value={targetMeetingUrl}
              onChange={(e) => setTargetMeetingUrl(e.target.value)}
            />
          )}

          <DatePicker
            label={t('bookModal.scheduledLabel')}
            timezoneLabel={t('bookModal.tzLabel')}
            value={scheduledAtStr}
            onChange={setScheduledAtStr}
            showTimePicker={true}
            placeholder={t('bookModal.pickDatePlaceholder')}
          />

          <Input
            label={t('bookModal.interpreterLabel')}
            type="text"
            placeholder={t('bookModal.interpreterPlaceholder')}
            value={targetInterpreterLanguage}
            onChange={(e) => setTargetInterpreterLanguage(e.target.value)}
          />

          <div className="pt-3 border-t border-surface-200 flex gap-2">
            <Button className="flex-1" type="submit" size="sm" isLoading={submitting} disabled={submitting}>
              {submitting ? t('bookModal.submittingBtn') : t('bookModal.bookBtn')}
            </Button>
            <Button
              className="flex-1"
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => {
                setFormError('');
                setIsBookModalOpen(false);
              }}
              disabled={submitting}
            >
              {t('bookModal.cancelBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reschedule / Teleconsultation Modal */}
      <Modal
        open={Boolean(reschedulingAppt)}
        onClose={() => {
          setReschedulingAppt(null);
          setFormError('');
        }}
        preventClose={submitting}
        title={t('rescheduleModal.title')}
        subtitle={reschedulingAppt ? `${reschedulingAppt.patient.user.fullName} · ${formatDoctorDisplayName(reschedulingAppt.doctor.fullName)}` : undefined}
        maxWidth="md"
      >
        <form onSubmit={handleReschedule} className="space-y-4 text-sm text-surface-700">
          {formError && (
            <div
              role="alert"
              className="bg-danger-50 text-danger-800 p-3 rounded-md border border-danger-200 text-sm font-medium"
            >
              {formError}
            </div>
          )}

          <Select
            label={t('rescheduleModal.modeLabel')}
            value={editMode}
            onChange={setEditMode}
            options={[
              {
                value: APPOINTMENT_MODES.IN_PERSON,
                label: localizeEnumLabel('IN_PERSON', tEnums, 'label'),
              },
              {
                value: APPOINTMENT_MODES.TELECONSULTATION,
                label: localizeEnumLabel('TELECONSULTATION', tEnums, 'label'),
              },
            ]}
            required
          />

          {editMode === APPOINTMENT_MODES.TELECONSULTATION && (
            <Input
              label={t('rescheduleModal.urlLabel')}
              type="url"
              placeholder={t('rescheduleModal.urlPlaceholder')}
              value={editMeetingUrl}
              onChange={(e) => setEditMeetingUrl(e.target.value)}
            />
          )}

          <Input
            label={t('rescheduleModal.interpreterLabel')}
            type="text"
            placeholder={t('rescheduleModal.interpreterPlaceholder')}
            value={editInterpreterLanguage}
            onChange={(e) => setEditInterpreterLanguage(e.target.value)}
          />

          <DatePicker
            label={t('rescheduleModal.newDateLabel')}
            timezoneLabel={t('rescheduleModal.tzLabel')}
            value={rescheduleDateStr}
            onChange={setRescheduleDateStr}
            showTimePicker={true}
            placeholder={t('rescheduleModal.pickNewPlaceholder')}
          />

          <div className="flex gap-2 pt-3 border-t border-surface-200">
            <Button className="flex-1" type="submit" size="sm" isLoading={submitting} disabled={submitting}>
              {submitting ? t('rescheduleModal.savingBtn') : t('rescheduleModal.saveBtn')}
            </Button>
            <Button
              className="flex-1"
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => {
                setFormError('');
                setReschedulingAppt(null);
              }}
              disabled={submitting}
            >
              {t('rescheduleModal.cancelBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Cancel Modal */}
      <Modal
        open={Boolean(cancellingAppt)}
        onClose={() => setCancellingAppt(null)}
        preventClose={submitting}
        title={t('cancelModal.title')}
        subtitle={cancellingAppt ? `${cancellingAppt.patient.user.fullName} · ${formatDoctorDisplayName(cancellingAppt.doctor.fullName)}` : undefined}
        maxWidth="sm"
      >
        <form onSubmit={handleCancel} className="space-y-4 text-sm text-surface-700">
          <div className="space-y-1.5">
            <label htmlFor="reason" className="block text-[13px] font-medium text-surface-700">
              {t('cancelModal.reasonLabel')}
            </label>
            <textarea
              id="reason"
              rows={3}
              className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm leading-relaxed text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none"
              placeholder={t('cancelModal.reasonPlaceholder')}
              value={cancellationReason}
              onChange={(e) => setCancellationReason(e.target.value)}
              required
            />
          </div>

          <div className="flex gap-2 pt-3 border-t border-surface-200">
            <Button
              className="flex-1"
              variant="danger"
              type="submit"
              size="sm"
              isLoading={submitting}
              disabled={submitting}
            >
              {submitting ? t('cancelModal.cancellingBtn') : t('cancelModal.confirmBtn')}
            </Button>
            <Button
              className="flex-1"
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => setCancellingAppt(null)}
              disabled={submitting}
            >
              {t('cancelModal.keepBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingQuickAction)}
        title={
          pendingQuickAction?.targetStatus === AppointmentStatus.CONFIRMED
            ? t('confirmQuick.confirmTitle')
            : t('confirmQuick.completeTitle')
        }
        message={
          pendingQuickAction?.targetStatus === AppointmentStatus.CONFIRMED
            ? t('confirmQuick.confirmMsg')
            : t('confirmQuick.completeMsg')
        }
        details={
          pendingQuickAction
            ? ([
                {
                  label: t('confirmQuick.detailPatient'),
                  value: pendingQuickAction.appt.patient.user.fullName,
                },
                {
                  label: t('confirmQuick.detailDoctorType'),
                  value: `${formatDoctorDisplayName(
                    pendingQuickAction.appt.doctor.fullName
                  )} · ${localizeEnumLabel(pendingQuickAction.appt.appointmentType, tEnums, 'label')}`,
                },
                {
                  label: t('confirmQuick.detailTime'),
                  value: formatConsultationScheduleDualTz(
                    pendingQuickAction.appt.scheduledAt,
                    intlTag,
                    t('istSuffix')
                  ).istLabel,
                },
                {
                  label: t('confirmQuick.detailAction'),
                  value:
                    pendingQuickAction.targetStatus === AppointmentStatus.CONFIRMED
                      ? t('confirmQuick.actionConfirm')
                      : t('confirmQuick.actionComplete'),
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={
          pendingQuickAction?.targetStatus === AppointmentStatus.CONFIRMED
            ? t('confirmQuick.btnConfirm')
            : t('confirmQuick.btnComplete')
        }
        variant={
          pendingQuickAction?.targetStatus === AppointmentStatus.COMPLETED
            ? 'warning'
            : 'primary'
        }
        loading={submitting}
        onConfirm={() => {
          if (pendingQuickAction) {
            void handleQuickStatus(
              pendingQuickAction.appt.id,
              pendingQuickAction.targetStatus
            );
          }
        }}
        onCancel={() => setPendingQuickAction(null)}
      />
    </div>
  );
}
