/**
 * Afzal Healthcare — Dual Patient & Case Onboarding Service
 * Transactional patient account + profile + initial case creation with ePHI encryption.
 */

import type { UrgencyLevel, UserRole } from '@prisma/client';
import prisma from '@/lib/prisma';
import { encrypt } from '@/lib/auth/crypto';
import { hashPassword } from '@/lib/auth/password';
import { ERROR_CODES } from '@/lib/api/errors';
import { AUDIT_ACTIONS } from '@/lib/api/audit-logger';
import { appendChainedAuditEntry } from '@/lib/legal/audit-chain';
import {
  assertManagerCapacity,
  getSystemSettings,
} from '@/lib/services/system-settings.service';
import { buildStandardMvtPathwaySteps } from '@/lib/services/case-lifecycle.service';

export interface OnboardPatientInput {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  nationality: string;
  passportNo?: string;
  passportExpiry?: string | null;
  dob: string;
  primaryLanguage?: string;
  medicalCondition?: string;
  urgencyLevel?: UrgencyLevel;
  assignedManagerId?: string | null;
  initialCaseNotes?: string;
  inquiryRef?: string;
}

export interface OnboardPatientMeta {
  actorId?: string;
  ipAddress?: string;
}

async function findActiveManager(managerId: string) {
  const manager = await prisma.user.findUnique({
    where: { id: managerId, role: 'MANAGER', isActive: true },
    select: { id: true, fullName: true, role: true, isActive: true },
  });
  if (!manager || manager.role !== 'MANAGER' || !manager.isActive) {
    return null;
  }
  return manager;
}

function normalizePhoneDigits(value: string | null | undefined): string {
  if (!value) return '';
  return value.replace(/\D/g, '');
}

async function resolveLeastLoadedManagerId(): Promise<string | null> {
  const [settings, managers] = await Promise.all([
    getSystemSettings(),
    prisma.user.findMany({
      where: { role: 'MANAGER', isActive: true },
      select: {
        id: true,
        _count: {
          select: {
            managedCases: { where: { status: { not: 'CLOSED' } } },
            managedPatients: true,
          },
        },
      },
    }),
  ]);

  const eligible = managers.filter(
    (m) => (m._count?.managedPatients ?? 0) < settings.maxPatientsPerManager
  );

  if (eligible.length === 0) return null;

  const sorted = [...eligible].sort(
    (a, b) => (a._count?.managedCases ?? 0) - (b._count?.managedCases ?? 0)
  );
  return sorted[0].id;
}

/**
 * Atomically create a PATIENT User, Patient record (with AES-256-GCM encrypted passportNo),
 * PatientMedicalProfile, initial Case (INQUIRY_RECEIVED), and AuditLog entry.
 */
export async function onboardPatient(
  input: OnboardPatientInput,
  meta?: OnboardPatientMeta
) {
  const normalizedEmail = input.email.trim().toLowerCase();

  const existing = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });
  if (existing) {
    return {
      ok: false as const,
      code: ERROR_CODES.USER_ALREADY_EXISTS,
      message: 'Email already exists',
      status: 409,
    };
  }

  let resolvedManagerId: string | null = null;
  if (input.assignedManagerId === null) {
    resolvedManagerId = null;
  } else if (
    typeof input.assignedManagerId === 'string' &&
    input.assignedManagerId.trim() !== ''
  ) {
    const manager = await findActiveManager(input.assignedManagerId.trim());
    if (!manager) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Target manager not found or inactive',
        status: 400,
      };
    }
    const capCheck = await assertManagerCapacity(prisma, manager.id, 1);
    if (!capCheck.ok) {
      return capCheck;
    }
    resolvedManagerId = manager.id;
  } else {
    resolvedManagerId = await resolveLeastLoadedManagerId();
  }

  const passwordHash = await hashPassword(input.password);
  const trimmedPassport = input.passportNo?.trim() || '';
  const encryptedPassport = trimmedPassport.length > 0 ? encrypt(trimmedPassport) : '';
  const urgencyLevel: UrgencyLevel = input.urgencyLevel || 'ROUTINE';
  const dobDate = new Date(input.dob);
  const normalizedInquiryRef = input.inquiryRef?.trim() || '';

  return prisma.$transaction(async (tx) => {
    let matchedLead: {
      id: string;
      referenceNo: string;
      email: string | null;
      phone: string | null;
      whatsappNumber: string | null;
      status: string;
      assignedManagerId: string | null;
      convertedPatientId: string | null;
      convertedCaseId: string | null;
      firstRespondedAt: Date | null;
      referralPartnerId: string | null;
    } | null = null;

    if (normalizedInquiryRef && typeof tx.lead?.findUnique === 'function') {
      const candidate = await tx.lead.findUnique({
        where: { referenceNo: normalizedInquiryRef },
        select: {
          id: true,
          referenceNo: true,
          email: true,
          phone: true,
          whatsappNumber: true,
          status: true,
          assignedManagerId: true,
          convertedPatientId: true,
          convertedCaseId: true,
          firstRespondedAt: true,
          referralPartnerId: true,
        },
      });
      if (
        candidate &&
        candidate.status !== 'CONVERTED' &&
        candidate.status !== 'LOST' &&
        !candidate.convertedCaseId &&
        !candidate.convertedPatientId
      ) {
        const candidateEmail = candidate.email?.trim().toLowerCase() || '';
        const emailMatches = Boolean(candidateEmail && candidateEmail === normalizedEmail);
        const userPhoneDigits = normalizePhoneDigits(input.phone);
        const candidatePhones = [
          normalizePhoneDigits(candidate.phone),
          normalizePhoneDigits(candidate.whatsappNumber),
        ].filter((digits) => digits.length >= 7);
        const phoneMatches = Boolean(
          userPhoneDigits.length >= 7 && candidatePhones.includes(userPhoneDigits)
        );
        if (emailMatches || phoneMatches) {
          matchedLead = candidate;
        }
      }
    }

    let effectiveManagerId = resolvedManagerId;
    if (
      input.assignedManagerId === undefined &&
      matchedLead?.assignedManagerId &&
      matchedLead.assignedManagerId !== effectiveManagerId
    ) {
      let canUseLeadManager = true;
      if (typeof tx.user?.findUnique === 'function') {
        const leadMgr = await tx.user.findUnique({
          where: { id: matchedLead.assignedManagerId, role: 'MANAGER', isActive: true },
          select: { id: true, role: true, isActive: true },
        });
        canUseLeadManager = Boolean(leadMgr && leadMgr.role === 'MANAGER' && leadMgr.isActive);
      }
      if (canUseLeadManager) {
        try {
          const capCheck = await assertManagerCapacity(tx, matchedLead.assignedManagerId, 1);
          if (capCheck.ok) {
            effectiveManagerId = matchedLead.assignedManagerId;
          }
        } catch {
          effectiveManagerId = resolvedManagerId;
        }
      }
    }

    const user = await tx.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        fullName: input.fullName.trim(),
        phone: input.phone?.trim() || null,
        role: 'PATIENT',
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        phone: true,
        isActive: true,
        createdAt: true,
      },
    });

    const patient = await tx.patient.create({
      data: {
        userId: user.id,
        nationality: input.nationality.trim(),
        passportNo: encryptedPassport,
        ...(input.passportExpiry
          ? { passportExpiry: new Date(input.passportExpiry) }
          : {}),
        dob: dobDate,
        primaryLanguage: input.primaryLanguage?.trim() || null,
        medicalCondition: input.medicalCondition?.trim() || null,
        urgencyLevel,
        assignedManagerId: effectiveManagerId,
      },
    });

    const medicalProfile = await tx.patientMedicalProfile.create({
      data: {
        patientId: patient.id,
      },
    });

    const initialCase = await tx.case.create({
      data: {
        patientId: patient.id,
        managerId: effectiveManagerId,
        ...(matchedLead?.referralPartnerId
          ? { referralPartnerId: matchedLead.referralPartnerId }
          : {}),
        status: 'INQUIRY_RECEIVED',
        isUrgent: urgencyLevel === 'URGENT',
        notes:
          input.initialCaseNotes?.trim() ||
          input.medicalCondition?.trim() ||
          null,
      },
    });

    const initialSteps = buildStandardMvtPathwaySteps();
    await tx.clinicalStep.createMany({
      data: initialSteps.map((step) => ({
        caseId: initialCase.id,
        stageName: step.stageName,
        stageOrder: step.stageOrder,
        stepOrder: step.stepOrder,
        title: step.title,
        category: step.category,
        status: step.status,
        decisionBranch: step.decisionBranch ?? null,
        doctorNotes: step.doctorNotes ?? null,
        actionType: step.actionType ?? null,
        requiredRole: step.requiredRole ?? null,
        actionUrl: step.actionUrl ?? null,
      })),
    });

    await appendChainedAuditEntry(tx, {
      actorId: meta?.actorId || user.id,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'Patient',
      entityId: patient.id,
      newValue: {
        userId: user.id,
        email: user.email,
        assignedManagerId: effectiveManagerId,
        initialCaseId: initialCase.id,
      },
      ipAddress: meta?.ipAddress ?? null,
    });

    if (matchedLead && typeof tx.lead?.updateMany === 'function') {
      const linkedAt = new Date();
      const claimedLead = await tx.lead.updateMany({
        where: {
          id: matchedLead.id,
          status: { notIn: ['CONVERTED', 'LOST'] },
          convertedCaseId: null,
          convertedPatientId: null,
        },
        data: {
          status: 'CONVERTED',
          convertedPatientId: patient.id,
          convertedCaseId: initialCase.id,
          convertedAt: linkedAt,
          ...(!matchedLead.assignedManagerId && effectiveManagerId
            ? { assignedManagerId: effectiveManagerId }
            : {}),
        },
      });

      if (claimedLead.count === 1 && typeof tx.leadActivity?.create === 'function') {
        await tx.leadActivity.create({
          data: {
            leadId: matchedLead.id,
            actorId: meta?.actorId || user.id,
            activityType: 'CONVERSION',
            summary: `Self-registered via inquiry handoff (Patient & Case #${initialCase.id.slice(0, 8)})`,
            details: {
              mode: 'SELF_REGISTER_HANDOFF',
              referenceNo: matchedLead.referenceNo,
              patientId: patient.id,
              caseId: initialCase.id,
            },
            completedAt: linkedAt,
          },
        });
      }
    }

    if (effectiveManagerId) {
      await tx.notification.createMany({
        data: [
          {
            userId: effectiveManagerId,
            channel: 'IN_APP',
            title: 'New Patient Assigned',
            body: `${user.fullName} has been onboarded and assigned to you (Case #${initialCase.id.substring(0, 8)}).`,
            triggerEvent: 'CASE_CREATED',
          },
        ],
      });
    }

    return {
      ok: true as const,
      user,
      patient,
      medicalProfile,
      initialCase,
    };
  });
}

export interface CreateCaseForPatientInput {
  patientId: string;
  notes?: string;
  isUrgent?: boolean;
  managerId?: string | null;
  specialtyId?: string;
  actorId: string;
  callerRole?: UserRole;
  ipAddress?: string;
}

/**
 * Create a new INQUIRY_RECEIVED Case for an existing Patient, keeping Patient.assignedManagerId
 * and all non-CLOSED Case.managerId fields strictly synchronized.
 */
export async function createCaseForPatient(input: CreateCaseForPatientInput) {
  let explicitManagerId: string | null | undefined = input.managerId;
  if (typeof input.managerId === 'string' && input.managerId.trim() !== '') {
    const manager = await findActiveManager(input.managerId.trim());
    if (!manager) {
      return {
        ok: false as const,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Target manager not found or inactive',
        status: 400,
      };
    }
    explicitManagerId = manager.id;
  } else if (input.managerId === '') {
    explicitManagerId = null;
  }

  return prisma.$transaction(async (tx) => {
    const patient = await tx.patient.findUnique({
      where: { id: input.patientId },
      select: { id: true, userId: true, assignedManagerId: true },
    });

    if (!patient) {
      return {
        ok: false as const,
        code: ERROR_CODES.PATIENT_NOT_FOUND,
        message: 'Patient not found',
        status: 404,
      };
    }

    if (
      input.callerRole === 'MANAGER' &&
      (patient.assignedManagerId !== input.actorId ||
        (explicitManagerId !== undefined && explicitManagerId !== input.actorId))
    ) {
      return {
        ok: false as const,
        code: ERROR_CODES.FORBIDDEN,
        message: !patient.assignedManagerId
          ? 'Coordinators cannot claim unassigned patients directly without intake assignment'
          : patient.assignedManagerId !== input.actorId
            ? 'Patient is assigned to another coordinator'
            : 'Only administrators can assign cases to another coordinator',
        status: 403,
      };
    }

    const resolvedManagerId =
      explicitManagerId !== undefined
        ? explicitManagerId
        : patient.assignedManagerId;

    if (resolvedManagerId && resolvedManagerId !== patient.assignedManagerId) {
      const capCheck = await assertManagerCapacity(tx, resolvedManagerId, 1, [patient.id]);
      if (!capCheck.ok) {
        return capCheck;
      }
    }

    if (resolvedManagerId !== patient.assignedManagerId) {
      await tx.patient.update({
        where: { id: patient.id },
        data: { assignedManagerId: resolvedManagerId ?? null },
      });

      await tx.case.updateMany({
        where: { patientId: patient.id, status: { not: 'CLOSED' } },
        data: { managerId: resolvedManagerId ?? null },
      });
    }

    const createdCase = await tx.case.create({
      data: {
        patientId: patient.id,
        managerId: resolvedManagerId ?? null,
        status: 'INQUIRY_RECEIVED',
        isUrgent: Boolean(input.isUrgent),
        notes: input.notes?.trim() || null,
      },
      include: {
        patient: {
          include: {
            user: {
              select: {
                fullName: true,
                email: true,
              },
            },
          },
        },
        manager: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
    });

    const seededSteps = buildStandardMvtPathwaySteps(input.specialtyId);
    await tx.clinicalStep.createMany({
      data: seededSteps.map((step) => ({
        caseId: createdCase.id,
        stageName: step.stageName,
        stageOrder: step.stageOrder,
        stepOrder: step.stepOrder,
        title: step.title,
        category: step.category,
        status: step.status,
        decisionBranch: step.decisionBranch ?? null,
        doctorNotes: step.doctorNotes ?? null,
        actionType: step.actionType ?? null,
        requiredRole: step.requiredRole ?? null,
        actionUrl: step.actionUrl ?? null,
      })),
    });

    await appendChainedAuditEntry(tx, {
      actorId: input.actorId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'Case',
      entityId: createdCase.id,
      newValue: {
        patientId: patient.id,
        managerId: resolvedManagerId ?? null,
        status: 'INQUIRY_RECEIVED',
        isUrgent: Boolean(input.isUrgent),
      },
      ipAddress: input.ipAddress ?? null,
    });

    return {
      ok: true as const,
      case: createdCase,
    };
  });
}

