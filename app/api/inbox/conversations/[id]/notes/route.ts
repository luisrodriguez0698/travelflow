import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { loadConversation, toMessage } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { MAX_NOTE, NOTE_DIRECTION, mentionableUsers } from '@/lib/inbox-notes';
import { publishToTenant, publishToUser } from '@/lib/realtime';
import { sendPushToUser } from '@/lib/push';

export const dynamic = 'force-dynamic';

const schema = z.object({
  text: z.string().trim().min(1, 'Escribe la nota').max(MAX_NOTE),
  mentions: z.array(z.string().regex(/^[\w-]{5,40}$/)).max(10).default([]),
});

/** A quienes se puede mencionar en este chat (los que lo pueden ver). */
export async function GET(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('view');
    const conv = await loadConversation(params.id, access);
    const users = await mentionableUsers(conv);
    return NextResponse.json({ users: users.filter((u) => u.id !== access.userId) });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo cargar el equipo');
  }
}

/** Nota interna: solo la ve el equipo y nunca se envia al cliente. Avisa a los mencionados. */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('view');
    if (!rateLimit(`inbox-note:${access.userId}`, 30, 60_000).allowed) {
      return NextResponse.json({ error: 'Vas muy rápido: espera unos segundos.' }, { status: 429 });
    }
    const conv = await loadConversation(params.id, access);
    const input = schema.parse(await request.json().catch(() => null));

    const row = await prisma.inboxMessage.create({
      data: {
        tenantId: conv.tenantId,
        conversationId: conv.id,
        direction: NOTE_DIRECTION,
        sender: 'USER',
        userId: access.userId,
        type: 'NOTE',
        body: input.text,
        status: 'NOTE',
      },
    });
    const me = await prisma.user.findUnique({ where: { id: access.userId }, select: { name: true, email: true } });
    const myName = me?.name?.trim() || me?.email.split('@')[0] || 'Alguien';
    // No mueve el chat en la lista ni cuenta como respuesta: solo se refresca la conversacion
    publishToTenant(conv.tenantId, 'inbox:update', { conversationId: conv.id });

    // Menciones: solo a quien puede ver este chat (el aviso no debe revelarlo a nadie mas)
    if (input.mentions.length) {
      const allowed = new Set((await mentionableUsers(conv)).map((u) => u.id));
      const targets = [...new Set(input.mentions)].filter((id) => id !== access.userId && allowed.has(id));
      const contact = conv.contact.name ?? conv.contact.phone ?? 'un cliente';
      const preview = input.text.length > 120 ? `${input.text.slice(0, 117)}…` : input.text;
      await Promise.all(
        targets.map((uid) => {
          publishToUser(uid, 'inbox:mention', { conversationId: conv.id, channel: conv.connection.channel, contact, by: myName, text: preview });
          return sendPushToUser(uid, {
            title: `${myName} te mencionó · ${contact}`,
            body: preview,
            url: `/bandeja?c=${conv.id}`,
            tag: `inbox-note-${conv.id}`,
          }, 'mentions').catch(() => undefined);
        })
      );
    }

    return NextResponse.json({ message: toMessage(row, new Map([[access.userId, myName]])) });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo guardar la nota');
  }
}
