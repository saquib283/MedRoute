import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api/auth-helper';
import { maskVisaAssistancePassports } from '@/lib/services/phi.service';
import { isSafeHttpUrl } from '@/lib/validation/booking-helpers';
import { z } from 'zod';

const updateVisaSchema = z.object({
  status: z.enum(['REQUESTED', 'GENERATED', 'SENT', 'EXPIRED']).optional(),
  invitationLetterUrl: z
    .string()
    .trim()
    .max(500)
    .refine((val) => isSafeHttpUrl(val), 'Invitation letter URL must use http:// or https://')
    .optional(),
  frroRegistered: z.boolean().optional(),
  notes: z.string().optional(),
});

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user: authUser, error } = requireAuth(request);
    if (error) return error;
    const { userId, role: userRole } = authUser!;
    if (userRole !== 'MANAGER' && userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { id } = await params;
    const existing = await prisma.visaAssistance.findUnique({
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
    if (!existing) {
      return NextResponse.json({ error: 'Visa assistance record not found' }, { status: 404 });
    }
    if (
      userRole === 'MANAGER' &&
      existing.case.managerId !== userId &&
      existing.case.patient?.assignedManagerId !== userId
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (userRole === 'MANAGER' && existing.case.status === 'CLOSED') {
      return NextResponse.json({ error: 'Cannot update visa assistance for a closed case' }, { status: 400 });
    }

    const body = await request.json();
    const parsed = updateVisaSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation error', details: parsed.error.issues }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    if (parsed.data.status !== undefined) {
      updateData.status = parsed.data.status;
      if (parsed.data.status === 'GENERATED') updateData.generatedAt = new Date();
      if (parsed.data.status === 'SENT') updateData.sentAt = new Date();
    }
    if (parsed.data.invitationLetterUrl !== undefined) updateData.invitationLetterUrl = parsed.data.invitationLetterUrl;
    if (parsed.data.frroRegistered !== undefined) updateData.frroRegistered = parsed.data.frroRegistered;
    if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes;

    const updated = await prisma.visaAssistance.update({
      where: { id },
      data: updateData,
      include: {
        hospital: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        visaAssistance: maskVisaAssistancePassports(
          updated as unknown as Record<string, unknown>
        ),
      },
    });
  } catch (err) {
    console.error('Failed to update visa assistance:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
