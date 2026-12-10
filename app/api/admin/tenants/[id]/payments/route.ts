import { NextRequest, NextResponse } from 'next/server';
import { addMonths, addYears } from 'date-fns';
import { prisma } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';
import { paymentSchema } from '@/lib/admin-schemas';
import { notifyTenantAdmins } from '@/lib/billing-notify';
import { formatMoney, PAYMENT_METHOD_LABELS } from '@/lib/plans';

export const dynamic = 'force-dynamic';

// Registrar un pago manual (transferencia, efectivo...) y mover el proximo cobro
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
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

    await logPlatform(admin.email, 'payment.create', params.id, { amount: p.amount, method: p.method, reference: p.reference ?? null });
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo registrar el pago');
  }
}

// Borrar un pago capturado por error (los de Stripe no se borran aqui)
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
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
