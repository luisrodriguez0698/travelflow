import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { publishToTenant } from '@/lib/realtime';
import { canSupervise, InboxError } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { TAG_COLOR_KEYS } from '@/lib/inbox-shared';

export const dynamic = 'force-dynamic';

const schema = z.object({
  name: z.string().trim().min(1, 'Escribe un nombre').max(24, 'Máximo 24 letras').optional(),
  color: z.enum(TAG_COLOR_KEYS).optional(),
});

// Renombrar o recolorear: es de quien supervisa (afecta a todo el equipo)
export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    if (!canSupervise(access)) throw new InboxError('Solo quien supervisa prospectos puede editar etiquetas.', 403);
    const input = schema.parse(await request.json().catch(() => null));
    const tag = await prisma.inboxTag.findFirst({ where: { id: params.id, tenantId: access.tenantId }, select: { id: true } });
    if (!tag) throw new InboxError('Etiqueta no encontrada', 404);
    try {
      const saved = await prisma.inboxTag.update({ where: { id: tag.id }, data: input, select: { id: true, name: true, color: true } });
      publishToTenant(access.tenantId, 'inbox:tags', {});
      return NextResponse.json({ tag: saved });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new InboxError('Ya existe una etiqueta con ese nombre.');
      throw e;
    }
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo guardar la etiqueta');
  }
}

// Borrar: se quita tambien de todos los chats que la tenian
export async function DELETE(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    if (!canSupervise(access)) throw new InboxError('Solo quien supervisa prospectos puede borrar etiquetas.', 403);
    const tag = await prisma.inboxTag.findFirst({ where: { id: params.id, tenantId: access.tenantId }, select: { id: true } });
    if (!tag) throw new InboxError('Etiqueta no encontrada', 404);
    await prisma.$transaction([
      prisma.$executeRaw`UPDATE inbox_conversations SET tags = array_remove(tags, ${tag.id}) WHERE "tenantId" = ${access.tenantId} AND ${tag.id} = ANY(tags)`,
      prisma.inboxTag.delete({ where: { id: tag.id } }),
    ]);
    publishToTenant(access.tenantId, 'inbox:tags', {});
    publishToTenant(access.tenantId, 'inbox:update', {});
    return NextResponse.json({ ok: true });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo borrar la etiqueta');
  }
}
