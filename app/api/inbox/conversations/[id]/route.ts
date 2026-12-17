import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { CARD_INCLUDE, canSupervise, InboxError, loadConversation, markRead, MESSAGE_INCLUDE, toCard, toMessage, userNames } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { actorName, logLeadActivity, validAssignee } from '@/lib/leads';
import { LEAD_STAGES, STAGE_ORDER, type LeadStage } from '@/lib/lead-rules';
import { CHANNELS, digitsOnly, type Channel } from '@/lib/inbox-shared';
import { publishToTenant } from '@/lib/realtime';
import { validTagIds } from '@/lib/inbox-tags';
import { MAX_PINS, MAX_TAGS_PER_CHAT } from '@/lib/inbox-shared';

export const dynamic = 'force-dynamic';

// Conversacion con sus mensajes (los mas recientes; ?before=ISO para ver mas viejos)
export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess();
    const conv = await loadConversation(params.id, access);
    const names0 = userNames(access.tenantId);
    // ?around=<messageId>: los mensajes alrededor de uno (resultado de busqueda o cita vieja)
    const aroundId = request.nextUrl.searchParams.get('around');
    if (aroundId) {
      const target = await prisma.inboxMessage.findFirst({ where: { id: aroundId, conversationId: conv.id }, include: MESSAGE_INCLUDE });
      if (!target) throw new InboxError('Ese mensaje ya no existe', 404);
      const [olderRows, newerRows, names] = await Promise.all([
        prisma.inboxMessage.findMany({ where: { conversationId: conv.id, createdAt: { lt: target.createdAt } }, orderBy: { createdAt: 'desc' }, include: MESSAGE_INCLUDE, take: 30 }),
        prisma.inboxMessage.findMany({ where: { conversationId: conv.id, createdAt: { gt: target.createdAt } }, orderBy: { createdAt: 'asc' }, include: MESSAGE_INCLUDE, take: 31 }),
        names0,
      ]);
      const newer = newerRows.slice(0, 30);
      return NextResponse.json({
        messages: [...olderRows.reverse(), target, ...newer].map((m) => toMessage(m, names)),
        hasMore: olderRows.length === 30,
        hasNewer: newerRows.length > 30,
      });
    }
    const beforeRaw = request.nextUrl.searchParams.get('before');
    const before = beforeRaw && !Number.isNaN(Date.parse(beforeRaw)) ? new Date(beforeRaw) : null;
    // ?peek=1: precarga (pasar el mouse por el chat) sin marcarlo como leido
    const peek = request.nextUrl.searchParams.get('peek') === '1';
    const [rows, names, card] = await Promise.all([
      prisma.inboxMessage.findMany({
        where: { conversationId: conv.id, ...(before ? { createdAt: { lt: before } } : {}) },
        orderBy: { createdAt: 'desc' },
        include: MESSAGE_INCLUDE,
        take: 80,
      }),
      names0,
      prisma.inboxConversation.findUniqueOrThrow({ where: { id: conv.id }, include: CARD_INCLUDE }),
    ]);
    // Marcar leido (y avisarle a Meta) va por detras: el chat se abre sin esperar a Meta
    const reading = !before && !peek;
    if (reading) void markRead(conv).catch((e) => console.error('markRead', e));
    return NextResponse.json({
      card: { ...toCard(card, names), ...(reading ? { unread: 0 } : {}) },
      messages: rows.reverse().map((m) => toMessage(m, names)),
      hasMore: rows.length === 80,
    });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo abrir la conversación');
  }
}

const patchSchema = z.object({
  assignedUserId: z.string().max(40).nullable().optional(),
  attention: z.enum(['HUMAN', 'AI']).optional(),
  status: z.enum(['OPEN', 'CLOSED']).optional(),
  stage: z.enum(STAGE_ORDER as [LeadStage, ...LeadStage[]]).optional(),
  snoozedUntil: z.string().datetime({ offset: true }).nullable().optional(),
  unread: z.boolean().optional(),
  pinned: z.boolean().optional(),
  sharedWith: z.array(z.string().regex(/^[\w-]{5,40}$/)).max(30).optional(),
  tags: z.array(z.string().min(1).max(40)).max(MAX_TAGS_PER_CHAT, `Máximo ${MAX_TAGS_PER_CHAT} etiquetas por chat`).optional(),
});

const MAX_SNOOZE_MS = 90 * 24 * 60 * 60 * 1000;

export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    const conv = await loadConversation(params.id, access);
    const input = patchSchema.parse(await request.json().catch(() => null));
    const who = await actorName(access.userId);

    if (input.assignedUserId !== undefined) {
      // Cualquiera puede tomar un chat sin dueño; reasignar es de quien supervisa o del dueño de ese WhatsApp
      const takingFree = input.assignedUserId === access.userId && !conv.assignedUserId;
      const ownsNumber = conv.connection.ownerUserId === access.userId;
      if (!takingFree && !ownsNumber && !canSupervise(access)) throw new InboxError('Solo quien supervisa prospectos (o el dueño del número) puede reasignar chats.', 403);
      const target = await validAssignee(access.tenantId, input.assignedUserId);
      if (!target.ok) throw new InboxError(target.error);
      await prisma.inboxConversation.update({ where: { id: conv.id }, data: { assignedUserId: target.userId } });
      if (conv.leadId) {
        await prisma.lead.update({ where: { id: conv.leadId }, data: { assignedTo: target.userId } });
        await logLeadActivity(prisma, { tenantId: access.tenantId, leadId: conv.leadId, type: 'ASSIGN', body: target.userId ? `Chat asignado a ${target.name}` : 'Chat sin asignar', userId: access.userId, actorName: who });
      }
    }

    if (input.attention) await prisma.inboxConversation.update({ where: { id: conv.id }, data: { attention: input.attention } });
    if (input.status) await prisma.inboxConversation.update({ where: { id: conv.id }, data: { status: input.status } });

    if (input.tags) {
      // Solo etiquetas de esta agencia
      const tags = await validTagIds(access.tenantId, input.tags);
      await prisma.inboxConversation.update({ where: { id: conv.id }, data: { tags } });
    }

    // Compartir el chat de MI WhatsApp con compañeros (lo ven aunque mis chats sean privados)
    if (input.sharedWith) {
      if (conv.connection.ownerUserId !== access.userId) throw new InboxError('Solo el dueño del número puede compartir este chat.', 403);
      const ids = [...new Set(input.sharedWith)].filter((u) => u !== access.userId);
      const valid = ids.length ? await prisma.user.findMany({ where: { id: { in: ids }, tenantId: access.tenantId, deletedAt: null, isActive: true }, select: { id: true } }) : [];
      await prisma.inboxConversation.update({ where: { id: conv.id }, data: { sharedWith: valid.map((u) => u.id) } });
    }

    // Fijar arriba: es personal, cada quien fija los suyos (maximo 3, como en WhatsApp)
    if (input.pinned !== undefined && input.pinned !== conv.pinnedBy.includes(access.userId)) {
      if (input.pinned) {
        const mine = await prisma.inboxConversation.count({ where: { tenantId: access.tenantId, pinnedBy: { has: access.userId } } });
        if (mine >= MAX_PINS) throw new InboxError(`Solo puedes fijar ${MAX_PINS} chats. Quita uno primero.`);
      }
      await prisma.inboxConversation.update({
        where: { id: conv.id },
        data: { pinnedBy: input.pinned ? { push: access.userId } : conv.pinnedBy.filter((u) => u !== access.userId) },
      });
    }

    // Marcar como no leido (como en WhatsApp) para no olvidar contestarlo
    if (input.unread !== undefined) {
      await prisma.inboxConversation.update({ where: { id: conv.id }, data: { unread: input.unread ? Math.max(conv.unread, 1) : 0 } });
    }

    if (input.snoozedUntil !== undefined) {
      const until = input.snoozedUntil ? new Date(input.snoozedUntil) : null;
      if (until && (until.getTime() <= Date.now() || until.getTime() - Date.now() > MAX_SNOOZE_MS)) {
        throw new InboxError('Elige una fecha futura (máximo 90 días).');
      }
      await prisma.inboxConversation.update({ where: { id: conv.id }, data: { snoozedUntil: until, snoozedBy: until ? access.userId : null } });
    }

    if (input.stage) {
      let leadId = conv.leadId;
      if (!leadId) {
        // Tarjeta sin prospecto (p. ej. un cliente que respondio un aviso): se crea al moverla
        const channel = conv.connection.channel as Channel;
        const lead = await prisma.lead.create({
          data: {
            tenantId: access.tenantId,
            fullName: (conv.contact.name?.trim() || (conv.contact.phone ? `+${digitsOnly(conv.contact.phone)}` : 'Contacto')).slice(0, 120),
            phone: conv.contact.phone ? `+${digitsOnly(conv.contact.phone)}` : null,
            source: CHANNELS[channel]?.leadSource ?? 'OTHER',
            stage: input.stage,
            assignedTo: conv.assignedUserId,
            createdBy: access.userId,
            clientId: conv.contact.clientId,
          },
          select: { id: true },
        });
        leadId = lead.id;
        await prisma.inboxConversation.update({ where: { id: conv.id }, data: { leadId } });
        await logLeadActivity(prisma, { tenantId: access.tenantId, leadId, type: 'CREATED', body: `Desde la bandeja (${CHANNELS[channel]?.label ?? 'chat'})`, userId: access.userId, actorName: who });
      } else if (conv.lead?.stage !== input.stage) {
        const now = new Date();
        await prisma.lead.update({
          where: { id: leadId },
          data: {
            stage: input.stage,
            stageChangedAt: now,
            ...(input.stage === 'WON' ? { wonAt: now } : {}),
            ...(input.stage === 'LOST' ? { lostAt: now, lostReason: 'OTHER' } : {}),
          },
        });
        await logLeadActivity(prisma, { tenantId: access.tenantId, leadId, type: 'STAGE', body: `${LEAD_STAGES[conv.lead?.stage as LeadStage]?.label ?? 'Etapa'} → ${LEAD_STAGES[input.stage].label} (bandeja)`, userId: access.userId, actorName: who });
      }
    }

    publishToTenant(access.tenantId, 'inbox:update', { conversationId: conv.id });
    const names = await userNames(access.tenantId);
    const card = await prisma.inboxConversation.findUniqueOrThrow({ where: { id: conv.id }, include: CARD_INCLUDE });
    return NextResponse.json({ card: toCard(card, names) });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo actualizar la conversación');
  }
}
