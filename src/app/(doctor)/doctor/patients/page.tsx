'use client';

/**
 * Afzal Healthcare — Doctor Patient Roster & Safety Alerts
 * Searchable cohort of patients under the specialist's care, displaying decrypted
 * allergies, chronic conditions, medications, surgeries, and active case links.
 */

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, CaseStatusBadge, UrgencyBadge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { toast } from '@/components/ui/Toast';
import { translateApiError } from '@/lib/i18n/format';
import {
  Search,
  AlertTriangle,
  Pill,
  HeartPulse,
  Scissors,
  Droplets,
  Plane,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';

interface PatientCaseSummary {
  id: string;
  status: string;
  isUrgent: boolean;
  fitToFlyClearance?: { isCleared: boolean } | null;
}

interface DecryptedMedicalProfile {
  allergies?: unknown[];
  medications?: unknown[];
  surgeries?: unknown[];
  chronicConditions?: unknown[];
}

interface DoctorPatient {
  id: string;
  nationality: string;
  bloodGroup: string | null;
  medicalCondition: string | null;
  urgencyLevel: string;
  user: {
    fullName: string;
  };
  medicalProfile: DecryptedMedicalProfile | null;
  cases?: PatientCaseSummary[];
}

function formatProfileItem(item: unknown): string {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const obj = item as Record<string, unknown>;
    const name = obj.name || obj.title || obj.condition || '';
    const extra = [obj.dosage, obj.frequency, obj.date, obj.notes]
      .filter((v) => typeof v === 'string' && v.trim())
      .join(' • ');
    if (name && extra) return `${String(name)} (${extra})`;
    if (name) return String(name);
    return JSON.stringify(item);
  }
  return String(item ?? '');
}

function normalizeList(items: unknown[] | undefined | null): string[] {
  if (!Array.isArray(items)) return [];
  return items.map(formatProfileItem).filter((v) => v.trim().length > 0);
}

export default function DoctorPatientsPage() {
  const t = useTranslations('portals.doctor.patients');
  const tCommonActions = useTranslations('common.actions');
  const tErrors = useTranslations('errors');
  const tRef = useRef(t);
  const tErrorsRef = useRef(tErrors);
  useEffect(() => {
    tRef.current = t;
    tErrorsRef.current = tErrors;
  }, [t, tErrors]);

  const [patients, setPatients] = useState<DoctorPatient[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});

  const loadPatients = useCallback(async (isCancelled?: () => boolean) => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const res = await fetch('/api/v1/doctor/patients');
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
      setPatients(json.data?.patients ?? []);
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
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void loadPatients(() => cancelled);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [loadPatients]);

  const filteredPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter((p) => {
      const allergies = normalizeList(p.medicalProfile?.allergies).join(' ').toLowerCase();
      const chronic = normalizeList(p.medicalProfile?.chronicConditions).join(' ').toLowerCase();
      return (
        p.user.fullName.toLowerCase().includes(q) ||
        p.nationality.toLowerCase().includes(q) ||
        (p.medicalCondition || '').toLowerCase().includes(q) ||
        (p.bloodGroup || '').toLowerCase().includes(q) ||
        allergies.includes(q) ||
        chronic.includes(q)
      );
    });
  }, [patients, searchQuery]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header & Search */}
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-surface-500 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              aria-label={t('searchAria')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="w-full min-h-11 ps-10 pe-10 py-2 rounded-md border border-surface-400 bg-white text-sm text-surface-900 placeholder:text-surface-500 focus:border-primary-600 focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={t('clearSearch')}
                className="absolute end-0 top-0 w-11 h-11 flex items-center justify-center text-surface-500 hover:text-surface-800"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        }
      />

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
            <Button size="sm" variant="secondary" onClick={() => void loadPatients()}>
              {t('retry')}
            </Button>
          </div>
        </Card>
      ) : filteredPatients.length === 0 ? (
        <Card className="p-10 text-center text-sm text-surface-500">
          {searchQuery ? t('emptySearch') : t('emptyDefault')}
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {filteredPatients.map((patient) => {
            const allergies = normalizeList(patient.medicalProfile?.allergies);
            const chronicConditions = normalizeList(patient.medicalProfile?.chronicConditions);
            const medications = normalizeList(patient.medicalProfile?.medications);
            const surgeries = normalizeList(patient.medicalProfile?.surgeries);
            const activeCases = patient.cases ?? [];
            const isHistoryExpanded = Boolean(expandedHistoryIds[patient.id]);

            return (
              <Card key={patient.id} className="p-5 space-y-3.5 flex flex-col justify-between">
                <div className="space-y-3.5">
                  {/* Patient Header */}
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-surface-200">
                    <div className="min-w-0">
                      <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
                        {patient.user.fullName}
                      </h2>
                      <p className="text-[13px] text-surface-500 mt-0.5">
                        {patient.nationality}
                      </p>
                      {patient.medicalCondition && (
                        <p className="text-sm font-medium text-surface-700 mt-1">
                          {t('conditionPrefix')} {patient.medicalCondition}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <UrgencyBadge level={patient.urgencyLevel} />
                      {patient.bloodGroup && (
                        <Badge variant="info" size="sm">
                          <Droplets className="w-3 h-3" /> {patient.bloodGroup}
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Critical Allergy Safety Strip (Always Visible) */}
                  <div
                    className={`px-3 py-2.5 rounded-md border flex flex-wrap items-center justify-between gap-2 ${
                      allergies.length > 0
                        ? 'bg-danger-50/70 border-danger-200 text-danger-900'
                        : 'bg-surface-50 border-surface-200 text-surface-600'
                    }`}
                  >
                    <span className="font-semibold inline-flex items-center gap-1.5 text-xs">
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          allergies.length > 0 ? 'text-danger-600' : 'text-surface-400'
                        }`}
                        aria-hidden="true"
                      />
                      {t('allergiesLabel')}
                    </span>
                    {allergies.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {allergies.map((allergy, idx) => (
                          <span
                            key={`${patient.id}-allergy-${idx}`}
                            className="px-2 py-0.5 rounded bg-danger-100 text-danger-800 border border-danger-200 text-xs font-medium"
                          >
                            {allergy}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-surface-500">{t('noAllergies')}</span>
                    )}
                  </div>

                  {/* Collapsible Medical History & Chronic Conditions Toggle */}
                  <div className="rounded-md bg-surface-50 overflow-hidden">
                    <button
                      type="button"
                      aria-expanded={isHistoryExpanded}
                      onClick={() =>
                        setExpandedHistoryIds((prev) => ({
                          ...prev,
                          [patient.id]: !isHistoryExpanded,
                        }))
                      }
                      className="w-full min-h-11 px-3 py-2 flex items-center justify-between gap-2 text-xs font-medium text-surface-700 hover:bg-surface-100/80 transition-colors text-start"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <HeartPulse className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                          <span>{t('chronicLabel')}:</span>
                          <strong className="text-surface-900">{chronicConditions.length}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Pill className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                          <span>{t('medicationsLabel')}:</span>
                          <strong className="text-surface-900">{medications.length}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Scissors className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                          <span>{t('surgeriesLabel')}:</span>
                          <strong className="text-surface-900">{surgeries.length}</strong>
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-primary-700 shrink-0">
                        <span>{isHistoryExpanded ? tCommonActions('close') : tCommonActions('view')}</span>
                        {isHistoryExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    {isHistoryExpanded && (
                      <div className="p-3 border-t border-surface-200 bg-surface-50 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                        <div className="p-2.5 rounded-md bg-white space-y-1">
                          <p className="font-semibold text-surface-700 flex items-center gap-1.5">
                            <HeartPulse className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                            <span>{t('chronicLabel')}</span>
                          </p>
                          <p className={`leading-relaxed ${chronicConditions.length > 0 ? 'text-surface-800 font-medium' : 'text-surface-500'}`}>
                            {chronicConditions.length > 0 ? chronicConditions.join(', ') : t('noneListed')}
                          </p>
                        </div>

                        <div className="p-2.5 rounded-md bg-white space-y-1">
                          <p className="font-semibold text-surface-700 flex items-center gap-1.5">
                            <Pill className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                            <span>{t('medicationsLabel')}</span>
                          </p>
                          <p className={`leading-relaxed ${medications.length > 0 ? 'text-surface-800 font-medium' : 'text-surface-500'}`}>
                            {medications.length > 0 ? medications.join(', ') : t('noneListed')}
                          </p>
                        </div>

                        <div className="p-2.5 rounded-md bg-white space-y-1">
                          <p className="font-semibold text-surface-700 flex items-center gap-1.5">
                            <Scissors className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                            <span>{t('surgeriesLabel')}</span>
                          </p>
                          <p className={`leading-relaxed ${surgeries.length > 0 ? 'text-surface-800 font-medium' : 'text-surface-500'}`}>
                            {surgeries.length > 0 ? surgeries.join(', ') : t('noneListed')}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Active Cases */}
                <div className="pt-3 border-t border-surface-200 space-y-2">
                  <p className="text-xs font-medium text-surface-500">
                    {t('activeCasesHeading', { count: activeCases.length })}
                  </p>
                  {activeCases.length === 0 ? (
                    <p className="text-xs text-surface-500">{t('noOpenCases')}</p>
                  ) : (
                    <div className="space-y-2">
                      {activeCases.map((c) => (
                        <div
                          key={c.id}
                          className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-md bg-surface-50"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <CaseStatusBadge status={c.status} />
                            {c.isUrgent && (
                              <Badge variant="danger" size="sm">
                                {t('urgent')}
                              </Badge>
                            )}
                            {c.fitToFlyClearance?.isCleared && (
                              <Badge variant="success" size="sm">
                                <Plane className="w-3 h-3" aria-hidden="true" /> {t('cleared')}
                              </Badge>
                            )}
                          </div>
                          <Link
                            href={`/doctor/cases/${c.id}`}
                            className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-md bg-white hover:bg-surface-100 text-surface-800 border border-surface-300 text-[13px] font-medium transition-colors"
                          >
                            <span>{t('openCase')}</span>
                            <ArrowRight className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
