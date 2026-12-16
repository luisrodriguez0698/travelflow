import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { getSessionUser } from '@/lib/get-tenant';
import { agendaEventSchema } from '@/lib/agenda';
import { agendaUser, loadEvent } from '@/lib/agenda-server';
import { AgendaInputError, cleanEventInput, notifyInvited } from '@/lib/agenda-events';

export const dynamic = 'force-dynamic';

// Crear reunion / evento / asueto
export async function POST(request: NextRequest) {
  try {
    const user = await agendaUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
    if (!rateLimit(`agenda-create:${user.id}`, 60, 60 * 60 * 1000).allowed) return NextResponse.json({ error: 'Demasiados eventos seguidos. Intenta en un rato.' }, { status: 429 });
    const parsed = agendaEventSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 });

    const data = await cleanEventInput(user, parsed.data);
    const created = await prisma.agendaEvent.create({ data: { ...data, tenantId: user.tenantId, createdById: user.id } });
    const me = await getSessionUser();
    void notifyInvited({ ...user, name: me?.name || 'Alguien del equipo' }, created, created.attendeeIds);
    return NextResponse.json({ event: await loadEvent(created.id, user) }, { status: 201 });
  } catch (error) {
    if (error instanceof AgendaInputError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error('Agenda create error:', error);
    return NextResponse.json({ error: 'No se pudo guardar el evento' }, { status: 500 });
  }
}
