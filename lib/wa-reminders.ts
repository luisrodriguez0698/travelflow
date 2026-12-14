import { prisma } from './prisma';
import { bookingDestination } from './booking-destination';
import { startOfTodayMx } from './dashboard-today';
import { inboxEnabled, sendTemplateTo } from './inbox';
import { MetaError } from './meta';
import { monthStartMx, WA_TEMPLATE_KEYS, waNumber, type WaTemplateKey } from './inbox-shared';

export { monthStartMx };

// Avisos automaticos por WhatsApp (plantillas aprobadas por Meta, categoria Utility).
// Cada envio cuenta en el limite mensual del plan (Plan.maxWaMessages). El limite
// se reinicia el dia 1 y NO se acumula lo que no se uso.

export const WA_API_CHANNEL = 'WHATSAPP_API';
const TIME_ZONE = 'America/Mexico_City';
const DAY = 86_400_000;
const OVERDUE_EVERY_DAYS = 3;


export interface WaQuota {
  used: number;
  /** null = sin limite */
  limit: number | null;
  resetsAt: string;
}

/** Mensajes automaticos usados este mes y el limite del plan. */
export async function waQuota(tenantId: string, now = new Date()): Promise<WaQuota> {
  const start = monthStartMx(now);
  const [used, sub] = await Promise.all([
    prisma.followUp.count({ where: { tenantId, channel: WA_API_CHANNEL, createdAt: { gte: start } } }),
    prisma.subscription.findUnique({ where: { tenantId }, select: { plan: { select: { maxWaMessages: true } } } }),
  ]);
  const next = new Date(start);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { used, limit: sub?.plan?.maxWaMessages ?? null, resetsAt: next.toISOString() };
}

const money = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const dateText = (d: Date) => d.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: TIME_ZONE });
const fill = (sample: string, params: string[]) => sample.replace(/\{\{(\d)\}\}/g, (_, i) => params[Number(i) - 1] ?? '');

/** Solo en horario razonable (9:00 a 20:00 en Mexico). */
function inSendingHours(now: Date) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hour: 'numeric', hourCycle: 'h23' }).format(now));
  return hour >= 9 && hour < 20;
}

/** Recordatorios de abonos (por vencer y vencidos). Idempotente: lo corre el programador interno. */
export async function runWaPaymentReminders(now = new Date()): Promise<void> {
  if (!inSendingHours(now)) return;
  const tenants = await prisma.tenant.findMany({
    where: { waAutoReminders: true, isDemo: false, channelConnections: { some: { channel: 'WHATSAPP', status: 'ACTIVE' } } },
    select: { id: true },
  });
  for (const t of tenants) {
    try {
      await remindTenant(t.id, now);
    } catch (error) {
      console.error('WA reminders failed for tenant', t.id, error);
    }
  }
}

async function remindTenant(tenantId: string, now: Date) {
  if (!(await inboxEnabled(tenantId))) return;
  const templates = await prisma.waTemplate.findMany({ where: { tenantId } });
  const byKey = new Map(templates.map((t) => [t.key, t]));
  if (!byKey.size) return;

  const quota = await waQuota(tenantId, now);
  let left = quota.limit == null ? Infinity : quota.limit - quota.used;
  if (left <= 0) return;

  const connections = await prisma.channelConnection.findMany({ where: { tenantId, channel: 'WHATSAPP', status: 'ACTIVE' } });
  const fallback = connections.find((c) => c.isDefault) ?? null;
  const senderFor = (sellerId: string | null) => connections.find((c) => sellerId && c.ownerUserId === sellerId) ?? fallback;

  const today = startOfTodayMx(now);
  const soon = new Date(today.getTime() + 2 * DAY);
  const plans = await prisma.paymentPlan.findMany({
    where: {
      status: { in: ['PENDING', 'OVERDUE'] },
      dueDate: { lt: soon },
      booking: { tenantId, type: 'SALE', status: { not: 'CANCELLED' }, client: { whatsappOptIn: true, phone: { not: null } } },
    },
    include: {
      booking: {
        select: {
          createdBy: true,
          client: { select: { fullName: true, phone: true } },
          destination: { select: { name: true } },
          items: { select: { type: true, flightDestination: true, direction: true, destination: { select: { name: true } }, hotel: { select: { destination: { select: { name: true } } } } } },
        },
      },
    },
    orderBy: { dueDate: 'asc' },
    take: 200,
  });
  if (!plans.length) return;

  const sent = await prisma.followUp.findMany({
    where: { tenantId, channel: WA_API_CHANNEL, refId: { in: plans.map((p) => p.id) } },
    select: { refId: true, key: true, createdAt: true },
  });

  for (const p of plans) {
    if (left <= 0) break;
    const key: WaTemplateKey = p.dueDate < today ? 'PAYMENT_OVERDUE' : 'PAYMENT_DUE';
    const tpl = byKey.get(key);
    if (!tpl) continue;
    const prev = sent.filter((s) => s.refId === p.id && s.key === key);
    if (key === 'PAYMENT_DUE' && prev.length) continue;
    if (key === 'PAYMENT_OVERDUE' && prev.some((s) => now.getTime() - s.createdAt.getTime() < OVERDUE_EVERY_DAYS * DAY)) continue;

    const balance = p.amount - p.paidAmount;
    const to = waNumber(p.booking.client.phone);
    const conn = senderFor(p.booking.createdBy);
    if (balance <= 0.5 || !to || !conn) continue;

    const firstName = p.booking.client.fullName.trim().split(/\s+/)[0] || 'Hola';
    const params = [firstName, money(balance), bookingDestination(p.booking).name || 'tu viaje', dateText(p.dueDate)];
    try {
      await sendTemplateTo(conn, to, { name: tpl.metaName, language: tpl.language, params, preview: fill(WA_TEMPLATE_KEYS[key].sample, params) }, p.booking.client.fullName);
      await prisma.followUp.create({ data: { tenantId, key, refId: p.id, userId: null, channel: WA_API_CHANNEL } });
      left--;
    } catch (error) {
      const msg = error instanceof MetaError ? error.message : String(error);
      console.error('WA reminder failed', p.id, msg);
      // Plantilla mal configurada o token vencido: se avisa en Conexiones y se para por hoy
      if (error instanceof MetaError && (error.code === 132001 || error.code === 190)) {
        await prisma.channelConnection.update({ where: { id: conn.id }, data: { lastError: msg, ...(error.code === 190 ? { status: 'ERROR' } : {}) } });
        return;
      }
    }
  }
}
