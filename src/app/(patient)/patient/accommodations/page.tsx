'use client';

/**
 * Afzal Healthcare — Recovery Stays & Partner Hotels
 * Architectural 8px/6px cards, restrained typography, front-desk contact, and ConfirmDialog cancellation.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { formatLocalizedDate, localizeEnumLabel, translateApiError } from '@/lib/i18n/format';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { Select, SelectOption } from '@/components/ui/Select';
import { DatePicker } from '@/components/ui/DatePicker';
import { PriceTag } from '@/components/ui/PriceTag';
import { toast } from '@/components/ui/Toast';
import { useCurrency } from '@/lib/currency/CurrencyContext';
import {
  getDefaultStayDates,
  previewHotelStayCost,
} from '@/lib/validation/booking-helpers';
import {
  Building2,
  Star,
  MapPin,
  ShieldCheck,
  ChevronRight,
  Phone,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

interface Hotel {
  id: string;
  name: string;
  city: string;
  address: string;
  distanceKm: number;
  starRating: number;
  nightlyRateUsd: number | string;
  amenities: string[];
  images: string[];
  description: string;
  contactPhone: string;
  contactEmail: string;
  nearHospital?: {
    name: string;
    city: string;
  };
}

interface Booking {
  id: string;
  hotelId?: string;
  bookingNo: string;
  checkInDate: string;
  checkOutDate: string;
  roomType: string;
  numNights: number;
  totalAmountUsd: number | string;
  status: string;
  specialRequests?: string;
  hotel: {
    id?: string;
    name: string;
    city: string;
    address: string;
  };
}

const DEFAULT_IMAGE_URL =
  'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80';

function getSafeImageUrl(url: string | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return trimmed.replace(/["'()\\]/g, '');
  }
  return null;
}

export default function PatientAccommodationsPage() {
  const locale = useLocale();
  const t = useTranslations('patient.accommodations');
  const tActions = useTranslations('common.actions');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const { format } = useCurrency();

  const roomTypeOptions: SelectOption[] = useMemo(
    () => [
      {
        value: 'Deluxe Medical Suite with Recliner',
        label: t('roomTypes.deluxe.value'),
        description: t('roomTypes.deluxe.desc'),
      },
      {
        value: 'Executive Attendant Family Suite',
        label: t('roomTypes.executive.value'),
        description: t('roomTypes.executive.desc'),
      },
      {
        value: 'Standard Recovery Room',
        label: t('roomTypes.standard.value'),
        description: t('roomTypes.standard.desc'),
      },
    ],
    [t]
  );

  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [myBookings, setMyBookings] = useState<Booking[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedHotel, setSelectedHotel] = useState<Hotel | null>(null);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [confirmBookingOpen, setConfirmBookingOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [cancelTargetBooking, setCancelTargetBooking] = useState<Booking | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [failedImageIds, setFailedImageIds] = useState<Set<string>>(() => new Set());

  const [defaultDates] = useState(() => getDefaultStayDates());
  const [checkInDate, setCheckInDate] = useState(defaultDates.checkInDate);
  const [checkOutDate, setCheckOutDate] = useState(defaultDates.checkOutDate);
  const [roomType, setRoomType] = useState('Deluxe Medical Suite with Recliner');
  const [numGuests, setNumGuests] = useState('2');
  const [specialRequests, setSpecialRequests] = useState('');

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [hotelsRes, bookingsRes, casesRes] = await Promise.all([
        fetch('/api/v1/accommodations'),
        fetch('/api/v1/accommodations/bookings'),
        fetch('/api/v1/patient/cases'),
      ]);

      if (!hotelsRes.ok && !bookingsRes.ok) {
        throw new Error('Unable to load partner hotels right now.');
      }

      const [hotelsData, bookingsData, casesData] = await Promise.all([
        hotelsRes.json(),
        bookingsRes.json(),
        casesRes.ok ? casesRes.json() : Promise.resolve({ success: false }),
      ]);

      if (hotelsData.success) setHotels(hotelsData.data.hotels || []);
      if (bookingsData.success) setMyBookings(bookingsData.data.bookings || []);
      if (casesData?.success && Array.isArray(casesData.data?.cases)) {
        const activeCase = casesData.data.cases.find(
          (c: { id?: string; status?: string }) => c.id && c.status !== 'CLOSED'
        );
        setActiveCaseId(activeCase?.id || '');
      }
    } catch (err) {
      console.error('Failed to load accommodations marketplace', err);
      const msg = t('loadError');
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchData]);

  const hotelContactById = useMemo(() => {
    const map = new Map<string, string>();
    hotels.forEach((h) => {
      if (h.id && h.contactPhone) {
        map.set(h.id, h.contactPhone);
      }
    });
    return map;
  }, [hotels]);

  const handleOpenBookingModal = (hotel: Hotel) => {
    setSelectedHotel(hotel);
    setIsBookingModalOpen(true);
  };

  const stayPreview = selectedHotel
    ? previewHotelStayCost(checkInDate, checkOutDate, Number(selectedHotel.nightlyRateUsd))
    : { valid: false, numNights: 0, totalUsd: 0 };

  const handleBookHotel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedHotel || !stayPreview.valid) {
      toast.error(stayPreview.error || t('selectValidDatesError'));
      return;
    }
    setConfirmBookingOpen(true);
  };

  const executeBookHotel = async () => {
    if (!selectedHotel || !stayPreview.valid) return;

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/v1/accommodations/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hotelId: selectedHotel.id,
          ...(activeCaseId ? { caseId: activeCaseId } : {}),
          checkInDate,
          checkOutDate,
          roomType,
          numGuests: Number(numGuests) || 2,
          ...(specialRequests.trim() ? { specialRequests: specialRequests.trim() } : {}),
        }),
      });

      const data = await res.json();
      if (data.success) {
        toast.success(
          t('confirmSuccessToast', {
            bookingNo: data.data.booking.bookingNo,
            hotel: selectedHotel.name,
          })
        );
        setConfirmBookingOpen(false);
        setIsBookingModalOpen(false);
        setSpecialRequests('');
        void fetchData();
      } else {
        toast.error(translateApiError(data?.error, tErrors, t('bookingError')));
      }
    } catch {
      toast.error(t('bookingNetworkError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmCancelBooking = async () => {
    if (!cancelTargetBooking) return;
    setIsCancelling(true);
    try {
      const res = await fetch('/api/v1/accommodations/bookings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId: cancelTargetBooking.id, status: 'CANCELLED' }),
      });

      const data = await res.json();
      if (data.success) {
        toast.success(t('cancelSuccessToast'));
        setCancelTargetBooking(null);
        void fetchData();
      } else {
        toast.error(translateApiError(data?.error, tErrors, t('cancelError')));
      }
    } catch {
      toast.error(t('cancelNetworkError'));
    } finally {
      setIsCancelling(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-14 w-64 max-w-full rounded-lg bg-surface-200/70 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-80 rounded-lg bg-white border border-surface-200 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10 animate-fade-in">
      {/* Flat Aligned Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold text-surface-900 tracking-tight">
            {t('title')}
          </h1>
          <p className="text-sm text-surface-600 mt-1 max-w-prose leading-relaxed">
            {t('subtitle')}
          </p>
        </div>

        {myBookings.length > 0 && (
          <div className="inline-flex items-center gap-2 bg-white px-3.5 py-2 rounded-md border border-surface-200 self-start sm:self-auto shadow-2xs">
            <ShieldCheck className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
            <span className="text-xs font-medium text-surface-800 tabular-nums">
              {t('activeVouchers', { count: myBookings.length })}
            </span>
          </div>
        )}
      </div>

      {/* Error Recovery Banner */}
      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-danger-50 border border-danger-200 text-danger-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold">{t('loadErrorTitle')}</h2>
              <p className="text-xs text-danger-800 mt-0.5">{loadError}</p>
            </div>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={() => void fetchData()}>
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('retry')}</span>
          </Button>
        </div>
      )}

      {/* Reserved Stay Vouchers */}
      {myBookings.length > 0 && (
        <section aria-labelledby="reserved-vouchers-heading" className="space-y-3">
          <h2 id="reserved-vouchers-heading" className="text-sm font-semibold text-surface-900">
            {t('yourVouchers')}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {myBookings.map((b) => {
              const canCancel = b.status === 'PENDING' || b.status === 'CONFIRMED';
              const isCancelled = b.status === 'CANCELLED';
              const targetHotelId = b.hotel?.id || b.hotelId;
              const frontDeskPhone = targetHotelId ? hotelContactById.get(targetHotelId) : undefined;
              const statusVariant =
                b.status === 'CANCELLED'
                  ? 'danger'
                  : b.status === 'PENDING'
                    ? 'warning'
                    : b.status === 'CHECKED_IN'
                      ? 'info'
                      : 'success';

              return (
                <Card
                  key={b.id}
                  className={`p-5 space-y-4 ${isCancelled ? 'bg-surface-50/70 opacity-80' : 'bg-white'}`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono px-2 py-0.5 bg-surface-100 text-surface-700 border border-surface-200 rounded text-xs font-medium tabular-nums">
                      {b.bookingNo}
                    </span>
                    <Badge variant={statusVariant} dot>
                      {localizeEnumLabel(b.status, tEnums, 'status')}
                    </Badge>
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-surface-900">{b.hotel?.name}</h3>
                    <p className="text-xs text-surface-500 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-surface-400 shrink-0" aria-hidden="true" />
                      <span>{b.hotel?.address}</span>
                    </p>
                    <p className="text-xs text-surface-600">{b.roomType}</p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs pt-3 border-t border-surface-100">
                    <div>
                      <span className="text-surface-500 block">{t('checkInOut')}</span>
                      <span className="font-medium text-surface-900 tabular-nums mt-0.5 block">
                        {formatLocalizedDate(b.checkInDate, locale, 'short')} – {formatLocalizedDate(b.checkOutDate, locale, 'short')}
                      </span>
                    </div>
                    <div>
                      <span className="text-surface-500 block">
                        {t('totalStay', { nights: b.numNights })}
                      </span>
                      <div className="mt-0.5">
                        <PriceTag
                          amountInINR={Number(b.totalAmountUsd)}
                          sourceCurrency="USD"
                          size="sm"
                          showCode
                          showOriginalINR
                        />
                      </div>
                    </div>
                  </div>

                  {(frontDeskPhone || canCancel) && (
                    <div className="pt-3 border-t border-surface-100 flex items-center justify-between gap-3 flex-wrap">
                      {frontDeskPhone ? (
                        <a
                          href={`tel:${frontDeskPhone}`}
                          className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-md bg-surface-50 hover:bg-surface-100 border border-surface-200 text-xs font-medium text-surface-700 transition-colors tabular-nums"
                        >
                          <Phone className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                          <span>{t('frontDesk', { phone: frontDeskPhone })}</span>
                        </a>
                      ) : (
                        <span />
                      )}

                      {canCancel && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setCancelTargetBooking(b)}
                          className="text-danger-700 hover:bg-danger-50 border-danger-200"
                        >
                          {t('cancelReservation')}
                        </Button>
                      )}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {/* Partner Hotels Grid */}
      {!loadError && (
        <section aria-labelledby="partner-hotels-heading" className="space-y-3.5">
          <h2 id="partner-hotels-heading" className="text-sm font-semibold text-surface-900">
            {t('nearbyHotels', { count: hotels.length })}
          </h2>

          {hotels.length === 0 ? (
            <Card className="p-10 text-center space-y-2">
              <h3 className="text-sm font-semibold text-surface-900">{t('noHotelsTitle')}</h3>
              <p className="text-xs text-surface-600 max-w-sm mx-auto">
                {t('noHotelsDesc')}
              </p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {hotels.map((hotel) => {
                const imageList = Array.isArray(hotel.images) ? hotel.images : [];
                const amenityList = Array.isArray(hotel.amenities) ? hotel.amenities : [];
                const safeImg = getSafeImageUrl(imageList[0] || DEFAULT_IMAGE_URL);
                const showImage = Boolean(safeImg) && !failedImageIds.has(hotel.id);

                return (
                  <Card
                    key={hotel.id}
                    padding="none"
                    hover
                    className="overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative h-44 w-full bg-surface-100 overflow-hidden border-b border-surface-200 flex items-center justify-center">
                        {showImage ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={safeImg!}
                            alt={hotel.name}
                            loading="lazy"
                            onError={() =>
                              setFailedImageIds((prev) => {
                                if (prev.has(hotel.id)) return prev;
                                const next = new Set(prev);
                                next.add(hotel.id);
                                return next;
                              })
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1.5 text-surface-500">
                            <Building2 className="w-8 h-8" aria-hidden="true" />
                            <span className="text-xs font-medium">{t('partnerHotelTag')}</span>
                          </div>
                        )}
                        <div className="absolute top-2.5 end-2.5 bg-surface-900/85 text-white px-2 py-0.5 rounded text-xs font-medium tabular-nums flex items-center gap-1">
                          <Star className="w-3 h-3 fill-warning-400 text-warning-400" aria-hidden="true" />
                          <span>{hotel.starRating}.0</span>
                        </div>
                        <div className="absolute bottom-2.5 start-2.5 bg-white/95 text-surface-800 px-2 py-0.5 rounded text-xs font-medium tabular-nums flex items-center gap-1 border border-surface-200">
                          <MapPin className="w-3 h-3 text-primary-600" aria-hidden="true" />
                          <span>{t('distanceFromHospital', { km: hotel.distanceKm })}</span>
                        </div>
                      </div>

                      <div className="p-4 space-y-2.5">
                        <div>
                          <h3 className="text-sm font-semibold text-surface-900 leading-snug">
                            {hotel.name}
                          </h3>
                          <p className="text-xs text-surface-500 mt-0.5">{hotel.address}</p>
                        </div>

                        <p className="text-xs text-surface-600 leading-relaxed line-clamp-2">
                          {hotel.description}
                        </p>

                        {hotel.contactPhone && (
                          <a
                            href={`tel:${hotel.contactPhone}`}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-700 hover:text-primary-800 min-h-11 tabular-nums"
                          >
                            <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{hotel.contactPhone}</span>
                          </a>
                        )}

                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                          {amenityList.map((amenity, idx) => (
                            <span
                              key={idx}
                              className="px-2 py-0.5 bg-surface-100 text-surface-700 rounded text-xs font-normal border border-surface-200"
                            >
                              {amenity}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="px-4 py-3.5 border-t border-surface-100 flex items-center justify-between gap-3 bg-surface-50">
                      <div>
                        <span className="text-xs text-surface-500 block">{t('nightlyRate')}</span>
                        <div className="flex items-baseline gap-1 mt-0.5">
                          <PriceTag
                            amountInINR={Number(hotel.nightlyRateUsd)}
                            sourceCurrency="USD"
                            size="md"
                          />
                          <span className="text-xs text-surface-500 font-normal">{t('perNight')}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Link
                          href={`/patient/accommodations/${hotel.id}`}
                          className="inline-flex items-center justify-center min-h-11 px-3 rounded-md border border-surface-300 bg-white hover:bg-surface-100 text-xs font-medium text-surface-700 transition-colors"
                        >
                          {t('detailsBtn')}
                        </Link>
                        <Button type="button" size="sm" onClick={() => handleOpenBookingModal(hotel)} className="min-h-11">
                          <span>{t('reserveBtn')}</span>
                          <ChevronRight className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Reserve Hotel Stay Modal */}
      <Modal
        open={isBookingModalOpen && Boolean(selectedHotel)}
        onClose={() => {
          if (!isSubmitting) {
            setConfirmBookingOpen(false);
            setIsBookingModalOpen(false);
          }
        }}
        preventClose={isSubmitting || confirmBookingOpen}
        title={selectedHotel ? t('modalReserveTitle', { hotel: selectedHotel.name }) : t('modalReserveDefault')}
        subtitle={
          selectedHotel
            ? t('modalSubtitle', { address: selectedHotel.address, km: selectedHotel.distanceKm })
            : undefined
        }
        icon={<Building2 className="w-4 h-4" />}
        maxWidthClass="max-w-xl"
      >
        {selectedHotel && (
          <form onSubmit={handleBookHotel} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <DatePicker
                label={t('checkInLabel')}
                required
                value={checkInDate}
                onChange={(val) => setCheckInDate(val)}
              />

              <DatePicker
                label={t('checkOutLabel')}
                required
                value={checkOutDate}
                onChange={(val) => setCheckOutDate(val)}
              />
            </div>

            {!stayPreview.valid && (
              <p
                role="alert"
                className="text-xs font-medium text-danger-800 bg-danger-50 border border-danger-200 rounded-md px-3 py-2"
              >
                {stayPreview.error || t('invalidDatesFallback')}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label={t('suiteTypeLabel')}
                options={roomTypeOptions}
                value={roomType}
                onChange={setRoomType}
                required
              />

              <div className="space-y-1.5">
                <label htmlFor="hotel-num-guests" className="text-xs font-medium text-surface-700 block">
                  {t('guestsLabel')}
                </label>
                <input
                  id="hotel-num-guests"
                  type="number"
                  min="1"
                  max="10"
                  value={numGuests}
                  onChange={(e) => setNumGuests(e.target.value)}
                  className="w-full min-h-[44px] px-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 tabular-nums focus:outline-none focus:border-primary-600"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="hotel-special-requests"
                className="text-xs font-medium text-surface-700 block"
              >
                {t('notesLabel')}
              </label>
              <textarea
                id="hotel-special-requests"
                rows={3}
                value={specialRequests}
                onChange={(e) => setSpecialRequests(e.target.value)}
                placeholder={t('notesPlaceholder')}
                className="w-full p-3 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="px-4 py-3 bg-surface-50 rounded-md border border-surface-200 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <span className="text-xs text-surface-500 block tabular-nums">
                  {t('estimatedStay', { nights: stayPreview.numNights })}
                </span>
                <div className="mt-0.5">
                  <PriceTag
                    amountInINR={stayPreview.totalUsd}
                    sourceCurrency="USD"
                    size="lg"
                    showCode
                    showOriginalINR
                  />
                </div>
              </div>

              <span className="text-xs font-medium text-surface-700 bg-white px-2.5 py-1 rounded border border-surface-200">
                {t('payAtCheckInBadge')}
              </span>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-surface-100">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsBookingModalOpen(false)}
                disabled={isSubmitting}
              >
                {tActions('cancel')}
              </Button>
              <Button
                type="submit"
                size="sm"
                isLoading={isSubmitting}
                disabled={isSubmitting || !stayPreview.valid}
              >
                {isSubmitting ? t('reserving') : t('confirmReservationBtn')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmBookingOpen && Boolean(selectedHotel)}
        title={t('confirmBookingTitle')}
        message={t('confirmBookingMsg')}
        details={
          selectedHotel
            ? ([
                {
                  label: t('confirmHotelName'),
                  value: `${selectedHotel.name} (${selectedHotel.city})`,
                },
                {
                  label: t('confirmCheckInOut'),
                  value: `${formatLocalizedDate(checkInDate, locale, 'short')} → ${formatLocalizedDate(checkOutDate, locale, 'short')} (${t('estimatedStay', { nights: stayPreview.numNights })})`,
                },
                {
                  label: t('confirmGuestsTotal'),
                  value: `${Number(numGuests) || 2} · ${format(stayPreview.totalUsd, undefined, { sourceCurrency: 'USD' })} (${roomTypeOptions.find((o) => o.value === roomType)?.label || roomType})`,
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={t('confirmReservationBtn')}
        variant="primary"
        loading={isSubmitting}
        onCancel={() => {
          if (!isSubmitting) setConfirmBookingOpen(false);
        }}
        onConfirm={() => void executeBookHotel()}
      />

      <ConfirmDialog
        open={Boolean(cancelTargetBooking)}
        title={t('cancelDialogTitle')}
        message={
          cancelTargetBooking
            ? t('cancelDialogMsg', {
                bookingNo: cancelTargetBooking.bookingNo,
                hotel: cancelTargetBooking.hotel?.name || '',
              })
            : ''
        }
        cancelLabel={t('keepReservationBtn')}
        confirmLabel={t('cancelReservation')}
        variant="danger"
        loading={isCancelling}
        onCancel={() => setCancelTargetBooking(null)}
        onConfirm={() => void handleConfirmCancelBooking()}
      />
    </div>
  );
}
