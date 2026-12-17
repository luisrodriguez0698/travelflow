import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { publishToTenant } from '@/lib/realtime';
import { InboxError, canSupervise, loadConversation } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { listScheduled, sendScheduledNow } from '@/lib/inbox-scheduled';

export const dynamic = 'force-dynamic';

const schema = z.object({ action: z.enum(['cancel', 'send']) });

// Cancelar o enviar ya un mensaje programado (quien lo programo o quien supervisa)
export async function POST(
  request: NextRequest,
  props: { params: Promise<{ id: string; sid: string }> }
) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    const conv = await loadConversation(params.id, access);
    const { action } = schema.parse(await request.json().catch(() => null));
    const row = await prisma.inboxScheduledMessage.findFirst({ where: { id: params.sid, conversationId: conv.id, tenantId: access.tenantId } });
    if (!row) throw new InboxError('Ese mensaje ya no existe', 404);
    if (row.createdById !== access.userId && !canSupervise(access)) throw new InboxError('Solo quien lo programó (o quien supervisa) puede cambiarlo.', 403);

    if (action === 'cancel') {
      // Tambien sirve para quitar de la lista uno que fallo
      const res = await prisma.inboxScheduledMessage.updateMany({ where: { id: row.id, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'CANCELLED' } });
      if (res.count === 0) throw new InboxError('Ya se está enviando o ya salió.', 409);
      publishToTenant(access.tenantId, 'inbox:update', { conversationId: conv.id });
      return NextResponse.json({ scheduled: await listScheduled(conv.id) });
    }

    if (row.status !== 'PENDING') throw new InboxError('Ya se está enviando o ya salió.', 409);
    const result = await sendScheduledNow(row.id);
    if (!result) throw new InboxError('Ya se está enviando o ya salió.', 409);
    const scheduled = await listScheduled(conv.id);
    if (result === 'FAILED') {
      const failed = scheduled.find((s) => s.id === row.id);
      return NextResponse.json({ error: failed?.error ?? 'No se pudo enviar', scheduled }, { status: 400 });
    }
    return NextResponse.json({ scheduled, sent: true });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo actualizar el mensaje programado');
  }
}
