import webpush from 'web-push';
import { prisma } from './prisma';
import { inQuietHours, readNotifyPrefs, wantsPush, type NotifyCategory, type NotifyPrefs } from './notify-prefs';

webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || 'mailto:soporte@travelflow.app',
  process.env.VAPID_PUBLIC_KEY || '',
  process.env.VAPID_PRIVATE_KEY || ''
);

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  /** Mismo tag = reemplaza el aviso anterior en vez de apilar otro */
  tag?: string;
}

// Preferencias de cada usuario en memoria un momento (un mensaje puede avisar a varios a la vez)
const PREFS_TTL = 30_000;
const prefsCache = new Map<string, { at: number; prefs: NotifyPrefs }>();

export async function notifyPrefsOf(userId: string): Promise<NotifyPrefs> {
  const hit = prefsCache.get(userId);
  if (hit && Date.now() - hit.at < PREFS_TTL) return hit.prefs;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { notifyPrefs: true } }).catch(() => null);
  const prefs = readNotifyPrefs(user?.notifyPrefs);
  prefsCache.set(userId, { at: Date.now(), prefs });
  return prefs;
}
/** Al guardar sus preferencias: que apliquen al instante. */
export const forgetNotifyPrefs = (userId: string) => prefsCache.delete(userId);

async function deliver(subs: { id: string; endpoint: string; p256dh: string; auth: string }[], payload: PushPayload) {
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload));
      } catch (err: unknown) {
        // 404/410 = el equipo ya no acepta avisos (desinstalo, quito el permiso…)
        const status = (err as { statusCode?: number } | null)?.statusCode;
        if (status === 404 || status === 410) await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
      }
    })
  );
}

/**
 * Aviso al celular/PC de un usuario, si sus preferencias lo permiten.
 * Sin categoria (casos de sistema) siempre se manda, salvo en su horario de no molestar.
 */
export async function sendPushToUser(userId: string, payload: PushPayload, category?: NotifyCategory, opts: { mine?: boolean } = {}) {
  if (!allowed(await notifyPrefsOf(userId), category, opts)) return;
  const subs = await prisma.pushSubscription.findMany({ where: { userId } });
  if (subs.length) await deliver(subs, payload);
}

/** Con categoria: lo que eligio. Sin categoria: siempre, salvo su horario de no molestar. */
const allowed = (prefs: NotifyPrefs, category: NotifyCategory | undefined, opts: { mine?: boolean } = {}) =>
  category ? wantsPush(prefs, category, new Date(), opts) : !inQuietHours(prefs.quiet, new Date());

/** Aviso a todos los de la agencia que lo quieran (cada quien con sus preferencias). */
export async function sendPushToTenant(tenantId: string, payload: PushPayload, category?: NotifyCategory) {
  const subs = await prisma.pushSubscription.findMany({ where: { tenantId } });
  const byUser = new Map<string, typeof subs>();
  for (const s of subs) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s]);
  await Promise.all(
    [...byUser.entries()].map(async ([userId, list]) => {
      if (!allowed(await notifyPrefsOf(userId), category)) return;
      await deliver(list, payload);
    })
  );
}
