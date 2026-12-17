import { NextRequest, NextResponse } from 'next/server';
import { clientIp } from '@/lib/client-ip';
import { rateLimit, rateLimitPeek } from '@/lib/rate-limit';
import { logSecurityEvent } from '@/lib/security-events';
import { prismaBase } from '@/lib/prisma';
import { attemptsBlocked, clearAttempts, registerFailedAttempt } from '@/lib/client-portal';
import { phoneKey } from '@/lib/special-events';
import { parsePhone } from '@/lib/phone';

export const dynamic = 'force-dynamic';

const EVENT_FAIL_LIMIT = 100; // numeros no encontrados por hora, por evento

/** El invitado escribe su telefono y recibe su pase (token de su link personal). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ip = clientIp(request.headers);
  const key = `event:${id}:${ip}`;

  // Tope de FALLOS por evento sin importar la IP: evita recorrer telefonos
  // para sacar la lista de invitados. Los aciertos no cuentan.
  const eventKey = `event-lookup-fail:${id}`;
  if (!rateLimitPeek(eventKey, EVENT_FAIL_LIMIT).allowed) {
    void logSecurityEvent({ type: 'EVENT_LOOKUP_BLOCKED', headers: request.headers, details: { event: id, scope: 'evento' }, onceKey: eventKey });
    return NextResponse.json({ error: 'Hay muchas búsquedas en este momento. Intenta en unos minutos o usa el link que te mandaron.' }, { status: 429 });
  }

  const blockedMinutes = attemptsBlocked(key);
  if (blockedMinutes) {
    void logSecurityEvent({ type: 'EVENT_LOOKUP_BLOCKED', headers: request.headers, details: { event: id, scope: 'ip' }, onceKey: key });
    return NextResponse.json({ error: `Demasiados intentos. Intenta de nuevo en ${blockedMinutes} min.` }, { status: 429 });
  }

  const body = await request.json().catch(() => ({}));
  const phone = typeof body?.phone === 'string' ? body.phone : '';
  const { national } = parsePhone(phone);

  const guest =
    national.length >= 7 && id.length <= 40
      ? await prismaBase.eventGuest.findFirst({ where: { eventId: id, phoneKey: phoneKey(phone) }, select: { token: true } })
      : null;

  if (!guest) {
    rateLimit(eventKey, EVENT_FAIL_LIMIT, 60 * 60 * 1000);
    const left = registerFailedAttempt(key);
    return NextResponse.json(
      {
        error:
          left > 0
            ? 'No encontramos ese número en la lista de invitados. Revisa que sea el mismo que diste a la agencia.'
            : 'Demasiados intentos. Espera 15 minutos.',
      },
      { status: 404 }
    );
  }

  clearAttempts(key);
  return NextResponse.json({ token: guest.token });
}
