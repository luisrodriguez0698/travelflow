import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { InboxError } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { publishToTenant } from '@/lib/realtime';
import { assertCanEdit, quickReplySchema } from '@/lib/inbox-quick-replies';

export const dynamic = 'force-dynamic';

export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    assertCanEdit(access);
    const input = quickReplySchema.parse(await request.json().catch(() => null));
    const r = await prisma.inboxQuickReply.updateMany({ where: { id: params.id, tenantId: access.tenantId }, data: { label: input.label, text: input.text } });
    if (r.count === 0) throw new InboxError('Esa respuesta ya no existe.', 404);
    publishToTenant(access.tenantId, 'inbox:quick-replies', {});
    return NextResponse.json({ reply: { id: params.id, ...input } });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo guardar la respuesta rápida');
  }
}

export async function DELETE(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    assertCanEdit(access);
    await prisma.inboxQuickReply.deleteMany({ where: { id: params.id, tenantId: access.tenantId } });
    publishToTenant(access.tenantId, 'inbox:quick-replies', {});
    return NextResponse.json({ ok: true });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo borrar la respuesta rápida');
  }
}
