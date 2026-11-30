'use client';

/**
 * Afzal Healthcare — Partner Hotel Property & Rate Configuration
 * Edit public listing details, nightly USD rate, clinical amenities, and concierge contacts.
 */

import React, { useEffect, useId, useMemo, useState } from 'react';
import { Building2, Check, Plus, Save, Star, X } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { useUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';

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
  const [hotel, setHotel] = useState<HotelProperty | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [nightlyRateUsd, setNightlyRateUsd] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [description, setDescription] = useState('');
  const [amenities, setAmenities] = useState<string[]>([]);
  const [newAmenity, setNewAmenity] = useState('');
  const [imagesText, setImagesText] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [confirmAvailabilityOpen, setConfirmAvailabilityOpen] = useState(false);

  const nameId = useId();
  const addressId = useId();
  const rateId = useId();
  const phoneId = useId();
  const emailId = useId();
  const descId = useId();
  const amenityId = useId();
  const imagesId = useId();
  const activeId = useId();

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
          setName(h.name);
          setAddress(h.address);
          setNightlyRateUsd(String(h.nightlyRateUsd));
          setContactPhone(h.contactPhone || '');
          setContactEmail(h.contactEmail || '');
          setDescription(h.description || '');
          setAmenities(loadedAmenities);
          setImagesText(loadedImages);
          setIsActive(h.isActive);
          setSavedSnapshot(
            JSON.stringify({
              name: h.name.trim(),
              address: h.address.trim(),
              nightlyRateUsd: String(h.nightlyRateUsd),
              contactPhone: (h.contactPhone || '').trim(),
              contactEmail: (h.contactEmail || '').trim(),
              description: (h.description || '').trim(),
              amenities: loadedAmenities,
              imagesText: loadedImages,
              isActive: h.isActive,
            })
          );
        } else {
          toast.error(json.error?.message || 'Unable to load hotel property profile');
        }
      })
      .catch(() => {
        if (active) toast.error('Failed to connect to hotel property service');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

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
        name: name.trim(),
        address: address.trim(),
        nightlyRateUsd,
        contactPhone: contactPhone.trim(),
        contactEmail: contactEmail.trim(),
        description: description.trim(),
        amenities,
        imagesText,
        isActive,
      }),
    [
      name,
      address,
      nightlyRateUsd,
      contactPhone,
      contactEmail,
      description,
      amenities,
      imagesText,
      isActive,
    ]
  );

  const isDirty =
    Boolean(hotel) &&
    !saving &&
    savedSnapshot !== null &&
    currentSnapshot !== savedSnapshot;

  useUnsavedChangesGuard(
    isDirty,
    'You have unsaved hotel property and tariff edits. Are you sure you want to leave?'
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
          name: name.trim(),
          address: address.trim(),
          nightlyRateUsd: Number(nightlyRateUsd),
          contactPhone: contactPhone.trim() || null,
          contactEmail: contactEmail.trim() || null,
          description: description.trim() || null,
          amenities,
          images,
          isActive,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error?.message || 'Failed to update hotel property');
        return;
      }
      if (json.data?.hotel) {
        setHotel((prev) => ({ ...(prev ?? ({} as HotelProperty)), ...(json.data.hotel as HotelProperty) }));
      }
      setSavedSnapshot(currentSnapshot);
      toast.success('Hotel listing and nightly room rate updated');
    } catch {
      toast.error('Network error while saving hotel profile');
    } finally {
      setSaving(false);
      setConfirmAvailabilityOpen(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (hotel && isActive !== hotel.isActive) {
      setConfirmAvailabilityOpen(true);
      return;
    }
    void executeSave();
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
          title="Partner property profile not found"
          description="Verify your account is linked to an active partner hotel."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Property Profile & Nightly Tariff"
        subtitle="Maintain up-to-date medical recovery rates, accessibility amenities, and reservation desk contacts visible to patients."
        breadcrumbs={[
          { label: 'Partner Hotel Desk', href: '/hotel/dashboard' },
          { label: 'Property & Rates' },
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
                  {hotel.isActive ? 'Listed in Patient Directory' : 'Paused from Directory'}
                </Badge>
              </div>
              <p className="text-xs text-surface-600">
                {hotel.city}
                {hotel.nearHospital ? ` · ${hotel.distanceKm} km from ${hotel.nearHospital.name}` : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-surface-600">
            <div className="inline-flex items-center gap-1 font-semibold text-surface-800">
              <Star className="w-4 h-4 text-warning-600 fill-warning-500" aria-hidden="true" />
              <span>{hotel.starRating.toFixed(1)} Verified Rating</span>
            </div>
            <div className="px-3 py-1.5 rounded-md bg-white border border-surface-200 font-medium text-surface-800">
              Contracted Fee: <span className="font-bold">{hotel.commissionPercent}%</span>
            </div>
            {hotel._count && (
              <div className="px-3 py-1.5 rounded-md bg-white border border-surface-200 font-medium text-surface-800 tabular-nums">
                {hotel._count.bookings} Historical Stays
              </div>
            )}
          </div>
        </div>
      </Card>

      <Card>
        <form onSubmit={handleSave} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={nameId} className="block text-xs font-medium text-surface-700">
                Property Display Name *
              </label>
              <input
                id={nameId}
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={rateId} className="block text-xs font-medium text-surface-700">
                Standard Recovery Suite Rate (USD / night) *
              </label>
              <input
                id={rateId}
                type="number"
                min={10}
                step="0.5"
                required
                value={nightlyRateUsd}
                onChange={(e) => setNightlyRateUsd(e.target.value)}
                className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={addressId} className="block text-xs font-medium text-surface-700">
              Property Address *
            </label>
            <input
              id={addressId}
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor={phoneId} className="block text-xs font-medium text-surface-700">
                24/7 Concierge Desk Phone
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
                Reservations Email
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
              Medical Recovery &amp; Hospitality Overview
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
            <p className="text-xs font-semibold text-surface-800">Medical &amp; Accessibility Amenities</p>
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
                    <span>{item}</span>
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
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-surface-100 border border-surface-300 text-surface-800"
                    >
                      <span>{custom}</span>
                      <button
                        type="button"
                        onClick={() => toggleAmenity(custom)}
                        aria-label={`Remove ${custom}`}
                        className="text-surface-500 hover:text-surface-900"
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
                  Custom Amenity
                </label>
                <input
                  id={amenityId}
                  type="text"
                  placeholder="Add custom amenity (e.g. Arabic Interpreter)"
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
                <span>Add</span>
              </Button>
            </div>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-surface-200">
            <label htmlFor={imagesId} className="block text-xs font-medium text-surface-700">
              Gallery Image URLs (one HTTPS URL per line)
            </label>
            <textarea
              id={imagesId}
              rows={3}
              value={imagesText}
              onChange={(e) => setImagesText(e.target.value)}
              className="w-full px-3 py-2 border border-surface-400 rounded-md text-xs font-mono text-surface-900 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-surface-200">
            <label htmlFor={activeId} className="inline-flex items-center gap-2.5 min-h-11 cursor-pointer">
              <input
                id={activeId}
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="w-4 h-4 rounded border-surface-400 text-primary-600 focus:ring-primary-500"
              />
              <span className="text-sm font-medium text-surface-800">
                Keep hotel active in International Patient Accommodation Directory
              </span>
            </label>

            <Button type="submit" isLoading={saving}>
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>Save Property Profile</span>
            </Button>
          </div>
        </form>
      </Card>

      <ConfirmDialog
        open={confirmAvailabilityOpen}
        title={
          isActive
            ? 'Reactivate Property in Patient Directory?'
            : 'Deactivate Property from Patient Directory?'
        }
        message={
          isActive
            ? 'Activating this hotel restores it as a selectable recovery accommodation option in the patient portal.'
            : 'Deactivating this hotel pauses it from new international patient bookings in the accommodation directory. Existing confirmed and in-house stays remain unaffected.'
        }
        details={[
          { label: 'Property Name', value: name.trim() || hotel.name },
          {
            label: 'New Status',
            value: isActive
              ? 'Active (Listed in Patient Directory)'
              : 'Inactive (Paused from Patient Directory)',
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel={isActive ? 'Confirm & Activate Property' : 'Confirm & Deactivate Property'}
        variant="danger"
        loading={saving}
        onConfirm={() => void executeSave()}
        onCancel={() => setConfirmAvailabilityOpen(false)}
      />
    </div>
  );
}
