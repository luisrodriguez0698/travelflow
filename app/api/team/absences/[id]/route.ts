import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { todayMx } from '@/lib/agenda';
import { absencesEnabled, broadcastAbsences, loadAbsence, namesOf, notifyDecision, teamUser, toAbsenceDTO } from '@/lib/team-server';

export const dynamic = 'force-dynamic';

const actionSchema = z.object({
  action: z.enum(['approve', 'reject', 'cancel']),
  note: z.string().trim().max(300).nullable().optional(),
});

// Ver una solicitud (desde un aviso)
export async function GET(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await teamUser();
  if (!me) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
  const row = await loadAbsence(me, params.id);
  // Las de otros solo las ve quien aprueba (o si ya esta aprobada: es publica, sin motivo)
  if (!row || (row.userId !== me.id && !me.isApprover && row.status !== 'APPROVED')) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  return NextResponse.json({ absence: toAbsenceDTO(row, me, await namesOf(me.tenantId, [row.decidedById])) });
}

// Aprobar, rechazar o cancelar
export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const me = await teamUser();
    if (!me) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
    if (!(await absencesEnabled(me.tenantId))) return NextResponse.json({ error: 'Vacaciones y permisos no viene en tu plan.' }, { status: 403 });
    const parsed = actionSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Acción inválida' }, { status: 400 });
    const { action } = parsed.data;
    const note = parsed.data.note || null;

    const row = await loadAbsence(me, params.id);
    if (!row) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
    const mine = row.userId === me.id;

    let status: 'APPROVED' | 'REJECTED' | 'CANCELLED';
    if (action === 'cancel') {
      const allowed = (row.status === 'PENDING' || row.status === 'APPROVED') && (me.isApprover || (mine && row.startDay > todayMx()));
      if (!allowed) return NextResponse.json({ error: mine ? 'Ya empezó: pídele a tu administrador que la cancele.' : 'No puedes cancelarla.' }, { status: 403 });
      status = 'CANCELLED';
    } else {
      if (!me.isApprover) return NextResponse.json({ error: 'Solo quien aprueba puede decidir.' }, { status: 403 });
      if (mine) return NextResponse.json({ error: 'Tu propia solicitud la aprueba alguien más.' }, { status: 403 });
      status = action === 'approve' ? 'APPROVED' : 'REJECTED';
    }

    // Solo cambia si sigue como estaba (dos personas decidiendo a la vez: gana la primera)
    const from = action === 'cancel' ? ['PENDING', 'APPROVED'] : ['PENDING'];
    const res = await prisma.absence.updateMany({
      where: { id: row.id, tenantId: me.tenantId, status: { in: from } },
      data: { status, decidedById: me.id, decidedAt: new Date(), ...(note !== null || action !== 'cancel' ? { decisionNote: note } : {}) },
    });
    if (res.count === 0) return NextResponse.json({ error: 'Alguien más ya la atendió. Recarga para ver cómo quedó.' }, { status: 409 });

    void notifyDecision(me, row, status, note);
    broadcastAbsences(me.tenantId);
    const updated = await loadAbsence(me, row.id);
    return NextResponse.json({ absence: updated ? toAbsenceDTO(updated, me, await namesOf(me.tenantId, [updated.decidedById])) : null });
  } catch (error) {
    console.error('Absence update error:', error);
    return NextResponse.json({ error: 'No se pudo actualizar' }, { status: 500 });
  }
}
