import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { validSignature } from '@/lib/meta';
import { processWebhookEvent, storeWebhook } from '@/lib/inbox';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Webhook unico de Meta (WhatsApp, Messenger e Instagram) para todas las agencias.
// La agencia se identifica por phone_number_id / page id / instagram id.

const sameText = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// Verificacion al configurar el webhook en developers.facebook.com
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const expected = process.env.META_VERIFY_TOKEN;
  if (p.get('hub.mode') === 'subscribe' && expected && sameText(p.get('hub.verify_token') ?? '', expected)) {
    // Solo se regresa el challenge como texto plano (Meta lo exige asi)
    return new NextResponse(String(p.get('hub.challenge') ?? '').replace(/[^\w.-]/g, ''), { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return new NextResponse('Forbidden', { status: 403 });
}

// Eventos: se valida la firma, se guarda y se responde 200 al instante.
// El procesamiento sigue en segundo plano; si falla, el programador lo reintenta.
export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 1_000_000) return new NextResponse('Too large', { status: 413 });
  if (!validSignature(raw, request.headers.get('x-hub-signature-256'))) {
    // Si esto sale en los logs con avisos reales de Meta, META_APP_SECRET no es la clave de esta app
    console.warn(`Meta webhook: firma invalida (${request.headers.get('x-hub-signature-256') ? 'firma no coincide' : 'sin firma'}, ${raw.length} bytes)`);
    return new NextResponse('Invalid signature', { status: 401 });
  }
  let id: string | null = null;
  try {
    id = await storeWebhook(raw);
  } catch (error) {
    console.error('Meta webhook store failed', error);
    // 500 = Meta lo reintenta mas tarde
    return new NextResponse('Error', { status: 500 });
  }
  if (id) void processWebhookEvent(id).catch((error) => console.error('Meta webhook processing failed', error));
  return new NextResponse('OK', { status: 200 });
}
