import { NextRequest, NextResponse } from 'next/server';
import { getStripe, handleStripeEvent } from '@/lib/stripe';

export const dynamic = 'force-dynamic';

// Stripe avisa aqui de pagos, fallos y cambios de suscripcion.
// Configurar en Stripe › Developers › Webhooks con los eventos:
// checkout.session.completed, customer.subscription.created/updated/deleted,
// invoice.paid, invoice.payment_failed
export async function POST(request: NextRequest) {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return NextResponse.json({ error: 'Stripe no configurado' }, { status: 503 });

  const signature = request.headers.get('stripe-signature');
  if (!signature) return NextResponse.json({ error: 'Falta la firma' }, { status: 400 });

  let event;
  try {
    // La firma se valida contra el cuerpo exacto: por eso se lee como texto
    event = stripe.webhooks.constructEvent(await request.text(), signature, secret);
  } catch {
    return NextResponse.json({ error: 'Firma inválida' }, { status: 400 });
  }

  try {
    await handleStripeEvent(event);
    return NextResponse.json({ received: true });
  } catch (error) {
    // 500 = Stripe lo reintenta mas tarde
    console.error('Stripe webhook error:', event.type, error);
    return NextResponse.json({ error: 'No se pudo procesar' }, { status: 500 });
  }
}
