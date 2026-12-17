import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canManageShared, InboxError } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import type { Access } from '@/lib/access';
import { VISIBILITIES } from '@/lib/inbox-shared';
import { publishToTenant } from '@/lib/realtime';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  welcomeText: z.string().trim().max(1000).nullable().optional(),
  isDefault: z.literal(true).optional(),
  visibility: z.enum(VISIBILITIES).optional(),
});

/** Su propio WhatsApp lo maneja cada quien; lo de la agencia, quien administra. */
async function editable(id: string, access: Access) {
  const conn = await prisma.channelConnection.findFirst({ where: { id, tenantId: access.tenantId } });
  if (!conn) throw new InboxError('Canal no encontrado', 404);
  const mine = conn.ownerUserId === access.userId;
  if (!mine && !canManageShared(access)) throw new InboxError('Solo el dueño del número o quien administra la agencia puede cambiarlo.', 403);
  return conn;
}

export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    const conn = await editable(params.id, access);
    const input = patchSchema.parse(await request.json().catch(() => null));
    if (input.isDefault) {
      if (!canManageShared(access)) throw new InboxError('Solo quien administra la agencia elige el número principal.', 403);
      if (conn.channel !== 'WHATSAPP' || conn.status === 'DISCONNECTED') throw new InboxError('Elige un WhatsApp conectado.');
      await prisma.$transaction([
        prisma.channelConnection.updateMany({ where: { tenantId: access.tenantId, channel: 'WHATSAPP' }, data: { isDefault: false } }),
        prisma.channelConnection.update({ where: { id: conn.id }, data: { isDefault: true } }),
      ]);
    }
    // Quien ve los chats de este WhatsApp: decision solo del dueño (un admin no la cambia)
    if (input.visibility) {
      if (conn.ownerUserId !== access.userId) throw new InboxError('Solo el dueño del número decide quién ve sus chats.', 403);
      await prisma.channelConnection.update({ where: { id: conn.id }, data: { visibility: input.visibility } });
      publishToTenant(access.tenantId, 'inbox:update', {});
    }
    if (input.welcomeText !== undefined) {
      await prisma.channelConnection.update({ where: { id: conn.id }, data: { welcomeText: input.welcomeText || null } });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo guardar');
  }
}

// Desconectar: se borra el token pero se guardan los chats. Si se vuelve a
// conectar el mismo numero o pagina, la conexion se reactiva con su historial.
export async function DELETE(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    const conn = await editable(params.id, access);
    await prisma.channelConnection.update({
      where: { id: conn.id },
      data: { status: 'DISCONNECTED', accessToken: '', isDefault: false, disconnectedAt: new Date(), lastError: null },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo desconectar');
  }
}
