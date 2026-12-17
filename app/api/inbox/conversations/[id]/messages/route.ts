import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { InboxError, loadConversation, sendMessage } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { withIdempotency } from '@/lib/idempotency';

export const dynamic = 'force-dynamic';

const schema = z
  .object({
    text: z.string().max(4000).optional(),
    file: z
      .object({
        key: z.string().max(300),
        name: z.string().trim().min(1).max(120),
        type: z.string().max(100),
        size: z.number().int().min(1).max(100 * 1024 * 1024),
      })
      .optional(),
    replyToId: z.string().min(1).max(40).optional(),
  })
  .refine((v) => !!v.text?.trim() || !!v.file, 'Escribe un mensaje o adjunta un archivo');

// Responder al cliente (texto o archivo) por su mismo canal
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    // Reintento del mismo mensaje (se fue la señal): no se manda dos veces al cliente
    return await withIdempotency(request, 'inbox-message', async () => (await inboxAccess('edit')).tenantId, async () => sendOne(request, { params: await ctx.params }), {
      idOf: (b) => ((b.message as { id?: string } | undefined)?.id),
      replay: () => NextResponse.json({ replayed: true }),
    });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo enviar el mensaje');
  }
}

async function sendOne(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`inbox-send:${access.userId}`, 40, 60_000).allowed) {
      return NextResponse.json({ error: 'Vas muy rápido: espera unos segundos.' }, { status: 429 });
    }
    const conv = await loadConversation(params.id, access);
    const input = schema.parse(await request.json().catch(() => null));
    // El archivo debe ser de esta agencia y de la carpeta de la bandeja
    if (input.file && !new RegExp(`^tenants/${access.tenantId}/(chat-private|chat)/inbox/`).test(input.file.key)) {
      throw new InboxError('Archivo no válido');
    }
    const message = await sendMessage(conv.id, { text: input.text, file: input.file, replyToId: input.replyToId }, { userId: access.userId, sender: 'USER' });
    return NextResponse.json({ message });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo enviar el mensaje');
  }
}
