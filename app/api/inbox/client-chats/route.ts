import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { accessErrorResponse } from '@/lib/access';
import { conversationScope, InboxError } from '@/lib/inbox';
import { inboxAccess } from '@/lib/inbox-api';
import { windowOpen, type Channel } from '@/lib/inbox-shared';

export const dynamic = 'force-dynamic';

const ID = /^[\w-]{5,40}$/;

/**
 * Chats de la Bandeja de un cliente (para enviarle su cotizacion o venta).
 * Sin bandeja en el plan o sin permiso responde `available: false` (el boton usa wa.me).
 */
export async function GET(request: NextRequest) {
  const clientId = request.nextUrl.searchParams.get('clientId') ?? '';
  // O por telefono (links de WhatsApp del sistema): solo chats de WhatsApp, por los ultimos 10 digitos
  const phone = (request.nextUrl.searchParams.get('phone') ?? '').replace(/D/g, '');
  if (!ID.test(clientId) && !/^d{10,15}$/.test(phone)) return NextResponse.json({ error: 'Cliente no válido' }, { status: 400 });
  const match: Prisma.InboxConversationWhereInput = ID.test(clientId)
    ? { OR: [{ contact: { clientId } }, { lead: { clientId } }] }
    : { contact: { externalId: { endsWith: phone.slice(-10) } }, connection: { channel: 'WHATSAPP' } };
  let access;
  try {
    access = await inboxAccess('edit');
  } catch (error) {
    if (error instanceof InboxError || accessErrorResponse(error)) return NextResponse.json({ available: false, chats: [] });
    throw error;
  }
  try {
    const rows = await prisma.inboxConversation.findMany({
      where: {
        AND: [
          conversationScope(access),
          match,
          { connection: { status: { not: 'DISCONNECTED' } } },
        ],
      },
      orderBy: { lastMessageAt: 'desc' },
      take: 5,
      select: {
        id: true,
        lastInboundAt: true,
        contact: { select: { name: true, phone: true } },
        connection: { select: { channel: true } },
      },
    });
    return NextResponse.json({
      available: true,
      chats: rows.map((c) => ({
        id: c.id,
        name: c.contact.name ?? c.contact.phone ?? 'Cliente',
        channel: c.connection.channel as Channel,
        windowOpen: windowOpen(c.lastInboundAt),
      })),
    });
  } catch (error) {
    console.error('client-chats', error);
    return NextResponse.json({ error: 'No se pudieron cargar los chats' }, { status: 500 });
  }
}
