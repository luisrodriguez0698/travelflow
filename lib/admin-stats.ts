import { format, startOfMonth, subMonths } from 'date-fns';
import { es } from 'date-fns/locale';
import { prisma } from './prisma';
import { actionTitle } from './audit-labels';
import type { TenantRow } from './admin-data';

// Datos de las graficas y la actividad del resumen de /admin

export interface MonthPoint {
  key: string; // 2026-10
  label: string; // oct
  full: string; // octubre 2026
  collected: number;
  signups: number;
}

export interface Slice {
  key: string;
  label: string;
  value: number;
  color: string;
}

export interface PlanStat {
  name: string;
  agencies: number;
  monthly: number;
}

export interface FeedItem {
  id: string;
  kind: 'signup' | 'payment' | 'admin' | 'usage';
  title: string;
  detail: string;
  at: string;
  href?: string;
}

const STATUS_SLICES: { key: string; label: string; color: string }[] = [
  { key: 'ACTIVE', label: 'Activas', color: '#10b981' },
  { key: 'TRIAL', label: 'En prueba', color: '#0ea5e9' },
  { key: 'PENDING', label: 'Falta pago', color: '#f59e0b' },
  { key: 'PAST_DUE', label: 'Atrasadas', color: '#ef4444' },
  { key: 'PAUSED', label: 'Pausadas', color: '#64748b' },
  { key: 'CANCELED', label: 'Canceladas', color: '#94a3b8' },
  { key: 'NONE', label: 'Sin plan', color: '#6366f1' },
];

const ADMIN_ACTIONS: Record<string, string> = {
  'plan.create': 'Creaste un plan',
  'offer.create': 'Creaste un enlace con descuento',
  'offer.disable': 'Desactivaste un enlace',
  'offer.enable': 'Reactivaste un enlace',
  'offer.delete': 'Eliminaste un enlace',
  'tenant.delete': 'Eliminaste una agencia',
  'tenant.exclusive-invitation': 'Cambiaste la invitación pase de abordar',
  'tenant.view-as': 'Entraste a ver una agencia (solo lectura)',
  'tenant.auto-delete': 'Se borró una agencia cancelada (90 días)',
  'plan.update': 'Editaste un plan',
  'plan.delete': 'Eliminaste un plan',
  'tenant.update': 'Editaste una suscripción',
  'tenant.pause': 'Pausaste una cuenta',
  'tenant.extras': 'Cambiaste funciones extra',
  'tenant.discount': 'Cambiaste un descuento',
  'invoice.attach': 'Adjuntaste una factura',
  'invoice.remove': 'Quitaste una factura',
  'legal.update': 'Editaste los textos legales',
  'tenant.resume': 'Reactivaste una cuenta',
  'tenant.cancel': 'Cancelaste una suscripción',
  'tenant.extend_trial': 'Extendiste una prueba',
  'payment.create': 'Registraste un pago',
  'payment.delete': 'Borraste un pago',
  'settings.update': 'Cambiaste los ajustes',
};

const money = (n: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);

export async function loadAdminStats(rows: TenantRow[]) {
  const first = startOfMonth(subMonths(new Date(), 11));
  const [payments, recentPayments, logs, usage] = await Promise.all([
    prisma.subscriptionPayment.findMany({ where: { paidAt: { gte: first } }, select: { amount: true, paidAt: true } }),
    prisma.subscriptionPayment.findMany({ orderBy: { createdAt: 'desc' }, take: 8, select: { id: true, amount: true, currency: true, method: true, createdAt: true, tenantId: true } }),
    prisma.platformAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 8 }),
    prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, tenantId: true, userName: true, action: true, entity: true, createdAt: true } }),
  ]);

  // ── Por mes (12 meses) ──
  const months: MonthPoint[] = Array.from({ length: 12 }, (_, i) => {
    const d = startOfMonth(subMonths(new Date(), 11 - i));
    return { key: format(d, 'yyyy-MM'), label: format(d, 'MMM', { locale: es }), full: format(d, 'MMMM yyyy', { locale: es }), collected: 0, signups: 0 };
  });
  const byKey = new Map(months.map((m) => [m.key, m]));
  for (const p of payments) {
    const m = byKey.get(format(p.paidAt, 'yyyy-MM'));
    if (m) m.collected += p.amount;
  }
  for (const r of rows) {
    const m = byKey.get(format(r.createdAt, 'yyyy-MM'));
    if (m) m.signups += 1;
  }

  // ── Estados ──
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.status ?? 'NONE', (counts.get(r.status ?? 'NONE') ?? 0) + 1);
  const statuses: Slice[] = STATUS_SLICES.map((s) => ({ ...s, value: counts.get(s.key) ?? 0 })).filter((s) => s.value > 0);

  // ── Planes ──
  const plans = new Map<string, PlanStat>();
  for (const r of rows) {
    const name = r.planName ?? 'Sin plan';
    const p = plans.get(name) ?? { name, agencies: 0, monthly: 0 };
    p.agencies += 1;
    if (!r.blocked && (r.status === 'ACTIVE' || r.status === 'PAST_DUE')) p.monthly += r.monthly;
    plans.set(name, p);
  }

  // ── Actividad ──
  const names = new Map(rows.map((r) => [r.id, r.name]));
  const feed: FeedItem[] = [
    ...rows.slice(0, 6).map((r) => ({
      id: `t-${r.id}`,
      kind: 'signup' as const,
      title: 'Nueva agencia',
      detail: `${r.name}${r.planName ? ` · ${r.planName}` : ''}`,
      at: r.createdAt.toISOString(),
      href: `/admin/agencias/${r.id}`,
    })),
    ...recentPayments.map((p) => ({
      id: `p-${p.id}`,
      kind: 'payment' as const,
      title: `Pago de ${money(p.amount)}`,
      detail: `${names.get(p.tenantId) ?? 'Agencia'} · ${p.method === 'STRIPE' ? 'tarjeta' : 'manual'}`,
      at: p.createdAt.toISOString(),
      href: `/admin/agencias/${p.tenantId}`,
    })),
    ...logs.map((l) => ({
      id: `l-${l.id}`,
      kind: 'admin' as const,
      title: ADMIN_ACTIONS[l.action] ?? l.action,
      detail: l.tenantId ? (names.get(l.tenantId) ?? '') : '',
      at: l.createdAt.toISOString(),
      href: l.tenantId ? `/admin/agencias/${l.tenantId}` : undefined,
    })),
    ...usage.map((u) => ({
      id: `u-${u.id}`,
      kind: 'usage' as const,
      title: actionTitle(u.action, u.entity),
      detail: `${u.userName} · ${names.get(u.tenantId) ?? ''}`,
      at: u.createdAt.toISOString(),
      href: `/admin/agencias/${u.tenantId}`,
    })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 14);

  return {
    months,
    statuses,
    plans: [...plans.values()].sort((a, b) => b.agencies - a.agencies),
    feed,
  };
}
