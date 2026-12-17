import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { chatErrorResponse, chatUser, loadConversation, searchMessages } from '@/lib/chat';

export const dynamic = 'force-dynamic';

const querySchema = z.string().trim().min(2).max(100);

/** Buscar mensajes dentro de una conversacion que esta persona puede ver. */
export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const user = await chatUser();
    const conv = await loadConversation(params.id, user);
    const parsed = querySchema.safeParse(new URL(request.url).searchParams.get('q') ?? '');
    if (!parsed.success) return NextResponse.json({ hits: [] });
    return NextResponse.json({ hits: await searchMessages(conv.id, parsed.data) });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat search error:', error);
    return NextResponse.json({ error: 'No se pudo buscar' }, { status: 500 });
  }
}
