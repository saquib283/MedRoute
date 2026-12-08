import { NextRequest } from 'next/server';

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    hotel: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    hotelBooking: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    formCRegistration: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    partnerSettlement: {
      findMany: jest.fn(),
    },
    commissionRule: {
      findMany: jest.fn(),
    },
    notification: {
      createMany: jest.fn().mockResolvedValue({ count: 2 }),
    },
    auditLog: {
      create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
    },
  },
}));

import prisma from '@/lib/prisma';
import { GET as getHotelDashboard } from '@/app/api/v1/hotel/dashboard/route';
import {
  GET as getHotelBookings,
  PATCH as patchHotelBooking,
} from '@/app/api/v1/hotel/bookings/route';
import {
  GET as getHotelFormC,
  POST as postHotelFormC,
  PUT as putHotelFormC,
} from '@/app/api/v1/hotel/form-c/route';
import { GET as getHotelFinance } from '@/app/api/v1/hotel/finance/route';
import {
  GET as getHotelProperty,
  PATCH as patchHotelProperty,
} from '@/app/api/v1/hotel/property/route';

const mockedPrisma = prisma as unknown as {
  hotel: Record<string, jest.Mock>;
  hotelBooking: Record<string, jest.Mock>;
  formCRegistration: Record<string, jest.Mock>;
  partnerSettlement: Record<string, jest.Mock>;
  commissionRule: Record<string, jest.Mock>;
  notification: Record<string, jest.Mock>;
  auditLog: Record<string, jest.Mock>;
};

function makeHeaders(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    'x-user-id': 'hotel-user-1',
    'x-user-email': 'taj.concierge@afzalhealthcare.in',
    'x-user-role': 'HOTEL',
    'x-user-hotel-id': 'hotel-1',
    ...overrides,
  };
}

describe('Partner Hotel Portal & API Workflow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Access control & scoping', () => {
    it('blocks non-HOTEL roles and HOTEL callers missing hotelId across hotel endpoints', async () => {
      const doctorReq = new NextRequest('http://localhost/api/v1/hotel/dashboard', {
        headers: makeHeaders({ 'x-user-role': 'DOCTOR' }),
      });
      expect((await getHotelDashboard(doctorReq)).status).toBe(403);

      const unlinkedHotelReq = new NextRequest('http://localhost/api/v1/hotel/finance', {
        headers: {
          'x-user-id': 'hotel-user-2',
          'x-user-email': 'unlinked@afzalhealthcare.in',
          'x-user-role': 'HOTEL',
        },
      });
      expect((await getHotelFinance(unlinkedHotelReq)).status).toBe(403);

      const crossHotelQuery = new NextRequest(
        'http://localhost/api/v1/hotel/property?hotelId=hotel-2',
        { headers: makeHeaders() }
      );
      mockedPrisma.hotel.findUnique.mockResolvedValueOnce({
        id: 'hotel-1',
        nightlyRateUsd: 140,
        commissionPercent: 15,
      });
      const propRes = await getHotelProperty(crossHotelQuery);
      expect(propRes.status).toBe(200);
      expect(mockedPrisma.hotel.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'hotel-1' } })
      );
    });
  });

  describe('Dashboard metrics & SLA computation', () => {
    it('aggregates hotel metrics, masks Form C passports, and flags overdue filings', async () => {
      const now = Date.now();
      mockedPrisma.hotel.findUnique.mockResolvedValueOnce({
        id: 'hotel-1',
        name: 'Taj Palace Recovery Suites',
        city: 'New Delhi',
        address: 'Diplomatic Enclave',
        distanceKm: 1.8,
        starRating: 5,
        nightlyRateUsd: 140,
        commissionPercent: 15,
        nearHospital: { id: 'hosp-1', name: 'Fortis Escorts', city: 'New Delhi' },
      });
      mockedPrisma.hotelBooking.findMany.mockResolvedValueOnce([
        {
          id: 'bk-1',
          bookingNo: 'HTL-1',
          roomType: 'Deluxe Suite',
          numGuests: 2,
          numNights: 4,
          checkInDate: new Date(now - 86_400_000),
          checkOutDate: new Date(now + 3 * 86_400_000),
          totalAmountUsd: 560,
          commissionAmountUsd: 84,
          status: 'CHECKED_IN',
          patient: { id: 'p-1', nationality: 'UAE', primaryLanguage: 'Arabic', user: { fullName: 'Ranya' } },
          formCRegistrations: [],
        },
        {
          id: 'bk-2',
          bookingNo: 'HTL-2',
          roomType: 'Standard Suite',
          numGuests: 1,
          numNights: 3,
          checkInDate: new Date(now),
          checkOutDate: new Date(now + 3 * 86_400_000),
          totalAmountUsd: 420,
          commissionAmountUsd: 63,
          status: 'PENDING',
          patient: { id: 'p-2', nationality: 'Oman', primaryLanguage: 'Arabic', user: { fullName: 'Tariq' } },
          formCRegistrations: [],
        },
        {
          id: 'bk-3',
          bookingNo: 'HTL-3',
          roomType: 'Suite',
          numGuests: 1,
          numNights: 2,
          checkInDate: new Date(now + 5 * 86_400_000),
          checkOutDate: new Date(now + 7 * 86_400_000),
          totalAmountUsd: 280,
          commissionAmountUsd: 42,
          status: 'CANCELLED',
          patient: { id: 'p-3', nationality: 'Kenya', primaryLanguage: 'English', user: { fullName: 'Grace' } },
          formCRegistrations: [],
        },
      ]);
      mockedPrisma.formCRegistration.findMany.mockResolvedValueOnce([
        {
          id: 'fc-overdue',
          bookingId: 'bk-1',
          booking: { id: 'bk-1', bookingNo: 'HTL-1' },
          guestFullName: 'Ranya Al-Hassan',
          nationality: 'UAE',
          passportNumber: 'A12345678',
          visaType: 'MEDICAL',
          arrivalDate: new Date(now - 30 * 3_600_000),
          deadline: new Date(now - 6 * 3_600_000),
          status: 'PENDING_SUBMISSION',
        },
      ]);

      const req = new NextRequest('http://localhost/api/v1/hotel/dashboard', {
        headers: makeHeaders(),
      });
      const res = await getHotelDashboard(req);
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.data.stats.checkedInCount).toBe(1);
      expect(json.data.stats.pendingCount).toBe(1);
      expect(json.data.stats.pendingFormCCount).toBe(1);
      expect(json.data.stats.overdueFormCCount).toBe(1);
      expect(json.data.stats.grossRevenueUsd).toBe(980);
      expect(json.data.stats.commissionAmountUsd).toBe(147);
      expect(json.data.stats.netPayoutUsd).toBe(833);
      expect(json.data.urgentFormCAlerts[0].passportNumber).not.toBe('A12345678');
      expect(json.data.urgentFormCAlerts[0].isOverdue).toBe(true);
    });
  });

  describe('Bookings workflow & cross-hotel isolation', () => {
    it('prevents cross-hotel booking mutations and recalculates tariffs on own bookings', async () => {
      mockedPrisma.hotel.findUnique.mockResolvedValueOnce({
        id: 'hotel-1',
        name: 'Taj Palace',
        city: 'New Delhi',
        nightlyRateUsd: 140,
        commissionPercent: 15,
      });
      mockedPrisma.hotelBooking.findMany.mockResolvedValueOnce([]);

      const listReq = new NextRequest('http://localhost/api/v1/hotel/bookings?status=PENDING', {
        headers: makeHeaders(),
      });
      const listRes = await getHotelBookings(listReq);
      expect(listRes.status).toBe(200);
      expect(mockedPrisma.hotelBooking.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ hotelId: 'hotel-1', status: 'PENDING' }),
        })
      );

      // Cross-hotel PATCH -> 403
      mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
        id: 'bk-other',
        hotelId: 'hotel-999',
        bookingNo: 'HTL-999',
        status: 'PENDING',
        checkInDate: new Date('2026-12-01'),
        checkOutDate: new Date('2026-12-05'),
        numNights: 4,
        totalAmountUsd: 400,
        hotel: { id: 'hotel-999', name: 'Other Hotel', nightlyRateUsd: 100, commissionPercent: 15 },
        case: { id: 'c-1', managerId: 'mgr-1' },
        patient: { id: 'p-1', userId: 'u-1', assignedManagerId: 'mgr-1' },
      });

      const forbiddenPatch = new NextRequest('http://localhost/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: makeHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ bookingId: 'bk-other', status: 'CONFIRMED' }),
      });
      expect((await patchHotelBooking(forbiddenPatch)).status).toBe(403);

      // Own-hotel CHECKED_IN status transition -> 200 + audit + notifications + sanitized guest payload
      mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
        id: 'bk-own',
        hotelId: 'hotel-1',
        patientId: 'p-1',
        caseId: 'c-1',
        bookingNo: 'HTL-101',
        status: 'CONFIRMED',
        checkInDate: new Date('2026-12-01'),
        checkOutDate: new Date('2026-12-05'),
        numNights: 4,
        totalAmountUsd: 560,
        hotel: { id: 'hotel-1', name: 'Taj Palace', nightlyRateUsd: 140, commissionPercent: 15 },
        case: { id: 'c-1', managerId: 'mgr-1' },
        patient: { id: 'p-1', userId: 'pat-user-1', assignedManagerId: 'mgr-1' },
      });
      mockedPrisma.hotelBooking.update.mockResolvedValueOnce({
        id: 'bk-own',
        hotelId: 'hotel-1',
        patientId: 'p-1',
        caseId: 'c-1',
        bookingNo: 'HTL-101',
        status: 'CHECKED_IN',
        totalAmountUsd: 560,
        commissionAmountUsd: 84,
        hotel: { id: 'hotel-1', name: 'Taj Palace', commissionPercent: 15 },
        patient: {
          id: 'p-1',
          nationality: 'UAE',
          user: { fullName: 'Ranya', email: 'ranya@example.com', phone: '+97150000' },
        },
      });

      const validPatch = new NextRequest('http://localhost/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: makeHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          bookingId: 'bk-own',
          status: 'CHECKED_IN',
        }),
      });
      const validRes = await patchHotelBooking(validPatch);
      const validJson = await validRes.json();

      expect(validRes.status).toBe(200);
      expect(mockedPrisma.hotelBooking.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'CHECKED_IN',
          }),
        })
      );
      expect(validJson.data.booking.commissionAmountUsd).toBe(84);
      expect(validJson.data.booking.caseId).toBeUndefined();
      expect(validJson.data.booking.patientId).toBeUndefined();
      expect(validJson.data.booking.patient.user.email).toBeUndefined();
      expect(mockedPrisma.notification.createMany).toHaveBeenCalledTimes(1);

      // HOTEL cannot alter stay dates or cancel bookings -> 403
      mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
        id: 'bk-own',
        hotelId: 'hotel-1',
        bookingNo: 'HTL-101',
        status: 'CONFIRMED',
        checkInDate: new Date('2026-12-01'),
        checkOutDate: new Date('2026-12-05'),
        numNights: 4,
        totalAmountUsd: 560,
        hotel: { id: 'hotel-1', name: 'Taj Palace', nightlyRateUsd: 140, commissionPercent: 15 },
        case: { id: 'c-1', managerId: 'mgr-1' },
        patient: { id: 'p-1', userId: 'pat-user-1', assignedManagerId: 'mgr-1' },
      });
      const dateHackPatch = new NextRequest('http://localhost/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: makeHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          bookingId: 'bk-own',
          status: 'CHECKED_IN',
          checkOutDate: '2026-12-06',
        }),
      });
      expect((await patchHotelBooking(dateHackPatch)).status).toBe(403);

      mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
        id: 'bk-own',
        hotelId: 'hotel-1',
        bookingNo: 'HTL-101',
        status: 'CHECKED_IN',
        checkInDate: new Date('2026-12-01'),
        checkOutDate: new Date('2026-12-05'),
        numNights: 4,
        totalAmountUsd: 560,
        hotel: { id: 'hotel-1', name: 'Taj Palace', nightlyRateUsd: 140, commissionPercent: 15 },
        case: { id: 'c-1', managerId: 'mgr-1' },
        patient: { id: 'p-1', userId: 'pat-user-1', assignedManagerId: 'mgr-1' },
      });
      const cancelHackPatch = new NextRequest('http://localhost/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: makeHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          bookingId: 'bk-own',
          status: 'CANCELLED',
        }),
      });
      expect((await patchHotelBooking(cancelHackPatch)).status).toBe(403);
    });
  });

  describe('e-FRRO Form C workflow', () => {
    it('enforces hotel ownership on POST/PUT and requires BoI reference when submitting', async () => {
      mockedPrisma.hotel.findUnique.mockResolvedValueOnce({
        id: 'hotel-1',
        name: 'Taj Palace',
        city: 'New Delhi',
      });
      mockedPrisma.formCRegistration.findMany.mockResolvedValueOnce([
        {
          id: 'fc-1',
          caseId: 'case-1',
          patientId: 'pat-1',
          passportNumber: 'A12345678',
          visaNumber: 'IND-MED-9988',
          deadline: new Date(Date.now() + 10 * 3_600_000),
          status: 'PENDING_SUBMISSION',
        },
      ]);
      mockedPrisma.hotelBooking.findMany.mockResolvedValueOnce([]);

      const getRes = await getHotelFormC(
        new NextRequest('http://localhost/api/v1/hotel/form-c', { headers: makeHeaders() })
      );
      expect(getRes.status).toBe(200);
      const getJson = await getRes.json();
      expect(getJson.data.records[0].passportNumber).not.toBe('A12345678');
      expect(getJson.data.records[0].visaNumber).toBe('********9988');
      expect(getJson.data.records[0].caseId).toBeUndefined();
      expect(getJson.data.records[0].patientId).toBeUndefined();

      // Cross-hotel booking on POST -> 403
      mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
        id: 'bk-foreign',
        hotelId: 'hotel-2',
        caseId: 'case-1',
        patientId: 'pat-1',
        hotel: { name: 'Other Hotel', city: 'Chennai' },
      });
      const crossPost = await postHotelFormC(
        new NextRequest('http://localhost/api/v1/hotel/form-c', {
          method: 'POST',
          headers: makeHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            bookingId: 'bk-foreign',
            guestFullName: 'Ahmed',
            nationality: 'UAE',
            passportNumber: 'M99887766',
            visaNumber: 'IND-MED-1',
            arrivalDate: '2026-11-29T10:00:00.000Z',
          }),
        })
      );
      expect(crossPost.status).toBe(403);

      // PUT without formCApplicationNumber -> 400
      mockedPrisma.formCRegistration.findUnique.mockResolvedValueOnce({
        id: 'fc-1',
        hotelId: 'hotel-1',
        status: 'PENDING_SUBMISSION',
        formCApplicationNumber: null,
        submittedAt: null,
        booking: { hotelId: 'hotel-1' },
      });
      const missingBoiPut = await putHotelFormC(
        new NextRequest('http://localhost/api/v1/hotel/form-c', {
          method: 'PUT',
          headers: makeHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ id: 'fc-1', status: 'SUBMITTED_TO_BOI' }),
        })
      );
      expect(missingBoiPut.status).toBe(400);
    });
  });

  describe('Property governance & concierge updates', () => {
    it('prevents HOTEL role from modifying contracted rate, name, address, or active status while allowing hospitality edits', async () => {
      const rateTamperReq = new NextRequest('http://localhost/api/v1/hotel/property', {
        method: 'PATCH',
        headers: makeHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          hotelId: 'hotel-1',
          nightlyRateUsd: 999,
          isActive: false,
        }),
      });
      expect((await patchHotelProperty(rateTamperReq)).status).toBe(403);

      mockedPrisma.hotel.findUnique.mockResolvedValueOnce({
        id: 'hotel-1',
        name: 'Taj Palace',
        address: 'Diplomatic Enclave',
        nightlyRateUsd: 140,
        commissionPercent: 15,
        isActive: true,
      });
      mockedPrisma.hotel.update.mockResolvedValueOnce({
        id: 'hotel-1',
        name: 'Taj Palace',
        address: 'Diplomatic Enclave',
        nightlyRateUsd: 140,
        commissionPercent: 15,
        amenities: ['Wheelchair Accessible', 'ICU Nurse On-Call'],
        contactPhone: '+91-11-26110202',
        isActive: true,
      });

      const patchReq = new NextRequest('http://localhost/api/v1/hotel/property', {
        method: 'PATCH',
        headers: makeHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          hotelId: 'hotel-1',
          amenities: ['Wheelchair Accessible', 'ICU Nurse On-Call'],
          contactPhone: '+91-11-26110202',
        }),
      });

      const res = await patchHotelProperty(patchReq);
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.data.hotel.commissionPercent).toBe(15);
      const updateCall = mockedPrisma.hotel.update.mock.calls[0][0] as {
        data: Record<string, unknown>;
      };
      expect(updateCall.data.commissionPercent).toBeUndefined();
      expect(updateCall.data.nightlyRateUsd).toBeUndefined();
      expect(updateCall.data.isActive).toBeUndefined();
      expect(updateCall.data.contactPhone).toBe('+91-11-26110202');
    });
  });
});
