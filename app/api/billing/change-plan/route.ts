import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/get-tenant';
import { can } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { effectivePrice, formatMoney } from '@/lib/plans';
import { selfUpgradeBlocker } from '@/lib/plan-change';
import { syncStripePrice } from '@/lib/stripe';
import { notifyPlatformAdmins, notifyTenantAdmins } from '@/lib/billing-notify';

export const dynamic = 'force-dynamic';

const schema = z.object({ planId: z.string().min(1).max(40) });

// Subir de plan: aplica al momento; el nuevo precio se cobra desde el proximo pago
export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó. Vuelve a iniciar sesión.' }, { status: 401 });
    if (!can(user.permissions, 'configuracion', 'edit')) return NextResponse.json({ error: 'Solo el administrador de la agencia puede cambiar el plan' }, { status: 403 });
    if (!rateLimit(`change-plan:${user.tenantId}`, 5, 60 * 60 * 1000).allowed) return NextResponse.json({ error: 'Demasiados intentos. Intenta en un rato.' }, { status: 429 });

    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });

    const [sub, target, tenant] = await Promise.all([
      prisma.subscription.findUnique({ where: { tenantId: user.tenantId }, include: { plan: true } }),
      prisma.plan.findUnique({ where: { id: parsed.data.planId } }),
      prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true } }),
    ]);
    if (!target || !sub) return NextResponse.json({ error: 'Ese plan no está disponible' }, { status: 400 });
    const blocker = selfUpgradeBlocker(sub, target);
    if (blocker) return NextResponse.json({ error: blocker }, { status: 400 });

    const updated = await prisma.subscription.update({ where: { id: sub.id }, data: { planId: target.id }, include: { plan: true } });
    const price = formatMoney(effectivePrice(updated), target.currency);

    let stripeIssue = false;
    if (sub.stripeSubscriptionId) {
      try {
        await syncStripePrice(user.tenantId);
      } catch (error) {
        console.error('Stripe sync on self upgrade failed:', error);
        stripeIssue = true;
      }
    }

    void notifyPlatformAdmins({
      title: '🚀 Una agencia subió de plan',
      body: `${tenant?.name ?? 'Una agencia'} pasó de ${sub.plan?.name ?? 'su plan'} a ${target.name} (${price}).${stripeIssue ? ' ⚠️ Stripe no se actualizó: cámbiale el precio en Stripe.' : ''}`,
      url: `/admin/agencias/${user.tenantId}`,
    });
    void notifyTenantAdmins(user.tenantId, {
      title: `👑 ¡Ya tienes el plan ${target.name}!`,
      body: `Todo lo del plan ${target.name} ya está activo. Desde tu próximo pago, tu plan cuesta ${price}.`,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Change plan error:', error);
    return NextResponse.json({ error: 'No se pudo cambiar el plan' }, { status: 500 });
  }
}
