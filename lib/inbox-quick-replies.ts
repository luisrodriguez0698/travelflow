import { z } from 'zod';
import { prisma } from './prisma';
import type { Access } from './access';
import { canManageShared, canSupervise, InboxError } from './inbox';
import { DEFAULT_QUICK_REPLIES, type QuickReply } from './inbox-shared';

export const MAX_QUICK_REPLIES = 30;

export const quickReplySchema = z.object({
  label: z.string().trim().min(1, 'Ponle nombre al botón').max(24, 'El nombre del botón es de máximo 24 letras'),
  text: z.string().trim().min(1, 'Escribe el mensaje').max(1000, 'El mensaje es de máximo 1000 letras'),
});

/** Quien administra la agencia o supervisa la bandeja edita las respuestas de todos. */
export const canEditQuickReplies = (access: Access) => canManageShared(access) || canSupervise(access);

export function assertCanEdit(access: Access) {
  if (!canEditQuickReplies(access)) throw new InboxError('Solo quien administra o supervisa puede cambiar las respuestas rápidas.', 403);
}

/** Respuestas de la agencia (la primera vez se crean las de ejemplo, una sola vez). */
export async function listQuickReplies(tenantId: string): Promise<QuickReply[]> {
  const claimed = await prisma.tenant.updateMany({ where: { id: tenantId, quickRepliesSeeded: false }, data: { quickRepliesSeeded: true } });
  if (claimed.count === 1) {
    await prisma.inboxQuickReply.createMany({
      data: DEFAULT_QUICK_REPLIES.map((q, i) => ({ tenantId, label: q.label, text: q.text, position: i })),
    });
  }
  const rows = await prisma.inboxQuickReply.findMany({
    where: { tenantId },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, label: true, text: true },
    take: MAX_QUICK_REPLIES,
  });
  return rows;
}
