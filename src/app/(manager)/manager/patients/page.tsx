'use client';

/**
 * Afzal Healthcare — Manager Patient Cohort & Dossier Desk
 * Clean single-viewport hairline split-pane layout: quiet scannable roster on the left,
 * flush-aligned single-sheet medical dossier on the right (zero double-boxed sub-cards).
 */

import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Badge, CaseStatusBadge } from '@/components/ui/Badge';
import { PageLoader } from '@/components/ui/PageLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatLocalizedDate, localizeEnumLabel } from '@/lib/i18n/format';
import { getInitials } from '@/components/chat/ChatPrimitives';
import {
  ArrowLeft,
  ArrowUpRight,
  Download,
  FileText,
  Mail,
  MessageSquare,
  Phone,
  Search,
  ShieldAlert,
  Stethoscope,
  Users,
} from 'lucide-react';

interface PatientDocument {
  id: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  category: string;
  createdAt: string;
}

interface PatientCase {
  id: string;
  status: string;
  isUrgent: boolean;
  createdAt: string;
}

interface MedicationEntry {
  name?: string;
  dosage?: string;
  frequency?: string;
}

interface SurgeryEntry {
  name?: string;
  date?: string;
  notes?: string;
}

interface EmergencyContact {
  name?: string;
  relation?: string;
  phone?: string;
}

interface MedicalProfile {
  id: string;
  allergies: string[] | string | null;
  medications: MedicationEntry[] | string | null;
  surgeries: SurgeryEntry[] | string | null;
  chronicConditions: string[] | string | null;
  specialisationsRequired: string[] | string | null;
}

interface Patient {
  id: string;
  nationality: string;
  passportNo: string;
  dob: string;
  bloodGroup: string | null;
  medicalCondition: string | null;
  urgencyLevel: string;
  primaryLanguage: string | null;
  emergencyContact: EmergencyContact | null;
  user: {
    fullName: string;
    email: string;
    phone: string | null;
  };
  medicalProfile: MedicalProfile | null;
  cases: PatientCase[];
  documents: PatientDocument[];
}

type UrgencyFilter = 'ALL' | 'URGENT' | 'SEMI_URGENT' | 'ROUTINE';

function formatProfileItem(item: unknown): string {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const obj = item as Record<string, unknown>;
    const name = obj.name || obj.title || obj.condition || '';
    const extra = [obj.dosage, obj.frequency, obj.date, obj.notes]
      .filter((v) => typeof v === 'string' && v.trim())
      .join(' · ');
    if (name && extra) return `${String(name)} (${extra})`;
    if (name) return String(name);
    return JSON.stringify(item);
  }
  return String(item ?? '');
}

function parseJsonList(field: unknown): string[] {
  if (!field) return [];
  if (Array.isArray(field)) {
    return field.map(formatProfileItem).filter((v) => v.trim().length > 0);
  }
  if (typeof field === 'string') {
    try {
      const parsed: unknown = JSON.parse(field);
      return Array.isArray(parsed)
        ? parsed.map(formatProfileItem).filter((v) => v.trim().length > 0)
        : field.trim()
        ? [field.trim()]
        : [];
    } catch {
      return field.trim() ? [field.trim()] : [];
    }
  }
  return [];
}

function parseMedications(field: unknown): MedicationEntry[] {
  const toEntry = (item: unknown): MedicationEntry | null => {
    if (typeof item === 'string') {
      return item.trim() ? { name: item.trim() } : null;
    }
    if (item && typeof item === 'object') {
      return item as MedicationEntry;
    }
    return null;
  };
  if (!field) return [];
  if (Array.isArray(field)) {
    return field.map(toEntry).filter((entry): entry is MedicationEntry => entry !== null);
  }
  if (typeof field === 'string') {
    try {
      const parsed: unknown = JSON.parse(field);
      return Array.isArray(parsed)
        ? parsed.map(toEntry).filter((entry): entry is MedicationEntry => entry !== null)
        : [];
    } catch {
      return field.trim() ? [{ name: field.trim() }] : [];
    }
  }
  return [];
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function urgencyBadgeVariant(level: string): 'danger' | 'warning' | 'default' {
  if (level === 'URGENT') return 'danger';
  if (level === 'SEMI_URGENT') return 'warning';
  return 'default';
}

function urgencyDotColor(level: string): string {
  if (level === 'URGENT') return 'bg-danger-500';
  if (level === 'SEMI_URGENT') return 'bg-warning-500';
  return 'bg-surface-300';
}

export default function PatientsRoster() {
  const locale = useLocale();
  const t = useTranslations('portals.manager.patients');
  const tEnums = useTranslations('enums');
  const tCommonActions = useTranslations('common.actions');

  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState<UrgencyFilter>('ALL');

  const dossierScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadPatients() {
      try {
        const res = await fetch('/api/v1/manager/patients');
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        const list: Patient[] = Array.isArray(data.patients) ? data.patients : [];
        setPatients(list);
        if (typeof window !== 'undefined' && window.innerWidth >= 1024 && list.length > 0) {
          setSelectedId(list[0].id);
        }
      } catch (err) {
        console.error('Failed to load patients:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadPatients();
    return () => {
      cancelled = true;
    };
  }, []);

  // Always reset dossier scroll back to top when switching patients
  useEffect(() => {
    if (dossierScrollRef.current) {
      dossierScrollRef.current.scrollTop = 0;
    }
  }, [selectedId]);

  const urgencyCounts = useMemo(() => {
    const counts = { ALL: patients.length, URGENT: 0, SEMI_URGENT: 0, ROUTINE: 0 };
    for (const p of patients) {
      if (p.urgencyLevel === 'URGENT') counts.URGENT += 1;
      else if (p.urgencyLevel === 'SEMI_URGENT') counts.SEMI_URGENT += 1;
      else counts.ROUTINE += 1;
    }
    return counts;
  }, [patients]);

  const filteredPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return patients.filter((p) => {
      if (urgencyFilter !== 'ALL' && p.urgencyLevel !== urgencyFilter) return false;
      if (!q) return true;
      return (
        p.user.fullName.toLowerCase().includes(q) ||
        p.user.email.toLowerCase().includes(q) ||
        p.nationality.toLowerCase().includes(q) ||
        (p.primaryLanguage || '').toLowerCase().includes(q) ||
        (p.medicalCondition || '').toLowerCase().includes(q)
      );
    });
  }, [patients, searchQuery, urgencyFilter]);

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === selectedId) ?? null,
    [patients, selectedId]
  );

  const selectedAllergies = useMemo(
    () => parseJsonList(selectedPatient?.medicalProfile?.allergies),
    [selectedPatient]
  );
  const selectedConditions = useMemo(
    () => parseJsonList(selectedPatient?.medicalProfile?.chronicConditions),
    [selectedPatient]
  );
  const selectedMedications = useMemo(
    () => parseMedications(selectedPatient?.medicalProfile?.medications),
    [selectedPatient]
  );
  const selectedSurgeries = useMemo(
    () => parseJsonList(selectedPatient?.medicalProfile?.surgeries),
    [selectedPatient]
  );
  const selectedSpecialties = useMemo(
    () => parseJsonList(selectedPatient?.medicalProfile?.specialisationsRequired),
    [selectedPatient]
  );

  const latestCase = selectedPatient?.cases?.[0] ?? null;

  if (loading) {
    return <PageLoader label={t('loading')} />;
  }

  return (
    <div className="h-[calc(100dvh-7.25rem)] min-h-[540px] flex flex-col gap-3">
      {/* Compact Header Row — leaves maximum viewport room for the split-pane desk */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">
            {t('title')}
          </h1>
          <p className="text-xs sm:text-sm text-surface-500">{t('subtitle')}</p>
        </div>
        <span className="text-xs font-medium text-surface-500 tabular-nums shrink-0">
          {t('rosterCountLabel', { count: filteredPatients.length, total: patients.length })}
        </span>
      </div>

      {/* Unified Hairline Split-Pane Sheet (fits cleanly inside the viewport) */}
      <div className="flex-1 min-h-0 flex rounded-xl border border-surface-200 bg-white shadow-xs overflow-hidden">
        {/* Left Roster Pane */}
        <aside
          aria-label={t('title')}
          className={`w-full lg:w-[340px] xl:w-[368px] lg:shrink-0 border-e border-surface-200 flex-col bg-white ${
            selectedPatient ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Search & Balanced Filter Strip */}
          <div className="p-3.5 border-b border-surface-200 space-y-2.5 shrink-0">
            <div className="relative">
              <Search
                className="w-4 h-4 text-surface-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={t('searchAria')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full h-9 ps-9 pe-3 rounded-lg border border-surface-200 bg-surface-50/80 text-xs text-surface-900 placeholder:text-surface-400 caret-primary-600 focus:outline-none focus:bg-white focus:border-primary-600 focus:ring-2 focus:ring-primary-100 transition-all"
              />
            </div>

            <div
              role="group"
              aria-label={t('filterAria')}
              className="flex items-center gap-1 p-0.5 rounded-lg bg-surface-100"
            >
              {(['ALL', 'URGENT', 'SEMI_URGENT', 'ROUTINE'] as UrgencyFilter[]).map((key) => {
                const active = urgencyFilter === key;
                const label =
                  key === 'ALL' ? t('filterAllShort') : localizeEnumLabel(key, tEnums, 'label');
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setUrgencyFilter(key)}
                    className={`flex-1 min-w-0 min-h-8 px-1.5 rounded-md text-[11px] font-medium transition-all inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                      active
                        ? key === 'URGENT'
                          ? 'bg-danger-700 text-white shadow-2xs'
                          : 'bg-white text-surface-900 shadow-2xs'
                        : 'text-surface-600 hover:text-surface-900'
                    }`}
                  >
                    <span className="truncate">{label}</span>
                    <span
                      className={`text-[10px] tabular-nums shrink-0 ${
                        active
                          ? key === 'URGENT'
                            ? 'text-white/85'
                            : 'text-surface-500'
                          : 'text-surface-400'
                      }`}
                    >
                      {urgencyCounts[key]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quiet Scannable Patient List (single status line, no stacked pill soup) */}
          <div className="flex-1 overflow-y-auto divide-y divide-surface-100 chat-scrollbar">
            {filteredPatients.length === 0 ? (
              <div className="p-8 text-center text-xs text-surface-500 leading-relaxed">
                {patients.length === 0 ? t('emptyAssigned') : t('emptyFilter')}
              </div>
            ) : (
              filteredPatients.map((patient) => {
                const isSelected = selectedPatient?.id === patient.id;
                const primaryCase = patient.cases?.[0];
                const metaParts = [patient.nationality, patient.primaryLanguage].filter(Boolean);

                return (
                  <button
                    key={patient.id}
                    type="button"
                    aria-current={isSelected ? 'true' : undefined}
                    onClick={() => setSelectedId(patient.id)}
                    className={`w-full text-start px-3.5 py-3 flex items-center gap-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-primary-50/90' : 'bg-white hover:bg-surface-50'
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className={`w-9 h-9 rounded-full border font-semibold text-xs flex items-center justify-center shrink-0 select-none ${
                        isSelected
                          ? 'bg-primary-600 text-white border-primary-600'
                          : 'bg-surface-100 text-surface-700 border-surface-200'
                      }`}
                    >
                      {getInitials(patient.user.fullName)}
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`truncate text-sm leading-tight ${
                            isSelected
                              ? 'font-semibold text-primary-900'
                              : 'font-semibold text-surface-900'
                          }`}
                        >
                          {patient.user.fullName}
                        </p>
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${urgencyDotColor(
                            patient.urgencyLevel
                          )}`}
                          title={localizeEnumLabel(patient.urgencyLevel, tEnums, 'label')}
                          aria-label={localizeEnumLabel(patient.urgencyLevel, tEnums, 'label')}
                        />
                      </div>

                      <p className="text-xs text-surface-500 truncate">
                        {metaParts.join(' · ')}
                      </p>

                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-surface-500">
                        <span className="truncate font-medium text-surface-600">
                          {primaryCase
                            ? localizeEnumLabel(primaryCase.status, tEnums, 'status')
                            : t('noCareCases')}
                        </span>
                        {patient.documents.length > 0 && (
                          <span className="inline-flex items-center gap-1 tabular-nums shrink-0 text-surface-400">
                            <FileText className="w-3 h-3" aria-hidden="true" />
                            <span>{patient.documents.length}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Patient Dossier Pane — Single Clean White Sheet with Hairline Dividers */}
        <section
          aria-label={selectedPatient ? selectedPatient.user.fullName : t('dossierTitle')}
          className={`flex-1 min-w-0 flex-col bg-white ${
            selectedPatient ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {selectedPatient ? (
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              {/* Patient Header Bar (fixed, crisp hairline below) */}
              <header className="px-5 sm:px-6 py-3.5 border-b border-surface-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    aria-label={tCommonActions('back')}
                    className="lg:hidden inline-flex items-center justify-center w-10 h-10 -ms-1.5 rounded-lg border border-surface-200 bg-white hover:bg-surface-100 text-surface-700 shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
                  </button>

                  <div
                    aria-hidden="true"
                    className="w-11 h-11 rounded-full bg-primary-50 text-primary-800 border border-primary-200 font-bold text-sm flex items-center justify-center shrink-0"
                  >
                    {getInitials(selectedPatient.user.fullName)}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold tracking-[-0.015em] text-surface-900 truncate">
                        {selectedPatient.user.fullName}
                      </h2>
                      <Badge
                        variant={urgencyBadgeVariant(selectedPatient.urgencyLevel)}
                        size="sm"
                        dot
                      >
                        {localizeEnumLabel(selectedPatient.urgencyLevel, tEnums, 'label')}
                      </Badge>
                    </div>
                    <p className="text-xs text-surface-500 truncate mt-0.5 tabular-nums">
                      {[selectedPatient.nationality, selectedPatient.primaryLanguage]
                        .filter(Boolean)
                        .join(' · ')}
                      {selectedPatient.passportNo
                        ? ` · ${t('passportPrefix')} ${selectedPatient.passportNo}`
                        : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Link
                    href="/manager/chat"
                    className="inline-flex items-center justify-center gap-1.5 min-h-10 px-3.5 rounded-lg border border-surface-300 bg-white hover:bg-surface-50 text-xs font-semibold text-surface-700 transition-colors"
                  >
                    <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('messagePatientBtn')}</span>
                  </Link>
                  {latestCase && (
                    <Link
                      href={`/manager/cases/${latestCase.id}`}
                      className="inline-flex items-center justify-center gap-1.5 min-h-10 px-3.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold transition-colors"
                    >
                      <span>{t('openLatestCaseBtn')}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </header>

              {/* Flush-Aligned Single-Sheet Scrollable Dossier */}
              <div
                ref={dossierScrollRef}
                className="flex-1 overflow-y-auto divide-y divide-surface-200 chat-scrollbar"
              >
                {/* Section 1: Vitals & Direct Contact Strip (full width, flush) */}
                <div className="grid grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-surface-100 bg-surface-50/60">
                  <div className="px-5 sm:px-6 py-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500">
                      {t('dobLabel')}
                    </p>
                    <p className="text-sm font-semibold text-surface-900 mt-0.5 tabular-nums">
                      {formatLocalizedDate(selectedPatient.dob, locale, 'short')}
                    </p>
                  </div>
                  <div className="px-5 sm:px-6 py-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500">
                      {t('bloodGroupLabel')}
                    </p>
                    <p className="text-sm font-semibold text-surface-900 mt-0.5">
                      {selectedPatient.bloodGroup || '—'}
                    </p>
                  </div>
                  <div className="px-5 sm:px-6 py-3.5 min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500">
                      {t('phoneColumnLabel')}
                    </p>
                    {selectedPatient.user.phone ? (
                      <a
                        href={`tel:${selectedPatient.user.phone}`}
                        className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-medium text-primary-700 hover:underline tabular-nums truncate max-w-full"
                      >
                        <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{selectedPatient.user.phone}</span>
                      </a>
                    ) : (
                      <p className="text-sm text-surface-500 mt-0.5">—</p>
                    )}
                  </div>
                  <div className="px-5 sm:px-6 py-3.5 min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500">
                      {t('emailColumnLabel')}
                    </p>
                    <a
                      href={`mailto:${selectedPatient.user.email}`}
                      className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-medium text-primary-700 hover:underline truncate max-w-full"
                    >
                      <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{selectedPatient.user.email}</span>
                    </a>
                  </div>
                </div>

                {/* Section 2: Medical Profile (no nested card border!) */}
                <div className="px-5 sm:px-6 py-5 space-y-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Stethoscope className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-surface-900">{t('dossierTitle')}</h3>
                    </div>
                    <span className="text-[11px] font-medium text-surface-400">
                      {t('readOnlyNotice')}
                    </span>
                  </div>

                  {selectedPatient.medicalCondition && (
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('primaryConditionLabel')}
                      </p>
                      <p className="text-sm text-surface-900 leading-relaxed max-w-3xl">
                        {selectedPatient.medicalCondition}
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('allergiesLabel')}
                      </p>
                      {selectedAllergies.length === 0 ? (
                        <p className="text-xs text-surface-500">{t('noneDeclared')}</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {selectedAllergies.map((item) => (
                            <Badge key={item} variant="danger" size="sm">
                              {item}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('chronicConditionsLabel')}
                      </p>
                      {selectedConditions.length === 0 ? (
                        <p className="text-xs text-surface-500">{t('noneDeclared')}</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {selectedConditions.map((item) => (
                            <Badge key={item} variant="warning" size="sm">
                              {item}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-surface-100">
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('medicationsLabel')}
                      </p>
                      {selectedMedications.length === 0 ? (
                        <p className="text-xs text-surface-500">{t('noneListed')}</p>
                      ) : (
                        <ul className="divide-y divide-surface-100">
                          {selectedMedications.map((med, idx) => (
                            <li
                              key={idx}
                              className="py-1.5 flex items-baseline justify-between gap-4 text-xs"
                            >
                              <span className="font-medium text-surface-900">
                                {med.name || formatProfileItem(med)}
                              </span>
                              {(med.dosage || med.frequency) && (
                                <span className="text-surface-500 tabular-nums shrink-0">
                                  {[med.dosage, med.frequency].filter(Boolean).join(' · ')}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {(selectedSurgeries.length > 0 || selectedSpecialties.length > 0) && (
                      <div className="space-y-4">
                        {selectedSurgeries.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500">
                              {t('surgeriesLabel')}
                            </p>
                            <ul className="space-y-1 text-xs text-surface-800">
                              {selectedSurgeries.map((item) => (
                                <li key={item}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {selectedSpecialties.length > 0 && (
                          <div className="space-y-2">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500">
                              {t('specialtiesLabel')}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {selectedSpecialties.map((item) => (
                                <Badge key={item} variant="info" size="sm">
                                  {item}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Section 3: Emergency Contact (clean horizontal row) */}
                <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <ShieldAlert className="w-4 h-4 text-surface-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-surface-500">
                        {t('emergencyContactTitle')}
                      </p>
                      {selectedPatient.emergencyContact ? (
                        <p className="text-sm font-semibold text-surface-900 mt-0.5">
                          {selectedPatient.emergencyContact.name || '—'}
                          <span className="font-normal text-xs text-surface-500 ms-2">
                            ({t('relationPrefix')}{' '}
                            {selectedPatient.emergencyContact.relation || '—'})
                          </span>
                        </p>
                      ) : (
                        <p className="text-xs text-surface-500 mt-0.5">
                          {t('noEmergencyContact')}
                        </p>
                      )}
                    </div>
                  </div>
                  {selectedPatient.emergencyContact?.phone && (
                    <a
                      href={`tel:${selectedPatient.emergencyContact.phone}`}
                      className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg border border-surface-200 bg-surface-50 hover:bg-primary-50 hover:border-primary-200 text-xs font-semibold text-primary-700 tabular-nums transition-colors shrink-0"
                    >
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{selectedPatient.emergencyContact.phone}</span>
                    </a>
                  )}
                </div>

                {/* Section 4: Care Cases & Documents (2-column hairline split, zero outer sub-cards) */}
                <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-surface-200">
                  <div className="px-5 sm:px-6 py-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-surface-900">
                        {t('careCasesTitle')}
                      </h3>
                      <span className="text-xs font-medium text-surface-400 tabular-nums">
                        {selectedPatient.cases.length}
                      </span>
                    </div>
                    {selectedPatient.cases.length === 0 ? (
                      <p className="text-xs text-surface-500 py-2">{t('noCareCases')}</p>
                    ) : (
                      <div className="divide-y divide-surface-100">
                        {selectedPatient.cases.map((c) => (
                          <Link
                            key={c.id}
                            href={`/manager/cases/${c.id}`}
                            className="py-2.5 flex items-center justify-between gap-2 hover:bg-surface-50/70 -mx-2 px-2 rounded-md transition-colors"
                          >
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <CaseStatusBadge status={c.status} />
                              {c.isUrgent && (
                                <Badge variant="danger" size="sm" dot>
                                  {localizeEnumLabel('URGENT', tEnums, 'label')}
                                </Badge>
                              )}
                              <span className="text-[11px] text-surface-500 tabular-nums">
                                {formatLocalizedDate(c.createdAt, locale, 'short')}
                              </span>
                            </div>
                            <span className="text-xs font-medium text-primary-700 shrink-0">
                              {t('openCaseBtn')}
                            </span>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="px-5 sm:px-6 py-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-surface-900">
                        {t('documentVaultTitle')}
                      </h3>
                      <span className="text-xs font-medium text-surface-400 tabular-nums">
                        {selectedPatient.documents.length}
                      </span>
                    </div>
                    {selectedPatient.documents.length === 0 ? (
                      <p className="text-xs text-surface-500 py-2">{t('noDocuments')}</p>
                    ) : (
                      <div className="divide-y divide-surface-100">
                        {selectedPatient.documents.map((doc) => (
                          <div
                            key={doc.id}
                            className="py-2 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <FileText
                                className="w-4 h-4 text-surface-400 shrink-0"
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-surface-900 truncate">
                                  {doc.fileName}
                                </p>
                                <p className="text-[11px] text-surface-500 tabular-nums">
                                  {[
                                    localizeEnumLabel(doc.category, tEnums, 'label'),
                                    formatFileSize(doc.fileSize),
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              </div>
                            </div>
                            <a
                              href={doc.fileUrl}
                              download
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 min-h-9 px-2.5 rounded-md text-xs font-medium text-primary-700 hover:bg-primary-50 shrink-0 transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('downloadBtn')}</span>
                            </a>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <EmptyState
              className="h-full"
              icon={<Users className="w-6 h-6" aria-hidden="true" />}
              title={t('noSelectedTitle')}
              description={t('noSelectedSubtitle')}
            />
          )}
        </section>
      </div>
    </div>
  );
}
