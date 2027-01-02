import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { encrypt } from '@/lib/auth/crypto';
import { maskVisaAssistancePassports } from '@/lib/services/phi.service';
import { z } from 'zod';

const createVisaSchema = z.object({
  caseId: z.string(),
  hospitalId: z.string().optional(),
  patientFullName: z.string().min(1),
  passportNumber: z.string().optional(),
  nationality: z.string().min(1),
  treatmentDescription: z.string().optional(),
  estimatedArrival: z.string().optional(),
  estimatedDeparture: z.string().optional(),
  attendantCount: z.number().int().min(0).default(0),
  attendantDetails: z.array(z.object({
    name: z.string(),
    passport: z.string().optional(),
    relation: z.string(),
  })).optional(),
  notes: z.string().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const caseId = searchParams.get('caseId');

    const where: Record<string, unknown> = {};
    if (caseId) where.caseId = caseId;
    if (userRole === 'MANAGER') {
      where.case = {
        OR: [
          { managerId: userId },
          { patient: { assignedManagerId: userId } },
        ],
      };
    }

    const records = await prisma.visaAssistance.findMany({
      where,
      include: {
        hospital: { select: { id: true, name: true, city: true } },
        case: {
          select: {
            id: true,
            patient: {
              select: {
                id: true,
                user: { select: { fullName: true, email: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const maskedRecords = records.map((r) =>
      maskVisaAssistancePassports(r as unknown as Record<string, unknown>)
    );

    return NextResponse.json({ success: true, data: { visaAssistances: maskedRecords } });
  } catch (err) {
    console.error('Failed to load visa assistance records:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const parsed = createVisaSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation error', details: parsed.error.issues }, { status: 400 });
    }

    const { caseId, hospitalId, patientFullName, passportNumber, nationality, treatmentDescription, estimatedArrival, estimatedDeparture, attendantCount, attendantDetails, notes } = parsed.data;

    // Verify case access
    const caseRecord = await prisma.case.findUnique({
      where: { id: caseId },
      include: {
        patient: {
          select: { assignedManagerId: true },
        },
      },
    });
    if (!caseRecord) return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    if (
      userRole === 'MANAGER' &&
      caseRecord.managerId !== userId &&
      caseRecord.patient?.assignedManagerId !== userId
    ) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }
    if (userRole === 'MANAGER' && caseRecord.status === 'CLOSED') {
      return NextResponse.json({ error: 'Cannot create visa assistance for a closed case' }, { status: 400 });
    }

    if (hospitalId) {
      const hospital = await prisma.hospital.findUnique({
        where: { id: hospitalId },
        select: { id: true, isActive: true },
      });
      if (!hospital) {
        return NextResponse.json({ error: 'Hospital not found' }, { status: 404 });
      }
      if (!hospital.isActive) {
        return NextResponse.json({ error: 'Selected hospital is not active' }, { status: 400 });
      }
      if (caseRecord.hospitalId && caseRecord.hospitalId !== hospitalId) {
        return NextResponse.json(
          { error: 'Hospital does not match the hospital assigned to this case' },
          { status: 400 }
        );
      }
    }

    const arrivalDateObj = estimatedArrival ? new Date(estimatedArrival) : undefined;
    const departureDateObj = estimatedDeparture ? new Date(estimatedDeparture) : undefined;
    if (
      (arrivalDateObj && Number.isNaN(arrivalDateObj.getTime())) ||
      (departureDateObj && Number.isNaN(departureDateObj.getTime()))
    ) {
      return NextResponse.json({ error: 'Invalid estimated arrival or departure date' }, { status: 400 });
    }
    if (arrivalDateObj && departureDateObj && departureDateObj < arrivalDateObj) {
      return NextResponse.json({ error: 'Estimated departure cannot precede arrival' }, { status: 400 });
    }

    // Check if stay > 180 days for FRRO requirement
    let frroRequired = false;
    if (arrivalDateObj && departureDateObj) {
      const days = Math.ceil((departureDateObj.getTime() - arrivalDateObj.getTime()) / (1000 * 60 * 60 * 24));
      frroRequired = days > 180;
    }

    const encryptedPassport =
      typeof passportNumber === 'string' && passportNumber.trim()
        ? encrypt(passportNumber.trim())
        : undefined;
    const encryptedAttendants = (attendantDetails || []).map((att) => ({
      name: att.name,
      relation: att.relation,
      ...(typeof att.passport === 'string' && att.passport.trim()
        ? { passport: encrypt(att.passport.trim()) }
        : {}),
    }));

    const record = await prisma.visaAssistance.create({
      data: {
        caseId,
        hospitalId,
        patientFullName,
        passportNumber: encryptedPassport,
        nationality,
        treatmentDescription,
        estimatedArrival: arrivalDateObj,
        estimatedDeparture: departureDateObj,
        frroRequired,
        attendantCount,
        attendantDetails: encryptedAttendants,
        notes,
      },
      include: {
        hospital: { select: { id: true, name: true } },
      },
    });

    // Update case arrival/departure dates and keep travelLogistics timestamps in sync
    if (arrivalDateObj || departureDateObj) {
      const existingLogistics =
        caseRecord.travelLogistics &&
        typeof caseRecord.travelLogistics === 'object' &&
        !Array.isArray(caseRecord.travelLogistics)
          ? (caseRecord.travelLogistics as Record<string, unknown>)
          : {};
      const mergedLogistics: Record<string, unknown> = {
        ...existingLogistics,
        ...(arrivalDateObj ? { arrivalAt: arrivalDateObj.toISOString() } : {}),
        ...(departureDateObj ? { departureAt: departureDateObj.toISOString() } : {}),
        updatedAt: new Date().toISOString(),
      };
      await prisma.case.update({
        where: { id: caseId },
        data: {
          ...(arrivalDateObj ? { arrivalDate: arrivalDateObj } : {}),
          ...(departureDateObj ? { departureDate: departureDateObj } : {}),
          travelLogistics: mergedLogistics as Prisma.InputJsonValue,
        },
      });
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          visaAssistance: maskVisaAssistancePassports(
            record as unknown as Record<string, unknown>
          ),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Failed to create visa assistance:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
