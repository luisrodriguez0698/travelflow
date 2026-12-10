import { NextRequest, NextResponse } from 'next/server';
import { findValidOffer } from '@/lib/offers';
import { publicPlanSelect } from '@/lib/public-plans';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

// Datos publicos de un enlace con descuento (para la pantalla de registro)
export async function GET(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
  if (!rateLimit(`offer:${ip}`, 30, 60_000).allowed) return NextResponse.json({ error: 'Demasiadas solicitudes' }, { status: 429 });

  const result = await findValidOffer(new URL(request.url).searchParams.get('token'));
  if ('error' in result) return NextResponse.json({ valid: false, error: result.error });
  const o = result.offer;

  // Planes que puede elegir con este enlace (uno fijo o todos los activos)
  const plans = await prisma.plan.findMany({
    where: o.planId ? { id: o.planId } : { isActive: true, isPublic: true },
    orderBy: [{ sortOrder: 'asc' }, { priceMonthly: 'asc' }],
    select: publicPlanSelect,
  });

  return NextResponse.json({
    valid: true,
    offer: {
      discountType: o.discountType,
      discountValue: o.discountValue,
      trialDays: o.trialDays,
      discountMonths: o.discountMonths,
      expiresAt: o.expiresAt,
      label: o.label,
      emailLocked: Boolean(o.email),
      planLocked: Boolean(o.planId),
    },
    plans,
  });
}
