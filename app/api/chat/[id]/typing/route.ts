import { NextRequest, NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { chatErrorResponse, chatUser, loadConversation, publishChat } from '@/lib/chat';

export const dynamic = 'force-dynamic';

/** "Escribiendo…": solo de paso, no se guarda. */
export async function POST(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const user = await chatUser();
    if (!rateLimit(`chat-typing:${user.id}`, 20, 60_000).allowed) return NextResponse.json({ ok: false });
    const conv = await loadConversation(params.id, user);
    // A soporte NIIX no se le manda (su bandeja no esta conectada en tiempo real)
    if (conv.kind !== 'SUPPORT') publishChat(conv, 'chat-typing', { conversationId: conv.id, userId: user.id, name: user.name }, user.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
