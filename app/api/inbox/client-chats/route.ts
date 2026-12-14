import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { accessErrorResponse } from '@/lib/access';
import { conversationScope, InboxError } from '@/lib/inbox';
import { inboxAccess } from '@/lib/inbox-api';
import { windowOpen, type Channel } from '@/lib/inbox-shared';

export const dynamic = 'force-dynamic';

const ID = /^[\w-]{5,40}$/;
const PHONE = /^\d{10,15}$/;

/** Chats de WhatsApp de un numero (ultimos 10 digitos del wa_id). */
const byPhone = (digits: string): Prisma.InboxConversationWhereInput => ({
  contact: { externalId: { endsWith: digits.slice(-10) } },
  connection: { channel: 'WHATSAPP' },
});

/**
 * Chats de la Bandeja de un cliente (para enviarle su cotizacion, venta o comprobante),
 * por cliente (ligado o con el mismo telefono) o por telefono (links de WhatsApp del sistema).
 * Sin bandeja en el plan o sin permiso responde `available: false` (se usa WhatsApp Web).
 */
export async function GET(request: NextRequest) {
  const clientId = request.nextUrl.searchParams.get('clientId') ?? '';
  const phone = (request.nextUrl.searchParams.get('phone') ?? '').replace(/\D/g, '');
  if (!ID.test(clientId) && !PHONE.test(phone)) return NextResponse.json({ error: 'Cliente no válido' }, { status: 400 });

  let access;
  try {
    access = await inboxAccess('edit');
  } catch (error) {
    if (error instanceof InboxError || accessErrorResponse(error)) return NextResponse.json({ available: false, chats: [] });
    throw error;
  }
  try {
    let match: Prisma.InboxConversationWhereInput;
    if (ID.test(clientId)) {
      // Ligado al cliente o, si no, el chat de WhatsApp de su telefono
      const client = await prisma.client.findFirst({ where: { id: clientId, tenantId: access.tenantId }, select: { phone: true } });
      const digits = (client?.phone ?? '').replace(/\D/g, '');
      match = { OR: [{ contact: { clientId } }, { lead: { clientId } }, ...(digits.length >= 10 ? [byPhone(digits)] : [])] };
    } else {
      match = byPhone(phone);
    }
    const rows = await prisma.inboxConversation.findMany({
      where: {
        AND: [conversationScope(access), match, { connection: { status: { not: 'DISCONNECTED' } } }],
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
