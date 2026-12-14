import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { encrypt } from '@/lib/encryption';
import { rateLimit } from '@/lib/rate-limit';
import { describeChannel, subscribeApp } from '@/lib/meta';
import { canManageShared, InboxError, userNames } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { CHANNEL_KEYS, type Channel, type ConnectionDTO } from '@/lib/inbox-shared';

export const dynamic = 'force-dynamic';

const metaId = z.string().trim().regex(/^\d{5,25}$/, 'Los IDs de Meta son solo números');

const createSchema = z.object({
  channel: z.enum(CHANNEL_KEYS as [Channel, ...Channel[]]),
  externalId: metaId,
  parentId: metaId.optional().nullable(),
  accessToken: z.string().trim().min(20, 'Pega el token completo').max(1000),
  welcomeText: z.string().trim().max(1000).optional().nullable(),
});

// Canales que ve la persona: los de la agencia y su propio WhatsApp
// (quien administra la configuracion ve todos)
export async function GET() {
  try {
    const access = await inboxAccess();
    const manager = canManageShared(access);
    const rows = await prisma.channelConnection.findMany({
      where: { tenantId: access.tenantId, ...(manager ? {} : { OR: [{ ownerUserId: null }, { ownerUserId: access.userId }] }) },
      orderBy: [{ channel: 'asc' }, { createdAt: 'asc' }],
      include: { _count: { select: { conversations: true } } },
    });
    const names = await userNames(access.tenantId);
    const connections: ConnectionDTO[] = rows.map((c) => ({
      id: c.id,
      channel: c.channel as Channel,
      externalId: c.externalId,
      parentId: c.parentId,
      displayName: c.displayName,
      ownerUserId: c.ownerUserId,
      ownerName: c.ownerUserId ? (names.get(c.ownerUserId) ?? null) : null,
      isDefault: c.isDefault,
      status: c.status,
      lastError: c.lastError,
      welcomeText: c.welcomeText,
      connectedAt: c.connectedAt.toISOString(),
      disconnectedAt: c.disconnectedAt?.toISOString() ?? null,
      conversations: c._count.conversations,
      mine: c.ownerUserId === access.userId,
    }));
    return NextResponse.json({
      connections,
      canManageShared: manager,
      // Solo si esta configurado (nunca los valores)
      webhookReady: Boolean(process.env.META_APP_SECRET && process.env.META_VERIFY_TOKEN && process.env.ENCRYPTION_KEY),
    });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudieron cargar los canales');
  }
}

// Conectar (o reconectar) un canal. Si el mismo numero/pagina ya estuvo
// conectado en la agencia, se reactiva la misma fila y vuelven sus chats.
export async function POST(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`inbox-connect:${access.userId}`, 10, 10 * 60_000).allowed) {
      return NextResponse.json({ error: 'Demasiados intentos. Espera unos minutos.' }, { status: 429 });
    }
    const input = createSchema.parse(await request.json().catch(() => null));
    const shared = input.channel !== 'WHATSAPP';
    if (shared && !canManageShared(access)) throw new InboxError('Solo quien administra la agencia puede conectar Facebook o Instagram.', 403);
    if (input.channel === 'INSTAGRAM' && !input.parentId) throw new InboxError('Falta el ID de la página de Facebook ligada a tu Instagram.');
    if (input.channel === 'WHATSAPP' && !input.parentId) throw new InboxError('Falta el ID de la cuenta de WhatsApp Business (WABA).');

    // El mismo numero no puede estar activo en dos agencias
    const elsewhere = await prisma.channelConnection.findFirst({
      where: { channel: input.channel, externalId: input.externalId, status: { not: 'DISCONNECTED' }, tenantId: { not: access.tenantId } },
      select: { id: true },
    });
    if (elsewhere) throw new InboxError('Ese número o página ya está conectado en otra cuenta de NIIX.', 409);

    const existing = await prisma.channelConnection.findUnique({
      where: { tenantId_channel_externalId: { tenantId: access.tenantId, channel: input.channel, externalId: input.externalId } },
    });
    if (existing && existing.status !== 'DISCONNECTED' && input.channel === 'WHATSAPP' && existing.ownerUserId && existing.ownerUserId !== access.userId) {
      throw new InboxError('Ese número ya lo tiene conectado otra persona de tu agencia.', 409);
    }

    // Se comprueba con Meta antes de guardar: token valido para ese numero/pagina
    const displayName = await describeChannel(input.channel, input.externalId, input.accessToken);
    await subscribeApp(input.channel, input.channel === 'MESSENGER' ? input.externalId : input.parentId!, input.accessToken);

    const hasDefault = await prisma.channelConnection.count({ where: { tenantId: access.tenantId, channel: 'WHATSAPP', isDefault: true, status: { not: 'DISCONNECTED' } } });
    const data = {
      parentId: input.parentId ?? null,
      displayName,
      ownerUserId: shared ? null : access.userId,
      accessToken: encrypt(input.accessToken),
      status: 'ACTIVE',
      lastError: null,
      connectedAt: new Date(),
      disconnectedAt: null,
      ...(input.welcomeText !== undefined ? { welcomeText: input.welcomeText || null } : {}),
      ...(input.channel === 'WHATSAPP' && hasDefault === 0 ? { isDefault: true } : {}),
    };
    const saved = existing
      ? await prisma.channelConnection.update({ where: { id: existing.id }, data })
      : await prisma.channelConnection.create({
          data: { ...data, tenantId: access.tenantId, channel: input.channel, externalId: input.externalId, createdBy: access.userId },
        });
    // Los chats de un WhatsApp que cambia de dueño pasan al nuevo dueño
    if (existing && input.channel === 'WHATSAPP' && existing.ownerUserId !== access.userId) {
      await prisma.inboxConversation.updateMany({ where: { connectionId: saved.id, assignedUserId: existing.ownerUserId }, data: { assignedUserId: access.userId } });
    }
    return NextResponse.json({ ok: true, id: saved.id, restored: !!existing, conversations: existing ? await prisma.inboxConversation.count({ where: { connectionId: saved.id } }) : 0 });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo conectar el canal');
  }
}
