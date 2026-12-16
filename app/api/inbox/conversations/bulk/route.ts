import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { publishToTenant } from '@/lib/realtime';
import { InboxError, canSupervise, conversationScope } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { actorName, logLeadActivity, validAssignee } from '@/lib/leads';
import { validTagIds } from '@/lib/inbox-tags';
import { MAX_TAGS_PER_CHAT } from '@/lib/inbox-shared';

export const dynamic = 'force-dynamic';

const MAX_IDS = 200;
const MAX_SNOOZE_MS = 90 * 24 * 60 * 60 * 1000;

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read'), ids: z.array(z.string().min(1).max(40)).min(1).max(MAX_IDS) }),
  z.object({ action: z.literal('unread'), ids: z.array(z.string().min(1).max(40)).min(1).max(MAX_IDS) }),
  z.object({ action: z.literal('archive'), ids: z.array(z.string().min(1).max(40)).min(1).max(MAX_IDS) }),
  z.object({ action: z.literal('unarchive'), ids: z.array(z.string().min(1).max(40)).min(1).max(MAX_IDS) }),
  z.object({ action: z.literal('assign'), ids: z.array(z.string().min(1).max(40)).min(1).max(MAX_IDS), userId: z.string().max(40).nullable() }),
  z.object({ action: z.literal('tagAdd'), ids: z.array(z.string().min(1).max(40)).min(1).max(MAX_IDS), tagId: z.string().min(1).max(40) }),
  z.object({ action: z.literal('tagRemove'), ids: z.array(z.string().min(1).max(40)).min(1).max(MAX_IDS), tagId: z.string().min(1).max(40) }),
  z.object({ action: z.literal('snooze'), ids: z.array(z.string().min(1).max(40)).min(1).max(MAX_IDS), until: z.string().datetime({ offset: true }).nullable() }),
]);

/**
 * Acciones sobre varios chats a la vez (leidos, archivar, asignar, etiquetar,
 * recordar). Solo toca los chats que esta persona ve, con las mismas reglas que
 * uno por uno; los que no se pueden se saltan y se reportan.
 */
export async function POST(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`inbox-bulk:${access.userId}`, 30, 60_000).allowed) return NextResponse.json({ error: 'Vas muy rápido: espera unos segundos.' }, { status: 429 });
    const input = schema.parse(await request.json().catch(() => null));
    const convs = await prisma.inboxConversation.findMany({
      where: { AND: [{ id: { in: Array.from(new Set(input.ids)) } }, conversationScope(access)] },
      select: { id: true, leadId: true, assignedUserId: true, tags: true, unread: true, connection: { select: { ownerUserId: true } } },
    });
    let ids = convs.map((c) => c.id);
    let skipped = input.ids.length - ids.length;

    switch (input.action) {
      case 'read':
        await prisma.inboxConversation.updateMany({ where: { id: { in: ids } }, data: { unread: 0 } });
        break;
      case 'unread':
        await prisma.inboxConversation.updateMany({ where: { id: { in: ids }, unread: 0 }, data: { unread: 1 } });
        break;
      case 'archive':
      case 'unarchive':
        await prisma.inboxConversation.updateMany({ where: { id: { in: ids } }, data: { status: input.action === 'archive' ? 'CLOSED' : 'OPEN' } });
        break;
      case 'snooze': {
        const until = input.until ? new Date(input.until) : null;
        if (until && (until.getTime() <= Date.now() || until.getTime() - Date.now() > MAX_SNOOZE_MS)) throw new InboxError('Elige una fecha futura (máximo 90 días).');
        await prisma.inboxConversation.updateMany({ where: { id: { in: ids } }, data: { snoozedUntil: until, snoozedBy: until ? access.userId : null } });
        break;
      }
      case 'tagAdd':
      case 'tagRemove': {
        const [tagId] = await validTagIds(access.tenantId, [input.tagId]);
        if (!tagId) throw new InboxError('Esa etiqueta ya no existe');
        const touched: string[] = [];
        for (const c of convs) {
          const has = c.tags.includes(tagId);
          if (input.action === 'tagAdd' && (has || c.tags.length >= MAX_TAGS_PER_CHAT)) {
            if (!has) skipped++;
            continue;
          }
          if (input.action === 'tagRemove' && !has) continue;
          await prisma.inboxConversation.update({ where: { id: c.id }, data: { tags: input.action === 'tagAdd' ? [...c.tags, tagId] : c.tags.filter((t) => t !== tagId) } });
          touched.push(c.id);
        }
        ids = touched;
        break;
      }
      case 'assign': {
        const target = await validAssignee(access.tenantId, input.userId);
        if (!target.ok) throw new InboxError(target.error);
        const who = await actorName(access.userId);
        const supervisor = canSupervise(access);
        const touched: string[] = [];
        for (const c of convs) {
          // Igual que uno por uno: tomar uno sin dueño, el dueño del numero, o quien supervisa
          const takingFree = target.userId === access.userId && !c.assignedUserId;
          if (!supervisor && !takingFree && c.connection.ownerUserId !== access.userId) {
            skipped++;
            continue;
          }
          if (c.assignedUserId === target.userId) continue;
          await prisma.inboxConversation.update({ where: { id: c.id }, data: { assignedUserId: target.userId } });
          if (c.leadId) {
            await prisma.lead.update({ where: { id: c.leadId }, data: { assignedTo: target.userId } });
            await logLeadActivity(prisma, { tenantId: access.tenantId, leadId: c.leadId, type: 'ASSIGN', body: target.userId ? `Chat asignado a ${target.name}` : 'Chat sin asignar', userId: access.userId, actorName: who });
          }
          touched.push(c.id);
        }
        ids = touched;
        break;
      }
    }

    // Pocos: se avisa chat por chat (la lista solo pide esos); muchos: recarga completa
    if (ids.length > 20) publishToTenant(access.tenantId, 'inbox:update', {});
    else for (const id of ids) publishToTenant(access.tenantId, 'inbox:update', { conversationId: id });
    return NextResponse.json({ updated: ids.length, skipped });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo aplicar a los chats');
  }
}
