import { prisma } from '@/lib/prisma';
import { DEFAULT_AWAY_TEXT, DEFAULT_HOURS, nextInTurn, parseHours, type DayHours } from '@/lib/inbox-hours';

export interface InboxSettingsDTO {
  hoursEnabled: boolean;
  timezone: string;
  hours: DayHours[];
  awayText: string;
  autoAssign: 'OFF' | 'ROUND_ROBIN';
  assignPool: string[];
}

export const DEFAULT_SETTINGS: InboxSettingsDTO = {
  hoursEnabled: false,
  timezone: 'America/Mexico_City',
  hours: DEFAULT_HOURS,
  awayText: DEFAULT_AWAY_TEXT,
  autoAssign: 'OFF',
  assignPool: [],
};

// El webhook lo consulta en cada mensaje: se guarda 30 s en memoria
const cache = new Map<string, { at: number; value: InboxSettingsDTO }>();
const TTL = 30_000;

export async function getInboxSettings(tenantId: string): Promise<InboxSettingsDTO> {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const row = await prisma.inboxSettings.findUnique({ where: { tenantId } });
  const value: InboxSettingsDTO = row
    ? {
        hoursEnabled: row.hoursEnabled,
        timezone: row.timezone,
        hours: parseHours(row.hours),
        awayText: row.awayText ?? DEFAULT_AWAY_TEXT,
        autoAssign: row.autoAssign === 'ROUND_ROBIN' ? 'ROUND_ROBIN' : 'OFF',
        assignPool: row.assignPool,
      }
    : DEFAULT_SETTINGS;
  cache.set(tenantId, { at: Date.now(), value });
  return value;
}

export const forgetInboxSettings = (tenantId: string) => cache.delete(tenantId);

/**
 * Siguiente asesor en turno para un chat nuevo de un canal de la agencia.
 * Se salta a quien ya no esta activo y a quien esta de vacaciones o con permiso
 * hoy (si todos estan fuera, reparte entre los activos). Guarda a quien le toco.
 */
export async function takeTurn(tenantId: string, pool: string[]): Promise<string | null> {
  if (!pool.length) return null;
  const active = await prisma.user.findMany({ where: { tenantId, id: { in: pool }, deletedAt: null, isActive: true }, select: { id: true } });
  const ok = new Set(active.map((u) => u.id));
  const inPool = pool.filter((id) => ok.has(id));
  const { absentUserIds } = await import('./team-server');
  const away = await absentUserIds(tenantId);
  const present = inPool.filter((id) => !away.has(id));
  const order = present.length ? present : inPool;
  if (!order.length) return null;
  const row = await prisma.inboxSettings.findUnique({ where: { tenantId }, select: { lastAssigned: true } });
  const next = nextInTurn(order, row?.lastAssigned ?? null);
  if (next) await prisma.inboxSettings.update({ where: { tenantId }, data: { lastAssigned: next } }).catch(() => undefined);
  return next;
}
