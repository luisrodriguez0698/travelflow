import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { chatErrorResponse, chatUser, loadConversation, setMuted } from '@/lib/chat';

export const dynamic = 'force-dynamic';

const schema = z.object({ muted: z.boolean() });

/** Silenciar o activar los avisos de una conversacion (solo para quien lo pide). */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await chatUser();
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const conv = await loadConversation(params.id, user);
    await setMuted(conv, user, parsed.data.muted);
    return NextResponse.json({ muted: parsed.data.muted });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat mute error:', error);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}
