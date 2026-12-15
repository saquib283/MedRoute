import {
  buildDispatchQueue,
  computeBookingFormCSla,
  type FormCAlertItem,
  type HotelStayRecord,
} from '@/components/hotel/hotel-types';

function makeStay(overrides: Partial<HotelStayRecord> = {}): HotelStayRecord {
  return {
    id: 'bk-1',
    bookingNo: 'HB-2026-001',
    status: 'CONFIRMED',
    checkInDate: '2026-12-12T10:00:00.000Z',
    checkOutDate: '2026-12-17T10:00:00.000Z',
    nights: 5,
    roomType: 'Recovery Suite',
    numGuests: 2,
    totalAmountUsd: 700,
    commissionAmountUsd: 105,
    patient: {
      nationality: 'Uzbekistan',
      primaryLanguage: 'Uzbek',
      user: { fullName: 'Dilshod Karimov' },
    },
    formCRegistrations: [],
    ...overrides,
  };
}

describe('Hotel UI Dispatch Queue & Form C SLA Helpers', () => {
  const nowMs = new Date('2026-12-11T12:00:00.000Z').getTime();

  it('distinguishes overdue Form C filings from within-window open filings', () => {
    const overdue = computeBookingFormCSla(
      [
        {
          id: 'fc-1',
          guestFullName: 'A',
          status: 'PENDING_SUBMISSION',
          deadline: '2026-12-11T10:00:00.000Z',
        },
      ],
      nowMs
    );
    expect(overdue.state).toBe('OVERDUE');
    expect(overdue.pendingCount).toBe(1);

    const withinWindow = computeBookingFormCSla(
      [
        {
          id: 'fc-2',
          guestFullName: 'B',
          status: 'PENDING_SUBMISSION',
          deadline: '2026-12-12T06:00:00.000Z',
        },
      ],
      nowMs
    );
    expect(withinWindow.state).toBe('PENDING_WINDOW');
    expect(withinWindow.soonestHoursRemaining).toBe(18);

    const filed = computeBookingFormCSla(
      [
        {
          id: 'fc-3',
          guestFullName: 'C',
          status: 'SUBMITTED_TO_BOI',
          deadline: '2026-12-10T10:00:00.000Z',
        },
      ],
      nowMs
    );
    expect(filed.state).toBe('FILED');
    expect(filed.filedCount).toBe(1);
  });

  it('orders dispatch queue by overdue Form C, open 24h Form C, arrivals, then in-house stays', () => {
    const alerts: FormCAlertItem[] = [
      {
        id: 'a-open',
        bookingId: 'bk-stay',
        bookingNo: 'HB-STAY',
        guestFullName: 'Guest Open',
        nationality: 'Iraq',
        passportNumber: '****1111',
        visaType: 'MEDICAL',
        arrivalDate: '2026-12-11T04:00:00.000Z',
        deadline: '2026-12-12T04:00:00.000Z',
        hoursRemaining: 16,
        isOverdue: false,
      },
      {
        id: 'a-late',
        bookingId: null,
        bookingNo: 'HB-LATE',
        guestFullName: 'Guest Late',
        nationality: 'UAE',
        passportNumber: '****9999',
        visaType: 'E_MEDICAL',
        arrivalDate: '2026-12-10T02:00:00.000Z',
        deadline: '2026-12-11T02:00:00.000Z',
        hoursRemaining: -10,
        isOverdue: true,
      },
    ];

    const arrivals = [
      makeStay({ id: 'bk-pend', bookingNo: 'HB-PEND', status: 'PENDING' }),
      makeStay({ id: 'bk-conf', bookingNo: 'HB-CONF', status: 'CONFIRMED' }),
    ];
    const inHouse = [
      makeStay({
        id: 'bk-stay',
        bookingNo: 'HB-STAY',
        status: 'CHECKED_IN',
        case: {
          manager: { fullName: 'Priya Nair', phone: '+91 98111 22334' },
        },
      }),
    ];

    const queue = buildDispatchQueue(alerts, arrivals, inHouse);
    expect(queue.map((entry) => entry.id)).toEqual([
      'fc-a-late',
      'fc-a-open',
      'arr-bk-conf',
      'arr-bk-pend',
      'stay-bk-stay',
    ]);
    // Links matching booking onto open Form C alert for Stay Pass display
    expect(queue[1].booking?.case?.manager?.fullName).toBe('Priya Nair');
  });
});
