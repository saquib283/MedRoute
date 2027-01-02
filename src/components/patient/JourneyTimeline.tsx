'use client';

/**
 * Afzal Healthcare — Patient-Friendly Phased Medical Journey Timeline
 * Distills multi-source care records into 5 calm, chronological phases with
 * progressive disclosure: only the active phase starts expanded.
 */

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  ArrowRight,
  BedDouble,
  Calendar,
  Check,
  ChevronDown,
  FileText,
  Plane,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { formatLocalizedDate, localizeEnumLabel } from '@/lib/i18n/format';
import { formatDoctorDisplayName } from '@/lib/validation/booking-helpers';

export type JourneyTabId = 'timeline' | 'treatment' | 'travel' | 'billing' | 'discharge';

interface MilestoneItem {
  id: string;
  title: string;
  subtitle?: string;
  dateLabel?: string;
  status: 'completed' | 'active' | 'upcoming' | 'cancelled';
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  href?: string;
}

interface PhaseGroup {
  id: 'review' | 'travel' | 'care' | 'recovery' | 'home';
  title: string;
  summary: string;
  items: MilestoneItem[];
  status: 'completed' | 'active' | 'upcoming';
}

export interface JourneyCaseData {
  id: string;
  status: string;
  carePathType?: string | null;
  createdAt: string;
  hospital?: { id: string; name: string; city?: string | null } | null;
  primaryDoctor?: { id: string; fullName: string } | null;
  treatmentPlans?: Array<{
    id: string;
    title: string;
    status: string;
    estimatedDuration?: string | null;
    createdAt: string;
    respondedAt?: string | null;
  }>;
  visaAssistances?: Array<{
    id: string;
    status: string;
    createdAt: string;
    generatedAt?: string | null;
    estimatedArrival?: string | null;
    hospital?: { name: string } | null;
  }>;
  travelLogistics?: {
    arrivalAirline?: string | null;
    arrivalFlightNo?: string | null;
    arrivalAt?: string | null;
    arrivalAirport?: string | null;
    departureAirline?: string | null;
    departureFlightNo?: string | null;
    departureAt?: string | null;
  } | null;
  transferBookings?: Array<{
    id: string;
    transferType: string;
    pickupLocation: string;
    dropLocation: string;
    scheduledAt: string;
    status: string;
    driverName?: string | null;
    vehicleType?: string | null;
  }>;
  hotelBookings?: Array<{
    id: string;
    bookingNo: string;
    roomType: string;
    checkInDate: string;
    checkOutDate: string;
    numNights: number;
    status: string;
    hotel?: { name: string; city: string } | null;
  }>;
  appointments?: Array<{
    id: string;
    appointmentType: string;
    scheduledAt: string;
    status: string;
    hospital?: { name: string } | null;
    doctor?: { fullName: string } | null;
  }>;
  dischargeSummaries?: Array<{
    id: string;
    dischargeDate: string;
    conditionAtDischarge: string;
    fitToTravel: boolean;
    fitToTravelDate?: string | null;
    doctor?: { fullName: string } | null;
  }>;
  fitToFlyClearance?: {
    isCleared: boolean;
    clearanceDate?: string | null;
    restrictions?: string | null;
    flightNumber?: string | null;
  } | null;
  followUps?: Array<{
    id: string;
    followUpType: string;
    scheduledAt: string;
    status: string;
    doctor?: { fullName: string } | null;
  }>;
}

interface JourneyTimelineProps {
  activeCase: JourneyCaseData;
  carePathType?: string | null;
  onSelectTab: (tab: JourneyTabId) => void;
}

const PHASE_ORDER_BY_STATUS: Record<string, number> = {
  INQUIRY_RECEIVED: 0,
  UNDER_REVIEW: 0,
  PRE_OP_CLEARANCE: 1,
  PLAN_CONFIRMED: 1,
  IN_TREATMENT: 2,
  ICU_RECOVERY: 3,
  WARD_RECOVERY: 3,
  POST_TREATMENT: 3,
  OUTPATIENT_RECUPERATION: 4,
  FIT_TO_FLY_CLEARED: 4,
  REMOTE_REHAB: 4,
  CLOSED: 4,
};

function formatShortDate(raw: string | null | undefined, locale: string): string | undefined {
  if (!raw) return undefined;
  const formatted = formatLocalizedDate(raw, locale, 'short');
  return formatted === '—' ? undefined : formatted;
}

function summarizePhase(
  items: MilestoneItem[],
  phaseStatus: 'completed' | 'active' | 'upcoming',
  fallbackDone: string,
  fallbackUpcoming: string,
  t: (key: string, values?: Record<string, string | number>) => string
): string {
  const completedCount = items.filter((item) => item.status === 'completed').length;
  const activeOrUpcomingCount = items.filter((item) => item.status !== 'cancelled').length;
  if (phaseStatus === 'completed') {
    return completedCount > 0 ? t('completedSteps', { count: completedCount }) : fallbackDone;
  }
  if (phaseStatus === 'active') {
    const activeOrNext =
      items.find((item) => item.status === 'active') ||
      items.find((item) => item.status === 'upcoming');
    return activeOrNext ? t('inProgressPrefix', { title: activeOrNext.title }) : t('activeStage');
  }
  return activeOrUpcomingCount > 0
    ? t('upcomingSteps', { count: activeOrUpcomingCount })
    : fallbackUpcoming;
}

export function JourneyTimeline({ activeCase, carePathType, onSelectTab }: JourneyTimelineProps) {
  const locale = useLocale();
  const t = useTranslations('patient.journey.timeline');
  const tEnums = useTranslations('enums');

  const activePhaseIndex = PHASE_ORDER_BY_STATUS[activeCase.status] ?? 0;
  const isClosed = activeCase.status === 'CLOSED';
  const effectiveCarePathType =
    (carePathType ?? activeCase.carePathType)?.trim().toUpperCase() || null;
  const isSecondOpinion = effectiveCarePathType === 'SECOND_OPINION';

  const phases = useMemo<PhaseGroup[]>(() => {
    const phaseStatus = (index: number): 'completed' | 'active' | 'upcoming' => {
      if (isClosed) return 'completed';
      if (index < activePhaseIndex) return 'completed';
      if (index === activePhaseIndex) return 'active';
      return 'upcoming';
    };

    // Phase 1: Case Review & Treatment Plan
    const reviewItems: MilestoneItem[] = [
      {
        id: 'case-opened',
        title: t('items.inquiryReceived'),
        subtitle: activeCase.hospital?.name
          ? t('items.reviewedWithHospital', { hospital: activeCase.hospital.name })
          : t('items.initialReviewStarted'),
        dateLabel: formatShortDate(activeCase.createdAt, locale),
        status: 'completed',
      },
    ];

    const plan = activeCase.treatmentPlans?.[0];
    if (plan) {
      const planAccepted = plan.status === 'ACCEPTED' || activePhaseIndex >= 1;
      reviewItems.push({
        id: `plan-${plan.id}`,
        title: plan.title,
        subtitle: planAccepted
          ? t('items.planConfirmed')
          : plan.status === 'SENT_TO_PATIENT'
          ? t('items.planReadyForSign')
          : t('items.planFinalizing'),
        dateLabel: formatShortDate(plan.respondedAt || plan.createdAt, locale),
        status: planAccepted ? 'completed' : 'active',
        icon: <Stethoscope className="w-4 h-4" aria-hidden="true" />,
        actionLabel: planAccepted ? t('links.viewPlan') : t('links.reviewSign'),
        onAction: () => onSelectTab('treatment'),
      });
    } else {
      reviewItems.push({
        id: 'plan-pending',
        title: t('items.planPendingTitle'),
        subtitle: t('items.planPendingSubtitle'),
        status: activePhaseIndex === 0 ? 'active' : 'upcoming',
        icon: <Stethoscope className="w-4 h-4" aria-hidden="true" />,
      });
    }

    // Phase 2: Visa, Arrival & Recovery Stay
    const travelItems: MilestoneItem[] = [];
    const visa = activeCase.visaAssistances?.[0];
    if (visa) {
      const visaDone =
        visa.status === 'SENT' || visa.status === 'GENERATED' || activePhaseIndex >= 2;
      travelItems.push({
        id: `visa-${visa.id}`,
        title: t('items.visaTitle'),
        subtitle: visa.hospital?.name
          ? t('items.visaHospital', { hospital: visa.hospital.name })
          : t('items.visaDefault'),
        dateLabel: formatShortDate(visa.generatedAt || visa.estimatedArrival || visa.createdAt, locale),
        status: visaDone ? 'completed' : phaseStatus(1) === 'active' ? 'active' : 'upcoming',
        icon: <Plane className="w-4 h-4" aria-hidden="true" />,
        actionLabel: t('links.visaTravel'),
        onAction: () => onSelectTab('travel'),
      });
    }

    if (activeCase.travelLogistics?.arrivalFlightNo || activeCase.travelLogistics?.arrivalAt) {
      const flightLabel = [
        activeCase.travelLogistics.arrivalAirline,
        activeCase.travelLogistics.arrivalFlightNo,
      ]
        .filter(Boolean)
        .join(' ');
      travelItems.push({
        id: 'inbound-flight',
        title: flightLabel ? `Inbound Flight · ${flightLabel}` : 'Inbound Flight Scheduled',
        subtitle: activeCase.travelLogistics.arrivalAirport || 'India Arrival Airport',
        dateLabel: formatShortDate(activeCase.travelLogistics.arrivalAt, locale),
        status: activePhaseIndex >= 2 ? 'completed' : phaseStatus(1) === 'active' ? 'active' : 'upcoming',
        icon: <Plane className="w-4 h-4" aria-hidden="true" />,
        actionLabel: t('links.visaTravel'),
        onAction: () => onSelectTab('travel'),
      });
    }

    const arrivalTransfers = (activeCase.transferBookings || []).filter(
      (tb) =>
        tb.transferType === 'AIRPORT_PICKUP' ||
        tb.transferType === 'HOSPITAL_TRANSFER' ||
        tb.transferType === 'HOTEL_TRANSFER'
    );
    for (const transfer of arrivalTransfers) {
      const transferStatus: MilestoneItem['status'] =
        transfer.status === 'CANCELLED'
          ? 'cancelled'
          : transfer.status === 'COMPLETED'
          ? 'completed'
          : transfer.status === 'IN_PROGRESS'
          ? 'active'
          : phaseStatus(1) === 'active'
          ? 'active'
          : 'upcoming';
      const extraMeta = [transfer.driverName, transfer.vehicleType].filter(Boolean).join(' · ');
      travelItems.push({
        id: `transfer-${transfer.id}`,
        title: localizeEnumLabel(transfer.transferType, tEnums, 'label'),
        subtitle: `${transfer.pickupLocation} → ${transfer.dropLocation}${extraMeta ? ` (${extraMeta})` : ''}`,
        dateLabel: formatShortDate(transfer.scheduledAt, locale),
        status: transferStatus,
        icon: <Plane className="w-4 h-4" aria-hidden="true" />,
        actionLabel: t('links.visaTravel'),
        onAction: () => onSelectTab('travel'),
      });
    }

    const hotelBookings = activeCase.hotelBookings || [];
    for (const hotel of hotelBookings) {
      const hotelStatus: MilestoneItem['status'] =
        hotel.status === 'CANCELLED'
          ? 'cancelled'
          : hotel.status === 'COMPLETED'
          ? 'completed'
          : hotel.status === 'CHECKED_IN' || hotel.status === 'CONFIRMED'
          ? 'active'
          : 'upcoming';
      travelItems.push({
        id: `hotel-${hotel.id}`,
        title: hotel.hotel?.name
          ? t('items.stayAtHotel', { hotel: hotel.hotel.name })
          : t('items.partnerHotelStay'),
        subtitle: t('items.stayDetails', { roomType: hotel.roomType, nights: hotel.numNights }),
        dateLabel: formatShortDate(hotel.checkInDate, locale),
        status: hotelStatus,
        icon: <BedDouble className="w-4 h-4" aria-hidden="true" />,
        actionLabel: t('links.manageStay'),
        href: '/patient/accommodations',
      });
    }

    if (!isSecondOpinion && travelItems.length === 0) {
      travelItems.push({
        id: 'travel-upcoming',
        title: t('items.travelPlaceholderTitle'),
        subtitle: t('items.travelPlaceholderSubtitle'),
        status: phaseStatus(1),
        icon: <Plane className="w-4 h-4" aria-hidden="true" />,
      });
    }

    // Phase 3: Hospital Consultation & Procedure
    const careAppointments = (activeCase.appointments || []).filter(
      (a) => a.appointmentType !== 'POST_OP_REVIEW'
    );
    const careItems: MilestoneItem[] = careAppointments.map((a) => ({
      id: `apt-${a.id}`,
      title: localizeEnumLabel(a.appointmentType, tEnums, 'label'),
      subtitle: [
        a.doctor?.fullName ? formatDoctorDisplayName(a.doctor.fullName) : null,
        a.hospital?.name || null,
      ]
        .filter(Boolean)
        .join(' · '),
      dateLabel: formatShortDate(a.scheduledAt, locale),
      status:
        a.status === 'COMPLETED'
          ? 'completed'
          : a.status === 'CANCELLED'
          ? 'cancelled'
          : phaseStatus(2) === 'active'
          ? 'active'
          : 'upcoming',
      icon: <Calendar className="w-4 h-4" aria-hidden="true" />,
    }));

    if (careItems.length === 0) {
      careItems.push({
        id: 'procedure-placeholder',
        title: activeCase.hospital?.name
          ? t('items.procedureAt', { hospital: activeCase.hospital.name })
          : t('items.hospitalAdmission'),
        subtitle: activeCase.primaryDoctor?.fullName
          ? t('items.attendingSpecialist', {
              doctor: formatDoctorDisplayName(activeCase.primaryDoctor.fullName),
            })
          : t('items.confirmedAfterEval'),
        status: phaseStatus(2),
        icon: <Stethoscope className="w-4 h-4" aria-hidden="true" />,
      });
    }

    // Phase 4: In-Hospital Recovery & Discharge
    const recoveryItems: MilestoneItem[] = [];
    if (activePhaseIndex === 3) {
      recoveryItems.push({
        id: 'active-recovery-stage',
        title:
          activeCase.status === 'ICU_RECOVERY'
            ? t('items.icuMonitoring')
            : activeCase.status === 'POST_TREATMENT'
            ? t('items.postTreatmentObs')
            : t('items.wardRecoveryTitle'),
        subtitle: activeCase.hospital?.name
          ? t('items.clinicalMonitoringAt', { hospital: activeCase.hospital.name })
          : t('items.dailyRounds'),
        status: 'active',
      });
    }

    const postOpReviews = (activeCase.appointments || []).filter(
      (a) => a.appointmentType === 'POST_OP_REVIEW'
    );
    for (const review of postOpReviews) {
      recoveryItems.push({
        id: `apt-${review.id}`,
        title: t('items.postOpReview'),
        subtitle: review.doctor?.fullName ? formatDoctorDisplayName(review.doctor.fullName) : undefined,
        dateLabel: formatShortDate(review.scheduledAt, locale),
        status:
          review.status === 'COMPLETED'
            ? 'completed'
            : review.status === 'CANCELLED'
            ? 'cancelled'
            : phaseStatus(3) === 'active'
            ? 'active'
            : 'upcoming',
        icon: <Calendar className="w-4 h-4" aria-hidden="true" />,
      });
    }

    const discharge = activeCase.dischargeSummaries?.[0];
    if (discharge) {
      recoveryItems.push({
        id: `discharge-${discharge.id}`,
        title: t('items.dischargeTitle'),
        subtitle: t('items.dischargeCondition', {
          condition: localizeEnumLabel(discharge.conditionAtDischarge, tEnums, 'label'),
        }),
        dateLabel: formatShortDate(discharge.dischargeDate, locale),
        status: activePhaseIndex > 3 || discharge.fitToTravel ? 'completed' : 'active',
        icon: <FileText className="w-4 h-4" aria-hidden="true" />,
        actionLabel: t('links.viewDischarge'),
        onAction: () => onSelectTab('discharge'),
      });
    } else {
      recoveryItems.push({
        id: 'discharge-upcoming',
        title: t('items.dischargeUpcomingTitle'),
        subtitle: t('items.dischargeUpcomingSubtitle'),
        status: phaseStatus(3) === 'completed' ? 'completed' : 'upcoming',
        icon: <FileText className="w-4 h-4" aria-hidden="true" />,
      });
    }

    // Phase 5: Return Travel & Follow-Up
    const homeItems: MilestoneItem[] = [];
    const clearance = activeCase.fitToFlyClearance;
    if (!isSecondOpinion || clearance?.isCleared || discharge?.fitToTravel) {
      homeItems.push({
        id: 'fit-to-fly',
        title: t('items.fitToFlyTitle'),
        subtitle: clearance?.isCleared
          ? t('items.fitToFlyCleared')
          : t('items.fitToFlyPending'),
        dateLabel: formatShortDate(clearance?.clearanceDate || discharge?.fitToTravelDate, locale),
        status: clearance?.isCleared || discharge?.fitToTravel ? 'completed' : phaseStatus(4) === 'active' ? 'active' : 'upcoming',
        icon: <ShieldCheck className="w-4 h-4" aria-hidden="true" />,
      });
    }

    if (activeCase.travelLogistics?.departureFlightNo || activeCase.travelLogistics?.departureAt) {
      const depFlightLabel = [
        activeCase.travelLogistics.departureAirline,
        activeCase.travelLogistics.departureFlightNo,
      ]
        .filter(Boolean)
        .join(' ');
      homeItems.push({
        id: 'departure-flight',
        title: depFlightLabel ? `Return Flight · ${depFlightLabel}` : 'Return Flight Scheduled',
        subtitle: activeCase.travelLogistics.arrivalAirport || 'Departure Airport',
        dateLabel: formatShortDate(activeCase.travelLogistics.departureAt, locale),
        status: isClosed ? 'completed' : phaseStatus(4) === 'active' ? 'active' : 'upcoming',
        icon: <Plane className="w-4 h-4" aria-hidden="true" />,
        actionLabel: t('links.visaTravel'),
        onAction: () => onSelectTab('travel'),
      });
    }

    const departureTransfers = (activeCase.transferBookings || []).filter(
      (tb) => tb.transferType === 'AIRPORT_DROP'
    );
    for (const departureTransfer of departureTransfers) {
      const depStatus: MilestoneItem['status'] =
        departureTransfer.status === 'CANCELLED'
          ? 'cancelled'
          : departureTransfer.status === 'COMPLETED'
          ? 'completed'
          : departureTransfer.status === 'IN_PROGRESS'
          ? 'active'
          : 'upcoming';
      const depMeta = [departureTransfer.driverName, departureTransfer.vehicleType].filter(Boolean).join(' · ');
      homeItems.push({
        id: `transfer-${departureTransfer.id}`,
        title: localizeEnumLabel(departureTransfer.transferType, tEnums, 'label'),
        subtitle: `${departureTransfer.pickupLocation} → ${departureTransfer.dropLocation}${depMeta ? ` (${depMeta})` : ''}`,
        dateLabel: formatShortDate(departureTransfer.scheduledAt, locale),
        status: depStatus,
        icon: <Plane className="w-4 h-4" aria-hidden="true" />,
        actionLabel: t('links.visaTravel'),
        onAction: () => onSelectTab('travel'),
      });
    }

    const pendingFollowUps = (activeCase.followUps || []).filter((f) => f.status !== 'MISSED');
    if (pendingFollowUps.length > 0) {
      const nextFollowUp = pendingFollowUps[0];
      homeItems.push({
        id: 'follow-ups-summary',
        title: t('items.followUpsTitle', { count: pendingFollowUps.length }),
        subtitle: t('items.nextFollowUp', {
          type: localizeEnumLabel(nextFollowUp.followUpType, tEnums, 'label'),
        }),
        dateLabel: formatShortDate(nextFollowUp.scheduledAt, locale),
        status: pendingFollowUps.every((f) => f.status === 'COMPLETED') ? 'completed' : 'upcoming',
        actionLabel: t('links.allFollowUps'),
        onAction: () => onSelectTab('discharge'),
      });
    }

    const specs: Array<{
      id: PhaseGroup['id'];
      index: number;
      title: string;
      items: MilestoneItem[];
      fallbackDone: string;
      fallbackUpcoming: string;
    }> = [
      {
        id: 'review',
        index: 0,
        title: t('phases.review'),
        items: reviewItems,
        fallbackDone: t('fallbacks.reviewDone'),
        fallbackUpcoming: t('fallbacks.reviewPending'),
      },
      {
        id: 'travel',
        index: 1,
        title: t('phases.travel'),
        items: travelItems,
        fallbackDone: t('fallbacks.travelDone'),
        fallbackUpcoming: t('fallbacks.travelPending'),
      },
      {
        id: 'care',
        index: 2,
        title: t('phases.care'),
        items: careItems,
        fallbackDone: t('fallbacks.careDone'),
        fallbackUpcoming: t('fallbacks.carePending'),
      },
      {
        id: 'recovery',
        index: 3,
        title: t('phases.recovery'),
        items: recoveryItems,
        fallbackDone: t('fallbacks.recoveryDone'),
        fallbackUpcoming: t('fallbacks.recoveryPending'),
      },
      {
        id: 'home',
        index: 4,
        title: t('phases.home'),
        items: homeItems,
        fallbackDone: t('fallbacks.homeDone'),
        fallbackUpcoming: t('fallbacks.homePending'),
      },
    ];

    return specs
      .filter((spec) => !(isSecondOpinion && (spec.id === 'travel' || spec.id === 'home') && spec.items.length === 0))
      .map((spec) => {
        const status = phaseStatus(spec.index);
        return {
          id: spec.id,
          title: spec.title,
          items: spec.items,
          status,
          summary: summarizePhase(spec.items, status, spec.fallbackDone, spec.fallbackUpcoming, t),
        };
      });
  }, [activeCase, activePhaseIndex, isClosed, isSecondOpinion, locale, onSelectTab, t, tEnums]);

  // Progressive disclosure: only the active phase expands initially.
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});

  const isPhaseOpen = (phase: PhaseGroup): boolean => {
    if (expandedMap[phase.id] !== undefined) return expandedMap[phase.id];
    return phase.status === 'active';
  };

  const allExpanded = phases.every((phase) => isPhaseOpen(phase));

  const togglePhase = (phase: PhaseGroup) => {
    const currentlyOpen = isPhaseOpen(phase);
    setExpandedMap((prev) => ({ ...prev, [phase.id]: !currentlyOpen }));
  };

  const toggleFocusMode = () => {
    const nextState: Record<string, boolean> = {};
    phases.forEach((p) => {
      nextState[p.id] = allExpanded ? p.status === 'active' : true;
    });
    setExpandedMap(nextState);
  };

  // Show action callout only when the active stage has an actionable next step for the patient
  const currentPhase = phases.find((p) => p.status === 'active') || phases[phases.length - 1];
  const pendingActionItem = currentPhase.items.find(
    (item) => item.status === 'active' && Boolean(item.actionLabel) && (Boolean(item.onAction) || Boolean(item.href))
  );

  return (
    <div className="bg-white border border-surface-200 rounded-lg overflow-hidden">
      {/* Header bar with Focused vs Expand All toggle */}
      <div className="px-5 py-4 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-[-0.015em] text-surface-900">{t('heading')}</h2>
          <p className="text-[13px] text-surface-500 mt-0.5">
            {t('subheading')}
          </p>
        </div>
        <button
          type="button"
          onClick={toggleFocusMode}
          className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 rounded-md border border-surface-400 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors shrink-0"
        >
          <span>{allExpanded ? t('focusCurrent') : t('showAllStages')}</span>
        </button>
      </div>

      {/* Action Strip (only when patient action is actually required) */}
      {pendingActionItem && (
        <div className="px-5 py-3.5 bg-primary-50/40 border-b border-surface-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <p className="text-sm font-semibold text-surface-900">{pendingActionItem.title}</p>
            {pendingActionItem.subtitle && (
              <p className="text-xs text-surface-600">{pendingActionItem.subtitle}</p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {pendingActionItem.actionLabel && pendingActionItem.onAction && (
              <button
                type="button"
                onClick={pendingActionItem.onAction}
                className="inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold transition-colors"
              >
                <span>{pendingActionItem.actionLabel}</span>
                <ArrowRight className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
              </button>
            )}
            {pendingActionItem.actionLabel && pendingActionItem.href && (
              <Link
                href={pendingActionItem.href}
                className="inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-md bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold transition-colors"
              >
                <span>{pendingActionItem.actionLabel}</span>
                <ArrowRight className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      )}

      {/* 5 Clean Progressive Stages */}
      <div className="divide-y divide-surface-200">
        {phases.map((phase) => {
          const open = isPhaseOpen(phase);
          return (
            <section key={phase.id} aria-label={phase.title}>
              <button
                type="button"
                onClick={() => togglePhase(phase)}
                aria-expanded={open}
                className={`w-full px-5 py-3.5 min-h-11 flex items-center justify-between gap-4 text-start transition-colors ${
                  phase.status === 'active'
                    ? 'bg-white hover:bg-surface-50'
                    : 'bg-surface-50/40 hover:bg-surface-100/70'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border text-xs font-bold ${
                      phase.status === 'completed'
                        ? 'bg-success-50 border-success-400 text-success-700'
                        : phase.status === 'active'
                        ? 'bg-primary-600 border-primary-600 text-white'
                        : 'bg-white border-surface-300 text-surface-500'
                    }`}
                    aria-hidden="true"
                  >
                    {phase.status === 'completed' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : phase.status === 'active' ? (
                      <span className="w-2 h-2 rounded-full bg-white" />
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-surface-300" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-surface-900">{phase.title}</span>
                      {phase.status === 'active' && (
                        <span className="px-2 py-0.5 rounded bg-primary-50 text-primary-800 border border-primary-200 text-xs font-medium">
                          {t('currentBadge')}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-surface-500 truncate mt-0.5">{phase.summary}</p>
                  </div>
                </div>

                <ChevronDown
                  className={`w-4 h-4 text-surface-500 shrink-0 transition-transform duration-150 ${
                    open ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {open && (
                <ul className="px-5 pb-4 pt-1 space-y-1.5 bg-white">
                  {phase.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 ps-10 pe-2 py-2.5 rounded-md hover:bg-surface-50 transition-colors"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                            item.status === 'completed'
                              ? 'bg-success-500'
                              : item.status === 'active'
                              ? 'bg-primary-600'
                              : item.status === 'cancelled'
                              ? 'bg-danger-400'
                              : 'bg-surface-300'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-medium ${
                              item.status === 'cancelled'
                                ? 'text-surface-500 line-through'
                                : item.status === 'upcoming'
                                ? 'text-surface-600'
                                : 'text-surface-900'
                            }`}
                          >
                            {item.title}
                            {item.status === 'cancelled' && (
                              <span className="ms-2 inline-block no-underline text-xs font-medium text-danger-700">
                                ({localizeEnumLabel('CANCELLED', tEnums, 'status')})
                              </span>
                            )}
                          </p>
                          {item.subtitle && (
                            <p className="text-xs text-surface-500 leading-relaxed">
                              {item.subtitle}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 ps-4 sm:ps-0 shrink-0">
                        {item.dateLabel && (
                          <time className="text-xs text-surface-500 tabular-nums whitespace-nowrap">
                            {item.dateLabel}
                          </time>
                        )}
                        {item.actionLabel && item.onAction && (
                          <button
                            type="button"
                            onClick={item.onAction}
                            className="inline-flex items-center gap-1 min-h-11 px-2.5 rounded text-xs font-semibold text-primary-700 hover:bg-primary-50 transition-colors whitespace-nowrap"
                          >
                            <span>{item.actionLabel}</span>
                            <ArrowRight className="w-3 h-3 rtl-flip" aria-hidden="true" />
                          </button>
                        )}
                        {item.actionLabel && item.href && (
                          <Link
                            href={item.href}
                            className="inline-flex items-center gap-1 min-h-11 px-2.5 rounded text-xs font-semibold text-primary-700 hover:bg-primary-50 transition-colors whitespace-nowrap"
                          >
                            <span>{item.actionLabel}</span>
                            <ArrowRight className="w-3 h-3 rtl-flip" aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
