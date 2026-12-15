import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/get-tenant';
import { can } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { effectivePrice, formatMoney } from '@/lib/plans';
import { selfUpgradeBlocker } from '@/lib/plan-change';
import { applyPlanUpgrade, previewPlanUpgrade, stripeChargeError } from '@/lib/stripe';
import { notifyPlatformAdmins, notifyTenantAdmins } from '@/lib/billing-notify';

export const dynamic = 'force-dynamic';

const schema = z.object({
  planId: z.string().min(1).max(40),
  /** Momento de la vista previa: asi Stripe cobra exactamente lo que se mostro */
  prorationDate: z.number().int().positive().nullable().optional(),
});

/** Agencia, su suscripcion y el plan destino, ya validados (o la respuesta de error). */
async function load(planId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ error: 'Tu sesión terminó. Vuelve a iniciar sesión.' }, { status: 401 }) };
  if (!can(user.permissions, 'configuracion', 'edit')) return { error: NextResponse.json({ error: 'Solo el administrador de la agencia puede cambiar el plan' }, { status: 403 }) };
  const [sub, target, tenant] = await Promise.all([
    prisma.subscription.findUnique({ where: { tenantId: user.tenantId }, include: { plan: true } }),
    prisma.plan.findUnique({ where: { id: planId } }),
    prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true } }),
  ]);
  if (!target || !sub) return { error: NextResponse.json({ error: 'Ese plan no está disponible' }, { status: 400 }) };
  const blocker = selfUpgradeBlocker(sub, target);
  if (blocker) return { error: NextResponse.json({ error: blocker }, { status: 400 }) };
  return { user, sub, target, tenant };
}

// Vista previa: cuanto se cobra hoy (proporcional) y cuanto despues
export async function GET(request: NextRequest) {
  try {
    const planId = request.nextUrl.searchParams.get('planId') ?? '';
    if (!planId || planId.length > 40) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const ctx = await load(planId);
    if ('error' in ctx) return ctx.error;
    if (!rateLimit(`change-plan-preview:${ctx.user.tenantId}`, 30, 60 * 60 * 1000).allowed) return NextResponse.json({ error: 'Demasiados intentos. Intenta en un rato.' }, { status: 429 });
    const preview = await previewPlanUpgrade(ctx.user.tenantId, ctx.target.id);
    const newPrice = effectivePrice({ ...ctx.sub, plan: ctx.target });
    return NextResponse.json({ ...preview, newPrice, newPriceText: formatMoney(newPrice, ctx.target.currency) });
  } catch (error) {
    console.error('Change plan preview error:', error);
    return NextResponse.json({ error: 'No se pudo calcular el cobro' }, { status: 500 });
  }
}

// Subir de plan: primero se cobra la diferencia en Stripe; solo si pasa, se activa el plan
export async function POST(request: NextRequest) {
  try {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const ctx = await load(parsed.data.planId);
    if ('error' in ctx) return ctx.error;
    const { user, sub, target, tenant } = ctx;
    if (!rateLimit(`change-plan:${user.tenantId}`, 5, 60 * 60 * 1000).allowed) return NextResponse.json({ error: 'Demasiados intentos. Intenta en un rato.' }, { status: 429 });

    // El dinero primero: si la tarjeta no pasa, el plan no cambia
    try {
      await applyPlanUpgrade(user.tenantId, target.id, parsed.data.prorationDate ?? null);
    } catch (error) {
      const card = stripeChargeError(error);
      if (card) return NextResponse.json({ error: card }, { status: 402 });
      console.error('Stripe upgrade failed:', error);
      return NextResponse.json({ error: 'No pudimos procesar el cobro en este momento. Tu plan no cambió; intenta en unos minutos.' }, { status: 502 });
    }

    const updated = await prisma.subscription.update({ where: { id: sub.id }, data: { planId: target.id }, include: { plan: true } });
    const price = formatMoney(effectivePrice(updated), target.currency);

    void notifyPlatformAdmins({
      title: '🚀 Una agencia subió de plan',
      body: `${tenant?.name ?? 'Una agencia'} pasó de ${sub.plan?.name ?? 'su plan'} a ${target.name} (${price}).`,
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
