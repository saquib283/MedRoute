import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;

    const { userId, role: userRole } = authUser!;

    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized role' }, { status: 403 });
    }

    // Get manager's user record to resolve ID if needed
    const manager = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!manager) {
      return NextResponse.json({ error: 'Manager not found' }, { status: 404 });
    }

    const now = new Date();
    const leadScope =
      userRole === 'ADMIN'
        ? {}
        : {
            OR: [{ assignedManagerId: manager.id }, { assignedManagerId: null }],
          };
    const canQueryLeads = typeof prisma?.lead?.count === 'function';

    const isAdmin = userRole === 'ADMIN';
    const patientScope = isAdmin
      ? {}
      : {
          OR: [
            { assignedManagerId: manager.id },
            { cases: { some: { managerId: manager.id, status: { not: 'CLOSED' as const } } } },
          ],
        };
    const caseScope = isAdmin
      ? {}
      : {
          OR: [
            { managerId: manager.id },
            { patient: { assignedManagerId: manager.id } },
          ],
        };

    const [totalPatients, activeCases, upcomingAppointments, openLeads, slaBreachedLeads] =
      await Promise.all([
        prisma.patient.count({
          where: patientScope,
        }),
        prisma.case.count({
          where: {
            ...caseScope,
            status: { not: 'CLOSED' },
          },
        }),
        prisma.appointment.count({
          where: isAdmin
            ? {
                scheduledAt: { gte: now },
                status: { notIn: ['CANCELLED', 'COMPLETED'] },
              }
            : {
                case: caseScope,
                scheduledAt: { gte: now },
                status: { notIn: ['CANCELLED', 'COMPLETED'] },
              },
        }),
        canQueryLeads
          ? prisma.lead.count({
              where: {
                ...leadScope,
                status: { notIn: ['CONVERTED', 'LOST', 'CLOSED'] },
              },
            })
          : Promise.resolve(0),
        canQueryLeads
          ? prisma.lead.count({
              where: {
                ...leadScope,
                status: { notIn: ['CONVERTED', 'LOST', 'CLOSED'] },
                firstRespondedAt: null,
                firstResponseDueAt: { lt: now },
              },
            })
          : Promise.resolve(0),
      ]);

    return NextResponse.json({
      metrics: {
        totalPatients,
        activeCases,
        upcomingAppointments,
        openLeads,
        slaBreachedLeads,
      },
    });
  } catch (err) {
    console.error('Failed to load manager dashboard metrics:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
