import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { CARD_INCLUDE, canSupervise, conversationScope, toCard, userNames } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { isChannel } from '@/lib/inbox-shared';

export const dynamic = 'force-dynamic';

// Tarjetas del tablero. ?archived=1 (archivados)  ?channel=WHATSAPP|INSTAGRAM|MESSENGER  ?mine=1  ?assigned=none|ai|<userId>  ?history=1 (canales desconectados)  ?q=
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
    const [rows, names, team, archivedCount] = await Promise.all([
      prisma.inboxConversation.findMany({ where: { AND: and }, include: CARD_INCLUDE, orderBy: { lastMessageAt: 'desc' }, take: 500 }),
      userNames(access.tenantId),
      prisma.user.findMany({ where: { tenantId: access.tenantId, deletedAt: null, isActive: true }, select: { id: true, name: true, email: true }, orderBy: { name: 'asc' } }),
      prisma.inboxConversation.count({ where: { AND: [...base, { status: 'CLOSED' }] } }),
    ]);
    return NextResponse.json({
      cards: rows.map((r) => toCard(r, names)),
      me: access.userId,
      canAssign: canSupervise(access),
      archived: archivedCount,
      team: team.map((u) => ({ id: u.id, name: u.name?.trim() || u.email.split('@')[0] })),
    });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo cargar la bandeja');
  }
}
