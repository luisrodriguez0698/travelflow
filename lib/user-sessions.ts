import { prisma } from './prisma';
import { publishToUser } from './realtime';
import { clientIp } from './client-ip';

/** Pais que agrega Cloudflare ("MX"); XX/T1 = desconocido o Tor */
const cfCountry = (v: string | undefined) => (v && /^[A-Z]{2}$/.test(v) && v !== 'XX' && v !== 'T1' ? v : undefined);

// Sesiones por usuario: cada inicio de sesion crea un registro con el equipo y el
// navegador. El JWT lleva su id (sid); en cada revision se confirma que siga vigente.

/** Sesiones activas como maximo por usuario: al pasarse se cierra la mas vieja. */
export const MAX_SESSIONS = 10;
/** Sin uso por mas de esto, la sesion se da por terminada (igual que el JWT). */
export const SESSION_IDLE_MS = 30 * 24 * 60 * 60 * 1000;
/** Cada cuanto se actualiza "ultima actividad" (no se escribe en cada clic). */
export const TOUCH_EVERY_MS = 5 * 60 * 1000;

type HeaderBag = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

function decode(v: string | undefined) {
  if (!v) return undefined;
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

/** Registra la sesion nueva y cierra las que pasen del maximo. Devuelve su id. */
export async function openUserSession(userId: string, tenantId: string, headers: HeaderBag): Promise<string | null> {
  const ua = one(headers['user-agent'])?.slice(0, 400);
  const ip = clientIp(headers);
  // Vercel agrega la ubicacion aproximada por IP (sin servicios externos)
  const location = [decode(one(headers['x-vercel-ip-city'])), one(headers['x-vercel-ip-country-region']), one(headers['x-vercel-ip-country']) || cfCountry(one(headers['cf-ipcountry']))]
    .filter(Boolean)
    .join(', ')
    .slice(0, 120);
  try {
    const row = await prisma.userSession.create({
      data: { userId, tenantId, userAgent: ua ?? null, ip: ip ?? null, location: location || null },
      select: { id: true },
    });
    // Mas de MAX_SESSIONS activas: se cierran las de menor actividad reciente
    const active = await prisma.userSession.findMany({
      where: { userId, revokedAt: null, lastSeenAt: { gt: new Date(Date.now() - SESSION_IDLE_MS) } },
      orderBy: { lastSeenAt: 'desc' },
      select: { id: true },
    });
    const extra = active.slice(MAX_SESSIONS).map((s) => s.id);
    if (extra.length) {
      await prisma.userSession.updateMany({ where: { id: { in: extra } }, data: { revokedAt: new Date() } });
      extra.forEach((sid) => publishToUser(userId, 'session', { reason: 'revoked', sid }));
    }
    // Limpieza ocasional: cerradas o vencidas hace mas de 30 dias
    if (Math.random() < 0.05) {
      const old = new Date(Date.now() - SESSION_IDLE_MS);
      void prisma.userSession
        .deleteMany({ where: { OR: [{ revokedAt: { lt: old } }, { lastSeenAt: { lt: old } }] } })
        .catch(() => undefined);
    }
    return row.id;
  } catch (error) {
    // Tabla aun no creada (falta prisma db push): el login sigue funcionando
    console.error('User session create failed:', error);
    return null;
  }
}

/** Cierra una sesion del usuario (debe ser suya). */
export async function revokeUserSession(userId: string, sid: string): Promise<boolean> {
  const res = await prisma.userSession.updateMany({ where: { id: sid, userId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (res.count) publishToUser(userId, 'session', { reason: 'revoked', sid });
  return res.count > 0;
}

/** Cierra todas menos la actual (incluye sesiones viejas sin registro). */
export async function revokeOtherSessions(userId: string, keepSid: string | null): Promise<number> {
  const now = new Date();
  const [res] = await prisma.$transaction([
    prisma.userSession.updateMany({ where: { userId, revokedAt: null, ...(keepSid ? { id: { not: keepSid } } : {}) }, data: { revokedAt: now } }),
    prisma.user.update({ where: { id: userId }, data: { sessionsResetAt: now } }),
  ]);
  publishToUser(userId, 'session', { reason: 'revoked', except: keepSid });
  return res.count;
}

export { describeDevice, type DeviceInfo } from './device-info';
