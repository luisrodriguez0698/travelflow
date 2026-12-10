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
});

// "Quiero este plan": le avisa al dueño de la plataforma para que haga el cambio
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
      prisma.plan.findFirst({ where: { id: parsed.data.planId, isActive: true }, select: { name: true } }),
      prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true, subscription: { select: { plan: { select: { name: true } } } } } }),
    ]);
    if (!plan || !tenant) return NextResponse.json({ error: 'Ese plan ya no está disponible' }, { status: 400 });

    const modulo = parsed.data.modulo && PLAN_ITEMS.includes(parsed.data.modulo) ? planItemLabel(parsed.data.modulo) : null;
    await notifyPlatformAdmins({
      title: '⬆️ Quiere mejorar su plan',
      body: `${tenant.name} quiere pasar de ${tenant.subscription?.plan?.name ?? 'su plan'} a ${plan.name}${modulo ? ` (le interesó: ${modulo})` : ''}. Pidió: ${user.name}.`,
      url: `/admin/agencias/${user.tenantId}`,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Upgrade request error:', error);
    return NextResponse.json({ error: 'No se pudo enviar tu solicitud' }, { status: 500 });
  }
}
