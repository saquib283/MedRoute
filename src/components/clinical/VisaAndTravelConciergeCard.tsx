'use client';

/**
 * Afzal Healthcare — Phase-Adaptive Medical Visa, MED-X Attendant & Travel Concierge Vault
 * Supports passport 6-month readiness checks, up to 2 MED-X attendants (preserving masked passports),
 * inbound/outbound flight itinerary, airport SSR assistance, and FRRO Form C status.
 * IMPORTANT: Never imports `@/lib/services/*` — uses only `@/lib/validation/*` and `@/lib/constants`.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select, type SelectOption } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { GlossaryTerm } from '@/components/ui/GlossaryTerm';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { SSR_ASSISTANCE_CODES, SSR_ASSISTANCE_LABELS } from '@/lib/constants';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import {
  formatDateTimeLocalInIst,
  isPassportValidForMedicalVisa,
  parseIstDateTimeInputToIso,
} from '@/lib/validation/booking-helpers';
import type {
  MedicalAttendantRecord,
  TravelLogisticsPayload,
} from '@/lib/validation/lifecycle-schemas';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Pencil,
  Plane,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';

export interface VisaAndTravelConciergeCardProps {
  caseId: string | null | undefined;
  passportExpiry?: string | null;
  travelLogistics?: TravelLogisticsPayload | null;
  role?: 'PATIENT' | 'STAFF';
  onSaved?: (snapshot: Record<string, unknown>) => void;
}

function toDateInputValue(val?: string | null): string {
  if (!val) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return val.trim();
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
}

function toDateTimeLocalValue(val?: string | null): string {
  return formatDateTimeLocalInIst(val);
}

function isMaskedPassportValue(val: string): boolean {
  const trimmed = val.trim();
  return trimmed === '—' || /^\*+[A-Za-z0-9]{0,4}$/.test(trimmed);
}

function isMaskedDocumentValue(val: string): boolean {
  const trimmed = val.trim();
  return trimmed === '—' || /^\*+/.test(trimmed);
}

export function VisaAndTravelConciergeCard({
  caseId,
  passportExpiry,
  travelLogistics,
  role = 'PATIENT',
  onSaved,
}: VisaAndTravelConciergeCardProps) {
  const locale = useLocale();
  const t = useTranslations('clinical.travelConcierge');
  const tErrors = useTranslations('errors');

  const ssrOptions: SelectOption[] = useMemo(
    () =>
      SSR_ASSISTANCE_CODES.map((code) => ({
        value: code,
        label: t(`ssrOptions.${code}`) || SSR_ASSISTANCE_LABELS[code],
      })),
    [t]
  );

  const [passportExpiryInput, setPassportExpiryInput] = useState(() =>
    toDateInputValue(passportExpiry)
  );
  const [attendants, setAttendants] = useState<MedicalAttendantRecord[]>(() =>
    Array.isArray(travelLogistics?.attendants)
      ? travelLogistics.attendants.slice(0, 2).map((a) => ({
          fullName: a.fullName || '',
          passportNo: a.passportNo || '',
          relation: a.relation || '',
        }))
      : []
  );

  const [arrivalAirline, setArrivalAirline] = useState(
    () => travelLogistics?.arrivalAirline || ''
  );
  const [arrivalFlightNo, setArrivalFlightNo] = useState(
    () => travelLogistics?.arrivalFlightNo || ''
  );
  const [arrivalAt, setArrivalAt] = useState(() =>
    toDateTimeLocalValue(travelLogistics?.arrivalAt)
  );
  const [arrivalAirport, setArrivalAirport] = useState(
    () => travelLogistics?.arrivalAirport || ''
  );
  const [airportPickupRequired, setAirportPickupRequired] = useState(
    () => travelLogistics?.airportPickupRequired ?? true
  );
  const [pickupDestinationPreference, setPickupDestinationPreference] = useState<
    'GUEST_HOUSE' | 'HOSPITAL_DIRECT'
  >(() =>
    travelLogistics?.pickupDestinationPreference === 'HOSPITAL_DIRECT'
      ? 'HOSPITAL_DIRECT'
      : 'GUEST_HOUSE'
  );
  const [pickupUrgentRequested, setPickupUrgentRequested] = useState(
    () => Boolean(travelLogistics?.pickupUrgentRequested)
  );
  const [pickupPreferenceNotes, setPickupPreferenceNotes] = useState(
    () => travelLogistics?.pickupPreferenceNotes || ''
  );
  const [pickupConfirmed, setPickupConfirmed] = useState(
    () => Boolean(travelLogistics?.pickupConfirmed)
  );
  const [pickupDriverNotes, setPickupDriverNotes] = useState(
    () => travelLogistics?.pickupDriverNotes || ''
  );
  const [wheelchairSsrCode, setWheelchairSsrCode] = useState(
    () => travelLogistics?.wheelchairSsrCode || 'NONE'
  );
  const [dietaryPreferences, setDietaryPreferences] = useState(
    () => travelLogistics?.dietaryPreferences || ''
  );

  const [departureAirline, setDepartureAirline] = useState(
    () => travelLogistics?.departureAirline || ''
  );
  const [departureFlightNo, setDepartureFlightNo] = useState(
    () => travelLogistics?.departureFlightNo || ''
  );
  const [departureAt, setDepartureAt] = useState(() =>
    toDateTimeLocalValue(travelLogistics?.departureAt)
  );

  const [visaNumber, setVisaNumber] = useState(() => travelLogistics?.visaNumber || '');
  const [visaExpiryDate, setVisaExpiryDate] = useState(() =>
    toDateInputValue(travelLogistics?.visaExpiryDate)
  );

  const hasSavedLogistics = useMemo(
    () =>
      Boolean(
        passportExpiry ||
          travelLogistics?.visaNumber ||
          travelLogistics?.arrivalFlightNo ||
          travelLogistics?.arrivalAt ||
          (travelLogistics?.attendants && travelLogistics.attendants.length > 0)
      ),
    [passportExpiry, travelLogistics]
  );

  const [isEditing, setIsEditing] = useState(() => !hasSavedLogistics);
  const [showReturnFlight, setShowReturnFlight] = useState(() =>
    Boolean(
      travelLogistics?.departureAirline ||
        travelLogistics?.departureFlightNo ||
        travelLogistics?.departureAt
    )
  );
  const [pendingSaveConfirm, setPendingSaveConfirm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [pendingRemoveAttendantIdx, setPendingRemoveAttendantIdx] = useState<number | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsEditing(!hasSavedLogistics);
    }, 0);
    return () => clearTimeout(timer);
  }, [caseId, hasSavedLogistics]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPassportExpiryInput(toDateInputValue(passportExpiry));
      setAttendants(
        Array.isArray(travelLogistics?.attendants)
          ? travelLogistics.attendants.slice(0, 2).map((a) => ({
              fullName: a.fullName || '',
              passportNo: a.passportNo || '',
              relation: a.relation || '',
            }))
          : []
      );
      setArrivalAirline(travelLogistics?.arrivalAirline || '');
      setArrivalFlightNo(travelLogistics?.arrivalFlightNo || '');
      setArrivalAt(toDateTimeLocalValue(travelLogistics?.arrivalAt));
      setArrivalAirport(travelLogistics?.arrivalAirport || '');
      setAirportPickupRequired(travelLogistics?.airportPickupRequired ?? true);
      setPickupDestinationPreference(
        travelLogistics?.pickupDestinationPreference === 'HOSPITAL_DIRECT'
          ? 'HOSPITAL_DIRECT'
          : 'GUEST_HOUSE'
      );
      setPickupUrgentRequested(Boolean(travelLogistics?.pickupUrgentRequested));
      setPickupPreferenceNotes(travelLogistics?.pickupPreferenceNotes || '');
      setPickupConfirmed(Boolean(travelLogistics?.pickupConfirmed));
      setPickupDriverNotes(travelLogistics?.pickupDriverNotes || '');
      setWheelchairSsrCode(travelLogistics?.wheelchairSsrCode || 'NONE');
      setDietaryPreferences(travelLogistics?.dietaryPreferences || '');
      setDepartureAirline(travelLogistics?.departureAirline || '');
      setDepartureFlightNo(travelLogistics?.departureFlightNo || '');
      setDepartureAt(toDateTimeLocalValue(travelLogistics?.departureAt));
      setShowReturnFlight(
        Boolean(
          travelLogistics?.departureAirline ||
            travelLogistics?.departureFlightNo ||
            travelLogistics?.departureAt
        )
      );
      setVisaNumber(travelLogistics?.visaNumber || '');
      setVisaExpiryDate(toDateInputValue(travelLogistics?.visaExpiryDate));
      setPendingRemoveAttendantIdx(null);
      setPendingSaveConfirm(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [passportExpiry, travelLogistics]);

  const passportValidity = useMemo(() => {
    if (!passportExpiryInput.trim()) {
      return { status: 'MISSING' as const, label: t('passportMissing') };
    }
    const parsedArrivalIso = arrivalAt ? parseIstDateTimeInputToIso(arrivalAt) : null;
    const parsedArrival = parsedArrivalIso ? new Date(parsedArrivalIso) : null;
    const referenceDate =
      parsedArrival && !Number.isNaN(parsedArrival.getTime()) && parsedArrival > new Date()
        ? parsedArrival
        : new Date();
    const isValid = isPassportValidForMedicalVisa(passportExpiryInput, referenceDate);
    return isValid
      ? { status: 'VALID' as const, label: t('passportValid') }
      : { status: 'EXPIRING_SOON' as const, label: t('passportExpiring') };
  }, [passportExpiryInput, arrivalAt, t]);

  const handleAddAttendant = () => {
    if (attendants.length >= 2) return;
    setAttendants((prev) => [...prev, { fullName: '', passportNo: '', relation: '' }]);
  };

  const handleUpdateAttendant = (
    index: number,
    field: keyof MedicalAttendantRecord,
    value: string
  ) => {
    setAttendants((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveAttendant = (index: number) => {
    setPendingRemoveAttendantIdx(index);
  };

  const confirmRemoveAttendant = () => {
    if (pendingRemoveAttendantIdx === null) return;
    setAttendants((prev) => prev.filter((_, idx) => idx !== pendingRemoveAttendantIdx));
    setPendingRemoveAttendantIdx(null);
  };

  const executeSaveLogistics = async () => {
    if (!caseId) return;
    setIsSaving(true);
    try {
      const trimmedVisaNumber = visaNumber.trim();
      const initialVisaNumber = (travelLogistics?.visaNumber || '').trim();
      const omitVisaNumber =
        trimmedVisaNumber.length > 0 &&
        isMaskedDocumentValue(trimmedVisaNumber) &&
        trimmedVisaNumber === initialVisaNumber;

      const payload = {
        action: 'UPDATE_TRAVEL_LOGISTICS' as const,
        passportExpiry: passportExpiryInput.trim() ? passportExpiryInput.trim() : null,
        attendants: attendants.map((a) => ({
          fullName: a.fullName.trim(),
          passportNo: a.passportNo.trim(),
          relation: a.relation.trim(),
        })),
        arrivalAirline: arrivalAirline.trim() || null,
        arrivalFlightNo: arrivalFlightNo.trim() || null,
        arrivalAt: arrivalAt ? parseIstDateTimeInputToIso(arrivalAt) : null,
        arrivalAirport: arrivalAirport.trim() || null,
        airportPickupRequired,
        ...(airportPickupRequired
          ? {
              pickupDestinationPreference,
              pickupUrgentRequested:
                pickupDestinationPreference === 'HOSPITAL_DIRECT'
                  ? pickupUrgentRequested
                  : false,
              pickupRoutingReason:
                pickupDestinationPreference === 'HOSPITAL_DIRECT'
                  ? pickupUrgentRequested
                    ? 'CLINICAL_URGENCY'
                    : 'PATIENT_REQUEST'
                  : 'STANDARD_RECOVERY_STAY',
              pickupPreferenceNotes: pickupPreferenceNotes.trim() || null,
            }
          : {}),
        ...(role === 'STAFF'
          ? {
              pickupConfirmed,
              pickupDriverNotes: pickupDriverNotes.trim() || null,
            }
          : {}),
        wheelchairSsrCode: wheelchairSsrCode || 'NONE',
        dietaryPreferences: dietaryPreferences.trim() || null,
        departureAirline: departureAirline.trim() || null,
        departureFlightNo: departureFlightNo.trim() || null,
        departureAt: departureAt ? parseIstDateTimeInputToIso(departureAt) : null,
        ...(omitVisaNumber ? {} : { visaNumber: trimmedVisaNumber || null }),
        visaExpiryDate: visaExpiryDate.trim() ? visaExpiryDate.trim() : null,
      };

      const res = await fetch(`/api/v1/cases/${caseId}/lifecycle`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        const msg = translateApiError(json.error, tErrors, t('errors.saveFailed'));
        setFormError(msg);
        toast.error(msg, t('errors.saveErrorTitle'));
        return;
      }

      toast.success(
        t('errors.savedToast'),
        t('errors.savedToastTitle')
      );
      setIsEditing(false);
      onSaved?.((json.data ?? {}) as Record<string, unknown>);
    } catch {
      const msg = t('errors.networkError');
      setFormError(msg);
      toast.error(msg, t('errors.connectionErrorTitle'));
    } finally {
      setIsSaving(false);
      setPendingSaveConfirm(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!caseId) {
      setFormError(t('errors.noCase'));
      return;
    }

    for (let i = 0; i < attendants.length; i += 1) {
      const att = attendants[i];
      const name = att.fullName.trim();
      const passport = att.passportNo.trim();
      const relation = att.relation.trim();

      if (name.length < 2) {
        setFormError(t('errors.attendantName', { index: i + 1 }));
        return;
      }
      if (passport.length < 4) {
        setFormError(t('errors.attendantPassport', { index: i + 1 }));
        return;
      }
      if (!isMaskedPassportValue(passport) && passport.includes(':')) {
        setFormError(t('errors.attendantPassportColon', { index: i + 1 }));
        return;
      }
      if (relation.length < 2) {
        setFormError(t('errors.attendantRelation', { index: i + 1 }));
        return;
      }
    }

    if (hasSavedLogistics) {
      setPendingSaveConfirm(true);
      return;
    }

    await executeSaveLogistics();
  };

  const hasFormC = Boolean(travelLogistics?.formCSubmittedAt);
  const pendingAttendant =
    pendingRemoveAttendantIdx !== null ? attendants[pendingRemoveAttendantIdx] ?? null : null;

  return (
    <div id="travel-concierge">
      <Card className="p-5 space-y-5">
        <div className="border-b border-surface-100 pb-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <Plane className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
              <h2 className="text-lg font-semibold tracking-[-0.015em] leading-[1.35] text-surface-900">
                {t('title')}
              </h2>
            </div>
            <p className="text-[13px] font-normal text-surface-500 mt-1 leading-[1.45]">
              {t('subtitle')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Badge
              variant={
                passportValidity.status === 'VALID'
                  ? 'success'
                  : passportValidity.status === 'EXPIRING_SOON'
                  ? 'danger'
                  : 'warning'
              }
              dot
            >
              {passportValidity.label}
            </Badge>

            {travelLogistics?.pickupConfirmed && (
              <Badge variant="success" dot>
                {t('pickupConfirmed')}
              </Badge>
            )}

            <Badge variant={hasFormC ? 'success' : 'info'} dot>
              {hasFormC ? t('formCFiled') : t('formCPending')}
            </Badge>

            {caseId && hasSavedLogistics && !isEditing && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsEditing(true)}
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('editTravelBtn')}</span>
              </Button>
            )}
          </div>
        </div>

        {!caseId ? (
          <div className="py-2 text-[13px] text-surface-600 leading-[1.45]">
            {t('noCaseNotice')}
          </div>
        ) : !isEditing && hasSavedLogistics ? (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-surface-200 border border-surface-200 rounded-md overflow-hidden">
              <div className="p-4 bg-white space-y-1.5 tabular-nums">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('passportSectionTitle')}
                </span>
                <p className="text-sm font-semibold text-surface-900">
                  {passportExpiryInput
                    ? formatLocalizedDate(passportExpiryInput, locale, 'short')
                    : t('notSpecified')}
                </p>
                {visaNumber && (
                  <p className="text-xs text-surface-600">
                    {t('visaNumberLabel')}: <span className="font-medium text-surface-800">{visaNumber}</span>
                    {visaExpiryDate
                      ? ` · ${formatLocalizedDate(visaExpiryDate, locale, 'short')}`
                      : ''}
                  </p>
                )}
              </div>

              <div className="p-4 bg-white space-y-1.5 tabular-nums">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('summaryInboundLabel')}
                </span>
                <p className="text-sm font-semibold text-surface-900">
                  {[arrivalAirline, arrivalFlightNo].filter(Boolean).join(' ') || t('notSpecified')}
                  {arrivalAirport ? ` → ${arrivalAirport}` : ''}
                </p>
                <p className="text-xs text-surface-600">
                  {arrivalAt
                    ? formatLocalizedDate(arrivalAt, locale, 'dateTime')
                    : t('notSpecified')}
                </p>
                {(departureFlightNo || departureAt) && (
                  <p className="text-xs text-surface-500 pt-1 border-t border-surface-200">
                    {t('summaryReturnLabel')}:{' '}
                    {[departureAirline, departureFlightNo].filter(Boolean).join(' ') || '—'}
                    {departureAt ? ` (${formatLocalizedDate(departureAt, locale, 'short')})` : ''}
                  </p>
                )}
              </div>

              <div className="p-4 bg-white space-y-1.5">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                  {t('summaryCompanionsLabel')} ({attendants.length} / 2)
                </span>
                {attendants.length === 0 ? (
                  <p className="text-xs text-surface-600">{t('notSpecified')}</p>
                ) : (
                  <ul className="space-y-1">
                    {attendants.map((att, idx) => (
                      <li key={idx} className="text-xs text-surface-800 flex items-center justify-between gap-2">
                        <span className="font-medium truncate">{att.fullName}</span>
                        <span className="text-surface-500 shrink-0">{att.relation}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {travelLogistics?.airportPickupRequired !== false &&
              travelLogistics?.pickupDestinationPreference === 'HOSPITAL_DIRECT' && (
                <div className="p-3 rounded-md bg-warning-50 border border-warning-200 text-xs text-warning-900 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-warning-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="font-semibold block">
                      {travelLogistics.pickupUrgentRequested
                        ? t('destDirectUrgentSummary')
                        : t('destDirectSummary')}
                    </span>
                    {travelLogistics.pickupPreferenceNotes && (
                      <span className="text-warning-800 block mt-0.5">
                        {travelLogistics.pickupPreferenceNotes}
                      </span>
                    )}
                  </div>
                </div>
              )}

            {travelLogistics?.pickupConfirmed && travelLogistics.pickupDriverNotes && (
              <div className="p-3 rounded-md bg-success-50 border border-success-200 text-xs text-success-900 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-success-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <span className="font-medium block">{t('pickupConfirmedTitle')}</span>
                  <span className="font-normal text-success-800">
                    {travelLogistics.pickupDriverNotes}
                  </span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {formError && (
              <div
                role="alert"
                className="p-3 rounded-md bg-danger-50 border border-danger-200 text-danger-800 text-xs font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            {/* Section 1: Passport Validity & Approved Visa Details */}
            <div className="pb-5 border-b border-surface-200 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-[15px] font-semibold leading-[1.4] text-surface-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-primary-600" aria-hidden="true" />
                  <span>{t('passportSectionTitle')}</span>
                </h3>
                <span className="text-[13px] font-normal text-surface-500">
                  {t('passportRuleNote')}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <DatePicker
                  label={t('passportExpiryLabel')}
                  value={passportExpiryInput}
                  onChange={(val) => setPassportExpiryInput(val)}
                  helperText={
                    passportValidity.status === 'EXPIRING_SOON'
                      ? t('passportExpiryWarning')
                      : t('passportExpiryOk')
                  }
                />
                <Input
                  label={t('visaNumberLabel')}
                  type="text"
                  placeholder={t('visaNumberPlaceholder')}
                  value={visaNumber}
                  onChange={(e) => setVisaNumber(e.target.value)}
                />
                <DatePicker
                  label={t('visaExpiryLabel')}
                  value={visaExpiryDate}
                  onChange={(val) => setVisaExpiryDate(val)}
                />
              </div>
            </div>

            {/* Section 2: MED-X Medical Attendants (Max 2) */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-[15px] font-semibold leading-[1.4] text-surface-900 flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-primary-600" aria-hidden="true" />
                    <span>{t('attendantsSectionTitle', { count: attendants.length })}</span>
                  </h3>
                  <p className="text-[13px] font-normal text-surface-500 mt-0.5 leading-[1.45]">
                    {t('attendantsSubtitle')}
                  </p>
                </div>

                {attendants.length < 2 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleAddAttendant}
                    className="self-start sm:self-auto shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('addAttendant')}</span>
                  </Button>
                )}
              </div>

              {attendants.length === 0 ? (
                <div className="p-4 rounded-md border border-dashed border-surface-300 text-[13px] text-surface-500">
                  {t('noAttendants')}
                </div>
              ) : (
                <div className="divide-y divide-surface-200 border-t border-surface-200">
                  {attendants.map((att, index) => {
                    const isMasked = isMaskedPassportValue(att.passportNo);
                    return (
                      <div
                        key={index}
                        className="py-4 last:pb-1 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 tabular-nums">
                            {t('companionLabel', { index: index + 1 })}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveAttendant(index)}
                            className="inline-flex items-center gap-1 min-h-11 px-2.5 rounded-md text-xs font-medium text-danger-700 hover:bg-danger-50 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t('remove')}</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <Input
                            label={t('fullNameLabel')}
                            type="text"
                            placeholder={t('fullNamePlaceholder')}
                            value={att.fullName}
                            onChange={(e) =>
                              handleUpdateAttendant(index, 'fullName', e.target.value)
                            }
                            required
                          />
                          <Input
                            label={t('passportNoLabel')}
                            type="text"
                            placeholder={t('passportNoPlaceholder')}
                            value={att.passportNo}
                            onChange={(e) =>
                              handleUpdateAttendant(index, 'passportNo', e.target.value)
                            }
                            helperText={
                              isMasked
                                ? t('passportMaskedHelper')
                                : t('passportPlainHelper')
                            }
                            required
                          />
                          <Input
                            label={t('relationLabel')}
                            type="text"
                            placeholder={t('relationPlaceholder')}
                            value={att.relation}
                            onChange={(e) =>
                              handleUpdateAttendant(index, 'relation', e.target.value)
                            }
                            required
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Section 3: Inbound & Outbound Flight Itinerary + Airport Reception */}
            <div className="pt-5 border-t border-surface-200 space-y-4">
              <h3 className="text-[15px] font-semibold leading-[1.4] text-surface-900">
                {t('flightsSectionTitle')}
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Input
                  label={t('inboundAirlineLabel')}
                  type="text"
                  placeholder={t('inboundAirlinePlaceholder')}
                  value={arrivalAirline}
                  onChange={(e) => setArrivalAirline(e.target.value)}
                />
                <Input
                  label={t('inboundFlightLabel')}
                  type="text"
                  placeholder={t('inboundFlightPlaceholder')}
                  value={arrivalFlightNo}
                  onChange={(e) => setArrivalFlightNo(e.target.value)}
                />
                <DatePicker
                  label={t('arrivalAtLabel')}
                  includeTime
                  value={arrivalAt}
                  onChange={(val) => setArrivalAt(val)}
                  helperText={t('arrivalAtHelper')}
                />
                <Input
                  label={t('arrivalAirportLabel')}
                  type="text"
                  placeholder={t('arrivalAirportPlaceholder')}
                  value={arrivalAirport}
                  onChange={(e) => setArrivalAirport(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-surface-600">
                    <GlossaryTerm
                      glossaryKey="WCHR"
                      label={t('ssrLabel')}
                    />
                  </div>
                  <Select
                    ariaLabel={t('ssrLabel')}
                    options={ssrOptions}
                    value={wheelchairSsrCode}
                    onChange={setWheelchairSsrCode}
                  />
                </div>
                <Input
                  label={t('dietaryLabel')}
                  type="text"
                  placeholder={t('dietaryPlaceholder')}
                  value={dietaryPreferences}
                  onChange={(e) => setDietaryPreferences(e.target.value)}
                />
              </div>

              <div className="pt-2 border-t border-surface-100 space-y-3">
                <button
                  type="button"
                  onClick={() => setShowReturnFlight((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 min-h-11 text-xs font-medium text-primary-700 hover:text-primary-800"
                >
                  <Plus className={`w-3.5 h-3.5 transition-transform ${showReturnFlight ? 'rotate-45' : ''}`} aria-hidden="true" />
                  <span>{showReturnFlight ? t('hideReturnFlightBtn') : t('addReturnFlightBtn')}</span>
                </button>

                {showReturnFlight && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <Input
                      label={t('returnAirlineLabel')}
                      type="text"
                      placeholder={t('inboundAirlinePlaceholder')}
                      value={departureAirline}
                      onChange={(e) => setDepartureAirline(e.target.value)}
                    />
                    <Input
                      label={t('returnFlightLabel')}
                      type="text"
                      placeholder={t('returnFlightPlaceholder')}
                      value={departureFlightNo}
                      onChange={(e) => setDepartureFlightNo(e.target.value)}
                    />
                    <DatePicker
                      label={t('departureAtLabel')}
                      includeTime
                      value={departureAt}
                      onChange={(val) => setDepartureAt(val)}
                      helperText={t('departureAtHelper')}
                    />
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-surface-200 space-y-3">
                <label className="flex items-start gap-3 min-h-11 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={airportPickupRequired}
                    onChange={(e) => setAirportPickupRequired(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-surface-400 text-primary-600 focus:ring-primary-600"
                  />
                  <span className="text-xs text-surface-700 leading-relaxed">
                    <strong className="font-medium text-surface-900 block">
                      {t('pickupTitle')}
                    </strong>
                    {t('pickupDesc')}
                  </span>
                </label>

                {airportPickupRequired && (
                  <div className="ps-7 space-y-3">
                    <p className="text-xs font-semibold text-surface-700">
                      {t('pickupDestHeading')}
                    </p>
                    <div
                      role="radiogroup"
                      aria-label={t('pickupDestHeading')}
                      className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                    >
                      <label
                        className={`flex items-start gap-2.5 p-3 rounded-md border cursor-pointer transition-colors ${
                          pickupDestinationPreference === 'GUEST_HOUSE'
                            ? 'border-primary-600 bg-primary-50/60'
                            : 'border-surface-300 bg-white hover:bg-surface-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`pickup-dest-${caseId}`}
                          checked={pickupDestinationPreference === 'GUEST_HOUSE'}
                          onChange={() => {
                            setPickupDestinationPreference('GUEST_HOUSE');
                            setPickupUrgentRequested(false);
                          }}
                          className="mt-0.5 h-4 w-4 text-primary-600 focus:ring-primary-600"
                        />
                        <span className="text-xs leading-relaxed">
                          <strong className="font-semibold text-surface-900 block">
                            {t('pickupDestStayTitle')}
                          </strong>
                          <span className="text-surface-600">{t('pickupDestStayDesc')}</span>
                        </span>
                      </label>

                      <label
                        className={`flex items-start gap-2.5 p-3 rounded-md border cursor-pointer transition-colors ${
                          pickupDestinationPreference === 'HOSPITAL_DIRECT'
                            ? 'border-warning-500 bg-warning-50/60'
                            : 'border-surface-300 bg-white hover:bg-surface-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`pickup-dest-${caseId}`}
                          checked={pickupDestinationPreference === 'HOSPITAL_DIRECT'}
                          onChange={() => setPickupDestinationPreference('HOSPITAL_DIRECT')}
                          className="mt-0.5 h-4 w-4 text-warning-600 focus:ring-warning-600"
                        />
                        <span className="text-xs leading-relaxed">
                          <strong className="font-semibold text-surface-900 block">
                            {t('pickupDestHospitalTitle')}
                          </strong>
                          <span className="text-surface-600">{t('pickupDestHospitalDesc')}</span>
                        </span>
                      </label>
                    </div>

                    {pickupDestinationPreference === 'HOSPITAL_DIRECT' && (
                      <label className="flex items-start gap-2.5 min-h-11 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pickupUrgentRequested}
                          onChange={(e) => setPickupUrgentRequested(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-danger-400 text-danger-600 focus:ring-danger-600"
                        />
                        <span className="text-xs text-surface-700 leading-relaxed">
                          <strong className="font-medium text-danger-800 block">
                            {t('pickupUrgentLabel')}
                          </strong>
                          {t('pickupUrgentDesc')}
                        </span>
                      </label>
                    )}

                    <Input
                      label={t('pickupPrefNotesLabel')}
                      type="text"
                      placeholder={t('pickupPrefNotesPlaceholder')}
                      value={pickupPreferenceNotes}
                      onChange={(e) => setPickupPreferenceNotes(e.target.value)}
                    />
                  </div>
                )}

                {role === 'STAFF' && (
                  <div className="pt-3 border-t border-surface-200 space-y-3">
                    <label className="flex items-center gap-3 min-h-11 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pickupConfirmed}
                        onChange={(e) => setPickupConfirmed(e.target.checked)}
                        className="h-4 w-4 rounded border-surface-400 text-primary-600 focus:ring-primary-600"
                      />
                      <span className="text-xs font-medium text-surface-900">
                        {t('staffConfirmPickup')}
                      </span>
                    </label>
                    <Input
                      label={t('staffDriverNotesLabel')}
                      type="text"
                      placeholder={t('staffDriverNotesPlaceholder')}
                      value={pickupDriverNotes}
                      onChange={(e) => setPickupDriverNotes(e.target.value)}
                    />
                  </div>
                )}

                {travelLogistics?.airportPickupRequired !== false &&
              travelLogistics?.pickupDestinationPreference === 'HOSPITAL_DIRECT' && (
                <div className="p-3 rounded-md bg-warning-50 border border-warning-200 text-xs text-warning-900 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-warning-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="font-semibold block">
                      {travelLogistics.pickupUrgentRequested
                        ? t('destDirectUrgentSummary')
                        : t('destDirectSummary')}
                    </span>
                    {travelLogistics.pickupPreferenceNotes && (
                      <span className="text-warning-800 block mt-0.5">
                        {travelLogistics.pickupPreferenceNotes}
                      </span>
                    )}
                  </div>
                </div>
              )}

            {travelLogistics?.pickupConfirmed && travelLogistics.pickupDriverNotes && (
                  <div className="p-3 rounded-md bg-success-50 border border-success-200 text-xs text-success-900 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="font-medium block">{t('pickupConfirmedTitle')}</span>
                      <span className="font-normal text-success-800">
                        {travelLogistics.pickupDriverNotes}
                      </span>
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-surface-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-surface-700">
                    {hasFormC ? (
                      <CheckCircle2 className="w-4 h-4 text-success-600 shrink-0" aria-hidden="true" />
                    ) : (
                      <Clock className="w-4 h-4 text-surface-500 shrink-0" aria-hidden="true" />
                    )}
                    <div>
                      <span className="font-medium text-surface-900 inline-flex items-center">
                        <GlossaryTerm
                          glossaryKey="FRRO"
                          label={t('frroTitle')}
                        />
                      </span>
                      <span className="block text-xs text-surface-500 tabular-nums mt-0.5">
                        {hasFormC
                          ? travelLogistics?.frroNumber
                            ? t('frroFiledWithRef', {
                                date: formatLocalizedDate(travelLogistics!.formCSubmittedAt!, locale, 'dateTime'),
                                ref: travelLogistics.frroNumber,
                              })
                            : t('frroFiled', {
                                date: formatLocalizedDate(travelLogistics!.formCSubmittedAt!, locale, 'dateTime'),
                              })
                          : t('frroPendingDesc')}
                      </span>
                    </div>
                  </div>
                  <Badge variant={hasFormC ? 'success' : 'default'}>
                    {hasFormC ? t('frroCompliant') : t('frroPendingBadge')}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-4 border-t border-surface-200">
              {hasSavedLogistics && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isSaving}
                  onClick={() => setIsEditing(false)}
                >
                  {t('cancelEditBtn')}
                </Button>
              )}
              <Button type="submit" size="sm" isLoading={isSaving}>
                {isSaving ? t('saving') : t('saveButton')}
              </Button>
            </div>
          </form>
        )}
      </Card>

      <ConfirmDialog
        open={pendingSaveConfirm}
        title={t('confirmSaveTitle')}
        message={t('confirmSaveMessage')}
        details={[
          {
            label: t('passportExpiryLabel'),
            value: passportExpiryInput || t('notSpecified'),
          },
          {
            label: t('summaryInboundLabel'),
            value:
              [arrivalAirline, arrivalFlightNo].filter(Boolean).join(' ') ||
              t('notSpecified'),
          },
          {
            label: t('summaryCompanionsLabel'),
            value: `${attendants.length} / 2`,
          },
        ]}
        confirmLabel={t('confirmSaveBtn')}
        variant="primary"
        loading={isSaving}
        onConfirm={() => void executeSaveLogistics()}
        onCancel={() => setPendingSaveConfirm(false)}
      />

      <ConfirmDialog
        open={Boolean(pendingAttendant)}
        title={t('confirmTitle')}
        message={t('confirmMessage')}
        details={
          pendingAttendant && pendingRemoveAttendantIdx !== null
            ? [
                {
                  label: t('confirmNameLabel'),
                  value:
                    pendingAttendant.fullName.trim() ||
                    t('companionLabel', { index: pendingRemoveAttendantIdx + 1 }),
                },
                {
                  label: t('confirmRelLabel'),
                  value: pendingAttendant.relation.trim() || t('notSpecified'),
                },
                {
                  label: t('confirmPassportLabel'),
                  value: pendingAttendant.passportNo.trim() || t('notEntered'),
                },
              ]
            : undefined
        }
        confirmLabel={t('confirmBtn')}
        variant="danger"
        onConfirm={confirmRemoveAttendant}
        onCancel={() => setPendingRemoveAttendantIdx(null)}
      />
    </div>
  );
}
