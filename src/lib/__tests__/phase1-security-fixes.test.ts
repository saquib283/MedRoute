import { NextRequest } from 'next/server';

const mockCaseFindUnique = jest.fn();
const mockCaseUpdate = jest.fn();
const mockCaseUpdateMany = jest.fn();
const mockHospitalFindUnique = jest.fn();
const mockDoctorFindUnique = jest.fn();
const mockPatientFindUnique = jest.fn();
const mockDocumentFindUnique = jest.fn();
const mockDocumentCount = jest.fn();
const mockMedicalBillCount = jest.fn();
const mockInvoiceCount = jest.fn();
const mockFitToFlyFindUnique = jest.fn();
const mockTransplantFindUnique = jest.fn();
const mockTransplantCreate = jest.fn();
const mockTransplantUpdate = jest.fn();
const mockTransplantUpdateMany = jest.fn();
const mockDischargeSummaryCount = jest.fn();
const mockClinicalStepCount = jest.fn();
const mockClinicalStepUpdateMany = jest.fn();
const mockTreatmentPlanFindUnique = jest.fn();
const mockTreatmentPlanFindFirst = jest.fn();
const mockTreatmentPlanUpdate = jest.fn();
const mockTreatmentPlanUpdateMany = jest.fn();
const mockTreatmentPlanCreate = jest.fn();
const mockLegalConsentCreate = jest.fn();
const mockAuditLogCreate = jest.fn();
const mockQueryRaw = jest.fn();
const mockTransaction = jest.fn();

jest.mock('@/lib/prisma', () => {
  const txClient = {
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
    case: {
      findUnique: (...args: unknown[]) => mockCaseFindUnique(...args),
      update: (...args: unknown[]) => mockCaseUpdate(...args),
      updateMany: (...args: unknown[]) => mockCaseUpdateMany(...args),
    },
    transplantCompliance: {
      findUnique: (...args: unknown[]) => mockTransplantFindUnique(...args),
      create: (...args: unknown[]) => mockTransplantCreate(...args),
      update: (...args: unknown[]) => mockTransplantUpdate(...args),
      updateMany: (...args: unknown[]) => mockTransplantUpdateMany(...args),
    },
    treatmentPlan: {
      findUnique: (...args: unknown[]) => mockTreatmentPlanFindUnique(...args),
      findFirst: (...args: unknown[]) => mockTreatmentPlanFindFirst(...args),
      update: (...args: unknown[]) => mockTreatmentPlanUpdate(...args),
      updateMany: (...args: unknown[]) => mockTreatmentPlanUpdateMany(...args),
      create: (...args: unknown[]) => mockTreatmentPlanCreate(...args),
    },
    legalConsent: {
      create: (...args: unknown[]) => mockLegalConsentCreate(...args),
    },
    clinicalStep: {
      updateMany: (...args: unknown[]) => mockClinicalStepUpdateMany(...args),
    },
    auditLog: {
      create: (...args: unknown[]) => mockAuditLogCreate(...args),
    },
  };

  const client = {
    case: {
      findUnique: (...args: unknown[]) => mockCaseFindUnique(...args),
      update: (...args: unknown[]) => mockCaseUpdate(...args),
      updateMany: (...args: unknown[]) => mockCaseUpdateMany(...args),
    },
    hospital: {
      findUnique: (...args: unknown[]) => mockHospitalFindUnique(...args),
    },
    doctor: {
      findUnique: (...args: unknown[]) => mockDoctorFindUnique(...args),
    },
    patient: {
      findUnique: (...args: unknown[]) => mockPatientFindUnique(...args),
    },
    document: {
      findUnique: (...args: unknown[]) => mockDocumentFindUnique(...args),
      count: (...args: unknown[]) => mockDocumentCount(...args),
    },
    medicalBill: {
      count: (...args: unknown[]) => mockMedicalBillCount(...args),
    },
    invoice: {
      count: (...args: unknown[]) => mockInvoiceCount(...args),
    },
    fitToFlyClearance: {
      findUnique: (...args: unknown[]) => mockFitToFlyFindUnique(...args),
    },
    transplantCompliance: {
      findUnique: (...args: unknown[]) => mockTransplantFindUnique(...args),
      create: (...args: unknown[]) => mockTransplantCreate(...args),
      update: (...args: unknown[]) => mockTransplantUpdate(...args),
      updateMany: (...args: unknown[]) => mockTransplantUpdateMany(...args),
    },
    dischargeSummary: {
      count: (...args: unknown[]) => mockDischargeSummaryCount(...args),
    },
    clinicalStep: {
      count: (...args: unknown[]) => mockClinicalStepCount(...args),
      updateMany: (...args: unknown[]) => mockClinicalStepUpdateMany(...args),
    },
    treatmentPlan: {
      findUnique: (...args: unknown[]) => mockTreatmentPlanFindUnique(...args),
      findFirst: (...args: unknown[]) => mockTreatmentPlanFindFirst(...args),
      update: (...args: unknown[]) => mockTreatmentPlanUpdate(...args),
      updateMany: (...args: unknown[]) => mockTreatmentPlanUpdateMany(...args),
      create: (...args: unknown[]) => mockTreatmentPlanCreate(...args),
    },
    legalConsent: {
      create: (...args: unknown[]) => mockLegalConsentCreate(...args),
    },
    auditLog: {
      create: (...args: unknown[]) => mockAuditLogCreate(...args),
    },
    $transaction: (fn: (tx: typeof txClient) => unknown, ...rest: unknown[]) =>
      mockTransaction.getMockImplementation()
        ? mockTransaction(fn, ...rest)
        : fn(txClient),
  };

  return {
    __esModule: true,
    default: client,
    prisma: client,
  };
});

import { PUT as putAdminCases } from '@/app/api/v1/admin/cases/route';
import { POST as postThota, PUT as putThota } from '@/app/api/v1/compliance/thota/route';
import { POST as postHospitalVisa } from '@/app/api/v1/hospital/visa/route';
import { PUT as putPatientTreatmentPlans } from '@/app/api/v1/patient/treatment-plans/route';
import { buildHospitalReferralWhere } from '@/lib/hospital/hospital-scope';
import { issueCaseDocument } from '@/lib/services/clinical-certificate.service';
import { acceptCaseTreatmentPlan } from '@/lib/services/case-lifecycle.service';
import {
  removeStoredFile,
  saveGeneratedBuffer,
  streamDocumentById,
} from '@/lib/services/document-storage.service';

const adminHeaders = {
  'x-user-id': 'admin-1',
  'x-user-email': 'admin@afzal.test',
  'x-user-role': 'ADMIN',
  'content-type': 'application/json',
};

const managerHeaders = {
  'x-user-id': 'mgr-1',
  'x-user-email': 'mgr@afzal.test',
  'x-user-role': 'MANAGER',
  'content-type': 'application/json',
};

const patientHeaders = {
  'x-user-id': 'pat-u-1',
  'x-user-email': 'patient@afzal.test',
  'x-user-role': 'PATIENT',
  'content-type': 'application/json',
};

describe('Phase 1 Security & Clinical Gate Regressions (S4, S5, S6, S7, S8)', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    process.env.ENCRYPTION_KEY =
      '1111111111111111111111111111111111111111111111111111111111111111';
    mockDocumentCount.mockResolvedValue(1);
    mockMedicalBillCount.mockResolvedValue(0);
    mockInvoiceCount.mockResolvedValue(0);
    mockFitToFlyFindUnique.mockResolvedValue(null);
    mockTransplantFindUnique.mockResolvedValue(null);
    mockDischargeSummaryCount.mockResolvedValue(0);
    mockClinicalStepCount.mockResolvedValue(0);
    mockQueryRaw.mockResolvedValue([]);
    mockAuditLogCreate.mockResolvedValue({ id: 'audit-1' });
    mockTransaction.mockReset();
  });

  it('S4: PUT /api/v1/admin/cases blocks transplant IN_TREATMENT without THOTA NOC, blocks inpatient close without discharge summary, and allows admin backward override', async () => {
    // 1. Transplant case entering IN_TREATMENT without APPROVED_NOC_ISSUED -> 400
    mockCaseFindUnique.mockResolvedValueOnce({
      id: 'case-tx-1',
      patientId: 'pat-1',
      status: 'PLAN_CONFIRMED',
      managerId: 'mgr-1',
      notes: 'Living donor kidney transplant',
      fitToFlyClearance: null,
      primaryDoctor: { specialisation: { name: 'Nephrology' } },
    });
    mockTransplantFindUnique.mockResolvedValueOnce({ approvalStatus: 'COMMITTEE_SCHEDULED' });

    const txBlocked = await putAdminCases(
      new NextRequest('http://localhost/api/v1/admin/cases', {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ id: 'case-tx-1', status: 'IN_TREATMENT' }),
      })
    );
    expect(txBlocked.status).toBe(400);
    expect((await txBlocked.json()).error.message).toContain('THOTA');

    // 2. Inpatient case closing without discharge summary -> 400
    mockCaseFindUnique.mockResolvedValueOnce({
      id: 'case-ip-1',
      patientId: 'pat-1',
      status: 'FIT_TO_FLY_CLEARED',
      managerId: 'mgr-1',
      fitToFlyClearance: { isCleared: true },
    });
    mockDocumentCount.mockImplementation(async ({ where }: { where: { category?: string } }) =>
      where.category === 'DISCHARGE_SUMMARY' ? 0 : 1
    );

    const dsBlocked = await putAdminCases(
      new NextRequest('http://localhost/api/v1/admin/cases', {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ id: 'case-ip-1', status: 'CLOSED' }),
      })
    );
    expect(dsBlocked.status).toBe(400);
    expect((await dsBlocked.json()).error.message).toContain('discharge summary');

    // 3. Admin backward transition WITH overrideReason succeeds (isAdmin: true)
    mockCaseFindUnique
      .mockResolvedValueOnce({
        id: 'case-back-1',
        patientId: 'pat-1',
        status: 'PLAN_CONFIRMED',
        managerId: 'mgr-1',
        fitToFlyClearance: null,
      })
      .mockResolvedValueOnce({
        id: 'case-back-1',
        patientId: 'pat-1',
        status: 'UNDER_REVIEW',
        managerId: 'mgr-1',
      });
    mockCaseUpdate.mockResolvedValueOnce({ id: 'case-back-1', status: 'UNDER_REVIEW' });

    const backAllowed = await putAdminCases(
      new NextRequest('http://localhost/api/v1/admin/cases', {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({
          id: 'case-back-1',
          status: 'UNDER_REVIEW',
          overrideReason: 'Re-opened clinical review per updated angiogram',
        }),
      })
    );
    expect(backAllowed.status).toBe(200);
  });

  it('S5: issueCaseDocument blocks direct FIT_TO_FLY_CERTIFICATE for DOCTOR and ADMIN (400) and MANAGER (403)', async () => {
    const docRes = await issueCaseDocument({
      caseId: 'case-1',
      category: 'FIT_TO_FLY_CERTIFICATE',
      actor: { userId: 'doc-u-1', role: 'DOCTOR' },
    });
    expect(docRes.ok).toBe(false);
    if (!docRes.ok) {
      expect(docRes.status).toBe(400);
      expect(docRes.message).toContain('upsertCaseFitToFly');
    }

    const adminRes = await issueCaseDocument({
      caseId: 'case-1',
      category: 'FIT_TO_FLY_CERTIFICATE',
      actor: { userId: 'admin-1', role: 'ADMIN' },
    });
    expect(adminRes.ok).toBe(false);
    if (!adminRes.ok) {
      expect(adminRes.status).toBe(400);
      expect(adminRes.message).toContain('/api/v1/cases/[id]/fit-to-fly');
    }

    const mgrRes = await issueCaseDocument({
      caseId: 'case-1',
      category: 'FIT_TO_FLY_CERTIFICATE',
      actor: { userId: 'mgr-1', role: 'MANAGER' },
    });
    expect(mgrRes.ok).toBe(false);
    if (!mgrRes.ok) expect(mgrRes.status).toBe(403);
  });

  it('S6: buildHospitalReferralWhere and streamDocumentById exclude REJECTED/EXPIRED quotes and CLOSED cases', async () => {
    const where = buildHospitalReferralWhere('hosp-competing');
    const serialized = JSON.stringify(where);
    expect(serialized).toContain('ACCEPTED_BY_PATIENT');
    expect(serialized).toContain('SUBMITTED');
    expect(serialized).toContain('"not":"CLOSED"');
    expect(serialized).toContain('"NOT"');
    expect(serialized).toContain('"not":"hosp-competing"');

    const saved = await saveGeneratedBuffer(
      Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n'),
      's6-scope',
      '.pdf'
    );
    try {
      // Rejected quote on open case -> 403
      mockDocumentFindUnique.mockResolvedValueOnce({
        id: 'doc-1',
        category: 'MEDICAL_REPORT',
        fileName: 'report.pdf',
        fileUrl: '/api/v1/documents/doc-1/download',
        storageKey: saved.storageKey,
        mimeType: 'application/pdf',
        patient: {
          userId: 'pat-u-1',
          assignedManagerId: 'mgr-1',
          cases: [
            {
              status: 'UNDER_REVIEW',
              managerId: 'mgr-1',
              hospitalId: 'hosp-winner',
              primaryDoctor: null,
              hospitalQuotes: [{ hospitalId: 'hosp-rejected', status: 'REJECTED' }],
              treatmentPlans: [],
              visaAssistances: [],
            },
          ],
          appointments: [],
        },
      });
      const rejectedRes = await streamDocumentById('doc-1', {
        userId: 'u-h-rej',
        role: 'HOSPITAL',
        email: 'rej@hosp.in',
        hospitalId: 'hosp-rejected',
      });
      expect(rejectedRes.status).toBe(403);

      // Expired quote on open case -> 403
      mockDocumentFindUnique.mockResolvedValueOnce({
        id: 'doc-1',
        category: 'PASSPORT',
        fileName: 'passport.pdf',
        fileUrl: '/api/v1/documents/doc-1/download',
        storageKey: saved.storageKey,
        mimeType: 'application/pdf',
        patient: {
          userId: 'pat-u-1',
          assignedManagerId: 'mgr-1',
          cases: [
            {
              status: 'UNDER_REVIEW',
              managerId: 'mgr-1',
              hospitalId: null,
              primaryDoctor: null,
              hospitalQuotes: [{ hospitalId: 'hosp-exp', status: 'EXPIRED' }],
              treatmentPlans: [],
              visaAssistances: [],
            },
          ],
          appointments: [],
        },
      });
      const expiredRes = await streamDocumentById('doc-1', {
        userId: 'u-h-exp',
        role: 'HOSPITAL',
        email: 'exp@hosp.in',
        hospitalId: 'hosp-exp',
      });
      expect(expiredRes.status).toBe(403);

      // Submitted quote on CLOSED case -> 403
      mockDocumentFindUnique.mockResolvedValueOnce({
        id: 'doc-1',
        category: 'MEDICAL_REPORT',
        fileName: 'report.pdf',
        fileUrl: '/api/v1/documents/doc-1/download',
        storageKey: saved.storageKey,
        mimeType: 'application/pdf',
        patient: {
          userId: 'pat-u-1',
          assignedManagerId: 'mgr-1',
          cases: [
            {
              status: 'CLOSED',
              managerId: 'mgr-1',
              hospitalId: 'hosp-other',
              primaryDoctor: null,
              hospitalQuotes: [{ hospitalId: 'hosp-sub', status: 'SUBMITTED' }],
              treatmentPlans: [],
              visaAssistances: [],
            },
          ],
          appointments: [],
        },
      });
      const closedRes = await streamDocumentById('doc-1', {
        userId: 'u-h-sub',
        role: 'HOSPITAL',
        email: 'sub@hosp.in',
        hospitalId: 'hosp-sub',
      });
      expect(closedRes.status).toBe(403);

      // Stale SUBMITTED quote when another hospital holds ACCEPTED_BY_PATIENT -> 403 for loser, 200 for winner
      const competingDoc = {
        id: 'doc-1',
        category: 'MEDICAL_REPORT',
        fileName: 'report.pdf',
        fileUrl: '/api/v1/documents/doc-1/download',
        storageKey: saved.storageKey,
        mimeType: 'application/pdf',
        patient: {
          userId: 'pat-u-1',
          assignedManagerId: 'mgr-1',
          cases: [
            {
              status: 'PLAN_CONFIRMED',
              managerId: 'mgr-1',
              hospitalId: null,
              primaryDoctor: null,
              hospitalQuotes: [
                { hospitalId: 'hosp-winner', status: 'ACCEPTED_BY_PATIENT' },
                { hospitalId: 'hosp-loser', status: 'SUBMITTED' },
              ],
              treatmentPlans: [],
              visaAssistances: [],
            },
          ],
          appointments: [],
        },
      };
      mockDocumentFindUnique.mockResolvedValueOnce(competingDoc);
      const loserRes = await streamDocumentById('doc-1', {
        userId: 'u-h-loser',
        role: 'HOSPITAL',
        email: 'loser@hosp.in',
        hospitalId: 'hosp-loser',
      });
      expect(loserRes.status).toBe(403);

      mockDocumentFindUnique.mockResolvedValueOnce(competingDoc);
      const winnerRes = await streamDocumentById('doc-1', {
        userId: 'u-h-winner',
        role: 'HOSPITAL',
        email: 'winner@hosp.in',
        hospitalId: 'hosp-winner',
      });
      expect(winnerRes.status).toBe(200);

      // POST /api/v1/hospital/visa blocks losing hospital with stale SUBMITTED quote
      mockHospitalFindUnique.mockResolvedValueOnce({
        id: 'hosp-loser',
        name: 'Losing Hospital',
        city: 'Delhi',
        accreditation: 'NABH',
        commissionRate: 15,
        contactPerson: null,
        contactEmail: null,
        contactPhone: null,
        isActive: true,
      });
      mockCaseFindUnique.mockResolvedValueOnce({
        id: 'case-comp-1',
        patientId: 'pat-1',
        managerId: 'mgr-1',
        arrivalDate: null,
        status: 'PLAN_CONFIRMED',
        hospitalId: null,
        patient: {
          userId: 'pat-u-1',
          nationality: 'Oman',
          user: { fullName: 'Patient One', email: 'p@test.local' },
        },
        hospitalQuotes: [
          { id: 'q-win', hospitalId: 'hosp-winner', status: 'ACCEPTED_BY_PATIENT' },
          { id: 'q-lose', hospitalId: 'hosp-loser', status: 'SUBMITTED' },
        ],
        appointments: [],
        treatmentPlans: [],
      });
      const loserVisaRes = await postHospitalVisa(
        new NextRequest('http://localhost/api/v1/hospital/visa', {
          method: 'POST',
          headers: {
            'x-user-id': 'u-h-loser',
            'x-user-email': 'loser@hosp.in',
            'x-user-role': 'HOSPITAL',
            'x-hospital-id': 'hosp-loser',
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            caseId: 'case-comp-1',
            patientPassportNo: 'P1234567',
            embassyLocation: 'Muscat',
            procedureName: 'CABG',
          }),
        })
      );
      expect(loserVisaRes.status).toBe(403);
    } finally {
      await removeStoredFile(saved.storageKey);
    }
  });

  it('S7: THOTA enforces Zod passport validation, stamps initial EMBASSY_VERIFIED, blocks stage skips, restricts decision notes to ADMIN, and guards finalized records', async () => {
    // 1. Non-string donorPassport rejected with 400 (no "[object Object]" encryption)
    const objPassportRes = await postThota(
      new NextRequest('http://localhost/api/v1/compliance/thota', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          caseId: 'case-1',
          organType: 'KIDNEY',
          donorFullName: 'Donor One',
          donorNationality: 'Oman',
          donorPassport: { bad: 'object' },
          donorRelation: 'SIBLING',
        }),
      })
    );
    expect(objPassportRes.status).toBe(400);
    expect(mockTransplantCreate).not.toHaveBeenCalled();

    // 2. Initial ADMIN POST with Form 21 stamps verifiedAt and verifiedBy
    mockCaseFindUnique.mockResolvedValueOnce({
      id: 'case-1',
      status: 'UNDER_REVIEW',
      patientId: 'pat-1',
      managerId: 'mgr-1',
      patient: { assignedManagerId: 'mgr-1' },
    });
    mockTransplantFindUnique.mockResolvedValueOnce(null);
    mockTransplantCreate.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'thota-1',
      ...data,
    }));

    const initVerifiedRes = await postThota(
      new NextRequest('http://localhost/api/v1/compliance/thota', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          caseId: 'case-1',
          organType: 'KIDNEY',
          donorFullName: 'Donor One',
          donorNationality: 'Oman',
          donorPassport: 'P12345678',
          donorRelation: 'SIBLING',
          form21EmbassyNocUrl: 'https://example.com/form21.pdf',
        }),
      })
    );
    expect(initVerifiedRes.status).toBe(201);
    const createdData = mockTransplantCreate.mock.calls[0][0].data;
    expect(createdData.approvalStatus).toBe('EMBASSY_VERIFIED');
    expect(createdData.verifiedBy).toBe('admin@afzal.test');
    expect(createdData.verifiedAt).toBeInstanceOf(Date);

    // 3. DOCS_PENDING cannot jump straight to APPROVED_NOC_ISSUED -> 400
    mockTransplantFindUnique.mockResolvedValueOnce({
      id: 'thota-2',
      approvalStatus: 'DOCS_PENDING',
      form21EmbassyNocUrl: 'https://example.com/f21.pdf',
      form11JointApplicationUrl: 'https://example.com/f11.pdf',
      dnaTissueTypingReportUrl: 'https://example.com/dna.pdf',
      notarizedAffidavitUrl: 'https://example.com/aff.pdf',
      case: { status: 'UNDER_REVIEW', managerId: 'mgr-1', patient: { assignedManagerId: 'mgr-1' } },
    });
    const skipRes = await putThota(
      new NextRequest('http://localhost/api/v1/compliance/thota', {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({
          id: 'thota-2',
          approvalStatus: 'APPROVED_NOC_ISSUED',
          committeeNocNumber: 'NOC-123',
        }),
      })
    );
    expect(skipRes.status).toBe(400);
    expect(mockTransplantUpdateMany).not.toHaveBeenCalled();

    // 4. MANAGER cannot edit committeeDecisionNotes -> 403
    const notesAttempt = await putThota(
      new NextRequest('http://localhost/api/v1/compliance/thota', {
        method: 'PUT',
        headers: managerHeaders,
        body: JSON.stringify({
          id: 'thota-2',
          approvalStatus: 'EMBASSY_VERIFIED',
          committeeDecisionNotes: 'Forged committee notes',
        }),
      })
    );
    expect(notesAttempt.status).toBe(403);

    // 5. ADMIN cannot overwrite finalized record via POST -> 409
    mockCaseFindUnique.mockResolvedValueOnce({
      id: 'case-1',
      status: 'UNDER_REVIEW',
      patientId: 'pat-1',
      managerId: 'mgr-1',
      patient: { assignedManagerId: 'mgr-1' },
    });
    mockTransplantFindUnique.mockResolvedValueOnce({
      id: 'thota-final',
      approvalStatus: 'APPROVED_NOC_ISSUED',
    });
    const overwriteFinalRes = await postThota(
      new NextRequest('http://localhost/api/v1/compliance/thota', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          caseId: 'case-1',
          organType: 'KIDNEY',
          donorFullName: 'Swapped Donor',
          donorNationality: 'Oman',
          donorPassport: 'P99999999',
          donorRelation: 'SPOUSE',
        }),
      })
    );
    expect(overwriteFinalRes.status).toBe(409);
    expect(mockTransplantUpdate).not.toHaveBeenCalled();

    // 6. POST locks parent cases row FOR UPDATE inside tx and blocks CLOSED cases for ADMIN too
    const rawCallsBefore = mockQueryRaw.mock.calls.length;
    const createCallsBefore = mockTransplantCreate.mock.calls.length;
    mockCaseFindUnique.mockResolvedValueOnce({
      id: 'case-closed-1',
      status: 'CLOSED',
      patientId: 'pat-1',
      managerId: 'mgr-1',
      patient: { assignedManagerId: 'mgr-1' },
    });
    const closedAdminPost = await postThota(
      new NextRequest('http://localhost/api/v1/compliance/thota', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          caseId: 'case-closed-1',
          organType: 'KIDNEY',
          donorFullName: 'Donor Closed',
          donorNationality: 'Oman',
          donorPassport: 'P77777777',
          donorRelation: 'SIBLING',
        }),
      })
    );
    expect(closedAdminPost.status).toBe(400);
    expect(mockTransplantCreate).toHaveBeenCalledTimes(createCallsBefore);
    expect(mockQueryRaw.mock.calls.length).toBe(rawCallsBefore + 1);
    const lockSql = String((mockQueryRaw.mock.calls[rawCallsBefore][0] as readonly string[]).join(' '));
    expect(lockSql).toContain('FROM cases');
    expect(lockSql).toContain('FOR UPDATE');
  });

  it('S8: acceptCaseTreatmentPlan retries MR-PROOF P2002 and rejects concurrent revision/CLOSED under FOR UPDATE', async () => {
    const basePlan = {
      diagnosis: 'CAD',
      procedureName: 'PCI Stent',
      hospitalLosDays: 3,
      recoveryStayDays: 5,
      estimatedCostUsd: 5400,
      currency: 'USD',
      publishedAt: '2026-12-01T10:00:00.000Z',
    };
    const baseCase = {
      id: 'case-s8',
      patientId: 'pat-1',
      managerId: 'mgr-1',
      status: 'UNDER_REVIEW',
      treatmentPlan: basePlan,
      patient: {
        id: 'pat-1',
        userId: 'pat-u-1',
        assignedManagerId: 'mgr-1',
        user: { fullName: 'Patient One', email: 'p@test.local', phone: null },
        medicalProfile: null,
      },
      hospital: { id: 'h-1', name: 'Fortis' },
      primaryDoctor: null,
      clinicalSteps: [],
      fitToFlyClearance: null,
    };

    // 1. Revised publishedAt under FOR UPDATE -> 409 CONFLICT
    mockCaseFindUnique
      .mockResolvedValueOnce(baseCase)
      .mockResolvedValueOnce({
        status: 'UNDER_REVIEW',
        treatmentPlan: { ...basePlan, publishedAt: '2026-12-02T10:00:00.000Z' },
      });
    const revConflict = await acceptCaseTreatmentPlan({
      caseId: 'case-s8',
      payload: { action: 'ACCEPT_TREATMENT_PLAN', informedConsentAccepted: true },
      actor: { userId: 'pat-u-1', role: 'PATIENT' },
    });
    expect(revConflict.ok).toBe(false);
    if (!revConflict.ok) expect(revConflict.status).toBe(409);

    // 1b. Same publishedAt but in-place price mutation under FOR UPDATE -> 409 CONFLICT
    mockCaseFindUnique
      .mockResolvedValueOnce(baseCase)
      .mockResolvedValueOnce({
        status: 'UNDER_REVIEW',
        treatmentPlan: { ...basePlan, estimatedCostUsd: 9900 },
      });
    const priceMutConflict = await acceptCaseTreatmentPlan({
      caseId: 'case-s8',
      payload: { action: 'ACCEPT_TREATMENT_PLAN', informedConsentAccepted: true },
      actor: { userId: 'pat-u-1', role: 'PATIENT' },
    });
    expect(priceMutConflict.ok).toBe(false);
    if (!priceMutConflict.ok) expect(priceMutConflict.status).toBe(409);

    // 2. CLOSED under FOR UPDATE -> 400 CASE_ALREADY_CLOSED
    mockCaseFindUnique
      .mockResolvedValueOnce(baseCase)
      .mockResolvedValueOnce({ status: 'CLOSED', treatmentPlan: basePlan });
    const closedConflict = await acceptCaseTreatmentPlan({
      caseId: 'case-s8',
      payload: { action: 'ACCEPT_TREATMENT_PLAN', informedConsentAccepted: true },
      actor: { userId: 'pat-u-1', role: 'PATIENT' },
    });
    expect(closedConflict.ok).toBe(false);
    if (!closedConflict.ok) expect(closedConflict.status).toBe(400);

    // 3. P2002 on verification_code retries and succeeds
    mockCaseFindUnique
      .mockResolvedValueOnce(baseCase)
      .mockResolvedValueOnce({ status: 'UNDER_REVIEW', treatmentPlan: basePlan })
      .mockResolvedValueOnce({ status: 'UNDER_REVIEW', treatmentPlan: basePlan });
    mockCaseUpdate.mockResolvedValue({ ...baseCase, status: 'PLAN_CONFIRMED' });
    mockTreatmentPlanFindFirst.mockResolvedValue(null);
    mockLegalConsentCreate
      .mockRejectedValueOnce({ code: 'P2002', meta: { target: ['verification_code'] } })
      .mockResolvedValueOnce({ id: 'consent-1' });

    const retryOk = await acceptCaseTreatmentPlan({
      caseId: 'case-s8',
      payload: { action: 'ACCEPT_TREATMENT_PLAN', informedConsentAccepted: true },
      actor: { userId: 'pat-u-1', role: 'PATIENT' },
    });
    expect(retryOk.ok).toBe(true);
    expect(mockLegalConsentCreate).toHaveBeenCalledTimes(2);
    expect(mockQueryRaw).toHaveBeenCalled();
  });

  it('S8: PUT /api/v1/patient/treatment-plans blocks $0 acceptance, uses conditional CLOSED guard, retries MR-PROOF P2002, and audits REJECTED', async () => {
    const planRecord = {
      id: 'tp-1',
      title: 'PCI Package',
      status: 'SENT_TO_PATIENT',
      totalEstimatedCost: 0,
      items: [],
      case: { id: 'case-tp-1', patientId: 'pat-1', status: 'UNDER_REVIEW', invoices: [{ currency: 'USD' }] },
    };
    mockPatientFindUnique.mockResolvedValue({
      id: 'pat-1',
      user: { fullName: 'Patient One', email: 'p@test.local' },
    });

    // 1. $0 acceptance -> 400
    mockTreatmentPlanFindUnique.mockResolvedValueOnce(planRecord);
    const zeroRes = await putPatientTreatmentPlans(
      new NextRequest('http://localhost/api/v1/patient/treatment-plans', {
        method: 'PUT',
        headers: patientHeaders,
        body: JSON.stringify({ planId: 'tp-1', action: 'ACCEPTED' }),
      })
    );
    expect(zeroRes.status).toBe(400);

    // 2. REJECTED emits audit log and passes case status != CLOSED in updateMany
    mockTreatmentPlanFindUnique
      .mockResolvedValueOnce({ ...planRecord, totalEstimatedCost: 5000 })
      .mockResolvedValueOnce({ ...planRecord, totalEstimatedCost: 5000 })
      .mockResolvedValueOnce({ ...planRecord, status: 'REJECTED', totalEstimatedCost: 5000 });
    mockCaseFindUnique.mockResolvedValueOnce({ status: 'UNDER_REVIEW', invoices: [{ currency: 'USD' }] });
    mockTreatmentPlanUpdateMany.mockResolvedValueOnce({ count: 1 });
    mockCaseUpdateMany.mockResolvedValueOnce({ count: 1 });

    const rejRes = await putPatientTreatmentPlans(
      new NextRequest('http://localhost/api/v1/patient/treatment-plans', {
        method: 'PUT',
        headers: patientHeaders,
        body: JSON.stringify({ planId: 'tp-1', action: 'REJECTED', patientNotes: 'Need lower quote' }),
      })
    );
    expect(rejRes.status).toBe(200);
    expect(mockTreatmentPlanUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'tp-1',
          status: 'SENT_TO_PATIENT',
          case: { status: { not: 'CLOSED' } },
        }),
      })
    );
    expect(mockAuditLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'TREATMENT_PLAN_REJECTED',
          entityType: 'TreatmentPlan',
          entityId: 'tp-1',
        }),
      })
    );

    // 3. ACCEPTED retries P2002 on verification_code and succeeds
    mockTreatmentPlanFindUnique
      .mockResolvedValueOnce({ ...planRecord, totalEstimatedCost: 5000 })
      .mockResolvedValueOnce({ ...planRecord, totalEstimatedCost: 5000 })
      .mockResolvedValueOnce({ ...planRecord, status: 'ACCEPTED', totalEstimatedCost: 5000 })
      .mockResolvedValueOnce({ ...planRecord, totalEstimatedCost: 5000 })
      .mockResolvedValueOnce({ ...planRecord, status: 'ACCEPTED', totalEstimatedCost: 5000 });
    mockCaseFindUnique
      .mockResolvedValueOnce({ status: 'UNDER_REVIEW', invoices: [{ currency: 'USD' }] })
      .mockResolvedValueOnce({ status: 'UNDER_REVIEW', invoices: [{ currency: 'USD' }] });
    mockTreatmentPlanUpdateMany.mockResolvedValue({ count: 1 });
    mockCaseUpdateMany.mockResolvedValue({ count: 1 });
    mockLegalConsentCreate
      .mockRejectedValueOnce({ code: 'P2002', meta: { target: 'verification_code' } })
      .mockResolvedValueOnce({ id: 'consent-2' });

    const acceptRes = await putPatientTreatmentPlans(
      new NextRequest('http://localhost/api/v1/patient/treatment-plans', {
        method: 'PUT',
        headers: patientHeaders,
        body: JSON.stringify({ planId: 'tp-1', action: 'ACCEPTED' }),
      })
    );
    expect(acceptRes.status).toBe(200);
    expect(mockLegalConsentCreate).toHaveBeenCalledTimes(2);

    // 4. Concurrent price/updatedAt revision between pre-tx read and FOR UPDATE read -> 409
    const t1 = new Date('2026-12-01T10:00:00.000Z');
    const t2 = new Date('2026-12-01T10:00:05.000Z');
    mockTreatmentPlanFindUnique
      .mockResolvedValueOnce({ ...planRecord, totalEstimatedCost: 5000, updatedAt: t1 })
      .mockResolvedValueOnce({ ...planRecord, totalEstimatedCost: 8500, updatedAt: t2 });
    mockCaseFindUnique.mockResolvedValueOnce({ status: 'UNDER_REVIEW', invoices: [{ currency: 'USD' }] });
    const concurrentRevRes = await putPatientTreatmentPlans(
      new NextRequest('http://localhost/api/v1/patient/treatment-plans', {
        method: 'PUT',
        headers: patientHeaders,
        body: JSON.stringify({ planId: 'tp-1', action: 'ACCEPTED' }),
      })
    );
    expect(concurrentRevRes.status).toBe(409);
  });
});
