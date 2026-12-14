import { prisma } from './prisma';
import { accessState, effectivePrice, MB, monthlyValue, storageLimitMb, userLimit, type BlockReason } from './plans';
import { getPlatformSettings } from './platform-core';
import { LEGACY_MAX_USERS } from './plan-limits';
import { tenantHealth, type Health } from './tenant-health';

// Datos de /admin: una fila por agencia con su plan, estado y uso.

export interface TenantRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  createdAt: Date;
  planId: string | null;
  planName: string | null;
  status: string | null; // null = sin plan (agencia anterior a los planes)
  billingMode: string | null;
  interval: string | null;
  price: number;
  monthly: number;
  currency: string;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
  blocked: BlockReason | null;
  warning: string | null;
  users: number;
  maxUsers: number | null;
  storageBytes: number;
  maxStorageBytes: number | null;
  overUsers: boolean;
  overStorage: boolean;
  sales: number;
  lastActivity: Date | null;
  lastLogin: Date | null;
  sales30: number;
  canceledAt: Date | null;
  health: Health;
}

const latest = (a: Date | null | undefined, b: Date | null | undefined): Date | null => (a && b ? (a > b ? a : b) : (a ?? b ?? null));

export async function loadTenantRows(): Promise<TenantRow[]> {
  const since30 = new Date(Date.now() - 30 * 86_400_000);
  const [tenants, settings, activity, logins, recentSales] = await Promise.all([
    prisma.tenant.findMany({
      where: { isDemo: false, isPlatform: false },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        createdAt: true,
        storageBytes: true,
        subscription: { include: { plan: true } },
        _count: { select: { users: { where: { deletedAt: null } }, bookings: { where: { type: 'SALE' } } } },
      },
    }),
    getPlatformSettings(),
    prisma.auditLog.groupBy({ by: ['tenantId'], _max: { createdAt: true } }),
    prisma.user.groupBy({ by: ['tenantId'], where: { deletedAt: null }, _max: { lastLoginAt: true } }),
    prisma.booking.groupBy({ by: ['tenantId'], where: { type: 'SALE', status: { not: 'CANCELLED' }, createdAt: { gte: since30 } }, _count: true }),
  ]);
  const lastByTenant = new Map(activity.map((a) => [a.tenantId, a._max.createdAt]));
  const loginByTenant = new Map(logins.map((l) => [l.tenantId, l._max.lastLoginAt]));
  const sales30ByTenant = new Map(recentSales.map((s) => [s.tenantId, s._count]));
  const now = new Date();

  return tenants.map((t) => {
    const sub = t.subscription;
    const plan = sub?.plan ?? null;
    const state = accessState(sub ?? null, settings);
    const maxUsers = sub ? userLimit(sub) : LEGACY_MAX_USERS;
    const maxStorageMb = sub ? storageLimitMb(sub) : null;
    const maxStorageBytes = maxStorageMb != null ? maxStorageMb * MB : null;
    return {
      id: t.id,
      name: t.name,
      email: t.email,
      phone: t.phone,
      createdAt: t.createdAt,
      planId: plan?.id ?? null,
      planName: plan?.name ?? null,
      status: sub?.status ?? null,
      billingMode: sub?.billingMode ?? null,
      interval: sub?.interval ?? null,
      price: sub ? effectivePrice(sub) : 0,
      monthly: sub ? monthlyValue(sub) : 0,
      currency: plan?.currency ?? 'MXN',
      trialEndsAt: sub?.trialEndsAt ?? null,
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      blocked: state.blocked,
      warning: state.warning,
      users: t._count.users,
      maxUsers,
      storageBytes: t.storageBytes,
      maxStorageBytes,
      overUsers: maxUsers != null && t._count.users > maxUsers,
      overStorage: maxStorageBytes != null && t.storageBytes > maxStorageBytes,
      sales: t._count.bookings,
      lastActivity: lastByTenant.get(t.id) ?? null,
      lastLogin: loginByTenant.get(t.id) ?? null,
      sales30: sales30ByTenant.get(t.id) ?? 0,
      canceledAt: sub?.canceledAt ?? null,
      health: tenantHealth({
        now,
        createdAt: t.createdAt,
        // Antes de guardar inicios de sesion se usa el ultimo movimiento registrado
        lastSeen: latest(loginByTenant.get(t.id), lastByTenant.get(t.id)),
        sales30: sales30ByTenant.get(t.id) ?? 0,
        status: sub?.status ?? null,
        blocked: state.blocked,
        warning: state.warning,
        trialEndsAt: sub?.trialEndsAt ?? null,
      }),
    };
  });
}
