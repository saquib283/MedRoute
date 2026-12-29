'use client';

/**
 * Afzal Healthcare — Patient Medical Profile
 * Clean architectural 8px/6px tabbed clinical record aligned to the shared portal grid.
 */

import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { toast } from '@/components/ui/Toast';
import { Select, SelectOption } from '@/components/ui/Select';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { DatePicker } from '@/components/ui/DatePicker';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { COMMON_LANGUAGES } from '@/lib/constants';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { isPassportValidForMedicalVisa } from '@/lib/validation/booking-helpers';
import {
  User,
  PhoneCall,
  AlertTriangle,
  Pill,
  Stethoscope,
  ShieldCheck,
  CheckCircle2,
  Heart,
  Bone,
  Activity,
  Brain,
  Eye,
  Sparkles,
  Baby,
  Dna,
  Scissors,
  Plus,
  Trash2,
  X,
  Lock,
  Globe,
  Smile,
  MessageSquare,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

interface Medication {
  name: string;
  dosage: string;
  frequency: string;
}

interface Surgery {
  name: string;
  date: string;
  notes: string;
}

const SPECIALISATION_OPTIONS = [
  { name: 'Cardiology', icon: Heart },
  { name: 'Orthopaedics', icon: Bone },
  { name: 'Oncology', icon: Activity },
  { name: 'Neurology', icon: Brain },
  { name: 'Ophthalmology', icon: Eye },
  { name: 'Cosmetic Surgery', icon: Sparkles },
  { name: 'Dental', icon: Smile },
  { name: 'Fertility', icon: Baby },
  { name: 'Gastroenterology', icon: Stethoscope },
  { name: 'Urology', icon: Dna },
  { name: 'Nephrology', icon: Activity },
  { name: 'Pulmonology', icon: Activity },
  { name: 'Dermatology', icon: Sparkles },
  { name: 'ENT', icon: Stethoscope },
  { name: 'General Surgery', icon: Scissors },
];

const BLOOD_GROUP_CODES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

const SECTION_CONFIGS = [
  { id: 'demographics', icon: User },
  { id: 'emergency', icon: PhoneCall },
  { id: 'conditions', icon: AlertTriangle },
  { id: 'medications', icon: Pill },
  { id: 'specialties', icon: Stethoscope },
] as const;

function createProfileSnapshot(fields: {
  bloodGroup: string;
  primaryLanguage: string;
  passportExpiry: string;
  emergencyName: string;
  emergencyCountryCode: string;
  emergencyPhone: string;
  emergencyRelation: string;
  allergies: string[];
  conditions: string[];
  medications: Medication[];
  surgeries: Surgery[];
  selectedSpecs: string[];
}): string {
  return JSON.stringify({
    bloodGroup: fields.bloodGroup,
    primaryLanguage: fields.primaryLanguage.trim(),
    passportExpiry: fields.passportExpiry,
    emergencyName: fields.emergencyName.trim(),
    emergencyCountryCode: fields.emergencyCountryCode,
    emergencyPhone: fields.emergencyPhone.trim(),
    emergencyRelation: fields.emergencyRelation.trim(),
    allergies: fields.allergies,
    conditions: fields.conditions,
    medications: fields.medications,
    surgeries: fields.surgeries,
    selectedSpecs: fields.selectedSpecs,
  });
}

export default function PatientProfilePage() {
  const locale = useLocale();
  const t = useTranslations('patient.profile');
  const tCommon = useTranslations('common');
  const tErrors = useTranslations('errors');

  const sections = useMemo(
    () =>
      SECTION_CONFIGS.map((sec) => ({
        ...sec,
        label: t(`sections.${sec.id}`),
      })),
    [t]
  );

  const bloodGroupOptions: SelectOption[] = useMemo(
    () => [
      { value: '', label: t('bloodGroupPlaceholder') },
      ...BLOOD_GROUP_CODES.map((code) => ({
        value: code,
        label: t(`bloodGroups.${code}`),
      })),
    ],
    [t]
  );

  const [activeTab, setActiveTab] = useState('demographics');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const tablistRef = useRef<HTMLDivElement>(null);
  const tabButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [nationality, setNationality] = useState('');
  const [dob, setDob] = useState('');
  const [passportExpiry, setPassportExpiry] = useState('');

  const [bloodGroup, setBloodGroup] = useState('');
  const [primaryLanguage, setPrimaryLanguage] = useState('');

  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyCountryCode, setEmergencyCountryCode] = useState('+971');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [emergencyRelation, setEmergencyRelation] = useState('');

  const [allergies, setAllergies] = useState<string[]>([]);
  const [allergyInput, setAllergyInput] = useState('');

  const [conditions, setConditions] = useState<string[]>([]);
  const [conditionInput, setConditionInput] = useState('');

  const [medications, setMedications] = useState<Medication[]>([]);
  const [medName, setMedName] = useState('');
  const [medDosage, setMedDosage] = useState('');
  const [medFreq, setMedFreq] = useState('');
  const [isAddingMed, setIsAddingMed] = useState(false);

  const [surgeries, setSurgeries] = useState<Surgery[]>([]);
  const [surgName, setSurgName] = useState('');
  const [surgDate, setSurgDate] = useState('');
  const [surgNotes, setSurgNotes] = useState('');
  const [isAddingSurg, setIsAddingSurg] = useState(false);

  const [selectedSpecs, setSelectedSpecs] = useState<string[]>([]);
  const [noKnownConditionsConfirmed, setNoKnownConditionsConfirmed] = useState(false);
  const [noKnownMedsConfirmed, setNoKnownMedsConfirmed] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [pendingDeleteRecord, setPendingDeleteRecord] = useState<{
    category: 'Allergy' | 'Condition' | 'Medication' | 'Surgery';
    index: number;
    itemName: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const res = await fetch('/api/v1/patient/profile');
        const data = await res.json();
        if (cancelled) return;

        if (res.ok && data.success && data.data?.patient) {
          const pat = data.data.patient;
          const loadedPassportExpiry = pat.passportExpiry
            ? new Date(pat.passportExpiry).toISOString().split('T')[0]
            : '';
          const loadedBloodGroup = pat.bloodGroup || '';
          const loadedPrimaryLang = pat.primaryLanguage || '';
          const loadedEmergName = pat.emergencyContact?.name || '';
          const loadedEmergCode = pat.emergencyContact?.countryCode || '+971';
          const loadedEmergPhone = pat.emergencyContact?.phone || '';
          const loadedEmergRel = pat.emergencyContact?.relation || '';
          const loadedAllergies = Array.isArray(pat.medicalProfile?.allergies)
            ? pat.medicalProfile.allergies
            : [];
          const loadedConditions = Array.isArray(pat.medicalProfile?.chronicConditions)
            ? pat.medicalProfile.chronicConditions
            : [];
          const loadedMeds = Array.isArray(pat.medicalProfile?.medications)
            ? pat.medicalProfile.medications
            : [];
          const loadedSurgeries = Array.isArray(pat.medicalProfile?.surgeries)
            ? pat.medicalProfile.surgeries
            : [];
          const loadedSpecs = Array.isArray(pat.medicalProfile?.specialisationsRequired)
            ? pat.medicalProfile.specialisationsRequired
            : [];

          setFullName(pat.user.fullName || '');
          setEmail(pat.user.email || '');
          setPhone(pat.user.phone || '');
          setNationality(pat.nationality || '');
          setDob(pat.dob ? new Date(pat.dob).toISOString().split('T')[0] : '');
          setPassportExpiry(loadedPassportExpiry);

          setBloodGroup(loadedBloodGroup);
          setPrimaryLanguage(loadedPrimaryLang);

          if (pat.emergencyContact) {
            setEmergencyName(loadedEmergName);
            setEmergencyCountryCode(loadedEmergCode);
            setEmergencyPhone(loadedEmergPhone);
            setEmergencyRelation(loadedEmergRel);
          }

          if (pat.medicalProfile) {
            setAllergies(loadedAllergies);
            setConditions(loadedConditions);
            setMedications(loadedMeds);
            setSurgeries(loadedSurgeries);
            setSelectedSpecs(loadedSpecs);
          }

          setSavedSnapshot(
            createProfileSnapshot({
              bloodGroup: loadedBloodGroup,
              primaryLanguage: loadedPrimaryLang,
              passportExpiry: loadedPassportExpiry,
              emergencyName: loadedEmergName,
              emergencyCountryCode: loadedEmergCode,
              emergencyPhone: loadedEmergPhone,
              emergencyRelation: loadedEmergRel,
              allergies: loadedAllergies,
              conditions: loadedConditions,
              medications: loadedMeds,
              surgeries: loadedSurgeries,
              selectedSpecs: loadedSpecs,
            })
          );
        } else {
          setLoadError(data?.error?.message || '__LOAD_FAILED__');
        }
      } catch (err) {
        console.error('Failed to load profile details', err);
        if (!cancelled) {
          setLoadError('__LOAD_NET__');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [reloadTick]);

  useEffect(() => {
    const scroller = tablistRef.current;
    if (!scroller) return;
    if (typeof CSS !== 'undefined' && CSS.supports('animation-timeline', 'scroll()')) {
      return;
    }

    const first = scroller.firstElementChild;
    const last = scroller.lastElementChild;
    if (!first || !last) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, intersectionRatio } of entries) {
          scroller.classList.toggle(
            target === first ? 'more-start' : 'more-end',
            intersectionRatio < 1
          );
        }
      },
      { root: scroller, threshold: 1, rootMargin: '1px' }
    );

    observer.observe(first);
    observer.observe(last);
    return () => observer.disconnect();
  }, [isLoading]);

  const selectTab = (tabId: string, focusButton = false) => {
    setActiveTab(tabId);
    const btn = tabButtonRefs.current[tabId];
    if (btn) {
      if (focusButton) btn.focus();
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIdx = sections.findIndex((s) => s.id === activeTab);
    if (currentIdx < 0) return;

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = sections[(currentIdx + 1) % sections.length];
      selectTab(next.id, true);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = sections[(currentIdx - 1 + sections.length) % sections.length];
      selectTab(prev.id, true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectTab(sections[0].id, true);
    } else if (e.key === 'End') {
      e.preventDefault();
      selectTab(sections[sections.length - 1].id, true);
    }
  };

  const completionPercentage = useMemo(() => {
    let score = 0;
    if (fullName) score += 15;
    if (bloodGroup) score += 15;
    if (primaryLanguage) score += 15;
    if (emergencyName && emergencyPhone) score += 15;
    if (allergies.length > 0 || conditions.length > 0 || noKnownConditionsConfirmed) score += 15;
    if (medications.length > 0 || surgeries.length > 0 || noKnownMedsConfirmed) score += 15;
    if (selectedSpecs.length > 0) score += 10;
    return Math.min(100, score);
  }, [
    fullName,
    bloodGroup,
    primaryLanguage,
    emergencyName,
    emergencyPhone,
    allergies,
    conditions,
    medications,
    surgeries,
    selectedSpecs,
    noKnownConditionsConfirmed,
    noKnownMedsConfirmed,
  ]);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        bloodGroup,
        primaryLanguage: primaryLanguage.trim(),
        passportExpiry,
        emergencyName: emergencyName.trim(),
        emergencyCountryCode,
        emergencyPhone: emergencyPhone.trim(),
        emergencyRelation: emergencyRelation.trim(),
        allergies,
        conditions,
        medications,
        surgeries,
        selectedSpecs,
      }),
    [
      bloodGroup,
      primaryLanguage,
      passportExpiry,
      emergencyName,
      emergencyCountryCode,
      emergencyPhone,
      emergencyRelation,
      allergies,
      conditions,
      medications,
      surgeries,
      selectedSpecs,
    ]
  );

  const hasUnsavedChanges = savedSnapshot !== null && currentSnapshot !== savedSnapshot;

  useUnsavedChangesGuard(
    hasUnsavedChanges && !isSaving,
    t('unsavedWarning')
  );

  const languageOptions: SelectOption[] = useMemo(() => {
    const emptyOption: SelectOption = {
      value: '',
      label: t('preferredCareLanguagePlaceholder'),
    };
    const base = COMMON_LANGUAGES.map((lang) => ({ value: lang, label: lang }));
    if (primaryLanguage && !COMMON_LANGUAGES.includes(primaryLanguage as (typeof COMMON_LANGUAGES)[number])) {
      return [emptyOption, { value: primaryLanguage, label: primaryLanguage }, ...base];
    }
    return [emptyOption, ...base];
  }, [primaryLanguage, t]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSuccessMsg('');
    setErrorMsg('');

    try {
      const hasEmergencyContact =
        Boolean(emergencyName.trim()) ||
        Boolean(emergencyPhone.trim()) ||
        Boolean(emergencyRelation.trim());

      const res = await fetch('/api/v1/patient/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bloodGroup: bloodGroup || null,
          primaryLanguage: primaryLanguage.trim() || null,
          passportExpiry: passportExpiry.trim() ? passportExpiry.trim() : null,
          emergencyContact: hasEmergencyContact
            ? {
                name: emergencyName.trim(),
                countryCode: emergencyCountryCode,
                phone: emergencyPhone.trim(),
                relation: emergencyRelation.trim(),
              }
            : null,
          allergies,
          medications,
          surgeries,
          chronicConditions: conditions,
          specialisationsRequired: selectedSpecs,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setSavedSnapshot(currentSnapshot);
        setSuccessMsg(t('saveSuccess'));
        toast.success(t('saveSuccess'), t('saveSuccessTitle'));
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        const errMsg = translateApiError(data.error, tErrors, t('saveFailedFallback'));
        setErrorMsg(errMsg);
        toast.error(errMsg, t('saveErrorTitle'));
      }
    } catch {
      const netMsg = t('saveNetworkError');
      setErrorMsg(netMsg);
      toast.error(netMsg, t('connectionErrorTitle'));
    } finally {
      setIsSaving(false);
    }
  };

  const addAllergy = () => {
    if (allergyInput.trim() && !allergies.includes(allergyInput.trim())) {
      setAllergies([...allergies, allergyInput.trim()]);
      setAllergyInput('');
    }
  };
  const removeAllergy = (index: number) => {
    const itemName = allergies[index];
    if (!itemName) return;
    setPendingDeleteRecord({ category: 'Allergy', index, itemName });
  };

  const addCondition = () => {
    if (conditionInput.trim() && !conditions.includes(conditionInput.trim())) {
      setConditions([...conditions, conditionInput.trim()]);
      setConditionInput('');
    }
  };
  const removeCondition = (index: number) => {
    const itemName = conditions[index];
    if (!itemName) return;
    setPendingDeleteRecord({ category: 'Condition', index, itemName });
  };

  const addMedication = () => {
    if (medName.trim()) {
      setMedications([
        ...medications,
        { name: medName.trim(), dosage: medDosage.trim(), frequency: medFreq.trim() },
      ]);
      setMedName('');
      setMedDosage('');
      setMedFreq('');
      setIsAddingMed(false);
    }
  };
  const removeMedication = (index: number) => {
    const med = medications[index];
    if (!med) return;
    setPendingDeleteRecord({
      category: 'Medication',
      index,
      itemName: med.dosage ? `${med.name} (${med.dosage})` : med.name,
    });
  };

  const addSurgery = () => {
    if (surgName.trim()) {
      setSurgeries([
        ...surgeries,
        { name: surgName.trim(), date: surgDate, notes: surgNotes.trim() },
      ]);
      setSurgName('');
      setSurgDate('');
      setSurgNotes('');
      setIsAddingSurg(false);
    }
  };
  const removeSurgery = (index: number) => {
    const surg = surgeries[index];
    if (!surg) return;
    setPendingDeleteRecord({
      category: 'Surgery',
      index,
      itemName: surg.date ? `${surg.name} (${surg.date})` : surg.name,
    });
  };

  const handleConfirmDeleteRecord = () => {
    if (!pendingDeleteRecord) return;
    const { category, index } = pendingDeleteRecord;
    if (category === 'Allergy') {
      setAllergies((prev) => prev.filter((_, i) => i !== index));
    } else if (category === 'Condition') {
      setConditions((prev) => prev.filter((_, i) => i !== index));
    } else if (category === 'Medication') {
      setMedications((prev) => prev.filter((_, i) => i !== index));
    } else {
      setSurgeries((prev) => prev.filter((_, i) => i !== index));
    }
    setPendingDeleteRecord(null);
  };

  const toggleSpecialisation = (spec: string) => {
    if (selectedSpecs.includes(spec)) {
      setSelectedSpecs(selectedSpecs.filter((s) => s !== spec));
    } else {
      setSelectedSpecs([...selectedSpecs, spec]);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-32 rounded-lg bg-white border border-surface-200 animate-pulse" />
        <div className="h-11 rounded-md bg-surface-200/70 animate-pulse" />
        <div className="h-80 rounded-lg bg-white border border-surface-200 animate-pulse" />
      </div>
    );
  }

  return (
    <>
    <form onSubmit={handleSave} className="space-y-6 pb-20 animate-fade-in">
      {/* Patient Identity Summary Header Card */}
      <Card className="p-5 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-full bg-primary-50 text-primary-800 border border-primary-200 flex items-center justify-center font-semibold text-base shrink-0">
              {fullName ? fullName.charAt(0) : 'P'}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl sm:text-[28px] font-bold text-surface-900 tracking-[-0.02em] leading-[1.2]">
                  {fullName || t('defaultTitle')}
                </h1>
                <Badge variant="default">{nationality || t('internationalPatient')}</Badge>
              </div>
              <p className="text-[13px] text-surface-500 mt-0.5 truncate tabular-nums leading-[1.45]">
                {email} • {phone || t('phoneNotProvided')}
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-surface-600 self-start md:self-auto shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-success-600 shrink-0" aria-hidden="true" />
            <span>{t('encryptedBadge')}</span>
          </div>
        </div>

        <div className="border-t border-surface-200 pt-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex-1 max-w-md">
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('completenessLabel')}</span>
              <span className="font-bold text-surface-900 tabular-nums">
                {completionPercentage}%
              </span>
            </div>
            <div className="w-full bg-surface-150 h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-primary-600 h-full rounded-full transition-[width] duration-300"
                style={{ width: `${completionPercentage}%` }}
              />
            </div>
          </div>
          <p className="text-[13px] text-surface-500 leading-[1.45]">
            {t('completenessHelp')}
          </p>
        </div>
      </Card>

      {/* Alerts & Error Recovery */}
      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-danger-50 border border-danger-200 text-danger-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-semibold leading-[1.4]">{t('loadErrorHeading')}</h2>
              <p className="text-[13px] text-danger-800 mt-0.5 leading-[1.45]">
                {loadError === '__LOAD_NET__'
                  ? t('loadNetworkError')
                  : loadError === '__LOAD_FAILED__'
                  ? t('loadErrorHeading')
                  : translateApiError(loadError, tErrors, t('loadErrorHeading'))}
              </p>
            </div>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={() => setReloadTick((tick) => tick + 1)}>
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('retryBtn')}</span>
          </Button>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="bg-success-50 border border-success-200 text-success-800 p-3.5 rounded-lg text-xs font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-success-600 shrink-0" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="bg-danger-50 border border-danger-200 text-danger-800 p-3.5 rounded-lg text-xs font-medium flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-danger-600 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Accessible Edge-Faded Tablist */}
      <div
        ref={tablistRef}
        role="tablist"
        aria-label={t('tablistAria')}
        onKeyDown={handleTabKeyDown}
        {...({ focusgroup: 'tablist nomemory' } as Record<string, unknown>)}
        className="edge-fade-scroller flex items-center gap-1.5 pb-2 border-b border-surface-200"
      >
        {sections.map((sec) => {
          const IconComp = sec.icon;
          const isSelected = activeTab === sec.id;
          return (
            <button
              key={sec.id}
              ref={(el) => {
                tabButtonRefs.current[sec.id] = el;
              }}
              id={`profile-tab-${sec.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectTab(sec.id)}
              className="clinical-tab flex-none min-h-11 px-3.5 rounded-md border border-surface-200 bg-white hover:bg-surface-50 text-surface-600 text-xs font-medium whitespace-nowrap transition-colors flex items-center gap-2 scroll-snap-align-start"
            >
              <IconComp
                className={`w-3.5 h-3.5 shrink-0 ${
                  isSelected ? 'text-primary-700' : 'text-surface-400'
                }`}
                aria-hidden="true"
              />
              <span>{sec.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB PANEL 1: Demographics */}
      <div
        role="tabpanel"
        aria-labelledby="profile-tab-demographics"
        hidden={activeTab !== 'demographics'}
      >
        <div className="space-y-5">
          <Card className="p-5 space-y-4">
            <div className="border-b border-surface-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.015em] leading-[1.35] text-surface-900">{t('identityCardTitle')}</h2>
                <p className="text-[13px] text-surface-500 mt-0.5 leading-[1.45]">
                  {t('identityCardSubtitle')}
                </p>
              </div>
              <Link
                href="/patient/messages"
                className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-300 text-xs font-medium transition-colors self-start sm:self-auto shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                <span>{t('requestCorrection')}</span>
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <Input label={t('fullNameLabel')} type="text" value={fullName} disabled />
              <Input label={t('emailLabel')} type="email" value={email} disabled />
              <Input label={t('phoneLabel')} type="text" value={phone} disabled />
              <Input label={t('nationalityLabel')} type="text" value={nationality} disabled />
              <Input
                label={t('dobLabel')}
                type="text"
                value={dob ? formatLocalizedDate(dob, locale, 'short') : ''}
                disabled
              />
            </div>

            <div className="pt-3 border-t border-surface-100 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="flex-1 max-w-sm">
                <DatePicker
                  label={t('passportExpiryLabel')}
                  value={passportExpiry}
                  onChange={(val) => setPassportExpiry(val)}
                  helperText={t('passportExpiryHelper')}
                />
              </div>
              <div className="pb-1">
                {passportExpiry ? (
                  isPassportValidForMedicalVisa(passportExpiry) ? (
                    <Badge variant="success" dot>
                      {t('visaValidBadge')}
                    </Badge>
                  ) : (
                    <Badge variant="danger" dot>
                      {t('visaInvalidBadge')}
                    </Badge>
                  )
                ) : (
                  <Badge variant="warning" dot>
                    {t('visaMissingBadge')}
                  </Badge>
                )}
              </div>
            </div>
          </Card>

          <Card className="p-5 space-y-4">
            <div className="border-b border-surface-100 pb-3">
              <h2 className="text-lg font-semibold tracking-[-0.015em] leading-[1.35] text-surface-900">{t('clinicalLangCardTitle')}</h2>
              <p className="text-[13px] text-surface-500 mt-0.5 leading-[1.45]">
                {t('clinicalLangCardSubtitle')}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
              <Select
                label={t('bloodGroupLabel')}
                options={bloodGroupOptions}
                value={bloodGroup}
                onChange={setBloodGroup}
                placeholder={t('bloodGroupPlaceholder')}
                icon={<Activity className="w-4 h-4" />}
              />
              <Select
                label={t('preferredCareLanguageLabel')}
                options={languageOptions}
                value={primaryLanguage}
                onChange={setPrimaryLanguage}
                placeholder={t('preferredCareLanguagePlaceholder')}
                searchable
                icon={<Globe className="w-4 h-4" />}
              />
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-surface-600 block">
                  {tCommon('language')}
                </span>
                <LanguageSwitcher variant="full" className="w-full" />
                <p className="text-xs text-surface-500">{t('portalLanguageDesc')}</p>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* TAB PANEL 2: Emergency Contact */}
      <div
        role="tabpanel"
        aria-labelledby="profile-tab-emergency"
        hidden={activeTab !== 'emergency'}
      >
        <div>
          <Card className="p-5 space-y-4">
            <div className="border-b border-surface-100 pb-3">
              <h2 className="text-lg font-semibold tracking-[-0.015em] leading-[1.35] text-surface-900">{t('emergencyCardTitle')}</h2>
              <p className="text-[13px] text-surface-500 mt-0.5 leading-[1.45]">
                {t('emergencyCardSubtitle')}
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <Input
                label={t('emergencyNameLabel')}
                type="text"
                placeholder={t('emergencyNamePlaceholder')}
                value={emergencyName}
                onChange={(e) => setEmergencyName(e.target.value)}
              />
              <PhoneInput
                label={t('emergencyPhoneLabel')}
                countryCode={emergencyCountryCode}
                onCountryCodeChange={setEmergencyCountryCode}
                phoneNumber={emergencyPhone}
                onPhoneNumberChange={setEmergencyPhone}
                placeholder={t('emergencyPhonePlaceholder')}
              />
              <Input
                label={t('emergencyRelationLabel')}
                type="text"
                placeholder={t('emergencyRelationPlaceholder')}
                value={emergencyRelation}
                onChange={(e) => setEmergencyRelation(e.target.value)}
              />
            </div>
          </Card>
        </div>
      </div>

      {/* TAB PANEL 3: Allergies & Conditions */}
      <div
        role="tabpanel"
        aria-labelledby="profile-tab-conditions"
        hidden={activeTab !== 'conditions'}
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Card className="p-5 space-y-4">
            <div className="border-b border-surface-100 pb-3">
              <h2 className="text-lg font-semibold tracking-[-0.015em] leading-[1.35] text-surface-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-danger-600" aria-hidden="true" />
                <span>{t('allergiesCardTitle')}</span>
              </h2>
            </div>
            <div className="space-y-3">
              <div className="flex items-end gap-2">
                <div className="flex-1 min-w-0">
                  <Input
                    label={t('addAllergyLabel')}
                    type="text"
                    placeholder={t('addAllergyPlaceholder')}
                    value={allergyInput}
                    onChange={(e) => setAllergyInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addAllergy();
                      }
                    }}
                  />
                </div>
                <Button type="button" variant="secondary" size="sm" onClick={addAllergy} className="shrink-0">
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('addBtn')}</span>
                </Button>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {allergies.map((allergy, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 bg-danger-50 border border-danger-200 text-danger-900 text-xs ps-3 pe-1 min-h-11 rounded-md font-medium"
                  >
                    <span>{allergy}</span>
                    <button
                      type="button"
                      onClick={() => removeAllergy(idx)}
                      aria-label={t('removeAllergyAria', { name: allergy })}
                      className="inline-flex items-center justify-center min-h-11 min-w-11 text-danger-600 hover:text-danger-800 hover:bg-danger-100 rounded-md transition-colors"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
                {allergies.length === 0 && (
                  <p className="text-xs text-surface-500">{t('noAllergies')}</p>
                )}
              </div>
            </div>
          </Card>

          <Card className="p-5 space-y-4">
            <div className="border-b border-surface-100 pb-3">
              <h2 className="text-lg font-semibold tracking-[-0.015em] leading-[1.35] text-surface-900 flex items-center gap-2">
                <Stethoscope className="w-4 h-4 text-warning-600" aria-hidden="true" />
                <span>{t('conditionsCardTitle')}</span>
              </h2>
            </div>
            <div className="space-y-3">
              <div className="flex items-end gap-2">
                <div className="flex-1 min-w-0">
                  <Input
                    label={t('addConditionLabel')}
                    type="text"
                    placeholder={t('addConditionPlaceholder')}
                    value={conditionInput}
                    onChange={(e) => setConditionInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCondition();
                      }
                    }}
                  />
                </div>
                <Button type="button" variant="secondary" size="sm" onClick={addCondition} className="shrink-0">
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('addBtn')}</span>
                </Button>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {conditions.map((cond, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 bg-warning-50 border border-warning-200 text-warning-900 text-xs ps-3 pe-1 min-h-11 rounded-md font-medium"
                  >
                    <span>{cond}</span>
                    <button
                      type="button"
                      onClick={() => removeCondition(idx)}
                      aria-label={t('removeConditionAria', { name: cond })}
                      className="inline-flex items-center justify-center min-h-11 min-w-11 text-warning-700 hover:text-warning-900 hover:bg-warning-100 rounded-md transition-colors"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
                {conditions.length === 0 && (
                  <p className="text-xs text-surface-500">{t('noConditions')}</p>
                )}
              </div>

              {allergies.length === 0 && conditions.length === 0 && (
                <div className="space-y-1 pt-3 border-t border-surface-200">
                  <label className="flex items-start gap-2.5 text-xs text-surface-700 cursor-pointer min-h-11">
                    <input
                      type="checkbox"
                      checked={noKnownConditionsConfirmed}
                      onChange={(e) => setNoKnownConditionsConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-surface-400 text-primary-600 focus:ring-primary-500"
                    />
                    <span>{t('noKnownConditionsCheckbox')}</span>
                  </label>
                  <p className="text-xs text-surface-500">
                    {t.has('localConfirmationNote')
                      ? t('localConfirmationNote')
                      : 'This confirmation only updates the on-screen completeness meter for this session and is not stored in your medical record.'}
                  </p>
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* TAB PANEL 4: Medications & Surgeries */}
      <div
        role="tabpanel"
        aria-labelledby="profile-tab-medications"
        hidden={activeTab !== 'medications'}
      >
        <div className="space-y-5">
          <Card className="p-5 space-y-4">
            <div className="border-b border-surface-100 pb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold tracking-[-0.015em] leading-[1.35] text-surface-900">{t('medicationsCardTitle')}</h2>
              <Button
                type="button"
                variant={isAddingMed ? 'ghost' : 'secondary'}
                size="sm"
                onClick={() => setIsAddingMed((prev) => !prev)}
              >
                {isAddingMed ? (
                  <>
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tCommon('actions.cancel')}</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('addMedicationBtn')}</span>
                  </>
                )}
              </Button>
            </div>

            {isAddingMed && (
              <div className="py-4 border-b border-surface-200 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <Input
                    label={t('medNameLabel')}
                    placeholder={t('medNamePlaceholder')}
                    value={medName}
                    onChange={(e) => setMedName(e.target.value)}
                  />
                  <Input
                    label={t('medDosageLabel')}
                    placeholder={t('medDosagePlaceholder')}
                    value={medDosage}
                    onChange={(e) => setMedDosage(e.target.value)}
                  />
                  <Input
                    label={t('medScheduleLabel')}
                    placeholder={t('medSchedulePlaceholder')}
                    value={medFreq}
                    onChange={(e) => setMedFreq(e.target.value)}
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsAddingMed(false)}
                  >
                    {tCommon('actions.cancel')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={addMedication}
                    disabled={!medName.trim()}
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('addMedicationBtn')}</span>
                  </Button>
                </div>
              </div>
            )}

            <Table
              tabIndex={0}
              role="region"
              aria-label={t('medicationsTableAria')}
              className="border border-surface-200 rounded-lg bg-white"
            >
              <TableHeader>
                <TableRow hover={false}>
                  <TableHead>{t('colMedication')}</TableHead>
                  <TableHead>{t('colDosage')}</TableHead>
                  <TableHead>{t('colSchedule')}</TableHead>
                  <TableHead align="end">{t('colAction')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-surface-100 text-surface-700">
                {medications.map((med, idx) => (
                  <TableRow key={idx}>
                    <TableCell dataLabel={t('colMedication')} className="font-medium text-surface-900">
                      {med.name}
                    </TableCell>
                    <TableCell dataLabel={t('colDosage')}>{med.dosage || '—'}</TableCell>
                    <TableCell dataLabel={t('colSchedule')}>{med.frequency || '—'}</TableCell>
                    <TableCell dataLabel={t('colAction')} align="end">
                      <button
                        type="button"
                        onClick={() => removeMedication(idx)}
                        className="inline-flex items-center justify-center gap-1 min-h-11 px-3 rounded-md text-danger-700 hover:bg-danger-50 font-medium transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('removeBtn')}</span>
                      </button>
                    </TableCell>
                  </TableRow>
                ))}
                {medications.length === 0 && (
                  <TableRow hover={false}>
                    <TableCell colSpan={4} align="center" className="p-6 text-surface-500">
                      {t('noMedications')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>

          <Card className="p-5 space-y-4">
            <div className="border-b border-surface-100 pb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold tracking-[-0.015em] leading-[1.35] text-surface-900">{t('surgeriesCardTitle')}</h2>
              <Button
                type="button"
                variant={isAddingSurg ? 'ghost' : 'secondary'}
                size="sm"
                onClick={() => setIsAddingSurg((prev) => !prev)}
              >
                {isAddingSurg ? (
                  <>
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tCommon('actions.cancel')}</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('addSurgeryBtn')}</span>
                  </>
                )}
              </Button>
            </div>

            {isAddingSurg && (
              <div className="py-4 border-b border-surface-200 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <Input
                    label={t('surgNameLabel')}
                    placeholder={t('surgNamePlaceholder')}
                    value={surgName}
                    onChange={(e) => setSurgName(e.target.value)}
                  />
                  <DatePicker
                    label={t('surgDateLabel')}
                    value={surgDate}
                    onChange={setSurgDate}
                    placeholder={t('surgDatePlaceholder')}
                  />
                  <Input
                    label={t('surgNotesLabel')}
                    placeholder={t('surgNotesPlaceholder')}
                    value={surgNotes}
                    onChange={(e) => setSurgNotes(e.target.value)}
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsAddingSurg(false)}
                  >
                    {tCommon('actions.cancel')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={addSurgery}
                    disabled={!surgName.trim()}
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('addSurgeryBtn')}</span>
                  </Button>
                </div>
              </div>
            )}

            <Table
              tabIndex={0}
              role="region"
              aria-label={t('surgeriesTableAria')}
              className="border border-surface-200 rounded-lg bg-white"
            >
              <TableHeader>
                <TableRow hover={false}>
                  <TableHead>{t('colProcedure')}</TableHead>
                  <TableHead>{t('colDate')}</TableHead>
                  <TableHead>{t('colNotes')}</TableHead>
                  <TableHead align="end">{t('colAction')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-surface-100 text-surface-700">
                {surgeries.map((surg, idx) => (
                  <TableRow key={idx}>
                    <TableCell dataLabel={t('colProcedure')} className="font-medium text-surface-900">
                      {surg.name}
                    </TableCell>
                    <TableCell dataLabel={t('colDate')} numeric className="whitespace-nowrap">
                      {surg.date ? formatLocalizedDate(surg.date, locale, 'short') : '—'}
                    </TableCell>
                    <TableCell dataLabel={t('colNotes')}>{surg.notes || '—'}</TableCell>
                    <TableCell dataLabel={t('colAction')} align="end">
                      <button
                        type="button"
                        onClick={() => removeSurgery(idx)}
                        className="inline-flex items-center justify-center gap-1 min-h-11 px-3 rounded-md text-danger-700 hover:bg-danger-50 font-medium transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('removeBtn')}</span>
                      </button>
                    </TableCell>
                  </TableRow>
                ))}
                {surgeries.length === 0 && (
                  <TableRow hover={false}>
                    <TableCell colSpan={4} align="center" className="p-6 text-surface-500">
                      {t('noSurgeries')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>

            {medications.length === 0 && surgeries.length === 0 && (
              <div className="space-y-1 pt-3 border-t border-surface-200">
                <label className="flex items-start gap-2.5 text-xs text-surface-700 cursor-pointer min-h-11">
                  <input
                    type="checkbox"
                    checked={noKnownMedsConfirmed}
                    onChange={(e) => setNoKnownMedsConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-surface-400 text-primary-600 focus:ring-primary-500"
                  />
                  <span>{t('noKnownMedsCheckbox')}</span>
                </label>
                <p className="text-xs text-surface-500">
                  {t.has('localConfirmationNote')
                    ? t('localConfirmationNote')
                    : 'This confirmation only updates the on-screen completeness meter for this session and is not stored in your medical record.'}
                </p>
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* TAB PANEL 5: Care Specialties */}
      <div
        role="tabpanel"
        aria-labelledby="profile-tab-specialties"
        hidden={activeTab !== 'specialties'}
      >
        <div>
          <Card className="p-5 space-y-4">
            <div className="border-b border-surface-100 pb-3">
              <h2 className="text-lg font-semibold tracking-[-0.015em] leading-[1.35] text-surface-900">{t('specialtiesCardTitle')}</h2>
              <p className="text-[13px] text-surface-500 mt-0.5 leading-[1.45]">
                {t('specialtiesCardSubtitle')}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
              {SPECIALISATION_OPTIONS.map((spec) => {
                const isChecked = selectedSpecs.includes(spec.name);
                const IconComponent = spec.icon;
                return (
                  <button
                    key={spec.name}
                    type="button"
                    aria-pressed={isChecked}
                    onClick={() => toggleSpecialisation(spec.name)}
                    className={`flex items-center gap-2.5 px-3 min-h-11 rounded-md border text-xs font-medium transition-colors text-start ${
                      isChecked
                        ? 'border-primary-600 bg-primary-50/70 text-primary-900'
                        : 'border-surface-200 bg-white text-surface-700 hover:border-surface-300 hover:bg-surface-50'
                    }`}
                  >
                    <IconComponent
                      className={`w-4 h-4 shrink-0 ${
                        isChecked ? 'text-primary-700' : 'text-surface-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{t(`specialties.${spec.name}`)}</span>
                  </button>
                );
              })}
            </div>
          </Card>
        </div>
      </div>

      {/* Restrained Sticky Save Bar */}
      <div
        className={`sticky bottom-3 z-30 p-3 sm:px-5 sm:py-3 rounded-lg border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          hasUnsavedChanges
            ? 'bg-warning-50/95 border-warning-300'
            : 'bg-white border-surface-200'
        }`}
      >
        <div className="flex items-center gap-2 text-xs">
          {hasUnsavedChanges ? (
            <>
              <AlertCircle className="w-4 h-4 text-warning-700 shrink-0" aria-hidden="true" />
              <span className="font-medium text-warning-900">
                {t('unsavedStickyMsg')}
              </span>
            </>
          ) : (
            <div className="hidden sm:flex items-center gap-2 text-surface-500">
              <Lock className="w-3.5 h-3.5 text-primary-600 shrink-0" aria-hidden="true" />
              <span>{t('encryptedFooterNote')}</span>
            </div>
          )}
        </div>

        <Button type="submit" isLoading={isSaving} size="md" className="w-full sm:w-auto">
          {isSaving ? t('savingChanges') : t('saveProfileBtn')}
        </Button>
      </div>
    </form>

    <ConfirmDialog
      open={Boolean(pendingDeleteRecord)}
      title={
        pendingDeleteRecord
          ? pendingDeleteRecord.category === 'Condition'
            ? t('deleteDialogTitleFallback')
            : t('deleteDialogTitle', {
                category: t(`deleteCategories.${pendingDeleteRecord.category}`),
              })
          : t('deleteDialogTitleFallback')
      }
      message={t('deleteDialogMessage')}
      details={
        pendingDeleteRecord
          ? ([
              {
                label: t('deleteCategoryLabel'),
                value:
                  pendingDeleteRecord.category === 'Condition'
                    ? t('conditionsCardTitle')
                    : t(`deleteCategories.${pendingDeleteRecord.category}`),
              },
              { label: t('deleteItemLabel'), value: pendingDeleteRecord.itemName },
            ] satisfies ConfirmDialogDetail[])
          : undefined
      }
      confirmLabel={t('deleteConfirmBtn')}
      variant="danger"
      onConfirm={handleConfirmDeleteRecord}
      onCancel={() => setPendingDeleteRecord(null)}
    />
    </>
  );
}
