import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { CARD_INCLUDE, canSupervise, InboxError, loadConversation, markRead, toCard, toMessage, userNames } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { actorName, logLeadActivity, validAssignee } from '@/lib/leads';
import { LEAD_STAGES, STAGE_ORDER, type LeadStage } from '@/lib/lead-rules';
import { CHANNELS, digitsOnly, type Channel } from '@/lib/inbox-shared';
import { publishToTenant } from '@/lib/realtime';

export const dynamic = 'force-dynamic';

// Conversacion con sus mensajes (los mas recientes; ?before=ISO para ver mas viejos)
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const access = await inboxAccess();
    const conv = await loadConversation(params.id, access);
    const beforeRaw = request.nextUrl.searchParams.get('before');
    const before = beforeRaw && !Number.isNaN(Date.parse(beforeRaw)) ? new Date(beforeRaw) : null;
    const rows = await prisma.inboxMessage.findMany({
      where: { conversationId: conv.id, ...(before ? { createdAt: { lt: before } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 80,
    });
    const names = await userNames(access.tenantId);
    if (!before) await markRead(conv);
    const card = await prisma.inboxConversation.findUniqueOrThrow({ where: { id: conv.id }, include: CARD_INCLUDE });
    return NextResponse.json({
      card: toCard(card, names),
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
});

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const access = await inboxAccess('edit');
    const conv = await loadConversation(params.id, access);
    const input = patchSchema.parse(await request.json().catch(() => null));
    const who = await actorName(access.userId);

    if (input.assignedUserId !== undefined) {
      // Cualquiera puede tomar un chat sin dueño; reasignar es de quien supervisa
      const takingFree = input.assignedUserId === access.userId && !conv.assignedUserId;
      if (!takingFree && !canSupervise(access)) throw new InboxError('Solo quien supervisa prospectos puede reasignar chats.', 403);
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
