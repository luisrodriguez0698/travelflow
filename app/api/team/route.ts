import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ABSENCE_KINDS, parseWorkDays } from '@/lib/team-absence';
import { absencesEnabled, broadcastAbsences, loadMembers, teamUser } from '@/lib/team-server';

export const dynamic = 'force-dynamic';

// Resumen del equipo: mi saldo (o el de todos, si apruebo), quien esta fuera hoy y dias laborables
export async function GET() {
  try {
    const me = await teamUser();
    if (!me) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
    const enabled = await absencesEnabled(me.tenantId);
    if (!enabled) return NextResponse.json({ enabled: false, isApprover: me.isApprover, me: me.id });

    const [all, tenant, pendingCount] = await Promise.all([
      loadMembers(me.tenantId),
      prisma.tenant.findUnique({ where: { id: me.tenantId }, select: { workDays: true } }),
      me.isApprover ? prisma.absence.count({ where: { tenantId: me.tenantId, status: 'PENDING', userId: { not: me.id } } }) : Promise.resolve(0),
    ]);
    // Quien esta fuera hoy lo ve todo el equipo, pero sin decir por que (salvo vacaciones / home office)
    const outToday = all
      .filter((m) => m.outToday)
      .map((m) => {
        const kind = m.outToday!.kind;
        const shown = me.isApprover || m.id === me.id || kind === 'VACATION' || kind === 'HOME_OFFICE' ? kind : 'OTHER';
        return { id: m.id, name: m.name, avatar: m.avatar, kind: shown, label: ABSENCE_KINDS[shown].public, until: m.outToday!.until };
      });
    return NextResponse.json({
      enabled: true,
      isApprover: me.isApprover,
      me: me.id,
      members: me.isApprover ? all : all.filter((m) => m.id === me.id),
      outToday,
      workDays: parseWorkDays(tenant?.workDays),
      pendingCount,
    });
  } catch (error) {
    console.error('Team summary error:', error);
    return NextResponse.json({ error: 'No se pudo cargar el equipo' }, { status: 500 });
  }
}

const settingsSchema = z.object({ workDays: z.array(z.number().int().min(0).max(6)).min(1).max(7) });

// Dias laborables de la agencia (para contar dias habiles)
export async function PATCH(request: NextRequest) {
  const me = await teamUser();
  if (!me) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
  if (!me.isApprover) return NextResponse.json({ error: 'Solo quien administra el equipo puede cambiarlo.' }, { status: 403 });
  const parsed = settingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Elige al menos un día laborable' }, { status: 400 });
  const workDays = parseWorkDays(parsed.data.workDays.join(','));
  await prisma.tenant.update({ where: { id: me.tenantId }, data: { workDays: workDays.join(',') } });
  broadcastAbsences(me.tenantId);
  return NextResponse.json({ workDays });
}
