import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { InboxError } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { publishToTenant } from '@/lib/realtime';
import { assertCanEdit, canEditQuickReplies, listQuickReplies, MAX_QUICK_REPLIES, quickReplySchema } from '@/lib/inbox-quick-replies';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const access = await inboxAccess();
    return NextResponse.json({ replies: await listQuickReplies(access.tenantId), canEdit: canEditQuickReplies(access) });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudieron cargar las respuestas rápidas');
  }
}

// Nueva respuesta (va al final)
export async function POST(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    assertCanEdit(access);
    const input = quickReplySchema.parse(await request.json().catch(() => null));
    const count = await prisma.inboxQuickReply.count({ where: { tenantId: access.tenantId } });
    if (count >= MAX_QUICK_REPLIES) throw new InboxError(`Máximo ${MAX_QUICK_REPLIES} respuestas rápidas. Borra alguna para agregar otra.`);
    const last = await prisma.inboxQuickReply.findFirst({ where: { tenantId: access.tenantId }, orderBy: { position: 'desc' }, select: { position: true } });
    const reply = await prisma.inboxQuickReply.create({
      data: { tenantId: access.tenantId, label: input.label, text: input.text, position: (last?.position ?? -1) + 1, createdBy: access.userId },
      select: { id: true, label: true, text: true },
    });
    publishToTenant(access.tenantId, 'inbox:quick-replies', {});
    return NextResponse.json({ reply });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo guardar la respuesta rápida');
  }
}

// Nuevo orden: { ids: [...] } (solo se aceptan ids de esta agencia)
export async function PUT(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    assertCanEdit(access);
    const { ids } = z.object({ ids: z.array(z.string().min(1).max(40)).max(MAX_QUICK_REPLIES) }).parse(await request.json().catch(() => null));
    await prisma.$transaction(ids.map((id, position) => prisma.inboxQuickReply.updateMany({ where: { id, tenantId: access.tenantId }, data: { position } })));
    publishToTenant(access.tenantId, 'inbox:quick-replies', {});
    return NextResponse.json({ ok: true });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo cambiar el orden');
  }
}
