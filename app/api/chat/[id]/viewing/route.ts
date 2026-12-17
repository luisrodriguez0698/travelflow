import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { chatErrorResponse, chatUser, loadConversation, setViewing } from '@/lib/chat';

export const dynamic = 'force-dynamic';

const schema = z.object({ on: z.boolean() });

/** La pantalla avisa que esta conversacion esta abierta y visible (asi no llega push de ella). */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const user = await chatUser();
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    if (parsed.data.on) {
      const conv = await loadConversation(params.id, user);
      setViewing(user.id, conv.id);
    } else {
      setViewing(user.id, null);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}
