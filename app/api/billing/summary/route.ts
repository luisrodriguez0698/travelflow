import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/get-tenant';
import { can } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { accessState, activeDiscount, asBadgeStyle, basePrice, CORE_MODULES, effectivePrice, MB, PLAN_ITEMS, planModules, storageLimitMb, userLimit } from '@/lib/plans';
import { getPlatformSettings } from '@/lib/platform-core';
import { LEGACY_MAX_USERS } from '@/lib/plan-limits';
import { waQuota } from '@/lib/wa-reminders';
import { aiStatus } from '@/lib/ai';

export const dynamic = 'force-dynamic';

// Resumen del plan de la agencia (tarjeta "Tu plan" en Configuracion)
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó. Vuelve a iniciar sesión.' }, { status: 401 });
    if (!can(user.permissions, 'configuracion')) return NextResponse.json({ error: 'Sin acceso' }, { status: 403 });

    const [tenant, settings] = await Promise.all([
      prisma.tenant.findUnique({
        where: { id: user.tenantId },
        select: {
          createdAt: true,
          storageBytes: true,
          subscription: { include: { plan: true } },
          subscriptionPayments: {
            orderBy: { paidAt: 'desc' },
            take: 5,
            select: { id: true, amount: true, currency: true, paidAt: true, method: true, receiptUrl: true, invoiceFolio: true, invoiceUrl: true },
          },
          _count: { select: { users: { where: { deletedAt: null } } } },
        },
      }),
      getPlatformSettings(),
    ]);
    if (!tenant) return NextResponse.json({ error: 'Agencia no encontrada' }, { status: 404 });

    const sub = tenant.subscription;
    const plan = sub?.plan ?? null;
    const storageMb = sub ? storageLimitMb(sub) : null;
    const hasInbox = (planModules(sub) ?? ['omnicanal']).includes('omnicanal');
    const [wa, aiState] = await Promise.all([hasInbox ? waQuota(user.tenantId) : null, aiStatus(user.tenantId)]);
    const ai = aiState.included ? { used: aiState.used, limit: aiState.limit, resetsAt: aiState.resetsAt } : null;
    return NextResponse.json({
      hasPlan: Boolean(sub),
      planName: plan?.name ?? null,
      badgeStyle: asBadgeStyle(plan?.badgeStyle),
      // Que tiene y que no (null = todo incluido)
      included: sub ? PLAN_ITEMS.filter((m) => (planModules(sub) ?? []).includes(m)) : null,
      lockedItems: sub ? PLAN_ITEMS.filter((m) => !(planModules(sub) ?? []).includes(m) && !CORE_MODULES.includes(m as never)) : [],
      status: sub?.status ?? null,
      billingMode: sub?.billingMode ?? null,
      interval: sub?.interval ?? null,
      price: sub ? effectivePrice(sub) : 0,
      normalPrice: sub ? basePrice(sub) : 0,
      discount: sub ? activeDiscount(sub) : null,
      currency: plan?.currency ?? 'MXN',
      // Agencias anteriores a los planes: desde que se registraron
      startedAt: sub?.startedAt ?? tenant.createdAt,
      trialEndsAt: sub?.trialEndsAt ?? null,
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      warning: accessState(sub, settings).warning,
      users: tenant._count.users,
      maxUsers: sub ? userLimit(sub) : LEGACY_MAX_USERS,
      extraUsers: sub?.extraUsers ?? 0,
      storageBytes: tenant.storageBytes,
      maxStorageBytes: storageMb != null ? storageMb * MB : null,
      extraStorageGb: sub?.extraStorageGb ?? 0,
      wa,
      ai,
      payments: tenant.subscriptionPayments,
    });
  } catch (error) {
    console.error('Billing summary error:', error);
    return NextResponse.json({ error: 'No se pudo cargar tu plan' }, { status: 500 });
  }
}
