import Stripe from 'stripe';
import type { Plan, Subscription } from '@prisma/client';
import { prisma } from './prisma';
import { effectivePrice, formatMoney } from './plans';
import { notifyPlatformAdmins, notifyTenantAdmins } from './billing-notify';
import { CAMPAIGN_PACK_SIZE, monthKeyMx } from './campaigns-shared';
import { grantCampaignCredit } from './campaigns';

// Cobro con tarjeta. La pantalla de pago es la de Stripe (Checkout): los datos de
// la tarjeta nunca pasan por nuestro servidor. Variables:
//   STRIPE_SECRET_KEY      sk_live_... / sk_test_...
//   STRIPE_WEBHOOK_SECRET  whsec_... (Stripe › Developers › Webhooks › /api/billing/webhook)

const globalForStripe = globalThis as unknown as { tfStripe?: Stripe };

export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  if (!globalForStripe.tfStripe) globalForStripe.tfStripe = new Stripe(key);
  return globalForStripe.tfStripe;
}

export function requireStripe(): Stripe {
  const stripe = getStripe();
  if (!stripe) throw new Error('Stripe no está configurado (falta STRIPE_SECRET_KEY).');
  return stripe;
}

/** URL base para regresar de Stripe. */
export function appUrl(fallbackOrigin: string): string {
  return (process.env.NEXTAUTH_URL || fallbackOrigin).replace(/\/$/, '');
}

const toCents = (amount: number) => Math.round(amount * 100);

/** Producto de Stripe del plan (se crea la primera vez). */
export async function ensureStripeProduct(plan: Plan): Promise<string> {
  const stripe = requireStripe();
  if (plan.stripeProductId) {
    try {
      const p = await stripe.products.retrieve(plan.stripeProductId);
      if (!p.deleted) {
        if (p.name !== `NIIX ${plan.name}`) await stripe.products.update(p.id, { name: `NIIX ${plan.name}` });
        return p.id;
      }
    } catch {
      /* borrado en Stripe o de otra cuenta: se crea otro */
    }
  }
  const product = await stripe.products.create({ name: `NIIX ${plan.name}`, metadata: { planId: plan.id } });
  await prisma.plan.update({ where: { id: plan.id }, data: { stripeProductId: product.id } });
  return product.id;
}

function priceData(productId: string, sub: Pick<Subscription, 'interval' | 'priceOverride' | 'extraUsers' | 'extraUserPrice' | 'extraStorageGb' | 'extraStoragePrice' | 'extraAiPacks' | 'extraAiPackPrice' | 'discountType' | 'discountValue' | 'discountEndsAt'> & { plan: Plan }) {
  return {
    currency: sub.plan.currency.toLowerCase(),
    product: productId,
    unit_amount: toCents(effectivePrice(sub)),
    recurring: { interval: sub.interval === 'YEARLY' ? ('year' as const) : ('month' as const) },
  };
}

/** Stripe dice que el objeto no existe (p. ej. un id de modo prueba usado con claves reales). */
function isStripeMissing(error: unknown): boolean {
  const e = error as { code?: string; statusCode?: number } | null;
  return e?.code === 'resource_missing' || e?.statusCode === 404;
}

/** Olvida los ids de Stripe que ya no existen (al pasar de modo prueba a real). */
async function forgetStripeIds(tenantId: string, alsoCustomer: boolean): Promise<void> {
  await prisma.subscription.update({
    where: { tenantId },
    data: alsoCustomer ? { stripeSubscriptionId: null, stripeCustomerId: null } : { stripeSubscriptionId: null },
  });
}

/**
 * Revisa que la suscripcion guardada siga existiendo en Stripe. Si no existe (o el
 * cliente tampoco), borra los ids para que la agencia pueda pagar de nuevo.
 * Devuelve true si hay una suscripcion viva.
 */
export async function verifyStripeSubscription(tenantId: string): Promise<boolean> {
  const stripe = requireStripe();
  const sub = await prisma.subscription.findUnique({ where: { tenantId } });
  if (!sub?.stripeSubscriptionId) return false;
  try {
    const remote = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
    return remote.status !== 'canceled';
  } catch (error) {
    if (!isStripeMissing(error)) throw error;
    let customerMissing = true;
    if (sub.stripeCustomerId) {
      try {
        const c = await stripe.customers.retrieve(sub.stripeCustomerId);
        customerMissing = Boolean(c.deleted);
      } catch (err) {
        if (!isStripeMissing(err)) throw err;
      }
    }
    await forgetStripeIds(tenantId, customerMissing);
    return false;
  }
}

/** Cliente de Stripe de la agencia (se crea la primera vez, o de nuevo si el guardado ya no existe). */
export async function ensureStripeCustomer(tenantId: string): Promise<string> {
  const stripe = requireStripe();
  const sub = await prisma.subscription.findUniqueOrThrow({ where: { tenantId }, include: { tenant: true } });
  if (sub.stripeCustomerId) {
    try {
      const existing = await stripe.customers.retrieve(sub.stripeCustomerId);
      if (!existing.deleted) return sub.stripeCustomerId;
    } catch (error) {
      if (!isStripeMissing(error)) throw error;
    }
    // El cliente guardado no existe en esta cuenta/modo de Stripe: se crea otro
    await forgetStripeIds(tenantId, true);
  }
  const customer = await stripe.customers.create({
    name: sub.tenant.name,
    email: sub.tenant.email,
    phone: sub.tenant.phone || undefined,
    metadata: { tenantId },
  });
  await prisma.subscription.update({ where: { tenantId }, data: { stripeCustomerId: customer.id } });
  return customer.id;
}

/** Pantalla de pago de Stripe para iniciar la suscripcion. */
export async function createCheckoutSession(tenantId: string, baseUrl: string): Promise<string> {
  const stripe = requireStripe();
  const sub = await prisma.subscription.findUniqueOrThrow({ where: { tenantId }, include: { plan: true } });
  if (!sub.plan) throw new Error('La agencia no tiene plan asignado.');
  if (effectivePrice({ ...sub, plan: sub.plan }) <= 0) throw new Error('Este plan no tiene costo.');
  const customer = await ensureStripeCustomer(tenantId);
  const productId = await ensureStripeProduct(sub.plan);

  // Si aun le quedan dias de prueba, Stripe cobra hasta que termine (minimo 48 h segun Stripe)
  const trialEnd = sub.status === 'TRIAL' && sub.trialEndsAt && sub.trialEndsAt.getTime() - Date.now() > 49 * 3600_000 ? Math.floor(sub.trialEndsAt.getTime() / 1000) : undefined;

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer,
    client_reference_id: tenantId,
    locale: 'es',
    line_items: [{ price_data: priceData(productId, { ...sub, plan: sub.plan }), quantity: 1 }],
    subscription_data: { metadata: { tenantId }, ...(trialEnd ? { trial_end: trialEnd } : {}) },
    metadata: { tenantId },
    // Stripe cambia {CHECKOUT_SESSION_ID} por el id real: al volver se confirma el pago sin esperar al webhook
    success_url: `${baseUrl}/cuenta?pago=ok&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}/cuenta?pago=cancelado`,
  });
  if (!session.url) throw new Error('Stripe no devolvió la pantalla de pago.');
  return session.url;
}

/** Portal de Stripe: cambiar tarjeta, ver facturas. */
export async function createPortalSession(tenantId: string, baseUrl: string): Promise<string> {
  const stripe = requireStripe();
  const customer = await ensureStripeCustomer(tenantId);
  const session = await stripe.billingPortal.sessions.create({ customer, return_url: `${baseUrl}/cuenta`, locale: 'es' });
  return session.url;
}

// ── Cambios hechos desde /admin que deben reflejarse en Stripe ──

/** Cambia el precio de la suscripcion de Stripe (plan, periodo o precio especial). Sin prorrateo. */
export async function syncStripePrice(tenantId: string): Promise<void> {
  const stripe = getStripe();
  if (!stripe) return;
  const sub = await prisma.subscription.findUnique({ where: { tenantId }, include: { plan: true } });
  if (!sub?.stripeSubscriptionId || !sub.plan) return;
  let remote: Stripe.Subscription;
  try {
    remote = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
  } catch (error) {
    if (!isStripeMissing(error)) throw error;
    await forgetStripeIds(tenantId, false);
    return;
  }
  const item = remote.items.data[0];
  if (!item || remote.status === 'canceled') return;
  const productId = await ensureStripeProduct(sub.plan);
  await stripe.subscriptions.update(sub.stripeSubscriptionId, {
    items: [{ id: item.id, price_data: priceData(productId, { ...sub, plan: sub.plan }) }],
    proration_behavior: 'none',
  });
}

// ── Subir de plan con prorrateo: se cobra HOY la parte proporcional de los dias que faltan ──

/** Suscripcion activa en Stripe lista para cambiar de plan (o null si la agencia no paga por Stripe). */
async function upgradeContext(tenantId: string, planId: string) {
  const stripe = getStripe();
  if (!stripe) return null;
  const [sub, target] = await Promise.all([
    prisma.subscription.findUnique({ where: { tenantId }, include: { plan: true } }),
    prisma.plan.findUnique({ where: { id: planId } }),
  ]);
  if (!sub?.stripeSubscriptionId || !sub.plan || !target) return null;
  let remote: Stripe.Subscription;
  try {
    remote = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
  } catch (error) {
    if (isStripeMissing(error)) return null;
    throw error;
  }
  const item = remote.items.data[0];
  if (!item || !['active', 'trialing'].includes(remote.status)) return null;
  const productId = await ensureStripeProduct(target);
  return {
    stripe,
    remote,
    item,
    trialing: remote.status === 'trialing',
    currency: target.currency,
    items: [{ id: item.id, price_data: priceData(productId, { ...sub, plan: target }) }],
  };
}

export interface UpgradePreview {
  /** Lo que se cobra hoy (0 en periodo de prueba o si no paga por Stripe) */
  dueNow: number;
  currency: string;
  /** Fecha del siguiente cobro normal (ISO) */
  nextChargeAt: string | null;
  /** Para que el cobro real sea exactamente el de la vista previa */
  prorationDate: number | null;
  viaStripe: boolean;
}

/** Cuanto se cobraria hoy por subir al plan (calculado por Stripe, no por nosotros). */
export async function previewPlanUpgrade(tenantId: string, planId: string): Promise<UpgradePreview> {
  const ctx = await upgradeContext(tenantId, planId);
  if (!ctx) return { dueNow: 0, currency: 'MXN', nextChargeAt: null, prorationDate: null, viaStripe: false };
  const nextChargeAt = new Date(ctx.item.current_period_end * 1000).toISOString();
  // En prueba no hay nada que prorratear: el precio nuevo aplica al primer cobro
  if (ctx.trialing) return { dueNow: 0, currency: ctx.currency, nextChargeAt, prorationDate: null, viaStripe: true };
  const prorationDate = Math.floor(Date.now() / 1000);
  const preview = await ctx.stripe.invoices.createPreview({
    customer: typeof ctx.remote.customer === 'string' ? ctx.remote.customer : ctx.remote.customer.id,
    subscription: ctx.remote.id,
    subscription_details: { items: ctx.items, proration_behavior: 'always_invoice', proration_date: prorationDate },
  });
  // Solo las lineas de prorrateo: es lo que se cobra al momento
  const cents = preview.lines.data
    .filter((l) => l.parent?.subscription_item_details?.proration || l.parent?.invoice_item_details?.proration)
    .reduce((s, l) => s + l.amount, 0);
  return { dueNow: Math.max(0, cents) / 100, currency: ctx.currency, nextChargeAt, prorationDate, viaStripe: true };
}

/**
 * Cambia el precio en Stripe y cobra la diferencia al momento. Si la tarjeta es
 * rechazada Stripe no aplica el cambio (error_if_incomplete) y aqui se lanza el
 * error: el plan NO se sube. Devuelve false si la agencia no paga por Stripe.
 */
export async function applyPlanUpgrade(tenantId: string, planId: string, prorationDate: number | null): Promise<boolean> {
  const ctx = await upgradeContext(tenantId, planId);
  if (!ctx) return false;
  await ctx.stripe.subscriptions.update(ctx.remote.id, {
    items: ctx.items,
    ...(ctx.trialing
      ? { proration_behavior: 'none' as const }
      : {
          proration_behavior: 'always_invoice' as const,
          payment_behavior: 'error_if_incomplete' as const,
          // Solo se respeta si es reciente (la vista previa de hace unos minutos)
          ...(prorationDate && Date.now() / 1000 - prorationDate < 30 * 60 ? { proration_date: prorationDate } : {}),
        }),
  });
  return true;
}

/** Mensaje claro cuando Stripe rechaza el cobro. */
export function stripeChargeError(error: unknown): string | null {
  const e = error as { type?: string; code?: string; message?: string };
  if (e?.type === 'StripeCardError' || e?.code === 'card_declined' || e?.code === 'subscription_payment_intent_requires_action') {
    return 'Tu tarjeta no aceptó el cobro. Revísala en "Administrar pago" o usa otra y vuelve a intentarlo. Tu plan no cambió.';
  }
  return null;
}

/** Pausa o reanuda el cobro en Stripe (la cuenta pausada no se cobra). */
export async function setStripePaused(tenantId: string, paused: boolean): Promise<void> {
  const stripe = getStripe();
  if (!stripe) return;
  const sub = await prisma.subscription.findUnique({ where: { tenantId } });
  if (!sub?.stripeSubscriptionId) return;
  try {
    await stripe.subscriptions.update(sub.stripeSubscriptionId, { pause_collection: paused ? { behavior: 'void' } : '' });
  } catch (error) {
    if (!isStripeMissing(error)) throw error;
    await forgetStripeIds(tenantId, false);
  }
}

export async function cancelStripeSubscription(tenantId: string): Promise<void> {
  const stripe = getStripe();
  if (!stripe) return;
  const sub = await prisma.subscription.findUnique({ where: { tenantId } });
  if (!sub?.stripeSubscriptionId) return;
  try {
    await stripe.subscriptions.cancel(sub.stripeSubscriptionId);
  } catch (error) {
    if (isStripeMissing(error)) {
      await forgetStripeIds(tenantId, false);
      return;
    }
    // Ya cancelada en Stripe
    console.error('Stripe cancel failed:', error);
  }
}

// ── Webhook: Stripe nos avisa de pagos y cambios ──

const STATUS_FROM_STRIPE: Record<string, string> = {
  trialing: 'TRIAL',
  active: 'ACTIVE',
  past_due: 'PAST_DUE',
  unpaid: 'PAST_DUE',
  incomplete: 'PENDING',
  incomplete_expired: 'CANCELED',
  canceled: 'CANCELED',
  paused: 'PAUSED',
};

const fromUnix = (s: number | null | undefined) => (s ? new Date(s * 1000) : null);

/** Copia el estado de la suscripcion de Stripe a la nuestra. */
export async function syncFromStripeSubscription(remote: Stripe.Subscription): Promise<void> {
  const tenantId = remote.metadata?.tenantId;
  const local = await prisma.subscription.findFirst({
    where: { OR: [{ stripeSubscriptionId: remote.id }, ...(tenantId ? [{ tenantId }] : [])] },
  });
  if (!local) return;
  const status = STATUS_FROM_STRIPE[remote.status] ?? local.status;
  const periodEnd = fromUnix(remote.items.data[0]?.current_period_end);
  await prisma.subscription.update({
    where: { id: local.id },
    data: {
      stripeSubscriptionId: remote.id,
      stripeCustomerId: typeof remote.customer === 'string' ? remote.customer : remote.customer.id,
      billingMode: 'STRIPE',
      // Una pausa puesta por el dueño de la plataforma no la quita Stripe
      status: local.status === 'PAUSED' && local.pausedAt ? 'PAUSED' : status,
      trialEndsAt: remote.trial_end ? fromUnix(remote.trial_end) : local.trialEndsAt,
      currentPeriodEnd: periodEnd ?? local.currentPeriodEnd,
      canceledAt: remote.status === 'canceled' ? (fromUnix(remote.canceled_at) ?? new Date()) : local.canceledAt,
    },
  });
}

function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const ref = invoice.parent?.subscription_details?.subscription;
  if (!ref) return null;
  return typeof ref === 'string' ? ref : ref.id;
}

/** Guarda el pago de una factura pagada (una sola vez) y avisa a la agencia y a la plataforma. */
async function recordInvoicePayment(invoice: Stripe.Invoice): Promise<void> {
  const subId = invoiceSubscriptionId(invoice);
  if (!subId || !invoice.id || invoice.status !== 'paid' || invoice.amount_paid <= 0) return;
  const local = await prisma.subscription.findUnique({ where: { stripeSubscriptionId: subId } });
  if (!local) return;
  const line = invoice.lines.data[0];
  let saved: { id: string };
  try {
    // create (no upsert): si el webhook y la pagina de regreso llegan a la vez, solo uno gana y avisa
    saved = await prisma.subscriptionPayment.create({
      data: {
        tenantId: local.tenantId,
        amount: invoice.amount_paid / 100,
        currency: invoice.currency.toUpperCase(),
        paidAt: fromUnix(invoice.status_transitions?.paid_at) ?? new Date(),
        method: 'STRIPE',
        reference: invoice.number ?? invoice.id,
        periodStart: fromUnix(line?.period?.start),
        periodEnd: fromUnix(line?.period?.end),
        stripeInvoiceId: invoice.id,
        receiptUrl: invoice.hosted_invoice_url ?? null,
        createdBy: 'stripe',
      },
      select: { id: true },
    });
  } catch (err) {
    // Ya estaba guardado (Stripe reenvia eventos): solo se actualiza el link del recibo
    if ((err as { code?: string }).code !== 'P2002') throw err;
    await prisma.subscriptionPayment.update({ where: { stripeInvoiceId: invoice.id }, data: { receiptUrl: invoice.hosted_invoice_url ?? null } });
    return;
  }
  const amount = formatMoney(invoice.amount_paid / 100, invoice.currency.toUpperCase());
  const tenant = await prisma.tenant.findUnique({ where: { id: local.tenantId }, select: { name: true } });
  await notifyTenantAdmins(local.tenantId, {
    title: '✅ Recibimos tu pago',
    body: `Pago de ${amount} de tu plan de NIIX. ¡Gracias!`,
    url: `/cuenta/recibo/${saved.id}`,
  });
  await notifyPlatformAdmins({ title: '💳 Pago recibido', body: `${tenant?.name ?? 'Una agencia'} pagó ${amount} con tarjeta.`, url: `/admin/agencias/${local.tenantId}` });
  const fiscal = await prisma.fiscalProfile.findUnique({ where: { tenantId: local.tenantId }, select: { rfc: true } });
  if (fiscal) await notifyPlatformAdmins({ title: '🧾 Factura por emitir', body: `${tenant?.name ?? 'Una agencia'} pagó con tarjeta y pidió factura (RFC ${fiscal.rfc}).`, url: '/admin/facturas' });
}

/**
 * Al volver de la pantalla de pago: confirma la sesion directo con Stripe y activa
 * la cuenta al instante, sin depender de que llegue el webhook. Solo acepta sesiones
 * de esta misma agencia. Repetirla no duplica nada (el webhook hace lo mismo).
 */
export async function confirmCheckoutSession(sessionId: string, tenantId: string): Promise<boolean> {
  const stripe = requireStripe();
  const s = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['invoice'] });
  if ((s.metadata?.tenantId ?? s.client_reference_id) !== tenantId) return false;
  if (s.mode !== 'subscription' || s.status !== 'complete') return false;
  const subId = typeof s.subscription === 'string' ? s.subscription : s.subscription?.id;
  if (!subId) return false;
  await prisma.subscription.updateMany({ where: { tenantId }, data: { stripeSubscriptionId: subId, billingMode: 'STRIPE' } });
  if (s.invoice && typeof s.invoice !== 'string') await recordInvoicePayment(s.invoice);
  await syncFromStripeSubscription(await stripe.subscriptions.retrieve(subId));
  return true;
}

export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  const stripe = requireStripe();
  switch (event.type) {
    case 'checkout.session.async_payment_succeeded':
      if (event.data.object.metadata?.kind === 'campaign_pack') await grantPackFromSession(event.data.object);
      return;
    case 'checkout.session.completed': {
      if (event.data.object.metadata?.kind === 'campaign_pack') {
        await grantPackFromSession(event.data.object);
        return;
      }
      const s = event.data.object;
      const tenantId = s.metadata?.tenantId ?? s.client_reference_id;
      const subId = typeof s.subscription === 'string' ? s.subscription : s.subscription?.id;
      if (!tenantId || !subId) return;
      await prisma.subscription.updateMany({ where: { tenantId }, data: { stripeSubscriptionId: subId, billingMode: 'STRIPE' } });
      await syncFromStripeSubscription(await stripe.subscriptions.retrieve(subId));
      return;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await syncFromStripeSubscription(event.data.object);
      return;
    case 'invoice.paid': {
      const invoice = event.data.object;
      const subId = invoiceSubscriptionId(invoice);
      if (!subId || !invoice.id) return;
      await recordInvoicePayment(invoice);
      await syncFromStripeSubscription(await stripe.subscriptions.retrieve(subId));
      return;
    }
    case 'invoice.payment_failed': {
      const subId = invoiceSubscriptionId(event.data.object);
      if (!subId) return;
      await prisma.subscription.updateMany({ where: { stripeSubscriptionId: subId, status: { notIn: ['PAUSED', 'CANCELED'] } }, data: { status: 'PAST_DUE' } });
      const local = await prisma.subscription.findUnique({ where: { stripeSubscriptionId: subId }, include: { tenant: { select: { name: true } } } });
      if (local) {
        await notifyTenantAdmins(local.tenantId, {
          title: '⚠️ No se pudo cobrar tu plan',
          body: 'Stripe no pudo cobrar a tu tarjeta. Actualízala para no perder el acceso.',
          email: {
            subject: 'No se pudo cobrar tu plan de NIIX',
            heading: 'No se pudo cobrar tu plan',
            paragraphs: [`Hola, ${local.tenant.name}. El cobro de tu plan con tarjeta no pasó.`, 'Actualiza tu tarjeta para no perder el acceso. Stripe reintentará el cobro.'],
            ctaLabel: 'Actualizar tarjeta',
            tone: 'danger',
          },
        });
        await notifyPlatformAdmins({ title: '❌ Cobro fallido', body: `No se pudo cobrar a ${local.tenant.name}.`, url: `/admin/agencias/${local.tenantId}` });
      }
      return;
    }
    default:
      return;
  }
}

/** Pantalla de pago (un solo cobro) para contactos extra de campañas de este mes. */
export async function createCampaignPackCheckout(tenantId: string, userId: string, packs: number, baseUrl: string): Promise<string> {
  const stripe = requireStripe();
  const sub = await prisma.subscription.findUniqueOrThrow({ where: { tenantId }, include: { plan: true } });
  const price = sub.plan?.campaignPackPrice ?? null;
  if (!sub.plan || price == null || price <= 0 || sub.plan.maxCampaignContacts == null) throw new Error('Tu plan no tiene paquetes extra de campañas.');
  const customer = await ensureStripeCustomer(tenantId);
  const month = monthKeyMx();
  const contacts = packs * CAMPAIGN_PACK_SIZE;
  const metadata = { tenantId, kind: 'campaign_pack', packs: String(packs), contacts: String(contacts), month, userId };
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer,
    client_reference_id: tenantId,
    locale: 'es',
    line_items: [
      {
        price_data: {
          currency: sub.plan.currency.toLowerCase(),
          product_data: { name: `${CAMPAIGN_PACK_SIZE.toLocaleString('es-MX')} contactos de campañas de WhatsApp`, description: `Solo para ${month}` },
          unit_amount: toCents(price),
        },
        quantity: packs,
      },
    ],
    invoice_creation: { enabled: true, invoice_data: { metadata } },
    payment_intent_data: { metadata },
    metadata,
    success_url: `${baseUrl}/campanas?paquete=ok`,
    cancel_url: `${baseUrl}/campanas`,
  });
  if (!session.url) throw new Error('Stripe no devolvió la pantalla de pago.');
  return session.url;
}

/** Pago de un paquete de campañas confirmado: se suman los contactos (una sola vez). */
async function grantPackFromSession(s: Stripe.Checkout.Session): Promise<void> {
  const md = s.metadata ?? {};
  if (s.payment_status !== 'paid' || !md.tenantId || !md.month) return;
  const contacts = Number(md.contacts);
  if (!Number.isInteger(contacts) || contacts <= 0) return;
  const invoiceId = typeof s.invoice === 'string' ? s.invoice : (s.invoice?.id ?? null);
  let receiptUrl: string | null = null;
  if (invoiceId) {
    try {
      receiptUrl = (await requireStripe().invoices.retrieve(invoiceId)).hosted_invoice_url ?? null;
    } catch {
      /* sin recibo: no pasa nada */
    }
  }
  await grantCampaignCredit({
    tenantId: md.tenantId,
    month: md.month,
    contacts,
    amount: (s.amount_total ?? 0) / 100,
    currency: (s.currency ?? 'mxn').toUpperCase(),
    source: 'STRIPE',
    stripeSessionId: s.id,
    createdById: md.userId || null,
    invoiceId,
    receiptUrl,
  });
}
