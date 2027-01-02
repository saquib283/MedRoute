import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import {
  formatDateTimeLocalInIst,
  parseIstDateTimeInputToIso,
} from '@/lib/validation/booking-helpers';
import { resolveDefaultPickupDestination } from '@/lib/services/transfer-sync.service';
import type { TravelLogisticsPayload } from '@/lib/validation/lifecycle-schemas';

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
    const istTodayDate = formatDateTimeLocalInIst(now).slice(0, 10);
    const todayStartIso = parseIstDateTimeInputToIso(istTodayDate);
    const todayStart = todayStartIso ? new Date(todayStartIso) : new Date(now);
    const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
    const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    const rangeStart = todayStart < twoHoursAgo ? todayStart : twoHoursAgo;
    const next48h = new Date(now.getTime() + 48 * 60 * 60 * 1000);
    const next7d = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const leadScope =
      userRole === 'ADMIN'
        ? {}
        : {
            OR: [{ assignedManagerId: manager.id }, { assignedManagerId: null }],
          };
    const canQueryLeads = typeof prisma?.lead?.count === 'function';
    const canQueryTransfers = typeof prisma?.transferBooking?.findMany === 'function';
    const canCountTransfers = typeof prisma?.transferBooking?.count === 'function';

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

    const baseActivePickupWhere = {
      transferType: 'AIRPORT_PICKUP' as const,
      status: { in: ['SCHEDULED' as const, 'IN_PROGRESS' as const] },
      ...(isAdmin ? {} : { case: caseScope }),
    };

    const [
      totalPatients,
      activeCases,
      upcomingAppointments,
      openLeads,
      slaBreachedLeads,
      upcomingPickupBookings,
      unbookedArrivingCases,
      bookedTodayCount,
      bookedNext48hCount,
      bookedUrgentCount,
      bookedUnassignedCount,
    ] = await Promise.all([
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
      canQueryTransfers
        ? prisma.transferBooking.findMany({
            where: {
              ...baseActivePickupWhere,
              scheduledAt: { gte: twoHoursAgo, lt: next7d },
            },
            select: {
              id: true,
              caseId: true,
              status: true,
              scheduledAt: true,
              pickupLocation: true,
              dropLocation: true,
              destinationType: true,
              routingReason: true,
              isUrgent: true,
              flightNumber: true,
              terminalInfo: true,
              vehicleType: true,
              driverName: true,
              assignedReceiverId: true,
              assignedReceiver: { select: { id: true, fullName: true } },
              case: {
                select: {
                  isUrgent: true,
                  travelLogistics: true,
                  hospital: { select: { name: true } },
                  patient: { select: { user: { select: { fullName: true, phone: true } } } },
                },
              },
            },
            orderBy: [{ isUrgent: 'desc' }, { scheduledAt: 'asc' }],
            take: 25,
          })
        : Promise.resolve([]),
      canQueryTransfers && typeof prisma.case?.findMany === 'function'
        ? prisma.case.findMany({
            where: {
              ...caseScope,
              status: { not: 'CLOSED' },
              arrivalDate: { gte: rangeStart, lt: next7d },
              transferBookings: {
                none: {
                  transferType: 'AIRPORT_PICKUP',
                  status: { not: 'CANCELLED' },
                },
              },
            },
            select: {
              id: true,
              isUrgent: true,
              arrivalDate: true,
              travelLogistics: true,
              hospital: { select: { name: true, city: true } },
              hotelBookings: {
                where: { status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } },
                select: {
                  id: true,
                  status: true,
                  hotel: { select: { name: true, city: true } },
                },
                orderBy: { checkInDate: 'asc' },
                take: 2,
              },
              patient: { select: { user: { select: { fullName: true, phone: true } } } },
            },
            orderBy: { arrivalDate: 'asc' },
          })
        : Promise.resolve([]),
      canCountTransfers
        ? prisma.transferBooking.count({
            where: {
              ...baseActivePickupWhere,
              scheduledAt: { gte: todayStart, lt: todayEnd },
            },
          })
        : Promise.resolve(0),
      canCountTransfers
        ? prisma.transferBooking.count({
            where: {
              ...baseActivePickupWhere,
              scheduledAt: { gte: twoHoursAgo, lt: next48h },
            },
          })
        : Promise.resolve(0),
      canCountTransfers
        ? prisma.transferBooking.count({
            where: {
              transferType: 'AIRPORT_PICKUP',
              status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
              scheduledAt: { gte: twoHoursAgo, lt: next7d },
              AND: [
                ...(isAdmin ? [] : [{ case: caseScope }]),
                {
                  OR: [
                    { isUrgent: true },
                    { destinationType: 'HOSPITAL_DIRECT' },
                    { case: { isUrgent: true } },
                  ],
                },
              ],
            },
          })
        : Promise.resolve(0),
      canCountTransfers
        ? prisma.transferBooking.count({
            where: {
              ...baseActivePickupWhere,
              scheduledAt: { gte: twoHoursAgo, lt: next7d },
              status: 'SCHEDULED',
              assignedReceiverId: null,
              driverName: null,
            },
          })
        : Promise.resolve(0),
    ]);

    type RadarItem = {
      kind: 'BOOKED' | 'PENDING_BOOKING';
      id: string;
      caseId: string;
      patientName: string;
      patientPhone: string | null;
      scheduledAt: string;
      flightNumber: string | null;
      pickupLocation: string;
      dropLocation: string;
      destinationType: string | null;
      isUrgent: boolean;
      status: string;
      receiverName: string | null;
      receiverAssignedToMe: boolean;
      driverName: string | null;
      wheelchairSsrCode: string | null;
      hospitalName: string | null;
    };

    const radarItems: RadarItem[] = [];

    for (const tr of upcomingPickupBookings) {
      const logistics = (tr.case.travelLogistics ?? null) as TravelLogisticsPayload | null;
      radarItems.push({
        kind: 'BOOKED',
        id: tr.id,
        caseId: tr.caseId,
        patientName: tr.case.patient.user.fullName,
        patientPhone: tr.case.patient.user.phone,
        scheduledAt: tr.scheduledAt.toISOString(),
        flightNumber: tr.flightNumber || logistics?.arrivalFlightNo || null,
        pickupLocation: tr.pickupLocation,
        dropLocation: tr.dropLocation,
        destinationType: tr.destinationType,
        isUrgent: tr.isUrgent || tr.case.isUrgent,
        status: tr.status,
        receiverName: tr.assignedReceiver?.fullName ?? null,
        receiverAssignedToMe: tr.assignedReceiverId === manager.id,
        driverName: tr.driverName ?? null,
        wheelchairSsrCode:
          logistics?.wheelchairSsrCode && logistics.wheelchairSsrCode !== 'NONE'
            ? String(logistics.wheelchairSsrCode)
            : null,
        hospitalName: tr.case.hospital?.name ?? null,
      });
    }

    let unbookedTodayCount = 0;
    let unbookedNext48hCount = 0;
    let unbookedUrgentCount = 0;
    let unbookedUnassignedCount = 0;

    for (const c of unbookedArrivingCases) {
      const logistics = (c.travelLogistics ?? null) as TravelLogisticsPayload | null;
      if (logistics && logistics.airportPickupRequired === false) continue;
      if (!c.arrivalDate) continue;
      const suggested = resolveDefaultPickupDestination({
        logistics,
        hospital: c.hospital,
        hotelBookings: c.hotelBookings,
        caseIsUrgent: c.isUrgent,
      });
      const isUrgent = suggested.isUrgent || c.isUrgent;
      const inToday = c.arrivalDate >= todayStart && c.arrivalDate < todayEnd;
      const inRadarWindow = c.arrivalDate >= twoHoursAgo && c.arrivalDate < next7d;
      const inNext48h = c.arrivalDate >= twoHoursAgo && c.arrivalDate < next48h;
      if (inToday) unbookedTodayCount += 1;
      if (inNext48h) unbookedNext48hCount += 1;
      if (inRadarWindow) {
        unbookedUnassignedCount += 1;
        if (isUrgent || suggested.destinationType === 'HOSPITAL_DIRECT') {
          unbookedUrgentCount += 1;
        }
        radarItems.push({
          kind: 'PENDING_BOOKING',
          id: `pending-${c.id}`,
          caseId: c.id,
          patientName: c.patient.user.fullName,
          patientPhone: c.patient.user.phone,
          scheduledAt: c.arrivalDate.toISOString(),
          flightNumber: logistics?.arrivalFlightNo ?? null,
          pickupLocation: logistics?.arrivalAirport || 'Arrival Airport',
          dropLocation: suggested.dropLocation,
          destinationType: suggested.destinationType,
          isUrgent,
          status: 'UNBOOKED',
          receiverName: null,
          receiverAssignedToMe: false,
          driverName: null,
          wheelchairSsrCode:
            logistics?.wheelchairSsrCode && logistics.wheelchairSsrCode !== 'NONE'
              ? String(logistics.wheelchairSsrCode)
              : null,
          hospitalName: c.hospital?.name ?? null,
        });
      }
    }

    radarItems.sort((a, b) => {
      if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
      return new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime();
    });

    const bookedRadarItems = radarItems.filter((item) => item.kind === 'BOOKED');
    const arrivalsToday =
      (canCountTransfers
        ? bookedTodayCount
        : bookedRadarItems.filter((item) => {
            const dt = new Date(item.scheduledAt);
            return dt >= todayStart && dt < todayEnd;
          }).length) + unbookedTodayCount;
    const arrivalsNext48h =
      (canCountTransfers
        ? bookedNext48hCount
        : bookedRadarItems.filter((item) => {
            const dt = new Date(item.scheduledAt);
            return dt >= twoHoursAgo && dt < next48h;
          }).length) + unbookedNext48hCount;
    const urgentArrivals =
      (canCountTransfers
        ? bookedUrgentCount
        : bookedRadarItems.filter(
            (item) => item.isUrgent || item.destinationType === 'HOSPITAL_DIRECT'
          ).length) + unbookedUrgentCount;
    const unassignedPickups =
      (canCountTransfers
        ? bookedUnassignedCount
        : bookedRadarItems.filter(
            (item) => !item.receiverName && !item.driverName && item.status === 'SCHEDULED'
          ).length) + unbookedUnassignedCount;

    return NextResponse.json({
      metrics: {
        totalPatients,
        activeCases,
        upcomingAppointments,
        openLeads,
        slaBreachedLeads,
        arrivalsToday,
        arrivalsNext48h,
        urgentArrivals,
        unassignedPickups,
      },
      upcomingArrivals: radarItems.slice(0, 6),
    });
  } catch (err) {
    console.error('Failed to load manager dashboard metrics:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
