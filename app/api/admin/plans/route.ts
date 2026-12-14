import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';
import { planSchema } from '@/lib/admin-schemas';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requirePlatformAdmin();
    const plans = await prisma.plan.findMany({
      orderBy: [{ sortOrder: 'asc' }, { priceMonthly: 'asc' }],
      include: { _count: { select: { subscriptions: true } } },
    });
    return NextResponse.json({ plans });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudieron cargar los planes');
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requirePlatformAdmin();
    const parsed = planSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    const data = parsed.data;

    const plan = await prisma.$transaction(async (tx) => {
      // Solo una tarjeta destacada
      if (data.highlighted) await tx.plan.updateMany({ data: { highlighted: false } });
      return tx.plan.create({ data: { ...data, description: data.description ?? null, badge: data.badge || null, promoLabel: data.promoLabel || null } });
    });
    await logPlatform(admin.email, 'plan.create', null, { planId: plan.id, name: plan.name });
    return NextResponse.json({ plan }, { status: 201 });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo crear el plan');
  }
}
