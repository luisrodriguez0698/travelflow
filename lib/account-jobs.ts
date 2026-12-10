import { prisma } from './prisma';
import { basePrice, formatMoney } from './plans';
import { claim, notifyPlatformAdmins, notifyTenantAdmins } from './billing-notify';
import { syncStripePrice } from './stripe';
import { sendBillingEmail } from './emails/billing-email';

// Tareas automaticas de las cuentas (las corre el programador interno cada hora; no repiten avisos).

const DAY = 86_400_000;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const fmtDay = (d: Date) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);

/** Descuentos por meses: aviso una semana antes y, al terminar, vuelve al precio normal (tambien en Stripe). */
export async function runDiscountEndings(): Promise<void> {
  const subs = await prisma.subscription.findMany({
    where: { discountType: { not: null }, discountEndsAt: { not: null, lte: new Date(Date.now() + 7 * DAY) } },
    include: { plan: true, tenant: { select: { name: true } } },
  });
  for (const sub of subs) {
    try {
      const end = sub.discountEndsAt!;
      const k = dayKey(end);
      const normal = formatMoney(basePrice(sub), sub.plan?.currency);
      const per = sub.interval === 'YEARLY' ? 'al año' : 'al mes';

      if (end.getTime() > Date.now()) {
        if (await claim(sub.tenantId, `discount-ending:${k}`)) {
          await notifyTenantAdmins(sub.tenantId, {
            title: '🎁 Tu descuento termina pronto',
            body: `Tu descuento termina el ${fmtDay(end)}. Después, tu plan cuesta ${normal} ${per}.`,
            email: {
              subject: 'Tu descuento de TravelFlow termina pronto',
              heading: 'Tu descuento termina pronto',
              paragraphs: [`Hola, ${sub.tenant.name}. El descuento de tu plan termina el ${fmtDay(end)}.`, `A partir de entonces tu plan ${sub.plan?.name ?? ''} cuesta ${normal} ${per}. No tienes que hacer nada.`],
              ctaLabel: 'Ver mi plan',
            },
          });
        }
        continue;
      }

      // Termino: se quita y el precio vuelve al normal
      await prisma.subscription.update({ where: { id: sub.id }, data: { discountType: null, discountValue: null, discountEndsAt: null } });
      if (sub.stripeSubscriptionId) {
        try {
          await syncStripePrice(sub.tenantId);
        } catch (error) {
          console.error('Stripe price sync after discount failed:', error);
          await notifyPlatformAdmins({
            title: '⚠️ Revisa un precio en Stripe',
            body: `Terminó el descuento de ${sub.tenant.name}, pero Stripe no se pudo actualizar. Cámbiale el precio en Stripe.`,
            url: `/admin/agencias/${sub.tenantId}`,
          });
        }
      }
      if (await claim(sub.tenantId, `discount-ended:${k}`)) {
        await notifyTenantAdmins(sub.tenantId, {
          title: 'Terminó tu descuento',
          body: `Desde ahora tu plan cuesta ${normal} ${per}. ¡Gracias por seguir con nosotros!`,
        });
      }
    } catch (error) {
      console.error('Discount ending failed for tenant', sub.tenantId, error);
    }
  }
}

/** Correo de bienvenida al registrarse. Nunca lanza error. */
export async function sendWelcomeEmail(to: string, agencyName: string): Promise<void> {
  try {
    await sendBillingEmail({
      to,
      subject: `¡Te damos la bienvenida a TravelFlow, ${agencyName}!`,
      heading: 'Tu agencia ya está en TravelFlow',
      paragraphs: [
        `Hola, ${agencyName}. Tu cuenta está lista. Para empezar con el pie derecho:`,
        '1) Sube tu logo y tus datos en Configuración: salen en tus PDF y en los links para clientes.',
        '2) Registra a tus clientes y tu primera venta con su plan de pagos.',
        '3) Invita a tu equipo desde Equipo para que cada quien registre sus ventas.',
        'En el Inicio verás cada día a quién cobrar y a quién escribir. Si tienes dudas, en cada pantalla está la «Guía paso a paso».',
      ],
      ctaLabel: 'Entrar a mi agencia',
      ctaPath: '/dashboard',
      tone: 'success',
    });
  } catch (error) {
    console.error('Welcome email failed:', error);
  }
}

/** A los 3 dias de registrarse, si no ha registrado ninguna venta: un empujon amable. */
export async function runOnboardingNudges(): Promise<void> {
  const now = Date.now();
  const tenants = await prisma.tenant.findMany({
    where: { isDemo: false, isPlatform: false, createdAt: { lte: new Date(now - 3 * DAY), gte: new Date(now - 7 * DAY) } },
    select: { id: true, name: true, _count: { select: { bookings: true } } },
  });
  for (const t of tenants) {
    try {
      if (t._count.bookings > 0) continue;
      if (!(await claim(t.id, 'nudge-3'))) continue;
      await notifyTenantAdmins(t.id, {
        title: '👋 ¿Te ayudamos a empezar?',
        body: 'Registra tu primera venta o cotización: en el Inicio tienes la guía paso a paso.',
        url: '/dashboard',
        email: {
          subject: '¿Te ayudamos a empezar con TravelFlow?',
          heading: 'Tu primera venta en 2 minutos',
          paragraphs: [
            `Hola, ${t.name}. Vimos que aún no registras ventas.`,
            'Empieza con una cotización: elige cliente, destino y precio, y mándasela por WhatsApp con su link. Cuando acepte, se convierte en venta con su plan de pagos.',
            'Si algo no queda claro, responde este correo y te ayudamos.',
          ],
          ctaLabel: 'Hacer mi primera cotización',
        },
      });
    } catch (error) {
      console.error('Onboarding nudge failed for tenant', t.id, error);
    }
  }
}
