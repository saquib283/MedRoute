import { NextRequest } from 'next/server';
import { encrypt } from '@/lib/auth/crypto';
import { canAccessRoute } from '@/lib/auth/rbac';
import { DOCTOR_CLINICAL_DOCUMENT_CATEGORIES } from '@/lib/constants';
import { saveGeneratedBuffer, removeStoredFile } from '@/lib/services/document-storage.service';

const mockDoctorFindUnique = jest.fn();
const mockCaseFindUnique = jest.fn();
const mockCaseUpdate = jest.fn();
const mockDocumentFindMany = jest.fn();
const mockDocumentFindUnique = jest.fn();
const mockMedicalBillCount = jest.fn();
const mockMedicalBillFindMany = jest.fn();
const mockHotelBookingFindMany = jest.fn();
const mockDischargeSummaryFindMany = jest.fn();
const mockAppointmentFindFirst = jest.fn();
const mockAppointmentUpdate = jest.fn();
const mockAuditLogCreate = jest.fn();

jest.mock('@/lib/prisma', () => {
  const prismaClient = {
    doctor: {
      findUnique: (...args: unknown[]) => mockDoctorFindUnique(...args),
    },
    case: {
      findUnique: (...args: unknown[]) => mockCaseFindUnique(...args),
      update: (...args: unknown[]) => mockCaseUpdate(...args),
    },
    document: {
      findMany: (...args: unknown[]) => mockDocumentFindMany(...args),
      findUnique: (...args: unknown[]) => mockDocumentFindUnique(...args),
    },
    medicalBill: {
      count: (...args: unknown[]) => mockMedicalBillCount(...args),
      findMany: (...args: unknown[]) => mockMedicalBillFindMany(...args),
    },
    hotelBooking: {
      findMany: (...args: unknown[]) => mockHotelBookingFindMany(...args),
    },
    dischargeSummary: {
      findMany: (...args: unknown[]) => mockDischargeSummaryFindMany(...args),
    },
    appointment: {
      findFirst: (...args: unknown[]) => mockAppointmentFindFirst(...args),
      update: (...args: unknown[]) => mockAppointmentUpdate(...args),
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

import { getCaseLifecycle } from '@/lib/services/case-lifecycle.service';
import { listCaseDocuments } from '@/lib/services/clinical-certificate.service';
import {
  canUserAccessPatientDocument,
  streamDocumentById,
} from '@/lib/services/document-storage.service';
import { PUT as updateDoctorAppointment } from '@/app/api/v1/doctor/appointments/route';
import { GET as getDoctorDischarge } from '@/app/api/v1/doctor/discharge/route';

describe('Doctor Portal Privacy, Commercial Isolation & Scope Restrictions', () => {
  const doctorActor = { userId: 'doc-u-1', role: 'DOCTOR' as const, email: 'doc@hospital.in' };

  beforeEach(() => {
    jest.clearAllMocks();
    mockDoctorFindUnique.mockResolvedValue({
      id: 'doc-1',
      userId: 'doc-u-1',
      fullName: 'Dr. Ashok Seth',
      isActive: true,
    });
  });

  it('blocks /compliance routes for DOCTOR in ROUTE_ROLES', () => {
    expect(canAccessRoute('DOCTOR', '/compliance/fema')).toBe(false);
    expect(canAccessRoute('DOCTOR', '/compliance/form-c')).toBe(false);
    expect(canAccessRoute('DOCTOR', '/compliance/thota')).toBe(false);
    expect(canAccessRoute('DOCTOR', '/compliance/grievances')).toBe(false);
    expect(canAccessRoute('DOCTOR', '/doctor/cases/case-1')).toBe(true);
  });

  it('strips hotelBookings, medicalBills, pricing, KYC/FRRO/attendant PII, and non-clinical docs from getCaseLifecycle for DOCTOR', async () => {
    mockCaseFindUnique.mockResolvedValue({
      id: 'case-1',
      patientId: 'pat-1',
      managerId: 'mgr-1',
      primaryDoctorId: 'doc-1',
      status: 'OUTPATIENT_RECUPERATION',
      notes: 'Internal coordinator commission note — private',
      patient: {
        id: 'pat-1',
        userId: 'pat-u-1',
        assignedManagerId: 'mgr-1',
        nationality: 'Uzbekistan',
        countryCode: 'UZ',
        preferredCurrency: 'UZS',
        passportNo: encrypt('FA9922110'),
        passportExpiry: new Date('2030-05-15T00:00:00.000Z'),
        emergencyContact: { name: 'Dilnoza', phone: '+998901234568', relation: 'Spouse' },
        user: {
          fullName: 'Azizbek Karimov',
          email: 'aziz@afzalhealthcare.in',
          phone: '+998901234567',
        },
        medicalProfile: {
          allergies: JSON.stringify(['Penicillin']),
          medications: JSON.stringify([]),
          surgeries: JSON.stringify([]),
          chronicConditions: JSON.stringify(['Osteoarthritis']),
          specialisationsRequired: ['Orthopaedics'],
        },
      },
      hospital: { id: 'hosp-1', name: 'Fortis Escorts', city: 'New Delhi', accreditation: 'JCI' },
      primaryDoctor: { id: 'doc-1', userId: 'doc-u-1', fullName: 'Dr. Ashok Seth', qualification: 'MCh' },
      clinicalSteps: [],
      fitToFlyClearance: null,
      treatmentPlan: {
        diagnosis: 'Knee Osteoarthritis',
        procedureName: 'Robotic TKR',
        hospitalLosDays: 4,
        recoveryStayDays: 7,
        estimatedCostUsd: 7800,
        depositRequiredUsd: 3000,
        currency: 'USD',
        doctorOpinionNotes: 'Good candidate for surgery.',
        publishedAt: '2026-12-01T10:00:00.000Z',
        consentAcceptedAt: '2026-12-02T10:00:00.000Z',
      },
      travelLogistics: {
        arrivalAirline: 'HY',
        arrivalFlightNo: 'HY423',
        arrivalAt: '2026-12-03T05:00:00.000Z',
        departureFlightNo: 'HY424',
        departureAt: '2026-12-18T11:30:00.000Z',
        wheelchairSsrCode: 'WCHR',
        oxygenRequired: false,
        visaNumber: 'IND-MED-9988',
        frroNumber: 'FRRO-2026-551',
        formCSubmittedAt: '2026-12-03T08:00:00.000Z',
        attendants: [
          {
            fullName: 'Dilnoza Karimova',
            passportNo: encrypt('FA1122334'),
            relation: 'Spouse',
          },
        ],
      },
      postReturnFollowUps: [],
    });

    mockDocumentFindMany.mockResolvedValue([
      { id: 'd-med', category: 'MEDICAL_REPORT', fileName: 'mri.pdf' },
      { id: 'd-pass', category: 'PASSPORT', fileName: 'passport.pdf' },
      { id: 'd-visa', category: 'VISA', fileName: 'visa.pdf' },
      { id: 'd-inv', category: 'INVOICE', fileName: 'invoice.pdf' },
      { id: 'd-ds', category: 'DISCHARGE_SUMMARY', fileName: 'discharge.pdf' },
    ]);

    const res = await getCaseLifecycle('case-1', doctorActor);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // Commercial & hotel context never queried or returned for DOCTOR
    expect(mockMedicalBillCount).not.toHaveBeenCalled();
    expect(mockMedicalBillFindMany).not.toHaveBeenCalled();
    expect(mockHotelBookingFindMany).not.toHaveBeenCalled();
    expect(res.data.hotelBookings).toEqual([]);
    expect(res.data.medicalBills).toEqual([]);
    expect(res.data.unpaidBillCount).toBe(0);
    expect(res.data.nextActions).toEqual([]);
    expect(res.data.formCSlaStatus).toBeUndefined();

    // Only clinical documents included
    expect((res.data.documents as Array<{ id: string }>).map((d) => d.id)).toEqual([
      'd-med',
      'd-ds',
    ]);

    // Clinical treatment fields kept, pricing stripped
    expect(res.data.treatmentPlan).toMatchObject({
      diagnosis: 'Knee Osteoarthritis',
      procedureName: 'Robotic TKR',
      hospitalLosDays: 4,
      recoveryStayDays: 7,
      doctorOpinionNotes: 'Good candidate for surgery.',
    });
    expect(res.data.treatmentPlan?.estimatedCostUsd).toBeUndefined();
    expect(res.data.treatmentPlan?.depositRequiredUsd).toBeUndefined();
    expect(res.data.treatmentPlan?.currency).toBeUndefined();

    // Outbound flight readiness kept for Fit-to-Fly; inbound/FRRO/visa/attendants stripped
    expect(res.data.travelLogistics).toEqual({
      departureFlightNo: 'HY424',
      departureAt: '2026-12-18T11:30:00.000Z',
      wheelchairSsrCode: 'WCHR',
    });

    // Patient KYC / direct contact & manager metadata stripped
    const caseObj = res.data.case as {
      managerId?: unknown;
      notes?: unknown;
      patient: Record<string, unknown> & { user: Record<string, unknown> };
    };
    expect(caseObj.managerId).toBeUndefined();
    expect(caseObj.notes).toBeUndefined();
    expect(caseObj.patient.passportNo).toBeUndefined();
    expect(caseObj.patient.passportExpiry).toBeUndefined();
    expect(caseObj.patient.preferredCurrency).toBeUndefined();
    expect(caseObj.patient.assignedManagerId).toBeUndefined();
    expect(caseObj.patient.emergencyContact).toBeUndefined();
    expect(caseObj.patient.user).toEqual({ fullName: 'Azizbek Karimov' });
  });

  it('restricts listCaseDocuments and document download strictly to clinical categories for DOCTOR', async () => {
    mockCaseFindUnique.mockResolvedValue({
      id: 'case-1',
      patientId: 'pat-1',
      primaryDoctorId: 'doc-1',
      status: 'IN_TREATMENT',
      patient: { userId: 'pat-u-1', assignedManagerId: 'mgr-1', medicalProfile: null, user: { fullName: 'Azizbek' } },
      clinicalSteps: [],
      fitToFlyClearance: null,
    });
    mockDocumentFindMany.mockResolvedValue([]);

    await listCaseDocuments('case-1', doctorActor);
    expect(mockDocumentFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          patientId: 'pat-1',
          category: { in: [...DOCTOR_CLINICAL_DOCUMENT_CATEGORIES] },
        },
      })
    );

    const docCtx = {
      patientUserId: 'pat-u-1',
      assignedManagerId: 'mgr-1',
      caseManagerIds: ['mgr-1'],
      doctorUserIds: ['doc-u-1'],
      caseHospitalIds: ['hosp-1'],
    };

    expect(
      canUserAccessPatientDocument(doctorActor, { ...docCtx, documentCategory: 'MEDICAL_REPORT' })
    ).toBe(true);
    expect(
      canUserAccessPatientDocument(doctorActor, { ...docCtx, documentCategory: 'PASSPORT' })
    ).toBe(false);
    expect(
      canUserAccessPatientDocument(doctorActor, { ...docCtx, documentCategory: 'INVOICE' })
    ).toBe(false);
    expect(
      canUserAccessPatientDocument(doctorActor, { ...docCtx, documentCategory: 'VISA' })
    ).toBe(false);

    // Physical download rejects non-clinical PASSPORT document with 403
    const pdfBuf = Buffer.from('%PDF-1.7\n1 0 obj<<>>endobj');
    const saved = await saveGeneratedBuffer(pdfBuf, 'test_passport');
    try {
      mockDocumentFindUnique.mockResolvedValueOnce({
        id: 'doc-pass-1',
        fileName: 'passport.pdf',
        mimeType: 'application/pdf',
        storageKey: saved.storageKey,
        fileUrl: '/api/v1/documents/doc-pass-1/download',
        category: 'PASSPORT',
        patient: {
          userId: 'pat-u-1',
          assignedManagerId: 'mgr-1',
          cases: [{ managerId: 'mgr-1', hospitalId: 'hosp-1', primaryDoctor: { userId: 'doc-u-1', isActive: true } }],
          appointments: [],
        },
      });

      const downloadRes = await streamDocumentById('doc-pass-1', doctorActor, '127.0.0.1');
      expect(downloadRes.status).toBe(403);
    } finally {
      await removeStoredFile(saved.storageKey);
    }
  });

  it('blocks DOCTOR from cancelling appointments and projects discharge summaries without patient email', async () => {
    const cancelReq = new NextRequest('http://localhost/api/v1/doctor/appointments?id=appt-1', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-user-id': 'doc-u-1',
        'x-user-role': 'DOCTOR',
        'x-user-email': 'doc@hospital.in',
      },
      body: JSON.stringify({ status: 'CANCELLED' }),
    });

    const cancelRes = await updateDoctorAppointment(cancelReq);
    expect(cancelRes.status).toBe(403);
    expect(mockAppointmentUpdate).not.toHaveBeenCalled();

    mockDischargeSummaryFindMany.mockResolvedValueOnce([]);
    const dischargeReq = new NextRequest('http://localhost/api/v1/doctor/discharge', {
      headers: {
        'x-user-id': 'doc-u-1',
        'x-user-role': 'DOCTOR',
        'x-user-email': 'doc@hospital.in',
      },
    });
    const dischargeRes = await getDoctorDischarge(dischargeReq);
    expect(dischargeRes.status).toBe(200);
    expect(mockDischargeSummaryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: {
          case: {
            select: {
              id: true,
              status: true,
              patient: {
                select: {
                  id: true,
                  user: { select: { fullName: true } },
                },
              },
            },
          },
        },
      })
    );
  });
});
