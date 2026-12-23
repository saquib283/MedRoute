'use client';

/**
 * Afzal Healthcare — Live Partner Hotel Directory Card Preview
 * Renders an interactive WYSIWYG card preview with swipeable gallery carousel
 * matching the Partner Accommodations Directory.
 */

import React from 'react';
import { useTranslations } from 'next-intl';
import { Building2, MapPin, Star } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { PriceTag } from '@/components/ui/PriceTag';
import { AccommodationGalleryCarousel } from '@/components/accommodations/AccommodationGalleryCarousel';
import {
  DEFAULT_HOTEL_COVER_IMAGE,
  PRESET_HOTEL_AMENITIES,
} from '@/lib/validation/hotel-form';

interface HotelDirectoryPreviewCardProps {
  name: string;
  city: string;
  address: string;
  linkedHospitalName?: string | null;
  distanceKm: number;
  starRating: number;
  nightlyRateUsd: number;
  commissionPercent: number;
  amenities: string[];
  images?: string[];
  coverImageUrl?: string;
  description: string;
  isActive: boolean;
  showCommissionBadge?: boolean;
}

const PRESET_SET = new Set<string>(PRESET_HOTEL_AMENITIES);

export function HotelDirectoryPreviewCard({
  name,
  city,
  address,
  linkedHospitalName,
  distanceKm,
  starRating,
  nightlyRateUsd,
  commissionPercent,
  amenities,
  images,
  coverImageUrl,
  description,
  isActive,
  showCommissionBadge = true,
}: HotelDirectoryPreviewCardProps) {
  const t = useTranslations('clinical.accommodations.createPage');
  const tProperty = useTranslations('portals.hotel.property');

  const resolvedImages =
    Array.isArray(images) && images.length > 0
      ? images
      : coverImageUrl
        ? [coverImageUrl]
        : [];

  const displayTitle = name.trim() || t('previewPlaceholderName');
  const displayCity = city.trim() || t('previewPlaceholderCity');
  const displayAddress = address.trim() || t('previewPlaceholderAddress');
  const formattedAddress = displayAddress.toLowerCase().includes(displayCity.toLowerCase())
    ? displayAddress
    : `${displayAddress}, ${displayCity}`;
  const formattedDistance = Number.isFinite(distanceKm) ? distanceKm : 0;
  const formattedStars = Number.isFinite(starRating) ? starRating.toFixed(1) : '4.5';
  const formattedFee = Number.isFinite(commissionPercent) ? String(commissionPercent) : '0';

  const translateAmenity = (label: string) =>
    PRESET_SET.has(label) ? tProperty(`presetAmenities.${label}`) : label;

  return (
    <Card
      padding="none"
      className={`overflow-hidden flex flex-col justify-between transition-opacity ${
        isActive ? 'border-surface-200' : 'border-surface-300 opacity-80'
      }`}
    >
      <div>
        <div className="border-b border-surface-200">
          <AccommodationGalleryCarousel
            images={resolvedImages}
            altPrefix={displayTitle}
            variant="card"
            fallbackImageUrl={DEFAULT_HOTEL_COVER_IMAGE}
            overlays={
              <>
                <div className="pointer-events-none absolute top-2.5 start-2.5 z-10 flex flex-wrap items-center gap-1.5 max-w-[70%]">
                  {!isActive && (
                    <span className="bg-danger-700 text-white px-2 py-0.5 rounded-md text-xs font-medium">
                      {t('previewInactive')}
                    </span>
                  )}
                  {showCommissionBadge && (
                    <span className="bg-surface-900/85 text-white px-2 py-0.5 rounded-md text-xs font-medium tabular-nums">
                      {t('previewFeeBadge', { percent: formattedFee })}
                    </span>
                  )}
                </div>

                <div className="pointer-events-none absolute top-2.5 end-2.5 z-10 bg-surface-900/85 text-white px-2 py-0.5 rounded-md text-xs font-medium tabular-nums flex items-center gap-1">
                  <Star className="w-3 h-3 fill-warning-400 text-warning-400" aria-hidden="true" />
                  <span>{formattedStars}</span>
                </div>
              </>
            }
          />
        </div>

        <div className="p-4 space-y-2.5">
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-surface-900 leading-snug line-clamp-1">
              {displayTitle}
            </h3>
            <p className="text-xs text-surface-500 flex items-start gap-1 mt-1">
              <MapPin className="w-3.5 h-3.5 text-surface-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="line-clamp-2">
                {t('previewDistanceOnly', {
                  address: formattedAddress,
                  distance: formattedDistance,
                })}
              </span>
            </p>
            {linkedHospitalName && (
              <p className="text-xs text-primary-700 font-medium flex items-center gap-1 mt-1">
                <Building2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{t('previewLinkedHospital', { hospital: linkedHospitalName })}</span>
              </p>
            )}
          </div>

          <p className="text-xs text-surface-600 leading-relaxed line-clamp-2">
            {description.trim() || t('previewPlaceholderDesc')}
          </p>

          {amenities.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              {amenities.slice(0, 3).map((amenity) => (
                <span
                  key={amenity}
                  className="px-2 py-0.5 bg-surface-50 text-surface-700 rounded text-xs font-medium border border-surface-200"
                >
                  {translateAmenity(amenity)}
                </span>
              ))}
              {amenities.length > 3 && (
                <span className="text-xs font-medium text-surface-500">
                  {t('previewMoreAmenities', { count: amenities.length - 3 })}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="p-4 pt-3 border-t border-surface-200 flex items-center justify-between gap-2">
        <div>
          <span className="text-xs font-medium text-surface-500 block">
            {t('previewNightlyRate')}
          </span>
          <div className="flex items-baseline gap-1 mt-0.5">
            <PriceTag
              amountInINR={nightlyRateUsd > 0 ? nightlyRateUsd : 0}
              sourceCurrency="USD"
              size="lg"
            />
            <span className="text-xs text-surface-500 font-normal">
              {t('previewPerNight')}
            </span>
          </div>
        </div>

        <span
          className={`px-2 py-0.5 text-xs font-medium rounded border shrink-0 ${
            isActive
              ? 'bg-success-50 text-success-800 border-success-200'
              : 'bg-surface-100 text-surface-700 border-surface-200'
          }`}
        >
          {isActive ? t('previewActive') : t('previewInactive')}
        </span>
      </div>
    </Card>
  );
}
