'use client';

/**
 * Afzal Healthcare — Partner Hotel Property Profile & Visual Directory Workbench
 * Displays admin-governed commercial terms alongside interactive hospitality updates:
 * PhoneInput concierge contacts, categorized medical/cultural amenities,
 * visual photo gallery with cover ordering, and a live Patient Directory Card preview.
 */

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  Building2,
  Camera,
  Check,
  ImagePlus,
  MapPin,
  Phone,
  Plus,
  Save,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PhoneInput, COUNTRY_CODES } from '@/components/ui/PhoneInput';
import { PriceTag } from '@/components/ui/PriceTag';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormSectionCard } from '@/components/ui/FormSectionCard';
import { toast } from '@/components/ui/Toast';
import { HotelDirectoryPreviewCard } from '@/components/accommodations/HotelDirectoryPreviewCard';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { translateApiError } from '@/lib/i18n/format';
import {
  CLINICAL_HOTEL_AMENITIES,
  CURATED_HOTEL_PHOTOS,
  HOSPITALITY_HOTEL_AMENITIES,
  PRESET_HOTEL_AMENITIES,
  combineInternationalPhone,
  parseInternationalPhone,
  sanitizeHotelImageUrl,
} from '@/lib/validation/hotel-form';

interface HotelProperty {
  id: string;
  name: string;
  city: string;
  address: string;
  distanceKm: number;
  starRating: number;
  nightlyRateUsd: number;
  commissionPercent: number;
  amenities: string[];
  images: string[];
  description: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  isActive: boolean;
  nearHospital?: {
    id: string;
    name: string;
    city: string;
  } | null;
  _count: {
    bookings: number;
  };
}

const PRESET_SET = new Set<string>(PRESET_HOTEL_AMENITIES);

export default function HotelPropertyPage() {
  const t = useTranslations('portals.hotel.property');
  const tNav = useTranslations('portals.hotel.nav');
  const tErrors = useTranslations('errors');

  const [property, setProperty] = useState<HotelProperty | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [phoneCountryCode, setPhoneCountryCode] = useState('+91');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [description, setDescription] = useState('');
  const [amenities, setAmenities] = useState<string[]>([]);
  const [customAmenity, setCustomAmenity] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  const [photoError, setPhotoError] = useState('');

  const [savedSnapshot, setSavedSnapshot] = useState<string>('');

  const emailInputId = useId();
  const descriptionInputId = useId();
  const customAmenityInputId = useId();
  const photoUrlInputId = useId();

  const buildSnapshot = (state: {
    phoneCountryCode: string;
    phoneNumber: string;
    contactEmail: string;
    description: string;
    amenities: string[];
    images: string[];
  }) => JSON.stringify(state);

  const loadProperty = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/v1/hotel/property');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.data?.hotel) {
        const h = json.data.hotel as HotelProperty;
        const parsedPhone = parseInternationalPhone(h.contactPhone || '', COUNTRY_CODES);
        const nextAmenities = Array.isArray(h.amenities) ? h.amenities : [];
        const nextImages = Array.isArray(h.images) ? h.images : [];
        const nextDescription = h.description || '';
        const nextEmail = h.contactEmail || '';

        setProperty(h);
        setPhoneCountryCode(parsedPhone.countryCode);
        setPhoneNumber(parsedPhone.nationalNumber);
        setContactEmail(nextEmail);
        setDescription(nextDescription);
        setAmenities(nextAmenities);
        setImages(nextImages);

        setSavedSnapshot(
          buildSnapshot({
            phoneCountryCode: parsedPhone.countryCode,
            phoneNumber: parsedPhone.nationalNumber,
            contactEmail: nextEmail,
            description: nextDescription,
            amenities: nextAmenities,
            images: nextImages,
          })
        );
      } else {
        const msg = translateApiError(json.error, tErrors, t('loadError'));
        setErrorMessage(msg);
        toast.error(msg);
      }
    } catch {
      const msg = t('networkError');
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadProperty();
    });
  }, [loadProperty]);

  const currentSnapshot = useMemo(
    () =>
      buildSnapshot({
        phoneCountryCode,
        phoneNumber,
        contactEmail,
        description,
        amenities,
        images,
      }),
    [amenities, contactEmail, description, images, phoneCountryCode, phoneNumber]
  );

  const isDirty = Boolean(property && savedSnapshot && currentSnapshot !== savedSnapshot);
  useUnsavedChangesGuard(isDirty && !saving, t('unsavedWarning'));

  const toggleAmenity = (item: string) => {
    setAmenities((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  };

  const addCustomAmenity = () => {
    const trimmed = customAmenity.trim();
    if (!trimmed) return;
    if (!amenities.includes(trimmed)) {
      setAmenities((prev) => [...prev, trimmed]);
    }
    setCustomAmenity('');
  };

  const addPhotoUrl = (rawUrl: string) => {
    setPhotoError('');
    const safeUrl = sanitizeHotelImageUrl(rawUrl);
    if (!safeUrl) {
      setPhotoError(t('invalidPhotoUrlError'));
      return;
    }
    if (images.includes(safeUrl)) {
      setPhotoError(t('duplicatePhotoError'));
      return;
    }
    setImages((prev) => [...prev, safeUrl]);
    setPhotoUrlInput('');
  };

  const setAsCoverPhoto = (index: number) => {
    if (index <= 0 || index >= images.length) return;
    setImages((prev) => {
      const selected = prev[index];
      return [selected, ...prev.filter((_, i) => i !== index)];
    });
  };

  const removePhoto = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!property) return;

    setSaving(true);
    try {
      const combinedPhone = combineInternationalPhone(phoneCountryCode, phoneNumber);
      const res = await fetch('/api/v1/hotel/property', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hotelId: property.id,
          contactPhone: combinedPhone || '',
          contactEmail: contactEmail.trim(),
          description: description.trim(),
          amenities,
          images,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json.error, tErrors, t('saveError')));
        return;
      }
      const updated = json.data.hotel as HotelProperty;
      setProperty((prev) => (prev ? { ...prev, ...updated } : updated));
      setSavedSnapshot(currentSnapshot);
      toast.success(t('saveSuccess'));
    } catch {
      toast.error(t('saveNetworkError'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div role="status" aria-busy="true" aria-label={t('title')} className="space-y-6">
        <div className="h-16 bg-surface-150 rounded-lg animate-pulse" />
        <div className="h-28 bg-surface-150 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-96 bg-surface-150 rounded-lg animate-pulse" />
          <div className="lg:col-span-5 h-96 bg-surface-150 rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  if (errorMessage && !property) {
    return (
      <Card className="p-5 border-danger-200 bg-danger-50/50">
        <div role="alert" className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm font-medium text-danger-800">{errorMessage}</p>
          <Button size="sm" variant="secondary" onClick={() => void loadProperty()}>
            {t('retry')}
          </Button>
        </div>
      </Card>
    );
  }

  if (!property) {
    return (
      <Card>
        <EmptyState title={t('notFoundTitle')} description={t('notFoundDesc')} />
      </Card>
    );
  }

  const customAmenities = amenities.filter((item) => !PRESET_SET.has(item));

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: tNav('portalHomeLabel'), href: '/hotel/dashboard' },
          { label: t('breadcrumbProperty') },
        ]}
        actions={
          <Badge variant={property.isActive ? 'success' : 'default'} dot>
            {property.isActive ? t('listedBadge') : t('pausedBadge')}
          </Badge>
        }
      />

      {/* Admin-Governed Commercial Terms Summary */}
      <Card className="border-surface-200 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-surface-900">
                {t('contractedTermsHeading')}
              </h2>
              <Badge variant="default">{t('managedByAdminBadge')}</Badge>
            </div>
            <p className="text-xs text-surface-500 mt-1 leading-relaxed">
              {t('contractedTermsNotice')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="warning" dot>
              <Star className="w-3 h-3 me-1 fill-current" aria-hidden="true" />
              {t('verifiedRating', { rating: property.starRating })}
            </Badge>
            <Badge variant="default">
              {t('historicalStays', { count: property._count.bookings })}
            </Badge>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-surface-200 text-sm">
          <div>
            <span className="text-xs font-medium text-surface-500 block">
              {t('nameDetailLabel')}
            </span>
            <p className="font-semibold text-surface-900 mt-1">{property.name}</p>
          </div>

          <div>
            <span className="text-xs font-medium text-surface-500 block">
              {t('addressDetailLabel')}
            </span>
            <p className="font-medium text-surface-800 mt-1">
              {property.address}, {property.city}
            </p>
            {property.nearHospital && (
              <p className="text-xs text-primary-700 mt-0.5 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {t('distanceFrom', {
                    distance: property.distanceKm,
                    hospital: property.nearHospital.name,
                  })}
                </span>
              </p>
            )}
          </div>

          <div>
            <span className="text-xs font-medium text-surface-500 block">
              {t('rateDetailLabel')}
            </span>
            <div className="mt-1">
              <PriceTag amountInINR={property.nightlyRateUsd} sourceCurrency="USD" size="lg" />
            </div>
          </div>

          <div>
            <span className="text-xs font-medium text-surface-500 block">
              {t('contractedFeeLabel')}
            </span>
            <p className="font-semibold text-surface-900 mt-1 tabular-nums">
              {property.commissionPercent}%
            </p>
          </div>
        </div>
      </Card>

      {/* Main Property Workbench */}
      <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          <FormSectionCard
            icon={<Phone className="w-5 h-5" />}
            title={t('conciergeSectionHeading')}
            description={t('conciergeSectionDesc')}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <PhoneInput
                label={t('phoneLabel')}
                countryCode={phoneCountryCode}
                onCountryCodeChange={setPhoneCountryCode}
                phoneNumber={phoneNumber}
                onPhoneNumberChange={setPhoneNumber}
                placeholder="11 2611 0202"
              />
              <Input
                id={emailInputId}
                type="email"
                label={t('emailLabel')}
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="concierge@hotel.com"
              />
            </div>

            <div>
              <label
                htmlFor={descriptionInputId}
                className="block text-[13px] font-medium text-surface-700 mb-1.5"
              >
                {t('overviewLabel')}
              </label>
              <textarea
                id={descriptionInputId}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full p-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600 transition-colors leading-relaxed"
              />
            </div>
          </FormSectionCard>

          <FormSectionCard
            icon={<Sparkles className="w-5 h-5" />}
            title={t('amenitiesHeading')}
          >
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-surface-700 mb-2">
                  {t('clinicalAmenitiesLabel')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {CLINICAL_HOTEL_AMENITIES.map((amenity) => {
                    const active = amenities.includes(amenity);
                    return (
                      <button
                        key={amenity}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleAmenity(amenity)}
                        className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-md text-xs font-medium border transition-colors ${
                          active
                            ? 'bg-primary-50 border-primary-600 text-primary-800'
                            : 'bg-white border-surface-300 text-surface-700 hover:bg-surface-50'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />}
                        <span>{t(`presetAmenities.${amenity}`)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-surface-200">
                <p className="text-xs font-semibold text-surface-700 mb-2">
                  {t('hospitalityAmenitiesLabel')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {HOSPITALITY_HOTEL_AMENITIES.map((amenity) => {
                    const active = amenities.includes(amenity);
                    return (
                      <button
                        key={amenity}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleAmenity(amenity)}
                        className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-md text-xs font-medium border transition-colors ${
                          active
                            ? 'bg-primary-50 border-primary-600 text-primary-800'
                            : 'bg-white border-surface-300 text-surface-700 hover:bg-surface-50'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />}
                        <span>{t(`presetAmenities.${amenity}`)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-surface-200 space-y-2.5">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="flex-1">
                    <label htmlFor={customAmenityInputId} className="sr-only">
                      {t('customAmenitySrLabel')}
                    </label>
                    <input
                      id={customAmenityInputId}
                      type="text"
                      placeholder={t('customAmenityPlaceholder')}
                      value={customAmenity}
                      onChange={(e) => setCustomAmenity(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomAmenity();
                        }
                      }}
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-surface-400 hover:border-surface-600 focus:border-primary-600 focus:outline-none rounded-md text-surface-900 placeholder:text-surface-500 transition-colors"
                    />
                  </div>
                  <Button type="button" variant="secondary" onClick={addCustomAmenity}>
                    <Plus className="w-4 h-4 me-1" aria-hidden="true" />
                    {t('addBtn')}
                  </Button>
                </div>

                {customAmenities.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {customAmenities.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1.5 ps-3 pe-1.5 min-h-[44px] rounded-md bg-surface-100 border border-surface-200 text-xs font-medium text-surface-800"
                      >
                        <span>{item}</span>
                        <button
                          type="button"
                          onClick={() => toggleAmenity(item)}
                          aria-label={t('removeAmenityAria', { name: item })}
                          className="min-h-11 min-w-11 inline-flex items-center justify-center rounded text-surface-500 hover:text-danger-600 hover:bg-white transition-colors"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </FormSectionCard>

          {/* Interactive Photo Gallery & Cover Ordering */}
          <FormSectionCard
            icon={<Camera className="w-5 h-5" />}
            title={t('galleryHeading')}
            description={t('galleryDesc')}
            headerActions={
              <Badge variant="default">
                {t('photoCountBadge', { count: images.length })}
              </Badge>
            }
          >
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-2 items-start">
                <div className="flex-1 w-full">
                  <Input
                    id={photoUrlInputId}
                    label={t('addPhotoUrlLabel')}
                    placeholder={t('addPhotoPlaceholder')}
                    value={photoUrlInput}
                    onChange={(e) => {
                      setPhotoUrlInput(e.target.value);
                      if (photoError) setPhotoError('');
                    }}
                    error={photoError || undefined}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => addPhotoUrl(photoUrlInput)}
                  className="sm:mt-6 shrink-0"
                >
                  <ImagePlus className="w-4 h-4 me-1.5" aria-hidden="true" />
                  {t('addPhotoBtn')}
                </Button>
              </div>

              <div>
                <p className="text-xs font-medium text-surface-500 mb-2">
                  {t('curatedSamplesLabel')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {CURATED_HOTEL_PHOTOS.map((sample) => {
                    const added = images.includes(sample.url);
                    return (
                      <button
                        key={sample.id}
                        type="button"
                        disabled={added}
                        onClick={() => addPhotoUrl(sample.url)}
                        className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-md border text-xs font-medium transition-colors ${
                          added
                            ? 'bg-surface-100 border-surface-200 text-surface-400 cursor-not-allowed'
                            : 'bg-white border-surface-300 text-surface-700 hover:bg-surface-50'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t(`curatedPhotoNames.${sample.id}`)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {images.length === 0 ? (
                <div className="p-5 rounded-md bg-surface-50 border border-surface-200 text-xs text-surface-600">
                  {t('emptyGalleryNotice')}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {images.map((url, idx) => {
                    const isCover = idx === 0;
                    const safeThumb = sanitizeHotelImageUrl(url);
                    return (
                      <div
                        key={`${url}-${idx}`}
                        className="rounded-lg border border-surface-200 bg-white overflow-hidden"
                      >
                        <div className="relative h-36 bg-surface-100 border-b border-surface-200 overflow-hidden flex items-center justify-center">
                          {safeThumb && !failedImages[safeThumb] ? (
                            <img
                              src={safeThumb}
                              alt={`${property.name} ${idx + 1}`}
                              loading="lazy"
                              onError={() =>
                                setFailedImages((prev) => ({ ...prev, [safeThumb]: true }))
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Building2 className="w-8 h-8 text-surface-400" aria-hidden="true" />
                          )}
                          {isCover && (
                            <span className="absolute top-2.5 start-2.5 px-2 py-0.5 rounded bg-primary-700 text-white text-xs font-medium">
                              {t('coverBadge')}
                            </span>
                          )}
                        </div>
                        <div className="p-2.5 flex items-center justify-between gap-2">
                          {isCover ? (
                            <span className="text-xs font-medium text-primary-700 px-1">
                              {t('coverBadge')}
                            </span>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => setAsCoverPhoto(idx)}
                            >
                              {t('setCoverBtn')}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="text-danger-600 hover:bg-danger-50"
                            onClick={() => removePhoto(idx)}
                            aria-label={t('removePhotoAria', { index: idx + 1 })}
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </FormSectionCard>
        </div>

        {/* Sticky Patient Directory Card Preview & Save */}
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-surface-900 flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-primary-600" aria-hidden="true" />
              <span>{t('livePreviewHeading')}</span>
            </h2>
            <p className="text-xs text-surface-500">{t('livePreviewSubtitle')}</p>
          </div>

          <HotelDirectoryPreviewCard
            name={property.name}
            city={property.city}
            address={property.address}
            linkedHospitalName={property.nearHospital?.name}
            distanceKm={property.distanceKm}
            starRating={property.starRating}
            nightlyRateUsd={property.nightlyRateUsd}
            commissionPercent={property.commissionPercent}
            amenities={amenities}
            coverImageUrl={images[0]}
            description={description}
            isActive={property.isActive}
            showCommissionBadge={false}
          />

          <Button
            type="submit"
            isLoading={saving}
            disabled={!isDirty && !saving}
            className="w-full justify-center"
          >
            <Save className="w-4 h-4 me-1.5" aria-hidden="true" />
            {t('saveButton')}
          </Button>
        </div>
      </form>
    </div>
  );
}
