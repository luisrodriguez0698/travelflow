import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { chatErrorResponse, chatUser, loadConversation, toggleReaction } from '@/lib/chat';

export const dynamic = 'force-dynamic';

const schema = z.object({ messageId: z.string().max(40), emoji: z.string().max(8) });

/** Poner o quitar una reaccion (👍 ❤️ 😂 😮 🙏 ✅). */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const user = await chatUser();
    if (!rateLimit(`chat-react:${user.id}`, 60, 60_000).allowed) return NextResponse.json({ error: 'Más despacio' }, { status: 429 });
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const conv = await loadConversation(params.id, user);
    const reactions = await toggleReaction(conv, user.id, parsed.data.messageId, parsed.data.emoji);
    return NextResponse.json({ reactions });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat reaction error:', error);
    return NextResponse.json({ error: 'No se pudo reaccionar' }, { status: 500 });
  }
}
