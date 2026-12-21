/**
 * Afzal Healthcare — GET /api/v1/doctor/dashboard
 * Aggregates summary counters for the doctor dashboard.
 */

import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { apiSuccess, apiError } from '@/lib/api/response';
import { ERROR_CODES } from '@/lib/api/errors';
import {
  sanitizeCaseForDoctor,
} from '@/lib/services/phi.service';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    if (authUser!.role !== 'DOCTOR') {
      return apiError(ERROR_CODES.FORBIDDEN, 'Doctor access required', 403);
    }

    // Resolve the doctor profile tied to this user
    const doctorProfile = await prisma.doctor.findUnique({
      where: { userId: authUser!.userId },
      include: {
        hospital: { select: { name: true, city: true } },
        specialisation: { select: { name: true } },
      },
    });

    if (!doctorProfile || !doctorProfile.isActive) {
      return apiError(ERROR_CODES.USER_NOT_FOUND, 'Active doctor profile not found', 404);
    }

    const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
    const nowIst = new Date(Date.now() + IST_OFFSET_MS);
    const istYear = nowIst.getUTCFullYear();
    const istMonth = nowIst.getUTCMonth();
    const istDay = nowIst.getUTCDate();
    const todayStart = new Date(Date.UTC(istYear, istMonth, istDay, 0, 0, 0, 0) - IST_OFFSET_MS);
    const todayEnd = new Date(Date.UTC(istYear, istMonth, istDay, 23, 59, 59, 999) - IST_OFFSET_MS);

    // 1. Appointments Today
    const todayAppointmentsCount = await prisma.appointment.count({
      where: {
        doctorId: doctorProfile.id,
        scheduledAt: {
          gte: todayStart,
          lte: todayEnd,
        },
        status: { not: 'CANCELLED' },
      },
    });

    // 2. Pending Pre-op / Post-op assessments
    const pendingAssessmentsCount = await prisma.appointment.count({
      where: {
        doctorId: doctorProfile.id,
        appointmentType: { in: ['PRE_OP_ASSESSMENT', 'POST_OP_REVIEW'] },
        status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
      },
    });

    // 3. Total Surgeries scheduled
    const totalSurgeriesCount = await prisma.appointment.count({
      where: {
        doctorId: doctorProfile.id,
        appointmentType: 'SURGERY',
        status: { notIn: ['COMPLETED', 'CANCELLED'] },
      },
    });

    // 4. Top 6 upcoming appointments from today onward
    const upcomingSchedule = await prisma.appointment.findMany({
      where: {
        doctorId: doctorProfile.id,
        scheduledAt: { gte: todayStart },
        status: { not: 'CANCELLED' },
      },
      take: 6,
      orderBy: { scheduledAt: 'asc' },
      include: {
        patient: {
          select: {
            user: { select: { fullName: true } },
            nationality: true,
          },
        },
        case: {
          select: { id: true, status: true, isUrgent: true },
        },
      },
    });

    // 5. Active clinical cases assigned via Case.primaryDoctorId or non-cancelled appointments
    const rawPendingClinicalCases = await prisma.case.findMany({
      where: {
        status: { not: 'CLOSED' },
        OR: [
          { primaryDoctorId: doctorProfile.id },
          {
            appointments: {
              some: {
                doctorId: doctorProfile.id,
                status: { not: 'CANCELLED' },
              },
            },
          },
        ],
      },
      select: {
        id: true,
        patientId: true,
        hospitalId: true,
        primaryDoctorId: true,
        status: true,
        isUrgent: true,
        treatmentPlan: true,
        travelLogistics: true,
        postReturnFollowUps: true,
        createdAt: true,
        lastUpdatedAt: true,
        patient: {
          select: {
            nationality: true,
            user: { select: { fullName: true } },
          },
        },
        clinicalSteps: {
          where: { status: { not: 'COMPLETED' } },
          orderBy: [{ stageOrder: 'asc' }, { stepOrder: 'asc' }],
        },
        fitToFlyClearance: true,
      },
      orderBy: [{ isUrgent: 'desc' }, { lastUpdatedAt: 'desc' }],
    });

    const pendingClinicalCases = rawPendingClinicalCases.map((c) =>
      sanitizeCaseForDoctor(c as unknown as Record<string, unknown>)
    );

    return apiSuccess({
      doctorProfile,
      metrics: {
        todayAppointments: todayAppointmentsCount,
        pendingAssessments: pendingAssessmentsCount,
        upcomingSurgeries: totalSurgeriesCount,
        activeCases: pendingClinicalCases.length,
      },
      upcomingSchedule,
      pendingClinicalCases,
    });
  } catch (err) {
    console.error('[Doctor Dashboard GET Error]', err);
    return apiError(ERROR_CODES.INTERNAL_ERROR, 'Failed to fetch doctor dashboard metrics', 500);
  }
}
