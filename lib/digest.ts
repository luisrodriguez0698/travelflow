import { prisma } from './prisma';
import { permissionsOf, formatMoney } from './activity';
import { can } from './permissions';
import { claim } from './billing-notify';
import { sendBillingEmail } from './emails/billing-email';

// Resumen por correo (semanal y/o mensual) que configura quien administra la
// agencia. Cada destinatario recibe solo los apartados que su rol le deja ver,
// y con "solo lo suyo" solo sus propias ventas, prospectos y cuentas.

export { DIGEST_SECTIONS, DIGEST_SECTION_KEYS, DEFAULT_DIGEST_SECTIONS, DIGEST_AUDIENCES } from './digest-sections';
export type { DigestSectionKey, DigestAudience } from './digest-sections';
import { DIGEST_SECTIONS } from './digest-sections';

type Kind = 'weekly' | 'monthly';

const DAY = 86_400_000;
// Mexico centro no tiene horario de verano desde 2022: UTC-6 fijo
const TZ_OFFSET = 6 * 60 * 60 * 1000;
const SEND_HOUR = 8;

const shortDate = (d: Date) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' }).format(d);
const monthName = (d: Date) => new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' }).format(d);

/** Periodo que cubre el resumen y la clave para no repetirlo. */
export function digestPeriod(kind: Kind, now = new Date()): { from: Date; to: Date; key: string; title: string } {
  const local = new Date(now.getTime() - TZ_OFFSET);
  const todayStart = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + TZ_OFFSET);
  if (kind === 'weekly') {
    // Semana anterior completa (lunes a domingo)
    const sinceMonday = (local.getUTCDay() + 6) % 7;
    const to = new Date(todayStart.getTime() - sinceMonday * DAY);
    const from = new Date(to.getTime() - 7 * DAY);
    return { from, to, key: to.toISOString().slice(0, 10), title: `Semana del ${shortDate(from)} al ${shortDate(new Date(to.getTime() - DAY))}` };
  }
  const to = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) + TZ_OFFSET);
  const from = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 1, 1) + TZ_OFFSET);
  return { from, to, key: to.toISOString().slice(0, 7), title: `Mes de ${monthName(new Date(from.getTime() + DAY))}` };
}

/** ¿Toca enviar hoy? Semanal: lunes desde las 8 a.m.; mensual: dia 1 desde las 8 a.m. */
function isDue(kind: Kind, now: Date): boolean {
  const local = new Date(now.getTime() - TZ_OFFSET);
  if (local.getUTCHours() < SEND_HOUR) return false;
  return kind === 'weekly' ? local.getUTCDay() === 1 : local.getUTCDate() === 1;
}

interface Recipient {
  id: string;
  email: string;
  name: string | null;
  ownOnly: boolean;
  permissions: string[];
}

/** Renglones de cada apartado para un destinatario. Solo los que su rol puede ver. */
async function buildLines(tenantId: string, r: Recipient, sections: string[], from: Date, to: Date): Promise<string[]> {
  const now = new Date();
  const in14 = new Date(now.getTime() + 14 * DAY);
  const bookingScope = r.ownOnly ? { tenantId, createdBy: r.id } : { tenantId };
  const sales = { ...bookingScope, type: 'SALE', status: { not: 'CANCELLED' } };
  const lines: string[] = [];
  const allowed = DIGEST_SECTIONS.filter((s) => sections.includes(s.key) && can(r.permissions, s.module));

  for (const s of allowed) {
    if (s.key === 'ventas') {
      const agg = await prisma.booking.aggregate({ where: { ...sales, saleDate: { gte: from, lt: to } }, _count: true, _sum: { totalPrice: true } });
      lines.push(`🧳 Ventas cerradas: ${agg._count} por ${formatMoney(agg._sum.totalPrice ?? 0)}`);
    } else if (s.key === 'cobros') {
      const agg = await prisma.bankTransaction.aggregate({
        where: {
          tenantId,
          type: 'INCOME',
          status: 'ACTIVE',
          date: { gte: from, lt: to },
          bookingId: { not: null },
          ...(r.ownOnly ? { booking: { createdBy: r.id } } : {}),
        },
        _count: true,
        _sum: { amount: true },
      });
      lines.push(`💰 Cobros recibidos: ${formatMoney(agg._sum.amount ?? 0)} (${agg._count} movimientos)`);
    } else if (s.key === 'por_cobrar') {
      const rows = await prisma.paymentPlan.findMany({
        where: { status: { not: 'PAID' }, dueDate: { lt: now }, booking: sales },
        select: { amount: true, paidAmount: true, bookingId: true },
      });
      const owed = rows.reduce((sum, p) => sum + Math.max(0, p.amount - (p.paidAmount || 0)), 0);
      const clients = new Set(rows.filter((p) => p.amount - (p.paidAmount || 0) > 0.01).map((p) => p.bookingId)).size;
      lines.push(owed > 0.01 ? `⏰ Pagos vencidos: ${formatMoney(owed)} en ${clients} venta${clients === 1 ? '' : 's'}` : '⏰ Pagos vencidos: ninguno 🎉');
    } else if (s.key === 'salidas') {
      const trips = await prisma.booking.findMany({
        where: { ...sales, departureDate: { gte: now, lt: in14 } },
        select: { departureDate: true, client: { select: { fullName: true } }, destination: { select: { name: true } } },
        orderBy: { departureDate: 'asc' },
        take: 6,
      });
      lines.push(`✈️ Próximas salidas (14 días): ${trips.length === 0 ? 'ninguna' : trips.length > 5 ? 'más de 5' : trips.length}`);
      for (const t of trips.slice(0, 5)) {
        lines.push(`   · ${shortDate(t.departureDate!)} — ${t.client?.fullName ?? 'Cliente'}${t.destination?.name ? ` → ${t.destination.name}` : ''}`);
      }
    } else if (s.key === 'proveedores') {
      const due = await prisma.booking.findMany({
        where: { ...sales, supplierDeadline: { gte: now, lt: in14 } },
        select: { supplierDeadline: true, client: { select: { fullName: true } }, supplier: { select: { name: true } } },
        orderBy: { supplierDeadline: 'asc' },
        take: 6,
      });
      lines.push(`🏨 Fechas límite con proveedores (14 días): ${due.length === 0 ? 'ninguna' : due.length > 5 ? 'más de 5' : due.length}`);
      for (const d of due.slice(0, 5)) {
        lines.push(`   · ${shortDate(d.supplierDeadline!)} — ${d.supplier?.name ?? 'Proveedor'} (${d.client?.fullName ?? 'Cliente'})`);
      }
    } else if (s.key === 'cotizaciones') {
      const quotes = { ...bookingScope, type: 'QUOTATION' };
      const [sent, accepted] = await Promise.all([
        prisma.booking.count({ where: { ...quotes, createdAt: { gte: from, lt: to } } }),
        prisma.booking.count({ where: { ...quotes, quoteAcceptedAt: { gte: from, lt: to } } }),
      ]);
      lines.push(`📝 Cotizaciones: ${sent} nuevas, ${accepted} aceptadas por el cliente`);
    } else if (s.key === 'prospectos') {
      const count = await prisma.lead.count({
        where: {
          tenantId,
          createdAt: { gte: from, lt: to },
          ...(r.ownOnly ? { AND: [{ OR: [{ assignedTo: r.id }, { createdBy: r.id, assignedTo: null }] }] } : {}),
        },
      });
      lines.push(`🙋 Prospectos nuevos: ${count}`);
    } else if (s.key === 'bancos') {
      const agg = await prisma.bankAccount.aggregate({
        where: {
          tenantId,
          isActive: true,
          deletedAt: null,
          ...(r.ownOnly ? { AND: [{ OR: [{ createdBy: r.id }, { shared: true }] }] } : {}),
        },
        _sum: { currentBalance: true },
      });
      lines.push(`🏦 Saldo en cuentas hoy: ${formatMoney(agg._sum.currentBalance ?? 0)}`);
    }
  }
  return lines;
}

const RECIPIENT_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  roleRef: { select: { name: true, permissions: true, ownDataOnly: true, isDefault: true } },
} as const;

/** Quienes reciben el resumen segun la configuracion. */
async function recipientsFor(tenantId: string, audience: string, recipientIds: string[]): Promise<Recipient[]> {
  const users = await prisma.user.findMany({ where: { tenantId, deletedAt: null, isActive: true }, select: RECIPIENT_SELECT });
  return users
    .map((u) => ({ id: u.id, email: u.email, name: u.name, ownOnly: u.roleRef?.ownDataOnly === true, permissions: permissionsOf(u) }))
    .filter((u) => (audience === 'ALL' ? true : audience === 'CUSTOM' ? recipientIds.includes(u.id) : can(u.permissions, 'configuracion')));
}

async function sendOne(tenantId: string, agencyName: string, r: Recipient, kind: Kind, sections: string[], period: { from: Date; to: Date; title: string }) {
  const lines = await buildLines(tenantId, r, sections, period.from, period.to);
  if (lines.length === 0) return false;
  const first = (r.name || '').split(/\s+/)[0];
  await sendBillingEmail({
    to: r.email,
    subject: `${kind === 'weekly' ? 'Tu resumen de la semana' : 'Tu resumen del mes'} · ${agencyName}`,
    heading: `${first ? `Hola ${first}, ` : ''}así va ${agencyName}`,
    paragraphs: [period.title, ...lines, 'Quien administra la agencia puede cambiar qué incluye este resumen en Configuración.'],
    ctaLabel: 'Abrir NIIX',
    ctaPath: '/dashboard',
    tone: 'info',
  });
  return true;
}

/** Lo corre el programador cada hora. Cada resumen sale una sola vez por persona y periodo. */
export async function runDigests(now = new Date()): Promise<void> {
  const kinds = (['weekly', 'monthly'] as Kind[]).filter((k) => isDue(k, now));
  if (kinds.length === 0) return;
  const settings = await prisma.digestSetting.findMany({
    where: {
      enabled: true,
      tenant: { isDemo: false, isPlatform: false, OR: [{ subscription: null }, { subscription: { status: { not: 'CANCELED' } } }] },
    },
    select: { tenantId: true, weekly: true, monthly: true, sections: true, audience: true, recipientIds: true, tenant: { select: { name: true } } },
  });
  for (const s of settings) {
    for (const kind of kinds) {
      if (kind === 'weekly' ? !s.weekly : !s.monthly) continue;
      const period = digestPeriod(kind, now);
      const recipients = await recipientsFor(s.tenantId, s.audience, s.recipientIds);
      for (const r of recipients) {
        try {
          if (!(await claim(s.tenantId, `digest-${kind}:${period.key}:${r.id}`))) continue;
          await sendOne(s.tenantId, s.tenant.name, r, kind, s.sections, period);
        } catch (error) {
          console.error('Digest failed', s.tenantId, error);
        }
      }
    }
  }
}

/** Manda ahora un resumen de prueba (semana pasada) a quien lo pide. */
export async function sendDigestPreview(tenantId: string, userId: string, sections: string[]): Promise<boolean> {
  const [user, tenant] = await Promise.all([
    prisma.user.findFirst({ where: { id: userId, tenantId, deletedAt: null }, select: RECIPIENT_SELECT }),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
  ]);
  if (!user || !tenant) return false;
  const r = { id: user.id, email: user.email, name: user.name, ownOnly: user.roleRef?.ownDataOnly === true, permissions: permissionsOf(user) };
  return sendOne(tenantId, tenant.name, r, 'weekly', sections, digestPeriod('weekly'));
}
