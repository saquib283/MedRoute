'use client';

/**
 * Afzal Healthcare — Partner Hotel Detail & Reservation Page
 * Shows partner hotel photography, hospital proximity, care amenities, USD rates converted to patient currency,
 * and direct HotelBooking reservation creation.
 */

import { useState, useEffect, use, useId, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { PriceTag } from '@/components/ui/PriceTag';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import {
  getDefaultStayDates,
  previewHotelStayCost,
} from '@/lib/validation/booking-helpers';
import {
  ArrowLeft,
  Star,
  MapPin,
  Building2,
  CheckCircle2,
  BedDouble,
  ShieldCheck,
  Phone,
  Mail,
  HeartHandshake,
  Car,
} from 'lucide-react';

interface PartnerHotel {
  id: string;
  name: string;
  city: string;
  address: string;
  distanceKm: number;
  starRating: number;
  nightlyRateUsd: number | string;
  amenities?: string[] | null;
  images?: string[] | null;
  description?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  nearHospital?: {
    id: string;
    name: string;
    city: string;
  } | null;
}

interface CaseShort {
  id: string;
  status: string;
}

export default function HotelDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('patient.accommodations');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');

  const roomOptions = useMemo(
    () => [
      { value: 'Deluxe Medical Suite with Recliner', label: t('roomTypes.deluxe.value') },
      { value: 'Executive Attendant Family Suite', label: t('roomTypes.executive.value') },
      { value: 'Standard Recovery Room', label: t('roomTypes.standard.value') },
    ],
    [t]
  );

  const resolvedParams = use(params);
  const hotelId = resolvedParams.id;

  const checkInId = useId();
  const checkOutId = useId();
  const guestsId = useId();
  const notesId = useId();

  const [hotel, setHotel] = useState<PartnerHotel | null>(null);
  const [cases, setCases] = useState<CaseShort[]>([]);
  const [loading, setLoading] = useState(true);

  const [defaultDates] = useState(() => getDefaultStayDates());
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [selectedRoomType, setSelectedRoomType] = useState('Deluxe Medical Suite with Recliner');
  const [checkInDate, setCheckInDate] = useState(defaultDates.checkInDate);
  const [checkOutDate, setCheckOutDate] = useState(defaultDates.checkOutDate);
  const [numGuests, setNumGuests] = useState('2');
  const [specialRequests, setSpecialRequests] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmBookingOpen, setConfirmBookingOpen] = useState(false);
  const [activeImageIndex, setActiveImageIndex] = useState(0);

  useEffect(() => {
    async function loadHotelDetails() {
      try {
        const [hotelRes, casesRes] = await Promise.all([
          fetch(`/api/v1/accommodations?id=${encodeURIComponent(hotelId)}`),
          fetch('/api/v1/patient/cases'),
        ]);
        const hotelData = await hotelRes.json();
        const casesData = casesRes.ok ? await casesRes.json() : { success: false };

        if (hotelData.success && hotelData.data?.hotel) {
          setHotel(hotelData.data.hotel);
        } else {
          toast.error(t('notFoundToast'));
        }

        if (casesData.success && Array.isArray(casesData.data?.cases)) {
          setCases(casesData.data.cases);
          if (casesData.data.cases.length > 0) {
            setSelectedCaseId(casesData.data.cases[0].id);
          }
        }
      } catch (err) {
        console.error('Failed to fetch hotel details:', err);
        toast.error(t('loadDetailNetworkError'));
      } finally {
        setLoading(false);
      }
    }

    void loadHotelDetails();
  }, [hotelId, t]);

  const baseRate = Number(hotel?.nightlyRateUsd || 0);
  const stayPreview = hotel
    ? previewHotelStayCost(checkInDate, checkOutDate, baseRate)
    : { valid: false, numNights: 0, totalUsd: 0 };

  const handleBookingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hotel || !stayPreview.valid) {
      toast.error(stayPreview.error || t('selectValidDatesError'));
      return;
    }
    setConfirmBookingOpen(true);
  };

  const executeBookingSubmit = async () => {
    if (!hotel || !stayPreview.valid) return;

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/accommodations/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hotelId: hotel.id,
          caseId: selectedCaseId || undefined,
          checkInDate,
          checkOutDate,
          roomType: selectedRoomType,
          numGuests: Number(numGuests) || 2,
          ...(specialRequests.trim() ? { specialRequests: specialRequests.trim() } : {}),
        }),
      });

      const data = await res.json();
      if (data.success) {
        toast.success(
          t('confirmSuccessToast', {
            bookingNo: data.data.booking.bookingNo,
            hotel: hotel.name,
          })
        );
        router.push('/patient/accommodations');
      } else {
        toast.error(translateApiError(data?.error, tErrors, t('bookingError')));
      }
    } catch {
      toast.error(t('bookingNetworkError'));
    } finally {
      setSubmitting(false);
      setConfirmBookingOpen(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <div className="w-8 h-8 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium text-surface-700">{t('loadingDetails')}</p>
      </div>
    );
  }

  if (!hotel) {
    return (
      <div className="max-w-4xl mx-auto py-16 text-center space-y-4">
        <Building2 className="w-12 h-12 text-surface-400 mx-auto" />
        <h2 className="text-xl font-bold text-surface-900">{t('notFoundTitle')}</h2>
        <p className="text-sm text-surface-600">
          {t('notFoundDesc')}
        </p>
        <Link
          href="/patient/accommodations"
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-md border border-surface-400 bg-white hover:bg-surface-50 text-surface-800 text-xs font-medium shadow-2xs transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> {t('backToHotels')}
        </Link>
      </div>
    );
  }

  const images = Array.isArray(hotel.images) ? hotel.images : [];
  const amenities = Array.isArray(hotel.amenities) ? hotel.amenities : [];

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-surface-200 pb-4">
        <div className="space-y-1">
          <Link
            href="/patient/accommodations"
            className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold text-primary-700 hover:underline"
          >
            <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" /> {t('backToHotels')}
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-surface-900 tracking-tight">{hotel.name}</h1>
            <span className="px-2.5 py-0.5 bg-warning-50 text-warning-800 border border-warning-200 rounded-md text-xs font-semibold inline-flex items-center gap-1 tabular-nums">
              <Star className="w-3.5 h-3.5 fill-warning-400 text-warning-500" aria-hidden="true" /> {hotel.starRating} / 5.0
            </span>
          </div>
          <p className="text-sm text-surface-600 flex items-center gap-1.5 flex-wrap">
            <MapPin className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
            <span>{hotel.address}, {hotel.city}</span>
            <span>·</span>
            <span className="font-semibold text-primary-700">
              {t('kmFromTarget', {
                km: hotel.distanceKm,
                hospital: hotel.nearHospital?.name || t('treatingHospitalFallback'),
              })}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {hotel.contactPhone && (
            <a
              href={`tel:${hotel.contactPhone}`}
              className="min-h-[44px] px-3.5 py-2 bg-white hover:bg-surface-50 text-surface-800 rounded-md text-sm font-medium inline-flex items-center gap-1.5 border border-surface-400 tabular-nums"
            >
              <Phone className="w-3.5 h-3.5 text-primary-700" aria-hidden="true" /> {hotel.contactPhone}
            </a>
          )}
          {hotel.contactEmail && (
            <a
              href={`mailto:${hotel.contactEmail}`}
              className="min-h-[44px] px-3.5 py-2 bg-white hover:bg-surface-50 text-surface-800 rounded-md text-sm font-medium inline-flex items-center gap-1.5 border border-surface-400"
            >
              <Mail className="w-3.5 h-3.5 text-primary-700" aria-hidden="true" /> {hotel.contactEmail}
            </a>
          )}
        </div>
      </div>

      {/* Gallery */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 rounded-lg overflow-hidden border border-surface-200 bg-surface-100">
        <div className="lg:col-span-2 h-[300px] sm:h-[360px] relative flex items-center justify-center bg-surface-200">
          {images.length > 0 ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={images[activeImageIndex] || images[0]}
                alt={hotel.name}
                className="w-full h-full object-cover"
              />
            </>
          ) : (
            <div className="flex flex-col items-center gap-2 text-surface-500">
              <Building2 className="w-12 h-12" />
              <span className="text-sm">{t('partnerHotelTag')}</span>
            </div>
          )}
          <div className="absolute top-3 left-3 bg-surface-950/85 text-white px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-success-400" /> {t('accreditedBadge')}
          </div>
        </div>

        {images.length > 1 && (
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-2 p-2 bg-white overflow-y-auto max-h-[360px]">
            {images.map((imgUrl, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setActiveImageIndex(idx)}
                className={`h-24 sm:h-28 rounded-lg overflow-hidden relative border-2 transition-colors ${
                  activeImageIndex === idx ? 'border-primary-600' : 'border-transparent opacity-75 hover:opacity-100'
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imgUrl} alt={`${hotel.name} #${idx + 1}`} className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Details & Booking Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <Card className="space-y-4">
            <div className="border-b border-surface-200 pb-3">
              <h2 className="text-base font-semibold text-surface-900 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-primary-700" /> {t('overviewHeading')}
              </h2>
            </div>
            <p className="text-base text-surface-700 leading-relaxed max-w-prose">
              {hotel.description || t('defaultDescription')}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="p-3.5 bg-surface-50 border border-surface-200 rounded-lg flex items-start gap-2.5">
                <HeartHandshake className="w-4 h-4 text-primary-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="font-semibold text-surface-900 text-sm">{t('hospitalityTitle')}</h3>
                  <p className="text-sm text-surface-600 mt-0.5 leading-relaxed">{t('hospitalityDesc')}</p>
                </div>
              </div>

              <div className="p-3.5 bg-surface-50 border border-surface-200 rounded-lg flex items-start gap-2.5">
                <Car className="w-4 h-4 text-primary-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="font-semibold text-surface-900 text-sm">{t('shuttleTitle')}</h3>
                  <p className="text-sm text-surface-600 mt-0.5 leading-relaxed">
                    {t('shuttleDesc', {
                      km: hotel.distanceKm,
                      hospital: hotel.nearHospital?.name || t('treatingHospitalFallback'),
                    })}
                  </p>
                </div>
              </div>
            </div>
          </Card>

          {amenities.length > 0 && (
            <Card className="space-y-4">
              <div className="border-b border-surface-200 pb-3">
                <h2 className="text-base font-semibold text-surface-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-primary-700" /> {t('amenitiesHeading')}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {amenities.map((amenity) => (
                  <div key={amenity} className="p-2.5 bg-surface-50 border border-surface-200 rounded-lg flex items-center gap-2 font-medium text-surface-800 text-sm">
                    <CheckCircle2 className="w-4 h-4 text-success-600 shrink-0" />
                    <span>{amenity}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card className="space-y-4">
            <div className="border-b border-surface-200 pb-3">
              <h2 className="text-base font-semibold text-surface-900 flex items-center gap-2">
                <BedDouble className="w-4 h-4 text-primary-700" /> {t('suiteCategoriesHeading')}
              </h2>
            </div>

            <div className="space-y-3">
              <div className="p-4 border border-surface-200 rounded-lg bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-surface-900 text-sm">{t('deluxeSuiteTitle')}</h3>
                  <p className="text-sm text-surface-600 mt-0.5">{t('deluxeSuiteDesc')}</p>
                </div>
                <div className="sm:text-end shrink-0">
                  <PriceTag amountInINR={baseRate} sourceCurrency="USD" size="md" showCode />
                  <p className="text-xs text-surface-500">{t('perNightWord')}</p>
                </div>
              </div>

              <div className="p-4 border border-surface-200 rounded-lg bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-surface-900 text-sm">{t('execSuiteTitle')}</h3>
                  <p className="text-sm text-surface-600 mt-0.5">{t('execSuiteDesc')}</p>
                </div>
                <div className="sm:text-end shrink-0">
                  <PriceTag amountInINR={baseRate} sourceCurrency="USD" size="md" showCode />
                  <p className="text-xs text-surface-500">{t('flatRateWord')}</p>
                </div>
              </div>
            </div>
          </Card>
        </div>

        <div className="lg:col-span-1 lg:sticky lg:top-20 space-y-4">
          <Card className="p-6 border-primary-200 shadow-sm bg-white space-y-5">
            <div className="flex justify-between items-baseline border-b border-surface-200 pb-4">
              <div>
                <span className="text-xs uppercase font-semibold text-surface-600 tracking-wider">{t('nightlyRate')}</span>
                <div className="flex items-baseline gap-1 mt-0.5">
                  <PriceTag amountInINR={baseRate} sourceCurrency="USD" size="xl" showCode showOriginalINR />
                  <span className="text-sm text-surface-500 font-medium">{t('perNight')}</span>
                </div>
              </div>
              <Badge variant="success" dot>{t('partnerHotelBadge')}</Badge>
            </div>

            <form onSubmit={handleBookingSubmit} className="space-y-4 text-sm">
              {cases.length > 0 && (
                <Select
                  label={t('linkedCaseLabel')}
                  value={selectedCaseId}
                  onChange={setSelectedCaseId}
                  options={cases.map((c) => ({
                    value: c.id,
                    label: t('caseOption', {
                      id: c.id.slice(-8),
                      status: localizeEnumLabel(c.status, tEnums, 'status'),
                    }),
                  }))}
                />
              )}

              <Select
                label={t('roomCategoryLabel')}
                value={selectedRoomType}
                onChange={setSelectedRoomType}
                options={roomOptions}
                required
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor={checkInId} className="block text-[13px] font-medium text-surface-700">{t('checkInLabel')}</label>
                  <input
                    id={checkInId}
                    type="date"
                    required
                    value={checkInDate}
                    onChange={(e) => setCheckInDate(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 tabular-nums focus:outline-none focus:border-primary-600"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor={checkOutId} className="block text-[13px] font-medium text-surface-700">{t('checkOutLabel')}</label>
                  <input
                    id={checkOutId}
                    type="date"
                    required
                    value={checkOutDate}
                    onChange={(e) => setCheckOutDate(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 tabular-nums focus:outline-none focus:border-primary-600"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor={guestsId} className="block text-[13px] font-medium text-surface-700">{t('guestsLabel')}</label>
                <input
                  id={guestsId}
                  type="number"
                  min={1}
                  max={10}
                  required
                  value={numGuests}
                  onChange={(e) => setNumGuests(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 tabular-nums focus:outline-none focus:border-primary-600"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor={notesId} className="block text-[13px] font-medium text-surface-700">{t('notesLabel')}</label>
                <textarea
                  id={notesId}
                  rows={2}
                  value={specialRequests}
                  onChange={(e) => setSpecialRequests(e.target.value)}
                  placeholder={t('notesPlaceholder')}
                  className="w-full p-2.5 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 leading-relaxed focus:outline-none focus:border-primary-600"
                />
              </div>

              {stayPreview.valid ? (
                <div className="p-4 bg-primary-50 border border-primary-200 rounded-lg space-y-2 text-sm">
                  <div className="flex justify-between text-surface-700 font-medium">
                    <span>{t('estimatedStay', { nights: stayPreview.numNights })}</span>
                    <PriceTag amountInINR={stayPreview.totalUsd} sourceCurrency="USD" size="sm" showCode />
                  </div>
                  <div className="border-t border-primary-200 pt-2 flex justify-between font-bold text-primary-950 text-sm">
                    <span>{t('confirmedStayTotal')}</span>
                    <PriceTag amountInINR={stayPreview.totalUsd} sourceCurrency="USD" size="sm" showCode showOriginalINR />
                  </div>
                </div>
              ) : (
                <p className="text-sm text-danger-700 bg-danger-50 border border-danger-200 rounded-md px-3 py-2">
                  {stayPreview.error || t('selectValidDatesError')}
                </p>
              )}

              <Button type="submit" fullWidth size="md" isLoading={submitting} disabled={!stayPreview.valid}>
                {t('confirmHotelStayBtn')}
              </Button>
            </form>

            <div className="pt-2 text-center text-sm text-surface-600 font-medium flex items-center justify-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" /> {t('freeCancelNote')}
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmBookingOpen}
        title={t('confirmBookingTitle')}
        message={t('confirmBookingMsg')}
        details={[
          { label: t('confirmHotelName'), value: `${hotel.name} (${hotel.city})` },
          {
            label: t('confirmCheckInOut'),
            value: `${formatLocalizedDate(checkInDate, locale, 'short')} → ${formatLocalizedDate(checkOutDate, locale, 'short')} (${t('estimatedStay', { nights: stayPreview.numNights })})`,
          },
          {
            label: t('confirmGuestsTotal'),
            value: `${Number(numGuests) || 2} · USD ${stayPreview.totalUsd.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })} (${selectedRoomType})`,
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel={t('confirmReservationBtn')}
        variant="primary"
        loading={submitting}
        onConfirm={() => void executeBookingSubmit()}
        onCancel={() => setConfirmBookingOpen(false)}
      />
    </div>
  );
}
