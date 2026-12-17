import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requirePlatformAdmin, platformErrorResponse } from '@/lib/platform';
import { ChatError, messagesOf, staffRead, staffReply, supportConversation } from '@/lib/chat';
import { CHAT_MAX_LENGTH } from '@/lib/chat-shared';

export const dynamic = 'force-dynamic';

const notFound = (error: unknown) => (error instanceof ChatError ? NextResponse.json({ error: error.message }, { status: error.status }) : null);

/** Mensajes de una duda; al abrirla queda como leida (el cliente ve "Visto"). */
export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requirePlatformAdmin();
    const conv = await supportConversation(params.id);
    const beforeRaw = new URL(request.url).searchParams.get('before');
    const before = beforeRaw ? new Date(beforeRaw) : null;
    const [page, tenant] = await Promise.all([
      messagesOf(conv.id, before && !Number.isNaN(before.getTime()) ? before : null),
      prisma.tenant.findUnique({ where: { id: conv.tenantId }, select: { supportAccessUntil: true } }),
    ]);
    const accessUntil = tenant?.supportAccessUntil && tenant.supportAccessUntil > new Date() ? tenant.supportAccessUntil.toISOString() : null;
    if (!before) await staffRead(conv);
    // Para las palomitas azules: hasta cuando leyo la persona de la agencia
    const clientReadAt = conv.members.find((m) => m.userId === conv.ownerId)?.lastReadAt?.toISOString() ?? null;
    return NextResponse.json({ ...page, resolved: !!conv.resolvedAt, clientReadAt, accessUntil });
  } catch (error) {
    return notFound(error) ?? platformErrorResponse(error, 'No se pudo cargar la conversación');
  }
}

const replySchema = z.object({ body: z.string().trim().min(1).max(CHAT_MAX_LENGTH) });

/** Responder como Soporte NIIX. */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    const parsed = replySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Escribe un mensaje' }, { status: 400 });
    const conv = await supportConversation(params.id);
    const message = await staffReply(conv, admin.name, parsed.data.body);
    return NextResponse.json({ message });
  } catch (error) {
    return notFound(error) ?? platformErrorResponse(error, 'No se pudo enviar');
  }
}

/** Marcar como resuelta (o reabrir). */
export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requirePlatformAdmin();
    const body = await request.json().catch(() => null);
    if (typeof body?.resolved !== 'boolean') return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const conv = await supportConversation(params.id);
    // Resuelta: la siguiente duda la recibe Pilo otra vez. Reabrir: sigue con una persona
    await prisma.chatConversation.update({
      where: { id: conv.id },
      data: body.resolved ? { resolvedAt: new Date(), handoffAt: null } : { resolvedAt: null, handoffAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return notFound(error) ?? platformErrorResponse(error, 'No se pudo guardar');
  }
}
