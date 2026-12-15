import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/get-tenant';
import { can } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { notifyPlatformAdmins } from '@/lib/billing-notify';
import { PLAN_ITEMS, planItemLabel } from '@/lib/plans';

export const dynamic = 'force-dynamic';

const schema = z.object({
  planId: z.string().min(1).max(40),
  modulo: z.string().max(40).optional(),
  /** Comentario opcional (p. ej. por que quiere bajar) */
  note: z.string().max(300).optional(),
});

// "Quiero este plan" (subir o bajar): le avisa al dueño de la plataforma para que haga el cambio
export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó. Vuelve a iniciar sesión.' }, { status: 401 });
    if (!can(user.permissions, 'configuracion')) return NextResponse.json({ error: 'Solo el administrador de la agencia puede pedir el cambio' }, { status: 403 });

    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });

    if (!rateLimit(`upgrade-request:${user.tenantId}`, 3, 60 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Ya recibimos tu solicitud. Te contactaremos pronto.' }, { status: 429 });
    }

    const [plan, tenant] = await Promise.all([
      prisma.plan.findFirst({ where: { id: parsed.data.planId, isActive: true }, select: { id: true, name: true, priceMonthly: true } }),
      prisma.tenant.findUnique({
        where: { id: user.tenantId },
        select: { name: true, subscription: { select: { currentPeriodEnd: true, plan: { select: { id: true, name: true, priceMonthly: true } } } } },
      }),
    ]);
    if (!plan || !tenant) return NextResponse.json({ error: 'Ese plan ya no está disponible' }, { status: 400 });
    const current = tenant.subscription?.plan ?? null;
    if (current?.id === plan.id) return NextResponse.json({ error: 'Ya tienes ese plan' }, { status: 400 });

    // Bajar de plan nunca es automatico: se avisa y se aplica al terminar el periodo pagado
    const downgrade = !!current && plan.priceMonthly < current.priceMonthly;
    const modulo = parsed.data.modulo && PLAN_ITEMS.includes(parsed.data.modulo) ? planItemLabel(parsed.data.modulo) : null;
    const note = parsed.data.note?.trim().replace(/\s+/g, ' ');
    const periodEnd = tenant.subscription?.currentPeriodEnd;
    await notifyPlatformAdmins({
      title: downgrade ? '⬇️ Quiere bajar de plan' : '⬆️ Quiere mejorar su plan',
      body:
        `${tenant.name} quiere pasar de ${current?.name ?? 'su plan'} a ${plan.name}` +
        (modulo ? ` (le interesó: ${modulo})` : '') +
        (downgrade && periodEnd ? `. Aplícalo al terminar su periodo pagado (${periodEnd.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })})` : '') +
        `. Pidió: ${user.name}.` +
        (note ? ` Comentario: "${note}"` : ''),
      url: `/admin/agencias/${user.tenantId}`,
    });
    return NextResponse.json({ ok: true, downgrade, periodEnd: periodEnd?.toISOString() ?? null });
  } catch (error) {
    console.error('Upgrade request error:', error);
    return NextResponse.json({ error: 'No se pudo enviar tu solicitud' }, { status: 500 });
  }
}
