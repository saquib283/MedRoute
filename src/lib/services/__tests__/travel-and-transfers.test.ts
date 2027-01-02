import {
  formatDateTimeLocalInIst,
  parseIstDateTimeInputToIso,
} from '@/lib/validation/booking-helpers';
import {
  buildTransferDriverNoteSummary,
  buildTransferNotificationRecipients,
  resolveDefaultPickupDestination,
  suggestVehicleForRouting,
} from '@/lib/services/transfer-sync.service';
import { NOTIFICATION_TRIGGERS } from '@/lib/constants';

describe('IST datetime helpers for airport, flights & transfers', () => {
  it('parses naive datetime-local values strictly as IST (+05:30)', () => {
    expect(parseIstDateTimeInputToIso('2027-01-15T14:00')).toBe('2027-01-15T08:30:00.000Z');
    expect(parseIstDateTimeInputToIso('2027-01-15')).toBe('2027-01-14T18:30:00.000Z');
  });

  it('preserves timestamps that already contain an explicit offset or Z', () => {
    expect(parseIstDateTimeInputToIso('2027-01-15T08:30:00.000Z')).toBe('2027-01-15T08:30:00.000Z');
    expect(parseIstDateTimeInputToIso('2027-01-15T14:00:00+05:30')).toBe('2027-01-15T08:30:00.000Z');
  });

  it('formats UTC timestamps back into Asia/Kolkata (IST) datetime-local strings', () => {
    expect(formatDateTimeLocalInIst('2027-01-15T08:30:00.000Z')).toBe('2027-01-15T14:00');
    expect(formatDateTimeLocalInIst('2027-01-15T20:15:00.000Z')).toBe('2027-01-16T01:45');
    expect(formatDateTimeLocalInIst(null)).toBe('');
    expect(formatDateTimeLocalInIst('not-a-date')).toBe('');
  });
});

describe('airport pickup destination resolution & vehicle escalation', () => {
  const hospital = { id: 'hosp-1', name: 'Apollo Hospitals', city: 'Chennai' };
  const hotelBookings = [
    {
      id: 'hb-1',
      status: 'CONFIRMED',
      hotel: { id: 'h-1', name: 'Afzal Recovery Residency', city: 'Chennai' },
    },
  ];

  it('prefers the active guest house / hotel booking for standard arrivals', () => {
    const res = resolveDefaultPickupDestination({
      logistics: { pickupDestinationPreference: 'GUEST_HOUSE' },
      hospital,
      hotelBookings,
    });
    expect(res).toEqual({
      destinationType: 'HOTEL',
      dropLocation: 'Afzal Recovery Residency (Chennai)',
      hotelBookingId: 'hb-1',
      isUrgent: false,
      routingReason: 'STANDARD_RECOVERY_STAY',
    });
  });

  it('overrides the hotel booking when patient requests direct hospital / doctor visit', () => {
    const res = resolveDefaultPickupDestination({
      logistics: {
        pickupDestinationPreference: 'HOSPITAL_DIRECT',
        pickupUrgentRequested: false,
      },
      hospital,
      hotelBookings,
    });
    expect(res).toEqual({
      destinationType: 'HOSPITAL_DIRECT',
      dropLocation: 'Apollo Hospitals (Chennai)',
      hotelBookingId: null,
      isUrgent: false,
      routingReason: 'PATIENT_REQUEST',
    });
  });

  it('marks urgent direct arrivals with CLINICAL_URGENCY even if hotel is booked', () => {
    const res = resolveDefaultPickupDestination({
      logistics: { pickupUrgentRequested: true },
      hospital,
      hotelBookings,
    });
    expect(res.destinationType).toBe('HOSPITAL_DIRECT');
    expect(res.hotelBookingId).toBeNull();
    expect(res.isUrgent).toBe(true);
    expect(res.routingReason).toBe('CLINICAL_URGENCY');
  });

  it('suggests AMBULANCE on CLINICAL_URGENCY while honoring explicit staff override', () => {
    expect(suggestVehicleForRouting({ routingReason: 'CLINICAL_URGENCY' })).toBe('AMBULANCE');
    expect(suggestVehicleForRouting({ isUrgent: true })).toBe('AMBULANCE');
    expect(
      suggestVehicleForRouting({ routingReason: 'CLINICAL_URGENCY', currentVehicleType: 'SUV' })
    ).toBe('SUV');
    expect(suggestVehicleForRouting({ routingReason: 'STANDARD_RECOVERY_STAY' })).toBeNull();
  });

  it('builds fresh driver note summaries with coordinator, driver, vehicle, and flight', () => {
    const note = buildTransferDriverNoteSummary({
      receiverName: 'Priya Sharma',
      receiverPhone: '+919876543211',
      driverName: 'Rajesh',
      driverPhone: '+919900001122',
      vehicleType: 'AMBULANCE',
      flightNumber: 'HY 421',
      terminalInfo: 'T3 Gate 4',
      destinationType: 'HOSPITAL_DIRECT',
      dropLocation: 'Apollo Hospitals (Chennai)',
      isUrgent: true,
    });
    expect(note).toContain('Coordinator: Priya Sharma (+919876543211)');
    expect(note).toContain('Driver: Rajesh (+919900001122)');
    expect(note).toContain('AMBULANCE');
    expect(note).toContain('Flight: HY 421 (T3 Gate 4)');
    expect(note).toContain('URGENT Direct to Apollo Hospitals (Chennai)');
  });
});

describe('cross-role transfer notification routing matrix', () => {
  it('alerts patient, doctor, and hospital IPS on direct airport-to-hospital creation without notifying hotel or actor', () => {
    const items = buildTransferNotificationRecipients({
      event: 'CREATED',
      actorUserId: 'mgr-1',
      patientUserId: 'pat-1',
      patientName: 'Tariq Al-Mansoor',
      managerUserId: 'mgr-1',
      doctorUserId: 'doc-1',
      hospitalAdminUserIds: ['hosp-u1'],
      hotelPartnerUserIds: ['hotel-u1'],
      transferType: 'AIRPORT_PICKUP',
      destinationType: 'HOSPITAL_DIRECT',
      pickupLocation: 'DEL T3',
      dropLocation: 'Apollo Hospitals',
      flightNumber: 'HY 421',
      isUrgent: true,
      receiverName: 'Priya Sharma',
      status: 'SCHEDULED',
    });

    const userEvents = items.map((i) => `${i.userId}:${i.triggerEvent}`);
    expect(userEvents).toContain(`pat-1:${NOTIFICATION_TRIGGERS.TRANSFER_SCHEDULED}`);
    expect(userEvents).toContain(`doc-1:${NOTIFICATION_TRIGGERS.DIRECT_ARRIVAL_ALERT}`);
    expect(userEvents).toContain(`hosp-u1:${NOTIFICATION_TRIGGERS.DIRECT_ARRIVAL_ALERT}`);
    expect(userEvents.some((e) => e.startsWith('hotel-u1:'))).toBe(false);
    expect(userEvents.some((e) => e.startsWith('mgr-1:'))).toBe(false);
  });

  it('sends non-clinical delayed check-in notice to hotel on redirect to hospital', () => {
    const items = buildTransferNotificationRecipients({
      event: 'REDIRECTED_TO_HOSPITAL',
      actorUserId: 'admin-1',
      patientUserId: 'pat-1',
      patientName: 'Elena Smirnova',
      managerUserId: 'mgr-1',
      doctorUserId: 'doc-1',
      hospitalAdminUserIds: ['hosp-u1'],
      hotelPartnerUserIds: ['hotel-u1'],
      transferType: 'AIRPORT_PICKUP',
      destinationType: 'HOSPITAL_DIRECT',
      pickupLocation: 'DEL T3',
      dropLocation: 'Fortis Escorts',
      flightNumber: 'HY 421',
      isUrgent: true,
      status: 'SCHEDULED',
    });

    const hotelNotice = items.find((i) => i.userId === 'hotel-u1');
    expect(hotelNotice?.triggerEvent).toBe(NOTIFICATION_TRIGGERS.HOTEL_ARRIVAL_DELAYED);
    expect(hotelNotice?.body.toLowerCase()).not.toContain('urgent');
    expect(hotelNotice?.body).toContain('hospital first');
    expect(items.some((i) => i.userId === 'mgr-1')).toBe(true);
    expect(items.some((i) => i.userId === 'doc-1')).toBe(true);
    expect(items.some((i) => i.userId === 'hosp-u1')).toBe(true);
    expect(items.some((i) => i.userId === 'admin-1')).toBe(false);
  });

  it('notifies hotel when stay transfer moves EN_ROUTE, and doctor/hospital when urgent pickup moves EN_ROUTE', () => {
    const stayEnRoute = buildTransferNotificationRecipients({
      event: 'EN_ROUTE',
      actorUserId: 'mgr-1',
      patientUserId: 'pat-1',
      patientName: 'Guest A',
      doctorUserId: 'doc-1',
      hospitalAdminUserIds: ['hosp-u1'],
      hotelPartnerUserIds: ['hotel-u1'],
      transferType: 'AIRPORT_PICKUP',
      destinationType: 'HOTEL',
      pickupLocation: 'DEL T3',
      dropLocation: 'Afzal Recovery Residency',
      isUrgent: false,
      status: 'IN_PROGRESS',
    });
    expect(stayEnRoute.some((i) => i.userId === 'hotel-u1')).toBe(true);
    expect(stayEnRoute.some((i) => i.userId === 'doc-1')).toBe(false);

    const urgentEnRoute = buildTransferNotificationRecipients({
      event: 'EN_ROUTE',
      actorUserId: 'mgr-1',
      patientUserId: 'pat-1',
      patientName: 'Guest B',
      doctorUserId: 'doc-1',
      hospitalAdminUserIds: ['hosp-u1'],
      hotelPartnerUserIds: ['hotel-u1'],
      transferType: 'AIRPORT_PICKUP',
      destinationType: 'HOSPITAL_DIRECT',
      pickupLocation: 'DEL T3',
      dropLocation: 'Apollo Hospitals',
      isUrgent: true,
      status: 'IN_PROGRESS',
    });
    expect(urgentEnRoute.some((i) => i.userId === 'doc-1')).toBe(true);
    expect(urgentEnRoute.some((i) => i.userId === 'hosp-u1')).toBe(true);
    expect(urgentEnRoute.some((i) => i.userId === 'hotel-u1')).toBe(false);
  });
});
