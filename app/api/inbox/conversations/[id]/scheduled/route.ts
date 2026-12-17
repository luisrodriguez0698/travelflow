import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { publishToTenant } from '@/lib/realtime';
import { InboxError, loadConversation } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { MAX_SCHEDULED_PER_CHAT, checkSendAt, listScheduled, windowEndsAt } from '@/lib/inbox-scheduled';

export const dynamic = 'force-dynamic';

// Mensajes programados de este chat (los pendientes y los que fallaron hace poco)
export async function GET(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess();
    const conv = await loadConversation(params.id, access);
    return NextResponse.json({ scheduled: await listScheduled(conv.id), windowEndsAt: windowEndsAt(conv.lastInboundAt)?.toISOString() ?? null });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudieron cargar los programados');
  }
}

const schema = z.object({
  text: z.string().trim().min(1, 'Escribe el mensaje').max(4000),
  sendAt: z.string().datetime({ offset: true }),
});

// Programar un mensaje
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`inbox-schedule:${access.userId}`, 30, 60 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Demasiados mensajes programados seguidos. Intenta en un rato.' }, { status: 429 });
    }
    const conv = await loadConversation(params.id, access);
    if (conv.connection.status === 'DISCONNECTED') throw new InboxError('Este canal está desconectado. Vuelve a conectarlo para programar mensajes.');
    const input = schema.parse(await request.json().catch(() => null));
    const sendAt = new Date(input.sendAt);
    checkSendAt(sendAt, conv.lastInboundAt);
    const pending = await prisma.inboxScheduledMessage.count({ where: { conversationId: conv.id, status: 'PENDING' } });
    if (pending >= MAX_SCHEDULED_PER_CHAT) throw new InboxError(`Máximo ${MAX_SCHEDULED_PER_CHAT} mensajes programados por chat.`);

    await prisma.inboxScheduledMessage.create({
      data: { tenantId: access.tenantId, conversationId: conv.id, createdById: access.userId, text: input.text, sendAt },
    });
    publishToTenant(access.tenantId, 'inbox:update', { conversationId: conv.id });
    return NextResponse.json({ scheduled: await listScheduled(conv.id) }, { status: 201 });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo programar el mensaje');
  }
}
