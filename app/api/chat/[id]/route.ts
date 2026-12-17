import { NextRequest, NextResponse } from 'next/server';
import { chatErrorResponse, chatUser, loadConversation, markRead, messagesOf, pinsOf } from '@/lib/chat';

export const dynamic = 'force-dynamic';

/**
 * Mensajes de una conversacion (50 por pagina; ?before=<fecha> para los anteriores). Marca como leido.
 * ?peek=1: precarga (la lista adelanta las conversaciones para abrirlas al instante): no marca como leido.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const user = await chatUser();
    const conv = await loadConversation(params.id, user);
    const search = new URL(request.url).searchParams;
    const beforeRaw = search.get('before');
    const peek = search.get('peek') === '1';
    const before = beforeRaw ? new Date(beforeRaw) : null;
    const page = await messagesOf(conv.id, before && !Number.isNaN(before.getTime()) ? before : null);
    if (!before && !peek) await markRead(conv, user);
    const peerRead =
      conv.kind === 'DIRECT'
        ? conv.members.find((m) => m.userId !== user.id)?.lastReadAt?.toISOString() ?? null
        : conv.kind === 'SUPPORT'
          ? conv.staffReadAt?.toISOString() ?? null
          : null;
    const pins = before || conv.kind === 'SUPPORT' ? undefined : await pinsOf(conv.id);
    const me = conv.members.find((m) => m.userId === user.id);
    // Grupo: hasta donde leyo cada quien (para "Visto por…")
    const readers =
      conv.kind === 'TEAM'
        ? conv.members.filter((m) => m.userId !== user.id && m.lastReadAt).map((m) => ({ userId: m.userId, at: m.lastReadAt!.toISOString() }))
        : undefined;
    return NextResponse.json({ ...page, peerReadAt: peerRead, resolved: !!conv.resolvedAt, handoff: !!conv.handoffAt, pins, readers, muted: !!me?.muted, pushAll: !!me?.pushAll });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat messages error:', error);
    return NextResponse.json({ error: 'No se pudo cargar la conversación' }, { status: 500 });
  }
}

/** Marcar como leido (la conversacion esta abierta y llego un mensaje). */
export async function POST(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const user = await chatUser();
    const conv = await loadConversation(params.id, user);
    await markRead(conv, user);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    return NextResponse.json({ error: 'No se pudo marcar como leído' }, { status: 500 });
  }
}
