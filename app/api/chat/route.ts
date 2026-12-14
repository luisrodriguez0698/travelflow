import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { withIdempotency } from '@/lib/idempotency';
import { chatErrorResponse, chatUser, findOrCreate, listConversations, loadConversation, postMessage, unreadTotal, type ChatTarget } from '@/lib/chat';
import { CHAT_FILE_TYPES, CHAT_MAX_LENGTH, CHAT_MAX_MENTIONS } from '@/lib/chat-shared';

export const dynamic = 'force-dynamic';

/** Conversaciones de quien entra (Soporte NIIX, Toda la agencia, directos) y el equipo. ?count=1 = solo no leidos. */
export async function GET(request: NextRequest) {
  try {
    const user = await chatUser();
    if (new URL(request.url).searchParams.get('count')) return NextResponse.json(await unreadTotal(user));
    return NextResponse.json(await listConversations(user));
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat list error:', error);
    return NextResponse.json({ error: 'No se pudo cargar el chat' }, { status: 500 });
  }
}

const schema = z.object({
  conversationId: z.string().max(40).optional(),
  target: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('SUPPORT') }),
      z.object({ kind: z.literal('TEAM') }),
      z.object({ kind: z.literal('DIRECT'), userId: z.string().max(40) }),
    ])
    .optional(),
  body: z.string().trim().max(CHAT_MAX_LENGTH),
  path: z.string().max(300).regex(/^\//).optional(),
  replyToId: z.string().max(40).optional(),
  mentions: z.array(z.string().max(40)).max(CHAT_MAX_MENTIONS).optional(),
  file: z
    .object({
      key: z.string().max(300),
      name: z.string().trim().min(1).max(200),
      type: z.string().refine((t) => t in CHAT_FILE_TYPES),
      size: z.number().int().min(0).max(100 * 1024 * 1024),
    })
    .optional(),
});

/** Enviar un mensaje (a una conversacion existente o a una nueva: soporte, equipo o directo). */
export async function POST(request: NextRequest) {
  try {
    // Reintento del mismo mensaje (se fue la señal): no se publica dos veces
    return await withIdempotency(request, 'chat-message', async () => (await chatUser()).tenantId, () => postOne(request), {
      idOf: (b) => {
        const id = (b.message as { id?: string } | undefined)?.id;
        return id && typeof b.conversationId === 'string' ? `${b.conversationId}:${id}` : undefined;
      },
      replay: (r) => NextResponse.json({ replayed: true, conversationId: r.split(':')[0] }),
    });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat send error:', error);
    return NextResponse.json({ error: 'No se pudo enviar' }, { status: 500 });
  }
}

async function postOne(request: NextRequest) {
  try {
    const user = await chatUser();
    if (!rateLimit(`chat:${user.id}`, 30, 60_000).allowed) {
      return NextResponse.json({ error: 'Vas muy rápido. Espera un momento.' }, { status: 429 });
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Escribe un mensaje (máximo 2000 letras)' }, { status: 400 });
    const { conversationId, target, body, path, replyToId, mentions, file } = parsed.data;
    if (!conversationId && !target) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    if (!body && !file) return NextResponse.json({ error: 'Escribe un mensaje' }, { status: 400 });

    const conv = conversationId ? await loadConversation(conversationId, user) : await findOrCreate(target as ChatTarget, user);
    const message = await postMessage(conv, user, { body, path: path ?? null, replyToId, mentions, file });
    return NextResponse.json({ message, conversationId: conv.id });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat send error:', error);
    return NextResponse.json({ error: 'No se pudo enviar' }, { status: 500 });
  }
}
