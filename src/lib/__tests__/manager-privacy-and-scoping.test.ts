import { NextRequest } from 'next/server';
import { encrypt } from '@/lib/auth/crypto';
import { hasPermission } from '@/lib/auth/rbac';

const mockHotelFindMany = jest.fn();
const mockHotelBookingFindMany = jest.fn();
const mockCommissionRuleFindMany = jest.fn();
const mockHospitalFindMany = jest.fn();
const mockHospitalFindUnique = jest.fn();
const mockDoctorFindMany = jest.fn();
const mockPartnerSettlementFindMany = jest.fn();
const mockPartnerSettlementFindUnique = jest.fn();
const mockPartnerSettlementUpdate = jest.fn();
const mockInvoiceFindMany = jest.fn();
const mockInvoiceFindFirst = jest.fn();
const mockInvoiceCreate = jest.fn();
const mockInvoiceCount = jest.fn();
const mockSystemConfigFindMany = jest.fn();
const mockSystemConfigFindUnique = jest.fn();
const mockCommissionRuleFindFirst = jest.fn();
const mockPartnerSettlementUpsert = jest.fn();
const mockPartnerSettlementCreate = jest.fn();
const mockCaseFindUnique = jest.fn();
const mockCaseFindMany = jest.fn();
const mockCaseUpdate = jest.fn();
const mockCaseUpdateMany = jest.fn();
const mockPatientFindMany = jest.fn();
const mockPatientFindUnique = jest.fn();
const mockPatientUpdate = jest.fn();
const mockUserFindUnique = jest.fn();
const mockAppointmentFindUnique = jest.fn();
const mockAppointmentUpdate = jest.fn();
const mockVisaFindMany = jest.fn();
const mockVisaCreate = jest.fn();
const mockVisaFindUnique = jest.fn();
const mockVisaUpdate = jest.fn();
const mockDocumentFindUnique = jest.fn();
const mockDocumentDelete = jest.fn();
const mockThotaFindUnique = jest.fn();
const mockThotaUpdate = jest.fn();
const mockGrievanceFindUnique = jest.fn();
const mockGrievanceUpdate = jest.fn();
const mockClinicalStepDeleteMany = jest.fn();
const mockClinicalStepCreate = jest.fn();
const mockClinicalStepUpdateMany = jest.fn();
const mockAuditLogCreate = jest.fn();

jest.mock('@/lib/prisma', () => {
  const txClient = {
    patient: {
      findUnique: (...args: unknown[]) => mockPatientFindUnique(...args),
      update: (...args: unknown[]) => mockPatientUpdate(...args),
    },
    case: {
      findUnique: (...args: unknown[]) => mockCaseFindUnique(...args),
      create: jest.fn(),
      update: (...args: unknown[]) => mockCaseUpdate(...args),
      updateMany: (...args: unknown[]) => mockCaseUpdateMany(...args),
    },
    invoice: {
      findFirst: (...args: unknown[]) => mockInvoiceFindFirst(...args),
      findMany: (...args: unknown[]) => mockInvoiceFindMany(...args),
      create: (...args: unknown[]) => mockInvoiceCreate(...args),
    },
    systemConfig: {
      findUnique: (...args: unknown[]) => mockSystemConfigFindUnique(...args),
    },
    commissionRule: {
      findFirst: (...args: unknown[]) => mockCommissionRuleFindFirst(...args),
    },
    hospital: {
      findUnique: (...args: unknown[]) => mockHospitalFindUnique(...args),
    },
    partnerSettlement: {
      upsert: (...args: unknown[]) => mockPartnerSettlementUpsert(...args),
      create: (...args: unknown[]) => mockPartnerSettlementCreate(...args),
    },
    clinicalStep: {
      deleteMany: (...args: unknown[]) => mockClinicalStepDeleteMany(...args),
      create: (...args: unknown[]) => mockClinicalStepCreate(...args),
      createMany: jest.fn(),
      updateMany: (...args: unknown[]) => mockClinicalStepUpdateMany(...args),
    },
    auditLog: {
      create: (...args: unknown[]) => mockAuditLogCreate(...args),
    },
  };

  const client = {
    hotel: {
      findMany: (...args: unknown[]) => mockHotelFindMany(...args),
    },
    hotelBooking: {
      findMany: (...args: unknown[]) => mockHotelBookingFindMany(...args),
    },
    commissionRule: {
      findMany: (...args: unknown[]) => mockCommissionRuleFindMany(...args),
      findFirst: (...args: unknown[]) => mockCommissionRuleFindFirst(...args),
    },
    hospital: {
      findMany: (...args: unknown[]) => mockHospitalFindMany(...args),
      findUnique: (...args: unknown[]) => mockHospitalFindUnique(...args),
    },
    doctor: {
      findMany: (...args: unknown[]) => mockDoctorFindMany(...args),
    },
    partnerSettlement: {
      findMany: (...args: unknown[]) => mockPartnerSettlementFindMany(...args),
      findUnique: (...args: unknown[]) => mockPartnerSettlementFindUnique(...args),
      update: (...args: unknown[]) => mockPartnerSettlementUpdate(...args),
    },
    invoice: {
      findMany: (...args: unknown[]) => mockInvoiceFindMany(...args),
      findFirst: (...args: unknown[]) => mockInvoiceFindFirst(...args),
      create: (...args: unknown[]) => mockInvoiceCreate(...args),
      count: (...args: unknown[]) => mockInvoiceCount(...args),
    },
    systemConfig: {
      findMany: (...args: unknown[]) => mockSystemConfigFindMany(...args),
      findUnique: (...args: unknown[]) => mockSystemConfigFindUnique(...args),
    },
    case: {
      findUnique: (...args: unknown[]) => mockCaseFindUnique(...args),
      findMany: (...args: unknown[]) => mockCaseFindMany(...args),
      update: (...args: unknown[]) => mockCaseUpdate(...args),
      updateMany: (...args: unknown[]) => mockCaseUpdateMany(...args),
    },
    patient: {
      findMany: (...args: unknown[]) => mockPatientFindMany(...args),
      findUnique: (...args: unknown[]) => mockPatientFindUnique(...args),
      update: (...args: unknown[]) => mockPatientUpdate(...args),
    },
    user: {
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
    },
    appointment: {
      findUnique: (...args: unknown[]) => mockAppointmentFindUnique(...args),
      update: (...args: unknown[]) => mockAppointmentUpdate(...args),
    },
    visaAssistance: {
      findMany: (...args: unknown[]) => mockVisaFindMany(...args),
      create: (...args: unknown[]) => mockVisaCreate(...args),
      findUnique: (...args: unknown[]) => mockVisaFindUnique(...args),
      update: (...args: unknown[]) => mockVisaUpdate(...args),
    },
    document: {
      findUnique: (...args: unknown[]) => mockDocumentFindUnique(...args),
      delete: (...args: unknown[]) => mockDocumentDelete(...args),
    },
    transplantCompliance: {
      findUnique: (...args: unknown[]) => mockThotaFindUnique(...args),
      update: (...args: unknown[]) => mockThotaUpdate(...args),
    },
    grievanceRecord: {
      findUnique: (...args: unknown[]) => mockGrievanceFindUnique(...args),
      update: (...args: unknown[]) => mockGrievanceUpdate(...args),
    },
    clinicalStep: {
      updateMany: (...args: unknown[]) => mockClinicalStepUpdateMany(...args),
    },
    auditLog: {
      create: (...args: unknown[]) => mockAuditLogCreate(...args),
    },
    $transaction: async <T>(fn: (tx: typeof txClient) => Promise<T>) => fn(txClient),
  };
  return {
    __esModule: true,
    default: client,
    prisma: client,
  };
});

import {
  GET as getAccommodations,
  POST as postAccommodation,
  DELETE as deleteAccommodation,
} from '@/app/api/v1/accommodations/route';
import { GET as getAccommodationsBookings } from '@/app/api/v1/accommodations/bookings/route';
import { GET as getCommissionRules } from '@/app/api/v1/finance/commission-rules/route';
import {
  GET as getSettlements,
  PUT as putSettlements,
} from '@/app/api/v1/finance/settlements/route';
import { GET as getFinanceInvoices } from '@/app/api/v1/finance/invoices/route';
import {
  GET as getManagerInvoices,
  POST as postManagerInvoice,
} from '@/app/api/v1/manager/invoices/route';
import {
  GET as getManagerAppointments,
  PUT as putManagerAppointments,
} from '@/app/api/v1/manager/appointments/route';
import {
  GET as getManagerVisa,
  POST as postManagerVisa,
} from '@/app/api/v1/manager/visa-assistance/route';
import { PUT as putManagerVisaById } from '@/app/api/v1/manager/visa-assistance/[id]/route';
import { GET as getManagerPatients } from '@/app/api/v1/manager/patients/route';
import { DELETE as deletePatientDocument } from '@/app/api/v1/patient/documents/route';
import { PUT as putThota } from '@/app/api/v1/compliance/thota/route';
import { PUT as putGrievances } from '@/app/api/v1/compliance/grievances/route';
import { replaceCasePathway } from '@/lib/services/clinical-pathway.service';
import { publishCaseTreatmentPlan } from '@/lib/services/case-lifecycle.service';
import { createCaseForPatient } from '@/lib/services/onboarding.service';

function makeManagerHeaders(userId = 'mgr-1'): Record<string, string> {
  return {
    'x-user-id': userId,
    'x-user-email': 'coord@afzal.test',
    'x-user-role': 'MANAGER',
  };
}

describe('Manager (Care Coordinator) Role Privacy, Commercial Redaction & Clinical Boundaries', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.ENCRYPTION_KEY = '0000000000000000000000000000000000000000000000000000000000000000';
    mockSystemConfigFindUnique.mockResolvedValue(null);
    mockInvoiceFindFirst.mockResolvedValue(null);
    mockCommissionRuleFindFirst.mockResolvedValue(null);
    mockPartnerSettlementUpsert.mockImplementation(
      async ({ create }: { create: Record<string, unknown> }) => ({ id: 'set-1', ...create })
    );
    mockPartnerSettlementCreate.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({ id: 'set-1', ...data })
    );
  });

  it('blocks MANAGER from partner hotel mutations, commission-rules, and partner settlements while stripping commissions from bookings & directory', async () => {
    expect(hasPermission('MANAGER', 'manage:hotels' as never)).toBe(false);
    expect(hasPermission('ADMIN', 'manage:hotels' as never)).toBe(true);

    const postHotelRes = await postAccommodation(
      new NextRequest('http://localhost/api/v1/accommodations', {
        method: 'POST',
        headers: { ...makeManagerHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Hacked Hotel', city: 'Delhi', address: '123 St', nightlyRateUsd: 100 }),
      })
    );
    expect(postHotelRes.status).toBe(403);

    const delHotelRes = await deleteAccommodation(
      new NextRequest('http://localhost/api/v1/accommodations?id=h-1', {
        method: 'DELETE',
        headers: makeManagerHeaders(),
      })
    );
    expect(delHotelRes.status).toBe(403);

    const commRes = await getCommissionRules(
      new NextRequest('http://localhost/api/v1/finance/commission-rules', {
        headers: makeManagerHeaders(),
      })
    );
    expect(commRes.status).toBe(403);
    expect(mockCommissionRuleFindMany).not.toHaveBeenCalled();

    const settGetRes = await getSettlements(
      new NextRequest('http://localhost/api/v1/finance/settlements', {
        headers: makeManagerHeaders(),
      })
    );
    expect(settGetRes.status).toBe(403);
    expect(mockPartnerSettlementFindMany).not.toHaveBeenCalled();

    const settPutRes = await putSettlements(
      new NextRequest('http://localhost/api/v1/finance/settlements', {
        method: 'PUT',
        headers: { ...makeManagerHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'set-1', status: 'APPROVED' }),
      })
    );
    expect(settPutRes.status).toBe(403);

    mockHotelFindMany.mockResolvedValueOnce([
      { id: 'h-1', name: 'Apollo Suites', nightlyRateUsd: 120, commissionPercent: 18, isActive: true },
    ]);
    const dirRes = await getAccommodations(
      new NextRequest('http://localhost/api/v1/accommodations', {
        headers: makeManagerHeaders(),
      })
    );
    const dirJson = await dirRes.json();
    expect(dirRes.status).toBe(200);
    expect(dirJson.data.hotels[0].commissionPercent).toBeUndefined();

    mockHotelBookingFindMany.mockResolvedValueOnce([
      {
        id: 'bk-1',
        status: 'CONFIRMED',
        totalAmountUsd: 500,
        commissionAmountUsd: 75,
        hotel: { id: 'h-1', name: 'Apollo Suites', commissionPercent: 15 },
      },
    ]);
    const bkRes = await getAccommodationsBookings(
      new NextRequest('http://localhost/api/v1/accommodations/bookings', {
        headers: makeManagerHeaders(),
      })
    );
    const bkJson = await bkRes.json();
    expect(bkRes.status).toBe(200);
    expect(bkJson.data.bookings[0].commissionAmountUsd).toBeUndefined();
    expect(bkJson.data.bookings[0].hotel.commissionPercent).toBeUndefined();
    expect(bkJson.data.metrics.totalCommissionEarned).toBeUndefined();
    expect(bkJson.data.metrics.totalGrossRevenue).toBe(500);
  });

  it('strips commission rates, commission amounts, and settlements from patient invoices for MANAGER', async () => {
    mockInvoiceFindMany.mockResolvedValue([
      {
        id: 'inv-1',
        invoiceNumber: 'MR-INV-101',
        totalAmount: 10000,
        paidAmount: 2000,
        balanceDue: 8000,
        commissionRate: 18,
        commissionAmount: 1800,
        hotelCommissionRate: 15,
        hotelCommissionAmount: 150,
        facilitationFeeAmount: 1950,
        settlements: [{ id: 's-1', netPayable: 8200 }],
      },
    ]);

    const finGet = await getFinanceInvoices(
      new NextRequest('http://localhost/api/v1/finance/invoices', {
        headers: makeManagerHeaders(),
      })
    );
    const finJson = await finGet.json();
    expect(finGet.status).toBe(200);
    expect(finJson.data.invoices[0].commissionRate).toBeUndefined();
    expect(finJson.data.invoices[0].commissionAmount).toBeUndefined();
    expect(finJson.data.invoices[0].hotelCommissionRate).toBeUndefined();
    expect(finJson.data.invoices[0].settlements).toBeUndefined();
    expect(finJson.data.summary.totalCommission).toBeUndefined();

    const mgrGet = await getManagerInvoices(
      new NextRequest('http://localhost/api/v1/manager/invoices', {
        headers: makeManagerHeaders(),
      })
    );
    const mgrJson = await mgrGet.json();
    expect(mgrGet.status).toBe(200);
    expect(mgrJson.data.invoices[0].commissionRate).toBeUndefined();
    expect(mgrJson.data.invoices[0].commissionAmount).toBeUndefined();

    mockCaseFindUnique
      .mockResolvedValueOnce({ id: 'case-1', managerId: 'mgr-1', status: 'UNDER_REVIEW' })
      .mockResolvedValueOnce({ status: 'UNDER_REVIEW' });
    mockSystemConfigFindMany.mockResolvedValueOnce([]);
    mockHospitalFindUnique.mockResolvedValue({ id: 'hosp-1', name: 'Apollo', commissionRate: 18 });
    mockInvoiceCount.mockResolvedValueOnce(1);
    mockInvoiceCreate.mockResolvedValueOnce({
      id: 'inv-2',
      invoiceNumber: 'MR-INV-102',
      totalAmount: 5000,
      commissionRate: 18,
      commissionAmount: 900,
    });
    const postRes = await postManagerInvoice(
      new NextRequest('http://localhost/api/v1/manager/invoices', {
        method: 'POST',
        headers: { ...makeManagerHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({
          caseId: 'case-1',
          hospitalId: 'hosp-1',
          invoiceType: 'TREATMENT',
          lineItems: [{ description: 'Surgery', quantity: 1, unitPrice: 5000 }],
        }),
      })
    );
    const postJson = await postRes.json();
    expect(postRes.status).toBe(201);
    expect(postJson.data.invoice.commissionRate).toBeUndefined();
    expect(postJson.data.invoice.commissionAmount).toBeUndefined();
  });

  it('hides hospital bankDetails/rates in appointments metadata and blocks MANAGER from writing appointment clinicalNotes', async () => {
    mockHospitalFindMany.mockResolvedValueOnce([{ id: 'hosp-1', name: 'Apollo', city: 'Delhi' }]);
    mockDoctorFindMany.mockResolvedValueOnce([
      { id: 'doc-1', hospitalId: 'hosp-1', fullName: 'Dr. Seth', specialisation: { id: 'sp-1', name: 'Cardiology' } },
    ]);
    mockPatientFindMany.mockResolvedValueOnce([]);

    const metaRes = await getManagerAppointments(
      new NextRequest('http://localhost/api/v1/manager/appointments?meta=true', {
        headers: makeManagerHeaders(),
      })
    );
    expect(metaRes.status).toBe(200);
    expect(mockHospitalFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: { id: true, name: true, city: true },
      })
    );
    expect(mockDoctorFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({ id: true, hospitalId: true, fullName: true }),
      })
    );

    const clinicalPutRes = await putManagerAppointments(
      new NextRequest('http://localhost/api/v1/manager/appointments', {
        method: 'PUT',
        headers: { ...makeManagerHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({
          appointmentId: 'appt-1',
          clinicalNotes: 'Coordinator forged doctor assessment',
        }),
      })
    );
    expect(clinicalPutRes.status).toBe(403);
    expect(mockAppointmentUpdate).not.toHaveBeenCalled();

    mockAppointmentFindUnique.mockResolvedValueOnce({
      id: 'appt-1',
      status: 'COMPLETED',
      case: { id: 'case-1', managerId: 'mgr-1', status: 'IN_TREATMENT' },
    });
    const completedRes = await putManagerAppointments(
      new NextRequest('http://localhost/api/v1/manager/appointments', {
        method: 'PUT',
        headers: { ...makeManagerHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({
          appointmentId: 'appt-1',
          status: 'SCHEDULED',
        }),
      })
    );
    expect(completedRes.status).toBe(400);
  });

  it('encrypts & masks passports in visa-assistance and manager/patients, and blocks deleting verified/clinical documents', async () => {
    const encryptedPass = encrypt('P99887766');
    const encryptedAttPass = encrypt('A11223344');

    mockCaseFindUnique.mockResolvedValueOnce({ id: 'case-1', managerId: 'mgr-1', status: 'PLAN_CONFIRMED' });
    mockVisaCreate.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'visa-1',
      ...data,
    }));

    const postVisaRes = await postManagerVisa(
      new NextRequest('http://localhost/api/v1/manager/visa-assistance', {
        method: 'POST',
        headers: { ...makeManagerHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({
          caseId: 'case-1',
          patientFullName: 'Ali Hassan',
          passportNumber: 'P99887766',
          nationality: 'Oman',
          attendantCount: 1,
          attendantDetails: [{ name: 'Sara', passport: 'A11223344', relation: 'Spouse' }],
        }),
      })
    );
    const postVisaJson = await postVisaRes.json();
    expect(postVisaRes.status).toBe(201);
    const savedVisaArgs = mockVisaCreate.mock.calls[0][0].data;
    expect(savedVisaArgs.passportNumber).not.toBe('P99887766');
    expect(savedVisaArgs.passportNumber.split(':')).toHaveLength(3);
    expect(savedVisaArgs.attendantDetails[0].passport.split(':')).toHaveLength(3);
    expect(postVisaJson.data.visaAssistance.passportNumber).toBe('*****7766');
    expect(postVisaJson.data.visaAssistance.attendantDetails[0].passport).toBe('*****3344');

    mockVisaFindMany.mockResolvedValueOnce([
      {
        id: 'visa-1',
        passportNumber: encryptedPass,
        attendantDetails: [{ name: 'Sara', passport: encryptedAttPass, relation: 'Spouse' }],
      },
    ]);
    const getVisaRes = await getManagerVisa(
      new NextRequest('http://localhost/api/v1/manager/visa-assistance', {
        headers: makeManagerHeaders(),
      })
    );
    const getVisaJson = await getVisaRes.json();
    expect(getVisaJson.data.visaAssistances[0].passportNumber).toBe('*****7766');
    expect(getVisaJson.data.visaAssistances[0].attendantDetails[0].passport).toBe('*****3344');

    mockVisaFindUnique.mockResolvedValueOnce({
      id: 'visa-1',
      case: { status: 'PLAN_CONFIRMED', managerId: 'mgr-1', patient: { assignedManagerId: 'mgr-1' } },
    });
    const badUrlRes = await putManagerVisaById(
      new NextRequest('http://localhost/api/v1/manager/visa-assistance/visa-1', {
        method: 'PUT',
        headers: { ...makeManagerHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({ invitationLetterUrl: 'javascript:alert(1)' }),
      }),
      { params: Promise.resolve({ id: 'visa-1' }) }
    );
    expect(badUrlRes.status).toBe(400);

    mockPatientFindMany.mockResolvedValueOnce([
      {
        id: 'pat-1',
        passportNo: encryptedPass,
        medicalProfile: null,
        user: { fullName: 'Ali Hassan', email: 'ali@test.com', phone: '+9689000' },
        cases: [],
        documents: [],
      },
    ]);
    const patListRes = await getManagerPatients(
      new NextRequest('http://localhost/api/v1/manager/patients', {
        headers: makeManagerHeaders(),
      })
    );
    const patListJson = await patListRes.json();
    expect(patListRes.status).toBe(200);
    expect(patListJson.patients[0].passportNo).toBe('*****7766');

    mockDocumentFindUnique.mockResolvedValueOnce({
      id: 'doc-verified',
      category: 'FIT_TO_FLY_CERTIFICATE',
      verificationStatus: 'ISSUED_BY_HOSPITAL',
      patient: { id: 'pat-1', userId: 'u-pat-1', assignedManagerId: 'mgr-1' },
    });
    const delDocRes = await deletePatientDocument(
      new NextRequest('http://localhost/api/v1/patient/documents?id=doc-verified', {
        method: 'DELETE',
        headers: makeManagerHeaders(),
      })
    );
    expect(delDocRes.status).toBe(403);
    expect(mockDocumentDelete).not.toHaveBeenCalled();
  });

  it('prevents MANAGER from bypassing doctor pathway signoff, forging doctorOpinionNotes, issuing THOTA NOC, resolving staff/critical grievances, or claiming unassigned patients', async () => {
    mockCaseFindUnique.mockResolvedValue({
      id: 'case-1',
      patientId: 'pat-1',
      managerId: 'mgr-1',
      status: 'UNDER_REVIEW',
      patient: { id: 'pat-1', userId: 'u-pat-1', assignedManagerId: 'mgr-1' },
      clinicalSteps: [
        {
          id: 'step-pac',
          title: 'Sign PAC',
          actionType: 'SIGN_PAC',
          requiredRole: 'DOCTOR',
          status: 'PENDING',
          doctorNotes: null,
        },
      ],
      treatmentPlan: {
        diagnosis: 'CAD',
        procedureName: 'PCI',
        hospitalLosDays: 3,
        recoveryStayDays: 5,
        estimatedCostUsd: 5000,
        currency: 'USD',
        doctorOpinionNotes: null,
      },
    });

    const bypassPathway = await replaceCasePathway({
      caseId: 'case-1',
      steps: [
        {
          stageName: 'Stage 1',
          stageOrder: 1,
          stepOrder: 1,
          title: 'Sign PAC',
          category: 'PRE_OP',
          status: 'COMPLETED',
          actionType: 'SIGN_PAC',
          requiredRole: 'DOCTOR',
          doctorNotes: 'Forged clearance',
        },
      ],
      actor: { userId: 'mgr-1', role: 'MANAGER' },
    });
    expect(bypassPathway.ok).toBe(false);
    if (!bypassPathway.ok) expect(bypassPathway.status).toBe(403);
    expect(mockClinicalStepCreate).not.toHaveBeenCalled();

    const opinionAttempt = await publishCaseTreatmentPlan({
      caseId: 'case-1',
      payload: {
        action: 'PUBLISH_TREATMENT_PLAN',
        diagnosis: 'CAD',
        procedureName: 'PCI',
        hospitalLosDays: 3,
        recoveryStayDays: 5,
        estimatedCostUsd: 5000,
        doctorOpinionNotes: 'Doctor approved via coordinator account',
      },
      actor: { userId: 'mgr-1', role: 'MANAGER' },
    });
    expect(opinionAttempt.ok).toBe(false);
    if (!opinionAttempt.ok) expect(opinionAttempt.status).toBe(403);

    const thotaApprove = await putThota(
      new NextRequest('http://localhost/api/v1/compliance/thota', {
        method: 'PUT',
        headers: { ...makeManagerHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({
          id: 'thota-1',
          approvalStatus: 'APPROVED_NOC_ISSUED',
          committeeNocNumber: 'NOC-999',
        }),
      })
    );
    expect(thotaApprove.status).toBe(403);
    expect(mockThotaUpdate).not.toHaveBeenCalled();

    mockGrievanceFindUnique.mockResolvedValueOnce({
      id: 'grv-1',
      category: 'STAFF_CONDUCT',
      severity: 'HIGH',
      patient: { assignedManagerId: 'mgr-1' },
      case: { managerId: 'mgr-1' },
    });
    const grvResolve = await putGrievances(
      new NextRequest('http://localhost/api/v1/compliance/grievances', {
        method: 'PUT',
        headers: { ...makeManagerHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'grv-1', status: 'RESOLVED', resolutionNotes: 'Closed myself' }),
      })
    );
    expect(grvResolve.status).toBe(403);
    expect(mockGrievanceUpdate).not.toHaveBeenCalled();

    mockUserFindUnique.mockResolvedValueOnce({ id: 'mgr-1', fullName: 'Coord', role: 'MANAGER', isActive: true });
    mockPatientFindUnique.mockResolvedValueOnce({ id: 'pat-unassigned', userId: 'u-pat-x', assignedManagerId: null });
    const claimUnassignedRes = await createCaseForPatient({
      patientId: 'pat-unassigned',
      managerId: 'mgr-1',
      actorId: 'mgr-1',
      callerRole: 'MANAGER',
    });
    expect(claimUnassignedRes.ok).toBe(false);
    if (!claimUnassignedRes.ok) expect(claimUnassignedRes.status).toBe(403);
  });
});
