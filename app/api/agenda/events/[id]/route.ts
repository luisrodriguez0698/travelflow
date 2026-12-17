import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/get-tenant';
import { agendaEventSchema } from '@/lib/agenda';
import { agendaUser, loadEvent } from '@/lib/agenda-server';
import { AgendaInputError, cleanEventInput, notifyInvited } from '@/lib/agenda-events';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Params) {
  const user = await agendaUser();
  if (!user) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
  const { id } = await params;
  const event = await loadEvent(id, user);
  if (!event) return NextResponse.json({ error: 'Ese evento ya no existe o no es para ti' }, { status: 404 });
  return NextResponse.json({ event });
}

/** Solo quien lo creo o quien administra la agencia. */
async function editable(id: string) {
  const user = await agendaUser();
  if (!user) return { error: NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 }) };
  const current = await loadEvent(id, user);
  if (!current) return { error: NextResponse.json({ error: 'Ese evento ya no existe' }, { status: 404 }) };
  if (!current.canEdit) return { error: NextResponse.json({ error: 'Solo quien lo creó puede cambiarlo' }, { status: 403 }) };
  return { user, current };
}

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const ctx = await editable(id);
    if ('error' in ctx) return ctx.error;
    const parsed = agendaEventSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    const data = await cleanEventInput(ctx.user, parsed.data);
    // Si cambio la hora o el aviso, se vuelve a avisar
    const resetReminder = data.startsAt.toISOString() !== ctx.current.startsAt || data.remindMinutes !== ctx.current.remindMinutes;
    const updated = await prisma.agendaEvent.update({
      where: { id },
      data: { ...data, ...(resetReminder ? { remindedAt: null } : {}) },
    });
    const added = data.attendeeIds.filter((u) => !ctx.current.attendeeIds.includes(u));
    const me = await getSessionUser();
    void notifyInvited({ ...ctx.user, name: me?.name || 'Alguien del equipo' }, updated, added);
    return NextResponse.json({ event: await loadEvent(id, ctx.user) });
  } catch (error) {
    if (error instanceof AgendaInputError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error('Agenda update error:', error);
    return NextResponse.json({ error: 'No se pudo guardar el evento' }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const ctx = await editable(id);
    if ('error' in ctx) return ctx.error;
    await prisma.agendaEvent.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Agenda delete error:', error);
    return NextResponse.json({ error: 'No se pudo borrar el evento' }, { status: 500 });
  }
}
