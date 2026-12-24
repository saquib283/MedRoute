'use client';

/**
 * Afzal Healthcare — Dedicated Partner Hotel Form Workspace (Create & Edit)
 * Full-featured multi-section workspace with hospital proximity linking,
 * USD tariff & service fee calculator, categorized recovery amenities,
 * direct drag-and-drop photo uploader with gallery carousel preview,
 * international concierge phone input, live directory preview, readiness checklist,
 * operational context summary (in edit mode), and commercial-change confirmation.
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  AlertCircle,
  ArrowLeft,
  Bed,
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
  Mail,
  MapPin,
  Percent,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PhoneInput, COUNTRY_CODES } from '@/components/ui/PhoneInput';
import { PriceTag } from '@/components/ui/PriceTag';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { HotelDirectoryPreviewCard } from '@/components/accommodations/HotelDirectoryPreviewCard';
import {
  AccommodationPhotoUploader,
  deleteUnsavedAccommodationUpload,
} from '@/components/accommodations/AccommodationPhotoUploader';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { translateApiError } from '@/lib/i18n/format';
import {
  CLINICAL_HOTEL_AMENITIES,
  HOSPITALITY_HOTEL_AMENITIES,
  PRESET_HOTEL_AMENITIES,
  calculateHotelCommercials,
  combineInternationalPhone,
  parseInternationalPhone,
  validatePartnerHotelDraft,
  type HotelFormFieldName,
} from '@/lib/validation/hotel-form';

interface HospitalOption {
  id: string;
  name: string;
  city: string;
  isActive?: boolean;
}

interface LinkedHotelStaff {
  id: string;
  fullName: string;
  email: string;
  isActive: boolean;
}

interface LoadedHotelRecord {
  id: string;
  name: string;
  city: string;
  address: string;
  nearHospitalId?: string | null;
  distanceKm: number;
  starRating: number;
  nightlyRateUsd: number | string;
  commissionPercent?: number | string;
  amenities?: string[] | null;
  images?: string[] | null;
  description?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  isActive?: boolean;
  nearHospital?: {
    id: string;
    name: string;
    city: string;
  } | null;
  _count?: {
    bookings: number;
  };
  staffUsers?: LinkedHotelStaff[];
}

interface HotelFormValues {
  name: string;
  city: string;
  address: string;
  nearHospitalId: string;
  distanceKm: string;
  starRating: string;
  nightlyRateUsd: string;
  commissionPercent: string;
  amenities: string[];
  images: string[];
  phoneCountryCode: string;
  phoneNumber: string;
  contactEmail: string;
  description: string;
  isActive: boolean;
}

export interface PartnerHotelFormProps {
  mode: 'create' | 'edit';
  hotelId?: string;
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

function buildDefaultCreateValues(feeRate: string): HotelFormValues {
  return {
    name: '',
    city: '',
    address: '',
    nearHospitalId: '',
    distanceKm: '1.5',
    starRating: '4.5',
    nightlyRateUsd: '',
    commissionPercent: feeRate,
    amenities: ['Wheelchair Accessible', 'Halal Certified Kitchen'],
    images: [],
    phoneCountryCode: '+91',
    phoneNumber: '',
    contactEmail: '',
    description: '',
    isActive: true,
  };
}

function hydrateValuesFromHotel(hotel: LoadedHotelRecord, fallbackFee: number): HotelFormValues {
  const parsedPhone = parseInternationalPhone(hotel.contactPhone || '', COUNTRY_CODES);
  return {
    name: hotel.name || '',
    city: hotel.city || '',
    address: hotel.address || '',
    nearHospitalId: hotel.nearHospitalId || hotel.nearHospital?.id || '',
    distanceKm: String(hotel.distanceKm ?? 1.5),
    starRating: String(hotel.starRating ?? 4.5),
    nightlyRateUsd: String(hotel.nightlyRateUsd ?? ''),
    commissionPercent: String(hotel.commissionPercent ?? fallbackFee),
    amenities: Array.isArray(hotel.amenities) ? hotel.amenities : [],
    images: Array.isArray(hotel.images) ? hotel.images : [],
    phoneCountryCode: parsedPhone.countryCode,
    phoneNumber: parsedPhone.nationalNumber,
    contactEmail: hotel.contactEmail || '',
    description: hotel.description || '',
    isActive: hotel.isActive !== false,
  };
}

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
        <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{title}</h2>
        <p className="text-[13px] text-surface-500 mt-0.5 leading-relaxed">{description}</p>
      </div>
    </div>
  );
}

export function PartnerHotelForm({ mode, hotelId }: PartnerHotelFormProps) {
  const isEdit = mode === 'edit';
  const router = useRouter();
  const t = useTranslations('clinical.accommodations.createPage');
  const tEdit = useTranslations('clinical.accommodations.editPage');
  const tAdmin = useTranslations('admin.layout');
  const tProperty = useTranslations('portals.hotel.property');
  const tErrors = useTranslations('errors');

  const descId = useId();
  const customAmenityId = useId();

  // Reference & loaded data
  const [hospitals, setHospitals] = useState<HospitalOption[]>([]);
  const [loadingHospitals, setLoadingHospitals] = useState(true);
  const [loadingHotel, setLoadingHotel] = useState(isEdit);
  const [loadError, setLoadError] = useState<'not_found' | 'network' | null>(null);
  const [loadedHotel, setLoadedHotel] = useState<LoadedHotelRecord | null>(null);
  const [defaultSystemFee, setDefaultSystemFee] = useState<number>(10);

  // Form fields
  const initialDefaults = useMemo(() => buildDefaultCreateValues('10'), []);
  const [name, setName] = useState(initialDefaults.name);
  const [city, setCity] = useState(initialDefaults.city);
  const [address, setAddress] = useState(initialDefaults.address);
  const [nearHospitalId, setNearHospitalId] = useState(initialDefaults.nearHospitalId);
  const [distanceKm, setDistanceKm] = useState(initialDefaults.distanceKm);
  const [starRating, setStarRating] = useState(initialDefaults.starRating);
  const [nightlyRateUsd, setNightlyRateUsd] = useState(initialDefaults.nightlyRateUsd);
  const [commissionPercent, setCommissionPercent] = useState(initialDefaults.commissionPercent);
  const [amenities, setAmenities] = useState<string[]>(initialDefaults.amenities);
  const [customAmenityInput, setCustomAmenityInput] = useState('');
  const [images, setImages] = useState<string[]>(initialDefaults.images);
  const [hasBrokenCover, setHasBrokenCover] = useState(false);
  const [phoneCountryCode, setPhoneCountryCode] = useState(initialDefaults.phoneCountryCode);
  const [phoneNumber, setPhoneNumber] = useState(initialDefaults.phoneNumber);
  const [contactEmail, setContactEmail] = useState(initialDefaults.contactEmail);
  const [description, setDescription] = useState(initialDefaults.description);
  const [isActive, setIsActive] = useState(initialDefaults.isActive);

  const [errors, setErrors] = useState<Partial<Record<HotelFormFieldName, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccessfully, setSubmittedSuccessfully] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  const [savedValues, setSavedValues] = useState<HotelFormValues>(initialDefaults);
  const [initialSnapshot, setInitialSnapshot] = useState<string>(() =>
    JSON.stringify(initialDefaults)
  );
  const feeEditedByUserRef = useRef(false);
  const sessionUploadsRef = useRef<string[]>([]);

  const applyFormValues = useCallback((vals: HotelFormValues) => {
    setName(vals.name);
    setCity(vals.city);
    setAddress(vals.address);
    setNearHospitalId(vals.nearHospitalId);
    setDistanceKm(vals.distanceKm);
    setStarRating(vals.starRating);
    setNightlyRateUsd(vals.nightlyRateUsd);
    setCommissionPercent(vals.commissionPercent);
    setAmenities(vals.amenities);
    setImages(vals.images);
    setPhoneCountryCode(vals.phoneCountryCode);
    setPhoneNumber(vals.phoneNumber);
    setContactEmail(vals.contactEmail);
    setDescription(vals.description);
    setIsActive(vals.isActive);
    setErrors({});
    setHasBrokenCover(false);
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    if (isEdit) {
      setLoadingHotel(true);
      setLoadError(null);
    }

    const requests: [
      Promise<unknown>,
      Promise<unknown>,
      Promise<{ status: number; json: Record<string, unknown> } | null>,
    ] = [
      fetch('/api/v1/admin/hospitals').then((r) => r.json()),
      fetch('/api/v1/admin/settings').then((r) => r.json()),
      isEdit && hotelId
        ? fetch(
            `/api/v1/accommodations?id=${encodeURIComponent(hotelId)}&includeInactive=true`
          ).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }))
        : Promise.resolve(null),
    ];

    const [hospitalsRes, settingsRes, hotelRes] = await Promise.allSettled(requests);

    if (
      hospitalsRes.status === 'fulfilled' &&
      (hospitalsRes.value as { success?: boolean; data?: { hospitals?: HospitalOption[] } })
        ?.success &&
      Array.isArray(
        (hospitalsRes.value as { data?: { hospitals?: HospitalOption[] } }).data?.hospitals
      )
    ) {
      const list = (
        (hospitalsRes.value as { data: { hospitals: HospitalOption[] } }).data.hospitals
      ).filter((h) => h.isActive !== false);
      setHospitals(list);
    }
    setLoadingHospitals(false);

    let resolvedDefaultFee = 10;
    if (
      settingsRes.status === 'fulfilled' &&
      (settingsRes.value as { success?: boolean; data?: { settings?: { defaultCommissionRate?: number } } })
        ?.success &&
      typeof (
        settingsRes.value as { data?: { settings?: { defaultCommissionRate?: number } } }
      ).data?.settings?.defaultCommissionRate === 'number'
    ) {
      resolvedDefaultFee = (
        settingsRes.value as { data: { settings: { defaultCommissionRate: number } } }
      ).data.settings.defaultCommissionRate;
      setDefaultSystemFee(resolvedDefaultFee);

      if (!isEdit && !feeEditedByUserRef.current) {
        const feeStr = String(resolvedDefaultFee);
        setCommissionPercent(feeStr);
        const updatedDefaults = buildDefaultCreateValues(feeStr);
        setSavedValues(updatedDefaults);
        setInitialSnapshot(JSON.stringify(updatedDefaults));
      }
    }

    if (isEdit) {
      if (hotelRes.status === 'rejected' || !hotelRes.value) {
        setLoadError('network');
        setLoadingHotel(false);
        return;
      }

      const { status, json } = hotelRes.value;
      const record = (json?.data as { hotel?: LoadedHotelRecord } | undefined)?.hotel;
      if (status === 404 || !record) {
        setLoadError(status === 404 ? 'not_found' : 'network');
        setLoadingHotel(false);
        return;
      }

      setLoadedHotel(record);
      const hydrated = hydrateValuesFromHotel(record, resolvedDefaultFee);
      applyFormValues(hydrated);
      setSavedValues(hydrated);
      setInitialSnapshot(JSON.stringify(hydrated));
      setLoadingHotel(false);
    }
  }, [isEdit, hotelId, applyFormValues]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadWorkspaceData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadWorkspaceData]);

  const currentValues: HotelFormValues = useMemo(
    () => ({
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

  const currentSnapshot = useMemo(() => JSON.stringify(currentValues), [currentValues]);
  const isDirty =
    !loadingHotel && !submitting && !submittedSuccessfully && currentSnapshot !== initialSnapshot;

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

  const hospitalSelectOptions = useMemo(() => {
    const opts = hospitals.map((h) => ({
      value: h.id,
      label: h.name,
      description: h.city,
    }));

    // Preserve currently linked hospital even if it was later deactivated
    if (
      loadedHotel?.nearHospital &&
      !opts.some((o) => o.value === loadedHotel.nearHospital!.id)
    ) {
      opts.unshift({
        value: loadedHotel.nearHospital.id,
        label: loadedHotel.nearHospital.name,
        description: loadedHotel.nearHospital.city,
      });
    }

    return [{ value: '', label: t('noLinkedHospital') }, ...opts];
  }, [hospitals, loadedHotel, t]);

  const selectedHospital = useMemo(() => {
    if (!nearHospitalId) return null;
    const match = hospitals.find((h) => h.id === nearHospitalId);
    if (match) return match;
    if (loadedHotel?.nearHospital?.id === nearHospitalId) {
      return loadedHotel.nearHospital;
    }
    return null;
  }, [hospitals, loadedHotel, nearHospitalId]);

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

  const cleanupUnsavedSessionUploads = (keepUrls: string[]) => {
    const keepSet = new Set(keepUrls);
    const toRemove = sessionUploadsRef.current.filter((url) => !keepSet.has(url));
    for (const url of toRemove) {
      void deleteUnsavedAccommodationUpload(url, '/api/v1/accommodations/media');
    }
    sessionUploadsRef.current = sessionUploadsRef.current.filter((url) => keepSet.has(url));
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
    setPhoneCountryCode('+91');
    setPhoneNumber('44 2815 2233');
    setContactEmail('concierge@tajconnemara-recovery.example');
    setDescription(t('sampleData.description'));
    setIsActive(true);
    setErrors({});
  };

  const handleResetOrDiscard = () => {
    feeEditedByUserRef.current = false;
    cleanupUnsavedSessionUploads(savedValues.images);
    applyFormValues(savedValues);
    setCustomAmenityInput('');
  };

  const commercialsOrVisibilityChanged = useMemo(() => {
    if (!isEdit) return false;
    return (
      Number(savedValues.nightlyRateUsd) !== Number(nightlyRateUsd) ||
      Number(savedValues.commissionPercent) !== Number(commissionPercent) ||
      savedValues.isActive !== isActive
    );
  }, [isEdit, savedValues, nightlyRateUsd, commissionPercent, isActive]);

  const executeSave = async () => {
    setSubmitting(true);
    try {
      const combinedPhone = combineInternationalPhone(phoneCountryCode, phoneNumber);
      const parsedFee = commissionPercent.trim() === '' ? undefined : Number(commissionPercent);

      const basePayload = {
        name: name.trim(),
        city: city.trim(),
        address: address.trim(),
        nearHospitalId: nearHospitalId || null,
        distanceKm: distanceKm.trim() === '' ? undefined : Number(distanceKm),
        starRating: starRating.trim() === '' ? undefined : Number(starRating),
        nightlyRateUsd: Number(nightlyRateUsd),
        ...(parsedFee !== undefined ? { commissionPercent: parsedFee } : {}),
        amenities,
        ...(isEdit ? { images } : images.length > 0 ? { images } : {}),
        description: description.trim() || null,
        contactPhone: combinedPhone,
        contactEmail: contactEmail.trim() || null,
        isActive,
      };

      const res = await fetch('/api/v1/accommodations', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isEdit ? { id: hotelId, ...basePayload } : basePayload),
      });

      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setSubmittedSuccessfully(true);
        setConfirmSaveOpen(false);
        const savedName = json.data?.hotel?.name || basePayload.name;
        if (isEdit) {
          toast.success(tEdit('successToast', { name: savedName }), tEdit('successTitle'));
        } else {
          const createdFee = json.data?.hotel?.commissionPercent ?? parsedFee ?? defaultSystemFee;
          toast.success(
            t('successToast', { name: savedName, fee: String(createdFee) }),
            t('successTitle')
          );
        }
        router.push('/admin/accommodations');
      } else {
        setConfirmSaveOpen(false);
        toast.error(
          translateApiError(
            json.error ?? json,
            tErrors,
            isEdit ? tEdit('submitFailedFallback') : t('submitFailedFallback')
          ),
          isEdit ? tEdit('submitFailedTitle') : t('submitFailedTitle')
        );
      }
    } catch (err) {
      setConfirmSaveOpen(false);
      toast.error(
        translateApiError(
          err,
          tErrors,
          isEdit ? tEdit('submitFailedFallback') : t('submitFailedFallback')
        ),
        isEdit ? tEdit('submitFailedTitle') : t('submitFailedTitle')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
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

    if (isEdit && commercialsOrVisibilityChanged) {
      setConfirmSaveOpen(true);
      return;
    }

    void executeSave();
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
      done: images.length > 0 && !hasBrokenCover,
      required: false,
    },
  ];

  // Loading state for Edit mode
  if (isEdit && loadingHotel) {
    return (
      <div role="status" aria-busy="true" aria-label={tEdit('loadingLabel')} className="space-y-6">
        <div className="h-16 bg-surface-150 rounded-lg animate-pulse" />
        <div className="h-20 bg-surface-150 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-5">
            <div className="h-72 bg-surface-150 rounded-lg animate-pulse" />
            <div className="h-64 bg-surface-150 rounded-lg animate-pulse" />
          </div>
          <div className="lg:col-span-4 h-96 bg-surface-150 rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  // Error / Not Found state for Edit mode
  if (isEdit && loadError) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={tEdit('notFoundTitle')}
          subtitle={tEdit('notFoundDesc')}
          breadcrumbs={[
            { label: t('breadcrumbAdmin'), href: '/admin/dashboard' },
            { label: t('breadcrumbDirectory'), href: '/admin/accommodations' },
            { label: tAdmin('breadcrumbs.editAccommodation') },
          ]}
        />
        <Card className="p-6 border-danger-200 bg-danger-50/40">
          <div role="alert" className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="text-[15px] font-semibold text-surface-900">
                  {loadError === 'not_found' ? tEdit('notFoundTitle') : tEdit('loadErrorTitle')}
                </h2>
                <p className="text-xs text-surface-600 mt-1">
                  {loadError === 'not_found' ? tEdit('notFoundDesc') : tEdit('loadErrorDesc')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {loadError === 'network' && (
                <Button type="button" variant="secondary" size="sm" onClick={() => void loadWorkspaceData()}>
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>{tEdit('retryBtn')}</span>
                </Button>
              )}
              <Link
                href="/admin/accommodations"
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 text-[13px] font-medium"
              >
                <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
                <span>{t('backToDirectory')}</span>
              </Link>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const staffUsers = loadedHotel?.staffUsers || [];
  const bookingsCount = loadedHotel?._count?.bookings ?? 0;

  const confirmDetails: ConfirmDialogDetail[] = isEdit
    ? [
        { label: tEdit('confirmHotelLabel'), value: name.trim() || loadedHotel?.name || '' },
        {
          label: t('rateLabel'),
          value:
            Number(savedValues.nightlyRateUsd) !== Number(nightlyRateUsd)
              ? `$${Number(savedValues.nightlyRateUsd)} → $${Number(nightlyRateUsd)}`
              : `$${Number(nightlyRateUsd)}`,
        },
        {
          label: t('feeLabel'),
          value:
            Number(savedValues.commissionPercent) !== Number(commissionPercent)
              ? `${Number(savedValues.commissionPercent)}% → ${Number(commissionPercent)}%`
              : `${Number(commissionPercent)}%`,
        },
        {
          label: tEdit('confirmVisibilityLabel'),
          value:
            savedValues.isActive !== isActive
              ? `${savedValues.isActive ? t('previewActive') : t('previewInactive')} → ${
                  isActive ? t('previewActive') : t('previewInactive')
                }`
              : isActive
                ? t('previewActive')
                : t('previewInactive'),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          isEdit
            ? tEdit('title', { name: loadedHotel?.name || name || t('previewPlaceholderName') })
            : t('title')
        }
        subtitle={isEdit ? tEdit('subtitle') : t('subtitle')}
        breadcrumbs={[
          { label: t('breadcrumbAdmin'), href: '/admin/dashboard' },
          { label: t('breadcrumbDirectory'), href: '/admin/accommodations' },
          {
            label: isEdit
              ? tAdmin('breadcrumbs.editAccommodation')
              : tAdmin('breadcrumbs.createAccommodation'),
          },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {!isEdit && (
              <Button type="button" variant="secondary" size="sm" onClick={handleLoadSample}>
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>{t('fillSampleBtn')}</span>
              </Button>
            )}
            {isDirty && (
              <Button type="button" variant="ghost" size="sm" onClick={handleResetOrDiscard}>
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>{isEdit ? tEdit('discardChangesBtn') : t('resetFormBtn')}</span>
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

      {/* Operational Context Strip (Edit Mode) */}
      {isEdit && loadedHotel && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-surface-200 border border-surface-200 rounded-lg overflow-hidden shadow-2xs">
          <div className="bg-white p-4 flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                {tEdit('statusStripLabel')}
              </span>
              <div className="mt-1.5">
                <Badge variant={loadedHotel.isActive !== false ? 'success' : 'default'} dot>
                  {loadedHotel.isActive !== false ? t('previewActive') : t('previewInactive')}
                </Badge>
              </div>
            </div>
            <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>

          <div className="bg-white p-4 flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                {tEdit('historicalStaysLabel')}
              </span>
              <p className="text-base font-bold text-surface-900 tabular-nums mt-1">
                {tEdit('historicalStaysCount', { count: bookingsCount })}
              </p>
            </div>
            <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
              <Bed className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>

          <div className="bg-white p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500 block">
                {tEdit('portalStaffLabel')}
              </span>
              {staffUsers.length > 0 ? (
                <p
                  className="text-xs font-medium text-surface-900 truncate mt-1.5"
                  title={staffUsers.map((s) => `${s.fullName} (${s.email})`).join(', ')}
                >
                  {tEdit('portalStaffCount', {
                    count: staffUsers.length,
                    primary: staffUsers[0].email,
                  })}
                </p>
              ) : (
                <p className="text-xs text-surface-500 mt-1.5">{tEdit('noPortalStaff')}</p>
              )}
            </div>
            <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
        </div>
      )}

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
            <div className="p-4 bg-surface-50 rounded-lg space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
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
                  <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('amenitiesTitle')}</h2>
                  <p className="text-[13px] text-surface-500 mt-0.5 leading-relaxed">{t('amenitiesDesc')}</p>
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
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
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
                <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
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

          {/* 4. Photo Gallery & Direct Uploader */}
          <Card className="space-y-5">
            <SectionHeader
              icon={<Camera className="w-4 h-4" />}
              title={t('galleryTitle')}
              description={t('galleryUploadDesc')}
            />

            <AccommodationPhotoUploader
              images={images}
              onChange={(next) => {
                setImages(next);
                clearFieldError('images');
              }}
              uploadEndpoint="/api/v1/accommodations/media"
              hotelId={hotelId}
              propertyName={name.trim() || loadedHotel?.name || t('previewPlaceholderName')}
              disabled={submitting}
              error={errors.images}
              onBrokenChange={setHasBrokenCover}
              onSessionUploadsChange={(urls) => {
                sessionUploadsRef.current = urls;
              }}
            />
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
                <label htmlFor={descId} className="block text-xs font-semibold text-surface-600">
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

          {/* 6. Listing Visibility */}
          <Card className="space-y-4">
            <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">
              {isEdit ? tEdit('visibilityTitle') : t('visibilityTitle')}
            </h2>

            <div
              role="radiogroup"
              aria-label={isEdit ? tEdit('visibilityTitle') : t('visibilityTitle')}
              className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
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
              <h2 className="text-[15px] font-semibold text-surface-900">{t('previewTitle')}</h2>
              <p className="text-[13px] text-surface-500">{t('previewSubtitle')}</p>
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
              images={images}
              description={description}
              isActive={isActive}
            />
          </div>

          <Card className="space-y-3">
            <h2 className="text-[15px] font-semibold text-surface-900">{t('checklistTitle')}</h2>
            <ul className="space-y-2">
              {checklistItems.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 min-w-0">
                    {item.done ? (
                      <CheckCircle2 className="w-4 h-4 text-success-600 shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="w-4 h-4 text-surface-300 shrink-0" aria-hidden="true" />
                    )}
                    <span
                      className={
                        item.done
                          ? 'text-surface-900 font-medium truncate'
                          : 'text-surface-600 truncate'
                      }
                    >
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
              disabled={submitting || (isEdit && !isDirty)}
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>
                {submitting
                  ? isEdit
                    ? tEdit('savingChangesBtn')
                    : t('registeringBtn')
                  : isEdit
                    ? tEdit('saveChangesBtn')
                    : t('registerBtn')}
              </span>
            </Button>

            {isEdit && isDirty && (
              <Button
                type="button"
                variant="secondary"
                fullWidth
                size="md"
                disabled={submitting}
                onClick={handleResetOrDiscard}
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>{tEdit('discardChangesBtn')}</span>
              </Button>
            )}

            <Link
              href="/admin/accommodations"
              className="w-full min-h-[44px] inline-flex items-center justify-center px-4 py-2 rounded-md bg-white hover:bg-surface-100 text-surface-700 border border-surface-400 hover:border-surface-600 text-sm font-medium transition-colors"
            >
              {t('cancelBtn')}
            </Link>
          </Card>
        </div>
      </form>

      {isEdit && (
        <ConfirmDialog
          open={confirmSaveOpen}
          title={tEdit('commercialConfirmTitle')}
          message={tEdit('commercialConfirmMsg')}
          details={confirmDetails}
          confirmLabel={tEdit('saveChangesBtn')}
          cancelLabel={t('cancelBtn')}
          variant="warning"
          loading={submitting}
          onConfirm={() => void executeSave()}
          onCancel={() => {
            if (!submitting) setConfirmSaveOpen(false);
          }}
        />
      )}
    </div>
  );
}

