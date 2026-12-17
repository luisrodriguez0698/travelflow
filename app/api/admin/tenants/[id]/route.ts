import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma, prismaBase } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';
import { deleteTenantSchema, tenantActionSchema } from '@/lib/admin-schemas';
import { rateLimit } from '@/lib/rate-limit';
import { deleteTenantFiles } from '@/lib/storage-usage';
import { forgetAiPlan } from '@/lib/ai';
import { isPlatformAdminEmail } from '@/lib/platform-core';
import { cancelStripeSubscription, getStripe, setStripePaused, syncStripePrice } from '@/lib/stripe';
import { notifyTenantAdmins } from '@/lib/billing-notify';
import { grantCampaignCredit } from '@/lib/campaigns';
import { monthKeyMx } from '@/lib/campaigns-shared';

export const dynamic = 'force-dynamic';

// Acciones del dueño de la plataforma sobre la suscripcion de una agencia
export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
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
        void notifyTenantAdmins(tenant.id, {
          title: '⏸️ Tu cuenta fue pausada',
          body: body.reason ? `Motivo: ${body.reason}` : 'Escríbenos para reactivarla. Tus datos están guardados.',
          email: {
            subject: 'Tu cuenta de NIIX fue pausada',
            heading: 'Tu cuenta fue pausada',
            paragraphs: [body.reason ? `Motivo: ${body.reason}` : 'Tu cuenta quedó en pausa.', 'Tus datos están guardados. Escríbenos para reactivarla.'],
            ctaLabel: 'Ver mi plan',
            tone: 'warn',
          },
        });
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
        void notifyTenantAdmins(tenant.id, {
          title: '▶️ Tu cuenta está activa de nuevo',
          body: 'Ya puedes usar NIIX normalmente.',
          url: '/dashboard',
          email: { subject: 'Tu cuenta de NIIX está activa', heading: '¡Tu cuenta está activa de nuevo!', paragraphs: ['Ya puedes usar NIIX normalmente.'], ctaLabel: 'Entrar', tone: 'success' },
        });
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
      case 'discount': {
        if (!sub) return NextResponse.json({ error: 'Primero asígnale un plan' }, { status: 400 });
        const on = body.discountType != null && body.discountValue != null;
        if (on && body.discountType === 'PERCENT' && body.discountValue! > 100) return NextResponse.json({ error: 'El porcentaje no puede pasar de 100' }, { status: 400 });
        await prisma.subscription.update({
          where: { tenantId: tenant.id },
          data: on
            ? { discountType: body.discountType, discountValue: body.discountValue, discountEndsAt: body.discountEndsAt }
            : { discountType: null, discountValue: null, discountEndsAt: null },
        });
        if (sub.stripeSubscriptionId) await stripeTry(() => syncStripePrice(tenant.id));
        break;
      }
      case 'seats': {
        if (!sub) return NextResponse.json({ error: 'Primero asígnale un plan' }, { status: 400 });
        await prisma.subscription.update({
          where: { tenantId: tenant.id },
          data: { extraUsers: body.extraUsers, extraUserPrice: body.extraUsers > 0 ? body.extraUserPrice : 0 },
        });
        if (sub.stripeSubscriptionId) await stripeTry(() => syncStripePrice(tenant.id));
        break;
      }
      case 'storage': {
        if (!sub) return NextResponse.json({ error: 'Primero asígnale un plan' }, { status: 400 });
        await prisma.subscription.update({
          where: { tenantId: tenant.id },
          data: { extraStorageGb: body.extraStorageGb, extraStoragePrice: body.extraStorageGb > 0 ? body.extraStoragePrice : 0 },
        });
        if (sub.stripeSubscriptionId) await stripeTry(() => syncStripePrice(tenant.id));
        break;
      }
      case 'ai': {
        if (!sub) return NextResponse.json({ error: 'Primero asígnale un plan' }, { status: 400 });
        await prisma.subscription.update({
          where: { tenantId: tenant.id },
          data: { extraAiPacks: body.extraAiPacks, extraAiPackPrice: body.extraAiPacks > 0 ? body.extraAiPackPrice : 0 },
        });
        forgetAiPlan(tenant.id);
        if (sub.stripeSubscriptionId) await stripeTry(() => syncStripePrice(tenant.id));
        break;
      }
      case 'campaignCredit': {
        await grantCampaignCredit({ tenantId: tenant.id, month: monthKeyMx(), contacts: body.contacts, amount: body.amount, currency: 'MXN', source: 'ADMIN' });
        break;
      }
      case 'extras': {
        if (!sub) return NextResponse.json({ error: 'Primero asígnale un plan' }, { status: 400 });
        await prisma.subscription.update({ where: { tenantId: tenant.id }, data: { extraModules: Array.from(new Set(body.extraModules)) } });
        forgetAiPlan(tenant.id);
        break;
      }
    }

    await logPlatform(admin.email, `tenant.${body.action}`, tenant.id, JSON.parse(JSON.stringify(body)));
    return NextResponse.json({ success: true, warning: stripeWarning });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo guardar el cambio');
  }
}

/**
 * Elimina una agencia por completo (datos, usuarios, archivos, suscripcion).
 * Doble candado: el nombre exacto de la agencia + la contraseña del dueño de la plataforma.
 */
export async function DELETE(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    const parsed = deleteTenantSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Escribe el nombre y tu contraseña' }, { status: 400 });
    const { confirmName, password } = parsed.data;

    const rl = rateLimit(`platform-delete:${admin.email}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) return NextResponse.json({ error: `Demasiados intentos. Intenta de nuevo en ${rl.retryAfterSeconds} segundos.` }, { status: 429 });

    const tenant = await prismaBase.tenant.findUnique({
      where: { id: params.id },
      select: { id: true, name: true, email: true, users: { select: { email: true } }, subscription: { select: { stripeSubscriptionId: true } } },
    });
    if (!tenant) return NextResponse.json({ error: 'Agencia no encontrada' }, { status: 404 });

    // Tu propia agencia no se borra desde aqui (te quedarias sin acceso)
    if (tenant.users.some((u) => isPlatformAdminEmail(u.email))) {
      return NextResponse.json({ error: 'Esta agencia tiene una cuenta de administrador de la plataforma; no se puede eliminar desde aquí.' }, { status: 400 });
    }
    if (confirmName.trim() !== tenant.name.trim()) {
      return NextResponse.json({ error: 'El nombre no coincide. Escríbelo exactamente igual.' }, { status: 400 });
    }
    const me = await prismaBase.user.findUnique({ where: { email: admin.email }, select: { password: true } });
    if (!me || !(await bcrypt.compare(password, me.password))) {
      return NextResponse.json({ error: 'La contraseña es incorrecta' }, { status: 400 });
    }

    // 1) Stripe: que no se le vuelva a cobrar
    let stripeWarning: string | null = null;
    if (tenant.subscription?.stripeSubscriptionId && getStripe()) {
      try {
        await cancelStripeSubscription(tenant.id);
      } catch (error) {
        console.error('Stripe cancel on tenant delete failed:', error);
        stripeWarning = 'No se pudo cancelar en Stripe: revísalo en el panel de Stripe para que no se le cobre.';
      }
    }

    // 2) Base de datos. Relaciones con onDelete: Restrict se borran antes; el resto cae en cascada.
    await prismaBase.$transaction([
      prismaBase.supplierPayment.deleteMany({ where: { tenantId: tenant.id } }),
      prismaBase.booking.deleteMany({ where: { tenantId: tenant.id } }),
      prismaBase.subscriptionReminder.deleteMany({ where: { tenantId: tenant.id } }),
      prismaBase.tenant.delete({ where: { id: tenant.id } }),
    ]);

    // 3) Archivos (si falla, la agencia ya no existe; solo queda basura en el almacenamiento)
    let files = 0;
    try {
      files = await deleteTenantFiles(tenant.id);
    } catch (error) {
      console.error('Tenant files delete failed:', error);
    }

    await logPlatform(admin.email, 'tenant.delete', null, { tenantId: tenant.id, name: tenant.name, email: tenant.email, users: tenant.users.length, files });
    console.warn(`Tenant ${tenant.id} (${tenant.name}) deleted by platform admin`);
    return NextResponse.json({ ok: true, stripeWarning });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo eliminar la agencia');
  }
}
