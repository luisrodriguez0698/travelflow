import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { dayInput } from '@/lib/agenda';
import { broadcastAbsences, loadMembers, teamUser } from '@/lib/team-server';

export const dynamic = 'force-dynamic';

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida').nullable().optional();
const schema = z.object({
  birthDate: DAY,
  hireDate: DAY,
  jobTitle: z.string().trim().max(80).nullable().optional(),
  vacationAdjust: z.number().min(-60).max(60).optional(),
});

/**
 * Datos de Equipo de una persona. Cada quien edita su cumpleaños y su puesto;
 * la fecha de ingreso y el ajuste de vacaciones (cambian el saldo) solo quien aprueba.
 */
export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const me = await teamUser();
    if (!me) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
    const self = params.id === me.id;
    if (!self && !me.isApprover) return NextResponse.json({ error: 'Solo puedes editar tus propios datos.' }, { status: 403 });
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    const v = parsed.data;
    if (!me.isApprover && (v.hireDate !== undefined || v.vacationAdjust !== undefined)) {
      return NextResponse.json({ error: 'La fecha de ingreso y el saldo los ajusta tu administrador.' }, { status: 403 });
    }

    const res = await prisma.user.updateMany({
      where: { id: params.id, tenantId: me.tenantId, deletedAt: null },
      data: {
        ...(v.birthDate !== undefined && { birthDate: dayInput(v.birthDate ?? '') }),
        ...(v.hireDate !== undefined && { hireDate: dayInput(v.hireDate ?? '') }),
        ...(v.jobTitle !== undefined && { jobTitle: v.jobTitle || null }),
        ...(v.vacationAdjust !== undefined && { vacationAdjust: Math.round(v.vacationAdjust * 2) / 2 }),
      },
    });
    if (res.count === 0) return NextResponse.json({ error: 'Persona no encontrada' }, { status: 404 });
    broadcastAbsences(me.tenantId);
    const [member] = await loadMembers(me.tenantId, params.id);
    return NextResponse.json({ member: member ?? null });
  } catch (error) {
    console.error('Team member update error:', error);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}
