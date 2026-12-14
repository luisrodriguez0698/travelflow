import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canManageShared, InboxError } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { forgetInboxSettings, getInboxSettings } from '@/lib/inbox-settings';
import { DEFAULT_AWAY_TEXT, isOpen, nextOpeningLabel, TIMEZONES } from '@/lib/inbox-hours';

export const dynamic = 'force-dynamic';

// Horario de atencion, respuesta fuera de horario y reparto de chats nuevos
export async function GET() {
  try {
    const access = await inboxAccess();
    const [settings, team] = await Promise.all([
      getInboxSettings(access.tenantId),
      prisma.user.findMany({ where: { tenantId: access.tenantId, deletedAt: null, isActive: true }, select: { id: true, name: true, email: true }, orderBy: { name: 'asc' } }),
    ]);
    return NextResponse.json({
      settings,
      openNow: isOpen(settings.hours, settings.timezone),
      nextOpening: nextOpeningLabel(settings.hours, settings.timezone),
      team: team.map((u) => ({ id: u.id, name: u.name?.trim() || u.email.split('@')[0] })),
      canManage: canManageShared(access),
    });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo cargar el horario');
  }
}

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida');
const schema = z.object({
  hoursEnabled: z.boolean(),
  timezone: z.enum(TIMEZONES.map(([tz]) => tz) as [string, ...string[]]),
  hours: z
    .array(z.object({ day: z.number().int().min(0).max(6), open: HHMM, close: HHMM, closed: z.boolean() }))
    .length(7)
    .refine((list) => new Set(list.map((d) => d.day)).size === 7, 'Faltan días')
    .refine((list) => list.every((d) => d.closed || d.close > d.open), 'La hora de cierre debe ser después de la de apertura'),
  awayText: z.string().trim().max(1000, 'Máximo 1000 letras'),
  autoAssign: z.enum(['OFF', 'ROUND_ROBIN']),
  assignPool: z.array(z.string().min(1).max(40)).max(100),
});

export async function PUT(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    if (!canManageShared(access)) throw new InboxError('Solo quien administra la agencia puede cambiar el horario y el reparto.', 403);
    const input = schema.parse(await request.json().catch(() => null));
    // Solo personas activas de esta agencia, sin repetir y en el orden elegido
    const valid = await prisma.user.findMany({ where: { tenantId: access.tenantId, id: { in: input.assignPool }, deletedAt: null, isActive: true }, select: { id: true } });
    const ok = new Set(valid.map((u) => u.id));
    const pool = [...new Set(input.assignPool)].filter((id) => ok.has(id));
    if (input.autoAssign === 'ROUND_ROBIN' && !pool.length) throw new InboxError('Elige al menos a una persona para el reparto.');
    const data = {
      hoursEnabled: input.hoursEnabled,
      timezone: input.timezone,
      hours: input.hours,
      awayText: input.awayText || DEFAULT_AWAY_TEXT,
      autoAssign: input.autoAssign,
      assignPool: pool,
    };
    await prisma.inboxSettings.upsert({ where: { tenantId: access.tenantId }, create: { tenantId: access.tenantId, ...data }, update: data });
    forgetInboxSettings(access.tenantId);
    const settings = await getInboxSettings(access.tenantId);
    return NextResponse.json({ settings, openNow: isOpen(settings.hours, settings.timezone), nextOpening: nextOpeningLabel(settings.hours, settings.timezone) });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo guardar el horario');
  }
}
