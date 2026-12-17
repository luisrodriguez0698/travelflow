import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { chatErrorResponse, chatUser, loadConversation, setNotify } from '@/lib/chat';

export const dynamic = 'force-dynamic';

const schema = z.object({ muted: z.boolean(), pushAll: z.boolean().optional() });

/** Avisos de una conversacion (solo para quien lo pide): silenciar, normal o (grupo) todos al celular. */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const user = await chatUser();
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const conv = await loadConversation(params.id, user);
    return NextResponse.json(await setNotify(conv, user, { muted: parsed.data.muted, pushAll: parsed.data.pushAll ?? false }));
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat mute error:', error);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}
