import { prisma } from './prisma';
import { publishToTenant, publishToUser } from './realtime';

// Vista compartida con soporte: mientras soporte ve una agencia (con su permiso),
// cada lado ve el cursor del otro, en que pantalla esta y sus clics ("mira aqui").
// Solo en memoria y solo de paso: no se guarda nada. Sin soporte activo, las
// posiciones de la agencia no salen a ningun lado.

export interface CobrowsePosition {
  path: string;
  /** 0..1 del ancho del contenido; null = fuera del contenido (menu, otra ventana) */
  x: number | null;
  /** px desde arriba del contenido */
  y: number | null;
  click?: boolean;
}

export interface CobrowseMessage extends CobrowsePosition {
  role: 'support' | 'agency';
  id: string;
  name: string;
  leave?: boolean;
  /** La agencia quito el permiso: soporte sale en ese momento */
  revoked?: boolean;
}

interface SupportSession {
  userId: string;
  name: string;
  path: string;
  lastSeen: number;
}

/** Sin noticias de soporte en este tiempo = ya no esta viendo. */
export const COBROWSE_STALE_MS = 45_000;

const g = globalThis as unknown as { __niixCobrowse?: Map<string, SupportSession> };
const sessions: Map<string, SupportSession> = g.__niixCobrowse ?? new Map();
g.__niixCobrowse = sessions;

const fresh = (s: SupportSession | undefined): s is SupportSession => !!s && Date.now() - s.lastSeen < COBROWSE_STALE_MS;

// ¿La agencia sigue dando permiso? Se consulta a lo mucho cada 20 s por agencia
const ACCESS_CACHE_MS = 20_000;
const accessCache = new Map<string, { until: number; checkedAt: number }>();

export async function supportAllowed(tenantId: string): Promise<boolean> {
  const hit = accessCache.get(tenantId);
  if (hit && Date.now() - hit.checkedAt < ACCESS_CACHE_MS) return hit.until > Date.now();
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { supportAccessUntil: true } });
  const until = t?.supportAccessUntil?.getTime() ?? 0;
  accessCache.set(tenantId, { until, checkedAt: Date.now() });
  return until > Date.now();
}

/** La agencia quito el permiso: se corta la vista compartida y soporte sale de inmediato. */
export function endCobrowse(tenantId: string) {
  accessCache.delete(tenantId);
  const s = sessions.get(tenantId);
  sessions.delete(tenantId);
  if (s) {
    publishToTenant(tenantId, 'cobrowse', { role: 'support', id: s.userId, name: s.name, path: s.path, x: null, y: null, leave: true, revoked: true } satisfies CobrowseMessage);
  }
}

/** Soporte se movio (o avisa que sigue ahi): lo ve toda la agencia conectada. */
export function supportMoved(tenantId: string, user: { id: string; name: string }, pos: CobrowsePosition & { leave?: boolean }) {
  if (pos.leave) sessions.delete(tenantId);
  else sessions.set(tenantId, { userId: user.id, name: user.name, path: pos.path, lastSeen: Date.now() });
  publishToTenant(tenantId, 'cobrowse', { ...pos, role: 'support', id: user.id, name: user.name } satisfies CobrowseMessage);
}

/** Alguien de la agencia se movio: solo le llega a soporte, y solo si esta viendo ahora. */
export function agencyMoved(tenantId: string, user: { id: string; name: string }, pos: CobrowsePosition): SupportSession | null {
  const s = sessions.get(tenantId);
  if (!fresh(s)) {
    sessions.delete(tenantId);
    return null;
  }
  if (s.userId !== user.id) publishToUser(s.userId, 'cobrowse', { ...pos, role: 'agency', id: user.id, name: user.name } satisfies CobrowseMessage);
  return s;
}
