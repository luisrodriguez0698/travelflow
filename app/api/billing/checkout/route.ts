import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/get-tenant';
import { can } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { getPlatformSettings, stripeActive } from '@/lib/platform-core';
import { appUrl, createCheckoutSession, createPortalSession, verifyStripeSubscription } from '@/lib/stripe';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

// Pagar el plan con tarjeta: abre la pantalla de pago de Stripe, o su portal si
// la agencia ya tiene la suscripcion (cambiar tarjeta, ver facturas).
export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó. Vuelve a iniciar sesión.' }, { status: 401 });
    if (!can(user.permissions, 'configuracion')) {
      return NextResponse.json({ error: 'Solo quien administra la agencia puede pagar el plan.' }, { status: 403 });
    }
    if (!rateLimit(`billing:${user.tenantId}`, 10, 60_000).allowed) {
      return NextResponse.json({ error: 'Espera un momento e inténtalo de nuevo.' }, { status: 429 });
    }

    const settings = await getPlatformSettings();
    if (!stripeActive(settings)) return NextResponse.json({ error: 'El pago con tarjeta no está disponible por ahora.' }, { status: 400 });

    const sub = await prisma.subscription.findUnique({ where: { tenantId: user.tenantId } });
    if (!sub) return NextResponse.json({ error: 'Tu agencia no tiene un plan asignado.' }, { status: 400 });
    if (sub.billingMode !== 'STRIPE') return NextResponse.json({ error: 'Tu plan se paga por transferencia.' }, { status: 400 });

    const base = appUrl(new URL(request.url).origin);
    // verifyStripeSubscription limpia ids viejos (p. ej. de modo prueba) para poder pagar de nuevo
    const hasLiveSubscription = sub.stripeSubscriptionId && sub.status !== 'CANCELED' && (await verifyStripeSubscription(user.tenantId));
    const url = hasLiveSubscription ? await createPortalSession(user.tenantId, base) : await createCheckoutSession(user.tenantId, base);
    return NextResponse.json({ url });
  } catch (error) {
    console.error('Billing checkout error:', error);
    return NextResponse.json({ error: 'No se pudo abrir la pantalla de pago. Inténtalo de nuevo.' }, { status: 500 });
  }
}
