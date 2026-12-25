import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { parseJsonBody } from '@/lib/api/request';
import { z } from 'zod';

const createTransferSchema = z.object({
  caseId: z.string(),
  transferType: z.enum(['AIRPORT_PICKUP', 'AIRPORT_DROP', 'HOSPITAL_TRANSFER', 'HOTEL_TRANSFER']),
  scheduledAt: z.string(),
  pickupLocation: z.string().min(1),
  dropLocation: z.string().min(1),
  vehicleType: z.string().optional(),
  driverName: z.string().optional(),
  driverPhone: z.string().optional(),
  estimatedCost: z.number().optional(),
  passengerCount: z.number().int().positive().default(1),
  specialRequests: z.string().optional(),
  notes: z.string().optional(),
});

const updateTransferSchema = z.object({
  status: z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  driverName: z.string().optional(),
  driverPhone: z.string().optional(),
  actualCost: z.number().optional(),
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
    if (userRole === 'MANAGER') where.case = { managerId: userId };

    const transfers = await prisma.transferBooking.findMany({
      where,
      include: {
        case: {
          select: {
            id: true,
            patient: {
              select: {
                user: { select: { fullName: true } },
              },
            },
          },
        },
      },
      orderBy: { scheduledAt: 'asc' },
    });

    return NextResponse.json({ success: true, data: { transfers } });
  } catch (err) {
    console.error('Failed to load transfers:', err);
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
    const parsed = createTransferSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation error', details: parsed.error.issues }, { status: 400 });
    }

    const scheduledDate = new Date(parsed.data.scheduledAt);
    if (Number.isNaN(scheduledDate.getTime())) {
      return NextResponse.json({ error: 'Invalid scheduledAt date' }, { status: 400 });
    }

    const { caseId } = parsed.data;
    const caseRecord = await prisma.case.findUnique({ where: { id: caseId } });
    if (!caseRecord) return NextResponse.json({ error: 'Case not found' }, { status: 404 });
    if (userRole === 'MANAGER' && caseRecord.managerId !== userId) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }
    if (userRole === 'MANAGER' && caseRecord.status === 'CLOSED') {
      return NextResponse.json({ error: 'Cannot book transfer for a closed case' }, { status: 400 });
    }

    const transfer = await prisma.transferBooking.create({
      data: {
        caseId: parsed.data.caseId,
        transferType: parsed.data.transferType as 'AIRPORT_PICKUP' | 'AIRPORT_DROP' | 'HOSPITAL_TRANSFER' | 'HOTEL_TRANSFER',
        scheduledAt: scheduledDate,
        pickupLocation: parsed.data.pickupLocation,
        dropLocation: parsed.data.dropLocation,
        vehicleType: parsed.data.vehicleType,
        driverName: parsed.data.driverName,
        driverPhone: parsed.data.driverPhone,
        estimatedCost: parsed.data.estimatedCost,
        passengerCount: parsed.data.passengerCount,
        specialRequests: parsed.data.specialRequests,
        notes: parsed.data.notes,
      },
    });

    return NextResponse.json({ success: true, data: { transfer } }, { status: 201 });
  } catch (err) {
    console.error('Failed to create transfer:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Transfer ID required' }, { status: 400 });

    const existing = await prisma.transferBooking.findUnique({
      where: { id },
      include: {
        case: {
          select: {
            status: true,
            managerId: true,
            patient: { select: { assignedManagerId: true } },
          },
        },
      },
    });
    if (!existing) return NextResponse.json({ error: 'Transfer not found' }, { status: 404 });
    if (
      userRole === 'MANAGER' &&
      existing.case.managerId !== userId &&
      existing.case.patient?.assignedManagerId !== userId
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (userRole === 'MANAGER' && existing.case.status === 'CLOSED') {
      return NextResponse.json({ error: 'Cannot update transfer on a closed case' }, { status: 400 });
    }

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const parsed = updateTransferSchema.safeParse(parsedBody.data);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation error', details: parsed.error.issues }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    if (parsed.data.status !== undefined) {
      updateData.status = parsed.data.status;
      if (parsed.data.status === 'COMPLETED') updateData.completedAt = new Date();
    }
    if (parsed.data.driverName !== undefined) updateData.driverName = parsed.data.driverName;
    if (parsed.data.driverPhone !== undefined) updateData.driverPhone = parsed.data.driverPhone;
    if (parsed.data.actualCost !== undefined) updateData.actualCost = parsed.data.actualCost;
    if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes;

    const updated = await prisma.transferBooking.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json({ success: true, data: { transfer: updated } });
  } catch (err) {
    console.error('Failed to update transfer:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
