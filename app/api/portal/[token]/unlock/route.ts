import { NextRequest, NextResponse } from 'next/server';
import { clientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { logSecurityEvent } from '@/lib/security-events';
import {
  attemptsBlocked,
  clearAttempts,
  findSharedBooking,
  pinFromPhone,
  portalCookieName,
  portalCookieValue,
  registerFailedAttempt,
} from '@/lib/client-portal';

export const dynamic = 'force-dynamic';

/** Desbloquea el portal con los 4 ultimos digitos del telefono del cliente. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = clientIp(request.headers);
  const key = `${token}:${ip}`;
  // El link es secreto: en el registro solo va el inicio
  const portal = `${token.slice(0, 6)}…`;

  // Tope por portal, sin importar desde cuantas IPs se intente: el PIN tiene
  // 10,000 combinaciones y cambiando de IP se podria probar sin parar.
  // 15 por hora y 40 por dia: el cliente real nunca llega ahi.
  const hourly = rateLimit(`portal-pin-h:${token}`, 15, 60 * 60 * 1000);
  const daily = rateLimit(`portal-pin-d:${token}`, 40, 24 * 60 * 60 * 1000);
  if (!hourly.allowed || !daily.allowed) {
    const minutes = Math.ceil(Math.max(hourly.retryAfterSeconds, daily.retryAfterSeconds) / 60);
    void logSecurityEvent({ type: 'PORTAL_PIN_BLOCKED', headers: request.headers, details: { portal, scope: 'portal' }, onceKey: `portal:${token}` });
    return NextResponse.json({ error: `Demasiados intentos. Intenta de nuevo en ${minutes} min o pide ayuda a tu agencia.` }, { status: 429 });
  }

  const blockedMinutes = attemptsBlocked(key);
  if (blockedMinutes) {
    void logSecurityEvent({ type: 'PORTAL_PIN_BLOCKED', headers: request.headers, details: { portal, scope: 'ip' }, onceKey: `portal-ip:${key}` });
    return NextResponse.json({ error: `Demasiados intentos. Intenta de nuevo en ${blockedMinutes} min.` }, { status: 429 });
  }

  const booking = await findSharedBooking(token);
  // Mismo mensaje si el link no existe: no revela si es valido
  const pin = booking ? pinFromPhone(booking.client.phone) : null;
  const body = await request.json().catch(() => ({}));
  const given = String(body?.pin ?? '').replace(/\D/g, '');

  if (!booking || !pin || given !== pin) {
    void logSecurityEvent({ type: 'PORTAL_PIN_FAILED', tenantId: booking?.tenantId, headers: request.headers, details: { portal, linkValid: Boolean(booking) } });
    const left = registerFailedAttempt(key);
    return NextResponse.json(
      { error: left > 0 ? `Los dígitos no coinciden. Te quedan ${left} intento${left === 1 ? '' : 's'}.` : 'Demasiados intentos. Espera 15 minutos.' },
      { status: 401 }
    );
  }

  clearAttempts(key);
  const res = NextResponse.json({ success: true });
  res.cookies.set(portalCookieName(token), portalCookieValue(token, pin), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30, // 30 dias en ese dispositivo
  });
  return res;
}
