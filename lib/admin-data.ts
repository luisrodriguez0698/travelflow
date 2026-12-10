import { prisma } from './prisma';
import { accessState, effectivePrice, MB, monthlyValue, type BlockReason } from './plans';
import { getPlatformSettings } from './platform-core';
import { LEGACY_MAX_USERS } from './plan-limits';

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
}

export async function loadTenantRows(): Promise<TenantRow[]> {
  const [tenants, settings, activity] = await Promise.all([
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
  ]);
  const lastByTenant = new Map(activity.map((a) => [a.tenantId, a._max.createdAt]));

  return tenants.map((t) => {
    const sub = t.subscription;
    const plan = sub?.plan ?? null;
    const state = accessState(sub ?? null, settings);
    const maxUsers = sub ? (plan?.maxUsers ?? null) : LEGACY_MAX_USERS;
    const maxStorageBytes = plan?.maxStorageMb != null ? plan.maxStorageMb * MB : null;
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
    };
  });
}
