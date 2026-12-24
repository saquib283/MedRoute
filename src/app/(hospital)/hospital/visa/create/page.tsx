'use client';

/**
 * Afzal Healthcare (MediRoute India) — Dedicated Hospital Visa Invitation Letter (VIL) Issuance Page
 * Generates embassy-ready medical visa invitation letters with live letterhead preview and FRRO readiness checks.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  ArrowLeft,
  FileSpreadsheet,
  Plane,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { FormSectionCard, ReadinessChecklistCard } from '@/components/ui/FormSectionCard';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select, type SelectOption } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { PageLoader } from '@/components/ui/PageLoader';
import { toast } from '@/components/ui/Toast';
import { translateApiError } from '@/lib/i18n/format';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';

interface HospitalCaseSummary {
  id: string;
  status: string;
  patient: {
    nationality: string;
    medicalCondition: string | null;
    user: { fullName: string };
  };
  hospitalQuotes?: {
    title: string;
    doctor?: { fullName: string };
  }[];
}

interface VisaLetterSummary {
  id: string;
  case?: { id: string };
}

interface HospitalMeta {
  name: string;
  city: string;
  accreditation: string | null;
}

type FieldErrors = Partial<
  Record<
    'caseId' | 'patientPassportNo' | 'doctorName' | 'procedureName' | 'embassyLocation' | 'estimatedDurationDays',
    string
  >
>;

export default function HospitalVisaCreatePage() {
  const router = useRouter();
  const t = useTranslations('portals.hospital.visa');
  const tCreate = useTranslations('portals.createPages.hospitalVisa');
  const tCommon = useTranslations('portals.createPages.common');
  const tErrors = useTranslations('errors');

  const [hospital, setHospital] = useState<HospitalMeta | null>(null);
  const [hospitalCases, setHospitalCases] = useState<HospitalCaseSummary[]>([]);
  const [visaLetters, setVisaLetters] = useState<VisaLetterSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Form Fields
  const [caseId, setCaseId] = useState('');
  const [patientPassportNo, setPatientPassportNo] = useState('');
  const [attendantName, setAttendantName] = useState('');
  const [attendantPassportNo, setAttendantPassportNo] = useState('');
  const [embassyLocation, setEmbassyLocation] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [procedureName, setProcedureName] = useState('');
  const [estimatedDurationDays, setEstimatedDurationDays] = useState('21');

  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmVilOpen, setConfirmVilOpen] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);

  const loadInitialData = useCallback(async () => {
    try {
      setLoading(true);
      const [visaRes, casesRes, dashRes] = await Promise.all([
        fetch('/api/v1/hospital/visa'),
        fetch('/api/v1/hospital/cases'),
        fetch('/api/v1/hospital/dashboard'),
      ]);

      if (visaRes.ok) {
        const visaJson = await visaRes.json();
        if (visaJson.success && Array.isArray(visaJson.data?.visaLetters)) {
          setVisaLetters(visaJson.data.visaLetters as VisaLetterSummary[]);
        }
      }

      let loadedCases: HospitalCaseSummary[] = [];
      if (casesRes.ok) {
        const casesJson = await casesRes.json();
        if (casesJson.success && Array.isArray(casesJson.data?.cases)) {
          loadedCases = casesJson.data.cases as HospitalCaseSummary[];
          setHospitalCases(loadedCases);
        }
      }

      if (dashRes.ok) {
        const dashJson = await dashRes.json();
        if (dashJson.success && dashJson.data?.hospital) {
          setHospital({
            name: dashJson.data.hospital.name,
            city: dashJson.data.hospital.city,
            accreditation: dashJson.data.hospital.accreditation ?? null,
          });
        }
      }

      let prefilledCaseId = '';
      let prefilledDoctor = '';
      let prefilledProcedure = '';

      if (typeof window !== 'undefined') {
        const queryCaseId = new URLSearchParams(window.location.search).get('caseId')?.trim() || '';
        if (queryCaseId) {
          const matched = loadedCases.find((c) => c.id === queryCaseId && c.status !== 'CLOSED');
          if (matched) {
            prefilledCaseId = queryCaseId;
            const latestQuote = matched.hospitalQuotes?.[0];
            if (latestQuote?.doctor?.fullName) {
              prefilledDoctor = formatDoctorDisplayName(latestQuote.doctor.fullName);
            }
            if (latestQuote?.title || matched.patient.medicalCondition) {
              prefilledProcedure = latestQuote?.title || matched.patient.medicalCondition || '';
            }
          }
        }
      }

      setCaseId(prefilledCaseId);
      setDoctorName(prefilledDoctor);
      setProcedureName(prefilledProcedure);
      setInitialSnapshot(
        JSON.stringify({
          caseId: prefilledCaseId,
          patientPassportNo: '',
          attendantName: '',
          attendantPassportNo: '',
          embassyLocation: '',
          doctorName: prefilledDoctor,
          procedureName: prefilledProcedure,
          estimatedDurationDays: '21',
        })
      );
    } catch {
      toast.error(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadInitialData();
    });
  }, [loadInitialData]);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        caseId,
        patientPassportNo,
        attendantName,
        attendantPassportNo,
        embassyLocation,
        doctorName,
        procedureName,
        estimatedDurationDays,
      }),
    [
      caseId,
      patientPassportNo,
      attendantName,
      attendantPassportNo,
      embassyLocation,
      doctorName,
      procedureName,
      estimatedDurationDays,
    ]
  );

  const isDirty =
    !loading &&
    !submitting &&
    !submittedSuccessfully &&
    initialSnapshot !== null &&
    currentSnapshot !== initialSnapshot;

  useUnsavedChangesGuard(isDirty, tCommon('unsavedWarning'));

  const clearError = (field: keyof FieldErrors) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const caseOptions: SelectOption[] = useMemo(() => {
    return hospitalCases
      .filter((c) => c.status !== 'CLOSED')
      .map((c) => {
        const issuedCount = visaLetters.filter((v) => v.case?.id === c.id).length;
        const suffix = issuedCount > 0 ? ` · ${t('vilAlreadyIssued', { count: issuedCount })}` : '';
        return {
          value: c.id,
          label: `${c.patient.user.fullName} (${c.patient.nationality})`,
          description: `${c.patient.medicalCondition || t('medicalCaseDefault')}${suffix}`,
        };
      });
  }, [hospitalCases, visaLetters, t]);

  const handleSelectCase = (selectedId: string) => {
    setCaseId(selectedId);
    clearError('caseId');
    const matched = hospitalCases.find((c) => c.id === selectedId);
    if (matched) {
      const latestQuote = matched.hospitalQuotes?.[0];
      if (latestQuote?.doctor?.fullName && !doctorName.trim()) {
        setDoctorName(formatDoctorDisplayName(latestQuote.doctor.fullName));
        clearError('doctorName');
      }
      if ((latestQuote?.title || matched.patient.medicalCondition) && !procedureName.trim()) {
        setProcedureName(latestQuote?.title || matched.patient.medicalCondition || '');
        clearError('procedureName');
      }
    }
  };

  const parsedDuration = parseInt(estimatedDurationDays, 10);

  const handleIssueVIL = (e: React.FormEvent) => {
    e.preventDefault();
    const matchedCase = hospitalCases.find((c) => c.id === caseId.trim());
    if (matchedCase?.status === 'CLOSED') {
      toast.error(t('issueFailed'));
      return;
    }
    const nextErrors: FieldErrors = {};

    if (!caseId.trim()) nextErrors.caseId = t('validationRequired');
    if (!patientPassportNo.trim()) nextErrors.patientPassportNo = t('validationRequired');
    if (!embassyLocation.trim()) nextErrors.embassyLocation = t('validationRequired');
    if (!procedureName.trim()) nextErrors.procedureName = t('validationRequired');
    if (!doctorName.trim()) nextErrors.doctorName = t('validationRequired');
    if (!Number.isFinite(parsedDuration) || parsedDuration < 1 || parsedDuration > 365) {
      nextErrors.estimatedDurationDays = t('validationRequired');
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      toast.error(t('validationRequired'));
      return;
    }

    setConfirmVilOpen(true);
  };

  const executeIssueVIL = async () => {
    try {
      setSubmitting(true);
      const res = await fetch('/api/v1/hospital/visa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caseId: caseId.trim(),
          patientPassportNo: patientPassportNo.trim(),
          attendantName: attendantName.trim(),
          attendantPassportNo: attendantPassportNo.trim(),
          embassyLocation: embassyLocation.trim(),
          doctorName: doctorName.trim(),
          procedureName: procedureName.trim(),
          estimatedDurationDays: parsedDuration,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setSubmittedSuccessfully(true);
        setConfirmVilOpen(false);
        toast.success(t('issueSuccess', { code: json.data.verificationCode }));
        router.push('/hospital/visa');
      } else {
        toast.error(translateApiError(json.error, tErrors, t('issueFailed')));
      }
    } catch {
      toast.error(t('issueNetworkError'));
    } finally {
      setSubmitting(false);
    }
  };

  const selectedHospitalCase = useMemo(
    () => hospitalCases.find((c) => c.id === caseId) ?? null,
    [hospitalCases, caseId]
  );
  const isSelectedCaseClosed = selectedHospitalCase?.status === 'CLOSED';

  const checklistItems = [
    {
      id: 'casePassport',
      label: tCreate('checkCasePassport'),
      done: Boolean(caseId.trim() && patientPassportNo.trim()),
      required: true,
    },
    {
      id: 'procedureEmbassy',
      label: tCreate('checkProcedureEmbassy'),
      done: Boolean(procedureName.trim() && doctorName.trim() && embassyLocation.trim()),
      required: true,
    },
    {
      id: 'attendant',
      label: tCreate('checkAttendant'),
      done: Boolean(attendantName.trim() || attendantPassportNo.trim()),
      required: false,
    },
  ];

  if (loading) {
    return <PageLoader />;
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={tCreate('title')}
        subtitle={tCreate('subtitle')}
        breadcrumbs={[
          { label: tCreate('portalCrumb'), href: '/hospital/dashboard' },
          { label: tCreate('visaCrumb'), href: '/hospital/visa' },
          { label: tCreate('title') },
        ]}
        actions={
          <Link
            href="/hospital/visa"
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-[13px] font-medium shadow-2xs transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
            <span>{tCommon('backBtn')}</span>
          </Link>
        }
      />

      <div className="p-4 bg-primary-50 border border-primary-200 rounded-lg flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-primary-700 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <h2 className="text-[15px] font-semibold text-primary-950">{t('bannerTitle')}</h2>
          <p className="text-sm text-primary-800 mt-0.5 leading-normal">{t('bannerDesc')}</p>
        </div>
      </div>

      <form
        onSubmit={handleIssueVIL}
        noValidate
        className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
      >
        {/* Left Main Form Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* Section 1: Case Selection */}
          <FormSectionCard
            icon={<FileSpreadsheet className="w-4 h-4" />}
            title={tCreate('caseSection')}
            description={tCreate('caseDesc')}
          >
            {caseOptions.length > 0 ? (
              <Select
                label={t('caseSelectLabel')}
                options={caseOptions}
                value={caseId}
                onChange={handleSelectCase}
                placeholder={t('caseSelectPlaceholder')}
                searchable
                error={errors.caseId}
                required
              />
            ) : (
              <Input
                label={t('caseIdFallbackLabel')}
                value={caseId}
                onChange={(e) => {
                  setCaseId(e.target.value);
                  clearError('caseId');
                }}
                placeholder={t('caseIdFallbackPlaceholder')}
                className="font-mono"
                error={errors.caseId}
                required
              />
            )}
          </FormSectionCard>

          {/* Section 2: Patient Passport & Medical Procedure Details */}
          <FormSectionCard
            icon={<Plane className="w-4 h-4" />}
            title={tCreate('patientSection')}
            description={tCreate('patientDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('patientPassportLabel')}
                value={patientPassportNo}
                onChange={(e) => {
                  setPatientPassportNo(e.target.value);
                  clearError('patientPassportNo');
                }}
                placeholder={t('patientPassportPlaceholder')}
                className="font-mono"
                error={errors.patientPassportNo}
                required
              />

              <Input
                label={t('attendingSpecialistLabel')}
                value={doctorName}
                onChange={(e) => {
                  setDoctorName(e.target.value);
                  clearError('doctorName');
                }}
                placeholder={t('attendingSpecialistPlaceholder')}
                error={errors.doctorName}
                required
              />
            </div>

            <Input
              label={t('procedureLabel')}
              value={procedureName}
              onChange={(e) => {
                setProcedureName(e.target.value);
                clearError('procedureName');
              }}
              placeholder={t('procedurePlaceholder')}
              error={errors.procedureName}
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <Input
                  label={t('embassyLabel')}
                  value={embassyLocation}
                  onChange={(e) => {
                    setEmbassyLocation(e.target.value);
                    clearError('embassyLocation');
                  }}
                  placeholder={t('embassyPlaceholder')}
                  error={errors.embassyLocation}
                  required
                />
              </div>

              <Input
                label={t('durationLabel')}
                type="number"
                min="1"
                max="365"
                value={estimatedDurationDays}
                onChange={(e) => {
                  setEstimatedDurationDays(e.target.value);
                  clearError('estimatedDurationDays');
                }}
                className="font-mono tabular-nums"
                error={errors.estimatedDurationDays}
                required
              />
            </div>
          </FormSectionCard>

          {/* Section 3: Medical Attendant (Optional) */}
          <FormSectionCard
            icon={<Users className="w-4 h-4" />}
            title={tCreate('attendantSection')}
            description={tCreate('attendantDesc')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('attendantNameLabel')}
                value={attendantName}
                onChange={(e) => setAttendantName(e.target.value)}
                placeholder={t('attendantNamePlaceholder')}
              />

              <Input
                label={t('attendantPassportLabel')}
                value={attendantPassportNo}
                onChange={(e) => setAttendantPassportNo(e.target.value)}
                placeholder={t('attendantPassportPlaceholder')}
                className="font-mono"
              />
            </div>
          </FormSectionCard>
        </div>

        {/* Right Sticky Sidebar */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          {/* Live Official VIL Letterhead Preview Card */}
          <Card className="space-y-4">
            <div className="space-y-0.5">
              <h2 className="text-[15px] font-semibold text-surface-900">
                {tCreate('previewTitle')}
              </h2>
              <p className="text-[13px] text-surface-500">{tCreate('previewSubtitle')}</p>
            </div>

            <div className="p-4 bg-surface-50 border border-surface-200 rounded-lg space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2 pb-3 border-b-2 border-primary-900">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold font-serif text-primary-950 truncate">
                    {hospital?.name || t('printLetter.defaultHospital')}
                  </h3>
                  <p className="text-xs text-surface-600 mt-0.5 leading-snug">
                    {hospital?.city ? `${hospital.city} · ` : ''}
                    {hospital?.accreditation ? `${hospital.accreditation} · ` : ''}
                    {t('printLetter.ipsDept')}
                  </p>
                </div>
                <Badge variant="primary" size="sm" className="shrink-0">
                  {t('printLetter.badgeTitle')}
                </Badge>
              </div>

              <div className="space-y-1 font-serif text-surface-800">
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 font-sans">
                  {t('printLetter.toLabel')}
                </p>
                <p className="font-medium text-surface-900">{t('printLetter.consularOfficer')}</p>
                <p
                  className={
                    embassyLocation.trim()
                      ? 'text-surface-800'
                      : 'text-surface-500 italic'
                  }
                >
                  {embassyLocation.trim() || tCreate('previewUnset')}
                </p>
              </div>

              <dl className="space-y-2 pt-2 border-t border-surface-200">
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-surface-500 shrink-0">{t('detailPatientName')}</dt>
                  <dd className="text-surface-900 font-medium text-end break-words">
                    {selectedHospitalCase
                      ? `${selectedHospitalCase.patient.user.fullName} (${selectedHospitalCase.patient.nationality})`
                      : tCreate('previewUnset')}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-surface-500 shrink-0">{t('patientPassportLabel')}</dt>
                  <dd className="text-surface-900 font-mono font-medium text-end break-all">
                    {patientPassportNo.trim() || tCreate('previewUnset')}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-surface-500 shrink-0">{t('procedureLabel')}</dt>
                  <dd className="text-surface-900 font-medium text-end break-words">
                    {procedureName.trim() || tCreate('previewUnset')}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-surface-500 shrink-0">{t('attendingSpecialistLabel')}</dt>
                  <dd className="text-surface-900 font-medium text-end break-words">
                    {doctorName.trim() || tCreate('previewUnset')}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-surface-500 shrink-0">{t('colAttendant')}</dt>
                  <dd className="text-surface-900 font-medium text-end break-words">
                    {attendantName.trim()
                      ? `${attendantName.trim()}${
                          attendantPassportNo.trim() ? ` (${attendantPassportNo.trim()})` : ''
                        }`
                      : t('noneRegistered')}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-surface-500 shrink-0">{t('durationLabel')}</dt>
                  <dd className="text-surface-900 font-mono font-medium text-end tabular-nums">
                    {Number.isFinite(parsedDuration) && parsedDuration > 0
                      ? t('daysUnit', { days: parsedDuration })
                      : tCreate('previewUnset')}
                  </dd>
                </div>
              </dl>
            </div>
          </Card>

          <ReadinessChecklistCard
            title={tCommon('checklistTitle')}
            items={checklistItems}
            requiredTag={tCommon('requiredTag')}
            recommendedTag={tCommon('recommendedTag')}
          />

          <Card className="space-y-3">
            <Button
              type="submit"
              fullWidth
              size="lg"
              isLoading={submitting}
              disabled={submitting || isSelectedCaseClosed}
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>{t('generateVilBtn')}</span>
            </Button>

            <Link
              href="/hospital/visa"
              className="w-full min-h-11 inline-flex items-center justify-center px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-sm font-medium transition-colors"
            >
              {tCommon('cancelBtn')}
            </Link>
          </Card>
        </div>
      </form>

      <ConfirmDialog
        open={confirmVilOpen}
        title={t('confirmTitle')}
        message={t('confirmMessage')}
        details={[
          { label: t('detailCaseRef'), value: caseId },
          {
            label: t('detailPatientName'),
            value: selectedHospitalCase
              ? `${selectedHospitalCase.patient.user.fullName} (${selectedHospitalCase.patient.nationality})`
              : t('referredPatientFallback'),
          },
          {
            label: t('detailPassportEmbassy'),
            value: `${patientPassportNo.trim()} · ${embassyLocation.trim()}`,
          },
          {
            label: t('detailProcedureDuration'),
            value: `${procedureName.trim()} (${t('daysUnit', { days: estimatedDurationDays })})`,
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel={t('confirmBtn')}
        variant="warning"
        loading={submitting}
        onConfirm={() => void executeIssueVIL()}
        onCancel={() => setConfirmVilOpen(false)}
      />
    </div>
  );
}
