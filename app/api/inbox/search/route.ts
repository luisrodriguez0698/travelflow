import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { conversationScope } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { digitsOnly, isChannel, type Channel, type MessageHit } from '@/lib/inbox-shared';

export const dynamic = 'force-dynamic';

/** Recorta el texto alrededor de la coincidencia, en una sola linea. */
function snippetOf(body: string, q: string): string {
  const text = body.replace(/\s+/g, ' ').trim();
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text.slice(0, 120);
  const start = Math.max(0, i - 40);
  const end = Math.min(text.length, i + q.length + 80);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

// Buscar dentro de los mensajes de los chats que la persona puede ver: ?q=pasaporte
export async function GET(request: NextRequest) {
  try {
    const access = await inboxAccess();
    const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 60);
    if (q.length < 2) return NextResponse.json({ hits: [] });
    const rows = await prisma.inboxMessage.findMany({
      where: {
        tenantId: access.tenantId,
        // Prisma parametriza el texto (sin inyeccion); el alcance limita a sus chats
        body: { contains: q, mode: 'insensitive' },
        conversation: conversationScope(access),
      },
      select: {
        id: true,
        conversationId: true,
        direction: true,
        body: true,
        createdAt: true,
        conversation: { select: { contact: { select: { name: true, phone: true } }, connection: { select: { channel: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    const hits: MessageHit[] = rows.map((r) => ({
      messageId: r.id,
      conversationId: r.conversationId,
      contactName: r.conversation.contact.name?.trim() || (r.conversation.contact.phone ? `+${digitsOnly(r.conversation.contact.phone)}` : 'Sin nombre'),
      channel: (isChannel(r.conversation.connection.channel) ? r.conversation.connection.channel : 'WHATSAPP') as Channel,
      direction: r.direction === 'OUT' ? 'OUT' : r.direction === 'NOTE' ? 'NOTE' : 'IN',
      createdAt: r.createdAt.toISOString(),
      snippet: snippetOf(r.body ?? '', q),
    }));
    return NextResponse.json({ hits });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo buscar en los mensajes');
  }
}
