import { NextRequest } from 'next/server';
import { encrypt } from '@/lib/auth/crypto';
import { canAccessRoute } from '@/lib/auth/rbac';
import { HOSPITAL_ALLOWED_DOCUMENT_CATEGORIES } from '@/lib/constants';
import { saveGeneratedBuffer, removeStoredFile } from '@/lib/services/document-storage.service';

const mockHospitalFindUnique = jest.fn();
const mockHospitalFindFirst = jest.fn();
const mockCaseFindMany = jest.fn();
const mockCaseFindUnique = jest.fn();
const mockCaseCount = jest.fn();
const mockHospitalQuoteFindMany = jest.fn();
const mockHospitalQuoteCreate = jest.fn();
const mockVisaFindMany = jest.fn();
const mockVisaCreate = jest.fn();
const mockDoctorFindMany = jest.fn();
const mockDoctorFindFirst = jest.fn();
const mockInvoiceFindMany = jest.fn();
const mockDocumentFindUnique = jest.fn();
const mockHotelBookingFindMany = jest.fn();
const mockPartnerSettlementFindMany = jest.fn();
const mockAuditLogCreate = jest.fn();

jest.mock('@/lib/prisma', () => {
  const prismaClient = {
    hospital: {
      findUnique: (...args: unknown[]) => mockHospitalFindUnique(...args),
      findFirst: (...args: unknown[]) => mockHospitalFindFirst(...args),
    },
    case: {
      findMany: (...args: unknown[]) => mockCaseFindMany(...args),
      findUnique: (...args: unknown[]) => mockCaseFindUnique(...args),
      count: (...args: unknown[]) => mockCaseCount(...args),
    },
    hospitalQuote: {
      findMany: (...args: unknown[]) => mockHospitalQuoteFindMany(...args),
      create: (...args: unknown[]) => mockHospitalQuoteCreate(...args),
    },
    visaAssistance: {
      findMany: (...args: unknown[]) => mockVisaFindMany(...args),
      create: (...args: unknown[]) => mockVisaCreate(...args),
    },
    doctor: {
      findMany: (...args: unknown[]) => mockDoctorFindMany(...args),
      findFirst: (...args: unknown[]) => mockDoctorFindFirst(...args),
    },
    invoice: {
      findMany: (...args: unknown[]) => mockInvoiceFindMany(...args),
    },
    document: {
      findUnique: (...args: unknown[]) => mockDocumentFindUnique(...args),
    },
    hotelBooking: {
      findMany: (...args: unknown[]) => mockHotelBookingFindMany(...args),
    },
    partnerSettlement: {
      findMany: (...args: unknown[]) => mockPartnerSettlementFindMany(...args),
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

import { GET as getAccommodationsBookings } from '@/app/api/v1/accommodations/bookings/route';
import { GET as getFinanceInvoices } from '@/app/api/v1/finance/invoices/route';
import { GET as getFinanceSettlements } from '@/app/api/v1/finance/settlements/route';
import { GET as getHospitalDashboard } from '@/app/api/v1/hospital/dashboard/route';
import {
  GET as getHospitalCases,
  POST as postHospitalQuote,
} from '@/app/api/v1/hospital/cases/route';
import { GET as getHospitalDoctors } from '@/app/api/v1/hospital/doctors/route';
import { GET as getHospitalFinance } from '@/app/api/v1/hospital/finance/route';
import {
  GET as getHospitalVisa,
  POST as postHospitalVisa,
} from '@/app/api/v1/hospital/visa/route';
import {
  canUserAccessPatientDocument,
  streamDocumentById,
} from '@/lib/services/document-storage.service';

function makeHospitalHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'x-user-id': 'hosp-u-1',
    'x-user-email': 'ips@fortis.in',
    'x-user-role': 'HOSPITAL',
    'x-user-hospital-id': 'hosp-1',
    ...extra,
  };
}

describe('Hospital Partner Privacy, Cross-Portal Isolation & Governance Restrictions', () => {
  const hospitalActor = {
    userId: 'hosp-u-1',
    role: 'HOSPITAL' as const,
    email: 'ips@fortis.in',
    hospitalId: 'hosp-1',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockHospitalFindUnique.mockResolvedValue({
      id: 'hosp-1',
      name: 'Fortis Escorts Heart Institute',
      city: 'New Delhi',
      accreditation: 'JCI',
      commissionRate: 12,
      contactPerson: 'IPS Desk',
      contactEmail: 'ips@fortis.in',
      contactPhone: '+91-11-47135000',
      isActive: true,
    });
  });

  it('blocks HOSPITAL from /compliance, /finance, /cases, /accommodations, and cross-portal booking/finance APIs', async () => {
    expect(canAccessRoute('HOSPITAL', '/hospital/dashboard')).toBe(true);
    expect(canAccessRoute('HOSPITAL', '/hospital/cases')).toBe(true);
    expect(canAccessRoute('HOSPITAL', '/notifications')).toBe(true);
    expect(canAccessRoute('HOSPITAL', '/compliance')).toBe(false);
    expect(canAccessRoute('HOSPITAL', '/compliance/form-c')).toBe(false);
    expect(canAccessRoute('HOSPITAL', '/finance')).toBe(false);
    expect(canAccessRoute('HOSPITAL', '/finance/invoices')).toBe(false);
    expect(canAccessRoute('HOSPITAL', '/cases/case-1/lifecycle')).toBe(false);
    expect(canAccessRoute('HOSPITAL', '/accommodations/bookings')).toBe(false);

    const headers = makeHospitalHeaders();
    expect(
      (
        await getAccommodationsBookings(
          new NextRequest('http://localhost/api/v1/accommodations/bookings', { headers })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getFinanceInvoices(
          new NextRequest('http://localhost/api/v1/finance/invoices', { headers })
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

    expect(mockHotelBookingFindMany).not.toHaveBeenCalled();
    expect(mockInvoiceFindMany).not.toHaveBeenCalled();
    expect(mockPartnerSettlementFindMany).not.toHaveBeenCalled();
  });

  it('restricts HOSPITAL document vault access to clinical, passport, visa, and insurance categories only', async () => {
    const baseCtx = {
      patientUserId: 'pat-u-1',
      assignedManagerId: 'mgr-1',
      caseManagerIds: ['mgr-1'],
      doctorUserIds: ['doc-u-1'],
      caseHospitalIds: ['hosp-1'],
    };

    expect(
      canUserAccessPatientDocument(hospitalActor, { ...baseCtx, documentCategory: 'MEDICAL_REPORT' })
    ).toBe(true);
    expect(
      canUserAccessPatientDocument(hospitalActor, { ...baseCtx, documentCategory: 'PASSPORT' })
    ).toBe(true);
    expect(
      canUserAccessPatientDocument(hospitalActor, { ...baseCtx, documentCategory: 'VISA' })
    ).toBe(true);
    expect(
      canUserAccessPatientDocument(hospitalActor, { ...baseCtx, documentCategory: 'INVOICE' })
    ).toBe(false);
    expect(
      canUserAccessPatientDocument(hospitalActor, {
        ...baseCtx,
        documentCategory: 'PROFORMA_INVOICE',
      })
    ).toBe(false);
    expect(
      canUserAccessPatientDocument(hospitalActor, {
        ...baseCtx,
        documentCategory: 'FRRO_REGISTRATION',
      })
    ).toBe(false);

    const saved = await saveGeneratedBuffer(
      Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n'),
      'hospital-inv-check',
      '.pdf'
    );
    try {
      mockDocumentFindUnique.mockResolvedValueOnce({
        id: 'doc-inv-1',
        category: 'INVOICE',
        fileName: 'invoice.pdf',
        fileUrl: '/api/v1/documents/doc-inv-1/download',
        storageKey: saved.storageKey,
        mimeType: 'application/pdf',
        patient: {
          userId: 'pat-u-1',
          assignedManagerId: 'mgr-1',
          cases: [{ managerId: 'mgr-1', hospitalId: 'hosp-1', primaryDoctor: null }],
          appointments: [],
        },
      });

      const blockedRes = await streamDocumentById('doc-inv-1', hospitalActor);
      expect(blockedRes.status).toBe(403);
    } finally {
      await removeStoredFile(saved.storageKey);
    }
  });

  it('strips coordinator notes, travelLogistics, retail totals, patient PII, and commercial docs from hospital dashboard & cases', async () => {
    mockHospitalQuoteFindMany.mockResolvedValueOnce([
      {
        id: 'q-1',
        caseId: 'case-1',
        hospitalId: 'hosp-1',
        doctorId: 'doc-1',
        title: 'CABG Package',
        estimatedCost: 6500,
        currency: 'USD',
        estimatedStayDays: 7,
        status: 'SUBMITTED',
        submittedBy: 'staff@fortis.in',
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        case: {
          id: 'case-1',
          notes: 'Internal margin note',
          travelLogistics: { attendants: [{ fullName: 'Spouse', passportNo: 'SECRET' }] },
          patient: { nationality: 'Uzbekistan', user: { fullName: 'Azizbek Umarov', email: 'a@b.uz' } },
        },
        doctor: { fullName: 'Dr. Seth' },
      },
    ]);

    const rawCase = {
      id: 'case-1',
      status: 'MEDICAL_REVIEW',
      isUrgent: false,
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
      notes: 'Confidential coordinator note',
      escalationNote: 'Confidential escalation',
      managerId: 'mgr-1',
      referralPartnerId: 'ref-partner-9',
      totalEstimatedCost: 9200,
      totalBilledAmount: 9200,
      totalPaidAmount: 3000,
      treatmentPlan: { estimatedCostUsd: 9200, depositRequiredUsd: 3000 },
      travelLogistics: { visaNumber: 'V-999', attendants: [{ fullName: 'Spouse', passportNo: 'P123' }] },
      postReturnFollowUps: [],
      patient: {
        id: 'pat-secret-1',
        passportNo: encrypt('FA1234567'),
        nationality: 'Uzbekistan',
        bloodGroup: 'O+',
        medicalCondition: 'Coronary Artery Disease',
        urgencyLevel: 'URGENT',
        user: { fullName: 'Azizbek Umarov', email: 'aziz@private.uz', phone: '+998901112233' },
        medicalProfile: {
          allergies: JSON.stringify(['Penicillin']),
          medications: JSON.stringify(['Aspirin']),
          surgeries: JSON.stringify([]),
          chronicConditions: JSON.stringify([]),
        },
        documents: [{ id: 'd-1', category: 'MEDICAL_REPORT', fileName: 'angio.pdf', fileUrl: '/api/v1/documents/d-1/download' }],
      },
      hospitalQuotes: [
        {
          id: 'q-1',
          title: 'CABG Package',
          estimatedCost: 6500,
          currency: 'USD',
          estimatedStayDays: 7,
          status: 'SUBMITTED',
          submittedBy: 'ips@fortis.in',
        },
      ],
      appointments: [],
    };

    mockCaseFindMany.mockResolvedValue([rawCase]);
    mockCaseCount.mockResolvedValueOnce(0);
    mockVisaFindMany.mockResolvedValueOnce([]);
    mockInvoiceFindMany.mockResolvedValueOnce([]);

    const dashRes = await getHospitalDashboard(
      new NextRequest('http://localhost/api/v1/hospital/dashboard', { headers: makeHospitalHeaders() })
    );
    expect(dashRes.status).toBe(200);
    const dashJson = await dashRes.json();
    expect(dashJson.data.recentReferrals[0].notes).toBeUndefined();
    expect(dashJson.data.recentReferrals[0].travelLogistics).toBeUndefined();
    expect(dashJson.data.recentReferrals[0].totalEstimatedCost).toBeUndefined();

    const casesRes = await getHospitalCases(
      new NextRequest('http://localhost/api/v1/hospital/cases', { headers: makeHospitalHeaders() })
    );
    expect(casesRes.status).toBe(200);
    const casesJson = await casesRes.json();
    const row = casesJson.data.cases[0];

    expect(mockCaseFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          patient: expect.objectContaining({
            select: expect.objectContaining({
              documents: expect.objectContaining({
                where: { category: { in: [...HOSPITAL_ALLOWED_DOCUMENT_CATEGORIES] } },
              }),
            }),
          }),
        }),
      })
    );
    expect(row.notes).toBeUndefined();
    expect(row.escalationNote).toBeUndefined();
    expect(row.totalEstimatedCost).toBeUndefined();
    expect(row.treatmentPlan).toBeUndefined();
    expect(row.travelLogistics).toBeUndefined();
    expect(row.referralPartnerId).toBeUndefined();
    expect(row.patient.id).toBeUndefined();
    expect(row.patient.passportNo).toBeUndefined();
    expect(row.patient.user).toEqual({ fullName: 'Azizbek Umarov' });
    expect(row.patient.medicalProfile.allergies).toEqual(['Penicillin']);
    expect(row.hospitalQuotes[0].submittedBy).toBeUndefined();
  });

  it('strips raw attendantDetails ciphertext from hospital visa responses, bankDetails from finance, and userId from doctors', async () => {
    const encPat = encrypt('FA1122334');
    const encAtt = encrypt('FA9988776');
    mockVisaFindMany.mockResolvedValueOnce([
      {
        id: 'vil-1',
        caseId: 'case-1',
        hospitalId: 'hosp-1',
        status: 'GENERATED',
        patientFullName: 'Azizbek Umarov',
        nationality: 'Uzbekistan',
        passportNumber: encPat,
        treatmentDescription: 'CABG Surgery',
        invitationLetterUrl: '/visa-letters/VIL-1.pdf',
        notes: 'Embassy of India, Tashkent',
        estimatedDeparture: new Date('2026-12-29T00:00:00.000Z'),
        attendantDetails: [{ name: 'Dilnoza Umarova', passport: encAtt }],
        generatedAt: new Date('2026-12-08T00:00:00.000Z'),
        createdAt: new Date('2026-12-08T00:00:00.000Z'),
        case: { id: 'case-1', patient: { nationality: 'Uzbekistan', user: { fullName: 'Azizbek Umarov' } } },
        hospital: { name: 'Fortis Escorts', city: 'New Delhi', accreditation: 'JCI' },
      },
    ]);

    const visaRes = await getHospitalVisa(
      new NextRequest('http://localhost/api/v1/hospital/visa', { headers: makeHospitalHeaders() })
    );
    expect(visaRes.status).toBe(200);
    const visaJson = await visaRes.json();
    expect(visaJson.data.visaLetters[0].passportNumber).toBe('*****2334');
    expect(visaJson.data.visaLetters[0].attendantPassportNo).toBe('*****8776');
    expect(visaJson.data.visaLetters[0].attendantDetails).toBeUndefined();

    mockInvoiceFindMany.mockResolvedValueOnce([]);
    const finRes = await getHospitalFinance(
      new NextRequest('http://localhost/api/v1/hospital/finance', { headers: makeHospitalHeaders() })
    );
    expect(finRes.status).toBe(200);
    const finJson = await finRes.json();
    expect(finJson.data.hospital.bankDetails).toBeUndefined();

    mockDoctorFindMany.mockResolvedValueOnce([
      {
        id: 'doc-1',
        fullName: 'Dr. Ashok Seth',
        qualification: 'DM Cardiology',
        languages: ['English', 'Hindi'],
        consultationFee: 1500,
        availableDays: ['Mon', 'Wed'],
        isActive: true,
        specialisation: { id: 'sp-1', name: 'Cardiology', description: null },
      },
    ]);
    const docRes = await getHospitalDoctors(
      new NextRequest('http://localhost/api/v1/hospital/doctors', { headers: makeHospitalHeaders() })
    );
    expect(docRes.status).toBe(200);
    const docJson = await docRes.json();
    expect(docJson.data.doctors[0].userId).toBeUndefined();
    expect(docJson.data.doctors[0].hospitalId).toBeUndefined();
  });

  it('blocks deactivated hospitals, cross-hospital spoofing, unlinked cases, and cancelled cases on quote & VIL writes', async () => {
    const jsonHeaders = makeHospitalHeaders({ 'content-type': 'application/json' });

    // Inactive hospital -> 403
    mockHospitalFindUnique.mockResolvedValueOnce({
      id: 'hosp-1',
      name: 'Fortis',
      city: 'Delhi',
      accreditation: 'JCI',
      commissionRate: 12,
      contactPerson: null,
      contactEmail: null,
      contactPhone: null,
      isActive: false,
    });
    const inactiveQuoteRes = await postHospitalQuote(
      new NextRequest('http://localhost/api/v1/hospital/cases', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          caseId: 'case-1',
          title: 'Surgery',
          description: 'Plan',
          estimatedCost: 5000,
        }),
      })
    );
    expect(inactiveQuoteRes.status).toBe(403);

    // Cross-hospital override in body -> 403
    const spoofRes = await postHospitalVisa(
      new NextRequest('http://localhost/api/v1/hospital/visa', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          hospitalId: 'hosp-999',
          caseId: 'case-1',
          patientPassportNo: 'FA123',
          embassyLocation: 'Tashkent',
          procedureName: 'CABG',
        }),
      })
    );
    expect(spoofRes.status).toBe(403);

    // Closed case -> 400
    mockCaseFindUnique.mockResolvedValueOnce({
      id: 'case-closed',
      status: 'CLOSED',
      hospitalId: 'hosp-1',
      patient: { nationality: 'Uzbekistan', user: { fullName: 'Patient' } },
      hospitalQuotes: [],
      appointments: [],
      treatmentPlans: [],
    });
    const closedVilRes = await postHospitalVisa(
      new NextRequest('http://localhost/api/v1/hospital/visa', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          caseId: 'case-closed',
          patientPassportNo: 'FA123',
          embassyLocation: 'Tashkent',
          procedureName: 'CABG',
        }),
      })
    );
    expect(closedVilRes.status).toBe(400);

    // Out-of-bounds VIL duration (> 365) -> 400
    const badDurationRes = await postHospitalVisa(
      new NextRequest('http://localhost/api/v1/hospital/visa', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          caseId: 'case-1',
          patientPassportNo: 'FA123',
          embassyLocation: 'Tashkent',
          procedureName: 'CABG',
          estimatedDurationDays: 999,
        }),
      })
    );
    expect(badDurationRes.status).toBe(400);

    expect(mockHospitalQuoteCreate).not.toHaveBeenCalled();
    expect(mockVisaCreate).not.toHaveBeenCalled();
  });
});
