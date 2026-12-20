'use client';

/**
 * Afzal Healthcare — Manager Patient Cohort Dashboard
 * Cohort roster list and full medical dossier details viewer.
 */

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { CaseStatusBadge } from '@/components/ui/Badge';
import { formatLocalizedDate, localizeEnumLabel } from '@/lib/i18n/format';
import { Search } from 'lucide-react';

interface Document {
  id: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  category: string;
  createdAt: string;
}

interface Case {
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
  cases: Case[];
  documents: Document[];
}

export default function PatientsRoster() {
  const locale = useLocale();
  const t = useTranslations('portals.manager.patients');
  const tEnums = useTranslations('enums');
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState<'ALL' | 'URGENT' | 'SEMI_URGENT' | 'ROUTINE'>('ALL');

  useEffect(() => {
    async function loadPatients() {
      try {
        const res = await fetch('/api/v1/manager/patients');
        if (res.ok) {
          const data = await res.json();
          setPatients(data.patients);
        }
      } catch (err) {
        console.error('Failed to load patients:', err);
      } finally {
        setLoading(false);
      }
    }
    loadPatients();
  }, []);

  const formatProfileItem = (item: unknown): string => {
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
  };

  const formatJSONList = (field: unknown): string[] => {
    if (!field) return [];
    if (Array.isArray(field)) {
      return field.map(formatProfileItem).filter((v) => v.trim().length > 0);
    }
    try {
      if (typeof field === 'string') {
        const parsed: unknown = JSON.parse(field);
        return Array.isArray(parsed)
          ? parsed.map(formatProfileItem).filter((v) => v.trim().length > 0)
          : [];
      }
    } catch {
      // ignore
    }
    return [];
  };

  const formatJSONMedications = (field: unknown): MedicationEntry[] => {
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
    try {
      if (typeof field === 'string') {
        const parsed: unknown = JSON.parse(field);
        return Array.isArray(parsed)
          ? parsed.map(toEntry).filter((entry): entry is MedicationEntry => entry !== null)
          : [];
      }
    } catch {
      // ignore
    }
    return [];
  };

  const filteredPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return patients.filter((p) => {
      if (urgencyFilter !== 'ALL' && p.urgencyLevel !== urgencyFilter) return false;
      if (!q) return true;
      return (
        p.user.fullName.toLowerCase().includes(q) ||
        p.user.email.toLowerCase().includes(q) ||
        p.nationality.toLowerCase().includes(q) ||
        (p.primaryLanguage || '').toLowerCase().includes(q)
      );
    });
  }, [patients, searchQuery, urgencyFilter]);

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
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">{t('title')}</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">
            {t('subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-64">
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
              className="w-full min-h-11 ps-9 pe-3 py-2 rounded-md border border-surface-400 bg-white text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>
          <Select
            ariaLabel={t('filterAria')}
            value={urgencyFilter}
            onChange={(val) => setUrgencyFilter(val as 'ALL' | 'URGENT' | 'SEMI_URGENT' | 'ROUTINE')}
            className="w-full sm:w-52 shrink-0"
            options={[
              { value: 'ALL', label: t('allUrgencies') },
              { value: 'URGENT', label: localizeEnumLabel('URGENT', tEnums, 'label') },
              { value: 'SEMI_URGENT', label: localizeEnumLabel('SEMI_URGENT', tEnums, 'label') },
              { value: 'ROUTINE', label: localizeEnumLabel('ROUTINE', tEnums, 'label') },
            ]}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Patients Table List */}
        <div className="xl:col-span-2">
          <Card padding="none" className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow hover={false}>
                  <TableHead className="px-5">{t('colName')}</TableHead>
                  <TableHead className="px-5">{t('colNationality')}</TableHead>
                  <TableHead className="px-5">{t('colLanguage')}</TableHead>
                  <TableHead className="px-5">{t('colUrgency')}</TableHead>
                  <TableHead align="center" className="px-5">{t('colActions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredPatients.length === 0 ? (
                  <TableRow hover={false}>
                    <TableCell colSpan={5} align="center" className="px-5 py-10 text-xs text-surface-500">
                      {patients.length === 0 ? t('emptyAssigned') : t('emptyFilter')}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredPatients.map((patient) => (
                    <TableRow
                      key={patient.id}
                      className={selectedPatient?.id === patient.id ? 'bg-primary-50/40' : ''}
                    >
                      <TableCell className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() => setSelectedPatient(patient)}
                          className="text-start group"
                        >
                          <p className="text-sm font-semibold text-surface-900 group-hover:text-primary-700 transition-colors">
                            {patient.user.fullName}
                          </p>
                          <p className="text-xs text-surface-500">{patient.user.email}</p>
                        </button>
                      </TableCell>
                      <TableCell className="px-5 py-3.5 text-surface-700 font-medium">{patient.nationality}</TableCell>
                      <TableCell className="px-5 py-3.5 text-surface-600">{patient.primaryLanguage || '—'}</TableCell>
                      <TableCell className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border ${
                            patient.urgencyLevel === 'URGENT'
                              ? 'bg-danger-50 text-danger-800 border-danger-200'
                              : patient.urgencyLevel === 'SEMI_URGENT'
                              ? 'bg-warning-50 text-warning-800 border-warning-200'
                              : 'bg-primary-50 text-primary-700 border-primary-200'
                          }`}
                        >
                          {localizeEnumLabel(patient.urgencyLevel, tEnums, 'label')}
                        </span>
                      </TableCell>
                      <TableCell align="center" className="px-5 py-3.5">
                        <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedPatient(patient)}>
                          {t('viewDossierBtn')}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </div>

        {/* Patient Detail Profile Panel */}
        <div className="xl:col-span-1">
          {selectedPatient ? (
            <Card className="p-5 space-y-5 sticky top-6">
              {/* Profile Header */}
              <div className="flex items-center gap-3 pb-4 border-b border-surface-200">
                <div className="w-10 h-10 rounded-full bg-surface-100 text-surface-700 border border-surface-200 flex items-center justify-center font-semibold text-sm shrink-0">
                  {selectedPatient.user.fullName.charAt(0)}
                </div>
                <div className="min-w-0">
                  <h2 className="font-semibold text-surface-900 text-sm sm:text-base leading-tight truncate">
                    {selectedPatient.user.fullName}
                  </h2>
                  <p className="text-xs text-surface-500 truncate">{selectedPatient.user.email}</p>
                  {selectedPatient.user.phone && (
                    <p className="text-xs text-surface-500 tabular-nums">{selectedPatient.user.phone}</p>
                  )}
                </div>
              </div>

              {/* Personal details */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-surface-900">{t('travelVitalTitle')}</h3>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-surface-50 p-3 rounded-md border border-surface-200">
                    <p className="text-surface-500 font-medium">{t('dobLabel')}</p>
                    <p className="font-semibold text-surface-900 mt-0.5 tabular-nums">
                      {formatLocalizedDate(selectedPatient.dob, locale, 'short')}
                    </p>
                  </div>
                  <div className="bg-surface-50 p-3 rounded-md border border-surface-200">
                    <p className="text-surface-500 font-medium">{t('bloodGroupLabel')}</p>
                    <p className="font-semibold text-surface-900 mt-0.5">{selectedPatient.bloodGroup || '—'}</p>
                  </div>
                </div>
              </div>

              {/* Emergency Contact */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-surface-900">{t('emergencyContactTitle')}</h3>
                {selectedPatient.emergencyContact ? (
                  <div className="p-3 bg-surface-50 rounded-md border border-surface-200 text-xs space-y-1">
                    <p className="font-semibold text-surface-900">
                      {selectedPatient.emergencyContact.name || '—'}
                    </p>
                    <p className="text-surface-600">
                      {t('relationPrefix')} {selectedPatient.emergencyContact.relation || '—'}
                    </p>
                    <p className="text-surface-600 font-mono tabular-nums">
                      {t('phonePrefix')} {selectedPatient.emergencyContact.phone || '—'}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-surface-500">{t('noEmergencyContact')}</p>
                )}
              </div>

              {/* Medical Profile Chips */}
              <div className="space-y-3.5 pt-4 border-t border-surface-200">
                <h3 className="text-xs font-semibold text-surface-900">{t('dossierTitle')}</h3>

                {/* Allergies */}
                <div className="space-y-1">
                  <p className="text-xs font-medium text-surface-600">{t('allergiesLabel')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {formatJSONList(selectedPatient.medicalProfile?.allergies).length === 0 ? (
                      <span className="text-xs text-surface-500">{t('noneDeclared')}</span>
                    ) : (
                      formatJSONList(selectedPatient.medicalProfile?.allergies).map((item) => (
                        <span key={item} className="bg-danger-50 text-danger-800 border border-danger-200 text-xs px-2 py-0.5 rounded font-medium">
                          {item}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                {/* Chronic conditions */}
                <div className="space-y-1">
                  <p className="text-xs font-medium text-surface-600">{t('chronicConditionsLabel')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {formatJSONList(selectedPatient.medicalProfile?.chronicConditions).length === 0 ? (
                      <span className="text-xs text-surface-500">{t('noneDeclared')}</span>
                    ) : (
                      formatJSONList(selectedPatient.medicalProfile?.chronicConditions).map((item) => (
                        <span key={item} className="bg-warning-50 text-warning-800 border border-warning-200 text-xs px-2 py-0.5 rounded font-medium">
                          {item}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                {/* Active medications */}
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-surface-600">{t('medicationsLabel')}</p>
                  {formatJSONMedications(selectedPatient.medicalProfile?.medications).length === 0 ? (
                    <p className="text-xs text-surface-500">{t('noneListed')}</p>
                  ) : (
                    <div className="space-y-1.5">
                      {formatJSONMedications(selectedPatient.medicalProfile?.medications).map((med, idx) => (
                        <div key={idx} className="bg-surface-50 p-2.5 rounded-md border border-surface-200 text-xs flex justify-between gap-2">
                          <span className="font-medium text-surface-800">{med.name || formatProfileItem(med)}</span>
                          {(med.dosage || med.frequency) && (
                            <span className="text-surface-500">
                              {[med.dosage, med.frequency ? `(${med.frequency})` : ''].filter(Boolean).join(' ')}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Linked Cases */}
              <div className="space-y-2 pt-4 border-t border-surface-200">
                <h3 className="text-xs font-semibold text-surface-900">{t('careCasesTitle')}</h3>
                {selectedPatient.cases.length === 0 ? (
                  <p className="text-xs text-surface-500">{t('noCareCases')}</p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedPatient.cases.map((c) => (
                      <Link
                        key={c.id}
                        href={`/manager/cases/${c.id}`}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-md bg-surface-50 hover:bg-surface-100 border border-surface-200 transition-colors"
                      >
                        <CaseStatusBadge status={c.status} />
                        <span className="text-xs font-medium text-primary-700 shrink-0">
                          {t('openCaseBtn')}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              {/* Document vault */}
              <div className="space-y-2 pt-4 border-t border-surface-200">
                <h3 className="text-xs font-semibold text-surface-900">{t('documentVaultTitle')}</h3>
                {selectedPatient.documents.length === 0 ? (
                  <p className="text-xs text-surface-500">{t('noDocuments')}</p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedPatient.documents.map((doc) => (
                      <div key={doc.id} className="flex items-center justify-between p-2.5 bg-surface-50 border border-surface-200 rounded-md text-xs">
                        <div className="min-w-0 flex-1 me-2">
                          <p className="font-medium text-surface-800 truncate">{doc.fileName}</p>
                          <p className="text-xs text-surface-500">
                            {localizeEnumLabel(doc.category, tEnums, 'label')}
                          </p>
                        </div>
                        <a
                          href={doc.fileUrl}
                          download
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-11 inline-flex items-center px-2 text-primary-700 hover:text-primary-800 font-medium shrink-0"
                        >
                          {t('downloadBtn')}
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          ) : (
            <Card className="bg-surface-50 border border-dashed border-surface-400 text-center py-16 px-6 shadow-none sticky top-6">
              <svg className="w-9 h-9 text-surface-500 mx-auto mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 9h3.75M15 12h3.75M15 15h3.75M4.5 19.5h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5zm6-10.125a1.875 1.875 0 11-3.75 0 1.875 1.875 0 013.75 0zm1.294 6.336a6.721 6.721 0 01-3.17.789 6.721 6.721 0 01-3.168-.789 3.376 3.376 0 016.338 0z" />
              </svg>
              <h2 className="text-sm font-semibold text-surface-700 mb-1">{t('noSelectedTitle')}</h2>
              <p className="text-xs text-surface-500 max-w-xs mx-auto">
                {t('noSelectedSubtitle')}
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
