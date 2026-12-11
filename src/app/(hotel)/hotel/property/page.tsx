'use client';

/**
 * Afzal Healthcare — Partner Hotel Property & Rate Configuration
 * Edit public listing details, nightly USD rate, clinical amenities, and concierge contacts.
 */

import React, { useEffect, useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Building2, Check, Plus, Save, Star, X } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PriceTag } from '@/components/ui/PriceTag';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { translateApiError } from '@/lib/i18n/format';

interface HotelProperty {
  id: string;
  name: string;
  city: string;
  address: string;
  distanceKm: number;
  starRating: number;
  nightlyRateUsd: number;
  commissionPercent: number;
  amenities: string[] | null;
  images: string[] | null;
  description: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  isActive: boolean;
  nearHospital?: { id: string; name: string; city: string } | null;
  _count?: { bookings: number };
}

const PRESET_AMENITIES = [
  'Wheelchair Accessible',
  'ICU Nurse On-Call',
  'Halal Certified Kitchen',
  'Airport Ambulance Shuttle',
  'Post-Op Recliner Beds',
  'Oxygen Cylinder Support',
  'HEPA-Filtered Rooms',
  '24/7 Duty Nurse',
  'Kitchenette',
  'Translator Support',
];

export default function HotelPropertyPage() {
  const t = useTranslations('portals.hotel.property');
  const tDash = useTranslations('portals.hotel.dashboard');
  const tErrors = useTranslations('errors');

  const [hotel, setHotel] = useState<HotelProperty | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [description, setDescription] = useState('');
  const [amenities, setAmenities] = useState<string[]>([]);
  const [newAmenity, setNewAmenity] = useState('');
  const [imagesText, setImagesText] = useState('');
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);

  const phoneId = useId();
  const emailId = useId();
  const descId = useId();
  const amenityId = useId();
  const imagesId = useId();

  useEffect(() => {
    let active = true;
    fetch('/api/v1/hotel/property')
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success && json.data?.hotel) {
          const h = json.data.hotel as HotelProperty;
          const loadedAmenities = Array.isArray(h.amenities) ? h.amenities : [];
          const loadedImages = Array.isArray(h.images) ? h.images.join('\n') : '';
          setHotel(h);
          setContactPhone(h.contactPhone || '');
          setContactEmail(h.contactEmail || '');
          setDescription(h.description || '');
          setAmenities(loadedAmenities);
          setImagesText(loadedImages);
          setSavedSnapshot(
            JSON.stringify({
              contactPhone: (h.contactPhone || '').trim(),
              contactEmail: (h.contactEmail || '').trim(),
              description: (h.description || '').trim(),
              amenities: loadedAmenities,
              imagesText: loadedImages,
            })
          );
        } else {
          toast.error(translateApiError(json.error, tErrors, t('loadError')));
        }
      })
      .catch(() => {
        if (active) toast.error(t('networkError'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t, tErrors]);

  const toggleAmenity = (label: string) => {
    setAmenities((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const handleAddCustomAmenity = () => {
    const trimmed = newAmenity.trim();
    if (!trimmed) return;
    if (!amenities.includes(trimmed)) {
      setAmenities((prev) => [...prev, trimmed]);
    }
    setNewAmenity('');
  };

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        contactPhone: contactPhone.trim(),
        contactEmail: contactEmail.trim(),
        description: description.trim(),
        amenities,
        imagesText,
      }),
    [contactPhone, contactEmail, description, amenities, imagesText]
  );

  const isDirty =
    Boolean(hotel) &&
    !saving &&
    savedSnapshot !== null &&
    currentSnapshot !== savedSnapshot;

  useUnsavedChangesGuard(
    isDirty,
    t('unsavedWarning')
  );

  const executeSave = async () => {
    setSaving(true);
    try {
      const images = imagesText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      const res = await fetch('/api/v1/hotel/property', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactPhone: contactPhone.trim() || null,
          contactEmail: contactEmail.trim() || null,
          description: description.trim() || null,
          amenities,
          images,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(translateApiError(json.error, tErrors, t('saveError')));
        return;
      }
      if (json.data?.hotel) {
        setHotel((prev) => ({ ...(prev ?? ({} as HotelProperty)), ...(json.data.hotel as HotelProperty) }));
      }
      setSavedSnapshot(currentSnapshot);
      toast.success(t('saveSuccess'));
    } catch {
      toast.error(t('saveNetworkError'));
    } finally {
      setSaving(false);
      setConfirmSaveOpen(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setConfirmSaveOpen(true);
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-16 bg-surface-150 rounded-lg animate-pulse" />
        <div className="h-96 bg-surface-150 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (!hotel) {
    return (
      <Card>
        <EmptyState
          title={t('notFoundTitle')}
          description={t('notFoundDesc')}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        breadcrumbs={[
          { label: tDash('breadcrumbDesk'), href: '/hotel/dashboard' },
          { label: t('breadcrumbProperty') },
        ]}
      />

      <Card className="bg-surface-50/70">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-primary-50 border border-primary-200 flex items-center justify-center text-primary-700">
              <Building2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-surface-900">{hotel.name}</h2>
                <Badge variant={hotel.isActive ? 'success' : 'default'} dot>
                  {hotel.isActive ? t('listedBadge') : t('pausedBadge')}
                </Badge>
              </div>
              <p className="text-xs text-surface-600">
                {hotel.city}
                {hotel.nearHospital
                  ? ` · ${t('distanceFrom', {
                      distance: hotel.distanceKm,
                      hospital: hotel.nearHospital.name,
                    })}`
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-surface-600">
            <div className="inline-flex items-center gap-1 font-semibold text-surface-800">
              <Star className="w-4 h-4 text-warning-600 fill-warning-500" aria-hidden="true" />
              <span>{t('verifiedRating', { rating: hotel.starRating.toFixed(1) })}</span>
            </div>
            <div className="px-3 py-1.5 rounded-md bg-white border border-surface-200 font-medium text-surface-800">
              {t('contractedFeeLabel')} <span className="font-bold">{hotel.commissionPercent}%</span>
            </div>
            {hotel._count && (
              <div className="px-3 py-1.5 rounded-md bg-white border border-surface-200 font-medium text-surface-800 tabular-nums">
                {t('historicalStays', { count: hotel._count.bookings })}
              </div>
            )}
          </div>
        </div>
      </Card>

      <Card>
        <form onSubmit={handleSave} className="space-y-6">
          <div className="rounded-md bg-surface-50 border border-surface-200 p-4 space-y-3">
            <p className="text-xs text-surface-600">{t('contractedTermsNotice')}</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
              <div>
                <p className="text-xs font-medium text-surface-500">{t('nameLabel')}</p>
                <p className="font-semibold text-surface-900 mt-0.5">{hotel.name}</p>
              </div>
              <div>
                <p className="text-xs font-medium text-surface-500">{t('rateLabel')}</p>
                <div className="font-semibold text-surface-900 mt-0.5">
                  <PriceTag amountInINR={hotel.nightlyRateUsd} sourceCurrency="USD" size="sm" showCode />
                </div>
              </div>
              <div>
                <p className="text-xs font-medium text-surface-500">{t('addressLabel')}</p>
                <p className="text-surface-800 mt-0.5">{hotel.address}</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={phoneId} className="block text-xs font-medium text-surface-700">
                {t('phoneLabel')}
              </label>
              <input
                id={phoneId}
                type="text"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={emailId} className="block text-xs font-medium text-surface-700">
                {t('emailLabel')}
              </label>
              <input
                id={emailId}
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={descId} className="block text-xs font-medium text-surface-700">
              {t('overviewLabel')}
            </label>
            <textarea
              id={descId}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>

          <div className="space-y-3 pt-2 border-t border-surface-200">
            <p className="text-xs font-semibold text-surface-800">{t('amenitiesHeading')}</p>
            <div className="flex flex-wrap gap-2">
              {PRESET_AMENITIES.map((item) => {
                const selected = amenities.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleAmenity(item)}
                    className={`inline-flex items-center gap-1.5 min-h-10 px-3 rounded-md text-xs font-medium border transition-colors ${
                      selected
                        ? 'bg-primary-50 border-primary-300 text-primary-800'
                        : 'bg-white border-surface-300 text-surface-600 hover:bg-surface-50'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />}
                    <span>{t(`presetAmenities.${item}`)}</span>
                  </button>
                );
              })}
            </div>

            {amenities.filter((a) => !PRESET_AMENITIES.includes(a)).length > 0 && (
              <div className="flex flex-wrap gap-2">
                {amenities
                  .filter((a) => !PRESET_AMENITIES.includes(a))
                  .map((custom) => (
                    <span
                      key={custom}
                      className="inline-flex items-center gap-1.5 min-h-11 ps-3 pe-1 rounded-md text-xs font-medium bg-surface-100 border border-surface-300 text-surface-800"
                    >
                      <span>{custom}</span>
                      <button
                        type="button"
                        onClick={() => toggleAmenity(custom)}
                        aria-label={t('removeAmenityAria', { name: custom })}
                        className="inline-flex items-center justify-center min-h-10 min-w-10 p-1.5 rounded-md text-surface-500 hover:text-surface-900 hover:bg-surface-200 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
              </div>
            )}

            <div className="flex gap-2 max-w-md">
              <div className="flex-1">
                <label htmlFor={amenityId} className="sr-only">
                  {t('customAmenitySrLabel')}
                </label>
                <input
                  id={amenityId}
                  type="text"
                  placeholder={t('customAmenityPlaceholder')}
                  value={newAmenity}
                  onChange={(e) => setNewAmenity(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomAmenity();
                    }
                  }}
                  className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
                />
              </div>
              <Button type="button" variant="secondary" onClick={handleAddCustomAmenity}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{t('addBtn')}</span>
              </Button>
            </div>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-surface-200">
            <label htmlFor={imagesId} className="block text-xs font-medium text-surface-700">
              {t('imagesLabel')}
            </label>
            <textarea
              id={imagesId}
              rows={3}
              value={imagesText}
              onChange={(e) => setImagesText(e.target.value)}
              className="w-full px-3 py-2 border border-surface-400 rounded-md text-xs font-mono text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>

          <div className="flex justify-end pt-3 border-t border-surface-200">
            <Button type="submit" isLoading={saving}>
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{t('saveButton')}</span>
            </Button>
          </div>
        </form>
      </Card>

      <ConfirmDialog
        open={confirmSaveOpen}
        title={`${t('saveButton')}?`}
        message={t('subtitle')}
        details={[
          {
            label: t('confirmModal.propertyNameLabel'),
            value: `${hotel.name} (${hotel.city})`,
          },
          {
            label: t('phoneLabel'),
            value: contactPhone.trim() || '—',
          },
          {
            label: t('amenitiesHeading'),
            value: String(amenities.length),
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel={t('saveButton')}
        variant="primary"
        loading={saving}
        onConfirm={() => void executeSave()}
        onCancel={() => {
          if (!saving) setConfirmSaveOpen(false);
        }}
      />
    </div>
  );
}
