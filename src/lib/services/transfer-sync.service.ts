/**
 * Afzal Healthcare — Airport Arrival, Pickup Routing & Cross-Role Sync Service
 * Centralizes smart destination selection (Guest House / Hotel vs Direct to Hospital / Doctor),
 * two-way sync between Case.travelLogistics and TransferBooking, and non-clinical hotel /
 * clinical doctor & hospital IPS notification dispatch.
 */

import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import {
  NOTIFICATION_TRIGGERS,
  type TransferDestinationTypeValue,
  type TransferRoutingReasonValue,
} from '@/lib/constants';
import type { TravelLogisticsPayload } from '@/lib/validation/lifecycle-schemas';

export interface ActiveHotelBookingRef {
  id: string;
  bookingNo?: string | null;
  status: string;
  hotel?: {
    id?: string;
    name: string;
    city?: string | null;
    address?: string | null;
  } | null;
}

export interface HospitalRef {
  id?: string;
  name: string;
  city?: string | null;
}

export interface ResolvedPickupDestination {
  destinationType: TransferDestinationTypeValue;
  dropLocation: string;
  hotelBookingId: string | null;
  isUrgent: boolean;
  routingReason: TransferRoutingReasonValue;
}

export function pickActiveHotelBooking(
  bookings: ActiveHotelBookingRef[] | null | undefined
): ActiveHotelBookingRef | null {
  if (!Array.isArray(bookings) || bookings.length === 0) return null;
  return (
    bookings.find((b) => b.status === 'CHECKED_IN') ||
    bookings.find((b) => b.status === 'CONFIRMED') ||
    bookings.find((b) => b.status === 'PENDING') ||
    null
  );
}

/**
 * Resolve default airport pickup destination:
 * - Honors explicit HOSPITAL_DIRECT or urgent flag -> Hospital / Doctor
 * - Otherwise prefers active Guest House / Hotel booking
 * - Falls back to Hospital name only if no recovery stay is booked
 */
export function resolveDefaultPickupDestination(input: {
  logistics?: TravelLogisticsPayload | null;
  hospital?: HospitalRef | null;
  hotelBookings?: ActiveHotelBookingRef[] | null;
  caseIsUrgent?: boolean;
}): ResolvedPickupDestination {
  const { logistics, hospital, hotelBookings, caseIsUrgent } = input;
  const activeHotel = pickActiveHotelBooking(hotelBookings);
  const hospitalLabel = hospital?.name
    ? `${hospital.name}${hospital.city ? ` (${hospital.city})` : ''}`
    : 'Partner Hospital';
  const hotelLabel = activeHotel?.hotel?.name
    ? `${activeHotel.hotel.name}${activeHotel.hotel.city ? ` (${activeHotel.hotel.city})` : ''}`
    : null;

  const urgentRequested = Boolean(logistics?.pickupUrgentRequested);
  const wantsDirect =
    logistics?.pickupDestinationPreference === 'HOSPITAL_DIRECT' ||
    urgentRequested;

  if (wantsDirect) {
    const rawReason = logistics?.pickupRoutingReason;
    const routingReason: TransferRoutingReasonValue =
      rawReason === 'CLINICAL_URGENCY' ||
      rawReason === 'PATIENT_REQUEST' ||
      rawReason === 'SAME_DAY_APPOINTMENT' ||
      rawReason === 'COORDINATOR_DECISION' ||
      rawReason === 'STANDARD_RECOVERY_STAY'
        ? rawReason
        : urgentRequested || caseIsUrgent
        ? 'CLINICAL_URGENCY'
        : 'PATIENT_REQUEST';

    return {
      destinationType: 'HOSPITAL_DIRECT',
      dropLocation: hospitalLabel,
      hotelBookingId: null,
      isUrgent: urgentRequested || routingReason === 'CLINICAL_URGENCY',
      routingReason,
    };
  }

  if (activeHotel && hotelLabel) {
    return {
      destinationType: 'HOTEL',
      dropLocation: hotelLabel,
      hotelBookingId: activeHotel.id,
      isUrgent: false,
      routingReason: 'STANDARD_RECOVERY_STAY',
    };
  }

  return {
    destinationType: hospital?.name ? 'HOSPITAL_DIRECT' : 'GUEST_HOUSE',
    dropLocation: hospital?.name ? hospitalLabel : 'Recovery Stay / Guest House',
    hotelBookingId: null,
    isUrgent: Boolean(caseIsUrgent),
    routingReason: caseIsUrgent ? 'CLINICAL_URGENCY' : 'STANDARD_RECOVERY_STAY',
  };
}

/**
 * Auto-suggest AMBULANCE when routing reason is CLINICAL_URGENCY; callers may override.
 */
export function suggestVehicleForRouting(input: {
  isUrgent?: boolean;
  routingReason?: string | null;
  currentVehicleType?: string | null;
}): string | null {
  if (input.currentVehicleType && input.currentVehicleType.trim()) {
    return input.currentVehicleType.trim();
  }
  if (input.routingReason === 'CLINICAL_URGENCY' || input.isUrgent) {
    return 'AMBULANCE';
  }
  return null;
}

/**
 * Build fresh human-readable dispatch note summary for Case.travelLogistics.pickupDriverNotes
 * so changing coordinator receiver, driver, or vehicle never leaves stale text behind.
 */
export function buildTransferDriverNoteSummary(input: {
  receiverName?: string | null;
  receiverPhone?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  vehicleType?: string | null;
  flightNumber?: string | null;
  terminalInfo?: string | null;
  destinationType?: string | null;
  dropLocation?: string | null;
  isUrgent?: boolean;
}): string | null {
  const parts: string[] = [];
  if (input.receiverName) {
    parts.push(
      `Coordinator: ${input.receiverName}${input.receiverPhone ? ` (${input.receiverPhone})` : ''}`
    );
  }
  if (input.driverName) {
    parts.push(
      `Driver: ${input.driverName}${input.driverPhone ? ` (${input.driverPhone})` : ''}`
    );
  }
  if (input.vehicleType) {
    parts.push(input.vehicleType);
  }
  if (input.flightNumber) {
    parts.push(
      `Flight: ${input.flightNumber}${input.terminalInfo ? ` (${input.terminalInfo})` : ''}`
    );
  }
  if (input.destinationType === 'HOSPITAL_DIRECT' && input.dropLocation) {
    parts.push(`${input.isUrgent ? 'URGENT ' : ''}Direct to ${input.dropLocation}`);
  } else if (input.dropLocation) {
    parts.push(`To: ${input.dropLocation}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function buildSpecialRequestsFromLogistics(
  logistics: TravelLogisticsPayload
): string | null {
  const parts = [
    logistics.arrivalFlightNo ? `Flight: ${logistics.arrivalFlightNo}` : null,
    logistics.wheelchairSsrCode && logistics.wheelchairSsrCode !== 'NONE'
      ? `SSR: ${logistics.wheelchairSsrCode}`
      : null,
    logistics.pickupUrgentRequested ? 'URGENT' : null,
    logistics.pickupPreferenceNotes?.trim() || null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Forward sync: Case.travelLogistics -> TransferBooking.
 * - Updates any existing SCHEDULED AIRPORT_PICKUP so times/flight/SSR/preferences never drift.
 * - Creates a new AIRPORT_PICKUP only when staff confirms pickup and none exists yet.
 */
export async function syncTravelLogisticsToTransferBooking(params: {
  caseId: string;
  mergedLogistics: TravelLogisticsPayload;
  previousLogistics?: TravelLogisticsPayload | null;
  explicitDestinationChange?: boolean;
  isStaff: boolean;
  actorUserId?: string | null;
  hospital?: HospitalRef | null;
  hotelBookings?: ActiveHotelBookingRef[] | null;
  caseIsUrgent?: boolean;
}): Promise<{ synced: boolean; action: 'created' | 'updated' | 'skipped'; transferId?: string }> {
  const {
    caseId,
    mergedLogistics,
    previousLogistics,
    explicitDestinationChange,
    isStaff,
    actorUserId,
    hospital,
    hotelBookings,
    caseIsUrgent,
  } = params;
  if (
    typeof prisma.transferBooking?.findFirst !== 'function' ||
    typeof prisma.transferBooking?.create !== 'function'
  ) {
    return { synced: false, action: 'skipped' };
  }

  if (mergedLogistics.airportPickupRequired === false) {
    return { synced: false, action: 'skipped' };
  }

  const existingPickup = await prisma.transferBooking.findFirst({
    where: {
      caseId,
      transferType: 'AIRPORT_PICKUP',
      status: { notIn: ['CANCELLED', 'COMPLETED'] },
    },
    orderBy: { scheduledAt: 'asc' },
    select: {
      id: true,
      status: true,
      vehicleType: true,
      specialRequests: true,
      destinationType: true,
      dropLocation: true,
      hotelBookingId: true,
      isUrgent: true,
      routingReason: true,
    },
  });

  const resolvedDest = resolveDefaultPickupDestination({
    logistics: mergedLogistics,
    hospital,
    hotelBookings,
    caseIsUrgent,
  });

  const companionCount = Array.isArray(mergedLogistics.attendants)
    ? mergedLogistics.attendants.length
    : 0;
  const scheduledPickupDate = mergedLogistics.arrivalAt
    ? new Date(mergedLogistics.arrivalAt)
    : null;
  const hasValidDate =
    scheduledPickupDate !== null && !Number.isNaN(scheduledPickupDate.getTime());
  const specialRequests = buildSpecialRequestsFromLogistics(mergedLogistics);

  if (existingPickup && existingPickup.status === 'SCHEDULED') {
    if (typeof prisma.transferBooking?.update !== 'function') {
      return { synced: false, action: 'skipped' };
    }
    const hasDestinationDiff = previousLogistics
      ? mergedLogistics.pickupDestinationPreference !==
          previousLogistics.pickupDestinationPreference ||
        Boolean(mergedLogistics.pickupUrgentRequested) !==
          Boolean(previousLogistics.pickupUrgentRequested) ||
        mergedLogistics.pickupRoutingReason !==
          previousLogistics.pickupRoutingReason
      : false;
    const shouldUpdateDestination =
      isStaff && (explicitDestinationChange === true || hasDestinationDiff);
    const specialRequestsInputsChanged = previousLogistics
      ? mergedLogistics.arrivalFlightNo !== previousLogistics.arrivalFlightNo ||
        mergedLogistics.wheelchairSsrCode !== previousLogistics.wheelchairSsrCode ||
        Boolean(mergedLogistics.pickupUrgentRequested) !==
          Boolean(previousLogistics.pickupUrgentRequested) ||
        mergedLogistics.pickupPreferenceNotes !== previousLogistics.pickupPreferenceNotes
      : false;

    await prisma.transferBooking.update({
      where: { id: existingPickup.id },
      data: {
        ...(hasValidDate ? { scheduledAt: scheduledPickupDate! } : {}),
        ...(mergedLogistics.arrivalAirport?.trim()
          ? { pickupLocation: mergedLogistics.arrivalAirport.trim() }
          : {}),
        flightNumber: mergedLogistics.arrivalFlightNo?.trim() || null,
        passengerCount: Math.max(1, companionCount + 1),
        ...(specialRequests || specialRequestsInputsChanged ? { specialRequests } : {}),
        ...(shouldUpdateDestination
          ? {
              destinationType: resolvedDest.destinationType,
              dropLocation: resolvedDest.dropLocation,
              hotelBookingId: resolvedDest.hotelBookingId,
              isUrgent: resolvedDest.isUrgent,
              routingReason: resolvedDest.routingReason,
              vehicleType: suggestVehicleForRouting({
                isUrgent: resolvedDest.isUrgent,
                routingReason: resolvedDest.routingReason,
                currentVehicleType: existingPickup.vehicleType,
              }),
            }
          : {}),
        ...(isStaff && mergedLogistics.pickupDriverNotes !== undefined
          ? { notes: mergedLogistics.pickupDriverNotes?.trim() || null }
          : {}),
      },
    });
    return { synced: true, action: 'updated', transferId: existingPickup.id };
  }

  if (!existingPickup && isStaff && mergedLogistics.pickupConfirmed === true && hasValidDate) {
    const pickupLocation = mergedLogistics.arrivalAirport?.trim() || 'Arrival Airport';
    const flightNumber = mergedLogistics.arrivalFlightNo?.trim() || null;
    const created = await prisma.transferBooking.create({
      data: {
        caseId,
        transferType: 'AIRPORT_PICKUP',
        destinationType: resolvedDest.destinationType,
        routingReason: resolvedDest.routingReason,
        isUrgent: resolvedDest.isUrgent,
        hotelBookingId: resolvedDest.hotelBookingId,
        status: 'SCHEDULED',
        scheduledAt: scheduledPickupDate!,
        pickupLocation,
        dropLocation: resolvedDest.dropLocation,
        flightNumber,
        vehicleType: suggestVehicleForRouting({
          isUrgent: resolvedDest.isUrgent,
          routingReason: resolvedDest.routingReason,
        }),
        passengerCount: Math.max(1, companionCount + 1),
        specialRequests,
        notes: mergedLogistics.pickupDriverNotes?.trim() || null,
      },
    });

    await dispatchTransferNotifications({
      event: 'CREATED',
      actorUserId: actorUserId || '',
      caseId,
      transferType: 'AIRPORT_PICKUP',
      destinationType: resolvedDest.destinationType,
      pickupLocation,
      dropLocation: resolvedDest.dropLocation,
      flightNumber,
      isUrgent: resolvedDest.isUrgent,
      receiverName: null,
      driverName: null,
      status: 'SCHEDULED',
      hotelBookingId: resolvedDest.hotelBookingId,
    });

    return { synced: true, action: 'created', transferId: created.id };
  }

  return { synced: false, action: 'skipped' };
}

/**
 * Reverse sync: TransferBooking (POST/PUT /api/v1/manager/transfers) -> Case.travelLogistics
 * and ARRANGE_LOGISTICS clinical step.
 */
export async function syncTransferBookingToTravelLogistics(params: {
  transfer: {
    id?: string;
    caseId: string;
    transferType: string;
    status: string;
    scheduledAt: Date;
    destinationType?: string | null;
    dropLocation: string;
    flightNumber?: string | null;
    terminalInfo?: string | null;
    vehicleType?: string | null;
    driverName?: string | null;
    driverPhone?: string | null;
    isUrgent?: boolean;
    routingReason?: string | null;
    specialRequests?: string | null;
  };
  receiver?: { fullName: string; phone?: string | null } | null;
  flightNumberExplicitlySet?: boolean;
  specialRequestsExplicitlySet?: boolean;
}): Promise<void> {
  const { transfer, receiver, flightNumberExplicitlySet, specialRequestsExplicitlySet } = params;
  if (transfer.transferType !== 'AIRPORT_PICKUP') return;
  if (
    typeof prisma.case?.findUnique !== 'function' ||
    typeof prisma.case?.update !== 'function'
  ) {
    return;
  }

  const currentCase = await prisma.case.findUnique({
    where: { id: transfer.caseId },
    select: { travelLogistics: true, arrivalDate: true },
  });

  const existingLogistics =
    currentCase?.travelLogistics &&
    typeof currentCase.travelLogistics === 'object' &&
    !Array.isArray(currentCase.travelLogistics)
      ? (currentCase.travelLogistics as Record<string, unknown>)
      : {};

  const isCancelled = transfer.status === 'CANCELLED';
  let hasOtherActivePickup = false;
  if (isCancelled && typeof prisma.transferBooking?.findFirst === 'function') {
    const otherPickup = await prisma.transferBooking.findFirst({
      where: {
        caseId: transfer.caseId,
        transferType: 'AIRPORT_PICKUP',
        status: { not: 'CANCELLED' },
        ...(transfer.id ? { id: { not: transfer.id } } : {}),
      },
      select: { id: true },
    });
    hasOtherActivePickup = Boolean(otherPickup);
  }

  const freshDriverNotes = isCancelled
    ? null
    : buildTransferDriverNoteSummary({
        receiverName: receiver?.fullName,
        receiverPhone: receiver?.phone,
        driverName: transfer.driverName,
        driverPhone: transfer.driverPhone,
        vehicleType: transfer.vehicleType,
        flightNumber: transfer.flightNumber,
        terminalInfo: transfer.terminalInfo,
        destinationType: transfer.destinationType,
        dropLocation: transfer.dropLocation,
        isUrgent: transfer.isUrgent,
      });

  const hasValidScheduledAt =
    transfer.scheduledAt instanceof Date && !Number.isNaN(transfer.scheduledAt.getTime());

  const mergedLogistics: Record<string, unknown> = {
    ...existingLogistics,
    ...(!isCancelled ? { airportPickupRequired: true } : {}),
    pickupConfirmed: isCancelled ? hasOtherActivePickup : true,
    ...(isCancelled
      ? hasOtherActivePickup
        ? {}
        : { pickupDriverNotes: null }
      : { pickupDriverNotes: freshDriverNotes }),
    ...(!isCancelled && hasValidScheduledAt
      ? { arrivalAt: transfer.scheduledAt.toISOString() }
      : {}),
    ...(!isCancelled && transfer.destinationType === 'HOSPITAL_DIRECT'
      ? { pickupDestinationPreference: 'HOSPITAL_DIRECT' }
      : !isCancelled &&
        (transfer.destinationType === 'HOTEL' || transfer.destinationType === 'GUEST_HOUSE')
      ? { pickupDestinationPreference: 'GUEST_HOUSE' }
      : {}),
    ...(!isCancelled && transfer.isUrgent !== undefined
      ? { pickupUrgentRequested: transfer.isUrgent }
      : {}),
    ...(!isCancelled && transfer.routingReason
      ? { pickupRoutingReason: transfer.routingReason }
      : {}),
    ...(!isCancelled && transfer.flightNumber?.trim()
      ? { arrivalFlightNo: transfer.flightNumber.trim() }
      : !isCancelled && flightNumberExplicitlySet
      ? { arrivalFlightNo: null }
      : {}),
    ...(!isCancelled && specialRequestsExplicitlySet && !transfer.specialRequests?.trim()
      ? { pickupPreferenceNotes: null }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  await prisma.case.update({
    where: { id: transfer.caseId },
    data: {
      travelLogistics: mergedLogistics as Prisma.InputJsonValue,
      ...(!currentCase?.arrivalDate && !isCancelled
        ? { arrivalDate: transfer.scheduledAt }
        : {}),
    },
  });

  if (!isCancelled && typeof prisma.clinicalStep?.updateMany === 'function') {
    await prisma.clinicalStep.updateMany({
      where: {
        caseId: transfer.caseId,
        actionType: 'ARRANGE_LOGISTICS',
        status: { not: 'COMPLETED' },
      },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
  }
}

export interface TransferNotificationItem {
  userId: string;
  channel: 'IN_APP';
  title: string;
  body: string;
  triggerEvent: string;
}

export interface BuildTransferNotificationsInput {
  event:
    | 'CREATED'
    | 'UPDATED'
    | 'REDIRECTED_TO_HOSPITAL'
    | 'EN_ROUTE'
    | 'COMPLETED';
  actorUserId: string;
  patientUserId?: string | null;
  patientName: string;
  managerUserId?: string | null;
  doctorUserId?: string | null;
  hospitalAdminUserIds?: string[];
  hotelPartnerUserIds?: string[];
  transferType: string;
  destinationType?: string | null;
  pickupLocation: string;
  dropLocation: string;
  flightNumber?: string | null;
  isUrgent?: boolean;
  receiverName?: string | null;
  driverName?: string | null;
  status: string;
  notifyDriverOrStatusChange?: boolean;
}

/**
 * Pure notification routing matrix:
 * - Never leaks clinical diagnoses/reasons to hotel partners (non-clinical delayed/en-route text only).
 * - Alerts doctor + hospital IPS desk on direct-to-hospital, urgent, redirected, or en-route direct arrivals.
 * - Never notifies the actor who triggered the action.
 */
export function buildTransferNotificationRecipients(
  input: BuildTransferNotificationsInput
): TransferNotificationItem[] {
  const notifications: TransferNotificationItem[] = [];
  const seen = new Set<string>();
  const push = (
    userId: string | null | undefined,
    title: string,
    body: string,
    triggerEvent: string
  ) => {
    if (!userId || userId === input.actorUserId) return;
    const key = `${userId}:${triggerEvent}`;
    if (seen.has(key)) return;
    seen.add(key);
    notifications.push({ userId, channel: 'IN_APP', title, body, triggerEvent });
  };

  const isDirectHospital = input.destinationType === 'HOSPITAL_DIRECT';
  const isStay =
    input.destinationType === 'HOTEL' || input.destinationType === 'GUEST_HOUSE';
  const flightSuffix = input.flightNumber ? ` (Flight ${input.flightNumber})` : '';
  const contactNote = [
    input.receiverName ? `Coordinator: ${input.receiverName}` : null,
    input.driverName ? `Driver: ${input.driverName}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  const contactSuffix = contactNote ? ` · ${contactNote}` : '';
  const urgentPrefix = input.isUrgent ? '[URGENT] ' : '';

  if (input.event === 'CREATED') {
    push(
      input.patientUserId,
      isDirectHospital
        ? `${urgentPrefix}Direct Hospital Pickup Scheduled`
        : 'Ground Transfer Scheduled',
      `Your ${input.transferType.replace(/_/g, ' ').toLowerCase()} from ${input.pickupLocation} to ${input.dropLocation} is scheduled${contactSuffix}.`,
      NOTIFICATION_TRIGGERS.TRANSFER_SCHEDULED
    );

    if (isDirectHospital) {
      const clinicalTitle = `${urgentPrefix}Direct Airport Arrival to Hospital`;
      const clinicalBody = `${input.patientName}${flightSuffix} is scheduled to arrive directly at ${input.dropLocation} from ${input.pickupLocation}${contactSuffix}.`;
      push(
        input.doctorUserId,
        clinicalTitle,
        clinicalBody,
        NOTIFICATION_TRIGGERS.DIRECT_ARRIVAL_ALERT
      );
      for (const hospUid of input.hospitalAdminUserIds || []) {
        push(
          hospUid,
          clinicalTitle,
          clinicalBody,
          NOTIFICATION_TRIGGERS.DIRECT_ARRIVAL_ALERT
        );
      }
    } else if (isStay && input.transferType === 'AIRPORT_PICKUP') {
      for (const hotelUid of input.hotelPartnerUserIds || []) {
        push(
          hotelUid,
          'Guest Airport Pickup Scheduled',
          `${input.patientName}${flightSuffix} is scheduled for airport transfer to ${input.dropLocation}${contactSuffix}.`,
          NOTIFICATION_TRIGGERS.HOTEL_ARRIVAL_SCHEDULED
        );
      }
    }
  }

  if (input.event === 'REDIRECTED_TO_HOSPITAL') {
    push(
      input.patientUserId,
      `${urgentPrefix}Pickup Redirected to Hospital`,
      `Your pickup from ${input.pickupLocation} has been updated to go directly to ${input.dropLocation}${contactSuffix}.`,
      NOTIFICATION_TRIGGERS.TRANSFER_REDIRECTED
    );
    push(
      input.managerUserId,
      `${urgentPrefix}Airport Pickup Redirected`,
      `${input.patientName}'s pickup${flightSuffix} was redirected directly to ${input.dropLocation}.`,
      NOTIFICATION_TRIGGERS.TRANSFER_REDIRECTED
    );
    const alertTitle = `${urgentPrefix}Redirected Airport Arrival — Direct to Hospital`;
    const alertBody = `${input.patientName}${flightSuffix} has been redirected from the airport directly to ${input.dropLocation}${contactSuffix}. Please prepare for arrival.`;
    push(
      input.doctorUserId,
      alertTitle,
      alertBody,
      NOTIFICATION_TRIGGERS.DIRECT_ARRIVAL_ALERT
    );
    for (const hospUid of input.hospitalAdminUserIds || []) {
      push(
        hospUid,
        alertTitle,
        alertBody,
        NOTIFICATION_TRIGGERS.DIRECT_ARRIVAL_ALERT
      );
    }
    // Non-clinical delayed check-in notice for the recovery stay / guest house
    for (const hotelUid of input.hotelPartnerUserIds || []) {
      push(
        hotelUid,
        'Guest Arrival Delayed — Hospital Stop First',
        `${input.patientName}'s airport pickup is going to the hospital first. Expected check-in will follow once released.`,
        NOTIFICATION_TRIGGERS.HOTEL_ARRIVAL_DELAYED
      );
    }
  }

  if (input.event === 'EN_ROUTE') {
    push(
      input.patientUserId,
      'Your Pickup Team Is On the Way',
      `Your transfer from ${input.pickupLocation} to ${input.dropLocation} is now in progress${contactSuffix}.`,
      NOTIFICATION_TRIGGERS.TRANSFER_EN_ROUTE
    );
    if (isDirectHospital || input.isUrgent) {
      const enRouteBody = `${input.patientName}${flightSuffix} has been met at ${input.pickupLocation} and is en route to ${input.dropLocation}${contactSuffix}.`;
      push(
        input.doctorUserId,
        `${urgentPrefix}Patient En Route from Airport`,
        enRouteBody,
        NOTIFICATION_TRIGGERS.DIRECT_ARRIVAL_ALERT
      );
      for (const hospUid of input.hospitalAdminUserIds || []) {
        push(
          hospUid,
          `${urgentPrefix}Patient En Route from Airport`,
          enRouteBody,
          NOTIFICATION_TRIGGERS.DIRECT_ARRIVAL_ALERT
        );
      }
    } else if (isStay) {
      for (const hotelUid of input.hotelPartnerUserIds || []) {
        push(
          hotelUid,
          'Guest En Route from Airport',
          `${input.patientName}${flightSuffix} is now on the way to ${input.dropLocation}${contactSuffix}.`,
          NOTIFICATION_TRIGGERS.HOTEL_ARRIVAL_EN_ROUTE
        );
      }
    }
  }

  if (input.event === 'COMPLETED') {
    push(
      input.patientUserId,
      'Transfer Completed',
      `Your transfer to ${input.dropLocation} has been marked completed.`,
      NOTIFICATION_TRIGGERS.TRANSFER_COMPLETED
    );
  }

  if (input.event === 'UPDATED' && input.notifyDriverOrStatusChange) {
    push(
      input.patientUserId,
      'Ground Transfer Updated',
      `Your ${input.transferType.replace(/_/g, ' ').toLowerCase()} is now ${input.status.replace(/_/g, ' ').toLowerCase()}${contactSuffix}.`,
      NOTIFICATION_TRIGGERS.TRANSFER_UPDATED
    );
  }

  return notifications;
}

export async function dispatchTransferNotifications(params: {
  event: BuildTransferNotificationsInput['event'];
  actorUserId: string;
  caseId: string;
  transferType: string;
  destinationType?: string | null;
  pickupLocation: string;
  dropLocation: string;
  flightNumber?: string | null;
  isUrgent?: boolean;
  receiverName?: string | null;
  driverName?: string | null;
  status: string;
  hotelBookingId?: string | null;
  previousHotelBookingId?: string | null;
  notifyDriverOrStatusChange?: boolean;
}): Promise<void> {
  if (typeof prisma.notification?.createMany !== 'function') return;

  try {
    const caseData = await prisma.case.findUnique({
      where: { id: params.caseId },
      select: {
        managerId: true,
        hospitalId: true,
        primaryDoctor: { select: { userId: true } },
        patient: {
          select: {
            userId: true,
            user: { select: { fullName: true } },
          },
        },
      },
    });
    if (!caseData) return;

    const targetHotelBookingIds = [
      params.hotelBookingId,
      params.previousHotelBookingId,
    ].filter((id): id is string => Boolean(id));

    let hotelIds: string[] = [];
    if (
      targetHotelBookingIds.length > 0 &&
      typeof prisma.hotelBooking?.findMany === 'function'
    ) {
      const bookings = await prisma.hotelBooking.findMany({
        where: { id: { in: targetHotelBookingIds } },
        select: { hotelId: true },
      });
      hotelIds = Array.from(new Set(bookings.map((b) => b.hotelId).filter(Boolean)));
    }

    const [hospitalAdmins, hotelPartners] = await Promise.all([
      caseData.hospitalId && typeof prisma.user?.findMany === 'function'
        ? prisma.user.findMany({
            where: {
              role: 'HOSPITAL',
              hospitalId: caseData.hospitalId,
              isActive: true,
            },
            select: { id: true },
          })
        : Promise.resolve([]),
      hotelIds.length > 0 && typeof prisma.user?.findMany === 'function'
        ? prisma.user.findMany({
            where: {
              role: 'HOTEL',
              hotelId: { in: hotelIds },
              isActive: true,
            },
            select: { id: true },
          })
        : Promise.resolve([]),
    ]);

    const items = buildTransferNotificationRecipients({
      event: params.event,
      actorUserId: params.actorUserId,
      patientUserId: caseData.patient?.userId,
      patientName: caseData.patient?.user?.fullName || 'Patient',
      managerUserId: caseData.managerId,
      doctorUserId: caseData.primaryDoctor?.userId,
      hospitalAdminUserIds: hospitalAdmins.map((u) => u.id),
      hotelPartnerUserIds: hotelPartners.map((u) => u.id),
      transferType: params.transferType,
      destinationType: params.destinationType,
      pickupLocation: params.pickupLocation,
      dropLocation: params.dropLocation,
      flightNumber: params.flightNumber,
      isUrgent: params.isUrgent,
      receiverName: params.receiverName,
      driverName: params.driverName,
      status: params.status,
      notifyDriverOrStatusChange: params.notifyDriverOrStatusChange,
    });

    if (items.length > 0) {
      await prisma.notification.createMany({ data: items });
    }
  } catch (err) {
    console.warn('[Transfer Notification Dispatch Error]', err);
  }
}
