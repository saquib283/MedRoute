const mockAuditLogs: Array<Record<string, unknown>> = [];

const mockTx = {
  auditLog: {
    findFirst: jest.fn(async (args?: { orderBy?: { createdAt?: 'asc' | 'desc' } }) => {
      if (mockAuditLogs.length === 0) return null;
      const sorted = [...mockAuditLogs].sort((a, b) => {
        const at = new Date(a.createdAt as string | Date).getTime();
        const bt = new Date(b.createdAt as string | Date).getTime();
        return args?.orderBy?.createdAt === 'desc' ? bt - at : at - bt;
      });
      return sorted[0] ?? null;
    }),
    create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const record = {
        ...data,
        id: (data.id as string) || `audit-${mockAuditLogs.length + 1}`,
        createdAt: data.createdAt ?? new Date(Date.now() + mockAuditLogs.length * 100),
      };
      mockAuditLogs.push(record);
      return record;
    }),
    findMany: jest.fn(async (args?: { orderBy?: { createdAt?: 'asc' | 'desc' } }) => {
      return [...mockAuditLogs].sort((a, b) => {
        const at = new Date(a.createdAt as string | Date).getTime();
        const bt = new Date(b.createdAt as string | Date).getTime();
        return args?.orderBy?.createdAt === 'desc' ? bt - at : at - bt;
      });
    }),
  },
  patient: {
    findUnique: jest.fn(),
  },
  invoice: {
    findUnique: jest.fn(),
    update: jest.fn(),
    findMany: jest.fn(),
  },
  payment: {
    create: jest.fn(),
  },
  case: {
    update: jest.fn(),
  },
  legalConsent: {
    create: jest.fn(),
  },
  partnerSettlement: {
    updateMany: jest.fn(),
  },
};

const mockPrisma = {
  ...mockTx,
  $transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
};

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: mockPrisma,
  prisma: mockPrisma,
}));

import { NextRequest } from 'next/server';
import { computeSha256 } from '@/lib/legal/crypto-proof';
import { createChainedAuditLog, verifyAuditChainIntegrity } from '@/lib/legal/audit-chain';
import { canAccessRoute, PUBLIC_ROUTES, ROUTE_ROLES } from '@/lib/auth/rbac';
import { canUserAccessPatientDocument } from '@/lib/services/document-storage.service';
import { POST as patientBillingPost } from '@/app/api/v1/patient/billing/route';
import { POST as thotaPost } from '@/app/api/v1/compliance/thota/route';

function makeAuthRequest(
  url: string,
  method: string,
  auth: { userId: string; role: string; email: string; hospitalId?: string },
  body: unknown
): NextRequest {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-user-id': auth.userId,
    'x-user-role': auth.role,
    'x-user-email': auth.email,
  };
  if (auth.hospitalId) {
    headers['x-user-hospital-id'] = auth.hospitalId;
  }
  return new NextRequest(url, {
    method,
    headers,
    body: JSON.stringify(body),
  });
}

describe('P0/P1 security, compliance, and audit chain regressions', () => {
  beforeEach(() => {
    mockAuditLogs.length = 0;
    jest.clearAllMocks();
  });

  describe('computeSha256 canonical nested hashing', () => {
    it('produces identical digests for nested objects with differing key orders', () => {
      const a = {
        consentType: 'HIPAA_AUTHORIZATION',
        metadata: { nestedB: 2, nestedA: 'alpha' },
        items: [{ z: true, a: 10 }],
      };
      const b = {
        items: [{ a: 10, z: true }],
        metadata: { nestedA: 'alpha', nestedB: 2 },
        consentType: 'HIPAA_AUTHORIZATION',
      };

      expect(computeSha256(a)).toBe(computeSha256(b));
    });

    it('changes digest when nested values change', () => {
      const a = { metadata: { nestedA: 'alpha', nestedB: 2 } };
      const b = { metadata: { nestedA: 'beta', nestedB: 2 } };

      expect(computeSha256(a)).not.toBe(computeSha256(b));
    });
  });

  describe('createChainedAuditLog & verifyAuditChainIntegrity', () => {
    it('maintains valid hash links across chained entries and detects tampered hashes or broken previousHash', async () => {
      await createChainedAuditLog({
        actorId: 'admin-1',
        action: 'INVOICE_CREATE',
        entityType: 'Invoice',
        entityId: 'inv-1',
        newValue: { totalAmount: 5000 },
      });
      await createChainedAuditLog({
        actorId: 'admin-1',
        action: 'PAYMENT_CAPTURE',
        entityType: 'Payment',
        entityId: 'pay-1',
        newValue: { amount: 2500 },
      });

      expect(mockAuditLogs).toHaveLength(2);
      expect(mockAuditLogs[1].previousHash).toBe(mockAuditLogs[0].hash);

      const validReport = await verifyAuditChainIntegrity();
      expect(validReport.isValid).toBe(true);
      expect(validReport.totalChecked).toBe(2);
      expect(validReport.unbrokenCount).toBe(2);
      expect(validReport.tamperedCount).toBe(0);

      // Tampering scenario 1: stripped previousHash on non-genesis record
      const savedPrevHash = mockAuditLogs[1].previousHash;
      mockAuditLogs[1].previousHash = null;
      const brokenLinkReport = await verifyAuditChainIntegrity();
      expect(brokenLinkReport.isValid).toBe(false);
      expect(brokenLinkReport.tamperedCount).toBeGreaterThanOrEqual(1);

      // Tampering scenario 2: payload / hash mismatch
      mockAuditLogs[1].previousHash = savedPrevHash;
      mockAuditLogs[1].newValue = { amount: 999999 };
      const mutatedPayloadReport = await verifyAuditChainIntegrity();
      expect(mutatedPayloadReport.isValid).toBe(false);
      expect(mutatedPayloadReport.tamperedCount).toBeGreaterThanOrEqual(1);
    });
  });

  describe('RBAC permissions and Hospital document access', () => {
    it('preserves doctor portal role and enforces hospital, finance, compliance, and public route rules', () => {
      expect(ROUTE_ROLES['/doctor']).toEqual(['DOCTOR']);
      expect(PUBLIC_ROUTES.some((route) => route.includes('/api/v1/auth/login/otp'))).toBe(false);

      expect(canAccessRoute('HOSPITAL', '/hospital/cases')).toBe(true);
      expect(canAccessRoute('HOSPITAL', '/notifications')).toBe(true);
      expect(canAccessRoute('HOSPITAL', '/doctor/dashboard')).toBe(false);
      expect(canAccessRoute('HOSPITAL', '/admin/dashboard')).toBe(false);
      expect(canAccessRoute('HOSPITAL', '/leads')).toBe(false);
      expect(canAccessRoute('HOSPITAL', '/legal/consents')).toBe(false);

      expect(canAccessRoute('DOCTOR', '/finance')).toBe(false);
      expect(canAccessRoute('MANAGER', '/finance')).toBe(true);
      expect(canAccessRoute('PATIENT', '/leads')).toBe(false);
    });

    it('allows HOSPITAL users to read documents only for linked hospitals', () => {
      const ctx = {
        patientUserId: 'user-patient-1',
        assignedManagerId: 'user-manager-1',
        caseManagerIds: ['user-manager-1'],
        doctorUserIds: ['user-doc-1'],
        caseHospitalIds: ['hosp-linked'],
      };

      expect(
        canUserAccessPatientDocument(
          { userId: 'u-h1', role: 'HOSPITAL', email: 'h1@test.local', hospitalId: 'hosp-linked' },
          ctx
        )
      ).toBe(true);

      expect(
        canUserAccessPatientDocument(
          { userId: 'u-h2', role: 'HOSPITAL', email: 'h2@test.local', hospitalId: 'hosp-other' },
          ctx
        )
      ).toBe(false);

      expect(
        canUserAccessPatientDocument(
          { userId: 'u-h3', role: 'HOSPITAL', email: 'h3@test.local' },
          ctx
        )
      ).toBe(false);
    });
  });

  describe('POST /api/v1/patient/billing IDOR & validation guards', () => {
    it('rejects non-PATIENT callers with 403', async () => {
      const req = makeAuthRequest(
        'http://localhost/api/v1/patient/billing',
        'POST',
        { userId: 'mgr-1', role: 'MANAGER', email: 'mgr@test.local' },
        { invoiceId: 'inv-1', amount: 100 }
      );
      const res = await patientBillingPost(req);
      expect(res.status).toBe(403);
    });

    it('rejects cross-patient invoice payment attempts with 403', async () => {
      mockPrisma.patient.findUnique.mockResolvedValueOnce({ id: 'patient-1', userId: 'u-pat-1' });
      mockPrisma.invoice.findUnique.mockResolvedValueOnce({
        id: 'inv-other',
        status: 'SENT',
        totalAmount: 1000,
        paidAmount: 0,
        balanceDue: 1000,
        currency: 'USD',
        caseId: 'case-other',
        case: { id: 'case-other', patientId: 'patient-2', hospitalQuotes: [] },
      });

      const req = makeAuthRequest(
        'http://localhost/api/v1/patient/billing',
        'POST',
        { userId: 'u-pat-1', role: 'PATIENT', email: 'p1@test.local' },
        { invoiceId: 'inv-other', amount: 250 }
      );
      const res = await patientBillingPost(req);
      expect(res.status).toBe(403);
    });

    it('rejects non-positive and overpaid amounts with 400', async () => {
      mockPrisma.patient.findUnique.mockResolvedValue({ id: 'patient-1', userId: 'u-pat-1' });
      mockPrisma.invoice.findUnique.mockResolvedValue({
        id: 'inv-1',
        status: 'PARTIALLY_PAID',
        totalAmount: 1000,
        paidAmount: 400,
        balanceDue: 600,
        currency: 'USD',
        caseId: 'case-1',
        case: { id: 'case-1', patientId: 'patient-1', hospitalQuotes: [] },
      });

      const zeroRes = await patientBillingPost(
        makeAuthRequest(
          'http://localhost/api/v1/patient/billing',
          'POST',
          { userId: 'u-pat-1', role: 'PATIENT', email: 'p1@test.local' },
          { invoiceId: 'inv-1', amount: 0 }
        )
      );
      expect(zeroRes.status).toBe(400);

      const overpayRes = await patientBillingPost(
        makeAuthRequest(
          'http://localhost/api/v1/patient/billing',
          'POST',
          { userId: 'u-pat-1', role: 'PATIENT', email: 'p1@test.local' },
          { invoiceId: 'inv-1', amount: 650 }
        )
      );
      expect(overpayRes.status).toBe(400);
    });
  });

  describe('POST /api/v1/compliance/thota role enforcement', () => {
    it('rejects PATIENT and HOSPITAL callers with 403', async () => {
      const patRes = await thotaPost(
        makeAuthRequest(
          'http://localhost/api/v1/compliance/thota',
          'POST',
          { userId: 'u-pat-1', role: 'PATIENT', email: 'p1@test.local' },
          { caseId: 'case-1', donorName: 'Donor A' }
        )
      );
      expect(patRes.status).toBe(403);

      const hospRes = await thotaPost(
        makeAuthRequest(
          'http://localhost/api/v1/compliance/thota',
          'POST',
          { userId: 'u-h1', role: 'HOSPITAL', email: 'h1@test.local', hospitalId: 'hosp-1' },
          { caseId: 'case-1', donorName: 'Donor A' }
        )
      );
      expect(hospRes.status).toBe(403);
    });
  });
});
