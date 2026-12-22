'use client';

/**
 * Afzal Healthcare — Dedicated Add Partner Hotel Form Workspace
 * Multi-section property onboarding page with hospital proximity linking,
 * USD tariff/commission estimator, clinical amenities picker, live image gallery manager,
 * international concierge phone input, live directory preview, and readiness checklist.
 */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Circle,
  DollarSign,
  Eye,
  EyeOff,
  FileText,
  HeartPulse,
  ImagePlus,
  Mail,
  MapPin,
  Percent,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { PriceTag } from '@/components/ui/PriceTag';
import { toast } from '@/components/ui/Toast';
import { HotelDirectoryPreviewCard } from '@/components/accommodations/HotelDirectoryPreviewCard';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { translateApiError } from '@/lib/i18n/format';
import {
  CLINICAL_HOTEL_AMENITIES,
  CURATED_HOTEL_PHOTOS,
  HOSPITALITY_HOTEL_AMENITIES,
  PRESET_HOTEL_AMENITIES,
  calculateHotelCommercials,
  combineInternationalPhone,
  isSafeHotelImageUrl,
  sanitizeHotelImageUrl,
  validatePartnerHotelDraft,
  type HotelFormFieldName,
} from '@/lib/validation/hotel-form';

interface HospitalOption {
  id: string;
  name: string;
  city: string;
  isActive?: boolean;
}

const STAR_PRESETS = ['3', '3.5', '4', '4.5', '5'] as const;

const CLINICAL_ESSENTIALS: readonly string[] = [
  'Wheelchair Accessible',
  '24/7 Duty Nurse',
  'Post-Op Recliner Beds',
  'Airport Ambulance Shuttle',
  'Halal Certified Kitchen',
];

const PRESET_SET = new Set<string>(PRESET_HOTEL_AMENITIES);

function SectionHeader({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-3 pb-4 border-b border-surface-200">
      <div className="p-2 rounded-md bg-primary-50 text-primary-700 shrink-0" aria-hidden="true">
        {icon}
      </div>
      <div>
        <h2 className="text-base font-semibold text-surface-900">{title}</h2>
        <p className="text-xs text-surface-500 mt-0.5 leading-relaxed">{description}</p>
      </div>
    </div>
  );
}

export function PartnerHotelCreateForm() {
  const router = useRouter();
  const t = useTranslations('clinical.accommodations.createPage');
  const tAdmin = useTranslations('admin.layout');
  const tProperty = useTranslations('portals.hotel.property');
  const tErrors = useTranslations('errors');

  const descId = useId();
  const customAmenityId = useId();
  const photoUrlId = useId();
  const bulkUrlsId = useId();

  // Reference data
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [loadingHospitals, setLoadingHospitals] = useState(true);
  const [defaultSystemFee, setDefaultSystemFee] = useState<number>(10);

  // Form fields
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [nearHospitalId, setNearHospitalId] = useState('');
  const [distanceKm, setDistanceKm] = useState('1.5');
  const [starRating, setStarRating] = useState('4.5');
  const [nightlyRateUsd, setNightlyRateUsd] = useState('');
  const [commissionPercent, setCommissionPercent] = useState('10');
  const [amenities, setAmenities] = useState<string[]>([
    'Wheelchair Accessible',
    'Halal Certified Kitchen',
  ]);
  const [customAmenityInput, setCustomAmenityInput] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkUrlsText, setBulkUrlsText] = useState('');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [phoneCountryCode, setPhoneCountryCode] = useState('+91');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);

  const [errors, setErrors] = useState<Partial<Record<HotelFormFieldName, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);

  const [initialSnapshot, setInitialSnapshot] = useState<string>(() =>
    JSON.stringify({
      name: '',
      city: '',
      address: '',
      nearHospitalId: '',
      distanceKm: '1.5',
      starRating: '4.5',
      nightlyRateUsd: '',
      commissionPercent: '10',
      amenities: ['Wheelchair Accessible', 'Halal Certified Kitchen'],
      images: [],
      phoneCountryCode: '+91',
      phoneNumber: '',
      contactEmail: '',
      description: '',
      isActive: true,
    })
  );
  const feeEditedByUserRef = useRef(false);

  useEffect(() => {
    let active = true;

    const loadReferenceData = async () => {
      const [hospitalsRes, settingsRes] = await Promise.allSettled([
        fetch('/api/v1/admin/hospitals').then((r) => r.json()),
        fetch('/api/v1/admin/settings').then((r) => r.json()),
      ]);

      if (!active) return;

      if (
        hospitalsRes.status === 'fulfilled' &&
        hospitalsRes.value?.success &&
        Array.isArray(hospitalsRes.value.data?.hospitals)
      ) {
        const list = (hospitalsRes.value.data.hospitals as HospitalOption[]).filter(
          (h) => h.isActive !== false
        );
        setHospitals(list);
      }

      if (
        settingsRes.status === 'fulfilled' &&
        settingsRes.value?.success &&
        typeof settingsRes.value.data?.settings?.defaultCommissionRate === 'number'
      ) {
        const rate = settingsRes.value.data.settings.defaultCommissionRate;
        setDefaultSystemFee(rate);
        if (!feeEditedByUserRef.current) {
          const feeStr = String(rate);
          setCommissionPercent(feeStr);
          setInitialSnapshot(
            JSON.stringify({
              name: '',
              city: '',
              address: '',
              nearHospitalId: '',
              distanceKm: '1.5',
              starRating: '4.5',
              nightlyRateUsd: '',
              commissionPercent: feeStr,
              amenities: ['Wheelchair Accessible', 'Halal Certified Kitchen'],
              images: [],
              phoneCountryCode: '+91',
              phoneNumber: '',
              contactEmail: '',
              description: '',
              isActive: true,
            })
          );
        }
      }

      setLoadingHospitals(false);
    };

    void loadReferenceData();

    return () => {
      active = false;
    };
  }, []);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        name,
        city,
        address,
        nearHospitalId,
        distanceKm,
        starRating,
        nightlyRateUsd,
        commissionPercent,
        amenities,
        images,
        phoneCountryCode,
        phoneNumber,
        contactEmail,
        description,
        isActive,
      }),
    [
      name,
      city,
      address,
      nearHospitalId,
      distanceKm,
      starRating,
      nightlyRateUsd,
      commissionPercent,
      amenities,
      images,
      phoneCountryCode,
      phoneNumber,
      contactEmail,
      description,
      isActive,
    ]
  );

  const isDirty = !submitting && !submittedSuccessfully && currentSnapshot !== initialSnapshot;

  useUnsavedChangesGuard(isDirty, t('unsavedWarning'));

  const clearFieldError = (field: HotelFormFieldName) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const suggestedCities = useMemo(() => {
    const seen = new Set<string>();
    for (const h of hospitals) {
      if (h.city?.trim()) seen.add(h.city.trim());
    }
    return Array.from(seen).slice(0, 6);
  }, [hospitals]);

  const hospitalSelectOptions = useMemo(
    () => [
      { value: '', label: t('noLinkedHospital') },
      ...hospitals.map((h) => ({
        value: h.id,
        label: h.name,
        description: h.city,
      })),
    ],
    [hospitals, t]
  );

  const selectedHospital = useMemo(
    () => hospitals.find((h) => h.id === nearHospitalId) ?? null,
    [hospitals, nearHospitalId]
  );

  const commercials = useMemo(
    () => calculateHotelCommercials(nightlyRateUsd, commissionPercent),
    [nightlyRateUsd, commissionPercent]
  );

  const handleHospitalChange = (nextHospitalId: string) => {
    setNearHospitalId(nextHospitalId);
    if (!nextHospitalId) return;
    const matched = hospitals.find((h) => h.id === nextHospitalId);
    if (matched && !city.trim()) {
      setCity(matched.city);
      clearFieldError('city');
    }
  };

  const toggleAmenity = (label: string) => {
    setAmenities((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const handleAddCustomAmenity = () => {
    const trimmed = customAmenityInput.trim();
    if (!trimmed) return;
    const exists = amenities.some((item) => item.toLowerCase() === trimmed.toLowerCase());
    if (!exists) {
      setAmenities((prev) => [...prev, trimmed]);
    }
    setCustomAmenityInput('');
  };

  const handleAddSinglePhoto = () => {
    const trimmed = photoUrlInput.trim();
    if (!trimmed) return;
    if (!isSafeHotelImageUrl(trimmed)) {
      toast.error(t('invalidPhotoUrlToast'));
      return;
    }
    if (images.includes(trimmed)) {
      toast.info(t('duplicatePhotoToast'));
      return;
    }
    setImages((prev) => [...prev, trimmed]);
    setPhotoUrlInput('');
    clearFieldError('images');
  };

  const handleApplyBulkPhotos = () => {
    const candidates = bulkUrlsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const validUnique = candidates.filter(
      (url, idx, arr) => isSafeHotelImageUrl(url) && arr.indexOf(url) === idx && !images.includes(url)
    );

    if (validUnique.length === 0) {
      toast.error(t('invalidPhotoUrlToast'));
      return;
    }

    setImages((prev) => [...prev, ...validUnique]);
    setBulkUrlsText('');
    setShowBulkPaste(false);
    clearFieldError('images');
    toast.success(t('bulkImportedToast', { count: validUnique.length }));
  };

  const handleToggleCuratedPhoto = (url: string) => {
    setImages((prev) => {
      if (prev.includes(url)) {
        return prev.filter((item) => item !== url);
      }
      clearFieldError('images');
      return [...prev, url];
    });
  };

  const handleSetCoverPhoto = (index: number) => {
    setImages((prev) => {
      if (index <= 0 || index >= prev.length) return prev;
      const chosen = prev[index];
      return [chosen, ...prev.slice(0, index), ...prev.slice(index + 1)];
    });
  };

  const handleRemovePhoto = (index: number) => {
    setImages((prev) => prev.filter((_, idx) => idx !== index));
    clearFieldError('images');
  };

  const handleLoadSample = () => {
    const preferredHospital =
      hospitals.find((h) => h.city.toLowerCase().includes('chennai')) || hospitals[0] || null;
    setName(t('sampleData.name'));
    setCity(preferredHospital ? preferredHospital.city : t('sampleData.city'));
    setAddress(t('sampleData.address'));
    setNearHospitalId(preferredHospital ? preferredHospital.id : '');
    setDistanceKm('0.6');
    setStarRating('4.8');
    setNightlyRateUsd('135');
    setCommissionPercent(String(defaultSystemFee));
    setAmenities([
      'Wheelchair Accessible',
      'ICU Nurse On-Call',
      '24/7 Duty Nurse',
      'Post-Op Recliner Beds',
      'Halal Certified Kitchen',
      'Airport Ambulance Shuttle',
    ]);
    setImages([CURATED_HOTEL_PHOTOS[0].url, CURATED_HOTEL_PHOTOS[1].url]);
    setPhoneCountryCode('+91');
    setPhoneNumber('44 2815 2233');
    setContactEmail('concierge@tajconnemara-recovery.example');
    setDescription(t('sampleData.description'));
    setIsActive(true);
    setErrors({});
    setBrokenImages({});
  };

  const handleReset = () => {
    feeEditedByUserRef.current = false;
    setName('');
    setCity('');
    setAddress('');
    setNearHospitalId('');
    setDistanceKm('1.5');
    setStarRating('4.5');
    setNightlyRateUsd('');
    setCommissionPercent(String(defaultSystemFee));
    setAmenities(['Wheelchair Accessible', 'Halal Certified Kitchen']);
    setCustomAmenityInput('');
    setImages([]);
    setPhotoUrlInput('');
    setBulkUrlsText('');
    setShowBulkPaste(false);
    setBrokenImages({});
    setPhoneCountryCode('+91');
    setPhoneNumber('');
    setContactEmail('');
    setDescription('');
    setIsActive(true);
    setErrors({});
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const validationCodes = validatePartnerHotelDraft({
      name,
      city,
      address,
      distanceKm,
      starRating,
      nightlyRateUsd,
      commissionPercent,
      contactEmail,
      description,
      images,
    });

    if (Object.keys(validationCodes).length > 0) {
      const translated: Partial<Record<HotelFormFieldName, string>> = {};
      for (const [key, code] of Object.entries(validationCodes)) {
        if (code) {
          translated[key as HotelFormFieldName] = t(`validation.${code}`);
        }
      }
      setErrors(translated);
      toast.error(t('fixErrorsToast'));
      return;
    }

    setSubmitting(true);
    try {
      const combinedPhone = combineInternationalPhone(phoneCountryCode, phoneNumber);
      const parsedFee = commissionPercent.trim() === '' ? undefined : Number(commissionPercent);

      const payload = {
        name: name.trim(),
        city: city.trim(),
        address: address.trim(),
        nearHospitalId: nearHospitalId || null,
        distanceKm: distanceKm.trim() === '' ? undefined : Number(distanceKm),
        starRating: starRating.trim() === '' ? undefined : Number(starRating),
        nightlyRateUsd: Number(nightlyRateUsd),
        ...(parsedFee !== undefined ? { commissionPercent: parsedFee } : {}),
        amenities,
        ...(images.length > 0 ? { images } : {}),
        description: description.trim() || null,
        contactPhone: combinedPhone,
        contactEmail: contactEmail.trim() || null,
        isActive,
      };

      const res = await fetch('/api/v1/accommodations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        setSubmittedSuccessfully(true);
        const createdFee = json.data?.hotel?.commissionPercent ?? parsedFee ?? defaultSystemFee;
        toast.success(
          t('successToast', {
            name: json.data?.hotel?.name || payload.name,
            fee: String(createdFee),
          }),
          t('successTitle')
        );
        router.push('/admin/accommodations');
      } else {
        toast.error(
          translateApiError(json.error ?? json, tErrors, t('submitFailedFallback')),
          t('submitFailedTitle')
        );
      }
    } catch (err) {
      toast.error(translateApiError(err, tErrors, t('submitFailedFallback')), t('submitFailedTitle'));
    } finally {
      setSubmitting(false);
    }
  };

  const translateAmenity = (label: string) =>
    PRESET_SET.has(label) ? tProperty(`presetAmenities.${label}`) : label;

  const customSelectedAmenities = amenities.filter((item) => !PRESET_SET.has(item));

  const checklistItems = [
    {
      id: 'identity',
      label: t('checkIdentity'),
      done: Boolean(name.trim() && city.trim() && address.trim()),
      required: true,
    },
    {
      id: 'tariff',
      label: t('checkTariff'),
      done: commercials.validRate,
      required: true,
    },
    {
      id: 'hospital',
      label: t('checkHospital'),
      done: Boolean(nearHospitalId),
      required: false,
    },
    {
      id: 'amenities',
      label: t('checkAmenities'),
      done: amenities.length >= 2,
      required: false,
    },
    {
      id: 'concierge',
      label: t('checkConcierge'),
      done: Boolean(phoneNumber.trim() || contactEmail.trim()),
      required: false,
    },
    {
      id: 'gallery',
      label: t('checkGallery'),
      done: images.length > 0 && !brokenImages[images[0]],
      required: false,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbAdmin'), href: '/admin/dashboard' },
          { label: t('breadcrumbDirectory'), href: '/admin/accommodations' },
          { label: tAdmin('breadcrumbs.createAccommodation') },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <Button type="button" variant="secondary" size="sm" onClick={handleLoadSample}>
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              <span>{t('fillSampleBtn')}</span>
            </Button>
            {isDirty && (
              <Button type="button" variant="ghost" size="sm" onClick={handleReset}>
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>{t('resetFormBtn')}</span>
              </Button>
            )}
            <Link
              href="/admin/accommodations"
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-[13px] font-medium shadow-2xs transition-colors"
            >
              <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
              <span>{t('backToDirectory')}</span>
            </Link>
          </div>
        }
      />

      <form onSubmit={handleSubmit} noValidate className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Main Form Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* 1. Property Identity & Hospital Proximity */}
          <Card className="space-y-5">
            <SectionHeader
              icon={<Building2 className="w-4 h-4" />}
              title={t('identityTitle')}
              description={t('identityDesc')}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('nameLabel')}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  clearFieldError('name');
                }}
                placeholder={t('namePlaceholder')}
                error={errors.name}
                maxLength={200}
                required
              />

              <div className="space-y-2">
                <Input
                  label={t('cityLabel')}
                  value={city}
                  onChange={(e) => {
                    setCity(e.target.value);
                    clearFieldError('city');
                  }}
                  placeholder={t('cityPlaceholder')}
                  error={errors.city}
                  maxLength={120}
                  required
                />
                {suggestedCities.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-surface-500">{t('suggestedCities')}</span>
                    {suggestedCities.map((hubCity) => {
                      const active = city.trim().toLowerCase() === hubCity.toLowerCase();
                      return (
                        <button
                          key={hubCity}
                          type="button"
                          onClick={() => {
                            setCity(hubCity);
                            clearFieldError('city');
                          }}
                          className={`px-2 py-0.5 rounded text-xs font-medium border transition-colors ${
                            active
                              ? 'bg-primary-50 border-primary-300 text-primary-800'
                              : 'bg-surface-50 border-surface-200 text-surface-600 hover:bg-surface-100'
                          }`}
                        >
                          {hubCity}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <Input
              label={t('addressLabel')}
              icon={<MapPin className="w-4 h-4" />}
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                clearFieldError('address');
              }}
              placeholder={t('addressPlaceholder')}
              helperText={t('addressHelper')}
              error={errors.address}
              maxLength={500}
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-8">
                <Select
                  label={t('nearHospitalLabel')}
                  value={nearHospitalId}
                  onChange={handleHospitalChange}
                  options={hospitalSelectOptions}
                  searchable
                  disabled={loadingHospitals}
                  placeholder={loadingHospitals ? t('loadingHospitals') : t('nearHospitalPlaceholder')}
                  helperText={t('nearHospitalHelper')}
                  icon={<Building2 className="w-4 h-4" />}
                />
              </div>

              <div className="sm:col-span-4">
                <Input
                  label={t('distanceLabel')}
                  type="number"
                  step="0.1"
                  min="0"
                  max="500"
                  value={distanceKm}
                  onChange={(e) => {
                    setDistanceKm(e.target.value);
                    clearFieldError('distanceKm');
                  }}
                  helperText={t('distanceHelper')}
                  error={errors.distanceKm}
                  className="tabular-nums"
                />
              </div>
            </div>
          </Card>

          {/* 2. Tariff, Rating & Facilitation Terms */}
          <Card className="space-y-5">
            <SectionHeader
              icon={<DollarSign className="w-4 h-4" />}
              title={t('commercialsTitle')}
              description={t('commercialsDesc')}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Nightly Rate (USD) */}
              <div className="space-y-1.5">
                <Input
                  label={t('rateLabel')}
                  type="number"
                  step="0.01"
                  min="1"
                  icon={<DollarSign className="w-4 h-4" />}
                  value={nightlyRateUsd}
                  onChange={(e) => {
                    setNightlyRateUsd(e.target.value);
                    clearFieldError('nightlyRateUsd');
                  }}
                  placeholder="125"
                  error={errors.nightlyRateUsd}
                  className="tabular-nums font-medium"
                  required
                />
                {commercials.validRate && (
                  <p className="text-xs text-surface-500 flex items-center gap-1.5 flex-wrap">
                    <span>{t('rateConvertedLabel')}</span>
                    <PriceTag
                      amountInINR={commercials.nightlyRateUsd}
                      sourceCurrency="USD"
                      size="xs"
                      showCode
                      className="font-semibold text-surface-800"
                    />
                  </p>
                )}
              </div>

              {/* Facilitation Fee (%) */}
              <Input
                label={t('feeLabel')}
                type="number"
                step="0.1"
                min="0"
                max="100"
                icon={<Percent className="w-4 h-4" />}
                value={commissionPercent}
                onChange={(e) => {
                  feeEditedByUserRef.current = true;
                  setCommissionPercent(e.target.value);
                  clearFieldError('commissionPercent');
                }}
                helperText={`${t('feeSystemDefault', { rate: defaultSystemFee })} — ${t('feeHelper')}`}
                error={errors.commissionPercent}
                className="tabular-nums font-semibold"
              />

              {/* Star Rating */}
              <div className="space-y-2">
                <Input
                  label={t('starLabel')}
                  type="number"
                  step="0.1"
                  min="1"
                  max="5"
                  icon={<Star className="w-4 h-4" />}
                  value={starRating}
                  onChange={(e) => {
                    setStarRating(e.target.value);
                    clearFieldError('starRating');
                  }}
                  error={errors.starRating}
                  className="tabular-nums"
                />
                <div className="flex flex-wrap gap-1.5">
                  {STAR_PRESETS.map((preset) => {
                    const selected = Number(starRating) === Number(preset);
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setStarRating(preset);
                          clearFieldError('starRating');
                        }}
                        className={`px-2 py-1 rounded text-xs font-medium border tabular-nums transition-colors ${
                          selected
                            ? 'bg-warning-50 border-warning-300 text-warning-900'
                            : 'bg-surface-50 border-surface-200 text-surface-600 hover:bg-surface-100'
                        }`}
                      >
                        {preset} ★
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Live Economics Split */}
            <div className="p-4 bg-surface-50 border border-surface-200 rounded-lg space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-surface-600">
                  {t('breakdownHeading')}
                </span>
                <Badge variant="primary">USD</Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
                <div className="p-3 bg-white border border-surface-200 rounded-md">
                  <span className="text-xs text-surface-500 block">{t('patientRateRow')}</span>
                  <span className="text-base font-semibold text-surface-900 block mt-0.5">
                    ${commercials.nightlyRateUsd.toFixed(2)}
                  </span>
                </div>

                <div className="p-3 bg-white border border-surface-200 rounded-md">
                  <span className="text-xs text-surface-500 block">
                    {t('platformFeeRow', { pct: commercials.commissionPercent })}
                  </span>
                  <span className="text-base font-semibold text-primary-700 block mt-0.5">
                    +${commercials.commissionPerNightUsd.toFixed(2)}
                  </span>
                </div>

                <div className="p-3 bg-white border border-surface-200 rounded-md">
                  <span className="text-xs text-surface-500 block">{t('hotelNetRow')}</span>
                  <span className="text-base font-semibold text-success-700 block mt-0.5">
                    ${commercials.partnerNetPerNightUsd.toFixed(2)}
                  </span>
                </div>
              </div>

              {commercials.validRate && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-surface-200 text-xs">
                  <span className="font-medium text-surface-700">{t('fiveNightTitle')}</span>
                  <div className="flex flex-wrap items-center gap-3 tabular-nums text-surface-600">
                    <span className="font-semibold text-surface-900">
                      {t('fiveNightGross', { amount: `$${commercials.fiveNightGrossUsd.toFixed(2)}` })}
                    </span>
                    <span>
                      {t('fiveNightSplit', {
                        fee: `$${commercials.fiveNightCommissionUsd.toFixed(2)}`,
                        net: `$${commercials.fiveNightPartnerNetUsd.toFixed(2)}`,
                      })}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </Card>

          {/* 3. Medical & Hospitality Amenities */}
          <Card className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-surface-200">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-md bg-primary-50 text-primary-700 shrink-0" aria-hidden="true">
                  <HeartPulse className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-surface-900">{t('amenitiesTitle')}</h2>
                  <p className="text-xs text-surface-500 mt-0.5 leading-relaxed">{t('amenitiesDesc')}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={amenities.length > 0 ? 'primary' : 'default'}>
                  {t('selectedCount', { count: amenities.length })}
                </Badge>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setAmenities((prev) => Array.from(new Set([...prev, ...CLINICAL_ESSENTIALS])))
                  }
                >
                  {t('selectClinicalBasics')}
                </Button>
                {amenities.length > 0 && (
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAmenities([])}>
                    {t('clearAmenities')}
                  </Button>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-surface-500">
                  {t('clinicalGroupTitle')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {CLINICAL_HOTEL_AMENITIES.map((amenity) => {
                    const selected = amenities.includes(amenity);
                    return (
                      <button
                        key={amenity}
                        type="button"
                        onClick={() => toggleAmenity(amenity)}
                        aria-pressed={selected}
                        className={`min-h-[44px] px-3 py-2 rounded-md text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
                          selected
                            ? 'bg-primary-50 border-primary-300 text-primary-800'
                            : 'bg-white border-surface-300 text-surface-700 hover:bg-surface-50 hover:border-surface-400'
                        }`}
                      >
                        {selected && <Check className="w-3.5 h-3.5 text-primary-700 shrink-0" aria-hidden="true" />}
                        <span>{tProperty(`presetAmenities.${amenity}`)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-surface-500">
                  {t('hospitalityGroupTitle')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {HOSPITALITY_HOTEL_AMENITIES.map((amenity) => {
                    const selected = amenities.includes(amenity);
                    return (
                      <button
                        key={amenity}
                        type="button"
                        onClick={() => toggleAmenity(amenity)}
                        aria-pressed={selected}
                        className={`min-h-[44px] px-3 py-2 rounded-md text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
                          selected
                            ? 'bg-primary-50 border-primary-300 text-primary-800'
                            : 'bg-white border-surface-300 text-surface-700 hover:bg-surface-50 hover:border-surface-400'
                        }`}
                      >
                        {selected && <Check className="w-3.5 h-3.5 text-primary-700 shrink-0" aria-hidden="true" />}
                        <span>{tProperty(`presetAmenities.${amenity}`)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Amenity Input */}
              <div className="pt-2 flex flex-col sm:flex-row sm:items-end gap-2">
                <div className="flex-1">
                  <Input
                    id={customAmenityId}
                    label={t('customAmenityLabel')}
                    value={customAmenityInput}
                    onChange={(e) => setCustomAmenityInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomAmenity();
                      }
                    }}
                    placeholder={t('customAmenityPlaceholder')}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleAddCustomAmenity}
                  className="shrink-0"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{t('addAmenityBtn')}</span>
                </Button>
              </div>

              {customSelectedAmenities.length > 0 && (
                <div className="pt-1 space-y-2">
                  <p className="text-xs font-medium text-surface-600">
                    {t('selectedAmenitiesTitle', { count: customSelectedAmenities.length })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {customSelectedAmenities.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1.5 ps-3 pe-1.5 py-1.5 bg-surface-100 border border-surface-300 text-surface-800 rounded-md text-xs font-medium"
                      >
                        <span>{translateAmenity(item)}</span>
                        <button
                          type="button"
                          onClick={() => toggleAmenity(item)}
                          aria-label={t('removeAmenityAria', { name: item })}
                          className="p-1 text-surface-500 hover:text-danger-700 rounded transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Card>

          {/* 4. Photo Gallery & Cover Photo Manager */}
          <Card className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-surface-200">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-md bg-primary-50 text-primary-700 shrink-0" aria-hidden="true">
                  <Camera className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-surface-900">{t('galleryTitle')}</h2>
                  <p className="text-xs text-surface-500 mt-0.5 leading-relaxed">{t('galleryDesc')}</p>
                </div>
              </div>

              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setShowBulkPaste((prev) => !prev)}
              >
                <ImagePlus className="w-4 h-4" aria-hidden="true" />
                <span>{showBulkPaste ? t('bulkCloseBtn') : t('bulkToggleBtn')}</span>
              </Button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end gap-2">
              <div className="flex-1">
                <Input
                  id={photoUrlId}
                  label={t('photoUrlLabel')}
                  type="url"
                  value={photoUrlInput}
                  onChange={(e) => setPhotoUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSinglePhoto();
                    }
                  }}
                  placeholder={t('photoUrlPlaceholder')}
                  error={errors.images}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={handleAddSinglePhoto}
                className="shrink-0"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{t('addPhotoBtn')}</span>
              </Button>
            </div>

            {showBulkPaste && (
              <div className="p-4 bg-surface-50 border border-surface-200 rounded-lg space-y-3">
                <label htmlFor={bulkUrlsId} className="block text-[13px] font-medium text-surface-700">
                  {t('bulkLabel')}
                </label>
                <textarea
                  id={bulkUrlsId}
                  rows={3}
                  value={bulkUrlsText}
                  onChange={(e) => setBulkUrlsText(e.target.value)}
                  placeholder={t('bulkPlaceholder')}
                  className="w-full px-3 py-2 bg-white border border-surface-400 rounded-md text-xs font-mono text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                />
                <div className="flex justify-end">
                  <Button type="button" size="sm" onClick={handleApplyBulkPhotos}>
                    {t('applyBulkBtn')}
                  </Button>
                </div>
              </div>
            )}

            {/* Curated Sample Photos Quick Bar */}
            <div className="space-y-2">
              <span className="text-xs font-medium text-surface-600 block">
                {t('starterPhotosLabel')}
              </span>
              <div className="flex flex-wrap gap-2">
                {CURATED_HOTEL_PHOTOS.map((preset) => {
                  const selected = images.includes(preset.url);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleToggleCuratedPhoto(preset.url)}
                      aria-pressed={selected}
                      className={`min-h-[44px] ps-2 pe-3 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-2 transition-colors ${
                        selected
                          ? 'bg-primary-50 border-primary-300 text-primary-800'
                          : 'bg-white border-surface-300 text-surface-700 hover:bg-surface-50'
                      }`}
                    >
                      <span
                        className="w-6 h-6 rounded bg-surface-200 bg-cover bg-center shrink-0 border border-surface-200"
                        style={{ backgroundImage: `url("${preset.url}")` }}
                        aria-hidden="true"
                      />
                      <span>{t(`photoLabels.${preset.id}`)}</span>
                      {selected && <Check className="w-3.5 h-3.5 text-primary-700 shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {images.length === 0 ? (
              <div className="p-4 bg-surface-50 border border-dashed border-surface-300 rounded-lg text-xs text-surface-600 leading-relaxed">
                {t('galleryEmptyHint')}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {images.map((url, idx) => {
                  const safeImg = sanitizeHotelImageUrl(url);
                  const hasLoadError = Boolean(brokenImages[url]);
                  return (
                    <div
                      key={`${url}-${idx}`}
                      className="border border-surface-200 rounded-lg overflow-hidden bg-white flex flex-col"
                    >
                      <div className="relative aspect-[16/10] bg-surface-100 border-b border-surface-200 overflow-hidden">
                        {safeImg && (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={safeImg}
                            alt={`${name || 'Partner hotel'} #${idx + 1}`}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                            onError={() =>
                              setBrokenImages((prev) => ({ ...prev, [url]: true }))
                            }
                            onLoad={() =>
                              setBrokenImages((prev) => {
                                if (!prev[url]) return prev;
                                const next = { ...prev };
                                delete next[url];
                                return next;
                              })
                            }
                          />
                        )}
                        {idx === 0 && (
                          <span className="absolute top-2.5 start-2.5 px-2 py-0.5 rounded bg-primary-700 text-white text-xs font-medium shadow-2xs">
                            {t('coverBadge')}
                          </span>
                        )}
                        {hasLoadError && (
                          <span className="absolute bottom-2.5 start-2.5 end-2.5 px-2 py-1 rounded bg-danger-50/95 border border-danger-200 text-danger-800 text-xs font-medium flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{t('imageLoadError')}</span>
                          </span>
                        )}
                      </div>

                      <div className="p-3 flex items-center justify-between gap-2 bg-surface-50/60">
                        <span className="text-xs font-mono text-surface-500 truncate flex-1">
                          {url}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {idx > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => handleSetCoverPhoto(idx)}
                            >
                              {t('setCoverBtn')}
                            </Button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(idx)}
                            aria-label={t('removePhotoAria', { index: idx + 1 })}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-surface-300 bg-white text-danger-700 hover:bg-danger-50 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* 5. Concierge Desk & Recovery Overview */}
          <Card className="space-y-5">
            <SectionHeader
              icon={<FileText className="w-4 h-4" />}
              title={t('conciergeTitle')}
              description={t('conciergeDesc')}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <PhoneInput
                label={t('phoneLabel')}
                countryCode={phoneCountryCode}
                onCountryCodeChange={setPhoneCountryCode}
                phoneNumber={phoneNumber}
                onPhoneNumberChange={setPhoneNumber}
                placeholder={t('phonePlaceholder')}
              />

              <Input
                label={t('emailLabel')}
                type="email"
                icon={<Mail className="w-4 h-4" />}
                value={contactEmail}
                onChange={(e) => {
                  setContactEmail(e.target.value);
                  clearFieldError('contactEmail');
                }}
                placeholder={t('emailPlaceholder')}
                error={errors.contactEmail}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={descId} className="block text-[13px] font-medium text-surface-700">
                  {t('descLabel')}
                </label>
                <span className="text-xs text-surface-500 tabular-nums">
                  {t('charCount', { count: description.length })}
                </span>
              </div>
              <textarea
                id={descId}
                rows={4}
                maxLength={5000}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  clearFieldError('description');
                }}
                placeholder={t('descPlaceholder')}
                aria-invalid={errors.description ? 'true' : 'false'}
                className={`w-full px-3 py-2.5 bg-white border rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors ${
                  errors.description ? 'border-danger-500' : 'border-surface-400 hover:border-surface-600'
                }`}
              />
              {errors.description && (
                <p role="alert" className="text-[13px] text-danger-600 font-medium">
                  {errors.description}
                </p>
              )}
            </div>
          </Card>

          {/* 6. Listing Visibility Upon Registration */}
          <Card className="space-y-4">
            <h2 className="text-base font-semibold text-surface-900">{t('visibilityTitle')}</h2>

            <div role="radiogroup" aria-label={t('visibilityTitle')} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                role="radio"
                aria-checked={isActive}
                onClick={() => setIsActive(true)}
                className={`p-4 rounded-lg border text-start transition-colors flex items-start gap-3 ${
                  isActive
                    ? 'bg-primary-50/70 border-primary-500 ring-1 ring-primary-500'
                    : 'bg-white border-surface-300 hover:bg-surface-50'
                }`}
              >
                <Eye
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    isActive ? 'text-primary-700' : 'text-surface-500'
                  }`}
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <span className="text-sm font-semibold text-surface-900 block">
                    {t('visibilityActiveTitle')}
                  </span>
                  <span className="text-xs text-surface-600 leading-relaxed block">
                    {t('visibilityActiveDesc')}
                  </span>
                </div>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={!isActive}
                onClick={() => setIsActive(false)}
                className={`p-4 rounded-lg border text-start transition-colors flex items-start gap-3 ${
                  !isActive
                    ? 'bg-surface-100 border-surface-500 ring-1 ring-surface-500'
                    : 'bg-white border-surface-300 hover:bg-surface-50'
                }`}
              >
                <EyeOff
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    !isActive ? 'text-surface-800' : 'text-surface-500'
                  }`}
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <span className="text-sm font-semibold text-surface-900 block">
                    {t('visibilityDraftTitle')}
                  </span>
                  <span className="text-xs text-surface-600 leading-relaxed block">
                    {t('visibilityDraftDesc')}
                  </span>
                </div>
              </button>
            </div>
          </Card>
        </div>

        {/* Right Sticky Sidebar: Live Card Preview + Readiness + Actions */}
        <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
          <div className="space-y-2.5">
            <div>
              <h2 className="text-sm font-semibold text-surface-900">{t('previewTitle')}</h2>
              <p className="text-xs text-surface-500">{t('previewSubtitle')}</p>
            </div>

            <HotelDirectoryPreviewCard
              name={name}
              city={city}
              address={address}
              linkedHospitalName={selectedHospital?.name}
              distanceKm={distanceKm.trim() === '' ? 2.0 : Number(distanceKm)}
              starRating={starRating.trim() === '' ? 4.5 : Number(starRating)}
              nightlyRateUsd={commercials.nightlyRateUsd}
              commissionPercent={commercials.commissionPercent}
              amenities={amenities}
              coverImageUrl={images[0]}
              description={description}
              isActive={isActive}
            />
          </div>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-surface-900">{t('checklistTitle')}</h2>
            <ul className="space-y-2">
              {checklistItems.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 min-w-0">
                    {item.done ? (
                      <CheckCircle2 className="w-4 h-4 text-success-600 shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="w-4 h-4 text-surface-300 shrink-0" aria-hidden="true" />
                    )}
                    <span className={item.done ? 'text-surface-900 font-medium truncate' : 'text-surface-600 truncate'}>
                      {item.label}
                    </span>
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-xs font-medium shrink-0 ${
                      item.required
                        ? 'bg-primary-50 text-primary-700'
                        : 'bg-surface-100 text-surface-600'
                    }`}
                  >
                    {item.required ? t('requiredTag') : t('recommendedTag')}
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="space-y-3">
            <Button
              type="submit"
              fullWidth
              size="lg"
              isLoading={submitting}
              disabled={submitting}
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{submitting ? t('registeringBtn') : t('registerBtn')}</span>
            </Button>

            <Link
              href="/admin/accommodations"
              className="w-full min-h-[44px] inline-flex items-center justify-center px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-sm font-medium transition-colors"
            >
              {t('cancelBtn')}
            </Link>
          </Card>
        </div>
      </form>
    </div>
  );
}
