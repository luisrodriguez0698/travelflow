import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';
import { planSchema } from '@/lib/admin-schemas';

export const dynamic = 'force-dynamic';

export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    const parsed = planSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    const data = parsed.data;

    const existing = await prisma.plan.findUnique({ where: { id: params.id } });
    if (!existing) return NextResponse.json({ error: 'Plan no encontrado' }, { status: 404 });

    const plan = await prisma.$transaction(async (tx) => {
      if (data.highlighted) await tx.plan.updateMany({ where: { id: { not: params.id } }, data: { highlighted: false } });
      return tx.plan.update({ where: { id: params.id }, data: { ...data, description: data.description ?? null, badge: data.badge || null, promoLabel: data.promoLabel || null } });
    });
    await logPlatform(admin.email, 'plan.update', null, { planId: plan.id, name: plan.name });
    return NextResponse.json({ plan });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo guardar el plan');
  }
}

// Un plan con agencias no se borra (se desactiva para que nadie nuevo lo elija)
export async function DELETE(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    const plan = await prisma.plan.findUnique({ where: { id: params.id }, include: { _count: { select: { subscriptions: true } } } });
    if (!plan) return NextResponse.json({ error: 'Plan no encontrado' }, { status: 404 });
    if (plan._count.subscriptions > 0) {
      return NextResponse.json(
        { error: `${plan._count.subscriptions} agencia(s) usan este plan. Desactívalo para que nadie nuevo lo elija, o cámbialas de plan primero.` },
        { status: 400 }
      );
    }
    await prisma.plan.delete({ where: { id: params.id } });
    await logPlatform(admin.email, 'plan.delete', null, { planId: plan.id, name: plan.name });
    return NextResponse.json({ success: true });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo eliminar el plan');
  }
}
