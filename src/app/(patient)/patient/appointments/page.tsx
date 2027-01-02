'use client';

/**
 * Afzal Healthcare — Consultations & Care Schedule
 * Clean architectural 8px/6px schedule layout, aligned grid, and restrained typography.
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Select, SelectOption } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { RowActionsMenu, type RowActionItem } from '@/components/ui/RowActionsMenu';
import { toast } from '@/components/ui/Toast';
import {
  APPOINTMENT_MODES,
  COMMON_LANGUAGES,
} from '@/lib/constants';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import {
  formatConsultationScheduleDualTz,
  formatDoctorDisplayName,
  isDoctorAvailableOnDate,
  isGoogleMeetUrl,
  isSafeHttpUrl,
} from '@/lib/validation/booking-helpers';
import {
  Calendar,
  Building2,
  UserCheck,
  Plus,
  LayoutGrid,
  Table as TableIcon,
  Clock,
  AlertCircle,
  Stethoscope,
  RefreshCw,
  Video,
  Languages,
  ExternalLink,
  X,
} from 'lucide-react';

interface Hospital {
  id: string;
  name: string;
  city: string;
}

interface Doctor {
  id: string;
  fullName: string;
  hospitalId: string;
  availableDays?: unknown;
}

const WEEKDAY_REF_DATES: Record<string, string> = {
  MON: '2024-01-01T12:00:00Z',
  TUE: '2024-01-02T12:00:00Z',
  WED: '2024-01-03T12:00:00Z',
  THU: '2024-01-04T12:00:00Z',
  FRI: '2024-01-05T12:00:00Z',
  SAT: '2024-01-06T12:00:00Z',
  SUN: '2024-01-07T12:00:00Z',
};

const WEEKDAY_ORDER = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;

function normalizeAvailableDays(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set(
    raw
      .filter((d): d is string => typeof d === 'string')
      .map((d) => d.trim().toUpperCase().slice(0, 3))
      .filter((d) => d in WEEKDAY_REF_DATES)
  );
  return WEEKDAY_ORDER.filter((day) => valid.has(day));
}

function parseAsIstDate(rawDateTime: string): Date {
  if (!rawDateTime) return new Date(NaN);
  const trimmed = rawDateTime.trim();
  if (/Z$|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    return new Date(trimmed);
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}:00+05:30`);
  }
  return new Date(`${trimmed}+05:30`);
}

interface Appointment {
  id: string;
  scheduledAt: string;
  appointmentType: string;
  mode?: string;
  meetingUrl?: string | null;
  interpreterLanguage?: string | null;
  status: string;
  cancellationReason: string | null;
  hospital: {
    name: string;
    city: string;
  };
  doctor: {
    fullName: string;
    qualification: string | null;
  };
}

const STATUS_FILTER_IDS = ['ALL', 'UPCOMING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'] as const;

export default function AppointmentsPage() {
  const locale = normalizeLocale(useLocale());
  const intlTag = LOCALE_META[locale].intlTag;
  const t = useTranslations('patient.appointments');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const formatAvailableDaysLabel = useCallback(
    (raw: unknown): string => {
      const days = normalizeAvailableDays(raw);
      if (days.length === 0) return '';
      const formatter = new Intl.DateTimeFormat(intlTag, {
        weekday: 'short',
        timeZone: 'UTC',
      });
      return days.map((code) => formatter.format(new Date(WEEKDAY_REF_DATES[code]))).join(', ');
    },
    [intlTag]
  );

  const istHospitalSuffix = t.has('istHospitalSuffix')
    ? t('istHospitalSuffix')
    : 'IST (Hospital)';

  const appointmentModeOptions: SelectOption[] = useMemo(
    () => [
      {
        value: APPOINTMENT_MODES.TELECONSULTATION,
        label: t('modes.TELECONSULTATION.label'),
        description: t('modes.TELECONSULTATION.desc'),
      },
      {
        value: APPOINTMENT_MODES.IN_PERSON,
        label: t('modes.IN_PERSON.label'),
        description: t('modes.IN_PERSON.desc'),
      },
    ],
    [t]
  );

  const statusFilters = useMemo(
    () => STATUS_FILTER_IDS.map((id) => ({ id, label: t(`filters.${id}`) })),
    [t]
  );

  const appointmentTypeOptions: SelectOption[] = useMemo(
    () => [
      {
        value: 'CONSULTATION',
        label: t('sessionTypes.CONSULTATION.label'),
        description: t('sessionTypes.CONSULTATION.desc'),
      },
      {
        value: 'PRE_OP_ASSESSMENT',
        label: t('sessionTypes.PRE_OP_ASSESSMENT.label'),
        description: t('sessionTypes.PRE_OP_ASSESSMENT.desc'),
      },
      {
        value: 'POST_OP_REVIEW',
        label: t('sessionTypes.POST_OP_REVIEW.label'),
        description: t('sessionTypes.POST_OP_REVIEW.desc'),
      },
    ],
    [t]
  );

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmitLoading, setIsSubmitLoading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState('ALL');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [errorMsg, setErrorMsg] = useState('');

  const [selectedHospital, setSelectedHospital] = useState('');
  const [selectedDoctor, setSelectedDoctor] = useState('');
  const [selectedType, setSelectedType] = useState('CONSULTATION');
  const [selectedMode, setSelectedMode] = useState<string>(APPOINTMENT_MODES.TELECONSULTATION);
  const [interpreterLanguage, setInterpreterLanguage] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');

  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [isCancelLoading, setIsCancelLoading] = useState(false);

  const fetchAppointments = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/v1/patient/appointments?meta=true');
      const data = await res.json();

      if (res.ok && data.success && data.data) {
        setAppointments(data.data.appointments || []);
        if (data.data.metadata) {
          setHospitals(data.data.metadata.hospitals || []);
          setDoctors(data.data.metadata.doctors || []);
          setActiveCaseId(data.data.metadata.activeCaseId || null);
        }
      } else {
        setLoadError(data?.error?.message || '__LOAD_FAILED__');
      }
    } catch (err) {
      console.error('Failed to load appointments data', err);
      setLoadError('__LOAD_NET__');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchAppointments();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchAppointments]);

  const selectedDoctorObj = useMemo(
    () => doctors.find((d) => d.id === selectedDoctor) ?? null,
    [doctors, selectedDoctor]
  );

  const selectedDoctorDaysLabel = useMemo(
    () => (selectedDoctorObj ? formatAvailableDaysLabel(selectedDoctorObj.availableDays) : ''),
    [selectedDoctorObj, formatAvailableDaysLabel]
  );

  const isSelectedDayUnavailable = useMemo(() => {
    if (!selectedDoctorObj || !scheduledAt) return false;
    const days = normalizeAvailableDays(selectedDoctorObj.availableDays);
    if (days.length === 0) return false;
    const istDate = parseAsIstDate(scheduledAt);
    if (Number.isNaN(istDate.getTime())) return false;
    return !isDoctorAvailableOnDate(days, istDate);
  }, [selectedDoctorObj, scheduledAt]);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!activeCaseId) {
      setErrorMsg(t('validationNoCase'));
      return;
    }
    if (!selectedHospital || !selectedDoctor || !scheduledAt) {
      setErrorMsg(t('validationMissingFields'));
      return;
    }
    if (isSelectedDayUnavailable) {
      setErrorMsg(
        t.has('doctorUnavailableOnDay')
          ? t('doctorUnavailableOnDay', { days: selectedDoctorDaysLabel })
          : `Selected specialist is only available on: ${selectedDoctorDaysLabel} (IST). Please choose another day.`
      );
      return;
    }

    const scheduledAtDate = parseAsIstDate(scheduledAt);
    if (Number.isNaN(scheduledAtDate.getTime())) {
      setErrorMsg(t('validationMissingFields'));
      return;
    }

    setIsSubmitLoading(true);
    try {
      const res = await fetch('/api/v1/patient/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId: activeCaseId,
          hospitalId: selectedHospital,
          doctorId: selectedDoctor,
          appointmentType: selectedType,
          mode: selectedMode,
          interpreterLanguage: interpreterLanguage.trim() || undefined,
          scheduledAt: scheduledAtDate.toISOString(),
        }),
      });

      const data = await res.json();
      if (data.success) {
        toast.success(
          t('bookSuccessToast'),
          t('bookSuccessTitle')
        );
        setIsModalOpen(false);
        setSelectedHospital('');
        setSelectedDoctor('');
        setSelectedType('CONSULTATION');
        setSelectedMode(APPOINTMENT_MODES.TELECONSULTATION);
        setInterpreterLanguage('');
        setScheduledAt('');
        void fetchAppointments();
      } else {
        setErrorMsg(translateApiError(data.error, tErrors, t('bookFailed')));
      }
    } catch {
      setErrorMsg(t('bookNetworkError'));
    } finally {
      setIsSubmitLoading(false);
    }
  };

  const handleSelfCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancelError('');

    if (cancelReason.trim().length < 3) {
      setCancelError(t('cancelReasonError'));
      return;
    }

    setIsCancelLoading(true);
    try {
      const res = await fetch('/api/v1/patient/appointments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId: cancelTarget.id,
          cancellationReason: cancelReason.trim(),
        }),
      });

      const data = await res.json();
      if (data.success) {
        toast.success(
          t('cancelSuccessToast'),
          t('cancelSuccessTitle')
        );
        setCancelTarget(null);
        setCancelReason('');
        void fetchAppointments();
      } else {
        setCancelError(translateApiError(data.error, tErrors, t('cancelFailed')));
      }
    } catch {
      setCancelError(t('cancelNetworkError'));
    } finally {
      setIsCancelLoading(false);
    }
  };

  const hospitalSelectOptions: SelectOption[] = hospitals.map((h) => ({
    value: h.id,
    label: `${h.name} (${h.city})`,
    description: h.city,
  }));

  const hospitalMap = useMemo(() => {
    const map = new Map<string, Hospital>();
    hospitals.forEach((h) => map.set(h.id, h));
    return map;
  }, [hospitals]);

  const filteredDoctorOptions: SelectOption[] = useMemo(() => {
    const matching = selectedHospital
      ? doctors.filter((doc) => doc.hospitalId === selectedHospital)
      : doctors;
    return matching.map((d) => {
      const hosp = hospitalMap.get(d.hospitalId);
      const baseDesc = hosp ? `${hosp.name} (${hosp.city})` : t('specialistDefaultDesc');
      const daysLabel = formatAvailableDaysLabel(d.availableDays);
      return {
        value: d.id,
        label: formatDoctorDisplayName(d.fullName),
        description: daysLabel ? `${baseDesc} · ${daysLabel} (IST)` : baseDesc,
      };
    });
  }, [doctors, selectedHospital, hospitalMap, formatAvailableDaysLabel, t]);

  const interpreterOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('noInterpreterNeeded') },
      ...COMMON_LANGUAGES.map((lang) => ({ value: lang, label: lang })),
    ],
    [t]
  );

  const upcomingAppointments = useMemo(() => {
    const now = new Date();
    return appointments.filter(
      (app) =>
        new Date(app.scheduledAt) >= now &&
        app.status !== 'CANCELLED' &&
        app.status !== 'COMPLETED'
    );
  }, [appointments]);

  const pastAppointments = useMemo(() => {
    return appointments.filter((app) => new Date(app.scheduledAt) < new Date());
  }, [appointments]);

  const filteredAppointmentsList = useMemo(() => {
    return appointments.filter((app) => {
      if (selectedFilter === 'ALL') return true;
      if (selectedFilter === 'UPCOMING') {
        return (
          new Date(app.scheduledAt) >= new Date() &&
          app.status !== 'CANCELLED' &&
          app.status !== 'COMPLETED'
        );
      }
      return app.status === selectedFilter;
    });
  }, [appointments, selectedFilter]);

  const getStatusBadgeVariant = (status: string) => {
    switch (status) {
      case 'CONFIRMED':
      case 'COMPLETED':
        return 'success';
      case 'CANCELLED':
        return 'danger';
      case 'SCHEDULED':
      case 'RESCHEDULED':
        return 'primary';
      default:
        return 'default';
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-14 rounded-lg bg-surface-200/70 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-20 rounded-lg bg-white border border-surface-200 animate-pulse"
            />
          ))}
        </div>
        <div className="h-64 rounded-lg bg-white border border-surface-200 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10 animate-fade-in">
      {/* Flat Aligned Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">
            {t('title')}
          </h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">
            {t('subtitle')}
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={() => setIsModalOpen(true)}
          className="self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{t('requestBtn')}</span>
        </Button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-danger-50 border border-danger-200 text-danger-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-semibold">{t('loadErrorHeading')}</h2>
              <p className="text-xs text-danger-800 mt-0.5">
                {loadError === '__LOAD_NET__'
                  ? t('loadNetworkError')
                  : loadError === '__LOAD_FAILED__'
                  ? t('loadErrorFallback')
                  : translateApiError(loadError, tErrors, t('loadErrorFallback'))}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void fetchAppointments()}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('retryBtn')}</span>
          </Button>
        </div>
      )}

      {/* Restrained Neutral Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('stats.upcoming')}</p>
          <p className="text-2xl font-bold text-surface-900 mt-1 tabular-nums">
            {upcomingAppointments.length}
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('stats.confirmedCompleted')}</p>
          <p className="text-2xl font-bold text-surface-900 mt-1 tabular-nums">
            {appointments.filter((a) => a.status === 'CONFIRMED' || a.status === 'COMPLETED').length}
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('stats.partnerHospitals')}</p>
          <p className="text-2xl font-bold text-surface-900 mt-1 tabular-nums">
            {hospitals.length}
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('stats.pastVisits')}</p>
          <p className="text-2xl font-bold text-surface-900 mt-1 tabular-nums">
            {pastAppointments.length}
          </p>
        </Card>
      </div>

      {/* Filter & View Switcher Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="group"
          aria-label={t('filterAria')}
          className="edge-fade-scroller flex items-center gap-1.5 w-full sm:w-auto"
        >
          {statusFilters.map((filter) => (
            <button
              key={filter.id}
              type="button"
              aria-pressed={selectedFilter === filter.id}
              onClick={() => setSelectedFilter(filter.id)}
              className={`min-h-11 px-3.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors border ${
                selectedFilter === filter.id
                  ? 'bg-primary-50 text-primary-900 border-primary-300'
                  : 'bg-white text-surface-600 hover:bg-surface-50 border-surface-200'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label={t('layoutAria')}
          className="flex items-center bg-surface-100 p-0.5 rounded-md border border-surface-200 self-end sm:self-auto shrink-0"
        >
          <button
            type="button"
            aria-pressed={viewMode === 'cards'}
            onClick={() => setViewMode('cards')}
            className={`min-h-11 px-3 rounded text-xs font-medium transition-colors flex items-center gap-1.5 ${
              viewMode === 'cards'
                ? 'bg-white text-surface-900 shadow-2xs'
                : 'text-surface-600 hover:text-surface-900'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('cardsView')}</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'table'}
            onClick={() => setViewMode('table')}
            className={`min-h-11 px-3 rounded text-xs font-medium transition-colors flex items-center gap-1.5 ${
              viewMode === 'table'
                ? 'bg-white text-surface-900 shadow-2xs'
                : 'text-surface-600 hover:text-surface-900'
            }`}
          >
            <TableIcon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('tableView')}</span>
          </button>
        </div>
      </div>

      {/* View 1: Cards */}
      {viewMode === 'cards' && filteredAppointmentsList.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredAppointmentsList.map((app) => {
            const dualTz = formatConsultationScheduleDualTz(
              app.scheduledAt,
              intlTag,
              istHospitalSuffix
            );
            const isTeleconsult = app.mode === APPOINTMENT_MODES.TELECONSULTATION;
            const canJoinVideo =
              isTeleconsult &&
              isSafeHttpUrl(app.meetingUrl) &&
              app.status !== 'CANCELLED' &&
              app.status !== 'COMPLETED';

            return (
              <Card key={app.id} hover className="p-5 flex flex-col justify-between space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-md bg-surface-100 text-surface-700 border border-surface-200 flex items-center justify-center font-semibold text-xs shrink-0">
                      {t('drShort')}
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs text-surface-600 font-medium">
                        {localizeEnumLabel(app.appointmentType, tEnums, 'label')}
                      </span>
                      <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900 truncate">
                        {formatDoctorDisplayName(app.doctor.fullName)}
                      </h2>
                      {app.doctor.qualification && (
                        <p className="text-xs text-surface-500 truncate">{app.doctor.qualification}</p>
                      )}
                    </div>
                  </div>

                  <Badge variant={getStatusBadgeVariant(app.status)} dot>
                    {localizeEnumLabel(app.status, tEnums, 'status')}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={isTeleconsult ? 'primary' : 'default'}>
                    {isTeleconsult ? (
                      <Video className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <Building2 className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>
                      {localizeEnumLabel(app.mode || 'IN_PERSON', tEnums, 'label')}
                    </span>
                  </Badge>

                  {app.interpreterLanguage && (
                    <Badge variant="info">
                      <Languages className="w-3 h-3" aria-hidden="true" />
                      <span>{t('interpreterBadge', { language: app.interpreterLanguage })}</span>
                    </Badge>
                  )}
                </div>

                <div className="bg-surface-50 px-3.5 py-3 rounded-md space-y-1.5 text-xs text-surface-700">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden="true" />
                    <span className="font-medium text-surface-900">{app.hospital.name}</span>
                    <span className="text-surface-500">({app.hospital.city})</span>
                  </div>

                  <div className="flex items-start gap-2 tabular-nums text-surface-700">
                    <Clock className="w-3.5 h-3.5 text-surface-500 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-0.5">
                      <span className="block font-medium text-surface-900">{dualTz.istLabel}</span>
                      <span className="block text-xs text-surface-500">
                        {t('yourTimePrefix')} {dualTz.localLabel}
                      </span>
                    </div>
                  </div>
                </div>

                {isTeleconsult && !app.meetingUrl && app.status !== 'CANCELLED' && (
                  <p className="text-xs text-surface-500">
                    {t('videoPendingNote')}
                  </p>
                )}

                {app.status === 'CANCELLED' && app.cancellationReason && (
                  <div className="p-3 bg-danger-50 border border-danger-200 rounded-md text-xs text-danger-800">
                    <span className="font-medium">{t('cancellationNoteLabel')} </span>
                    {app.cancellationReason}
                  </div>
                )}

                {(canJoinVideo || (app.status !== 'CANCELLED' && app.status !== 'COMPLETED')) && (
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {canJoinVideo && app.meetingUrl && (
                      <a
                        href={app.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium transition-colors"
                      >
                        <Video className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{isGoogleMeetUrl(app.meetingUrl) ? t('joinGoogleMeet') : t('joinVideo')}</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    )}

                    {app.status !== 'CANCELLED' && app.status !== 'COMPLETED' && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="text-danger-700 hover:bg-danger-50 border-danger-200"
                        onClick={() => {
                          setCancelTarget(app);
                          setCancelReason('');
                          setCancelError('');
                        }}
                      >
                        {t('rescheduleOrCancel')}
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* View 2: Table */}
      {viewMode === 'table' && filteredAppointmentsList.length > 0 && (
        <Card padding="none" className="overflow-hidden">
          <Table tabIndex={0} role="region" aria-label={t('tableAria')}>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead>{t('colDateTime')}</TableHead>
                <TableHead>{t('colSpecialist')}</TableHead>
                <TableHead>{t('colModeInterpreter')}</TableHead>
                <TableHead>{t('colSessionType')}</TableHead>
                <TableHead>{t('colStatus')}</TableHead>
                <TableHead align="end">{t('colActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-surface-100 text-surface-700">
              {filteredAppointmentsList.map((app) => {
                const dualTz = formatConsultationScheduleDualTz(
                  app.scheduledAt,
                  intlTag,
                  istHospitalSuffix
                );
                const isTeleconsult = app.mode === APPOINTMENT_MODES.TELECONSULTATION;
                const canJoinVideo =
                  isTeleconsult &&
                  isSafeHttpUrl(app.meetingUrl) &&
                  app.status !== 'CANCELLED' &&
                  app.status !== 'COMPLETED';

                return (
                  <TableRow key={app.id}>
                    <TableCell dataLabel={t('colDateTime')} numeric className="py-3.5 whitespace-nowrap">
                      <div>
                        <div className="font-medium text-surface-900">{dualTz.istLabel}</div>
                        <div className="text-xs text-surface-500">
                          {t('yourTimePrefix')} {dualTz.localLabel}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colSpecialist')} className="py-3.5">
                      <div>
                        <div className="font-medium text-surface-900">
                          {formatDoctorDisplayName(app.doctor.fullName)}
                        </div>
                        <div className="text-xs text-surface-500">
                          {app.hospital.name} ({app.hospital.city})
                        </div>
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colModeInterpreter')} className="py-3.5">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant={isTeleconsult ? 'primary' : 'default'} size="sm">
                          {localizeEnumLabel(app.mode || 'IN_PERSON', tEnums, 'label')}
                        </Badge>
                        {app.interpreterLanguage && (
                          <Badge variant="info" size="sm">
                            {app.interpreterLanguage}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell dataLabel={t('colSessionType')} className="py-3.5">
                      {localizeEnumLabel(app.appointmentType, tEnums, 'label')}
                    </TableCell>
                    <TableCell dataLabel={t('colStatus')} className="py-3.5">
                      <Badge variant={getStatusBadgeVariant(app.status)} dot>
                        {localizeEnumLabel(app.status, tEnums, 'status')}
                      </Badge>
                    </TableCell>
                    <TableCell dataLabel={t('colActions')} align="end" className="py-3.5">
                      {(() => {
                        const items: RowActionItem[] = [];
                        if (canJoinVideo && app.meetingUrl) {
                          items.push({
                            key: 'join',
                            label: isGoogleMeetUrl(app.meetingUrl) ? t('joinGoogleMeet') : t('joinVideo'),
                            href: app.meetingUrl,
                            external: true,
                            icon: <Video className="w-4 h-4 text-primary-600" />,
                            variant: 'primary',
                          });
                        }
                        if (app.status !== 'CANCELLED' && app.status !== 'COMPLETED') {
                          items.push({
                            key: 'cancel',
                            label: t('cancelBtn'),
                            icon: <X className="w-4 h-4 text-danger-600" />,
                            variant: 'danger',
                            dividerBefore: items.length > 0,
                            onClick: () => {
                              setCancelTarget(app);
                              setCancelReason('');
                              setCancelError('');
                            },
                          });
                        }
                        return (
                          <RowActionsMenu
                            items={items}
                            ariaLabel={`${t('colActions')} — ${formatDoctorDisplayName(app.doctor.fullName)}`}
                          />
                        );
                      })()}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Empty State */}
      {!loadError && filteredAppointmentsList.length === 0 && (
        <Card className="p-10 text-center space-y-3">
          <div className="w-10 h-10 rounded-md bg-surface-100 text-surface-500 border border-surface-200 flex items-center justify-center mx-auto">
            <Calendar className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('emptyTitle')}</h2>
          <p className="text-xs text-surface-500 max-w-sm mx-auto">
            {selectedFilter === 'ALL' ? t('emptyAllDesc') : t('emptyFilterDesc')}
          </p>
          <Button type="button" size="sm" onClick={() => setIsModalOpen(true)}>
            {t('requestBtn')}
          </Button>
        </Card>
      )}

      {/* Booking Modal */}
      <Modal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        preventClose={isSubmitLoading}
        title={t('modalTitle')}
        subtitle={t('modalSubtitle')}
        icon={<Stethoscope className="w-4 h-4" />}
      >
        <form onSubmit={handleBook} className="space-y-4 text-xs">
          {!activeCaseId && (
            <div
              role="status"
              className="bg-warning-50 border border-warning-200 text-warning-900 p-3.5 rounded-md space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-warning-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold text-warning-950">{t('noCaseTitle')}</p>
                  <p className="text-warning-800 leading-relaxed">
                    {t('noCaseDesc')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 ps-6">
                <Link
                  href="/inquiry"
                  className="inline-flex items-center min-h-11 px-3 rounded-md bg-white border border-warning-300 text-warning-900 font-medium hover:bg-warning-100/60"
                >
                  {t('startInquiry')}
                </Link>
                <Link
                  href="/patient/messages"
                  className="inline-flex items-center min-h-11 px-3 rounded-md bg-white border border-warning-300 text-warning-900 font-medium hover:bg-warning-100/60"
                >
                  {t('messageCoordinator')}
                </Link>
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="bg-danger-50 border border-danger-200 text-danger-800 p-3 rounded-md flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 text-danger-600 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          <Select
            label={t('hospitalLabel')}
            options={hospitalSelectOptions}
            value={selectedHospital}
            onChange={(val) => {
              setSelectedHospital(val);
              const currentDoc = doctors.find((d) => d.id === selectedDoctor);
              if (currentDoc && currentDoc.hospitalId !== val) {
                setSelectedDoctor('');
              }
            }}
            placeholder={t('hospitalPlaceholder')}
            searchable
            icon={<Building2 className="w-4 h-4" />}
            required
          />

          <Select
            label={t('specialistLabel')}
            options={filteredDoctorOptions}
            value={selectedDoctor}
            onChange={(val) => {
              setSelectedDoctor(val);
              const chosenDoc = doctors.find((d) => d.id === val);
              if (chosenDoc && chosenDoc.hospitalId && chosenDoc.hospitalId !== selectedHospital) {
                setSelectedHospital(chosenDoc.hospitalId);
              }
            }}
            placeholder={
              selectedHospital
                ? t('specialistHospitalSelectedPlaceholder')
                : t('specialistAnyHospitalPlaceholder')
            }
            searchable
            icon={<UserCheck className="w-4 h-4" />}
            required
          />

          <Select
            label={t('sessionTypeLabel')}
            options={appointmentTypeOptions}
            value={selectedType}
            onChange={setSelectedType}
            placeholder={t('sessionTypePlaceholder')}
            required
          />

          <Select
            label={t('modeLabel')}
            options={appointmentModeOptions}
            value={selectedMode}
            onChange={setSelectedMode}
            required
          />

          <Select
            label={t('interpreterLabel')}
            options={interpreterOptions}
            value={interpreterLanguage}
            onChange={setInterpreterLanguage}
            placeholder={t('noInterpreterNeeded')}
            searchable
            icon={<Languages className="w-4 h-4" />}
          />

          <DatePicker
            label={t('preferredDateTimeLabel')}
            value={scheduledAt}
            onChange={(val) => {
              setScheduledAt(val);
              if (errorMsg) setErrorMsg('');
            }}
            placeholder={t('preferredDateTimePlaceholder')}
            timezoneLabel={
              t.has('timezoneIstLabel') ? t('timezoneIstLabel') : 'IST (Asia/Kolkata)'
            }
            helperText={t('preferredDateTimeHelper')}
            includeTime
            required
          />

          {selectedDoctorDaysLabel && (
            <div
              role={isSelectedDayUnavailable ? 'alert' : 'note'}
              className={`rounded-md border px-3 py-2 text-xs flex items-start gap-2 ${
                isSelectedDayUnavailable
                  ? 'bg-danger-50 border-danger-200 text-danger-900'
                  : 'bg-surface-50 border-surface-200 text-surface-700'
              }`}
            >
              {isSelectedDayUnavailable ? (
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <Clock className="w-4 h-4 text-primary-600 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="space-y-0.5">
                <p className="font-medium">
                  {t.has('availableDaysNotice')
                    ? t('availableDaysNotice', { days: selectedDoctorDaysLabel })
                    : `Clinic days (IST): ${selectedDoctorDaysLabel}`}
                </p>
                {isSelectedDayUnavailable && (
                  <p className="text-danger-800">
                    {t.has('doctorUnavailableOnDay')
                      ? t('doctorUnavailableOnDay', { days: selectedDoctorDaysLabel })
                      : `Selected specialist is only available on: ${selectedDoctorDaysLabel} (IST). Please choose another day.`}
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-surface-100">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsModalOpen(false)}
              disabled={isSubmitLoading}
            >
              {t('cancelBtn')}
            </Button>
            <Button
              type="submit"
              size="sm"
              isLoading={isSubmitLoading}
              disabled={!activeCaseId || isSelectedDayUnavailable}
            >
              {t('submitRequestBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Self-Cancellation Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        preventClose={isCancelLoading}
        title={t('cancelModalTitle')}
        subtitle={t('cancelModalSubtitle')}
      >
        {cancelTarget && (
          <form onSubmit={handleSelfCancel} className="space-y-4 text-xs">
            <p className="text-surface-700 leading-relaxed font-medium">
              {t('cancelPrompt', {
                type: localizeEnumLabel(cancelTarget.appointmentType, tEnums, 'label'),
                doctor: formatDoctorDisplayName(cancelTarget.doctor.fullName),
              })}
            </p>

            {cancelError && (
              <div
                role="alert"
                className="bg-danger-50 border border-danger-200 text-danger-800 p-3 rounded-md flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0" aria-hidden="true" />
                <span>{cancelError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="patient-cancel-reason" className="block text-xs font-semibold text-surface-600">
                {t('cancelReasonLabel')}
              </label>
              <textarea
                id="patient-cancel-reason"
                rows={3}
                required
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder={t('cancelReasonPlaceholder')}
                className="w-full p-3 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="p-3 rounded-md bg-info-50/70 border border-info-200 text-xs text-info-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>{t('rescheduleHint')}</span>
              <Link
                href="/patient/messages"
                className="font-semibold text-primary-700 hover:text-primary-800 underline underline-offset-2 shrink-0 min-h-11 inline-flex items-center"
              >
                {t('rescheduleLink')}
              </Link>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-surface-100">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setCancelTarget(null)}
                disabled={isCancelLoading}
              >
                {t('keepAppointmentBtn')}
              </Button>
              <Button type="submit" variant="danger" size="sm" isLoading={isCancelLoading}>
                {t('confirmCancellationBtn')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
