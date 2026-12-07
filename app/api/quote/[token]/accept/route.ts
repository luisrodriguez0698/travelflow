import { NextRequest, NextResponse } from 'next/server';
import { prismaBase } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { acceptQuote } from '@/lib/quote-tracking';

export const dynamic = 'force-dynamic';

/** Publico: el cliente presiono "Quiero apartar" en su cotizacion (/c/<token>). */
export async function POST(request: NextRequest, { params }: { params: { token: string } }) {
  try {
    const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
    const rl = rateLimit(`quote-accept:${ip}`, 10, 10 * 60 * 1000);
    if (!rl.allowed) return NextResponse.json({ error: 'Demasiados intentos, intenta más tarde' }, { status: 429 });

    const token = params.token;
    if (!token || token.length < 20 || token.length > 64) return NextResponse.json({ error: 'Cotización no encontrada' }, { status: 404 });
    const quote = await prismaBase.booking.findFirst({
      where: { shareToken: token, shareEnabled: true, type: 'QUOTATION' },
      select: { id: true, status: true, expirationDate: true },
    });
    if (!quote || quote.status === 'CANCELLED') return NextResponse.json({ error: 'Esta cotización ya no está disponible' }, { status: 404 });
    // Vigente todo el dia de vencimiento
    if (quote.expirationDate && quote.expirationDate.getTime() + 24 * 60 * 60 * 1000 < Date.now()) {
      return NextResponse.json({ error: 'Esta cotización ya venció. Pide una actualizada a tu agente.' }, { status: 410 });
    }

    await acceptQuote(quote.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Quote accept error:', error);
    return NextResponse.json({ error: 'No se pudo enviar, intenta de nuevo' }, { status: 500 });
  }
}
