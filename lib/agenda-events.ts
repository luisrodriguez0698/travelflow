// Guardar eventos de la Agenda: valida que invitados, cliente y proveedor sean de
// la misma agencia (y que la persona pueda ver a ese cliente) antes de escribir.

import { prisma } from './prisma';
import { getAccess } from './access';
import { notifyUsers } from './activity';
import { EVENT_KINDS, type AgendaEventInput } from './agenda';
import type { AgendaUser } from './agenda-server';

export class AgendaInputError extends Error {}

const fmtWhen = (d: Date, allDay: boolean) =>
  d.toLocaleString('es-MX', { timeZone: 'America/Mexico_City', weekday: 'short', day: 'numeric', month: 'short', ...(allDay ? {} : { hour: 'numeric', minute: '2-digit' }) });

/** Datos listos para prisma (o lanza AgendaInputError con un mensaje claro). */
export async function cleanEventInput(user: AgendaUser, input: AgendaEventInput) {
  if (input.kind === 'DAY_OFF' && !user.isAdmin) throw new AgendaInputError('Solo quien administra la agencia puede marcar asuetos.');

  const attendeeIds = [...new Set(input.attendeeIds.filter((id) => id !== user.id))];
  if (attendeeIds.length) {
    const found = await prisma.user.count({ where: { id: { in: attendeeIds }, tenantId: user.tenantId, deletedAt: null } });
    if (found !== attendeeIds.length) throw new AgendaInputError('Alguno de los invitados ya no está en el equipo.');
  }

  let clientId: string | null = null;
  if (input.clientId) {
    const access = await getAccess('clientes');
    const client = access ? await prisma.client.findFirst({ where: { id: input.clientId, ...access.clientScope }, select: { id: true } }) : null;
    if (!client) throw new AgendaInputError('No encontramos a ese cliente.');
    clientId = client.id;
  }

  let supplierId: string | null = null;
  if (input.supplierId) {
    const supplier = await prisma.supplier.findFirst({ where: { id: input.supplierId, tenantId: user.tenantId }, select: { id: true } });
    if (!supplier) throw new AgendaInputError('No encontramos a ese proveedor.');
    supplierId = supplier.id;
  }

  const dayOff = input.kind === 'DAY_OFF';
  return {
    title: input.title,
    kind: input.kind,
    startsAt: new Date(input.startsAt),
    endsAt: new Date(input.endsAt),
    allDay: dayOff || input.allDay,
    location: input.location?.trim() || null,
    meetingUrl: input.meetingUrl?.trim() || null,
    notes: input.notes?.trim() || null,
    // Un asueto es de toda la agencia y no lleva aviso
    visibility: dayOff ? 'TEAM' : input.visibility,
    attendeeIds: dayOff ? [] : attendeeIds,
    clientId,
    supplierId,
    remindMinutes: dayOff ? null : input.remindMinutes,
  };
}

/** Aviso a quienes acaban de invitar (no al que creo el evento). */
export async function notifyInvited(user: AgendaUser & { name: string }, event: { id: string; title: string; kind: string; startsAt: Date; allDay: boolean }, userIds: string[]) {
  const ids = userIds.filter((id) => id !== user.id);
  if (!ids.length) return;
  const emoji = EVENT_KINDS[event.kind as keyof typeof EVENT_KINDS]?.emoji ?? '📅';
  await notifyUsers({
    tenantId: user.tenantId,
    actorName: user.name,
    userIds: ids,
    type: 'AGENDA',
    title: `${emoji} ${user.name} te invitó: ${event.title}`,
    body: fmtWhen(event.startsAt, event.allDay),
    url: `/agenda?evento=${event.id}`,
  });
}

/** Recordatorios: revisa cada minuto los eventos que estan por empezar. Idempotente (remindedAt). */
export async function runAgendaReminders(now = new Date()): Promise<void> {
  const horizon = new Date(now.getTime() + 7 * 86_400_000);
  const due = await prisma.agendaEvent.findMany({
    where: { remindedAt: null, remindMinutes: { not: null }, startsAt: { gt: new Date(now.getTime() - 10 * 60_000), lte: horizon } },
    select: { id: true, tenantId: true, title: true, kind: true, startsAt: true, allDay: true, remindMinutes: true, createdById: true, attendeeIds: true, meetingUrl: true },
    take: 500,
  });
  for (const e of due) {
    if (e.startsAt.getTime() - (e.remindMinutes ?? 0) * 60_000 > now.getTime()) continue;
    // Se marca primero: si dos servidores corren a la vez, solo uno avisa
    const claimed = await prisma.agendaEvent.updateMany({ where: { id: e.id, remindedAt: null }, data: { remindedAt: now } });
    if (claimed.count === 0) continue;
    const emoji = EVENT_KINDS[e.kind as keyof typeof EVENT_KINDS]?.emoji ?? '📅';
    const mins = Math.round((e.startsAt.getTime() - now.getTime()) / 60_000);
    const when = mins <= 1 ? 'empieza ya' : mins < 60 ? `en ${mins} min` : `el ${fmtWhen(e.startsAt, e.allDay)}`;
    await notifyUsers({
      tenantId: e.tenantId,
      actorName: 'Agenda',
      userIds: [e.createdById, ...e.attendeeIds],
      type: 'AGENDA',
      title: `${emoji} ${e.title}`,
      body: `${when[0].toUpperCase()}${when.slice(1)}${e.meetingUrl ? ' · toca para entrar a la reunión' : ''}`,
      url: `/agenda?evento=${e.id}`,
    });
  }
}
