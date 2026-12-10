import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';
import { offerSchema } from '@/lib/admin-schemas';
import { discountText, newOfferToken } from '@/lib/offers';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requirePlatformAdmin();
    const offers = await prisma.signupOffer.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { plan: { select: { id: true, name: true } } },
    });
    return NextResponse.json({ offers });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudieron cargar los enlaces');
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requirePlatformAdmin();
    const parsed = offerSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    const d = parsed.data;

    if (d.planId) {
      const plan = await prisma.plan.findFirst({ where: { id: d.planId, isActive: true }, select: { id: true } });
      if (!plan) return NextResponse.json({ error: 'Ese plan no está activo' }, { status: 400 });
    }

    const offer = await prisma.signupOffer.create({
      data: {
        token: newOfferToken(),
        label: d.label || null,
        email: d.email || null,
        planId: d.planId || null,
        discountType: d.discountType,
        discountValue: d.discountValue,
        trialDays: d.trialDays ?? null,
        discountMonths: d.discountMonths ?? null,
        expiresAt: new Date(Date.now() + d.minutes * 60_000),
        maxUses: d.maxUses,
        createdBy: admin.email,
      },
      include: { plan: { select: { id: true, name: true } } },
    });
    await logPlatform(admin.email, 'offer.create', null, { offerId: offer.id, label: offer.label, discount: discountText(offer), minutes: d.minutes });
    return NextResponse.json({ offer }, { status: 201 });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo crear el enlace');
  }
}
