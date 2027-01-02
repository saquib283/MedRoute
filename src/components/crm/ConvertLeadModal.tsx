'use client';

/**
 * Afzal Healthcare — 1-Click Lead → Patient & Case Conversion Modal
 * Supports NEW_PATIENT (with AES-256-GCM passport capture & 6m visa expiry warning)
 * and EXISTING_PATIENT (returning patient case creation).
 */

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select, type SelectOption } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { CARE_PATH_TYPES, COMMON_LANGUAGES, MVT_SPECIALTY_OPTIONS } from '@/lib/constants';
import { localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import {
  formatDoctorDisplayName,
  isPassportValidForMedicalVisa,
  parseIstDateTimeInputToIso,
} from '@/lib/validation/booking-helpers';
import type {
  DoctorDirectoryItem,
  DuplicateMatchItem,
  HospitalDirectoryItem,
  LeadRecord,
} from './crm-helpers';
import { AlertTriangle, Check, CheckCircle2, Copy, UserCheck, UserPlus } from 'lucide-react';

export interface ConvertLeadModalProps {
  open: boolean;
  onClose: () => void;
  role: 'MANAGER' | 'ADMIN';
  lead: LeadRecord;
  duplicatePatients: DuplicateMatchItem[];
  hospitals: HospitalDirectoryItem[];
  doctors: DoctorDirectoryItem[];
  initialMode?: 'NEW_PATIENT' | 'EXISTING_PATIENT';
  preselectedPatientId?: string;
}

const BLOOD_GROUP_CODES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

interface ConvertLeadModalBodyProps extends Omit<ConvertLeadModalProps, 'open'> {
  isSubmitting: boolean;
  setIsSubmitting: React.Dispatch<React.SetStateAction<boolean>>;
  confirmOpen: boolean;
  setConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

function ConvertLeadModalBody({
  onClose,
  role,
  lead,
  duplicatePatients,
  hospitals,
  doctors,
  initialMode = 'NEW_PATIENT',
  preselectedPatientId,
  isSubmitting,
  setIsSubmitting,
  confirmOpen,
  setConfirmOpen,
}: ConvertLeadModalBodyProps) {
  const router = useRouter();
  const t = useTranslations('clinical.crm');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const bloodGroupOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('convertModal.bloodUnknown') },
      ...BLOOD_GROUP_CODES.map((code) => ({ value: code, label: code })),
    ],
    [t]
  );

  const [mode, setMode] = useState<'NEW_PATIENT' | 'EXISTING_PATIENT'>(initialMode);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdCredentials, setCreatedCredentials] = useState<{
    caseId: string;
    email: string;
    tempPassword: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // NEW_PATIENT fields
  const [email, setEmail] = useState(lead.email || '');
  const [phone, setPhone] = useState(lead.phone || lead.whatsappNumber || '');
  const [passportNo, setPassportNo] = useState('');
  const [passportExpiry, setPassportExpiry] = useState('');
  const [dob, setDob] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');

  // EXISTING_PATIENT fields
  const [existingPatientId, setExistingPatientId] = useState(
    preselectedPatientId || duplicatePatients[0]?.id || ''
  );

  // Shared clinical routing fields
  const [hospitalId, setHospitalId] = useState(lead.targetHospitalId || '');
  const [primaryDoctorId, setPrimaryDoctorId] = useState(lead.targetDoctorId || '');
  const [specialtyId, setSpecialtyId] = useState(lead.specialtyInterest || '');
  const [carePathType, setCarePathType] = useState<string>('UNDECIDED');
  const [notes, setNotes] = useState('');
  const [scheduleInitialConsult, setScheduleInitialConsult] = useState(false);
  const [initialConsultAt, setInitialConsultAt] = useState('');
  const [initialConsultInterpreter, setInitialConsultInterpreter] = useState('');

  const carePathOptions: SelectOption[] = useMemo(
    () =>
      CARE_PATH_TYPES.map((track) => ({
        value: track,
        label: localizeEnumLabel(track, tEnums, 'status'),
      })),
    [tEnums]
  );

  const passportValidityWarning = useMemo(() => {
    if (!passportExpiry) return false;
    return !isPassportValidForMedicalVisa(passportExpiry);
  }, [passportExpiry]);

  const hospitalOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('convertModal.hospitalLater') },
      ...hospitals.map((h) => ({
        value: h.id,
        label: h.name,
        description: [h.city, h.accreditation].filter(Boolean).join(' · ') || undefined,
      })),
    ],
    [hospitals, t]
  );

  const filteredDoctors = useMemo(() => {
    if (!hospitalId) return doctors;
    return doctors.filter((d) => d.hospitalId === hospitalId);
  }, [doctors, hospitalId]);

  const doctorOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('convertModal.doctorLater') },
      ...filteredDoctors.map((d) => ({
        value: d.id,
        label: formatDoctorDisplayName(d.fullName),
        description: [d.specialisation?.name, d.qualification].filter(Boolean).join(' · ') || undefined,
      })),
    ],
    [filteredDoctors, t]
  );

  const specialtyOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('convertModal.standardPathway') },
      ...MVT_SPECIALTY_OPTIONS.map((opt) => ({
        value: opt.value,
        label: t(`specialties.${opt.value}`),
      })),
    ],
    [t]
  );

  const handleHospitalChange = (nextHospitalId: string) => {
    setHospitalId(nextHospitalId);
    if (
      nextHospitalId &&
      primaryDoctorId &&
      !doctors.some((d) => d.id === primaryDoctorId && d.hospitalId === nextHospitalId)
    ) {
      setPrimaryDoctorId('');
    }
  };

  const handleRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (mode === 'NEW_PATIENT') {
      if (!email.trim()) {
        setFormError(t('convertModal.emailRequiredError'));
        return;
      }
      if (passportNo.trim().length > 0 && passportNo.trim().length < 5) {
        setFormError(t('convertModal.passportLengthError'));
        return;
      }
      if (!dob) {
        setFormError(t('convertModal.dobRequiredError'));
        return;
      }
    } else if (!existingPatientId.trim()) {
      setFormError(t('convertModal.existingPatientRequiredError'));
      return;
    }

    if (scheduleInitialConsult) {
      if (!hospitalId || !primaryDoctorId) {
        setFormError(t('convertModal.consultNeedsTeamError'));
        return;
      }
      if (!initialConsultAt) {
        setFormError(t('convertModal.consultDateRequiredError'));
        return;
      }
    }

    setConfirmOpen(true);
  };

  const executeConversion = async () => {
    setFormError(null);
    setIsSubmitting(true);
    try {
      const consultFields =
        scheduleInitialConsult && hospitalId && primaryDoctorId && initialConsultAt
          ? {
              scheduleInitialConsult: true,
              initialConsultAt: parseIstDateTimeInputToIso(initialConsultAt) ?? initialConsultAt,
              ...(initialConsultInterpreter.trim()
                ? { initialConsultInterpreter: initialConsultInterpreter.trim() }
                : {}),
            }
          : {};
      const payload =
        mode === 'NEW_PATIENT'
          ? {
              mode: 'NEW_PATIENT' as const,
              email: email.trim(),
              ...(passportNo.trim() ? { passportNo: passportNo.trim() } : {}),
              dob,
              ...(passportExpiry ? { passportExpiry } : {}),
              ...(phone.trim() ? { phone: phone.trim() } : {}),
              ...(bloodGroup ? { bloodGroup } : {}),
              hospitalId: hospitalId || null,
              primaryDoctorId: primaryDoctorId || null,
              specialtyId: specialtyId || null,
              carePathType,
              notes: notes.trim() || null,
              ...consultFields,
            }
          : {
              mode: 'EXISTING_PATIENT' as const,
              existingPatientId: existingPatientId.trim(),
              hospitalId: hospitalId || null,
              primaryDoctorId: primaryDoctorId || null,
              specialtyId: specialtyId || null,
              carePathType,
              notes: notes.trim() || null,
              ...consultFields,
            };

      const res = await fetch(`/api/v1/leads/${lead.id}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        const msg = translateApiError(
          json?.error ?? json,
          tErrors,
          t('convertModal.convertFailedFallback')
        );
        setFormError(msg);
        toast.error(msg, t('convertModal.convertFailedTitle'));
        return;
      }

      const caseId = json.data?.caseId as string;
      const tempPwd = json.data?.generatedTemporaryPassword as string | undefined;
      if (tempPwd) {
        toast.success(
          t('convertModal.convertedWithPwd', { ref: lead.referenceNo }),
          t('convertModal.conversionCompleteTitle')
        );
        setCreatedCredentials({
          caseId,
          email: email.trim(),
          tempPassword: tempPwd,
        });
        return;
      }

      toast.success(
        t('convertModal.convertedToCase', {
          ref: lead.referenceNo,
          caseShort: caseId.slice(0, 8),
        }),
        t('convertModal.conversionCompleteTitle')
      );
      setConfirmOpen(false);
      onClose();
      router.push(`/${role === 'ADMIN' ? 'admin' : 'manager'}/cases/${caseId}`);
    } catch (err) {
      const msg = translateApiError(err, tErrors, t('convertModal.convertNetError'));
      toast.error(msg, t('convertModal.connectionErrorTitle'));
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
      setConfirmOpen(false);
    }
  };

  const selectedHospitalName = useMemo(
    () => hospitals.find((h) => h.id === hospitalId)?.name || null,
    [hospitals, hospitalId]
  );

  const matchedExistingPatient = useMemo(
    () => duplicatePatients.find((pat) => pat.id === existingPatientId.trim()) || null,
    [duplicatePatients, existingPatientId]
  );

  const confirmDetails: ConfirmDialogDetail[] = [
    {
      label: t('dossier.leadNameLabel'),
      value: `${lead.fullName} (${lead.referenceNo})`,
    },
    {
      label: t('pipeline.convertPage.modeSection'),
      value:
        mode === 'NEW_PATIENT'
          ? t('convertModal.tabNewPatient')
          : t('convertModal.tabExistingPatient'),
    },
    mode === 'NEW_PATIENT'
      ? {
          label: t('convertModal.portalEmailLabel'),
          value: email.trim(),
        }
      : {
          label: t('convertModal.existingPatientIdLabel'),
          value: matchedExistingPatient
            ? `${matchedExistingPatient.fullName} (${existingPatientId.trim()})`
            : existingPatientId.trim(),
        },
    {
      label: t('convertModal.targetHospitalLabel'),
      value: selectedHospitalName || t('convertModal.hospitalLater'),
    },
  ];

  if (createdCredentials) {
    return (
      <div className="space-y-4">
        <div className="p-4 rounded-md bg-success-50 border border-success-200 flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-success-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-success-900">
              {t('convertModal.createdHeading')}
            </p>
            <p className="text-xs text-success-800 mt-0.5">
              {t('convertModal.createdSubtitle')}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-md bg-surface-50 border border-surface-200 space-y-2.5 text-xs">
          <div>
            <span className="font-medium text-surface-500 block">
              {t('convertModal.loginEmailLabel')}
            </span>
            <span className="font-semibold text-surface-900 select-all">
              {createdCredentials.email}
            </span>
          </div>
          <div>
            <span className="font-medium text-surface-500 block">
              {t('convertModal.tempPwdLabel')}
            </span>
            <span className="font-mono font-semibold text-primary-700 text-sm select-all">
              {createdCredentials.tempPassword}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-surface-200">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              const text = t('convertModal.clipboardTemplate', {
                email: createdCredentials.email,
                password: createdCredentials.tempPassword,
              });
              void navigator.clipboard?.writeText(text);
              setCopiedCreds(true);
              toast.success(t('convertModal.credentialsCopiedToast'));
            }}
          >
            {copiedCreds ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copiedCreds ? t('convertModal.copied') : t('convertModal.copyCredentials')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              const targetId = createdCredentials.caseId;
              onClose();
              router.push(`/${role === 'ADMIN' ? 'admin' : 'manager'}/cases/${targetId}`);
            }}
          >
            {t('convertModal.openCaseWorkspace')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <form onSubmit={handleRequestSubmit} className="space-y-5">
      {/* Patient summary banner */}
      <div className="p-3.5 rounded-md bg-surface-50 border border-surface-200 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-surface-500">
            {t('convertModal.leadRefBanner', { ref: lead.referenceNo })}
          </p>
          <p className="text-sm font-semibold text-surface-900 mt-0.5">
            {lead.fullName} · {lead.nationality}
          </p>
        </div>
        <Badge variant={hospitalId && primaryDoctorId ? 'primary' : 'info'}>
          {hospitalId && primaryDoctorId
            ? t('convertModal.startsUnderReview')
            : t('convertModal.startsInquiry')}
        </Badge>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-2 p-1 rounded-md bg-surface-100 border border-surface-200">
        <button
          type="button"
          onClick={() => setMode('NEW_PATIENT')}
          className={`min-h-11 px-3 rounded-md text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
            mode === 'NEW_PATIENT'
              ? 'bg-white text-primary-900 border border-surface-200 shadow-2xs'
              : 'text-surface-600 hover:text-surface-900'
          }`}
        >
          <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t('convertModal.tabNewPatient')}</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('EXISTING_PATIENT')}
          className={`min-h-11 px-3 rounded-md text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
            mode === 'EXISTING_PATIENT'
              ? 'bg-white text-primary-900 border border-surface-200 shadow-2xs'
              : 'text-surface-600 hover:text-surface-900'
          }`}
        >
          <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            {t('convertModal.tabExistingPatient')}
            {duplicatePatients.length > 0 ? ` (${duplicatePatients.length})` : ''}
          </span>
        </button>
      </div>

      {mode === 'NEW_PATIENT' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label={t('convertModal.portalEmailLabel')}
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('convertModal.emailPlaceholder')}
            />
            <Input
              label={t('convertModal.phoneLabel')}
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t('convertModal.phonePlaceholder')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Input
              label={t('convertModal.passportNoLabel')}
              value={passportNo}
              onChange={(e) => setPassportNo(e.target.value)}
              placeholder={t('convertModal.passportNoPlaceholder')}
            />
            <DatePicker
              label={t('convertModal.passportExpiryLabel')}
              value={passportExpiry}
              onChange={(val) => setPassportExpiry(val)}
            />
            <DatePicker
              label={t('convertModal.dobLabel')}
              required
              value={dob}
              onChange={(val) => setDob(val)}
            />
          </div>

          {passportValidityWarning && (
            <div className="p-3 rounded-md bg-warning-50 border border-warning-200 text-xs text-warning-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-warning-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-medium">{t('convertModal.passportWarningTitle')}</p>
                <p className="mt-0.5 text-warning-800">
                  {t('convertModal.passportWarningDesc')}
                </p>
              </div>
            </div>
          )}

          <Select
            label={t('convertModal.bloodGroupLabel')}
            value={bloodGroup}
            onChange={setBloodGroup}
            options={bloodGroupOptions}
          />
        </div>
      ) : (
        <div className="space-y-3.5">
          {duplicatePatients.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-medium text-surface-700">
                {t('convertModal.matchedRecordsLabel')}
              </p>
              {duplicatePatients.map((pat) => {
                const selected = existingPatientId === pat.id;
                return (
                  <button
                    key={pat.id}
                    type="button"
                    onClick={() => setExistingPatientId(pat.id)}
                    className={`w-full text-start p-3 rounded-md border min-h-11 flex items-center justify-between gap-3 transition-colors ${
                      selected
                        ? 'bg-primary-50 border-primary-300 text-primary-900'
                        : 'bg-white border-surface-200 hover:border-surface-300 text-surface-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{pat.fullName}</p>
                      <p className="text-xs text-surface-500 mt-0.5">
                        {[pat.maskedEmail, pat.maskedPhone].filter(Boolean).join(' · ')} ·{' '}
                        {t('convertModal.matchedBy', {
                          fields: pat.matchedBy
                            .map((m) =>
                              m === 'EMAIL'
                                ? t('dossier.emailLabel')
                                : m === 'PHONE'
                                ? t('dossier.phoneLabel')
                                : m
                            )
                            .join(' & '),
                        })}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant="default" size="sm">
                        {localizeEnumLabel(pat.status, tEnums, 'status')}
                      </Badge>
                      {selected && (
                        <CheckCircle2 className="w-4 h-4 text-primary-600" aria-hidden="true" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="p-3 rounded-md bg-surface-50 border border-surface-200 text-xs text-surface-600">
              {t('convertModal.noDuplicatesNote')}
            </div>
          )}

          <Input
            label={t('convertModal.existingPatientIdLabel')}
            required
            value={existingPatientId}
            onChange={(e) => setExistingPatientId(e.target.value)}
            placeholder={t('convertModal.existingPatientIdPlaceholder')}
          />
        </div>
      )}

      {/* Clinical Routing & Notes */}
      <div className="pt-4 border-t border-surface-200 space-y-3.5">
        <p className="text-xs font-semibold text-surface-800">
          {t('convertModal.routingSectionTitle')}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Select
            label={t('convertModal.targetHospitalLabel')}
            value={hospitalId}
            onChange={handleHospitalChange}
            options={hospitalOptions}
            searchable
          />
          <Select
            label={t('convertModal.attendingSpecialistLabel')}
            value={primaryDoctorId}
            onChange={setPrimaryDoctorId}
            options={doctorOptions}
            searchable
          />
        </div>

        <Select
          label={t('convertModal.carePathLabel')}
          value={carePathType}
          onChange={setCarePathType}
          options={carePathOptions}
        />

        {carePathType === 'SURGICAL_PROCEDURE' && (
          <Select
            label={t('convertModal.pathwayPresetLabel')}
            value={specialtyId}
            onChange={setSpecialtyId}
            options={specialtyOptions}
          />
        )}

        {hospitalId && primaryDoctorId && (
          <div className="p-3.5 rounded-lg border border-surface-200 bg-surface-50 space-y-3">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={scheduleInitialConsult}
                onChange={(e) => setScheduleInitialConsult(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-surface-400 text-primary-600 focus:ring-primary-600"
              />
              <span className="text-xs leading-relaxed">
                <strong className="font-semibold text-surface-900 block">
                  {t('convertModal.scheduleConsultLabel')}
                </strong>
                <span className="text-surface-600">{t('convertModal.scheduleConsultDesc')}</span>
              </span>
            </label>
            {scheduleInitialConsult && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <DatePicker
                  label={t('convertModal.consultDateLabel')}
                  includeTime
                  value={initialConsultAt}
                  onChange={setInitialConsultAt}
                />
                <Select
                  label={t('convertModal.consultInterpreterLabel')}
                  value={initialConsultInterpreter}
                  onChange={setInitialConsultInterpreter}
                  options={[
                    { value: '', label: t('convertModal.consultInterpreterNone') },
                    ...COMMON_LANGUAGES.map((lang) => ({ value: lang, label: lang })),
                  ]}
                />
              </div>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="convert-notes" className="block text-xs font-semibold text-surface-600">
            {t('convertModal.handoverNotesLabel')}
          </label>
          <textarea
            id="convert-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('convertModal.handoverNotesPlaceholder')}
            className="w-full p-2.5 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
          />
        </div>
      </div>

      {formError && (
        <div
          role="alert"
          className="p-3 rounded-md bg-danger-50 border border-danger-200 text-xs font-medium text-danger-800"
        >
          {formError}
        </div>
      )}

      <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-surface-200">
        <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
          {t('convertModal.cancel')}
        </Button>
        <Button type="submit" isLoading={isSubmitting}>
          {mode === 'NEW_PATIENT'
            ? t('convertModal.submitNew')
            : t('convertModal.submitExisting')}
        </Button>
      </div>
    </form>

      <ConfirmDialog
        open={confirmOpen}
        title={t('convertModal.title')}
        message={t('convertModal.subtitle')}
        details={confirmDetails}
        confirmLabel={
          mode === 'NEW_PATIENT'
            ? t('convertModal.submitNew')
            : t('convertModal.submitExisting')
        }
        cancelLabel={t('convertModal.cancel')}
        variant="primary"
        loading={isSubmitting}
        onConfirm={() => void executeConversion()}
        onCancel={() => {
          if (!isSubmitting) setConfirmOpen(false);
        }}
      />
    </>
  );
}

export function ConvertLeadModal(props: ConvertLeadModalProps) {
  const t = useTranslations('clinical.crm.convertModal');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const modalKey = `${props.lead.id}-${props.initialMode || 'NEW_PATIENT'}-${
    props.preselectedPatientId || ''
  }-${props.open ? 'open' : 'closed'}`;

  return (
    <Modal
      open={props.open}
      onClose={() => {
        if (isSubmitting || confirmOpen) return;
        props.onClose();
      }}
      title={t('title')}
      subtitle={t('subtitle')}
      maxWidthClass="max-w-2xl"
      preventClose={isSubmitting || confirmOpen}
    >
      {props.open && (
        <ConvertLeadModalBody
          key={modalKey}
          onClose={props.onClose}
          role={props.role}
          lead={props.lead}
          duplicatePatients={props.duplicatePatients}
          hospitals={props.hospitals}
          doctors={props.doctors}
          initialMode={props.initialMode}
          preselectedPatientId={props.preselectedPatientId}
          isSubmitting={isSubmitting}
          setIsSubmitting={setIsSubmitting}
          confirmOpen={confirmOpen}
          setConfirmOpen={setConfirmOpen}
        />
      )}
    </Modal>
  );
}
