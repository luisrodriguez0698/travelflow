import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';
import { tenantActionSchema } from '@/lib/admin-schemas';
import { cancelStripeSubscription, getStripe, setStripePaused, syncStripePrice } from '@/lib/stripe';

export const dynamic = 'force-dynamic';

// Acciones del dueño de la plataforma sobre la suscripcion de una agencia
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const admin = await requirePlatformAdmin();
    const parsed = tenantActionSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    const body = parsed.data;

    const tenant = await prisma.tenant.findUnique({ where: { id: params.id }, include: { subscription: true } });
    if (!tenant) return NextResponse.json({ error: 'Agencia no encontrada' }, { status: 404 });
    const sub = tenant.subscription;
    let stripeWarning: string | null = null;
    const stripeTry = async (fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (error) {
        console.error('Stripe sync from admin failed:', error);
        stripeWarning = 'Se guardó aquí, pero Stripe no se pudo actualizar. Revísalo en el panel de Stripe.';
      }
    };

    switch (body.action) {
      case 'update': {
        const plan = await prisma.plan.findUnique({ where: { id: body.planId } });
        if (!plan) return NextResponse.json({ error: 'Plan no encontrado' }, { status: 400 });
        const interval = body.interval === 'YEARLY' && plan.priceYearly == null && body.priceOverride == null ? 'MONTHLY' : body.interval;
        const data = {
          planId: plan.id,
          interval,
          billingMode: body.billingMode,
          status: body.status,
          priceOverride: body.priceOverride,
          trialEndsAt: body.trialEndsAt,
          currentPeriodEnd: body.currentPeriodEnd,
          notes: body.notes,
          pausedAt: body.status === 'PAUSED' ? (sub?.pausedAt ?? new Date()) : null,
          canceledAt: body.status === 'CANCELED' ? (sub?.canceledAt ?? new Date()) : null,
        };
        await prisma.subscription.upsert({ where: { tenantId: tenant.id }, create: { tenantId: tenant.id, ...data }, update: data });
        // El precio de Stripe sigue al plan, periodo o precio especial
        const priceChanged = sub && (sub.planId !== plan.id || sub.interval !== interval || sub.priceOverride !== body.priceOverride);
        if (sub?.stripeSubscriptionId && priceChanged) await stripeTry(() => syncStripePrice(tenant.id));
        break;
      }
      case 'pause': {
        if (!sub) return NextResponse.json({ error: 'Primero asígnale un plan' }, { status: 400 });
        await prisma.subscription.update({
          where: { tenantId: tenant.id },
          data: { status: 'PAUSED', pausedAt: new Date(), pauseReason: body.reason || null },
        });
        await stripeTry(() => setStripePaused(tenant.id, true));
        break;
      }
      case 'resume': {
        if (!sub) return NextResponse.json({ error: 'Primero asígnale un plan' }, { status: 400 });
        const inTrial = sub.trialEndsAt && sub.trialEndsAt > new Date() && !sub.currentPeriodEnd;
        await prisma.subscription.update({
          where: { tenantId: tenant.id },
          data: { status: inTrial ? 'TRIAL' : 'ACTIVE', pausedAt: null, pauseReason: null, canceledAt: null },
        });
        await stripeTry(() => setStripePaused(tenant.id, false));
        break;
      }
      case 'cancel': {
        if (!sub) return NextResponse.json({ error: 'Primero asígnale un plan' }, { status: 400 });
        await stripeTry(() => cancelStripeSubscription(tenant.id));
        await prisma.subscription.update({ where: { tenantId: tenant.id }, data: { status: 'CANCELED', canceledAt: new Date() } });
        break;
      }
      case 'extend_trial': {
        if (!sub) return NextResponse.json({ error: 'Primero asígnale un plan' }, { status: 400 });
        const from = sub.trialEndsAt && sub.trialEndsAt > new Date() ? sub.trialEndsAt : new Date();
        const trialEndsAt = new Date(from.getTime() + body.days * 86_400_000);
        await prisma.subscription.update({ where: { tenantId: tenant.id }, data: { status: 'TRIAL', trialEndsAt } });
        if (sub.stripeSubscriptionId) {
          await stripeTry(async () => {
            await getStripe()?.subscriptions.update(sub.stripeSubscriptionId!, { trial_end: Math.floor(trialEndsAt.getTime() / 1000), proration_behavior: 'none' });
          });
        }
        break;
      }
    }

    await logPlatform(admin.email, `tenant.${body.action}`, tenant.id, JSON.parse(JSON.stringify(body)));
    return NextResponse.json({ success: true, warning: stripeWarning });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo guardar el cambio');
  }
}
