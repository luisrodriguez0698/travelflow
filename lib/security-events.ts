import type { Prisma } from '@prisma/client';
import { prismaBase } from './prisma';
import { clientIp } from './client-ip';
import { rateLimit } from './rate-limit';
import { platformAdminEmails } from './platform-core';
import { notifyPlatformAdmins } from './billing-notify';
import { sendBillingEmail } from './emails/billing-email';
import { SECURITY_RETENTION_DAYS, evaluateSpikes, securitySeverity, type SecurityEventType } from './security-shared';

// Registro de eventos de seguridad. Se usa prismaBase (sin la bitacora de la
// agencia): estos eventos son de la plataforma, no de lo que hace cada agencia.

type HeaderBag = Headers | Record<string, string | string[] | undefined> | undefined;

/** IP y navegador de la peticion (para el registro). */
export function requestMeta(headers: HeaderBag): { ip: string | null; userAgent: string | null } {
  const ip = clientIp(headers);
  let ua: string | undefined;
  if (headers && typeof (headers as Headers).get === 'function') ua = (headers as Headers).get('user-agent') ?? undefined;
  else if (headers) {
    const v = (headers as Record<string, string | string[] | undefined>)['user-agent'];
    ua = Array.isArray(v) ? v[0] : v;
  }
  return { ip: ip === 'local' ? null : ip, userAgent: ua?.slice(0, 300) ?? null };
}

export interface SecurityEventInput {
  type: SecurityEventType;
  tenantId?: string | null;
  userId?: string | null;
  email?: string | null;
  headers?: HeaderBag;
  details?: Prisma.InputJsonValue;
  /**
   * Registrar una sola vez cada 15 min por esta clave (ej. "bloqueado:correo").
   * Mientras alguien sigue intentando estando bloqueado no se llena la tabla.
   */
  onceKey?: string;
}

/** Por tipo y por minuto: en un ataque masivo se guarda una muestra, no millones de filas. */
const MAX_PER_TYPE_PER_MINUTE = 300;

/** Guarda el evento. Nunca lanza error ni detiene lo que se estaba haciendo. */
export async function logSecurityEvent(input: SecurityEventInput): Promise<void> {
  try {
    if (input.onceKey && !rateLimit(`seclog-once:${input.onceKey}`, 1, 15 * 60 * 1000).allowed) return;
    if (!rateLimit(`seclog-type:${input.type}`, MAX_PER_TYPE_PER_MINUTE, 60 * 1000).allowed) return;
    const meta = requestMeta(input.headers);
    await prismaBase.securityEvent.create({
      data: {
        type: input.type,
        severity: securitySeverity(input.type),
        tenantId: input.tenantId ?? null,
        userId: input.userId ?? null,
        email: input.email?.trim().toLowerCase().slice(0, 200) || null,
        ip: meta.ip,
        userAgent: meta.userAgent,
        details: input.details,
      },
    });
  } catch (error) {
    console.error('Security event could not be saved:', error);
  }
}

// ── Alertas ──────────────────────────────────────────────────────────────────

/** La misma alerta no se repite antes de esto (el panel muestra el detalle). */
const ALERT_COOLDOWN_MS = 60 * 60 * 1000;

/**
 * Revisa los ultimos 15 minutos y avisa al dueño de NIIX (correo + aviso en la
 * app) si algo se sale de lo normal. La corre el programador cada 5 minutos.
 */
export async function runSecurityAlerts(now: Date = new Date()): Promise<number> {
  const recent = await prismaBase.securityEvent.findMany({
    where: { createdAt: { gte: new Date(now.getTime() - 15 * 60 * 1000) }, type: { not: 'SECURITY_ALERT' } },
    select: { type: true, ip: true, email: true, tenantId: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: 5000,
  });
  if (recent.length === 0) return 0;

  let sent = 0;
  for (const alert of evaluateSpikes(recent, now)) {
    const already = await prismaBase.securityEvent.findFirst({
      where: { type: 'SECURITY_ALERT', createdAt: { gte: new Date(now.getTime() - ALERT_COOLDOWN_MS) }, details: { path: ['rule'], equals: alert.rule } },
      select: { id: true },
    });
    if (already) continue;

    const tenant = alert.tenantId ? await prismaBase.tenant.findUnique({ where: { id: alert.tenantId }, select: { name: true } }) : null;
    const detail = tenant ? `${alert.detail} Agencia: ${tenant.name}.` : alert.detail;
    await prismaBase.securityEvent.create({
      data: { type: 'SECURITY_ALERT', severity: 'critical', tenantId: alert.tenantId, details: { rule: alert.rule, title: alert.title, detail } },
    });
    sent++;

    const url = alert.tenantId ? `/admin/seguridad?tenant=${alert.tenantId}` : '/admin/seguridad';
    await notifyPlatformAdmins({ title: `Seguridad: ${alert.title}`, body: detail, url }).catch(() => undefined);
    for (const to of platformAdminEmails()) {
      await sendBillingEmail({
        to,
        subject: `Alerta de seguridad en NIIX: ${alert.title}`,
        heading: alert.title,
        paragraphs: [
          detail,
          'Revisa el panel de seguridad: ahí ves las IPs, las cuentas y las agencias involucradas.',
          'Los bloqueos automáticos ya están actuando. Si ves una IP sospechosa constante, puedes bloquearla en Cloudflare.',
        ],
        ctaLabel: 'Abrir panel de seguridad',
        ctaPath: url,
        tone: 'warn',
      }).catch((error) => console.error('Security alert email failed:', error));
    }
  }
  return sent;
}

/** Borra los eventos de mas de 90 dias. */
export async function purgeSecurityEvents(now: Date = new Date()): Promise<void> {
  await prismaBase.securityEvent.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - SECURITY_RETENTION_DAYS * 24 * 60 * 60 * 1000) } },
  });
}
