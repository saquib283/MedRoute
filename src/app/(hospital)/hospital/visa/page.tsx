'use client';

/**
 * Afzal Healthcare (MediRoute India) — Hospital Visa Invitation Letter (VIL) Issuance Desk
 * Generates official embassy-ready medical visa invitation letters with FRRO hospital codes.
 */

import { useState, useEffect, useCallback, useId, useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { Select, type SelectOption } from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';
import {
  Plane,
  Send,
  PlusCircle,
  Printer,
  ShieldCheck,
} from 'lucide-react';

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

interface VisaLetterItem {
  id: string;
  embassyLocation: string | null;
  attendantName: string | null;
  attendantPassportNo: string | null;
  letterStatus: string;
  expiryDate: string | null;
  letterDocumentUrl: string | null;
  createdAt: string;
  case: {
    id: string;
    patient: {
      nationality: string;
      user: { fullName: string };
    };
  };
  hospital: {
    name: string;
    city: string;
    accreditation: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
  };
}

export default function HospitalVisaDeskPage() {
  const locale = useLocale();
  const t = useTranslations('portals.hospital.visa');
  const tErrors = useTranslations('errors');

  const [visaLetters, setVisaLetters] = useState<VisaLetterItem[]>([]);
  const [hospitalCases, setHospitalCases] = useState<HospitalCaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmVilOpen, setConfirmVilOpen] = useState(false);
  const [previewLetter, setPreviewLetter] = useState<VisaLetterItem | null>(null);

  const passportId = useId();
  const doctorIdField = useId();
  const procedureId = useId();
  const embassyId = useId();
  const attendantNameId = useId();
  const attendantPassId = useId();
  const durationId = useId();

  // Form Fields
  const [caseId, setCaseId] = useState('');
  const [patientPassportNo, setPatientPassportNo] = useState('');
  const [attendantName, setAttendantName] = useState('');
  const [attendantPassportNo, setAttendantPassportNo] = useState('');
  const [embassyLocation, setEmbassyLocation] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [procedureName, setProcedureName] = useState('');
  const [estimatedDurationDays, setEstimatedDurationDays] = useState('21');

  const fetchVisaLetters = useCallback(async () => {
    try {
      setLoading(true);
      const [visaRes, casesRes] = await Promise.all([
        fetch('/api/v1/hospital/visa'),
        fetch('/api/v1/hospital/cases'),
      ]);
      const visaJson = await visaRes.json();
      if (visaJson.success && visaJson.data?.visaLetters) {
        setVisaLetters(visaJson.data.visaLetters);
      }
      if (casesRes.ok) {
        const casesJson = await casesRes.json();
        if (casesJson.success && casesJson.data?.cases) {
          setHospitalCases(casesJson.data.cases);
        }
      }
    } catch {
      toast.error(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    queueMicrotask(() => fetchVisaLetters());
  }, [fetchVisaLetters]);

  const caseOptions: SelectOption[] = useMemo(() => {
    return hospitalCases.map((c) => {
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
    const matched = hospitalCases.find((c) => c.id === selectedId);
    if (matched) {
      const latestQuote = matched.hospitalQuotes?.[0];
      if (latestQuote?.doctor?.fullName && !doctorName.trim()) {
        setDoctorName(formatDoctorDisplayName(latestQuote.doctor.fullName));
      }
      if ((latestQuote?.title || matched.patient.medicalCondition) && !procedureName.trim()) {
        setProcedureName(latestQuote?.title || matched.patient.medicalCondition || '');
      }
    }
  };

  const handlePrintPreview = () => {
    if (typeof window === 'undefined') return;
    document.body.classList.add('printing-dialog');
    const cleanup = () => {
      document.body.classList.remove('printing-dialog');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1000);
  };

  const handleIssueVIL = (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseId || !patientPassportNo.trim() || !embassyLocation.trim() || !procedureName.trim()) {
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
          caseId,
          patientPassportNo,
          attendantName,
          attendantPassportNo,
          embassyLocation,
          doctorName,
          procedureName,
          estimatedDurationDays: parseInt(estimatedDurationDays, 10),
        }),
      });

      const json = await res.json();
      if (json.success) {
        toast.success(t('issueSuccess', { code: json.data.verificationCode }));
        setShowModal(false);
        fetchVisaLetters();
      } else {
        toast.error(translateApiError(json.error, tErrors, t('issueFailed')));
      }
    } catch {
      toast.error(t('issueNetworkError'));
    } finally {
      setSubmitting(false);
      setConfirmVilOpen(false);
    }
  };

  const selectedHospitalCase = hospitalCases.find((c) => c.id === caseId);

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbRoot'), href: '/hospital/dashboard' },
          { label: t('breadcrumbVisa') },
        ]}
        actions={
          <Button size="sm" onClick={() => setShowModal(true)}>
            <PlusCircle className="w-4 h-4" /> {t('issueNewBtn')}
          </Button>
        }
      />

      <div className="p-4 bg-primary-50 border border-primary-200 rounded-lg flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-primary-700 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-sm font-semibold text-primary-950">{t('bannerTitle')}</h2>
          <p className="text-sm text-primary-800 mt-0.5 leading-normal">
            {t('bannerDesc')}
          </p>
        </div>
      </div>

      {/* Issued Visa Letters Table */}
      <Card className="space-y-4">
        <div className="pb-3 border-b border-surface-200">
          <h2 className="text-base font-semibold text-surface-900">{t('issuedHeading')}</h2>
          <p className="text-sm text-surface-600 mt-0.5">
            {t('issuedSubtitle')}
          </p>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center"><div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" /></div>
        ) : visaLetters.length === 0 ? (
          <EmptyState
            icon={<Plane className="w-6 h-6" />}
            title={t('emptyTitle')}
            description={t('emptyDesc')}
            action={
              <Button size="sm" onClick={() => setShowModal(true)}>
                <PlusCircle className="w-4 h-4" /> {t('issueNewBtn')}
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase text-surface-500 font-semibold border-b border-surface-200">
                  <th className="pb-2.5 px-3">{t('colPatient')}</th>
                  <th className="pb-2.5 px-3">{t('colAttendant')}</th>
                  <th className="pb-2.5 px-3">{t('colEmbassy')}</th>
                  <th className="pb-2.5 px-3">{t('colStatus')}</th>
                  <th className="pb-2.5 px-3">{t('colValidUntil')}</th>
                  <th className="pb-2.5 px-3 text-right">{t('colDocument')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {visaLetters.map((v) => (
                  <tr key={v.id} className="hover:bg-surface-50">
                    <td className="py-3 px-3 font-semibold text-surface-900">
                      {v.case?.patient?.user?.fullName || t('patientFallback')}
                      <span className="block text-xs font-normal text-surface-500">{v.case?.patient?.nationality}</span>
                    </td>
                    <td className="py-3 px-3">
                      {v.attendantName ? (
                        <>
                          <span className="font-medium text-surface-800">{v.attendantName}</span>
                          <span className="block text-xs text-surface-500 font-mono">
                            {t('passportPrefix', { no: v.attendantPassportNo || t('onFile') })}
                          </span>
                        </>
                      ) : (
                        <span className="text-surface-500">{t('noneRegistered')}</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-surface-700 font-medium">{v.embassyLocation || t('defaultEmbassy')}</td>
                    <td className="py-3 px-3"><StatusBadge status={v.letterStatus} /></td>
                    <td className="py-3 px-3 text-surface-600 font-mono tabular-nums">
                      {v.expiryDate ? formatLocalizedDate(v.expiryDate, locale, 'short') : t('defaultValidity')}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <Button size="sm" variant="secondary" onClick={() => setPreviewLetter(v)}>
                        <Printer className="w-3.5 h-3.5" /> {t('viewPrintBtn')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Issue VIL Modal */}
      <Modal
        open={showModal}
        onClose={() => {
          setConfirmVilOpen(false);
          setShowModal(false);
        }}
        preventClose={submitting || confirmVilOpen}
        title={t('modalTitle')}
        subtitle={t('modalSubtitle')}
        maxWidth="xl"
      >
        <form onSubmit={handleIssueVIL} className="space-y-4 text-sm">
          {caseOptions.length > 0 ? (
            <Select
              label={t('caseSelectLabel')}
              options={caseOptions}
              value={caseId}
              onChange={handleSelectCase}
              placeholder={t('caseSelectPlaceholder')}
              searchable
              required
            />
          ) : (
            <div>
              <label htmlFor="vil-case-id-fallback" className="block text-[13px] font-medium text-surface-700 mb-1">
                {t('caseIdFallbackLabel')}
              </label>
              <input
                id="vil-case-id-fallback"
                type="text"
                value={caseId}
                onChange={(e) => setCaseId(e.target.value)}
                placeholder={t('caseIdFallbackPlaceholder')}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 font-mono"
                required
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={passportId} className="block text-[13px] font-medium text-surface-700 mb-1">
                {t('patientPassportLabel')}
              </label>
              <input
                id={passportId}
                type="text"
                value={patientPassportNo}
                onChange={(e) => setPatientPassportNo(e.target.value)}
                placeholder={t('patientPassportPlaceholder')}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 font-mono"
                required
              />
            </div>

            <div>
              <label htmlFor={doctorIdField} className="block text-[13px] font-medium text-surface-700 mb-1">
                {t('attendingSpecialistLabel')}
              </label>
              <input
                id={doctorIdField}
                type="text"
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                placeholder={t('attendingSpecialistPlaceholder')}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor={procedureId} className="block text-[13px] font-medium text-surface-700 mb-1">
              {t('procedureLabel')}
            </label>
            <input
              id={procedureId}
              type="text"
              value={procedureName}
              onChange={(e) => setProcedureName(e.target.value)}
              placeholder={t('procedurePlaceholder')}
              className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              required
            />
          </div>

          <div>
            <label htmlFor={embassyId} className="block text-[13px] font-medium text-surface-700 mb-1">
              {t('embassyLabel')}
            </label>
            <input
              id={embassyId}
              type="text"
              value={embassyLocation}
              onChange={(e) => setEmbassyLocation(e.target.value)}
              placeholder={t('embassyPlaceholder')}
              className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={attendantNameId} className="block text-[13px] font-medium text-surface-700 mb-1">
                {t('attendantNameLabel')}
              </label>
              <input
                id={attendantNameId}
                type="text"
                value={attendantName}
                onChange={(e) => setAttendantName(e.target.value)}
                placeholder={t('attendantNamePlaceholder')}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>

            <div>
              <label htmlFor={attendantPassId} className="block text-[13px] font-medium text-surface-700 mb-1">
                {t('attendantPassportLabel')}
              </label>
              <input
                id={attendantPassId}
                type="text"
                value={attendantPassportNo}
                onChange={(e) => setAttendantPassportNo(e.target.value)}
                placeholder={t('attendantPassportPlaceholder')}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor={durationId} className="block text-[13px] font-medium text-surface-700 mb-1">
              {t('durationLabel')}
            </label>
            <input
              id={durationId}
              type="number"
              value={estimatedDurationDays}
              onChange={(e) => setEstimatedDurationDays(e.target.value)}
              className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 font-mono tabular-nums"
              required
            />
          </div>

          <div className="pt-3 border-t border-surface-200 flex items-center justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowModal(false)} size="sm">
              {t('cancelBtn')}
            </Button>
            <Button type="submit" isLoading={submitting} disabled={submitting} size="sm">
              <Send className="w-3.5 h-3.5" aria-hidden="true" /> {t('generateVilBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Printable VIL Letterhead Modal */}
      <Modal
        open={Boolean(previewLetter)}
        onClose={() => setPreviewLetter(null)}
        title={previewLetter?.hospital?.name || t('previewFallbackTitle')}
        subtitle={
          previewLetter
            ? `${previewLetter.hospital?.city || ''} ${previewLetter.hospital?.accreditation ? `· ${previewLetter.hospital.accreditation}` : ''}`
            : undefined
        }
        maxWidth="3xl"
        printSurface
      >
        {previewLetter && (
          <div className="space-y-6 text-sm py-1">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b-2 border-primary-900">
              <div>
                <h3 className="text-xl font-bold font-serif text-primary-950 tracking-tight">
                  {previewLetter.hospital?.name || t('printLetter.defaultHospital')}
                </h3>
                <p className="text-sm text-surface-600 mt-1">
                  {previewLetter.hospital?.city}
                  {previewLetter.hospital?.accreditation ? ` · ${previewLetter.hospital.accreditation}` : ''} ·{' '}
                  {t('printLetter.ipsDept')}
                </p>
              </div>
              <div className="sm:text-right shrink-0">
                <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-primary-900 text-white inline-block">
                  {t('printLetter.badgeTitle')}
                </span>
                <span className="text-xs font-mono text-surface-600 block mt-1.5 tabular-nums">
                  {t('printLetter.refPrefix', { id: previewLetter.id })}
                </span>
              </div>
            </div>

            <div className="text-base text-surface-900 space-y-4 leading-relaxed font-serif max-w-prose">
              <p className="tabular-nums">
                <strong>{t('printLetter.dateLabel')}</strong>{' '}
                {formatLocalizedDate(previewLetter.createdAt, locale, 'short')}
              </p>
              <p>
                <strong>{t('printLetter.toLabel')}</strong><br />
                {t('printLetter.consularOfficer')}<br />
                {previewLetter.embassyLocation || t('defaultEmbassy')}
              </p>
              <p>
                <strong>{t('printLetter.subjectLabel')}</strong>{' '}
                {t('printLetter.subjectLine', {
                  name: previewLetter.case?.patient?.user?.fullName || t('patientFallback'),
                  nationality: previewLetter.case?.patient?.nationality || '',
                })}
              </p>
              <p>{t('printLetter.salutation')}</p>
              <p>
                {t('printLetter.bodyPatient', {
                  name: previewLetter.case?.patient?.user?.fullName || t('patientFallback'),
                })}
              </p>
              {previewLetter.attendantName && (
                <p>
                  {t('printLetter.bodyAttendant', {
                    name: previewLetter.attendantName,
                    passport: previewLetter.attendantPassportNo || t('onFile'),
                  })}
                </p>
              )}
              <p>{t('printLetter.bodyRequest')}</p>
              <p>{t('printLetter.closing')}</p>
            </div>

            <div className="pt-5 border-t border-surface-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-sm">
              <div className="space-y-0.5">
                <span className="font-semibold font-serif text-base text-surface-900 block">
                  {t('printLetter.signatory')}
                </span>
                <span className="text-sm text-surface-600 block">
                  {t('printLetter.signatoryDept')}
                </span>
                <span className="text-sm font-medium text-surface-700 block">
                  {previewLetter.hospital?.name}
                </span>
              </div>
              <div className="flex items-center gap-2 print:hidden no-print">
                <Button size="sm" variant="secondary" onClick={handlePrintPreview}>
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" /> {t('printBtn')}
                </Button>
                <Button size="sm" onClick={() => setPreviewLetter(null)}>
                  {t('closeBtn')}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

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
