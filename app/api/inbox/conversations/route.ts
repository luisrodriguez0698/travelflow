import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { CARD_INCLUDE, canSupervise, conversationScope, toCard, userNames } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { isChannel, MAX_PINS } from '@/lib/inbox-shared';

const ID_RE = /^[\w-]{5,40}$/;
/** Tope de la lista completa (la busqueda encuentra los demas). */
const LIST_LIMIT = 500;

export const dynamic = 'force-dynamic';

// Tarjetas del tablero. ?ids=a,b (solo esas, para actualizar en tiempo real sin bajar toda la lista). ?archived=1 (archivados)  ?channel=WHATSAPP|INSTAGRAM|MESSENGER  ?mine=1  ?assigned=none|ai|<userId>  ?history=1 (canales desconectados)  ?q=
export async function GET(request: NextRequest) {
  try {
    const access = await inboxAccess();
    const p = request.nextUrl.searchParams;
    const channel = p.get('channel');
    const q = (p.get('q') ?? '').trim().slice(0, 60);
    const and: Prisma.InboxConversationWhereInput[] = [conversationScope(access)];
    and.push(p.get('history') === '1' ? { connection: { status: 'DISCONNECTED' } } : { connection: { status: { not: 'DISCONNECTED' } } });
    if (isChannel(channel)) and.push({ connection: { channel } });
    // Archivados aparte, como en WhatsApp: si el cliente vuelve a escribir, regresan solos
    const archived = p.get('archived') === '1';
    const base = [...and];
    and.push(archived ? { status: 'CLOSED' } : { status: { not: 'CLOSED' } });
    if (p.get('mine') === '1') and.push({ assignedUserId: access.userId });
    const tag = p.get('tag');
    if (tag && /^[\w-]{5,40}$/.test(tag)) and.push({ tags: { has: tag } });
    // ?assigned=none (nadie lo atiende) | ai (lo atiende la IA) | <userId>
    const assigned = p.get('assigned');
    if (assigned === 'none') and.push({ assignedUserId: null, attention: { not: 'AI' } });
    else if (assigned === 'ai') and.push({ attention: 'AI' });
    else if (assigned && /^[\w-]{5,40}$/.test(assigned)) and.push({ assignedUserId: assigned });
    if (q) {
      and.push({
        OR: [
          { contact: { name: { contains: q, mode: 'insensitive' } } },
          { contact: { phone: { contains: q.replace(/\D/g, '') || q } } },
          { lastPreview: { contains: q, mode: 'insensitive' } },
        ],
      });
    }
    // Tiempo real: solo los chats que cambiaron, con los mismos filtros (si ya no aplican, no vienen)
    const idsParam = p.get('ids');
    if (idsParam !== null) {
      const ids = idsParam.split(',').filter((x) => ID_RE.test(x)).slice(0, 25);
      if (!ids.length) return NextResponse.json({ cards: [], partial: true });
      const [rows, names] = await Promise.all([
        prisma.inboxConversation.findMany({ where: { AND: [...and, { id: { in: ids } }] }, include: CARD_INCLUDE }),
        userNames(access.tenantId),
      ]);
      return NextResponse.json({ cards: rows.map((r) => toCard(r, names)), partial: true });
    }

    const [rows, pinned, names, team, archivedCount] = await Promise.all([
      prisma.inboxConversation.findMany({ where: { AND: and }, include: CARD_INCLUDE, orderBy: { lastMessageAt: 'desc' }, take: LIST_LIMIT }),
      // Los fijados siempre llegan, aunque sean mas viejos que el tope
      prisma.inboxConversation.findMany({ where: { AND: [...and, { pinnedBy: { has: access.userId } }] }, include: CARD_INCLUDE, take: MAX_PINS }),
      userNames(access.tenantId),
      prisma.user.findMany({ where: { tenantId: access.tenantId, deletedAt: null, isActive: true }, select: { id: true, name: true, email: true }, orderBy: { name: 'asc' } }),
      prisma.inboxConversation.count({ where: { AND: [...base, { status: 'CLOSED' }] } }),
    ]);
    return NextResponse.json({
      cards: [...rows, ...pinned.filter((x) => !rows.some((r) => r.id === x.id))].map((r) => toCard(r, names)),
      me: access.userId,
      canAssign: canSupervise(access),
      archived: archivedCount,
      team: team.map((u) => ({ id: u.id, name: u.name?.trim() || u.email.split('@')[0] })),
    });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo cargar la bandeja');
  }
}
