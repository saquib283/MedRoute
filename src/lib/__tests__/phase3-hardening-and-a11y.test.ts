import { NextRequest } from 'next/server';
import { parseJsonBody, parseFormData } from '@/lib/api/request';
import { paginationSchema } from '@/lib/validation/schemas';

const mockPrismaLegalConsentFindUnique = jest.fn();
const mockPrismaDischargeFindMany = jest.fn();
const mockPrismaDoctorFindUnique = jest.fn();
const mockPrismaDocumentFindUnique = jest.fn();
const mockPrismaDocumentDelete = jest.fn();
const mockPrismaGrievanceFindUnique = jest.fn();
const mockPrismaGrievanceUpdate = jest.fn();
const mockPrismaCaseFindMany = jest.fn();
const mockPrismaCaseCount = jest.fn();
const mockPrismaHospitalQuoteFindMany = jest.fn();
const mockPrismaVisaFindMany = jest.fn();
const mockPrismaInvoiceFindMany = jest.fn();
const mockPrismaInvoiceGroupBy = jest.fn();
const mockPrismaEmailTemplateCreate = jest.fn();
const mockPrismaEmailTemplateFindUnique = jest.fn();
const mockPrismaPatientFindFirst = jest.fn();
const mockPrismaUserFindUnique = jest.fn();
const mockPrismaMessageCreate = jest.fn();

const mockRemoveStoredFile = jest.fn();
const mockCreateAuditLog = jest.fn<Promise<void>, unknown[]>(async () => {});
const mockRequireAuth = jest.fn();
const mockDecrypt = jest.fn();

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    legalConsent: {
      findUnique: (...args: unknown[]) => mockPrismaLegalConsentFindUnique(...args),
    },
    dischargeSummary: {
      findMany: (...args: unknown[]) => mockPrismaDischargeFindMany(...args),
    },
    doctor: {
      findUnique: (...args: unknown[]) => mockPrismaDoctorFindUnique(...args),
    },
    document: {
      findUnique: (...args: unknown[]) => mockPrismaDocumentFindUnique(...args),
      delete: (...args: unknown[]) => mockPrismaDocumentDelete(...args),
    },
    grievanceRecord: {
      findUnique: (...args: unknown[]) => mockPrismaGrievanceFindUnique(...args),
      update: (...args: unknown[]) => mockPrismaGrievanceUpdate(...args),
    },
    case: {
      findMany: (...args: unknown[]) => mockPrismaCaseFindMany(...args),
      count: (...args: unknown[]) => mockPrismaCaseCount(...args),
    },
    hospitalQuote: {
      findMany: (...args: unknown[]) => mockPrismaHospitalQuoteFindMany(...args),
    },
    visaAssistance: {
      findMany: (...args: unknown[]) => mockPrismaVisaFindMany(...args),
    },
    invoice: {
      findMany: (...args: unknown[]) => mockPrismaInvoiceFindMany(...args),
      groupBy: (...args: unknown[]) => mockPrismaInvoiceGroupBy(...args),
    },
    emailTemplate: {
      findUnique: (...args: unknown[]) => mockPrismaEmailTemplateFindUnique(...args),
      create: (...args: unknown[]) => mockPrismaEmailTemplateCreate(...args),
    },
    patient: {
      findFirst: (...args: unknown[]) => mockPrismaPatientFindFirst(...args),
    },
    user: {
      findUnique: (...args: unknown[]) => mockPrismaUserFindUnique(...args),
    },
    message: {
      create: (...args: unknown[]) => mockPrismaMessageCreate(...args),
    },
  },
  prisma: {
    dischargeSummary: {
      findMany: (...args: unknown[]) => mockPrismaDischargeFindMany(...args),
    },
    doctor: {
      findUnique: (...args: unknown[]) => mockPrismaDoctorFindUnique(...args),
    },
    invoice: {
      findMany: (...args: unknown[]) => mockPrismaInvoiceFindMany(...args),
      groupBy: (...args: unknown[]) => mockPrismaInvoiceGroupBy(...args),
    },
    case: {
      count: (...args: unknown[]) => mockPrismaCaseCount(...args),
    },
  },
}));

jest.mock('@/lib/api/auth-helper', () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
  getClientIP: () => '127.0.0.1',
}));

jest.mock('@/lib/api/audit-logger', () => ({
  createAuditLog: (...args: unknown[]) => mockCreateAuditLog(...args),
  AUDIT_ACTIONS: {
    DELETE: 'DELETE',
    ISSUE_DOCUMENT: 'ISSUE_DOCUMENT',
    TEMPLATE_CREATE: 'TEMPLATE_CREATE',
    TEMPLATE_UPDATE: 'TEMPLATE_UPDATE',
    TEMPLATE_DELETE: 'TEMPLATE_DELETE',
    VIEW_PATIENT: 'VIEW_PATIENT',
    UPDATE: 'UPDATE',
    CREATE: 'CREATE',
    DEACTIVATE: 'DEACTIVATE',
  },
}));

jest.mock('@/lib/services/document-storage.service', () => ({
  removeStoredFile: (...args: unknown[]) => mockRemoveStoredFile(...args),
  saveValidatedUpload: jest.fn(),
}));

jest.mock('@/lib/auth/crypto', () => {
  class MockTamperError extends Error {
    constructor(msg = 'tampered') {
      super(msg);
      this.name = 'DecryptionTamperError';
    }
  }
  return {
    encrypt: (v: string) => `enc:${v}`,
    decrypt: (...args: unknown[]) => mockDecrypt(...args),
    DecryptionTamperError: MockTamperError,
  };
});

import { DecryptionTamperError } from '@/lib/auth/crypto';
import { GET as verifyLegalGET } from '@/app/api/v1/legal/verify/[code]/route';
import { GET as doctorDischargeGET } from '@/app/api/v1/doctor/discharge/route';
import { DELETE as patientDocumentsDELETE } from '@/app/api/v1/patient/documents/route';
import { PUT as grievancesPUT } from '@/app/api/v1/compliance/grievances/route';
import { GET as adminRevenueGET } from '@/app/api/v1/admin/revenue/route';
import { POST as emailTemplatesPOST } from '@/app/api/v1/admin/email-templates/route';
import { POST as patientMessagesPOST } from '@/app/api/v1/patient/messages/route';

function makeJsonReq(url: string, method: string, body: string, contentType = 'application/json') {
  return new NextRequest(url, {
    method,
    headers: { 'content-type': contentType },
    body,
  });
}

describe('Phase 3 Hardening & Reliability', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('parseJsonBody & parseFormData helpers', () => {
    it('returns 400 BAD_REQUEST on malformed JSON', async () => {
      const res = await parseJsonBody(makeJsonReq('http://localhost/test', 'POST', '{bad'));
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.response.status).toBe(400);
        const json = await res.response.json();
        expect(json.error.code).toBe('BAD_REQUEST');
      }
    });

    it('returns 400 BAD_REQUEST on null or array JSON payloads', async () => {
      for (const payload of ['null', '[]', '"hello"', '42']) {
        const res = await parseJsonBody(makeJsonReq('http://localhost/test', 'POST', payload));
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.response.status).toBe(400);
        }
      }
    });

    it('parses valid JSON objects', async () => {
      const res = await parseJsonBody(makeJsonReq('http://localhost/test', 'POST', '{"ok":true}'));
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data).toEqual({ ok: true });
      }
    });

    it('returns 400 BAD_REQUEST on invalid multipart form data', async () => {
      const res = await parseFormData(
        makeJsonReq('http://localhost/test', 'POST', 'not-multipart', 'text/plain')
      );
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.response.status).toBe(400);
      }
    });
  });

  describe('paginationSchema edge cases', () => {
    it('rejects NaN, negative, zero, and unclamped limits', () => {
      expect(paginationSchema.safeParse({ page: 'abc', limit: '20' }).success).toBe(false);
      expect(paginationSchema.safeParse({ page: '0', limit: '20' }).success).toBe(false);
      expect(paginationSchema.safeParse({ page: '1', limit: '0' }).success).toBe(false);
      expect(paginationSchema.safeParse({ page: '1', limit: '500' }).success).toBe(false);
      const valid = paginationSchema.safeParse({ page: undefined, limit: undefined });
      expect(valid.success).toBe(true);
      if (valid.success) {
        expect(valid.data.page).toBe(1);
        expect(valid.data.limit).toBe(20);
      }
    });
  });

  describe('legal/verify/[code] redacts clinical and financial metadata keys', () => {
    it('strips diagnosis, procedureName, medicalCondition, totalEstimatedCost, amountPaid', async () => {
      mockPrismaLegalConsentFindUnique.mockResolvedValue({
        verificationCode: 'MR-PROOF-TEST1',
        consentType: 'INFORMED_CONSENT',
        caseId: 'c1',
        patientId: 'p1',
        entityType: null,
        entityId: null,
        documentHash: 'a'.repeat(64),
        signerFullName: 'Jane Doe',
        signerEmail: 'jane@example.com',
        signerRole: 'PATIENT',
        statement: 'Agreed',
        ipAddress: '10.0.0.12',
        geoCountry: 'UZ',
        signedAt: new Date('2026-01-01T00:00:00.000Z'),
        metadata: {
          diagnosis: 'Secret Dx',
          procedureName: 'Cardiac Bypass',
          medicalCondition: 'CHF',
          totalEstimatedCost: 12000,
          amountPaid: 5000,
          safeLabel: 'Consent v1',
        },
      });

      const res = await verifyLegalGET(new NextRequest('http://localhost/api/v1/legal/verify/MR-PROOF-TEST1'), {
        params: Promise.resolve({ code: 'MR-PROOF-TEST1' }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.verification.metadata).toEqual({ safeLabel: 'Consent v1' });
      expect(mockPrismaLegalConsentFindUnique).toHaveBeenCalledWith({
        where: { verificationCode: 'MR-PROOF-TEST1' },
      });
    });
  });

  describe('doctor/discharge GET handles DecryptionTamperError without 500', () => {
    it('returns [DECRYPTION_ERROR] for a tampered row while keeping valid rows intact', async () => {
      mockRequireAuth.mockReturnValue({
        user: { userId: 'u-doc', role: 'DOCTOR', email: 'doc@test.com' },
        error: null,
      });
      mockPrismaDoctorFindUnique.mockResolvedValue({ id: 'doc-1', isActive: true });
      mockPrismaDischargeFindMany.mockResolvedValue([
        { id: 'ds-1', diagnosis: 'bad-cipher' },
        { id: 'ds-2', diagnosis: 'good-cipher' },
      ]);
      mockDecrypt.mockImplementation((v: unknown) => {
        if (v === 'bad-cipher') throw new DecryptionTamperError('tampered');
        return 'Recovered nicely';
      });

      const res = await doctorDischargeGET(new NextRequest('http://localhost/api/v1/doctor/discharge'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.dischargeSummaries).toEqual([
        { id: 'ds-1', diagnosis: '[DECRYPTION_ERROR]' },
        { id: 'ds-2', diagnosis: 'Recovered nicely' },
      ]);
    });
  });

  describe('patient/documents DELETE deletes DB row before physical file', () => {
    it('does not remove physical file if DB deletion throws', async () => {
      mockRequireAuth.mockReturnValue({
        user: { userId: 'u-pat', role: 'PATIENT', email: 'p@test.com' },
        error: null,
      });
      mockPrismaDocumentFindUnique.mockResolvedValue({
        id: 'doc-1',
        storageKey: 'doc_123.pdf',
        fileUrl: '/api/v1/documents/doc-1/download',
        fileName: 'report.pdf',
        category: 'MEDICAL_REPORT',
        verificationStatus: 'PENDING_REVIEW',
        patient: { userId: 'u-pat' },
      });
      mockPrismaDocumentDelete.mockRejectedValue(new Error('DB error'));

      const res = await patientDocumentsDELETE(
        new NextRequest('http://localhost/api/v1/patient/documents?id=doc-1', { method: 'DELETE' })
      );
      expect(res.status).toBe(500);
      expect(mockRemoveStoredFile).not.toHaveBeenCalled();
    });
  });

  describe('compliance/grievances PUT prevents ACKNOWLEDGE + SUBMITTED reverting status', () => {
    it('keeps UNDER_INVESTIGATION status when actionType is ACKNOWLEDGE and status is SUBMITTED', async () => {
      mockRequireAuth.mockReturnValue({
        user: { userId: 'u-adm', role: 'ADMIN', email: 'admin@test.com' },
        error: null,
      });
      mockPrismaGrievanceFindUnique.mockResolvedValue({
        id: 'grv-1',
        ticketNumber: 'MR-GRV-1',
        subject: 'Wait time',
        category: 'SERVICE',
        severity: 'MEDIUM',
        status: 'SUBMITTED',
        acknowledgedAt: null,
        acknowledgedBy: null,
        patient: { userId: 'u-pat', assignedManagerId: null },
        case: null,
      });
      mockPrismaGrievanceUpdate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'grv-1',
        ...data,
      }));

      const res = await grievancesPUT(
        makeJsonReq(
          'http://localhost/api/v1/compliance/grievances',
          'PUT',
          JSON.stringify({ id: 'grv-1', actionType: 'ACKNOWLEDGE', status: 'SUBMITTED' })
        )
      );
      expect(res.status).toBe(200);
      expect(mockPrismaGrievanceUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'UNDER_INVESTIGATION' }),
        })
      );
    });
  });

  describe('admin/revenue GET period validation & unsupported currency safety', () => {
    it('rejects unrecognized period with 400', async () => {
      mockRequireAuth.mockReturnValue({
        user: { userId: 'u-adm', role: 'ADMIN', email: 'admin@test.com' },
        error: null,
      });
      const res = await adminRevenueGET(new NextRequest('http://localhost/api/v1/admin/revenue?period=decade'));
      expect(res.status).toBe(400);
    });

    it('skips invoices with unsupported currency instead of returning 500', async () => {
      mockRequireAuth.mockReturnValue({
        user: { userId: 'u-adm', role: 'ADMIN', email: 'admin@test.com' },
        error: null,
      });
      mockPrismaInvoiceFindMany.mockResolvedValue([
        {
          id: 'inv-1',
          currency: 'ZZZ',
          invoiceType: 'TREATMENT',
          totalAmount: 100,
          paidAmount: 0,
          balanceDue: 100,
          commissionAmount: 10,
          hotelCommissionAmount: 0,
          facilitationFeeAmount: 0,
          hospitalId: 'h1',
          hospital: { id: 'h1', name: 'Apollo' },
        },
        {
          id: 'inv-2',
          currency: 'INR',
          invoiceType: 'TREATMENT',
          totalAmount: 1000,
          paidAmount: 500,
          balanceDue: 500,
          commissionAmount: 100,
          hotelCommissionAmount: 0,
          facilitationFeeAmount: 0,
          hospitalId: 'h1',
          hospital: { id: 'h1', name: 'Apollo' },
        },
      ]);
      mockPrismaCaseCount.mockResolvedValue(2);
      mockPrismaInvoiceGroupBy.mockResolvedValue([{ status: 'ISSUED', _count: 2 }]);

      const res = await adminRevenueGET(new NextRequest('http://localhost/api/v1/admin/revenue?period=month'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data.summary.totalBilled).toBe(1000);
      expect(json.data.skippedInvoiceCount).toBe(1);
      expect(json.data.skippedCurrencies).toEqual(['ZZZ']);
    });
  });

  describe('admin/email-templates POST body limit & P2002 mapping', () => {
    it('rejects body exceeding 100_000 chars with 400', async () => {
      mockRequireAuth.mockReturnValue({
        user: { userId: 'u-adm', role: 'ADMIN', email: 'admin@test.com' },
        error: null,
      });
      const res = await emailTemplatesPOST(
        makeJsonReq(
          'http://localhost/api/v1/admin/email-templates',
          'POST',
          JSON.stringify({ name: 'big', subject: 'Hi', body: 'x'.repeat(100_001) })
        )
      );
      expect(res.status).toBe(400);
    });

    it('maps Prisma P2002 race condition to 409', async () => {
      mockRequireAuth.mockReturnValue({
        user: { userId: 'u-adm', role: 'ADMIN', email: 'admin@test.com' },
        error: null,
      });
      mockPrismaEmailTemplateFindUnique.mockResolvedValue(null);
      mockPrismaEmailTemplateCreate.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }));

      const res = await emailTemplatesPOST(
        makeJsonReq(
          'http://localhost/api/v1/admin/email-templates',
          'POST',
          JSON.stringify({ name: 'dup-tpl', subject: 'Hi', body: '<p>Hello</p>' })
        )
      );
      expect(res.status).toBe(409);
    });
  });

  describe('patient/messages POST verifies receiver is active', () => {
    it('rejects sending a message to an inactive coordinator', async () => {
      mockRequireAuth.mockReturnValue({
        user: { userId: 'u-pat', role: 'PATIENT', email: 'p@test.com' },
        error: null,
      });
      mockPrismaPatientFindFirst.mockResolvedValue({
        id: 'p1',
        assignedManagerId: 'mgr-inactive',
      });
      mockPrismaUserFindUnique.mockResolvedValue({
        id: 'mgr-inactive',
        isActive: false,
      });

      const res = await patientMessagesPOST(
        makeJsonReq(
          'http://localhost/api/v1/patient/messages',
          'POST',
          JSON.stringify({ message: 'Hello?' })
        )
      );
      expect(res.status).toBe(400);
      expect(mockPrismaMessageCreate).not.toHaveBeenCalled();
    });
  });
});
