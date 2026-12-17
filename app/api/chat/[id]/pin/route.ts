import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { chatErrorResponse, chatUser, loadConversation, setPinned } from '@/lib/chat';

export const dynamic = 'force-dynamic';

const schema = z.object({ messageId: z.string().max(40), pinned: z.boolean() });

/** Fijar o desfijar un mensaje (equipo y directos; maximo 3 por conversacion). */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const user = await chatUser();
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const conv = await loadConversation(params.id, user);
    const pins = await setPinned(conv, user, parsed.data.messageId, parsed.data.pinned);
    return NextResponse.json({ pins });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat pin error:', error);
    return NextResponse.json({ error: 'No se pudo fijar' }, { status: 500 });
  }
}
