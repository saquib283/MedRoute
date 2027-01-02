jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    followUp: { findMany: jest.fn(), update: jest.fn() },
    case: { findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    notification: { createMany: jest.fn() },
  },
}));

jest.mock('@/lib/api/audit-logger', () => ({
  AUDIT_ACTIONS: { DISPATCH_REMINDERS: 'DISPATCH_REMINDERS' },
  createAuditLog: jest.fn().mockResolvedValue(undefined),
}));

import prisma from '@/lib/prisma';
import {
  buildReminderWhatsAppUrl,
  collectDueFollowUpReminders,
  dispatchDueFollowUpReminders,
} from '../follow-up-reminders.service';

const mockPrisma = prisma as unknown as {
  followUp: { findMany: jest.Mock; update: jest.Mock };
  case: { findMany: jest.Mock; findUnique: jest.Mock; update: jest.Mock };
  notification: { createMany: jest.Mock };
};

describe('follow-up-reminders.service', () => {
  const fixedNow = new Date('2027-01-10T10:00:00.000Z');

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('builds localized WhatsApp reminder deep-links for EN, UZ, and RU', () => {
    const uzUrl = buildReminderWhatsAppUrl({
      phone: '+998 90 123 45 67',
      patientName: 'Aziz',
      title: 'Day-7 Check-In',
      dueAtIso: '2027-01-12T00:00:00.000Z',
      locale: 'uz',
    });
    expect(uzUrl).toContain('https://wa.me/998901234567?text=');
    expect(decodeURIComponent(uzUrl!)).toContain('Assalomu alaykum, Aziz!');

    const ruUrl = buildReminderWhatsAppUrl({
      phone: '+998901234567',
      patientName: 'Ирина',
      title: 'День 7',
      dueAtIso: '2027-01-12T00:00:00.000Z',
      locale: 'ru',
    });
    expect(decodeURIComponent(ruUrl!)).toContain('Здравствуйте, Ирина!');

    expect(
      buildReminderWhatsAppUrl({
        phone: '123',
        patientName: 'Short',
        title: 'Test',
        dueAtIso: '2027-01-12T00:00:00.000Z',
      })
    ).toBeNull();
  });

  it('buckets overdue FollowUp records and due-today milestones accurately', async () => {
    mockPrisma.followUp.findMany.mockResolvedValue([
      {
        id: 'fu-1',
        caseId: 'case-1',
        followUpType: 'VIDEO_CALL',
        status: 'SCHEDULED',
        scheduledAt: new Date('2027-01-08T09:00:00.000Z'),
        reminderSentAt: null,
        reminderCount: 0,
        case: {
          managerId: 'mgr-1',
          manager: { fullName: 'Priya' },
          patient: {
            id: 'pat-1',
            userId: 'usr-1',
            assignedManagerId: 'mgr-1',
            user: { fullName: 'Aziz K.', phone: '+998901234567', preferredLocale: 'uz' },
          },
        },
      },
    ]);

    mockPrisma.case.findMany.mockResolvedValue([
      {
        id: 'case-2',
        managerId: 'mgr-1',
        manager: { fullName: 'Priya' },
        postReturnFollowUps: [
          {
            milestone: 'DAY_7',
            dueAt: '2027-01-10T12:00:00.000Z',
            status: 'PENDING',
          },
          {
            milestone: 'DAY_30',
            dueAt: '2027-02-10T12:00:00.000Z',
            status: 'PENDING',
          },
        ],
        patient: {
          id: 'pat-2',
          userId: 'usr-2',
          assignedManagerId: 'mgr-1',
          user: { fullName: 'Nargiza M.', phone: '+998901112233', preferredLocale: 'ru' },
        },
      },
    ]);

    const res = await collectDueFollowUpReminders({
      userId: 'mgr-1',
      role: 'MANAGER',
      windowDays: 7,
      now: fixedNow,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.summary).toEqual({
      overdue: 1,
      dueToday: 1,
      upcoming: 0,
      total: 2,
    });
    expect(res.data.outboundChannels.email).toBe('QUEUED_NO_PROVIDER');
    expect(res.data.outboundChannels.whatsapp).toBe('MANUAL_DEEP_LINK');
  });

  it('skips reminders already sent inside the 24-hour cooldown window', async () => {
    mockPrisma.followUp.findMany.mockResolvedValue([
      {
        id: 'fu-recent',
        caseId: 'case-1',
        followUpType: 'PHONE_CALL',
        status: 'SCHEDULED',
        scheduledAt: new Date('2027-01-09T09:00:00.000Z'),
        reminderSentAt: new Date('2027-01-10T06:00:00.000Z'),
        reminderCount: 1,
        case: {
          managerId: 'mgr-1',
          manager: { fullName: 'Priya' },
          patient: {
            id: 'pat-1',
            userId: 'usr-1',
            assignedManagerId: 'mgr-1',
            user: { fullName: 'Aziz K.', phone: '+998901234567', preferredLocale: 'en' },
          },
        },
      },
    ]);
    mockPrisma.case.findMany.mockResolvedValue([]);

    const result = await dispatchDueFollowUpReminders({
      actorId: 'admin-1',
      windowDays: 2,
      now: fixedNow,
    });

    expect(result.dispatchedCount).toBe(0);
    expect(result.skippedRecentlySent).toBe(1);
    expect(mockPrisma.notification.createMany).not.toHaveBeenCalled();
  });
});
