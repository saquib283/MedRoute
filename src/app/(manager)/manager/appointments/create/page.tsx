'use client';

/**
 * Afzal Healthcare — Dedicated Appointment Booking Page
 * 9-field appointment scheduler promoted from manager/appointments modal.
 */

import { Suspense, useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard } from '@/components/ui/FormSectionCard';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { DatePicker } from '@/components/ui/DatePicker';
import { Select } from '@/components/ui/Select';
import { PageLoader } from '@/components/ui/PageLoader';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { APPOINTMENT_MODES } from '@/lib/constants';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import { ArrowLeft, Calendar, ExternalLink, Video } from 'lucide-react';

enum AppointmentStatus {
  SCHEDULED = 'SCHEDULED',
}

enum AppointmentType {
  CONSULTATION = 'CONSULTATION',
  SECOND_OPINION = 'SECOND_OPINION',
  DIAGNOSTIC_TESTS = 'DIAGNOSTIC_TESTS',
  PRE_OP_ASSESSMENT = 'PRE_OP_ASSESSMENT',
  THERAPY_SESSION = 'THERAPY_SESSION',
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

function parseIstDateTimeInputToIso(istDateTime: string): string | null {
  const trimmed = istDateTime.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}:00+05:30`)
    : new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function CreateAppointmentContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedPatientId = searchParams.get('patientId') || '';
  const requestedCaseId = searchParams.get('caseId') || '';
  const t = useTranslations('portals.manager.appointments');
  const tLayout = useTranslations('portals.manager.layout.breadcrumbs');
  const tAdminAppts = useTranslations('admin.appointments');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [patients, setPatients] = useState<PatientShort[]>([]);
  const [googleMeetConfigured, setGoogleMeetConfigured] = useState(false);
  const [loading, setLoading] = useState(true);

  const [targetPatientId, setTargetPatientId] = useState('');
  const [targetCaseId, setTargetCaseId] = useState('');
  const [targetHospitalId, setTargetHospitalId] = useState('');
  const [targetDoctorId, setTargetDoctorId] = useState('');
  const [targetApptType, setTargetApptType] = useState<AppointmentType>(
    AppointmentType.CONSULTATION
  );
  const [targetMode, setTargetMode] = useState<string>(APPOINTMENT_MODES.IN_PERSON);
  const [targetMeetingUrl, setTargetMeetingUrl] = useState('');
  const [targetInterpreterLanguage, setTargetInterpreterLanguage] = useState('');
  const [scheduledAtStr, setScheduledAtStr] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);
  const [formError, setFormError] = useState('');

  const isDirty =
    !submitting &&
    !submittedSuccessfully &&
    Boolean(
      targetPatientId ||
        targetHospitalId ||
        targetDoctorId ||
        targetMeetingUrl.trim() ||
        targetInterpreterLanguage.trim() ||
        scheduledAtStr
    );
  useUnsavedChangesGuard(isDirty, t('bookModal.subtitle'));

  useEffect(() => {
    let cancelled = false;
    async function loadMeta() {
      try {
        const metaRes = await fetch('/api/v1/manager/appointments?meta=true');
        if (metaRes.ok && !cancelled) {
          const metaData = await metaRes.json();
          const loadedPatients: PatientShort[] = metaData.patients || [];
          setHospitals(metaData.hospitals || []);
          setDoctors(metaData.doctors || []);
          setPatients(loadedPatients);
          setGoogleMeetConfigured(Boolean(metaData.googleMeetConfigured));

          if (requestedPatientId && loadedPatients.some((p) => p.id === requestedPatientId)) {
            setTargetPatientId(requestedPatientId);
            const matched = loadedPatients.find((p) => p.id === requestedPatientId);
            const nextCaseId =
              requestedCaseId && matched?.cases.some((c) => c.id === requestedCaseId)
                ? requestedCaseId
                : matched?.cases[0]?.id ?? '';
            setTargetCaseId(nextCaseId);
          }
        }
      } catch (err) {
        console.error('Failed to load appointments metadata:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    const timer = setTimeout(() => {
      void loadMeta();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [requestedPatientId, requestedCaseId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const patient = patients.find((p) => p.id === targetPatientId);
    const activeCase =
      patient?.cases.find((c) => c.id === targetCaseId) ?? patient?.cases[0];

    if (!activeCase) {
      const msg = t('bookModal.errNoCase');
      setFormError(msg);
      toast.error(msg);
      return;
    }

    if (!targetHospitalId || !targetDoctorId || !scheduledAtStr) {
      const msg = t('bookModal.errMissingFields');
      setFormError(msg);
      toast.error(msg);
      return;
    }

    const scheduledAtIso = parseIstDateTimeInputToIso(scheduledAtStr);
    if (!scheduledAtIso) {
      const msg = t('bookModal.errMissingFields');
      setFormError(msg);
      toast.error(msg);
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
          meetingUrl:
            targetMode === APPOINTMENT_MODES.TELECONSULTATION
              ? targetMeetingUrl.trim() || null
              : null,
          interpreterLanguage: targetInterpreterLanguage.trim() || null,
          scheduledAt: scheduledAtIso,
        }),
      });

      if (res.ok) {
        const resData = await res.json().catch(() => null);
        setSubmittedSuccessfully(true);
        const meetSync = resData?.meetSync as { status?: string } | undefined;
        toast.success(
          tAdminAppts('markedStatusToast', {
            status: localizeEnumLabel(AppointmentStatus.SCHEDULED, tEnums, 'status'),
          })
        );
        if (meetSync?.status === 'failed') {
          toast.warning(t('bookModal.meetSyncFailed'));
        }
        router.push('/manager/appointments');
      } else {
        const errData = await res.json().catch(() => null);
        const msg = translateApiError(errData, tErrors, t('bookModal.errCreateFailed'));
        setFormError(msg);
        toast.error(msg);
      }
    } catch (err) {
      console.error('Appointment schedule failed:', err);
      const msg = t('bookModal.errCreateNet');
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <PageLoader label={t('loading')} />;
  }

  const selectedPatient = patients.find((p) => p.id === targetPatientId);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('bookModal.title')}
        subtitle={t('bookModal.subtitle')}
        breadcrumbs={[
          { label: t('title'), href: '/manager/appointments' },
          { label: tLayout('createAppointment') },
        ]}
        actions={
          <Link
            href="/manager/appointments"
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-[13px] font-medium shadow-2xs transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
            <span>{t('bookModal.cancelBtn')}</span>
          </Link>
        }
      />

      <form onSubmit={handleSubmit} className="max-w-3xl">
        <FormSectionCard
          icon={<Calendar className="w-4 h-4" />}
          title={t('bookModal.title')}
          description={t('bookModal.subtitle')}
        >
          {formError && (
            <div
              role="alert"
              className="bg-danger-50 text-danger-800 p-3 rounded-md border border-danger-200 text-sm font-medium"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('bookModal.patientLabel')}
              value={targetPatientId}
              onChange={(val) => {
                setTargetPatientId(val);
                const nextPatient = patients.find((p) => p.id === val);
                setTargetCaseId(nextPatient?.cases[0]?.id ?? '');
              }}
              options={[
                { value: '', label: t('bookModal.choosePatient') },
                ...patients.map((p) => ({
                  value: p.id,
                  label: `${p.user.fullName}${
                    p.cases.length === 0 ? ` ${t('bookModal.noActiveCases')}` : ''
                  }`,
                })),
              ]}
              searchable
              required
            />

            {selectedPatient && selectedPatient.cases.length > 1 && (
              <Select
                label={t('bookModal.caseLabel')}
                value={targetCaseId || selectedPatient.cases[0]?.id || ''}
                onChange={setTargetCaseId}
                options={selectedPatient.cases.map((c) => ({
                  value: c.id,
                  label: `${c.id.slice(-8)} · ${localizeEnumLabel(c.status, tEnums, 'status')}`,
                }))}
                required
              />
            )}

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
                {
                  value: AppointmentType.CONSULTATION,
                  label: localizeEnumLabel('CONSULTATION', tEnums, 'label'),
                },
                {
                  value: AppointmentType.SECOND_OPINION,
                  label: localizeEnumLabel('SECOND_OPINION', tEnums, 'label'),
                },
                {
                  value: AppointmentType.DIAGNOSTIC_TESTS,
                  label: localizeEnumLabel('DIAGNOSTIC_TESTS', tEnums, 'label'),
                },
                {
                  value: AppointmentType.PRE_OP_ASSESSMENT,
                  label: localizeEnumLabel('PRE_OP_ASSESSMENT', tEnums, 'label'),
                },
                {
                  value: AppointmentType.THERAPY_SESSION,
                  label: localizeEnumLabel('THERAPY_SESSION', tEnums, 'label'),
                },
                {
                  value: AppointmentType.SURGERY,
                  label: localizeEnumLabel('SURGERY', tEnums, 'label'),
                },
                {
                  value: AppointmentType.POST_OP_REVIEW,
                  label: localizeEnumLabel('POST_OP_REVIEW', tEnums, 'label'),
                },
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
              <div className="sm:col-span-2 space-y-2.5">
                <div className="rounded-md border border-surface-200 bg-surface-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-surface-700">
                  <div className="flex items-start gap-2 min-w-0">
                    <Video className="w-4 h-4 text-primary-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {googleMeetConfigured
                        ? t('bookModal.googleMeetAutoNote')
                        : t('bookModal.googleMeetManualNote')}
                    </span>
                  </div>
                  <a
                    href="https://meet.google.com/new"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 min-h-11 px-3 rounded-md border border-surface-300 bg-white hover:bg-surface-100 text-primary-700 font-medium transition-colors shrink-0"
                  >
                    <span>{t('bookModal.openGoogleMeet')}</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </div>
                <Input
                  label={t('bookModal.urlLabel')}
                  type="url"
                  placeholder={t('bookModal.urlPlaceholder')}
                  value={targetMeetingUrl}
                  onChange={(e) => setTargetMeetingUrl(e.target.value)}
                />
              </div>
            )}

            <DatePicker
              label={t('bookModal.scheduledLabel')}
              timezoneLabel={t('bookModal.tzLabel')}
              value={scheduledAtStr}
              onChange={setScheduledAtStr}
              showTimePicker
              placeholder={t('bookModal.pickDatePlaceholder')}
            />

            <Input
              label={t('bookModal.interpreterLabel')}
              type="text"
              placeholder={t('bookModal.interpreterPlaceholder')}
              value={targetInterpreterLanguage}
              onChange={(e) => setTargetInterpreterLanguage(e.target.value)}
            />
          </div>

          <div className="pt-4 border-t border-surface-200 flex items-center justify-end gap-2.5">
            <Link
              href="/manager/appointments"
              className="inline-flex items-center justify-center min-h-11 px-4 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 text-[13px] font-medium transition-colors"
            >
              {t('bookModal.cancelBtn')}
            </Link>
            <Button type="submit" size="sm" isLoading={submitting} disabled={submitting}>
              {submitting ? t('bookModal.submittingBtn') : t('bookModal.bookBtn')}
            </Button>
          </div>
        </FormSectionCard>
      </form>
    </div>
  );
}

export default function ManagerCreateAppointmentPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <CreateAppointmentContent />
    </Suspense>
  );
}
