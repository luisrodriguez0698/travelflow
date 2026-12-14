import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { accessErrorResponse } from '@/lib/access';
import { InboxError } from '@/lib/inbox';
import { inboxAccess } from '@/lib/inbox-api';

export const dynamic = 'force-dynamic';

/**
 * ¿Puede este usuario mandar WhatsApp desde NIIX? (bandeja en el plan, permiso
 * para responder y al menos un WhatsApp conectado en la agencia).
 */
export async function GET() {
  try {
    const access = await inboxAccess('edit');
    const whatsapp = await prisma.channelConnection.count({
      where: { tenantId: access.tenantId, channel: 'WHATSAPP', status: { not: 'DISCONNECTED' } },
    });
    return NextResponse.json({ available: whatsapp > 0 });
  } catch (error) {
    if (error instanceof InboxError || accessErrorResponse(error)) return NextResponse.json({ available: false });
    console.error('inbox/me', error);
    return NextResponse.json({ available: false });
  }
}
