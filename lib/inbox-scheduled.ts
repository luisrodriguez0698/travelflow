// Bandeja: mensajes programados. Se guardan con su hora y el programador interno
// (lib/scheduler.ts, cada minuto) los manda con el mismo envio de siempre.
// Meta solo deja escribir libre 24 h despues del ultimo mensaje del cliente:
// al programar se valida y, si al llegar la hora ya cerro, queda como no enviado.

import { prisma } from './prisma';
import { InboxError, sendMessage } from './inbox';
import { notifyUsers } from './activity';
import { publishToTenant } from './realtime';
import { SERVICE_WINDOW_MS, scheduleError } from './inbox-shared';

export const MAX_SCHEDULED_PER_CHAT = 10;
const STUCK_MS = 10 * 60 * 1000;

export interface ScheduledDTO {
  id: string;
  text: string;
  sendAt: string;
  status: string;
  error: string | null;
  createdById: string;
  createdByName: string | null;
}

/** Hasta cuando se le puede escribir libre (null = la ventana ya cerro o nunca abrio). */
export function windowEndsAt(lastInboundAt: Date | null, now = Date.now()): Date | null {
  if (!lastInboundAt) return null;
  const end = lastInboundAt.getTime() + SERVICE_WINDOW_MS;
  return end > now ? new Date(end) : null;
}

/** Valida la hora elegida; lanza InboxError con un mensaje claro (regla en lib/inbox-shared). */
export function checkSendAt(sendAt: Date, lastInboundAt: Date | null, now = Date.now()): void {
  const error = scheduleError(sendAt, lastInboundAt, now);
  if (error) throw new InboxError(error);
}

export async function listScheduled(conversationId: string): Promise<ScheduledDTO[]> {
  const rows = await prisma.inboxScheduledMessage.findMany({
    where: { conversationId, OR: [{ status: { in: ['PENDING', 'SENDING'] } }, { status: 'FAILED', updatedAt: { gt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) } }] },
    orderBy: { sendAt: 'asc' },
    take: 30,
  });
  const ids = Array.from(new Set(rows.map((r) => r.createdById)));
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name || u.email]));
  return rows.map((r) => ({
    id: r.id,
    text: r.text,
    sendAt: r.sendAt.toISOString(),
    status: r.status,
    error: r.error,
    createdById: r.createdById,
    createdByName: names.get(r.createdById) ?? null,
  }));
}

const changed = (tenantId: string, conversationId: string) => publishToTenant(tenantId, 'inbox:update', { conversationId });

/**
 * Envia uno (ya "apartado" en SENDING). Nunca lanza: deja SENT o FAILED y,
 * si fallo, le avisa a quien lo programo.
 */
async function deliver(row: { id: string; tenantId: string; conversationId: string; createdById: string; text: string }): Promise<'SENT' | 'FAILED'> {
  let status: 'SENT' | 'FAILED' = 'FAILED';
  let error: string | null = null;
  let messageId: string | null = null;
  try {
    const msg = await sendMessage(row.conversationId, { text: row.text }, { userId: row.createdById, sender: 'USER' });
    messageId = msg.id;
    if (msg.status === 'FAILED') error = msg.error ?? 'Meta no aceptó el mensaje';
    else status = 'SENT';
  } catch (e) {
    error = e instanceof InboxError ? e.message : 'No se pudo enviar';
    if (!(e instanceof InboxError)) console.error('Scheduled inbox send error:', e);
  }
  await prisma.inboxScheduledMessage.update({
    where: { id: row.id },
    data: { status, error: error?.slice(0, 300) ?? null, sentAt: status === 'SENT' ? new Date() : null, messageId },
  });
  if (status === 'FAILED') {
    const conv = await prisma.inboxConversation.findUnique({ where: { id: row.conversationId }, select: { contact: { select: { name: true } } } });
    await notifyUsers({
      tenantId: row.tenantId,
      actorName: 'NIIX',
      userIds: [row.createdById],
      type: 'INBOX',
      title: `No se envió tu mensaje programado${conv?.contact.name ? ` a ${conv.contact.name}` : ''}`,
      body: error ?? 'No se pudo enviar',
      url: `/bandeja?c=${row.conversationId}`,
    });
  }
  changed(row.tenantId, row.conversationId);
  return status;
}

/** Apartar uno para enviarlo (si otro proceso ya lo tomo, devuelve false). */
async function claim(id: string, from: string[] = ['PENDING']): Promise<boolean> {
  const res = await prisma.inboxScheduledMessage.updateMany({ where: { id, status: { in: from } }, data: { status: 'SENDING' } });
  return res.count === 1;
}

/** Enviar ya uno programado (boton "Enviar ahora"). */
export async function sendScheduledNow(id: string): Promise<'SENT' | 'FAILED' | null> {
  if (!(await claim(id))) return null;
  const row = await prisma.inboxScheduledMessage.findUnique({ where: { id } });
  return row ? deliver(row) : null;
}

/** Cada minuto: manda los que ya les toco. */
export async function runScheduledInbox(now = new Date()): Promise<void> {
  // Se quedo "enviando" (se reinicio el servidor a media entrega): no se reintenta para no duplicar
  await prisma.inboxScheduledMessage.updateMany({
    where: { status: 'SENDING', updatedAt: { lt: new Date(now.getTime() - STUCK_MS) } },
    data: { status: 'FAILED', error: 'No confirmamos si salió. Revisa el chat antes de reenviarlo.' },
  });
  const due = await prisma.inboxScheduledMessage.findMany({
    where: { status: 'PENDING', sendAt: { lte: now } },
    orderBy: { sendAt: 'asc' },
    take: 50,
  });
  for (const row of due) {
    if (await claim(row.id)) await deliver(row);
  }
}
