import { NextRequest } from 'next/server';
import { encrypt } from '@/lib/auth/crypto';
import { canAccessRoute, hasPermission } from '@/lib/auth/rbac';
import { canUserAccessPatientDocument } from '@/lib/services/document-storage.service';

const mockHotelFindUnique = jest.fn();
const mockHotelFindMany = jest.fn();
const mockHotelUpdate = jest.fn();
const mockHotelBookingFindMany = jest.fn();
const mockHotelBookingFindUnique = jest.fn();
const mockHotelBookingUpdate = jest.fn();
const mockFormCFindMany = jest.fn();
const mockFormCFindUnique = jest.fn();
const mockFormCUpdate = jest.fn();
const mockPartnerSettlementFindMany = jest.fn();
const mockCommissionRuleFindMany = jest.fn();
const mockAuditLogCreate = jest.fn();

jest.mock('@/lib/prisma', () => {
  const prismaClient = {
    hotel: {
      findUnique: (...args: unknown[]) => mockHotelFindUnique(...args),
      findMany: (...args: unknown[]) => mockHotelFindMany(...args),
      update: (...args: unknown[]) => mockHotelUpdate(...args),
    },
    hotelBooking: {
      findMany: (...args: unknown[]) => mockHotelBookingFindMany(...args),
      findUnique: (...args: unknown[]) => mockHotelBookingFindUnique(...args),
      update: (...args: unknown[]) => mockHotelBookingUpdate(...args),
    },
    formCRegistration: {
      findMany: (...args: unknown[]) => mockFormCFindMany(...args),
      findUnique: (...args: unknown[]) => mockFormCFindUnique(...args),
      update: (...args: unknown[]) => mockFormCUpdate(...args),
    },
    partnerSettlement: {
      findMany: (...args: unknown[]) => mockPartnerSettlementFindMany(...args),
    },
    commissionRule: {
      findMany: (...args: unknown[]) => mockCommissionRuleFindMany(...args),
    },
    auditLog: {
      create: (...args: unknown[]) => mockAuditLogCreate(...args),
    },
  };
  return {
    __esModule: true,
    default: prismaClient,
    prisma: prismaClient,
  };
});

import {
  GET as getComplianceFormC,
  POST as postComplianceFormC,
  PUT as putComplianceFormC,
} from '@/app/api/v1/compliance/form-c/route';
import { GET as getFinanceSettlements } from '@/app/api/v1/finance/settlements/route';
import { GET as getAccommodations } from '@/app/api/v1/accommodations/route';
import {
  GET as getAccommodationsBookings,
  PATCH as patchAccommodationsBookings,
} from '@/app/api/v1/accommodations/bookings/route';
import { GET as getHotelDashboard } from '@/app/api/v1/hotel/dashboard/route';
import {
  GET as getHotelBookings,
  PATCH as patchHotelBookings,
} from '@/app/api/v1/hotel/bookings/route';
import { GET as getHotelFinance } from '@/app/api/v1/hotel/finance/route';
import {
  GET as getHotelFormC,
  PUT as putHotelFormC,
} from '@/app/api/v1/hotel/form-c/route';
import { PATCH as patchHotelProperty } from '@/app/api/v1/hotel/property/route';

function makeHotelHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'x-user-id': 'hotel-u-1',
    'x-user-email': 'concierge@hotel.in',
    'x-user-role': 'HOTEL',
    'x-user-hotel-id': 'hotel-1',
    ...extra,
  };
}

describe('Hotel Partner Privacy, Cross-Portal Isolation & Governance Restrictions', () => {
  const hotelActor = {
    userId: 'hotel-u-1',
    role: 'HOTEL' as const,
    email: 'concierge@hotel.in',
    hotelId: 'hotel-1',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('blocks HOTEL from non-hotel RBAC routes, document vault access, and cross-portal APIs', async () => {
    expect(canAccessRoute('HOTEL', '/hotel/dashboard')).toBe(true);
    expect(canAccessRoute('HOTEL', '/compliance')).toBe(false);
    expect(canAccessRoute('HOTEL', '/compliance/form-c')).toBe(false);
    expect(canAccessRoute('HOTEL', '/finance')).toBe(false);
    expect(canAccessRoute('HOTEL', '/finance/settlements')).toBe(false);
    expect(canAccessRoute('HOTEL', '/accommodations')).toBe(false);
    expect(canAccessRoute('HOTEL', '/cases/case-1/lifecycle')).toBe(false);
    expect(canAccessRoute('HOTEL', '/documents/doc-1/download')).toBe(false);
    expect(hasPermission('HOTEL', 'view:accommodations')).toBe(false);

    expect(
      canUserAccessPatientDocument(hotelActor, {
        patientUserId: 'pat-u-1',
        assignedManagerId: 'mgr-1',
        caseManagerIds: ['mgr-1'],
        doctorUserIds: ['doc-u-1'],
        caseHospitalIds: ['hosp-1'],
        documentCategory: 'PASSPORT',
      })
    ).toBe(false);

    const headers = makeHotelHeaders({ 'content-type': 'application/json' });

    expect(
      (
        await getComplianceFormC(
          new NextRequest('http://localhost/api/v1/compliance/form-c', { headers })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await postComplianceFormC(
          new NextRequest('http://localhost/api/v1/compliance/form-c', {
            method: 'POST',
            headers,
            body: JSON.stringify({ caseId: 'arbitrary-case-id' }),
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await putComplianceFormC(
          new NextRequest('http://localhost/api/v1/compliance/form-c', {
            method: 'PUT',
            headers,
            body: JSON.stringify({ id: 'fc-1', status: 'SUBMITTED_TO_BOI' }),
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getFinanceSettlements(
          new NextRequest('http://localhost/api/v1/finance/settlements', { headers })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getAccommodations(
          new NextRequest('http://localhost/api/v1/accommodations', { headers })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getAccommodationsBookings(
          new NextRequest('http://localhost/api/v1/accommodations/bookings', { headers })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await patchAccommodationsBookings(
          new NextRequest('http://localhost/api/v1/accommodations/bookings', {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ bookingId: 'bk-1', status: 'CHECKED_IN' }),
          })
        )
      ).status
    ).toBe(403);

    expect(mockHotelFindMany).not.toHaveBeenCalled();
    expect(mockPartnerSettlementFindMany).not.toHaveBeenCalled();
  });

  it('strips clinical case metadata, treating hospital, patientId/caseId, and guest direct contact PII from hotel dashboard and bookings', async () => {
    const rawBooking = {
      id: 'bk-1',
      bookingNo: 'HTL-2026-1001',
      hotelId: 'hotel-1',
      patientId: 'pat-secret-1',
      caseId: 'case-secret-1',
      roomType: 'Deluxe Recovery Suite',
      numGuests: 2,
      numNights: 5,
      checkInDate: new Date('2026-12-10T10:00:00.000Z'),
      checkOutDate: new Date('2026-12-15T10:00:00.000Z'),
      totalAmountUsd: 700,
      commissionAmountUsd: 105,
      status: 'CONFIRMED',
      specialRequests: 'Ground floor wheelchair room',
      patient: {
        id: 'pat-secret-1',
        nationality: 'Uzbekistan',
        primaryLanguage: 'Uzbek',
        user: {
          fullName: 'Dilshod Karimov',
          email: 'dilshod@private.uz',
          phone: '+998901234567',
        },
      },
      case: {
        id: 'case-secret-1',
        status: 'SURGERY_SCHEDULED',
        arrivalDate: new Date('2026-12-09T00:00:00.000Z'),
        departureDate: new Date('2026-12-20T00:00:00.000Z'),
        hospital: { id: 'hosp-1', name: 'Fortis Escorts Heart Institute', city: 'New Delhi' },
        manager: {
          fullName: 'Priya Sharma',
          email: 'priya@afzalhealthcare.in',
          phone: '+911122334455',
        },
      },
      formCRegistrations: [],
    };

    mockHotelFindUnique.mockResolvedValue({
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
    mockHotelBookingFindMany.mockResolvedValue([rawBooking]);
    mockFormCFindMany.mockResolvedValue([]);

    const dashRes = await getHotelDashboard(
      new NextRequest('http://localhost/api/v1/hotel/dashboard', { headers: makeHotelHeaders() })
    );
    expect(dashRes.status).toBe(200);
    const dashJson = await dashRes.json();
    const dashArrival = dashJson.data.upcomingArrivals[0];
    expect(dashArrival.caseId).toBeUndefined();
    expect(dashArrival.patientId).toBeUndefined();
    expect(dashArrival.patient.id).toBeUndefined();
    expect(dashArrival.patient.user).toEqual({ fullName: 'Dilshod Karimov' });
    expect(dashArrival.case).toEqual({
      manager: {
        fullName: 'Priya Sharma',
        email: 'priya@afzalhealthcare.in',
        phone: '+911122334455',
      },
    });

    const bookingsRes = await getHotelBookings(
      new NextRequest('http://localhost/api/v1/hotel/bookings', { headers: makeHotelHeaders() })
    );
    expect(bookingsRes.status).toBe(200);
    const bookingsJson = await bookingsRes.json();
    const row = bookingsJson.data.bookings[0];
    expect(row.caseId).toBeUndefined();
    expect(row.patientId).toBeUndefined();
    expect(row.patient.user.email).toBeUndefined();
    expect(row.patient.user.phone).toBeUndefined();
    expect(row.case.hospital).toBeUndefined();
    expect(row.case.status).toBeUndefined();
    expect(row.case.id).toBeUndefined();
    expect(row.specialRequests).toBe('Ground floor wheelchair room');
  });

  it('removes platform commissionRules and patient medical invoice links from /api/v1/hotel/finance', async () => {
    mockHotelFindUnique.mockResolvedValueOnce({
      id: 'hotel-1',
      name: 'Taj Palace',
      city: 'New Delhi',
      nightlyRateUsd: 140,
      commissionPercent: 15,
    });
    mockHotelBookingFindMany.mockResolvedValueOnce([]);
    mockPartnerSettlementFindMany.mockResolvedValueOnce([
      {
        id: 'set-1',
        settlementNumber: 'MR-SET-2026-01',
        partnerType: 'HOTEL',
        partnerId: 'hotel-1',
        partnerName: 'Taj Palace',
        grossAmount: 50000,
        commissionRate: 15,
        commissionAmount: 7500,
        netPayable: 42500,
        currency: 'INR',
        status: 'PROCESSED',
        paymentReference: 'UTR123456',
        paidAt: new Date('2026-12-05T10:00:00.000Z'),
        notes: null,
      },
    ]);

    const res = await getHotelFinance(
      new NextRequest('http://localhost/api/v1/hotel/finance', { headers: makeHotelHeaders() })
    );
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(mockCommissionRuleFindMany).not.toHaveBeenCalled();
    expect(json.data.commissionRules).toBeUndefined();
    expect(json.data.settlements[0].invoice).toBeUndefined();
    expect(json.data.settlements[0].invoiceId).toBeUndefined();
    expect(json.data.settlements[0].settlementNumber).toBe('MR-SET-2026-01');
    expect(json.data.settlements[0].netPayable).toBe(42500);
  });

  it('masks Form C passports/visas, strips caseId/patientId, and rejects backward status downgrades', async () => {
    const encryptedPass = encrypt('FA8899001');
    mockHotelFindUnique.mockResolvedValueOnce({
      id: 'hotel-1',
      name: 'Taj Palace',
      city: 'New Delhi',
    });
    mockFormCFindMany.mockResolvedValueOnce([
      {
        id: 'fc-1',
        caseId: 'case-1',
        patientId: 'pat-1',
        bookingId: 'bk-1',
        hotelId: 'hotel-1',
        hotelName: 'Taj Palace, New Delhi',
        guestFullName: 'Dilshod Karimov',
        nationality: 'Uzbekistan',
        passportNumber: encryptedPass,
        visaNumber: 'IND-MED-2026-7788',
        visaType: 'MEDICAL',
        arrivalDate: new Date('2026-12-01T10:00:00.000Z'),
        deadline: new Date('2026-12-02T10:00:00.000Z'),
        status: 'SUBMITTED_TO_BOI',
        formCApplicationNumber: 'BOI-DEL-001',
        submittedAt: new Date('2026-12-01T14:00:00.000Z'),
        notes: null,
        booking: { id: 'bk-1', bookingNo: 'HTL-1', roomType: 'Deluxe', status: 'CHECKED_IN' },
      },
    ]);
    mockHotelBookingFindMany.mockResolvedValueOnce([]);

    const listRes = await getHotelFormC(
      new NextRequest('http://localhost/api/v1/hotel/form-c', { headers: makeHotelHeaders() })
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.data.records[0].caseId).toBeUndefined();
    expect(listJson.data.records[0].patientId).toBeUndefined();
    expect(listJson.data.records[0].passportNumber).toBe('*****9001');
    expect(listJson.data.records[0].visaNumber).toBe('*************7788');

    // Reject reverting SUBMITTED_TO_BOI back to PENDING_SUBMISSION -> 403
    mockFormCFindUnique.mockResolvedValueOnce({
      id: 'fc-1',
      hotelId: 'hotel-1',
      status: 'SUBMITTED_TO_BOI',
      formCApplicationNumber: 'BOI-DEL-001',
      submittedAt: new Date('2026-12-01T14:00:00.000Z'),
      booking: { hotelId: 'hotel-1' },
    });
    const downgradeRes = await putHotelFormC(
      new NextRequest('http://localhost/api/v1/hotel/form-c', {
        method: 'PUT',
        headers: makeHotelHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify({ id: 'fc-1', status: 'PENDING_SUBMISSION' }),
      })
    );
    expect(downgradeRes.status).toBe(403);

    // Reject modifying already ACKNOWLEDGED records -> 400
    mockFormCFindUnique.mockResolvedValueOnce({
      id: 'fc-2',
      hotelId: 'hotel-1',
      status: 'ACKNOWLEDGED',
      formCApplicationNumber: 'BOI-DEL-002',
      submittedAt: new Date('2026-12-01T14:00:00.000Z'),
      booking: { hotelId: 'hotel-1' },
    });
    const archivedRes = await putHotelFormC(
      new NextRequest('http://localhost/api/v1/hotel/form-c', {
        method: 'PUT',
        headers: makeHotelHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify({ id: 'fc-2', status: 'SUBMITTED_TO_BOI' }),
      })
    );
    expect(archivedRes.status).toBe(400);
  });

  it('rejects HOTEL edits to booking terms, cancellations, and contracted property attributes', async () => {
    const jsonHeaders = makeHotelHeaders({ 'content-type': 'application/json' });

    mockHotelBookingFindUnique.mockResolvedValue({
      id: 'bk-1',
      hotelId: 'hotel-1',
      bookingNo: 'HTL-1',
      status: 'CONFIRMED',
      checkInDate: new Date('2026-12-10'),
      checkOutDate: new Date('2026-12-15'),
      numNights: 5,
      totalAmountUsd: 700,
      hotel: { id: 'hotel-1', name: 'Taj Palace', nightlyRateUsd: 140, commissionPercent: 15 },
      case: { id: 'c-1', managerId: 'mgr-1' },
      patient: { id: 'p-1', userId: 'pat-u-1', assignedManagerId: 'mgr-1' },
    });

    const roomEditRes = await patchHotelBookings(
      new NextRequest('http://localhost/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: jsonHeaders,
        body: JSON.stringify({ bookingId: 'bk-1', roomType: 'Presidential Suite' }),
      })
    );
    expect(roomEditRes.status).toBe(403);

    const cancelRes = await patchHotelBookings(
      new NextRequest('http://localhost/api/v1/hotel/bookings', {
        method: 'PATCH',
        headers: jsonHeaders,
        body: JSON.stringify({ bookingId: 'bk-1', status: 'CANCELLED' }),
      })
    );
    expect(cancelRes.status).toBe(403);

    for (const lockedBody of [
      { hotelId: 'hotel-1', name: 'Renamed Hotel' },
      { hotelId: 'hotel-1', address: '999 New Street' },
      { hotelId: 'hotel-1', nightlyRateUsd: 250 },
      { hotelId: 'hotel-1', isActive: false },
    ]) {
      const propRes = await patchHotelProperty(
        new NextRequest('http://localhost/api/v1/hotel/property', {
          method: 'PATCH',
          headers: jsonHeaders,
          body: JSON.stringify(lockedBody),
        })
      );
      expect(propRes.status).toBe(403);
    }

    expect(mockHotelBookingUpdate).not.toHaveBeenCalled();
    expect(mockHotelUpdate).not.toHaveBeenCalled();
  });
});
