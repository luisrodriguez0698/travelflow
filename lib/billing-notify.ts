import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { notifyUsers, usersWithPermission } from './activity';
import { platformAdminEmails, getPlatformSettings } from './platform-core';
import { effectivePrice, formatMoney } from './plans';
import { sendBillingEmail } from './emails/billing-email';

// Avisos de la suscripcion: a la agencia (campanita + push + correo) y al dueño
// de la plataforma (campanita + push). Nunca lanzan error.

interface TenantNotice {
  title: string;
  body: string;
  url?: string;
  email?: { subject: string; heading: string; paragraphs: string[]; ctaLabel: string; tone?: 'info' | 'warn' | 'danger' | 'success' };
}

/** A quienes administran la agencia (permiso de Configuracion) y al correo de la agencia. */
export async function notifyTenantAdmins(tenantId: string, n: TenantNotice): Promise<void> {
  try {
    const [userIds, tenant] = await Promise.all([
      usersWithPermission(tenantId, 'configuracion'),
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { email: true } }),
    ]);
    await notifyUsers({ tenantId, actorName: 'TravelFlow', userIds, type: 'UPDATE', title: n.title, body: n.body, url: n.url ?? '/cuenta' });
    if (n.email && tenant?.email) await sendBillingEmail({ to: tenant.email, ctaPath: n.url ?? '/cuenta', ...n.email });
  } catch (error) {
    console.error('Tenant billing notice failed:', error);
  }
}

/** Al dueño de la plataforma (usuarios cuyo correo esta en PLATFORM_ADMINS). */
export async function notifyPlatformAdmins(n: { title: string; body: string; url: string }): Promise<void> {
  try {
    const emails = platformAdminEmails();
    if (emails.length === 0) return;
    const admins = await prisma.user.findMany({
      where: { deletedAt: null, isActive: true, OR: emails.map((e) => ({ email: { equals: e, mode: 'insensitive' as const } })) },
      select: { id: true, tenantId: true },
    });
    const byTenant = new Map<string, string[]>();
    for (const a of admins) byTenant.set(a.tenantId, [...(byTenant.get(a.tenantId) ?? []), a.id]);
    for (const [tenantId, userIds] of byTenant) {
      await notifyUsers({ tenantId, actorName: 'Plataforma', userIds, type: 'UPDATE', title: n.title, body: n.body, url: n.url });
    }
  } catch (error) {
    console.error('Platform notice failed:', error);
  }
}

/** Marca un recordatorio como enviado; false si ya se habia enviado. */
export async function claim(tenantId: string, key: string): Promise<boolean> {
  try {
    await prisma.subscriptionReminder.create({ data: { tenantId, key } });
    return true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return false;
    throw error;
  }
}

const DAY = 86_400_000;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const fmtDay = (d: Date) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long' }).format(d);

/** Recordatorios de prueba y pago. Lo corre el programador interno cada hora; no repite avisos. */
export async function runSubscriptionReminders(): Promise<void> {
  const settings = await getPlatformSettings(true);
  if (!settings.billingEnabled) return;
  const subs = await prisma.subscription.findMany({
    where: { status: { in: ['TRIAL', 'PENDING', 'ACTIVE', 'PAST_DUE'] }, billingMode: { not: 'NONE' } },
    include: { plan: true, tenant: { select: { name: true } } },
  });
  const now = Date.now();

  for (const sub of subs) {
    try {
      const amount = formatMoney(effectivePrice(sub), sub.plan?.currency);
      const planName = sub.plan?.name ?? 'tu plan';
      const agency = sub.tenant.name;

      // ── Prueba ──
      if (sub.status === 'TRIAL' && sub.trialEndsAt) {
        const end = sub.trialEndsAt;
        const left = (end.getTime() - now) / DAY;
        const k = dayKey(end);
        const payHint = sub.billingMode === 'STRIPE' ? 'Agrega tu tarjeta para seguir sin interrupciones.' : 'Realiza tu pago para seguir sin interrupciones.';
        if (left > 0 && left <= 1 && (await claim(sub.tenantId, `trial-1:${k}`))) {
          await notifyTenantAdmins(sub.tenantId, {
            title: '⏰ Tu prueba termina mañana',
            body: `Tu prueba de TravelFlow termina el ${fmtDay(end)}. ${payHint}`,
            email: { subject: 'Tu prueba de TravelFlow termina mañana', heading: 'Tu prueba termina mañana', paragraphs: [`Hola, ${agency}. Tu periodo de prueba del plan ${planName} termina el ${fmtDay(end)}.`, `${payHint} El plan cuesta ${amount}.`], ctaLabel: 'Ver mi plan', tone: 'warn' },
          });
        } else if (left > 1 && left <= 3 && (await claim(sub.tenantId, `trial-3:${k}`))) {
          await notifyTenantAdmins(sub.tenantId, {
            title: '⏳ Tu prueba termina pronto',
            body: `Te quedan ${Math.ceil(left)} días de prueba (hasta el ${fmtDay(end)}). ${payHint}`,
            email: { subject: `Te quedan ${Math.ceil(left)} días de prueba en TravelFlow`, heading: `Te quedan ${Math.ceil(left)} días de prueba`, paragraphs: [`Hola, ${agency}. Tu prueba del plan ${planName} termina el ${fmtDay(end)}.`, `${payHint} El plan cuesta ${amount}.`], ctaLabel: 'Ver mi plan' },
          });
        } else if (left <= 0 && (await claim(sub.tenantId, `trial-ended:${k}`))) {
          await notifyTenantAdmins(sub.tenantId, {
            title: '🔒 Terminó tu prueba',
            body: `Tu prueba terminó. Tienes ${settings.graceDays} días de tolerancia para pagar (${amount}); después se pausará la cuenta. Tus datos están guardados.`,
            email: { subject: 'Terminó tu prueba de TravelFlow', heading: 'Terminó tu periodo de prueba', paragraphs: [`Hola, ${agency}. Tu prueba del plan ${planName} terminó el ${fmtDay(end)}.`, `Tienes ${settings.graceDays} días de tolerancia para pagar (${amount}). Después se pausará la cuenta hasta que se registre el pago; tus datos quedan guardados.`], ctaLabel: 'Pagar mi plan', tone: 'danger' },
          });
          await notifyPlatformAdmins({ title: '⌛ Terminó una prueba', body: `${agency} terminó su prueba de ${planName} sin pagar.`, url: `/admin/agencias/${sub.tenantId}` });
        }
        continue;
      }

      // ── Falta el primer pago ──
      if (sub.status === 'PENDING') {
        if (now - sub.startedAt.getTime() > DAY && (await claim(sub.tenantId, `pending:${dayKey(sub.startedAt)}`))) {
          await notifyTenantAdmins(sub.tenantId, {
            title: '💳 Falta tu primer pago',
            body: `Falta el pago de tu plan ${planName} (${amount}). Tienes ${settings.graceDays} días de tolerancia desde tu registro; después se pausará la cuenta.`,
            email: { subject: 'Falta tu primer pago en TravelFlow', heading: 'Falta tu primer pago', paragraphs: [`Hola, ${agency}. Tu cuenta está lista; solo falta el pago de tu plan ${planName} (${amount}).`, `Tienes ${settings.graceDays} días de tolerancia desde tu registro. Después se pausará la cuenta hasta que se registre el pago.`], ctaLabel: 'Pagar mi plan', tone: 'warn' },
          });
        }
        continue;
      }

      // ── Activa / atrasada ──
      if (!sub.currentPeriodEnd) continue;
      const due = sub.currentPeriodEnd;
      const toDue = (due.getTime() - now) / DAY;
      const k = dayKey(due);
      const blockAt = due.getTime() + settings.graceDays * DAY;

      if (now > blockAt) {
        if (await claim(sub.tenantId, `blocked:${k}`)) {
          await notifyTenantAdmins(sub.tenantId, {
            title: '🔒 Tu cuenta se pausó por falta de pago',
            body: `El pago de ${amount} venció el ${fmtDay(due)}. Paga para volver a entrar; tus datos están guardados.`,
            email: { subject: 'Tu cuenta de TravelFlow se pausó', heading: 'Tu cuenta se pausó por falta de pago', paragraphs: [`Hola, ${agency}. El pago de tu plan ${planName} (${amount}) venció el ${fmtDay(due)}.`, 'Tus datos están guardados. En cuanto se registre tu pago vuelves a entrar.'], ctaLabel: 'Pagar mi plan', tone: 'danger' },
          });
          await notifyPlatformAdmins({ title: '🔒 Agencia bloqueada por pago', body: `${agency} no pagó ${amount} (venció el ${fmtDay(due)}).`, url: `/admin/agencias/${sub.tenantId}` });
        }
        continue;
      }

      if (sub.billingMode === 'STRIPE') {
        // Stripe cobra solo: solo se avisa si el cobro fallo (lo marca el webhook)
        continue;
      }

      if (now > due.getTime()) {
        if (await claim(sub.tenantId, `overdue:${k}`)) {
          const days = settings.graceDays;
          await notifyTenantAdmins(sub.tenantId, {
            title: '⚠️ Tu pago está vencido',
            body: `El pago de ${amount} venció el ${fmtDay(due)}. Tienes ${days} días antes de que se pause la cuenta.`,
            email: { subject: 'Tu pago de TravelFlow está vencido', heading: 'Tu pago está vencido', paragraphs: [`Hola, ${agency}. El pago de tu plan ${planName} (${amount}) venció el ${fmtDay(due)}.`, `Tienes ${days} días para pagar antes de que la cuenta se pause.`], ctaLabel: 'Pagar mi plan', tone: 'danger' },
          });
        }
      } else if (toDue <= 1 && (await claim(sub.tenantId, `due-1:${k}`))) {
        await notifyTenantAdmins(sub.tenantId, {
          title: '📅 Tu pago vence mañana',
          body: `Tu plan ${planName} (${amount}) vence el ${fmtDay(due)}.`,
          email: { subject: 'Tu pago de TravelFlow vence mañana', heading: 'Tu pago vence mañana', paragraphs: [`Hola, ${agency}. El pago de tu plan ${planName} (${amount}) vence el ${fmtDay(due)}.`], ctaLabel: 'Ver cómo pagar', tone: 'warn' },
        });
      } else if (toDue > 1 && toDue <= 3 && (await claim(sub.tenantId, `due-3:${k}`))) {
        await notifyTenantAdmins(sub.tenantId, {
          title: '📅 Tu pago vence pronto',
          body: `Tu plan ${planName} (${amount}) vence el ${fmtDay(due)}.`,
          email: { subject: `Tu pago de TravelFlow vence el ${fmtDay(due)}`, heading: 'Tu pago vence pronto', paragraphs: [`Hola, ${agency}. El pago de tu plan ${planName} (${amount}) vence el ${fmtDay(due)}.`], ctaLabel: 'Ver cómo pagar' },
        });
      }
    } catch (error) {
      console.error('Subscription reminder failed for tenant', sub.tenantId, error);
    }
  }
}
