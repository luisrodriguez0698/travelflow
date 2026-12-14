import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { decrypt } from '@/lib/encryption';
import { rateLimit } from '@/lib/rate-limit';
import { exchangeCode, registerPhone } from '@/lib/meta';
import { newTwoStepPin, saveConnection } from '@/lib/inbox-connect';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';

export const dynamic = 'force-dynamic';

const metaId = z.string().trim().regex(/^\d{5,25}$/, 'Respuesta de Facebook inválida');

const schema = z.object({
  code: z.string().trim().min(10).max(2000),
  phoneNumberId: metaId,
  wabaId: metaId,
  coexistence: z.boolean().default(false),
});

// Boton "Conectar con Facebook" de WhatsApp (Embedded Signup): el navegador
// manda el code + IDs que dio Meta; aqui se cambia por el token y se guarda.
export async function POST(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`inbox-connect:${access.userId}`, 10, 10 * 60_000).allowed) {
      return NextResponse.json({ error: 'Demasiados intentos. Espera unos minutos.' }, { status: 429 });
    }
    const input = schema.parse(await request.json().catch(() => null));
    const token = await exchangeCode(input.code);

    // Numero nuevo: hay que registrarlo en la Cloud API con un PIN de dos pasos.
    // En coexistencia el numero ya vive en la app WhatsApp Business y no se registra.
    let pin: string | null = null;
    if (!input.coexistence) {
      const previous = await prisma.channelConnection.findUnique({
        where: { tenantId_channel_externalId: { tenantId: access.tenantId, channel: 'WHATSAPP', externalId: input.phoneNumberId } },
        select: { twoStepPin: true },
      });
      // Al reconectar el mismo numero se usa el mismo PIN (Meta no acepta otro)
      pin = previous?.twoStepPin ? decrypt(previous.twoStepPin) : newTwoStepPin();
      await registerPhone(input.phoneNumberId, token, pin);
    }

    const saved = await saveConnection(access, {
      channel: 'WHATSAPP',
      externalId: input.phoneNumberId,
      parentId: input.wabaId,
      token,
      coexistence: input.coexistence,
      twoStepPin: pin,
    });
    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo conectar WhatsApp');
  }
}
