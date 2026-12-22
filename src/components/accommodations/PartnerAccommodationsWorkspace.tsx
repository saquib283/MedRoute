'use client';

/**
 * Afzal Healthcare — Shared Partner Accommodations & Hotel Booking Workspace
 * Used by both Admin and Manager portals to manage partner hotels, commission cuts,
 * soft deactivation/reactivation, and booking lifecycle transitions.
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { DatePicker } from '@/components/ui/DatePicker';
import { Tabs, TabPanel } from '@/components/ui/Tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { PriceTag } from '@/components/ui/PriceTag';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import {
  formatLocalizedDate,
  localizeEnumLabel,
  translateApiError,
} from '@/lib/i18n/format';
import {
  getDefaultStayDates,
  previewHotelStayCost,
} from '@/lib/validation/booking-helpers';
import {
  DEFAULT_HOTEL_COVER_IMAGE,
  sanitizeHotelImageUrl,
} from '@/lib/validation/hotel-form';
import {
  Plus,
  Star,
  DollarSign,
  MapPin,
  Percent,
  Bed,
  Building2,
  Pencil,
  Power,
  Receipt,
  RotateCcw,
  X,
} from 'lucide-react';

interface Hotel {
  id: string;
  name: string;
  city: string;
  address: string;
  distanceKm: number;
  starRating: number;
  nightlyRateUsd: number | string;
  commissionPercent?: number | string;
  amenities: string[];
  images: string[];
  description?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  isActive?: boolean;
  nearHospital?: {
    id?: string;
    name: string;
    city: string;
  } | null;
}

interface Booking {
  id: string;
  caseId?: string | null;
  bookingNo: string;
  checkInDate: string;
  checkOutDate: string;
  roomType: string;
  numGuests: number;
  numNights: number;
  totalAmountUsd: number | string;
  commissionAmountUsd: number | string;
  status: string;
  specialRequests?: string | null;
  patient: {
    user: {
      fullName: string;
      email: string;
    };
  };
  hotel: {
    id?: string;
    name: string;
    city: string;
    nightlyRateUsd?: number | string;
  };
}

interface Metrics {
  totalBookings: number;
  totalGrossRevenue: number;
  totalCommissionEarned: number;
}

type PendingAccommodationConfirm =
  | { kind: 'TOGGLE_HOTEL'; hotel: Hotel; currentlyActive: boolean }
  | { kind: 'SAVE_HOTEL'; hotel: Hotel }
  | { kind: 'SAVE_BOOKING'; booking: Booking }
  | {
      kind: 'BOOKING_STATUS';
      booking: Booking;
      targetStatus: 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED';
    };

const EMPTY_HOTEL_FORM = {
  name: '',
  city: '',
  address: '',
  distanceKm: '1.5',
  starRating: '4.5',
  nightlyRateUsd: '110',
  commissionPercent: '15',
  amenitiesInput: '',
  imageUrlsInput: '',
  description: '',
  contactPhone: '',
  contactEmail: '',
};

function formatDateInput(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return getDefaultStayDates().checkInDate;
  }
  return parsed.toISOString().slice(0, 10);
}

function getBookingStatusBadgeClass(status: string): string {
  switch (status) {
    case 'COMPLETED':
      return 'bg-success-50 text-success-800 border-success-200';
    case 'CHECKED_IN':
      return 'bg-info-50 text-info-800 border-info-200';
    case 'CONFIRMED':
      return 'bg-primary-50 text-primary-700 border-primary-200';
    case 'CANCELLED':
      return 'bg-danger-50 text-danger-800 border-danger-200';
    default:
      return 'bg-warning-50 text-warning-800 border-warning-200';
  }
}

interface PartnerAccommodationsWorkspaceProps {
  role?: 'ADMIN' | 'MANAGER';
}

export default function PartnerAccommodationsWorkspace({
  role = 'MANAGER',
}: PartnerAccommodationsWorkspaceProps) {
  const isAdmin = role === 'ADMIN';
  const t = useTranslations('clinical.accommodations');
  const tEnums = useTranslations('enums');
  const tErrors = useTranslations('errors');
  const locale = useLocale();
  const tRef = useRef(t);
  const tErrorsRef = useRef(tErrors);
  useEffect(() => {
    tRef.current = t;
    tErrorsRef.current = tErrors;
  }, [t, tErrors]);

  const hotelNameId = useId();
  const hotelCityId = useId();
  const hotelAddressId = useId();
  const hotelDistId = useId();
  const hotelStarsId = useId();
  const hotelRateId = useId();
  const hotelFeeId = useId();
  const hotelPhoneId = useId();
  const hotelEmailId = useId();
  const hotelAmenitiesId = useId();
  const hotelImagesId = useId();
  const hotelDescId = useId();
  const bookingRoomTypeId = useId();
  const bookingGuestsId = useId();
  const bookingRequestsId = useId();
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [metrics, setMetrics] = useState<Metrics>({
    totalBookings: 0,
    totalGrossRevenue: 0,
    totalCommissionEarned: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [activeTab, setActiveTab] = useState<'directory' | 'ledger'>('directory');

  // Hotel Add / Edit Modal State
  const [isHotelModalOpen, setIsHotelModalOpen] = useState(false);
  const [editingHotel, setEditingHotel] = useState<Hotel | null>(null);
  const [isSavingHotel, setIsSavingHotel] = useState(false);
  const [togglingHotelId, setTogglingHotelId] = useState<string | null>(null);
  const [defaultCommissionPercent, setDefaultCommissionPercent] = useState('15');
  const [formData, setFormData] = useState(EMPTY_HOTEL_FORM);

  // Booking Lifecycle / Edit State
  const [updatingBookingId, setUpdatingBookingId] = useState<string | null>(null);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [isSavingBooking, setIsSavingBooking] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingAccommodationConfirm | null>(null);
  const [bookingForm, setBookingForm] = useState(() => {
    const defaults = getDefaultStayDates();
    return {
      checkInDate: defaults.checkInDate,
      checkOutDate: defaults.checkOutDate,
      roomType: 'Deluxe Medical Suite',
      numGuests: '2',
      specialRequests: '',
    };
  });

  const fetchData = useCallback(async (includeInactive: boolean) => {
    try {
      const hotelsUrl = includeInactive
        ? '/api/v1/accommodations?includeInactive=true'
        : '/api/v1/accommodations';
      const [hotelsRes, bookingsRes] = await Promise.all([
        fetch(hotelsUrl),
        fetch('/api/v1/accommodations/bookings'),
      ]);

      const hotelsData = await hotelsRes.json();
      const bookingsData = await bookingsRes.json();

      if (hotelsData.success) setHotels(hotelsData.data.hotels || []);
      if (bookingsData.success) {
        setBookings(bookingsData.data.bookings || []);
        setMetrics(
          bookingsData.data.metrics || {
            totalBookings: 0,
            totalGrossRevenue: 0,
            totalCommissionEarned: 0,
          }
        );
      }
    } catch (err) {
      console.error('Failed to load accommodations workspace', err);
      toast.error(
        translateApiError(err, tErrorsRef.current, tRef.current('toasts.loadFailed')),
        tRef.current('toasts.loadErrorTitle')
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchData(isAdmin && showInactive);
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchData, isAdmin, showInactive]);

  const isEditingHotelRef = useRef(false);
  useEffect(() => {
    isEditingHotelRef.current = Boolean(editingHotel);
  }, [editingHotel]);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    fetch('/api/v1/admin/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active) return;
        const rate = json?.data?.settings?.defaultCommissionRate;
        if (typeof rate === 'number' && Number.isFinite(rate)) {
          const feeStr = String(rate);
          setDefaultCommissionPercent(feeStr);
          setFormData((prev) =>
            isEditingHotelRef.current ? prev : { ...prev, commissionPercent: feeStr }
          );
        }
      })
      .catch(() => {
        // Graceful fallback to '15'
      });
    return () => {
      active = false;
    };
  }, [isAdmin]);

  const openEditModal = (hotel: Hotel) => {
    const amenitiesList = Array.isArray(hotel.amenities) ? hotel.amenities : [];
    const imagesList = Array.isArray(hotel.images) ? hotel.images : [];
    setEditingHotel(hotel);
    setFormData({
      name: hotel.name,
      city: hotel.city,
      address: hotel.address,
      distanceKm: String(hotel.distanceKm ?? 1.5),
      starRating: String(hotel.starRating ?? 4.5),
      nightlyRateUsd: String(hotel.nightlyRateUsd ?? 110),
      commissionPercent: String(hotel.commissionPercent ?? defaultCommissionPercent),
      amenitiesInput: amenitiesList.join(', '),
      imageUrlsInput: imagesList.join('\n'),
      description: hotel.description || '',
      contactPhone: hotel.contactPhone || '',
      contactEmail: hotel.contactEmail || '',
    });
    setIsHotelModalOpen(true);
  };

  const executeSaveHotel = async () => {
    setIsSavingHotel(true);

    try {
      const amenities = formData.amenitiesInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const images = formData.imageUrlsInput
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        name: formData.name,
        city: formData.city,
        address: formData.address,
        distanceKm: Number(formData.distanceKm),
        starRating: Number(formData.starRating),
        nightlyRateUsd: Number(formData.nightlyRateUsd),
        commissionPercent: Number(formData.commissionPercent),
        amenities,
        images,
        description: formData.description,
        contactPhone: formData.contactPhone,
        contactEmail: formData.contactEmail,
      };

      const isEdit = Boolean(editingHotel);
      const res = await fetch('/api/v1/accommodations', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isEdit ? { id: editingHotel!.id, ...payload } : payload),
      });

      const data = await res.json();
      if (data.success) {
        toast.success(
          isEdit
            ? t('toasts.hotelUpdated', { name: data.data.hotel.name })
            : t('toasts.hotelRegistered', {
                name: data.data.hotel.name,
                fee: formData.commissionPercent,
              }),
          isEdit ? t('toasts.hotelUpdatedTitle') : t('toasts.hotelRegisteredTitle')
        );
        setIsHotelModalOpen(false);
        setEditingHotel(null);
        void fetchData(showInactive);
      } else {
        toast.error(
          translateApiError(
            data,
            tErrors,
            isEdit ? t('toasts.hotelUpdateFailed') : t('toasts.hotelRegisterFailed')
          ),
          isEdit ? t('toasts.updateErrorTitle') : t('toasts.registerErrorTitle')
        );
      }
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('toasts.hotelSaveNetError')),
        t('toasts.connectionErrorTitle')
      );
    } finally {
      setIsSavingHotel(false);
      setPendingConfirm(null);
    }
  };

  const handleSaveHotel = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingHotel) {
      setPendingConfirm({ kind: 'SAVE_HOTEL', hotel: editingHotel });
      return;
    }
    void executeSaveHotel();
  };

  const executeToggleHotelActive = async (hotel: Hotel, currentlyActive: boolean) => {
    setTogglingHotelId(hotel.id);

    try {
      const res = currentlyActive
        ? await fetch(`/api/v1/accommodations?id=${encodeURIComponent(hotel.id)}`, {
            method: 'DELETE',
          })
        : await fetch('/api/v1/accommodations', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: hotel.id, isActive: true }),
          });

      const data = await res.json();
      if (data.success) {
        toast.success(
          currentlyActive
            ? t('toasts.hotelDeactivated', { name: hotel.name })
            : t('toasts.hotelReactivated', { name: hotel.name }),
          currentlyActive
            ? t('toasts.hotelDeactivatedTitle')
            : t('toasts.hotelReactivatedTitle')
        );
        void fetchData(showInactive);
      } else {
        toast.error(
          translateApiError(data, tErrors, t('toasts.hotelStatusFailed')),
          t('toasts.statusErrorTitle')
        );
      }
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('toasts.hotelStatusNetError')),
        t('toasts.connectionErrorTitle')
      );
    } finally {
      setTogglingHotelId(null);
      setPendingConfirm(null);
    }
  };

  const handleToggleHotelActive = (hotel: Hotel) => {
    const currentlyActive = hotel.isActive !== false;
    setPendingConfirm({ kind: 'TOGGLE_HOTEL', hotel, currentlyActive });
  };

  const executeBookingStatusChange = async (
    bookingId: string,
    status: 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED'
  ) => {
    setUpdatingBookingId(bookingId);
    try {
      const res = await fetch('/api/v1/accommodations/bookings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, status }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(
          t('toasts.bookingStatusUpdated', {
            status: localizeEnumLabel(status, tEnums, 'status'),
          }),
          t('toasts.bookingUpdatedTitle')
        );
        void fetchData(showInactive);
      } else {
        toast.error(
          translateApiError(data, tErrors, t('toasts.bookingStatusFailed')),
          t('toasts.updateErrorTitle')
        );
      }
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('toasts.bookingNetError')),
        t('toasts.connectionErrorTitle')
      );
    } finally {
      setUpdatingBookingId(null);
      setPendingConfirm(null);
    }
  };

  const handleBookingStatusChange = (
    booking: Booking,
    targetStatus: 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED'
  ) => {
    setPendingConfirm({ kind: 'BOOKING_STATUS', booking, targetStatus });
  };

  const openEditBookingModal = (booking: Booking) => {
    setEditingBooking(booking);
    setBookingForm({
      checkInDate: formatDateInput(booking.checkInDate),
      checkOutDate: formatDateInput(booking.checkOutDate),
      roomType: booking.roomType || 'Deluxe Medical Suite',
      numGuests: String(booking.numGuests ?? 2),
      specialRequests: booking.specialRequests || '',
    });
  };

  const bookingStayPreview = editingBooking
    ? previewHotelStayCost(
        bookingForm.checkInDate,
        bookingForm.checkOutDate,
        Number(editingBooking.hotel?.nightlyRateUsd ?? 0)
      )
    : { valid: false, numNights: 0, totalUsd: 0 };

  const executeSaveBookingEdit = async () => {
    if (!editingBooking) return;
    setIsSavingBooking(true);

    try {
      const res = await fetch('/api/v1/accommodations/bookings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: editingBooking.id,
          checkInDate: bookingForm.checkInDate,
          checkOutDate: bookingForm.checkOutDate,
          roomType: bookingForm.roomType,
          numGuests: Number(bookingForm.numGuests),
          specialRequests: bookingForm.specialRequests,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(t('toasts.bookingDetailsUpdated'), t('toasts.bookingUpdatedTitle'));
        setEditingBooking(null);
        void fetchData(showInactive);
      } else {
        toast.error(
          translateApiError(data, tErrors, t('toasts.bookingUpdateFailed')),
          t('toasts.updateErrorTitle')
        );
      }
    } catch (err) {
      toast.error(
        translateApiError(err, tErrors, t('toasts.bookingNetError')),
        t('toasts.connectionErrorTitle')
      );
    } finally {
      setIsSavingBooking(false);
      setPendingConfirm(null);
    }
  };

  const handleSaveBookingEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBooking || !bookingStayPreview.valid) return;
    setPendingConfirm({ kind: 'SAVE_BOOKING', booking: editingBooking });
  };

  const workspaceTabs = useMemo(
    () => [
      {
        id: 'directory',
        label: t('directoryTitle', { count: hotels.length }),
        icon: <Building2 className="w-4 h-4" aria-hidden="true" />,
      },
      {
        id: 'ledger',
        label: t('ledgerTitle'),
        icon: <Receipt className="w-4 h-4" aria-hidden="true" />,
      },
    ],
    [t, hotels.length]
  );

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-medium text-surface-500">{t('loading')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ─── Header ───────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-surface-900">
            {t('title')}
          </h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">
            {t('subtitle')}
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {activeTab === 'directory' && (
              <label className="flex items-center gap-2 px-3 min-h-11 bg-white border border-surface-400 rounded-md text-[13px] font-medium text-surface-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showInactive}
                  onChange={(e) => setShowInactive(e.target.checked)}
                  className="w-4 h-4 rounded accent-primary-600"
                />
                {t('showInactive')}
              </label>
            )}

            <Link
              href="/admin/accommodations/create"
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3 py-1.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-[13px] font-medium border border-primary-700/20 shadow-2xs transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{t('addHotel')}</span>
            </Link>
          </div>
        )}
      </div>

      {/* ─── Revenue & Facilitation Fee Metrics Cards ─────────────────── */}
      <div className={`grid grid-cols-1 ${isAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-4`}>
        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-surface-500">{t('metricTotal')}</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums text-surface-900 mt-1.5">
              {t('staysBooked', { count: metrics.totalBookings })}
            </p>
            <p className="text-xs text-surface-500 mt-1">
              {t('acrossHotels', { count: hotels.length })}
            </p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <Bed className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-surface-500">{t('metricGross')}</p>
            <div className="mt-1.5">
              <PriceTag
                amountInINR={metrics.totalGrossRevenue}
                sourceCurrency="USD"
                size="2xl"
                showCode
              />
            </div>
            <p className="text-xs text-surface-500 mt-1">
              {t('grossDesc')}
            </p>
          </div>
          <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
            <DollarSign className="w-4 h-4" aria-hidden="true" />
          </div>
        </Card>

        {isAdmin && (
          <Card className="p-5 flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-surface-500">{t('metricCommission')}</p>
              <div className="mt-1.5">
                <PriceTag
                  amountInINR={metrics.totalCommissionEarned}
                  sourceCurrency="USD"
                  size="2xl"
                  showCode
                />
              </div>
              <p className="text-xs text-surface-500 mt-1">
                {t('commissionDesc')}
              </p>
            </div>
            <div className="w-9 h-9 rounded-md bg-surface-100 text-surface-600 border border-surface-200 flex items-center justify-center shrink-0">
              <Percent className="w-4 h-4" aria-hidden="true" />
            </div>
          </Card>
        )}
      </div>

      {/* ─── Workspace Underline Tabs ─────────────────────────────────── */}
      <Tabs
        tabs={workspaceTabs}
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as 'directory' | 'ledger')}
        variant="underline"
      />

      {activeTab === 'directory' ? (
        <TabPanel>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {hotels.map((hotel) => {
              const imageList = Array.isArray(hotel.images) ? hotel.images : [];
              const amenityList = Array.isArray(hotel.amenities) ? hotel.amenities : [];
              const safeImg = sanitizeHotelImageUrl(imageList[0] || DEFAULT_HOTEL_COVER_IMAGE);
              const isActive = hotel.isActive !== false;

              return (
                <Card
                  key={hotel.id}
                  padding="none"
                  className={`overflow-hidden transition-colors flex flex-col justify-between ${
                    isActive ? 'hover:border-surface-300' : 'border-surface-300 opacity-75'
                  }`}
                >
                  <div>
                    {/* Photo Banner */}
                    <div
                      role="img"
                      aria-label={hotel.name}
                      className="relative h-44 w-full bg-surface-100 bg-cover bg-center border-b border-surface-200 overflow-hidden"
                      style={safeImg ? { backgroundImage: `url("${safeImg}")` } : undefined}
                    >
                      <div className="absolute top-3 end-3 bg-surface-900/85 text-white px-2 py-0.5 rounded-md text-xs font-medium tabular-nums flex items-center gap-1">
                        <Star
                          className="w-3 h-3 fill-warning-400 text-warning-400"
                          aria-hidden="true"
                        />{' '}
                        {hotel.starRating}
                      </div>
                      {isAdmin && hotel.commissionPercent !== undefined && (
                        <div className="absolute bottom-3 start-3 bg-surface-900/85 text-white px-2 py-0.5 rounded-md text-xs font-medium tabular-nums">
                          {t('facilitationFeeBadge', { percent: String(hotel.commissionPercent) })}
                        </div>
                      )}
                      {!isActive && (
                        <div className="absolute top-3 start-3 bg-danger-700 text-white px-2 py-0.5 rounded-md text-xs font-medium">
                          {t('inactive')}
                        </div>
                      )}
                    </div>

                    {/* Details */}
                    <div className="p-5 space-y-3">
                      <div>
                        <h3 className="text-sm sm:text-base font-semibold text-surface-900 leading-snug">
                          {hotel.name}
                        </h3>
                        <p className="text-xs text-surface-500 flex items-center gap-1 mt-1">
                          <MapPin
                            className="w-3.5 h-3.5 text-surface-400 shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            {t('distanceKm', {
                              address: hotel.address,
                              distance: hotel.distanceKm,
                            })}
                          </span>
                        </p>
                      </div>

                      <p className="text-xs text-surface-600 leading-relaxed line-clamp-2">
                        {hotel.description}
                      </p>

                      {/* Medical Amenities Pills */}
                      <div className="flex items-center gap-1.5 flex-wrap pt-1">
                        {amenityList.slice(0, 3).map((amenity, idx) => (
                          <span
                            key={idx}
                            className="px-2 py-0.5 bg-surface-50 text-surface-700 rounded-md text-xs font-medium border border-surface-200"
                          >
                            {amenity}
                          </span>
                        ))}
                        {amenityList.length > 3 && (
                          <span className="text-xs font-medium text-surface-500">
                            {t('moreAmenities', { count: amenityList.length - 3 })}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Footer Pricing & Actions */}
                  <div className="p-5 pt-3.5 border-t border-surface-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-medium text-surface-500 block">
                          {t('nightlyRate')}
                        </span>
                        <div className="flex items-baseline gap-1 mt-0.5">
                          <PriceTag
                            amountInINR={Number(hotel.nightlyRateUsd)}
                            sourceCurrency="USD"
                            size="lg"
                          />
                          <span className="text-xs text-surface-500 font-normal">
                            {t('perNight')}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`px-2 py-0.5 text-xs font-medium rounded-md border ${
                          isActive
                            ? 'bg-success-50 text-success-800 border-success-200'
                            : 'bg-surface-100 text-surface-700 border-surface-200'
                        }`}
                      >
                        {isActive ? t('activePartner') : t('inactive')}
                      </span>
                    </div>

                    {isAdmin && (
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => openEditModal(hotel)}
                          className="flex-1"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t('edit')}</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={togglingHotelId === hotel.id}
                          onClick={() => handleToggleHotelActive(hotel)}
                          className={`flex-1 ${
                            isActive
                              ? 'text-danger-700 hover:bg-danger-50'
                              : 'text-success-700 hover:bg-success-50'
                          }`}
                        >
                          {isActive ? (
                            <>
                              <Power className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                {togglingHotelId === hotel.id ? t('deactivating') : t('deactivate')}
                              </span>
                            </>
                          ) : (
                            <>
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                {togglingHotelId === hotel.id ? t('reactivating') : t('reactivate')}
                              </span>
                            </>
                          )}
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </TabPanel>
      ) : (
        <TabPanel>
          <Card padding="none" className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow hover={false}>
                  <TableHead className="px-3">{t('colPatientName')}</TableHead>
                  <TableHead className="px-3">{t('colHotel')}</TableHead>
                  <TableHead className="px-3">{t('colDates')}</TableHead>
                  <TableHead className="px-3">{t('colTotal')}</TableHead>
                  {isAdmin && <TableHead className="px-3">{t('colFee')}</TableHead>}
                  <TableHead className="px-3">{t('colStatus')}</TableHead>
                  <TableHead align="end" className="px-3">
                    {t('colActions')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-surface-700">
                {bookings.length === 0 ? (
                  <TableRow hover={false}>
                    <TableCell
                      colSpan={isAdmin ? 7 : 6}
                      align="center"
                      className="p-8 text-surface-500"
                    >
                      {t('emptyBookings')}
                    </TableCell>
                  </TableRow>
                ) : (
                  bookings.map((b) => {
                    const isBusy = updatingBookingId === b.id;
                    const canCheckIn = b.status === 'PENDING' || b.status === 'CONFIRMED';
                    const canComplete = b.status === 'CHECKED_IN';
                    const canCancel = b.status === 'PENDING' || b.status === 'CONFIRMED';
                    const canEditStay =
                      b.status === 'PENDING' ||
                      b.status === 'CONFIRMED' ||
                      b.status === 'CHECKED_IN';

                    return (
                      <TableRow key={b.id}>
                        <TableCell dataLabel={t('colPatientName')} className="px-3 py-3 max-w-[180px]">
                          <div className="space-y-0.5 min-w-0">
                            <p className="font-mono text-xs text-surface-500 truncate">
                              {b.bookingNo}
                            </p>
                            <p className="text-sm font-semibold text-surface-900 truncate">
                              {b.patient?.user?.fullName}
                            </p>
                          </div>
                        </TableCell>

                        <TableCell dataLabel={t('colHotel')} className="px-3 py-3 max-w-[190px]">
                          <div className="space-y-0.5 min-w-0">
                            <p
                              className="text-xs font-medium text-surface-900 truncate"
                              title={b.hotel?.name}
                            >
                              {b.hotel?.name}
                            </p>
                            <p className="text-xs text-surface-500 truncate mt-0.5">{b.roomType}</p>
                          </div>
                        </TableCell>

                        <TableCell dataLabel={t('colDates')} numeric className="px-3 py-3 text-surface-600">
                          <div className="space-y-0.5 min-w-0">
                            <p className="text-xs text-surface-800 tabular-nums whitespace-nowrap">
                              {formatLocalizedDate(b.checkInDate, locale, 'short')} –{' '}
                              {formatLocalizedDate(b.checkOutDate, locale, 'short')}
                            </p>
                            <p className="text-xs text-surface-500 tabular-nums mt-0.5">
                              {t('nightsCount', { nights: b.numNights })}
                            </p>
                          </div>
                        </TableCell>

                        <TableCell dataLabel={t('colTotal')} className="px-3 py-3 whitespace-nowrap">
                          <PriceTag
                            amountInINR={Number(b.totalAmountUsd)}
                            sourceCurrency="USD"
                            size="xs"
                            showCode
                          />
                        </TableCell>

                        {isAdmin && (
                          <TableCell dataLabel={t('colFee')} className="px-3 py-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 font-medium tabular-nums text-success-800 bg-success-50 px-2 py-0.5 rounded-md border border-success-200">
                              <span>+</span>
                              <PriceTag
                                amountInINR={Number(b.commissionAmountUsd)}
                                sourceCurrency="USD"
                                size="xs"
                                className="text-success-800"
                              />
                            </span>
                          </TableCell>
                        )}

                        <TableCell dataLabel={t('colStatus')} className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border ${getBookingStatusBadgeClass(
                              b.status
                            )}`}
                          >
                            {localizeEnumLabel(b.status, tEnums, 'status')}
                          </span>
                        </TableCell>

                        <TableCell dataLabel={t('colActions')} align="end" className="px-3 py-3">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canCheckIn && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleBookingStatusChange(b, 'CHECKED_IN')}
                                className="min-h-11 px-2.5 bg-info-50 hover:bg-info-100 text-info-800 border border-info-200 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50"
                              >
                                {t('checkIn')}
                              </button>
                            )}
                            {canComplete && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleBookingStatusChange(b, 'COMPLETED')}
                                className="min-h-11 px-2.5 bg-success-50 hover:bg-success-100 text-success-800 border border-success-200 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50"
                              >
                                {t('complete')}
                              </button>
                            )}
                            {canEditStay && (
                              <button
                                type="button"
                                disabled={isBusy}
                                aria-label={t('editDates')}
                                title={t('editDates')}
                                onClick={() => openEditBookingModal(b)}
                                className="inline-flex items-center justify-center min-h-11 min-w-11 w-11 h-11 bg-white hover:bg-surface-50 text-surface-700 border border-surface-300 rounded-md transition-colors disabled:opacity-50"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                            {canCancel && (
                              <button
                                type="button"
                                disabled={isBusy}
                                aria-label={t('cancel')}
                                title={t('cancel')}
                                onClick={() => handleBookingStatusChange(b, 'CANCELLED')}
                                className="inline-flex items-center justify-center min-h-11 min-w-11 w-11 h-11 bg-white hover:bg-danger-50 text-surface-500 hover:text-danger-700 border border-surface-300 hover:border-danger-200 rounded-md transition-colors disabled:opacity-50"
                              >
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </Card>
        </TabPanel>
      )}

      {/* ─── Edit Partner Hotel Modal ─────────────────────────────────── */}
      <Modal
        open={isHotelModalOpen}
        onClose={() => {
          if (isSavingHotel || pendingConfirm?.kind === 'SAVE_HOTEL') return;
          setIsHotelModalOpen(false);
          setEditingHotel(null);
        }}
        preventClose={isSavingHotel || pendingConfirm?.kind === 'SAVE_HOTEL'}
        title={
          editingHotel
            ? t('hotelModal.editTitle', { name: editingHotel.name })
            : t('hotelModal.newTitle')
        }
        subtitle={t('hotelModal.subtitle')}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveHotel} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor={hotelNameId} className="text-[13px] font-medium text-surface-700 block">
                {t('hotelModal.nameLabel')}
              </label>
              <input
                id={hotelNameId}
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder={t('hotelModal.namePlaceholder')}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-medium text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                required
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={hotelCityId} className="text-[13px] font-medium text-surface-700 block">
                {t('hotelModal.cityLabel')}
              </label>
              <input
                id={hotelCityId}
                type="text"
                value={formData.city}
                onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                placeholder={t('hotelModal.cityPlaceholder')}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-medium text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
                required
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor={hotelAddressId} className="text-[13px] font-medium text-surface-700 block">
              {t('hotelModal.addressLabel')}
            </label>
            <input
              id={hotelAddressId}
              type="text"
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              placeholder={t('hotelModal.addressPlaceholder')}
              className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="space-y-1">
              <label htmlFor={hotelDistId} className="text-[13px] font-medium text-surface-700 block">
                {t('hotelModal.distanceLabel')}
              </label>
              <input
                id={hotelDistId}
                type="number"
                step="0.1"
                min="0"
                value={formData.distanceKm}
                onChange={(e) => setFormData({ ...formData, distanceKm: e.target.value })}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-surface-900 focus:outline-none focus:border-primary-600"
                required
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={hotelStarsId} className="text-[13px] font-medium text-surface-700 block">
                {t('hotelModal.starLabel')}
              </label>
              <input
                id={hotelStarsId}
                type="number"
                step="0.1"
                min="1"
                max="5"
                value={formData.starRating}
                onChange={(e) => setFormData({ ...formData, starRating: e.target.value })}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-surface-900 focus:outline-none focus:border-primary-600"
                required
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={hotelRateId} className="text-[13px] font-medium text-surface-700 block">
                {t('hotelModal.rateLabel')}
              </label>
              <input
                id={hotelRateId}
                type="number"
                step="0.01"
                min="1"
                value={formData.nightlyRateUsd}
                onChange={(e) => setFormData({ ...formData, nightlyRateUsd: e.target.value })}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-surface-900 focus:outline-none focus:border-primary-600"
                required
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={hotelFeeId} className="text-[13px] font-medium text-surface-700 block">
                {t('hotelModal.feeLabel')}
              </label>
              <input
                id={hotelFeeId}
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={formData.commissionPercent}
                onChange={(e) => setFormData({ ...formData, commissionPercent: e.target.value })}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-semibold tabular-nums text-surface-900 focus:outline-none focus:border-primary-600"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor={hotelPhoneId} className="text-[13px] font-medium text-surface-700 block">
                {t('hotelModal.phoneLabel')}
              </label>
              <input
                id={hotelPhoneId}
                type="text"
                value={formData.contactPhone}
                onChange={(e) => setFormData({ ...formData, contactPhone: e.target.value })}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm tabular-nums text-surface-900 focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={hotelEmailId} className="text-[13px] font-medium text-surface-700 block">
                {t('hotelModal.emailLabel')}
              </label>
              <input
                id={hotelEmailId}
                type="email"
                value={formData.contactEmail}
                onChange={(e) => setFormData({ ...formData, contactEmail: e.target.value })}
                className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor={hotelAmenitiesId} className="text-[13px] font-medium text-surface-700 block">
              {t('hotelModal.amenitiesLabel')}
            </label>
            <input
              id={hotelAmenitiesId}
              type="text"
              value={formData.amenitiesInput}
              onChange={(e) => setFormData({ ...formData, amenitiesInput: e.target.value })}
              className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={hotelImagesId} className="text-[13px] font-medium text-surface-700 block">
              {t('hotelModal.imagesLabel')}
            </label>
            <textarea
              id={hotelImagesId}
              rows={3}
              value={formData.imageUrlsInput}
              onChange={(e) => setFormData({ ...formData, imageUrlsInput: e.target.value })}
              className="w-full px-3 py-2 bg-white border border-surface-400 rounded-md text-xs text-surface-900 focus:outline-none focus:border-primary-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={hotelDescId} className="text-[13px] font-medium text-surface-700 block">
              {t('hotelModal.descLabel')}
            </label>
            <textarea
              id={hotelDescId}
              rows={2}
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
            />
          </div>

          <div className="pt-4 flex items-center justify-end gap-2.5 border-t border-surface-200">
            <Button
              type="button"
              size="sm"
              disabled={isSavingHotel}
              onClick={() => {
                setIsHotelModalOpen(false);
                setEditingHotel(null);
              }}
              variant="secondary"
            >
              {t('cancel')}
            </Button>
            <Button type="submit" size="sm" isLoading={isSavingHotel} disabled={isSavingHotel}>
              {isSavingHotel
                ? t('hotelModal.saving')
                : editingHotel
                ? t('hotelModal.saveChanges')
                : t('hotelModal.registerBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ─── Edit Booking Stay Dates & Details Modal ──────────────────── */}
      <Modal
        open={Boolean(editingBooking)}
        onClose={() => {
          if (isSavingBooking || pendingConfirm?.kind === 'SAVE_BOOKING') return;
          setEditingBooking(null);
        }}
        preventClose={isSavingBooking || pendingConfirm?.kind === 'SAVE_BOOKING'}
        title={editingBooking?.hotel?.name || t('stayModal.fallbackTitle')}
        subtitle={
          editingBooking
            ? t('stayModal.subtitle', { bookingNo: editingBooking.bookingNo })
            : undefined
        }
        maxWidthClass="max-w-lg"
      >
        {editingBooking && (
          <form onSubmit={handleSaveBookingEdit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <DatePicker
                label={t('stayModal.checkInLabel')}
                required
                value={bookingForm.checkInDate}
                onChange={(val) =>
                  setBookingForm({ ...bookingForm, checkInDate: val })
                }
              />
              <DatePicker
                label={t('stayModal.checkOutLabel')}
                required
                value={bookingForm.checkOutDate}
                onChange={(val) =>
                  setBookingForm({ ...bookingForm, checkOutDate: val })
                }
              />
            </div>

            {!bookingStayPreview.valid && (
              <p role="alert" className="text-xs font-medium text-danger-800 bg-danger-50 border border-danger-200 rounded-md px-3 py-2">
                {t('stayModal.invalidDatesError')}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label htmlFor={bookingRoomTypeId} className="text-[13px] font-medium text-surface-700 block">
                  {t('stayModal.roomTypeLabel')}
                </label>
                <input
                  id={bookingRoomTypeId}
                  type="text"
                  value={bookingForm.roomType}
                  onChange={(e) =>
                    setBookingForm({ ...bookingForm, roomType: e.target.value })
                  }
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-medium text-surface-900 focus:outline-none focus:border-primary-600"
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={bookingGuestsId} className="text-[13px] font-medium text-surface-700 block">
                  {t('stayModal.guestsLabel')}
                </label>
                <input
                  id={bookingGuestsId}
                  type="number"
                  min="1"
                  max="10"
                  value={bookingForm.numGuests}
                  onChange={(e) =>
                    setBookingForm({ ...bookingForm, numGuests: e.target.value })
                  }
                  className="w-full min-h-11 px-3 py-2 bg-white border border-surface-400 rounded-md text-sm font-medium tabular-nums text-surface-900 focus:outline-none focus:border-primary-600"
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor={bookingRequestsId} className="text-[13px] font-medium text-surface-700 block">
                {t('stayModal.requestsLabel')}
              </label>
              <textarea
                id={bookingRequestsId}
                rows={2}
                value={bookingForm.specialRequests}
                onChange={(e) =>
                  setBookingForm({ ...bookingForm, specialRequests: e.target.value })
                }
                className="w-full px-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 focus:outline-none focus:border-primary-600"
              />
            </div>

            {bookingStayPreview.valid && Number(editingBooking.hotel?.nightlyRateUsd ?? 0) > 0 && (
              <div className="p-3 bg-surface-50 border border-surface-200 rounded-md flex items-center justify-between text-xs">
                <span className="font-medium text-surface-600">
                  {t('stayModal.recalculated', { nights: bookingStayPreview.numNights })}
                </span>
                <PriceTag
                  amountInINR={bookingStayPreview.totalUsd}
                  sourceCurrency="USD"
                  size="sm"
                  showCode
                />
              </div>
            )}

            <div className="pt-4 flex items-center justify-end gap-2.5 border-t border-surface-200">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={isSavingBooking}
                onClick={() => setEditingBooking(null)}
              >
                {t('cancel')}
              </Button>
              <Button
                type="submit"
                size="sm"
                isLoading={isSavingBooking}
                disabled={isSavingBooking || !bookingStayPreview.valid}
              >
                {isSavingBooking ? t('stayModal.updating') : t('stayModal.saveUpdate')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {(() => {
        if (!pendingConfirm) {
          return (
            <ConfirmDialog
              open={false}
              title=""
              message=""
              onConfirm={() => {}}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        if (pendingConfirm.kind === 'SAVE_HOTEL') {
          const { hotel } = pendingConfirm;
          const prevRate = Number(hotel.nightlyRateUsd);
          const nextRate = Number(formData.nightlyRateUsd);
          const prevFee = Number(hotel.commissionPercent ?? defaultCommissionPercent);
          const nextFee = Number(formData.commissionPercent);
          const commercialsChanged = prevRate !== nextRate || prevFee !== nextFee;

          const details: ConfirmDialogDetail[] = [
            {
              label: t('confirmHotel.nameLabel'),
              value: formData.name.trim() || hotel.name,
            },
            {
              label: t('confirmHotel.cityLabel'),
              value: formData.city.trim() || hotel.city,
            },
            {
              label: t('hotelModal.rateLabel'),
              value: prevRate !== nextRate ? `$${prevRate} → $${nextRate}` : `$${nextRate}`,
            },
            {
              label: t('hotelModal.feeLabel'),
              value: prevFee !== nextFee ? `${prevFee}% → ${nextFee}%` : `${nextFee}%`,
            },
          ];

          return (
            <ConfirmDialog
              open
              title={t('hotelModal.editTitle', { name: formData.name.trim() || hotel.name })}
              message={t('hotelModal.subtitle')}
              details={details}
              confirmLabel={t('hotelModal.saveChanges')}
              cancelLabel={t('cancel')}
              variant={commercialsChanged ? 'warning' : 'primary'}
              loading={isSavingHotel}
              onConfirm={() => void executeSaveHotel()}
              onCancel={() => {
                if (!isSavingHotel) setPendingConfirm(null);
              }}
            />
          );
        }

        if (pendingConfirm.kind === 'SAVE_BOOKING') {
          const { booking } = pendingConfirm;
          const guestName = booking.patient?.user?.fullName || t('confirmBooking.patientFallback');
          const guestCaseLabel = booking.caseId
            ? t('confirmBooking.caseSuffix', {
                guest: guestName,
                bookingNo: booking.bookingNo,
                caseShort: booking.caseId.slice(-6),
              })
            : t('confirmBooking.noCaseSuffix', {
                guest: guestName,
                bookingNo: booking.bookingNo,
              });
          const hotelLabel = booking.hotel?.city
            ? `${booking.hotel.name} (${booking.hotel.city})`
            : booking.hotel?.name || t('confirmBooking.hotelFallback');

          const details: ConfirmDialogDetail[] = [
            { label: t('confirmBooking.guestBookingLabel'), value: guestCaseLabel },
            { label: t('confirmBooking.hotelLabel'), value: hotelLabel },
            {
              label: t('colDates'),
              value: `${formatLocalizedDate(
                bookingForm.checkInDate,
                locale,
                'short'
              )} – ${formatLocalizedDate(bookingForm.checkOutDate, locale, 'short')} ${t(
                'nightsCount',
                { nights: bookingStayPreview.numNights }
              )}`,
            },
            { label: t('stayModal.roomTypeLabel'), value: bookingForm.roomType },
          ];

          return (
            <ConfirmDialog
              open
              title={t('stayModal.fallbackTitle')}
              message={t('stayModal.recalculated', { nights: bookingStayPreview.numNights })}
              details={details}
              confirmLabel={t('stayModal.saveUpdate')}
              cancelLabel={t('cancel')}
              variant="warning"
              loading={isSavingBooking}
              onConfirm={() => void executeSaveBookingEdit()}
              onCancel={() => {
                if (!isSavingBooking) setPendingConfirm(null);
              }}
            />
          );
        }

        if (pendingConfirm.kind === 'TOGGLE_HOTEL') {
          const { hotel, currentlyActive } = pendingConfirm;
          const details: ConfirmDialogDetail[] = [
            { label: t('confirmHotel.nameLabel'), value: hotel.name },
            { label: t('confirmHotel.cityLabel'), value: hotel.city },
            {
              label: t('confirmHotel.actionLabel'),
              value: currentlyActive
                ? t('confirmHotel.actionDeactivate')
                : t('confirmHotel.actionReactivate'),
            },
          ];

          return (
            <ConfirmDialog
              open
              title={
                currentlyActive
                  ? t('confirmHotel.titleDeactivate')
                  : t('confirmHotel.titleReactivate')
              }
              message={
                currentlyActive
                  ? t('confirmHotel.msgDeactivate')
                  : t('confirmHotel.msgReactivate')
              }
              details={details}
              confirmLabel={
                currentlyActive
                  ? t('confirmHotel.btnDeactivate')
                  : t('confirmHotel.btnReactivate')
              }
              variant={currentlyActive ? 'danger' : 'primary'}
              loading={togglingHotelId === hotel.id}
              onConfirm={() => void executeToggleHotelActive(hotel, currentlyActive)}
              onCancel={() => setPendingConfirm(null)}
            />
          );
        }

        const { booking, targetStatus } = pendingConfirm;
        const guestName = booking.patient?.user?.fullName || t('confirmBooking.patientFallback');
        const guestCaseLabel = booking.caseId
          ? t('confirmBooking.caseSuffix', {
              guest: guestName,
              bookingNo: booking.bookingNo,
              caseShort: booking.caseId.slice(-6),
            })
          : t('confirmBooking.noCaseSuffix', {
              guest: guestName,
              bookingNo: booking.bookingNo,
            });
        const hotelLabel = booking.hotel?.city
          ? `${booking.hotel.name} (${booking.hotel.city})`
          : booking.hotel?.name || t('confirmBooking.hotelFallback');

        const details: ConfirmDialogDetail[] = [
          { label: t('confirmBooking.guestBookingLabel'), value: guestCaseLabel },
          { label: t('confirmBooking.hotelLabel'), value: hotelLabel },
          {
            label: t('confirmBooking.targetStatusLabel'),
            value: localizeEnumLabel(targetStatus, tEnums, 'status'),
          },
        ];

        const configMap = {
          CHECKED_IN: {
            title: t('confirmBooking.titleCheckIn'),
            message: t('confirmBooking.msgCheckIn'),
            confirmLabel: t('confirmBooking.btnCheckIn'),
            variant: 'warning' as const,
          },
          COMPLETED: {
            title: t('confirmBooking.titleComplete'),
            message: t('confirmBooking.msgComplete'),
            confirmLabel: t('confirmBooking.btnComplete'),
            variant: 'primary' as const,
          },
          CANCELLED: {
            title: t('confirmBooking.titleCancel'),
            message: t('confirmBooking.msgCancel'),
            confirmLabel: t('confirmBooking.btnCancel'),
            variant: 'danger' as const,
          },
        }[targetStatus];

        return (
          <ConfirmDialog
            open
            title={configMap.title}
            message={configMap.message}
            details={details}
            confirmLabel={configMap.confirmLabel}
            variant={configMap.variant}
            loading={updatingBookingId === booking.id}
            onConfirm={() => void executeBookingStatusChange(booking.id, targetStatus)}
            onCancel={() => setPendingConfirm(null)}
          />
        );
      })()}
    </div>
  );
}
