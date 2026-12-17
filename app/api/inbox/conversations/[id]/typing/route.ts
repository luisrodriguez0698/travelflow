import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { publishToTenant } from '@/lib/realtime';
import { loadConversation, sendTypingToCustomer } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';

export const dynamic = 'force-dynamic';

/**
 * "Escribiendo…" (solo de paso, no se guarda):
 *  - al equipo: los compañeros ven quien esta respondiendo ese chat (evita contestar doble).
 *  - al cliente (customer: true): lo ve en su WhatsApp / Messenger / Instagram. Las notas internas no.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`inbox-typing:${access.userId}`, 40, 60_000).allowed) return NextResponse.json({ ok: false });
    const conv = await loadConversation(params.id, access);
    const body = (await request.json().catch(() => null)) as { customer?: unknown } | null;
    const user = await prisma.user.findUnique({ where: { id: access.userId }, select: { name: true, email: true } });
    const name = user?.name?.trim() || user?.email.split('@')[0] || 'Alguien';
    publishToTenant(access.tenantId, 'inbox:typing', { conversationId: conv.id, userId: access.userId, name });
    if (body?.customer === true) void sendTypingToCustomer(conv).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo avisar');
  }
}
