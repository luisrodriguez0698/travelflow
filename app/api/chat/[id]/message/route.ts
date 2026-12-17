import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { chatErrorResponse, chatUser, deleteMessage, editMessage, loadConversation } from '@/lib/chat';
import { CHAT_MAX_LENGTH } from '@/lib/chat-shared';

export const dynamic = 'force-dynamic';

const editSchema = z.object({ messageId: z.string().max(40), body: z.string().trim().max(CHAT_MAX_LENGTH) });

/** Editar un mensaje propio (primeros 15 minutos). */
export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const user = await chatUser();
    if (!rateLimit(`chat-edit:${user.id}`, 30, 60_000).allowed) return NextResponse.json({ error: 'Más despacio' }, { status: 429 });
    const parsed = editSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Escribe un mensaje (máximo 2000 letras)' }, { status: 400 });
    const conv = await loadConversation(params.id, user);
    const message = await editMessage(conv, user, parsed.data.messageId, parsed.data.body);
    return NextResponse.json({ message });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat edit error:', error);
    return NextResponse.json({ error: 'No se pudo editar' }, { status: 500 });
  }
}

/** Eliminar un mensaje propio (primeros 15 minutos): ?messageId=<id> */
export async function DELETE(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const user = await chatUser();
    const messageId = z.string().min(1).max(40).safeParse(new URL(request.url).searchParams.get('messageId'));
    if (!messageId.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const conv = await loadConversation(params.id, user);
    const message = await deleteMessage(conv, user, messageId.data);
    return NextResponse.json({ message });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat delete error:', error);
    return NextResponse.json({ error: 'No se pudo eliminar' }, { status: 500 });
  }
}
