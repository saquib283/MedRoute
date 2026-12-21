import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getClientIP, requireAuth } from '@/lib/api/auth-helper';
import { encrypt, decrypt } from '@/lib/auth/crypto';
import { AUDIT_ACTIONS, createAuditLog } from '@/lib/api/audit-logger';
import { validateCaseStatusTransition } from '@/lib/validation/lifecycle-schemas';
import { z } from 'zod';

const createDischargeSchema = z.object({
  caseId: z.string(),
  admissionDate: z.string(),
  dischargeDate: z.string(),
  diagnosis: z.string().min(1),
  procedurePerformed: z.string().optional(),
  findings: z.string().optional(),
  conditionAtDischarge: z.enum(['STABLE', 'IMPROVED', 'CRITICAL', 'UNCHANGED']),
  dischargeMedications: z.array(z.object({
    name: z.string(),
    dosage: z.string(),
    frequency: z.string(),
    duration: z.string(),
  })).optional(),
  dietaryInstructions: z.string().optional(),
  activityRestrictions: z.string().optional(),
  woundCareInstructions: z.string().optional(),
  warningSignsToWatch: z.array(z.string()).optional(),
  nextReviewDate: z.string().optional(),
  followUpInstructions: z.string().optional(),
  fitToTravel: z.boolean().default(false),
  fitToTravelDate: z.string().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'DOCTOR') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const doctor = await prisma.doctor.findUnique({ where: { userId } });
    if (!doctor || !doctor.isActive) {
      return NextResponse.json({ error: 'Active doctor profile not found' }, { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const caseId = searchParams.get('caseId');

    const where: Record<string, unknown> = { doctorId: doctor.id };
    if (caseId) where.caseId = caseId;

    const summaries = await prisma.dischargeSummary.findMany({
      where,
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
      orderBy: { dischargeDate: 'desc' },
    });

    const decryptedSummaries = summaries.map((s) => ({
      ...s,
      diagnosis: s.diagnosis ? decrypt(s.diagnosis) : s.diagnosis,
    }));

    return NextResponse.json({ success: true, data: { dischargeSummaries: decryptedSummaries } });
  } catch (err) {
    console.error('Failed to load discharge summaries:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'DOCTOR' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const body = await request.json();
    const parsed = createDischargeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation error', details: parsed.error.issues }, { status: 400 });
    }

    const d = parsed.data;
    const admissionDate = new Date(d.admissionDate);
    const dischargeDate = new Date(d.dischargeDate);
    if (Number.isNaN(admissionDate.getTime()) || Number.isNaN(dischargeDate.getTime())) {
      return NextResponse.json({ error: 'Invalid admission or discharge date' }, { status: 400 });
    }
    if (dischargeDate.getTime() < admissionDate.getTime()) {
      return NextResponse.json(
        { error: 'Discharge date cannot be earlier than admission date' },
        { status: 400 }
      );
    }

    const nextReviewDate = d.nextReviewDate ? new Date(d.nextReviewDate) : undefined;
    if (nextReviewDate && Number.isNaN(nextReviewDate.getTime())) {
      return NextResponse.json({ error: 'Invalid next review date' }, { status: 400 });
    }
    const fitToTravelDate = d.fitToTravelDate ? new Date(d.fitToTravelDate) : undefined;
    if (fitToTravelDate && Number.isNaN(fitToTravelDate.getTime())) {
      return NextResponse.json({ error: 'Invalid fit-to-travel date' }, { status: 400 });
    }

    let doctorId: string;
    if (userRole === 'DOCTOR') {
      const doctor = await prisma.doctor.findUnique({ where: { userId } });
      if (!doctor || !doctor.isActive) {
        return NextResponse.json({ error: 'Active doctor profile not found' }, { status: 404 });
      }
      doctorId = doctor.id;
    } else {
      // Admin can specify doctorId via query
      const { searchParams } = new URL(request.url);
      doctorId = searchParams.get('doctorId') || '';
      if (!doctorId) return NextResponse.json({ error: 'doctorId required for admin' }, { status: 400 });
      const targetDoctor = await prisma.doctor.findUnique({
        where: { id: doctorId },
        select: { id: true, isActive: true },
      });
      if (!targetDoctor || !targetDoctor.isActive) {
        return NextResponse.json({ error: 'Active doctor profile not found' }, { status: 404 });
      }
    }

    const caseRecord = await prisma.case.findUnique({
      where: { id: d.caseId },
      include: {
        fitToFlyClearance: { select: { isCleared: true } },
        appointments: {
          where: { doctorId, status: { not: 'CANCELLED' } },
          select: { id: true },
        },
      },
    });
    if (!caseRecord) {
      return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    }
    if (caseRecord.status === 'CLOSED') {
      return NextResponse.json(
        { error: 'Cannot create a discharge summary for a closed case' },
        { status: 400 }
      );
    }
    if (
      userRole === 'DOCTOR' &&
      caseRecord.primaryDoctorId !== doctorId &&
      caseRecord.appointments.length === 0
    ) {
      return NextResponse.json({ error: 'Not authorized to issue discharge for this case' }, { status: 403 });
    }

    const summary = await prisma.dischargeSummary.create({
      data: {
        caseId: d.caseId,
        doctorId,
        admissionDate,
        dischargeDate,
        diagnosis: encrypt(d.diagnosis),
        procedurePerformed: d.procedurePerformed,
        findings: d.findings,
        conditionAtDischarge: d.conditionAtDischarge,
        dischargeMedications: d.dischargeMedications || [],
        dietaryInstructions: d.dietaryInstructions,
        activityRestrictions: d.activityRestrictions,
        woundCareInstructions: d.woundCareInstructions,
        warningSignsToWatch: d.warningSignsToWatch || [],
        nextReviewDate,
        followUpInstructions: d.followUpInstructions,
        fitToTravel: d.fitToTravel,
        fitToTravelDate,
      },
    });

    // Update case to POST_TREATMENT if currently in active inpatient treatment/recovery and stage-gate passes
    let transitionedToPostTreatment = false;
    if (['IN_TREATMENT', 'ICU_RECOVERY', 'WARD_RECOVERY'].includes(caseRecord.status)) {
      const [verifiedPassportCount, unpaidBillCount, unpaidInvoicesCount] = await Promise.all([
        prisma.document?.count
          ? prisma.document.count({
              where: {
                patientId: caseRecord.patientId,
                category: 'PASSPORT',
                verificationStatus: 'VERIFIED',
              },
            })
          : Promise.resolve(0),
        prisma.medicalBill?.count
          ? prisma.medicalBill.count({
              where: {
                caseId: d.caseId,
                status: { notIn: ['PAID', 'CANCELLED'] },
              },
            })
          : Promise.resolve(0),
        prisma.invoice?.count
          ? prisma.invoice.count({
              where: {
                caseId: d.caseId,
                status: { notIn: ['DRAFT', 'PAID', 'CANCELLED', 'REFUNDED'] },
              },
            })
          : Promise.resolve(0),
      ]);

      const transitionCheck = validateCaseStatusTransition({
        currentStatus: caseRecord.status,
        nextStatus: 'POST_TREATMENT',
        hasVerifiedPassport: verifiedPassportCount > 0,
        hasClearedFitToFly: Boolean(caseRecord.fitToFlyClearance?.isCleared === true),
        unpaidBillCount,
        unpaidInvoicesCount,
      });

      if (transitionCheck.ok) {
        await prisma.case.update({
          where: { id: d.caseId },
          data: { status: 'POST_TREATMENT' },
        });
        transitionedToPostTreatment = true;
      }
    }

    await createAuditLog({
      actorId: userId,
      action: AUDIT_ACTIONS.ISSUE_DOCUMENT,
      entityType: 'DischargeSummary',
      entityId: summary.id,
      newValue: {
        caseId: d.caseId,
        doctorId,
        conditionAtDischarge: d.conditionAtDischarge,
        admissionDate: admissionDate.toISOString(),
        dischargeDate: dischargeDate.toISOString(),
        transitionedToPostTreatment,
      },
      ipAddress: getClientIP(request),
      route: '/api/v1/doctor/discharge',
    });

    return NextResponse.json(
      { success: true, data: { dischargeSummary: { ...summary, diagnosis: d.diagnosis } } },
      { status: 201 }
    );
  } catch (err) {
    console.error('Failed to create discharge summary:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
