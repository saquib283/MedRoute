import { NextRequest } from 'next/server';
import {
  getDefaultStayDates,
  previewHotelStayCost,
} from '@/lib/validation/booking-helpers';

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    hotel: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    hotelBooking: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    hospital: {
      findUnique: jest.fn(),
    },
    patient: {
      findUnique: jest.fn(),
    },
    auditLog: {
      create: jest.fn(),
    },
  },
}));

import prisma from '@/lib/prisma';
import {
  GET as getAccommodations,
  POST as postAccommodation,
  PUT as putAccommodation,
  DELETE as deleteAccommodation,
} from '@/app/api/v1/accommodations/route';
import {
  GET as getHotelBookings,
  PATCH as patchHotelBooking,
} from '@/app/api/v1/accommodations/bookings/route';

const mockedPrisma = prisma as unknown as {
  hotel: Record<string, jest.Mock>;
  hotelBooking: Record<string, jest.Mock>;
  hospital: Record<string, jest.Mock>;
  patient: Record<string, jest.Mock>;
  auditLog: Record<string, jest.Mock>;
};

describe('Task 3: Partner Accommodations & Hotel Booking Lifecycle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('computes dynamic future stay dates and rejects reversed dates in previewHotelStayCost (no Math.abs)', () => {
    const fixedNow = new Date('2026-11-23T10:00:00.000Z');
    const defaults = getDefaultStayDates(fixedNow);
    expect(defaults.checkInDate).toBe('2026-11-24');
    expect(defaults.checkOutDate).toBe('2026-11-29');

    const validPreview = previewHotelStayCost('2026-11-24', '2026-11-27', 110);
    expect(validPreview).toEqual({ valid: true, numNights: 3, totalUsd: 330 });

    const reversedPreview = previewHotelStayCost('2026-11-27', '2026-11-24', 110);
    expect(reversedPreview.valid).toBe(false);
    expect(reversedPreview.totalUsd).toBe(0);

    const sameDayPreview = previewHotelStayCost('2026-11-24', '2026-11-24', 110);
    expect(sameDayPreview.valid).toBe(false);
    expect(sameDayPreview.totalUsd).toBe(0);
  });

  it('strips commissionPercent on GET /api/v1/accommodations for MANAGER, PATIENT, DOCTOR, and anonymous callers while keeping it only for ADMIN', async () => {
    mockedPrisma.hotel.findMany.mockResolvedValue([
      {
        id: 'h-1',
        name: 'Taj Recovery',
        nightlyRateUsd: 120,
        commissionPercent: 18,
        isActive: true,
      },
    ]);

    const anonReq = new NextRequest('http://localhost/api/v1/accommodations?includeInactive=true');
    const anonRes = await getAccommodations(anonReq);
    const anonJson = await anonRes.json();
    expect(anonJson.data.hotels[0].commissionPercent).toBeUndefined();
    expect(mockedPrisma.hotel.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: true }),
      })
    );

    const patReq = new NextRequest('http://localhost/api/v1/accommodations', {
      headers: { 'x-user-id': 'pat-u-1', 'x-user-email': 'p@example.com', 'x-user-role': 'PATIENT' },
    });
    const patRes = await getAccommodations(patReq);
    const patJson = await patRes.json();
    expect(patJson.data.hotels[0].commissionPercent).toBeUndefined();

    const docReq = new NextRequest('http://localhost/api/v1/accommodations?includeInactive=true', {
      headers: { 'x-user-id': 'doc-1', 'x-user-email': 'd@example.com', 'x-user-role': 'DOCTOR' },
    });
    const docRes = await getAccommodations(docReq);
    const docJson = await docRes.json();
    expect(docJson.data.hotels[0].commissionPercent).toBeUndefined();
    expect(mockedPrisma.hotel.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: true }),
      })
    );

    const mgrReq = new NextRequest('http://localhost/api/v1/accommodations?includeInactive=true', {
      headers: { 'x-user-id': 'mgr-1', 'x-user-email': 'm@example.com', 'x-user-role': 'MANAGER' },
    });
    const mgrRes = await getAccommodations(mgrReq);
    const mgrJson = await mgrRes.json();
    expect(mgrJson.data.hotels[0].commissionPercent).toBeUndefined();
    expect(mockedPrisma.hotel.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: true }),
      })
    );

    const admReq = new NextRequest('http://localhost/api/v1/accommodations?includeInactive=true', {
      headers: { 'x-user-id': 'adm-1', 'x-user-email': 'a@example.com', 'x-user-role': 'ADMIN' },
    });
    const admRes = await getAccommodations(admReq);
    const admJson = await admRes.json();
    expect(admJson.data.hotels[0].commissionPercent).toBe(18);
    expect(mockedPrisma.hotel.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {},
      })
    );
  });

  it('updates and soft-deactivates partner hotels via PUT and DELETE /api/v1/accommodations', async () => {
    mockedPrisma.hotel.findUnique.mockResolvedValue({
      id: 'h-1',
      name: 'Taj Recovery',
      city: 'New Delhi',
      address: '12 Ring Road',
      nightlyRateUsd: 120,
      commissionPercent: 15,
      isActive: true,
    });
    mockedPrisma.hotel.update.mockResolvedValue({
      id: 'h-1',
      name: 'Taj Recovery Updated',
      nightlyRateUsd: 140,
      commissionPercent: 18,
      isActive: true,
    });

    const putReq = new NextRequest('http://localhost/api/v1/accommodations', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'adm-1',
        'x-user-email': 'a@example.com',
        'x-user-role': 'ADMIN',
      },
      body: JSON.stringify({
        id: 'h-1',
        name: 'Taj Recovery Updated',
        nightlyRateUsd: 140,
        commissionPercent: 18,
      }),
    });
    const putRes = await putAccommodation(putReq);
    expect(putRes.status).toBe(200);
    expect(mockedPrisma.hotel.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'h-1' },
        data: expect.not.objectContaining({
          description: null,
          contactPhone: null,
          contactEmail: null,
          nearHospitalId: null,
        }),
      })
    );
    expect(mockedPrisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'UPDATE',
          entityType: 'Hotel',
          entityId: 'h-1',
        }),
      })
    );

    // Reactivate / deactivate toggle via PUT is ADMIN-only (MANAGER blocked with 403)
    const mgrReactivateReq = new NextRequest('http://localhost/api/v1/accommodations', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'mgr-1',
        'x-user-email': 'm@example.com',
        'x-user-role': 'MANAGER',
      },
      body: JSON.stringify({ id: 'h-1', isActive: true }),
    });
    expect((await putAccommodation(mgrReactivateReq)).status).toBe(403);

    mockedPrisma.hotel.update.mockResolvedValueOnce({ id: 'h-1', isActive: true });
    const admReactivateReq = new NextRequest('http://localhost/api/v1/accommodations', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'adm-1',
        'x-user-email': 'a@example.com',
        'x-user-role': 'ADMIN',
      },
      body: JSON.stringify({ id: 'h-1', isActive: true }),
    });
    expect((await putAccommodation(admReactivateReq)).status).toBe(200);

    // Soft-deactivate via DELETE
    mockedPrisma.hotel.update.mockResolvedValueOnce({ id: 'h-1', isActive: false });
    const delReq = new NextRequest('http://localhost/api/v1/accommodations?id=h-1', {
      method: 'DELETE',
      headers: { 'x-user-id': 'adm-1', 'x-user-email': 'a@example.com', 'x-user-role': 'ADMIN' },
    });
    const delRes = await deleteAccommodation(delReq);
    expect(delRes.status).toBe(200);
    expect(mockedPrisma.hotel.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 'h-1' },
        data: { isActive: false },
      })
    );
    expect(mockedPrisma.auditLog.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'DEACTIVATE',
          entityType: 'Hotel',
          entityId: 'h-1',
        }),
      })
    );

    // Forbidden for PATIENT / DOCTOR
    const docPutReq = new NextRequest('http://localhost/api/v1/accommodations', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'doc-1',
        'x-user-email': 'd@example.com',
        'x-user-role': 'DOCTOR',
      },
      body: JSON.stringify({ id: 'h-1', name: 'Hack' }),
    });
    expect((await putAccommodation(docPutReq)).status).toBe(403);

    // Rejects invalid contactEmail and unsafe image URL schemes
    const badEmailReq = new NextRequest('http://localhost/api/v1/accommodations', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'adm-1',
        'x-user-email': 'a@example.com',
        'x-user-role': 'ADMIN',
      },
      body: JSON.stringify({ id: 'h-1', contactEmail: 'not-an-email' }),
    });
    expect((await putAccommodation(badEmailReq)).status).toBe(400);

    const jsImgReq = new NextRequest('http://localhost/api/v1/accommodations', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'adm-1',
        'x-user-email': 'a@example.com',
        'x-user-role': 'ADMIN',
      },
      body: JSON.stringify({ id: 'h-1', images: ['javascript:alert(1)'] }),
    });
    expect((await putAccommodation(jsImgReq)).status).toBe(400);

    const dataImgReq = new NextRequest('http://localhost/api/v1/accommodations', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'adm-1',
        'x-user-email': 'a@example.com',
        'x-user-role': 'ADMIN',
      },
      body: JSON.stringify({ id: 'h-1', images: ['data:text/html,<script>alert(1)</script>'] }),
    });
    expect((await putAccommodation(dataImgReq)).status).toBe(400);
  });

  it('allows PATIENT self-cancellation of CONFIRMED bookings and recalculates commission on MANAGER date updates', async () => {
    mockedPrisma.patient.findUnique.mockResolvedValue({ id: 'pat-1', userId: 'u-pat-1' });
    mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
      id: 'bk-1',
      patientId: 'pat-1',
      status: 'CONFIRMED',
      checkInDate: new Date('2026-12-01'),
      checkOutDate: new Date('2026-12-05'),
      roomType: 'Deluxe Recovery Suite',
      numGuests: 2,
      numNights: 4,
      totalAmountUsd: 400,
      commissionAmountUsd: 80,
      case: { id: 'case-1', managerId: 'mgr-1' },
      patient: { id: 'pat-1', assignedManagerId: 'mgr-1' },
      hotel: { id: 'h-1', nightlyRateUsd: 100, commissionPercent: 20 },
    });
    mockedPrisma.hotelBooking.update.mockResolvedValueOnce({
      id: 'bk-1',
      status: 'CANCELLED',
      commissionAmountUsd: 80,
      hotel: { id: 'h-1', name: 'Taj Recovery', commissionPercent: 20 },
    });

    const patCancel = new NextRequest('http://localhost/api/v1/accommodations/bookings', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'u-pat-1',
        'x-user-email': 'p@example.com',
        'x-user-role': 'PATIENT',
      },
      body: JSON.stringify({ bookingId: 'bk-1', status: 'CANCELLED' }),
    });
    const patCancelRes = await patchHotelBooking(patCancel);
    const patCancelJson = await patCancelRes.json();
    expect(patCancelRes.status).toBe(200);
    expect(patCancelJson.data.booking.commissionAmountUsd).toBeUndefined();
    expect(patCancelJson.data.booking.hotel.commissionPercent).toBeUndefined();
    expect(mockedPrisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'UPDATE_BOOKING',
          entityType: 'HotelBooking',
          entityId: 'bk-1',
        }),
      })
    );

    // GET /api/v1/accommodations/bookings also strips hotel.commissionPercent for PATIENT
    mockedPrisma.hotelBooking.findMany.mockResolvedValueOnce([
      {
        id: 'bk-1',
        status: 'CONFIRMED',
        totalAmountUsd: 400,
        commissionAmountUsd: 80,
        hotel: { id: 'h-1', name: 'Taj Recovery', commissionPercent: 20 },
      },
    ]);
    const patGetRes = await getHotelBookings(
      new NextRequest('http://localhost/api/v1/accommodations/bookings', {
        headers: { 'x-user-id': 'u-pat-1', 'x-user-email': 'p@example.com', 'x-user-role': 'PATIENT' },
      })
    );
    const patGetJson = await patGetRes.json();
    expect(patGetRes.status).toBe(200);
    expect(patGetJson.data.bookings[0].commissionAmountUsd).toBeUndefined();
    expect(patGetJson.data.bookings[0].hotel.commissionPercent).toBeUndefined();

    // Patient cannot cancel CHECKED_IN booking
    mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
      id: 'bk-checked',
      patientId: 'pat-1',
      status: 'CHECKED_IN',
      checkInDate: new Date('2026-12-01'),
      checkOutDate: new Date('2026-12-05'),
      case: null,
      patient: { id: 'pat-1', assignedManagerId: 'mgr-1' },
      hotel: { id: 'h-1', nightlyRateUsd: 100, commissionPercent: 20 },
    });
    const patCheckedInCancel = new NextRequest('http://localhost/api/v1/accommodations/bookings', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'u-pat-1',
        'x-user-email': 'p@example.com',
        'x-user-role': 'PATIENT',
      },
      body: JSON.stringify({ bookingId: 'bk-checked', status: 'CANCELLED' }),
    });
    expect((await patchHotelBooking(patCheckedInCancel)).status).toBe(400);

    // Manager scoped check: unassigned patient AND unassigned case gets 403
    mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
      id: 'bk-other',
      patientId: 'pat-2',
      status: 'CONFIRMED',
      checkInDate: new Date('2026-12-01'),
      checkOutDate: new Date('2026-12-05'),
      case: { id: 'case-other', managerId: 'mgr-other' },
      patient: { id: 'pat-2', assignedManagerId: 'mgr-other' },
      hotel: { id: 'h-1', nightlyRateUsd: 100, commissionPercent: 20 },
    });
    const otherMgrPatch = new NextRequest('http://localhost/api/v1/accommodations/bookings', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'mgr-1',
        'x-user-email': 'm@example.com',
        'x-user-role': 'MANAGER',
      },
      body: JSON.stringify({ bookingId: 'bk-other', status: 'CHECKED_IN' }),
    });
    expect((await patchHotelBooking(otherMgrPatch)).status).toBe(403);

    // Manager assigned via booking.case.managerId (even when patient.assignedManagerId differs) is allowed
    mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
      id: 'bk-case-mgr',
      patientId: 'pat-2',
      status: 'CONFIRMED',
      checkInDate: new Date('2026-12-01'),
      checkOutDate: new Date('2026-12-05'),
      case: { id: 'case-2', managerId: 'mgr-1' },
      patient: { id: 'pat-2', assignedManagerId: 'mgr-other' },
      hotel: { id: 'h-1', nightlyRateUsd: 100, commissionPercent: 20 },
    });
    mockedPrisma.hotelBooking.update.mockResolvedValueOnce({
      id: 'bk-case-mgr',
      status: 'CHECKED_IN',
    });
    const caseMgrPatch = new NextRequest('http://localhost/api/v1/accommodations/bookings', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'mgr-1',
        'x-user-email': 'm@example.com',
        'x-user-role': 'MANAGER',
      },
      body: JSON.stringify({ bookingId: 'bk-case-mgr', status: 'CHECKED_IN' }),
    });
    expect((await patchHotelBooking(caseMgrPatch)).status).toBe(200);

    // Terminal-state and invalid state-transition guards for ADMIN/MANAGER
    mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
      id: 'bk-cancelled',
      patientId: 'pat-1',
      status: 'CANCELLED',
      checkInDate: new Date('2026-12-01'),
      checkOutDate: new Date('2026-12-05'),
      case: { id: 'case-1', managerId: 'mgr-1' },
      patient: { id: 'pat-1', assignedManagerId: 'mgr-1' },
      hotel: { id: 'h-1', nightlyRateUsd: 100, commissionPercent: 20 },
    });
    const cancelledToCheckedIn = new NextRequest('http://localhost/api/v1/accommodations/bookings', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'adm-1',
        'x-user-email': 'a@example.com',
        'x-user-role': 'ADMIN',
      },
      body: JSON.stringify({ bookingId: 'bk-cancelled', status: 'CHECKED_IN' }),
    });
    expect((await patchHotelBooking(cancelledToCheckedIn)).status).toBe(400);

    mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
      id: 'bk-completed',
      patientId: 'pat-1',
      status: 'COMPLETED',
      checkInDate: new Date('2026-12-01'),
      checkOutDate: new Date('2026-12-05'),
      case: { id: 'case-1', managerId: 'mgr-1' },
      patient: { id: 'pat-1', assignedManagerId: 'mgr-1' },
      hotel: { id: 'h-1', nightlyRateUsd: 100, commissionPercent: 20 },
    });
    const editCompletedDates = new NextRequest('http://localhost/api/v1/accommodations/bookings', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'adm-1',
        'x-user-email': 'a@example.com',
        'x-user-role': 'ADMIN',
      },
      body: JSON.stringify({ bookingId: 'bk-completed', checkOutDate: '2026-12-08' }),
    });
    expect((await patchHotelBooking(editCompletedDates)).status).toBe(400);

    mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
      id: 'bk-pending',
      patientId: 'pat-1',
      status: 'PENDING',
      checkInDate: new Date('2026-12-01'),
      checkOutDate: new Date('2026-12-05'),
      case: { id: 'case-1', managerId: 'mgr-1' },
      patient: { id: 'pat-1', assignedManagerId: 'mgr-1' },
      hotel: { id: 'h-1', nightlyRateUsd: 100, commissionPercent: 20 },
    });
    const pendingToCompleted = new NextRequest('http://localhost/api/v1/accommodations/bookings', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'adm-1',
        'x-user-email': 'a@example.com',
        'x-user-role': 'ADMIN',
      },
      body: JSON.stringify({ bookingId: 'bk-pending', status: 'COMPLETED' }),
    });
    expect((await patchHotelBooking(pendingToCompleted)).status).toBe(400);

    // Manager extends stay to 6 nights -> total 600, commission 120
    mockedPrisma.hotelBooking.findUnique.mockResolvedValueOnce({
      id: 'bk-2',
      patientId: 'pat-1',
      status: 'CONFIRMED',
      checkInDate: new Date('2026-12-01'),
      checkOutDate: new Date('2026-12-05'),
      roomType: 'Deluxe Recovery Suite',
      numGuests: 2,
      numNights: 4,
      totalAmountUsd: 400,
      commissionAmountUsd: 80,
      case: { id: 'case-1', managerId: 'mgr-1' },
      patient: { id: 'pat-1', assignedManagerId: 'mgr-1' },
      hotel: { id: 'h-1', nightlyRateUsd: 100, commissionPercent: 20 },
    });
    mockedPrisma.hotelBooking.update.mockImplementationOnce(async ({ data }: { data: unknown }) => ({
      id: 'bk-2',
      ...(data as Record<string, unknown>),
    }));

    const mgrPatch = new NextRequest('http://localhost/api/v1/accommodations/bookings', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'mgr-1',
        'x-user-email': 'm@example.com',
        'x-user-role': 'MANAGER',
      },
      body: JSON.stringify({
        bookingId: 'bk-2',
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-07',
        status: 'CHECKED_IN',
      }),
    });
    const mgrPatchRes = await patchHotelBooking(mgrPatch);
    const mgrPatchJson = await mgrPatchRes.json();
    expect(mgrPatchRes.status).toBe(200);
    expect(mgrPatchJson.data.booking.numNights).toBe(6);
    expect(mgrPatchJson.data.booking.totalAmountUsd).toBe(600);
    // Commission recalculated internally on DB write, yet stripped from MANAGER response
    expect(mockedPrisma.hotelBooking.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          numNights: 6,
          totalAmountUsd: 600,
          commissionAmountUsd: 120,
        }),
      })
    );
    expect(mgrPatchJson.data.booking.commissionAmountUsd).toBeUndefined();
  });

  it('registers partner hotel via POST with optional nearHospitalId, isActive flag, and rejects unknown hospitals', async () => {
    mockedPrisma.hospital.findUnique.mockResolvedValueOnce(null);
    const badHospReq = new NextRequest('http://localhost/api/v1/accommodations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'adm-1',
        'x-user-email': 'a@example.com',
        'x-user-role': 'ADMIN',
      },
      body: JSON.stringify({
        name: 'Apollo Recovery Suites',
        city: 'Chennai',
        address: '21 Greams Lane',
        nearHospitalId: 'hosp-missing',
        nightlyRateUsd: 135,
      }),
    });
    expect((await postAccommodation(badHospReq)).status).toBe(400);

    mockedPrisma.hospital.findUnique.mockResolvedValueOnce({ id: 'hosp-1' });
    mockedPrisma.hotel.create.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'h-new',
      ...data,
    }));

    const validReq = new NextRequest('http://localhost/api/v1/accommodations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'adm-1',
        'x-user-email': 'a@example.com',
        'x-user-role': 'ADMIN',
      },
      body: JSON.stringify({
        name: 'Apollo Recovery Suites',
        city: 'Chennai',
        address: '21 Greams Lane',
        nearHospitalId: 'hosp-1',
        distanceKm: 0.4,
        starRating: 4.5,
        nightlyRateUsd: 135,
        commissionPercent: 14,
        amenities: ['Wheelchair Accessible', 'ICU Nurse On-Call'],
        images: ['https://images.unsplash.com/photo-1566073771259-6a8506099945'],
        description: 'Post-op medical recovery wing near Apollo.',
        contactPhone: '+91 4428290200',
        contactEmail: 'desk@apollosuites.example',
        isActive: false,
      }),
    });
    const res = await postAccommodation(validReq);
    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.data.hotel.isActive).toBe(false);
    expect(json.data.hotel.nearHospitalId).toBe('hosp-1');
  });
});
