import { NextRequest, NextResponse } from 'next/server';
import { addMonths, addYears } from 'date-fns';
import { prisma } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';
import { invoiceSchema, paymentSchema } from '@/lib/admin-schemas';
import { notifyPlatformAdmins, notifyTenantAdmins } from '@/lib/billing-notify';
import { formatMoney, PAYMENT_METHOD_LABELS } from '@/lib/plans';

export const dynamic = 'force-dynamic';

// Registrar un pago manual (transferencia, efectivo...) y mover el proximo cobro
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    const parsed = paymentSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    const p = parsed.data;

    const sub = await prisma.subscription.findUnique({ where: { tenantId: params.id }, include: { plan: true } });
    if (!sub) return NextResponse.json({ error: 'Primero asígnale un plan a la agencia' }, { status: 400 });

    // El periodo pagado empieza donde terminaba el anterior (o el dia del pago si ya habia vencido hace mucho)
    const start = sub.currentPeriodEnd && sub.currentPeriodEnd > new Date(p.paidAt.getTime() - 60 * 86_400_000) ? sub.currentPeriodEnd : p.paidAt;
    const end = sub.interval === 'YEARLY' ? addYears(start, 1) : addMonths(start, 1);

    const [payment] = await prisma.$transaction([
      prisma.subscriptionPayment.create({
        data: {
          tenantId: params.id,
          amount: p.amount,
          currency: sub.plan?.currency ?? 'MXN',
          paidAt: p.paidAt,
          method: p.method,
          reference: p.reference || null,
          notes: p.notes || null,
          periodStart: p.extendPeriod ? start : null,
          periodEnd: p.extendPeriod ? end : null,
          createdBy: admin.email,
        },
      }),
      ...(p.extendPeriod
        ? [
            prisma.subscription.update({
              where: { tenantId: params.id },
              data: {
                currentPeriodEnd: end,
                // Un pago reactiva lo que estaba esperando pago (no una pausa manual)
                ...(['TRIAL', 'PENDING', 'PAST_DUE'].includes(sub.status) ? { status: 'ACTIVE' } : {}),
              },
            }),
          ]
        : []),
    ]);

    // La agencia recibe el aviso con su recibo
    void notifyTenantAdmins(params.id, {
      title: '✅ Recibimos tu pago',
      body: `Pago de ${formatMoney(p.amount, sub.plan?.currency)} (${PAYMENT_METHOD_LABELS[p.method]}).${p.extendPeriod ? ` Tu plan queda pagado hasta el ${new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }).format(end)}.` : ''}`,
      url: `/cuenta/recibo/${payment.id}`,
    });

    // Si pidio factura, que no se te pase
    const fiscal = await prisma.fiscalProfile.findUnique({ where: { tenantId: params.id }, select: { rfc: true } });
    if (fiscal) {
      void notifyPlatformAdmins({ title: '🧾 Factura por emitir', body: `Registraste un pago con factura (RFC ${fiscal.rfc}). Adjúntala en Facturas.`, url: '/admin/facturas' });
    }

    await logPlatform(admin.email, 'payment.create', params.id, { amount: p.amount, method: p.method, reference: p.reference ?? null });
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo registrar el pago');
  }
}

// Borrar un pago capturado por error (los de Stripe no se borran aqui)
export async function DELETE(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    const paymentId = new URL(request.url).searchParams.get('paymentId');
    if (!paymentId) return NextResponse.json({ error: 'Falta el pago' }, { status: 400 });
    const payment = await prisma.subscriptionPayment.findFirst({ where: { id: paymentId, tenantId: params.id } });
    if (!payment) return NextResponse.json({ error: 'Pago no encontrado' }, { status: 404 });
    if (payment.stripeInvoiceId) return NextResponse.json({ error: 'Los pagos de Stripe se reembolsan desde Stripe.' }, { status: 400 });
    await prisma.subscriptionPayment.delete({ where: { id: payment.id } });
    await logPlatform(admin.email, 'payment.delete', params.id, { amount: payment.amount, paidAt: payment.paidAt.toISOString() });
    return NextResponse.json({ success: true, note: 'El próximo cobro no se movió: ajústalo a mano si hace falta.' });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo borrar el pago');
  }
}

// Adjuntar (o quitar) la factura de un pago
export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    const parsed = invoiceSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    const { paymentId, invoiceFolio, invoiceUrl } = parsed.data;
    const payment = await prisma.subscriptionPayment.findFirst({ where: { id: paymentId, tenantId: params.id } });
    if (!payment) return NextResponse.json({ error: 'Pago no encontrado' }, { status: 404 });

    const issued = Boolean(invoiceFolio);
    await prisma.subscriptionPayment.update({
      where: { id: payment.id },
      data: issued ? { invoiceFolio, invoiceUrl, invoicedAt: payment.invoicedAt ?? new Date() } : { invoiceFolio: null, invoiceUrl: null, invoicedAt: null },
    });
    if (issued && !payment.invoicedAt) {
      void notifyTenantAdmins(params.id, {
        title: '🧾 Tu factura está lista',
        body: `Ya está la factura de tu pago de ${formatMoney(payment.amount, payment.currency)} (folio ${invoiceFolio}).`,
        url: '/cuenta',
        email: {
          subject: 'Tu factura de NIIX',
          heading: 'Tu factura está lista',
          paragraphs: [`Emitimos la factura de tu pago de ${formatMoney(payment.amount, payment.currency)}, folio ${invoiceFolio}.`, 'La puedes descargar desde «Mi plan».'],
          ctaLabel: 'Ver mi factura',
          tone: 'success',
        },
      });
    }
    await logPlatform(admin.email, issued ? 'invoice.attach' : 'invoice.remove', params.id, { paymentId: payment.id, folio: invoiceFolio });
    return NextResponse.json({ success: true });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo guardar la factura');
  }
}
