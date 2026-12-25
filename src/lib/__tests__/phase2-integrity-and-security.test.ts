import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';

const mockAuditLogFindMany = jest.fn();
const mockAuditLogFindFirst = jest.fn();
const mockAuditLogCreate = jest.fn();
const mockQueryRaw = jest.fn();
const mockExecuteRaw = jest.fn();
const mockRefreshTokenFindUnique = jest.fn();
const mockRefreshTokenUpdateMany = jest.fn();
const mockRefreshTokenCreate = jest.fn();
const mockUserFindUnique = jest.fn();
const mockUserCreate = jest.fn();
const mockUserUpdate = jest.fn();
const mockHospitalFindUnique = jest.fn();
const mockHospitalFindMany = jest.fn();
const mockHospitalAggregate = jest.fn();
const mockHospitalCount = jest.fn();
const mockHotelFindUnique = jest.fn();
const mockPatientFindUnique = jest.fn();
const mockPatientFindFirst = jest.fn();
const mockPatientFindMany = jest.fn();
const mockPatientCount = jest.fn();
const mockPatientGroupBy = jest.fn();
const mockCaseFindMany = jest.fn();
const mockCaseFindUnique = jest.fn();
const mockCaseCount = jest.fn();
const mockCaseUpdate = jest.fn();
const mockMessageFindMany = jest.fn();
const mockMessageUpdateMany = jest.fn();
const mockMessageGroupBy = jest.fn();
const mockMessageCount = jest.fn();
const mockMessageFindFirst = jest.fn();
const mockNotificationFindMany = jest.fn();
const mockPaymentClaimFindUnique = jest.fn();
const mockPaymentClaimFindFirst = jest.fn();
const mockPaymentClaimUpdateMany = jest.fn();
const mockPaymentClaimCreate = jest.fn();
const mockPaymentFindFirst = jest.fn();
const mockInvoiceFindUnique = jest.fn();
const mockInvoiceFindMany = jest.fn();
const mockMedicalBillFindUnique = jest.fn();
const mockMedicalBillFindMany = jest.fn();
const mockMedicalBillUpdateMany = jest.fn();
const mockNotificationCreate = jest.fn();
const mockSystemConfigFindUnique = jest.fn();
const mockExchangeRateFindMany = jest.fn();
const mockUserCount = jest.fn();
const mockUserFindMany = jest.fn();
const mockDoctorCount = jest.fn();
const mockDoctorFindUnique = jest.fn();
const mockDoctorFindMany = jest.fn();
const mockAppointmentCount = jest.fn();
const mockAppointmentGroupBy = jest.fn();
const mockEmailCampaignCount = jest.fn();
const mockEmailTemplateCount = jest.fn();
const mockCommissionOverrideFindMany = jest.fn();
const mockHotelBookingFindMany = jest.fn();
const mockLeadFindMany = jest.fn();
const mockReferralPartnerFindMany = jest.fn();
const mockDischargeSummaryCreate = jest.fn();
const mockTransplantFindUnique = jest.fn();
const mockDocumentCount = jest.fn();
const mockMedicalBillCount = jest.fn();
const mockInvoiceCount = jest.fn();
const mockCheckMaintenanceActive = jest.fn();

const mockTx = {
  $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
  $executeRaw: (...args: unknown[]) => mockExecuteRaw(...args),
  auditLog: {
    findFirst: (...args: unknown[]) => mockAuditLogFindFirst(...args),
    findMany: (...args: unknown[]) => mockAuditLogFindMany(...args),
    create: (...args: unknown[]) => mockAuditLogCreate(...args),
  },
  user: {
    findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
    create: (...args: unknown[]) => mockUserCreate(...args),
    update: (...args: unknown[]) => mockUserUpdate(...args),
  },
  refreshToken: {
    updateMany: (...args: unknown[]) => mockRefreshTokenUpdateMany(...args),
  },
  paymentClaim: {
    findUnique: (...args: unknown[]) => mockPaymentClaimFindUnique(...args),
    findFirst: (...args: unknown[]) => mockPaymentClaimFindFirst(...args),
    updateMany: (...args: unknown[]) => mockPaymentClaimUpdateMany(...args),
    create: (...args: unknown[]) => mockPaymentClaimCreate(...args),
  },
  payment: {
    findFirst: (...args: unknown[]) => mockPaymentFindFirst(...args),
  },
  medicalBill: {
    updateMany: (...args: unknown[]) => mockMedicalBillUpdateMany(...args),
    findUnique: (...args: unknown[]) => mockMedicalBillFindUnique(...args),
  },
};

const mockPrismaClient = {
  ...mockTx,
  refreshToken: {
    findUnique: (...args: unknown[]) => mockRefreshTokenFindUnique(...args),
    updateMany: (...args: unknown[]) => mockRefreshTokenUpdateMany(...args),
    create: (...args: unknown[]) => mockRefreshTokenCreate(...args),
  },
  user: {
    findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
    findMany: (...args: unknown[]) => mockUserFindMany(...args),
    create: (...args: unknown[]) => mockUserCreate(...args),
    update: (...args: unknown[]) => mockUserUpdate(...args),
    count: (...args: unknown[]) => mockUserCount(...args),
  },
  hospital: {
    findUnique: (...args: unknown[]) => mockHospitalFindUnique(...args),
    findMany: (...args: unknown[]) => mockHospitalFindMany(...args),
    aggregate: (...args: unknown[]) => mockHospitalAggregate(...args),
    count: (...args: unknown[]) => mockHospitalCount(...args),
  },
  hotel: {
    findUnique: (...args: unknown[]) => mockHotelFindUnique(...args),
  },
  patient: {
    findUnique: (...args: unknown[]) => mockPatientFindUnique(...args),
    findFirst: (...args: unknown[]) => mockPatientFindFirst(...args),
    findMany: (...args: unknown[]) => mockPatientFindMany(...args),
    count: (...args: unknown[]) => mockPatientCount(...args),
    groupBy: (...args: unknown[]) => mockPatientGroupBy(...args),
  },
  case: {
    findMany: (...args: unknown[]) => mockCaseFindMany(...args),
    findUnique: (...args: unknown[]) => mockCaseFindUnique(...args),
    count: (...args: unknown[]) => mockCaseCount(...args),
    update: (...args: unknown[]) => mockCaseUpdate(...args),
  },
  message: {
    findMany: (...args: unknown[]) => mockMessageFindMany(...args),
    updateMany: (...args: unknown[]) => mockMessageUpdateMany(...args),
    groupBy: (...args: unknown[]) => mockMessageGroupBy(...args),
    count: (...args: unknown[]) => mockMessageCount(...args),
    findFirst: (...args: unknown[]) => mockMessageFindFirst(...args),
  },
  notification: {
    findMany: (...args: unknown[]) => mockNotificationFindMany(...args),
    create: (...args: unknown[]) => mockNotificationCreate(...args),
  },
  paymentClaim: {
    findUnique: (...args: unknown[]) => mockPaymentClaimFindUnique(...args),
    findFirst: (...args: unknown[]) => mockPaymentClaimFindFirst(...args),
    updateMany: (...args: unknown[]) => mockPaymentClaimUpdateMany(...args),
    create: (...args: unknown[]) => mockPaymentClaimCreate(...args),
  },
  invoice: {
    findUnique: (...args: unknown[]) => mockInvoiceFindUnique(...args),
    findMany: (...args: unknown[]) => mockInvoiceFindMany(...args),
    count: (...args: unknown[]) => mockInvoiceCount(...args),
  },
  medicalBill: {
    findUnique: (...args: unknown[]) => mockMedicalBillFindUnique(...args),
    findMany: (...args: unknown[]) => mockMedicalBillFindMany(...args),
    updateMany: (...args: unknown[]) => mockMedicalBillUpdateMany(...args),
    count: (...args: unknown[]) => mockMedicalBillCount(...args),
  },
  systemConfig: {
    findUnique: (...args: unknown[]) => mockSystemConfigFindUnique(...args),
  },
  exchangeRate: {
    findMany: (...args: unknown[]) => mockExchangeRateFindMany(...args),
  },
  doctor: {
    findUnique: (...args: unknown[]) => mockDoctorFindUnique(...args),
    findMany: (...args: unknown[]) => mockDoctorFindMany(...args),
    count: (...args: unknown[]) => mockDoctorCount(...args),
  },
  appointment: {
    count: (...args: unknown[]) => mockAppointmentCount(...args),
    groupBy: (...args: unknown[]) => mockAppointmentGroupBy(...args),
  },
  emailCampaign: { count: (...args: unknown[]) => mockEmailCampaignCount(...args) },
  emailTemplate: { count: (...args: unknown[]) => mockEmailTemplateCount(...args) },
  commissionOverride: { findMany: (...args: unknown[]) => mockCommissionOverrideFindMany(...args) },
  hotelBooking: { findMany: (...args: unknown[]) => mockHotelBookingFindMany(...args) },
  lead: { findMany: (...args: unknown[]) => mockLeadFindMany(...args) },
  referralPartner: { findMany: (...args: unknown[]) => mockReferralPartnerFindMany(...args) },
  dischargeSummary: { create: (...args: unknown[]) => mockDischargeSummaryCreate(...args) },
  transplantCompliance: { findUnique: (...args: unknown[]) => mockTransplantFindUnique(...args) },
  document: { count: (...args: unknown[]) => mockDocumentCount(...args) },
  $transaction: (arg: Promise<unknown>[] | ((tx: typeof mockTx) => Promise<unknown>)) =>
    typeof arg === 'function' ? arg(mockTx) : Promise.all(arg),
};

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: mockPrismaClient,
  prisma: mockPrismaClient,
}));

jest.mock('@/lib/services/system-settings.service', () => ({
  checkMaintenanceActive: (...args: unknown[]) => mockCheckMaintenanceActive(...args),
}));

import {
  appendChainedAuditEntry,
  computeAuditEntryHash,
  verifyAuditChainIntegrity,
} from '@/lib/legal/audit-chain';
import { POST as postAuditVerify } from '@/app/api/v1/admin/compliance/audit-verify/route';
import { POST as postRefresh } from '@/app/api/v1/auth/refresh/route';
import { POST as postLogin } from '@/app/api/v1/auth/login/route';
import { POST as postForgotPassword } from '@/app/api/v1/auth/forgot-password/route';
import { POST as postResetPassword } from '@/app/api/v1/auth/reset-password/route';
import { PUT as putAdminUsers } from '@/app/api/v1/admin/users/route';
import { POST as postAdminResetPassword } from '@/app/api/v1/admin/users/reset-password/route';
import { PUT as putFinanceClaims } from '@/app/api/v1/finance/claims/route';
import { POST as postPatientBilling } from '@/app/api/v1/patient/billing/route';
import { POST as postPatientBillingPay } from '@/app/api/v1/patient/billing/pay/route';
import { GET as getManagerChat } from '@/app/api/v1/manager/chat/route';
import { GET as getPatientMessages } from '@/app/api/v1/patient/messages/route';
import { GET as getPrivacyExport } from '@/app/api/v1/patient/privacy/export/route';
import { GET as getPatientJourney } from '@/app/api/v1/patient/journey/route';
import { POST as postDoctorDischarge } from '@/app/api/v1/doctor/discharge/route';
import { computePlatformAnalytics } from '@/lib/services/analytics.service';
import { decryptStrict, encrypt, DecryptionTamperError } from '@/lib/auth/crypto';
import { signRefreshToken, verifyAccessToken, verifyRefreshToken } from '@/lib/auth/jwt';
import { hashPassword } from '@/lib/auth/password';
import { loginSchema, registerSchema, resetPasswordSchema } from '@/lib/validation/schemas';
import { derivePatientNextActions } from '@/lib/validation/lifecycle-schemas';

const GENESIS = '0000000000000000000000000000000000000000000000000000000000000000';

describe('Phase 2 Integrity, FX Accounting, Perf, DSAR, Crypto & Auth Hardening', () => {
  const prevEncryptionKey = process.env.ENCRYPTION_KEY;
  const prevAccessSecret = process.env.JWT_ACCESS_SECRET;
  const prevRefreshSecret = process.env.JWT_REFRESH_SECRET;
  const prevSim = process.env.ALLOW_SIMULATED_PAYMENTS;

  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '2222222222222222222222222222222222222222222222222222222222222222';
    process.env.JWT_ACCESS_SECRET = 'phase2-test-access-secret-1234567890';
    process.env.JWT_REFRESH_SECRET = 'phase2-test-refresh-secret-1234567890';
    delete process.env.ALLOW_SIMULATED_PAYMENTS;
  });

  afterAll(() => {
    if (prevEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = prevEncryptionKey;
    if (prevAccessSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = prevAccessSecret;
    if (prevRefreshSecret === undefined) delete process.env.JWT_REFRESH_SECRET;
    else process.env.JWT_REFRESH_SECRET = prevRefreshSecret;
    if (prevSim === undefined) delete process.env.ALLOW_SIMULATED_PAYMENTS;
    else process.env.ALLOW_SIMULATED_PAYMENTS = prevSim;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckMaintenanceActive.mockResolvedValue(false);
    mockAuditLogCreate.mockResolvedValue({ id: 'audit-1' });
    mockSystemConfigFindUnique.mockResolvedValue({ key: 'forexMarkupPercent', value: '10' });
    mockExchangeRateFindMany.mockResolvedValue([{ toCurrency: 'USD', rate: 0.012, markupPercent: 5 }]);
  });

  it('S3: appendChainedAuditEntry locks audit_chain_head FOR UPDATE and advances head atomically', async () => {
    const t0 = new Date('2026-12-25T10:00:00.000Z');
    mockQueryRaw.mockResolvedValueOnce([{ last_hash: 'abc123', last_created_at: t0 }]);
    mockExecuteRaw.mockResolvedValueOnce(1);

    await appendChainedAuditEntry(mockTx as never, {
      actorId: 'admin-1',
      action: 'TEST_ACTION',
      entityType: 'Case',
      entityId: 'case-1',
    });

    const lockSql = String((mockQueryRaw.mock.calls[0][0] as readonly string[]).join(' '));
    expect(lockSql).toContain('audit_chain_head');
    expect(lockSql).toContain('FOR UPDATE');
    expect(mockAuditLogCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ previousHash: 'abc123' }),
    });
    const updateSql = String((mockExecuteRaw.mock.calls[0][0] as readonly string[]).join(' '));
    expect(updateSql).toContain('UPDATE audit_chain_head');

    // Missing head row uses ON DUPLICATE KEY UPDATE (not INSERT IGNORE) to avoid InnoDB S->X deadlock
    mockQueryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ last_hash: GENESIS, last_created_at: null }]);
    mockExecuteRaw.mockResolvedValueOnce(1).mockResolvedValueOnce(1);
    mockAuditLogFindFirst.mockResolvedValueOnce(null);
    await appendChainedAuditEntry(mockTx as never, {
      actorId: 'admin-1',
      action: 'BOOTSTRAP_ACTION',
      entityType: 'Case',
      entityId: 'case-2',
    });
    const bootstrapSql = String((mockExecuteRaw.mock.calls[1][0] as readonly string[]).join(' '));
    expect(bootstrapSql).toContain('ON DUPLICATE KEY UPDATE');
    expect(bootstrapSql).not.toContain('INSERT IGNORE');
  });

  it('S3: verifyAuditChainIntegrity scans across cursor batches of 1000 and catches batch-2 tampering', async () => {
    const rows: Array<Record<string, unknown>> = [];
    let prevHash = GENESIS;
    const baseMs = new Date('2026-12-25T00:00:00.000Z').getTime();

    for (let i = 0; i < 1002; i++) {
      const id = `log-${String(i).padStart(4, '0')}`;
      const createdAt = new Date(baseMs + i);
      const hash = computeAuditEntryHash({
        id,
        actorId: 'admin-1',
        action: 'STEP',
        entityType: 'Case',
        entityId: `c-${i}`,
        timestamp: createdAt,
        oldValue: null,
        newValue: null,
        previousHash: prevHash,
      });
      rows.push({
        id,
        actorId: 'admin-1',
        action: 'STEP',
        entityType: 'Case',
        entityId: `c-${i}`,
        createdAt,
        oldValue: null,
        newValue: null,
        previousHash: prevHash,
        hash,
      });
      prevHash = hash;
    }

    // Tamper row 1001 in batch 2
    rows[1001].entityId = 'tampered';

    mockAuditLogFindMany
      .mockResolvedValueOnce(rows.slice(0, 1000))
      .mockResolvedValueOnce(rows.slice(1000));

    const result = await verifyAuditChainIntegrity();
    expect(mockAuditLogFindMany).toHaveBeenCalledTimes(2);
    expect(mockAuditLogFindMany.mock.calls[1][0].where).toEqual({
      OR: [
        { createdAt: { gt: rows[999].createdAt } },
        { createdAt: rows[999].createdAt, id: { gt: rows[999].id } },
      ],
    });
    expect(result.isValid).toBe(false);
    expect(result.totalChecked).toBe(1002);
    expect(result.unbrokenCount).toBe(1001);
    expect(result.tamperedCount).toBe(1);
    expect(result.tamperedLogs[0].id).toBe('log-1001');
  });

  it('S3: POST /api/v1/admin/compliance/audit-verify enforces in-flight guard, awaits audit log with IP, and rate-limits', async () => {
    let resolveFirst!: (val: unknown[]) => void;
    mockAuditLogFindMany.mockImplementationOnce(
      () => new Promise((resolve) => { resolveFirst = resolve; })
    );

    const req1 = new NextRequest('http://localhost/api/v1/admin/compliance/audit-verify', {
      method: 'POST',
      headers: {
        'x-user-id': 'admin-verify-1',
        'x-user-role': 'ADMIN',
        'x-user-email': 'a@test.local',
        'x-forwarded-for': '198.51.100.7',
      },
    });
    const req2 = new NextRequest('http://localhost/api/v1/admin/compliance/audit-verify', {
      method: 'POST',
      headers: {
        'x-user-id': 'admin-verify-1',
        'x-user-role': 'ADMIN',
        'x-user-email': 'a@test.local',
      },
    });

    const p1 = postAuditVerify(req1);
    const res2 = await postAuditVerify(req2);
    expect(res2.status).toBe(409);

    resolveFirst([]);
    const res1 = await p1;
    expect(res1.status).toBe(200);
    expect(mockAuditLogCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 'admin-verify-1',
        action: 'AUDIT_CHAIN_INTEGRITY_CHECK',
        ipAddress: '198.51.100.7',
      }),
    });

    mockAuditLogFindMany.mockResolvedValue([]);
    let lastStatus = 0;
    for (let i = 0; i < 4; i++) {
      const res = await postAuditVerify(
        new NextRequest('http://localhost/api/v1/admin/compliance/audit-verify', {
          method: 'POST',
          headers: {
            'x-user-id': 'admin-verify-1',
            'x-user-role': 'ADMIN',
            'x-user-email': 'a@test.local',
          },
        })
      );
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('S9: POST /api/v1/auth/refresh checks userId match and maintenance BEFORE revoking token', async () => {
    const token = await signRefreshToken({ userId: 'u-real', tokenId: 'rt-1' });

    mockRefreshTokenFindUnique.mockResolvedValueOnce({
      id: 'rt-1',
      userId: 'u-other',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: { id: 'u-other', role: 'PATIENT', isActive: true },
    });
    const mismatchRes = await postRefresh(
      new NextRequest('http://localhost/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: token }),
      })
    );
    expect(mismatchRes.status).toBe(401);
    expect(mockRefreshTokenUpdateMany).not.toHaveBeenCalled();

    mockRefreshTokenFindUnique.mockResolvedValueOnce({
      id: 'rt-1',
      userId: 'u-real',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: { id: 'u-real', role: 'PATIENT', isActive: true },
    });
    mockCheckMaintenanceActive.mockResolvedValueOnce(true);

    const maintRes = await postRefresh(
      new NextRequest('http://localhost/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: token }),
      })
    );
    expect(maintRes.status).toBe(503);
    expect(mockRefreshTokenUpdateMany).not.toHaveBeenCalled();
  });

  it('S10: analytics.service uses aggregate avgCommission and base FX rates without markup lookup', async () => {
    mockPatientGroupBy.mockResolvedValue([]);
    mockUserFindMany.mockResolvedValue([]);
    mockAppointmentGroupBy.mockResolvedValue([]);
    mockHospitalFindMany.mockResolvedValue([
      { id: 'h-1', name: 'Top Hosp', city: 'Delhi', commissionRate: 20, _count: { appointments: 10, doctors: 5 } },
    ]);
    mockHospitalAggregate.mockResolvedValue({ _avg: { commissionRate: 12.5 } });
    mockDoctorFindMany.mockResolvedValue([]);
    mockCaseCount.mockResolvedValue(0);
    mockCaseFindMany.mockResolvedValue([]);
    mockAppointmentCount.mockResolvedValue(0);
    mockUserCount.mockResolvedValue(0);
    mockPatientCount.mockResolvedValue(0);
    mockHospitalCount.mockResolvedValue(3);
    mockDoctorCount.mockResolvedValue(0);
    mockEmailCampaignCount.mockResolvedValue(0);
    mockEmailTemplateCount.mockResolvedValue(0);
    mockCommissionOverrideFindMany.mockResolvedValue([]);
    mockMedicalBillFindMany.mockResolvedValue([]);
    mockHotelBookingFindMany.mockResolvedValue([]);
    mockLeadFindMany.mockResolvedValue([]);
    mockReferralPartnerFindMany.mockResolvedValue([]);
    mockInvoiceFindMany.mockResolvedValue([]);

    const payload = await computePlatformAnalytics();
    expect(mockHospitalAggregate).toHaveBeenCalledWith({
      _avg: { commissionRate: true },
      where: { isActive: true },
    });
    expect(payload.revenueEstimates.avgCommissionRate).toBe(12.5);
    expect(mockSystemConfigFindUnique).not.toHaveBeenCalled();
  });

  it('S10: claims approval and patient claim submission block cross-bill/invoice reference collisions', async () => {
    mockPaymentClaimFindUnique.mockResolvedValueOnce({
      id: 'clm-1',
      status: 'PENDING_VERIFICATION',
      amount: 500,
      currency: 'USD',
      paymentMethod: 'INTERNATIONAL_WIRE',
      referenceNo: 'UTR-DUP-999',
      invoiceId: null,
      medicalBillId: 'bill-1',
      caseId: 'case-1',
      notes: null,
      case: { id: 'case-1', status: 'IN_TREATMENT', managerId: 'mgr-1' },
      patient: { id: 'pat-1', userId: 'pat-u-1', assignedManagerId: 'mgr-1' },
      invoice: null,
      medicalBill: {
        id: 'bill-1',
        caseId: 'case-1',
        billNumber: 'MB-1',
        title: 'Surgery',
        status: 'PENDING',
        totalAmount: 1000,
        paidAmount: 0,
        currency: 'USD',
        notes: null,
      },
    });
    // Simulate REPEATABLE READ locking current reads finding an APPROVED claim even if findFirst would miss it
    mockQueryRaw
      .mockResolvedValueOnce([{ id: 'clm-prev-approved', status: 'APPROVED' }])
      .mockResolvedValueOnce([]);
    mockPaymentClaimFindFirst.mockResolvedValueOnce(null);
    mockPaymentFindFirst.mockResolvedValueOnce(null);

    const claimDupRes = await putFinanceClaims(
      new NextRequest('http://localhost/api/v1/finance/claims', {
        method: 'PUT',
        headers: {
          'x-user-id': 'admin-1',
          'x-user-role': 'ADMIN',
          'x-user-email': 'a@test.local',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ id: 'clm-1', action: 'APPROVE' }),
      })
    );
    expect(claimDupRes.status).toBe(409);
    expect(mockPaymentClaimUpdateMany).not.toHaveBeenCalled();
    expect(mockMedicalBillUpdateMany).not.toHaveBeenCalled();
    const claimLockSqls = mockQueryRaw.mock.calls.map((c) => (c[0] as readonly string[]).join(' '));
    expect(claimLockSqls.some((s) => s.includes('payment_claims') && s.includes('FOR UPDATE'))).toBe(true);
    expect(claimLockSqls.some((s) => s.includes('payments') && s.includes('FOR UPDATE'))).toBe(true);

    // Patient billing/pay cross-invoice Payment collision via FOR UPDATE locking read
    mockPatientFindFirst.mockResolvedValueOnce({ id: 'pat-1' });
    mockMedicalBillFindUnique.mockResolvedValueOnce({
      id: 'bill-2',
      billNumber: 'MB-2',
      caseId: 'case-2',
      patientId: 'pat-1',
      status: 'PENDING',
      totalAmount: 1000,
      paidAmount: 0,
      currency: 'USD',
      case: { id: 'case-2', status: 'IN_TREATMENT', managerId: 'mgr-1' },
      patient: { id: 'pat-1', assignedManagerId: 'mgr-1' },
    });
    mockQueryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'pay-existing' }]);

    const payCollisionRes = await postPatientBillingPay(
      new NextRequest('http://localhost/api/v1/patient/billing/pay', {
        method: 'POST',
        headers: {
          'x-user-id': 'pat-rate-1',
          'x-user-role': 'PATIENT',
          'x-user-email': 'p@test.local',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          billId: 'bill-2',
          amount: 100,
          paymentMethod: 'INTERNATIONAL_WIRE',
          referenceNo: 'UTR-ALREADY-PAID',
        }),
      })
    );
    expect(payCollisionRes.status).toBe(409);
    expect(mockPaymentClaimCreate).not.toHaveBeenCalled();

    // Patient billing invoice claim collision via FOR UPDATE locking read
    mockPatientFindUnique.mockResolvedValueOnce({ id: 'pat-1' });
    mockInvoiceFindUnique.mockResolvedValueOnce({
      id: 'inv-2',
      invoiceNumber: 'INV-2',
      caseId: 'case-2',
      status: 'SENT',
      totalAmount: 1000,
      paidAmount: 0,
      balanceDue: 1000,
      currency: 'USD',
      case: { id: 'case-2', status: 'IN_TREATMENT', patientId: 'pat-1', managerId: 'mgr-1', patient: { assignedManagerId: 'mgr-1' } },
    });
    mockQueryRaw
      .mockResolvedValueOnce([{ id: 'clm-other-approved', status: 'APPROVED' }])
      .mockResolvedValueOnce([]);

    const invCollisionRes = await postPatientBilling(
      new NextRequest('http://localhost/api/v1/patient/billing', {
        method: 'POST',
        headers: {
          'x-user-id': 'pat-rate-2',
          'x-user-role': 'PATIENT',
          'x-user-email': 'p@test.local',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          invoiceId: 'inv-2',
          amount: 100,
          paymentMethod: 'INTERNATIONAL_WIRE',
          referenceNo: 'UTR-ALREADY-APPROVED',
        }),
      })
    );
    expect(invCollisionRes.status).toBe(409);
    expect(mockPaymentClaimCreate).not.toHaveBeenCalled();
  });

  it('P1: manager/chat paginates threads by latest message in O(1) SQL queries; both chat endpoints use compound (createdAt, id) cursors', async () => {
    mockPatientCount.mockResolvedValueOnce(2);
    mockQueryRaw.mockResolvedValueOnce([
      {
        patient_user_id: 'pu-2',
        full_name: 'Two',
        email: 'two@test.local',
        last_message: 'Latest msg',
        last_message_time: new Date('2026-12-25T09:00:00.000Z'),
      },
      {
        patient_user_id: 'pu-1',
        full_name: 'One',
        email: 'one@test.local',
        last_message: null,
        last_message_time: null,
      },
    ]);
    mockMessageGroupBy.mockResolvedValueOnce([{ senderId: 'pu-2', _count: { _all: 3 } }]);

    const threadsRes = await getManagerChat(
      new NextRequest('http://localhost/api/v1/manager/chat?page=1&limit=10', {
        headers: { 'x-user-id': 'mgr-1', 'x-user-role': 'MANAGER', 'x-user-email': 'm@test.local' },
      })
    );
    expect(threadsRes.status).toBe(200);
    const threadsJson = await threadsRes.json();
    expect(threadsJson.threads[0]).toMatchObject({ patientUserId: 'pu-2', unreadCount: 3 });
    expect(threadsJson.threads[1]).toMatchObject({ patientUserId: 'pu-1', lastMessage: null, unreadCount: 0 });
    expect(mockPatientFindMany).not.toHaveBeenCalled();
    expect(mockMessageFindFirst).not.toHaveBeenCalled();
    expect(mockMessageCount).not.toHaveBeenCalled();
    const threadSql = String((mockQueryRaw.mock.calls[0][0] as readonly string[]).join(' '));
    expect(threadSql).toContain('ORDER BY');
    expect(threadSql).toContain('rm.created_at DESC');
    expect(threadSql).toContain('LIMIT');

    // Patient messages compound cursor pagination (handles identical createdAt timestamps)
    const sameTs = new Date('2026-12-25T02:00:00.000Z');
    mockPatientFindFirst.mockResolvedValueOnce({ id: 'pat-1', assignedManagerId: null });
    mockMessageFindMany.mockResolvedValueOnce([
      { id: 'm3', body: 'newest', createdAt: sameTs },
      { id: 'm2', body: 'middle', createdAt: sameTs },
      { id: 'm1', body: 'older', createdAt: sameTs },
    ]);
    mockMessageUpdateMany.mockResolvedValueOnce({ count: 0 });
    const msgRes = await getPatientMessages(
      new NextRequest('http://localhost/api/v1/patient/messages?limit=2', {
        headers: { 'x-user-id': 'pu-1', 'x-user-role': 'PATIENT', 'x-user-email': 'p@test.local' },
      })
    );
    expect(msgRes.status).toBe(200);
    const msgJson = await msgRes.json();
    expect(msgJson.data.messages.map((m: { id: string }) => m.id)).toEqual(['m2', 'm3']);
    expect(msgJson.data.pagination).toEqual({
      limit: 2,
      hasMore: true,
      nextCursor: sameTs.toISOString(),
      nextCursorId: 'm2',
    });

    mockPatientFindFirst.mockResolvedValueOnce({ id: 'pat-1', assignedManagerId: null });
    mockMessageFindMany.mockResolvedValueOnce([{ id: 'm1', body: 'older', createdAt: sameTs }]);
    mockMessageUpdateMany.mockResolvedValueOnce({ count: 0 });
    await getPatientMessages(
      new NextRequest(
        `http://localhost/api/v1/patient/messages?limit=2&before=${encodeURIComponent(sameTs.toISOString())}&beforeId=m2`,
        {
          headers: { 'x-user-id': 'pu-1', 'x-user-role': 'PATIENT', 'x-user-email': 'p@test.local' },
        }
      )
    );
    expect(mockMessageFindMany.mock.calls[1][0].where.AND[1]).toEqual({
      OR: [
        { createdAt: { lt: sameTs } },
        { createdAt: sameTs, id: { lt: 'm2' } },
      ],
    });
  });

  it('S13: privacy/export and journey use explicit projections, mask visaNumber, scrub markers, and set nosniff', async () => {
    const encryptedNote = encrypt('Patient recovery looks strong');
    const mockCase = {
      id: 'case-1',
      patientId: 'pat-1',
      hospitalId: 'h-1',
      primaryDoctorId: 'd-1',
      status: 'IN_TREATMENT',
      notes: encryptedNote,
      travelLogistics: { visaNumber: 'IND-MED-987654', attendants: [] },
      clinicalSteps: [],
      fitToFlyClearance: null,
      transplantCompliance: null,
      treatmentPlans: [],
      invoices: [
        {
          id: 'inv-1',
          notes: 'Package fee [idempotency:abc] [SIMULATED TEST]',
          payments: [{ id: 'pay-1', amount: 100, notes: 'Wire ref [SIMULATED_CARD]' }],
        },
      ],
      appointments: [],
      visaAssistances: [],
      transferBookings: [],
      dischargeSummaries: [],
      followUps: [],
      medicalBills: [{ id: 'mb-1', notes: 'Lab fee [idempotency:xyz] [SIMULATED]' }],
      hotelBookings: [],
      formCRegistrations: [
        { id: 'fc-1', passportNumber: encrypt('P99887766'), visaNumber: 'VISA-12345678' },
      ],
    };

    mockPatientFindUnique.mockResolvedValueOnce({
      id: 'pat-1',
      nationality: 'Oman',
      passportNo: encrypt('P99887766'),
      passportExpiry: null,
      dob: new Date('1990-01-01'),
      bloodGroup: 'O+',
      primaryLanguage: 'en',
      emergencyContact: null,
      user: { id: 'pu-exp-1', fullName: 'Patient One', email: 'p@test.local', phone: null, createdAt: new Date() },
      medicalProfile: null,
      cases: [mockCase],
      medicalBills: [{ id: 'mb-1', notes: 'Lab fee [idempotency:xyz] [SIMULATED]' }],
      hotelBookings: [],
      formCRegistrations: [
        { id: 'fc-1', passportNumber: encrypt('P99887766'), visaNumber: 'VISA-12345678' },
      ],
      transplantCompliances: [],
      documents: [],
      legalConsents: [],
      grievanceRecords: [],
    });
    mockMessageFindMany.mockResolvedValueOnce([]);
    mockNotificationFindMany.mockResolvedValueOnce([]);
    mockAuditLogFindMany.mockResolvedValueOnce([]);

    const expRes = await getPrivacyExport(
      new NextRequest('http://localhost/api/v1/patient/privacy/export', {
        headers: { 'x-user-id': 'pu-exp-1', 'x-user-role': 'PATIENT', 'x-user-email': 'p@test.local' },
      })
    );
    expect(expRes.status).toBe(200);
    expect(expRes.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const expText = await expRes.text();
    expect(expText).not.toContain('IND-MED-987654');
    expect(expText).not.toContain('VISA-12345678');
    expect(expText).not.toContain('[idempotency:');
    expect(expText).not.toContain('[SIMULATED');
    expect(expText).toContain('678');
    expect(mockPatientFindUnique.mock.calls[0][0].select.cases.select.treatmentPlans.where).toEqual({
      status: { not: 'DRAFT' },
    });
    expect(mockAuditLogCreate).toHaveBeenCalled();

    // Verify explicit select (not include) in journey
    mockPatientFindUnique.mockResolvedValueOnce({ id: 'pat-1' });
    mockCaseFindMany.mockResolvedValueOnce([mockCase]);
    const journeyRes = await getPatientJourney(
      new NextRequest('http://localhost/api/v1/patient/journey', {
        headers: { 'x-user-id': 'pu-exp-1', 'x-user-role': 'PATIENT', 'x-user-email': 'p@test.local' },
      })
    );
    expect(journeyRes.status).toBe(200);
    const journeyJson = await journeyRes.json();
    const caseSelect = mockCaseFindMany.mock.calls[0][0].select;
    expect(caseSelect.managerId).toBeUndefined();
    expect(caseSelect.escalationNote).toBeUndefined();
    expect(caseSelect.referralPartnerId).toBeUndefined();
    expect(caseSelect.appointments.select.googleCalendarEventId).toBeUndefined();
    expect(caseSelect.transferBookings.select.estimatedCost).toBeUndefined();
    expect(caseSelect.transferBookings.select.actualCost).toBeUndefined();
    expect(journeyJson.data.cases[0].travelLogistics.visaNumber).toBe('**********7654');
    expect(journeyJson.data.cases[0].invoices[0].notes).toBe('Package fee');
    expect(journeyJson.data.cases[0].invoices[0].payments[0].notes).toBe('Wire ref');
  });

  it('S14/S15/Auth: decryptStrict rejects plaintext, JWT enforces HS256, admin users & reset-password & login guards', async () => {
    expect(() => decryptStrict('PLAINTEXT_TOTP_SECRET')).toThrow(DecryptionTamperError);
    expect(() => decryptStrict('')).toThrow(DecryptionTamperError);
    const enc = encrypt('JBSWY3DPEHPK3PXP');
    expect(decryptStrict(enc)).toBe('JBSWY3DPEHPK3PXP');

    const hs384Token = await new SignJWT({ userId: 'u-1', role: 'ADMIN', email: 'a@test.local' })
      .setProtectedHeader({ alg: 'HS384' })
      .setIssuedAt()
      .setExpirationTime('15m')
      .setIssuer('Afzal Healthcare')
      .sign(new TextEncoder().encode(process.env.JWT_ACCESS_SECRET));
    await expect(verifyAccessToken(hs384Token)).rejects.toThrow();
    await expect(verifyRefreshToken(hs384Token)).rejects.toThrow();

    // Password max(128)
    const tooLong = 'Aa1!' + 'x'.repeat(130);
    expect(loginSchema.safeParse({ email: 'a@test.local', password: tooLong }).success).toBe(false);
    expect(
      registerSchema.safeParse({
        email: 'a@test.local',
        password: tooLong,
        fullName: 'Test User',
        nationality: 'Oman',
        dob: '1990-01-01',
      }).success
    ).toBe(false);
    expect(
      resetPasswordSchema.safeParse({ email: 'a@test.local', otp: '123456', newPassword: tooLong }).success
    ).toBe(false);

    // PUT /api/v1/admin/users does NOT revoke tokens on invalid hospitalId, DOES revoke on role change, logs nextUpdateData, maps P2002 -> 409
    mockUserFindUnique.mockResolvedValueOnce({
      id: 'u-hosp',
      email: 'h@test.local',
      role: 'HOSPITAL',
      hospitalId: 'h-1',
      hotelId: null,
      fullName: 'Hosp User',
      isActive: true,
    });
    mockHospitalFindUnique.mockResolvedValueOnce(null);
    const badHospRes = await putAdminUsers(
      new NextRequest('http://localhost/api/v1/admin/users', {
        method: 'PUT',
        headers: {
          'x-user-id': 'admin-1',
          'x-user-role': 'ADMIN',
          'x-user-email': 'a@test.local',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ id: 'u-hosp', isActive: false, hospitalId: 'missing-h' }),
      })
    );
    expect(badHospRes.status).toBe(404);
    expect(mockRefreshTokenUpdateMany).not.toHaveBeenCalled();

    mockUserFindUnique.mockResolvedValueOnce({
      id: 'u-hosp',
      email: 'h@test.local',
      role: 'HOSPITAL',
      hospitalId: 'h-1',
      hotelId: null,
      fullName: 'Hosp User',
      isActive: true,
    });
    mockUserUpdate.mockResolvedValueOnce({
      id: 'u-hosp',
      email: 'h@test.local',
      role: 'MANAGER',
      hospitalId: null,
      hotelId: null,
      fullName: 'Hosp User',
      isActive: true,
    });
    mockRefreshTokenUpdateMany.mockResolvedValueOnce({ count: 2 });
    const roleChangeRes = await putAdminUsers(
      new NextRequest('http://localhost/api/v1/admin/users', {
        method: 'PUT',
        headers: {
          'x-user-id': 'admin-1',
          'x-user-role': 'ADMIN',
          'x-user-email': 'a@test.local',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ id: 'u-hosp', role: 'MANAGER' }),
      })
    );
    expect(roleChangeRes.status).toBe(200);
    expect(mockRefreshTokenUpdateMany).toHaveBeenCalledTimes(1);
    expect(mockAuditLogCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        newValue: expect.objectContaining({ role: 'MANAGER', hospitalId: null, hotelId: null }),
      }),
    });

    mockUserFindUnique.mockResolvedValueOnce({
      id: 'u-dup',
      email: 'old@test.local',
      role: 'PATIENT',
      hospitalId: null,
      hotelId: null,
      fullName: 'Dup User',
      isActive: true,
    });
    mockUserUpdate.mockRejectedValueOnce({ code: 'P2002' });
    const dupEmailRes = await putAdminUsers(
      new NextRequest('http://localhost/api/v1/admin/users', {
        method: 'PUT',
        headers: {
          'x-user-id': 'admin-1',
          'x-user-role': 'ADMIN',
          'x-user-email': 'a@test.local',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ id: 'u-dup', email: 'taken@test.local' }),
      })
    );
    expect(dupEmailRes.status).toBe(409);

    // admin/users/reset-password guards
    const badJsonRes = await postAdminResetPassword(
      new NextRequest('http://localhost/api/v1/admin/users/reset-password', {
        method: 'POST',
        headers: {
          'x-user-id': 'admin-1',
          'x-user-role': 'ADMIN',
          'x-user-email': 'a@test.local',
          'content-type': 'application/json',
        },
        body: '{invalid',
      })
    );
    expect(badJsonRes.status).toBe(400);

    const nonStringIdRes = await postAdminResetPassword(
      new NextRequest('http://localhost/api/v1/admin/users/reset-password', {
        method: 'POST',
        headers: {
          'x-user-id': 'admin-1',
          'x-user-role': 'ADMIN',
          'x-user-email': 'a@test.local',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ userId: 12345 }),
      })
    );
    expect(nonStringIdRes.status).toBe(400);

    const selfResetRes = await postAdminResetPassword(
      new NextRequest('http://localhost/api/v1/admin/users/reset-password', {
        method: 'POST',
        headers: {
          'x-user-id': 'admin-1',
          'x-user-role': 'ADMIN',
          'x-user-email': 'a@test.local',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ userId: 'admin-1' }),
      })
    );
    expect(selfResetRes.status).toBe(403);

    mockUserFindUnique.mockResolvedValueOnce({ id: 'admin-2', role: 'ADMIN' });
    const otherAdminRes = await postAdminResetPassword(
      new NextRequest('http://localhost/api/v1/admin/users/reset-password', {
        method: 'POST',
        headers: {
          'x-user-id': 'admin-1',
          'x-user-role': 'ADMIN',
          'x-user-email': 'a@test.local',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ userId: 'admin-2' }),
      })
    );
    expect(otherAdminRes.status).toBe(403);

    // login: disabled account wrong password -> 401 (not 403 oracle), right password -> 403
    const realHash = await hashPassword('CorrectPass!123');
    mockUserFindUnique.mockResolvedValueOnce({
      id: 'u-disabled',
      email: 'disabled@test.local',
      passwordHash: realHash,
      isActive: false,
      role: 'PATIENT',
    });
    const wrongPassDisabled = await postLogin(
      new NextRequest('http://localhost/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
        body: JSON.stringify({ email: 'disabled@test.local', password: 'WrongPassword!1' }),
      })
    );
    expect(wrongPassDisabled.status).toBe(401);

    mockUserFindUnique.mockResolvedValueOnce({
      id: 'u-disabled',
      email: 'disabled@test.local',
      passwordHash: realHash,
      isActive: false,
      role: 'PATIENT',
    });
    const rightPassDisabled = await postLogin(
      new NextRequest('http://localhost/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
        body: JSON.stringify({ email: 'disabled@test.local', password: 'CorrectPass!123' }),
      })
    );
    expect(rightPassDisabled.status).toBe(403);
  });

  it('S16: forgot-password and reset-password enforce IP rate limits', async () => {
    mockUserFindUnique.mockResolvedValue(null);
    let lastForgotStatus = 0;
    for (let i = 0; i < 11; i++) {
      const res = await postForgotPassword(
        new NextRequest('http://localhost/api/v1/auth/forgot-password', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '192.0.2.55' },
          body: JSON.stringify({ email: `u${i}@test.local` }),
        })
      );
      lastForgotStatus = res.status;
    }
    expect(lastForgotStatus).toBe(429);

    let lastResetStatus = 0;
    for (let i = 0; i < 16; i++) {
      const res = await postResetPassword(
        new NextRequest('http://localhost/api/v1/auth/reset-password', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '192.0.2.56' },
          body: JSON.stringify({
            email: `u${i}@test.local`,
            otp: '123456',
            newPassword: 'ValidPassword!1',
          }),
        })
      );
      lastResetStatus = res.status;
    }
    expect(lastResetStatus).toBe(429);
  });

  it('Follow-ups: derivePatientNextActions hides $0 ACCEPT_TREATMENT_PLAN and doctor/discharge checks THOTA gate', async () => {
    const actionsZero = derivePatientNextActions({
      caseStatus: 'UNDER_REVIEW',
      documents: [
        { category: 'MEDICAL_REPORT', verificationStatus: 'VERIFIED' },
        { category: 'PASSPORT', verificationStatus: 'VERIFIED' },
      ],
      treatmentPlan: {
        diagnosis: 'CAD',
        procedureName: 'Consult',
        hospitalLosDays: 1,
        recoveryStayDays: 2,
        estimatedCostUsd: 0,
        currency: 'USD',
        publishedAt: '2026-12-01T00:00:00.000Z',
        consentAcceptedAt: null,
      },
      unpaidBillCount: 0,
    });
    expect(actionsZero.some((a) => a.key === 'ACCEPT_TREATMENT_PLAN')).toBe(false);

    mockDoctorFindUnique.mockResolvedValueOnce({ id: 'doc-1', isActive: true });
    mockCaseFindUnique.mockResolvedValueOnce({
      id: 'case-tx-dis',
      patientId: 'pat-1',
      status: 'IN_TREATMENT',
      primaryDoctorId: 'doc-1',
      notes: 'Kidney transplant surgery',
      fitToFlyClearance: null,
      primaryDoctor: { specialisation: { name: 'Nephrology' } },
      appointments: [{ id: 'apt-1' }],
    });
    mockDischargeSummaryCreate.mockResolvedValueOnce({
      id: 'ds-1',
      caseId: 'case-tx-dis',
      diagnosis: encrypt('Post-op'),
    });
    mockDocumentCount.mockResolvedValue(1);
    mockMedicalBillCount.mockResolvedValue(0);
    mockInvoiceCount.mockResolvedValue(0);
    mockTransplantFindUnique.mockResolvedValueOnce({ approvalStatus: 'COMMITTEE_SCHEDULED' });

    const disRes = await postDoctorDischarge(
      new NextRequest('http://localhost/api/v1/doctor/discharge', {
        method: 'POST',
        headers: {
          'x-user-id': 'doc-u-1',
          'x-user-role': 'DOCTOR',
          'x-user-email': 'd@test.local',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          caseId: 'case-tx-dis',
          admissionDate: '2026-12-20T00:00:00.000Z',
          dischargeDate: '2026-12-24T00:00:00.000Z',
          diagnosis: 'Post-op stable',
          conditionAtDischarge: 'STABLE',
        }),
      })
    );
    expect(disRes.status).toBe(201);
    expect(mockTransplantFindUnique).toHaveBeenCalledWith({
      where: { caseId: 'case-tx-dis' },
      select: { approvalStatus: true },
    });
    // Unapproved transplant case MUST stay blocked from advancing to POST_TREATMENT via evaluateCaseStatusTransition
    expect(mockCaseUpdate).not.toHaveBeenCalled();

    // Once THOTA NOC is approved, IN_TREATMENT -> POST_TREATMENT advances
    mockDoctorFindUnique.mockResolvedValueOnce({ id: 'doc-1', isActive: true });
    mockCaseFindUnique.mockResolvedValueOnce({
      id: 'case-tx-dis-ok',
      patientId: 'pat-1',
      status: 'IN_TREATMENT',
      primaryDoctorId: 'doc-1',
      notes: 'Kidney transplant surgery',
      fitToFlyClearance: null,
      primaryDoctor: { specialisation: { name: 'Nephrology' } },
      appointments: [{ id: 'apt-1' }],
    });
    mockDischargeSummaryCreate.mockResolvedValueOnce({
      id: 'ds-2',
      caseId: 'case-tx-dis-ok',
      diagnosis: encrypt('Post-op'),
    });
    mockTransplantFindUnique.mockResolvedValueOnce({ approvalStatus: 'APPROVED_NOC_ISSUED' });

    const disApprovedRes = await postDoctorDischarge(
      new NextRequest('http://localhost/api/v1/doctor/discharge', {
        method: 'POST',
        headers: {
          'x-user-id': 'doc-u-1',
          'x-user-role': 'DOCTOR',
          'x-user-email': 'd@test.local',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          caseId: 'case-tx-dis-ok',
          admissionDate: '2026-12-20T00:00:00.000Z',
          dischargeDate: '2026-12-24T00:00:00.000Z',
          diagnosis: 'Post-op stable',
          conditionAtDischarge: 'STABLE',
        }),
      })
    );
    expect(disApprovedRes.status).toBe(201);
    expect(mockCaseUpdate).toHaveBeenCalledWith({
      where: { id: 'case-tx-dis-ok' },
      data: { status: 'POST_TREATMENT' },
    });
  });
});
