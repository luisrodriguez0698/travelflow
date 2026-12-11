import { NextRequest, NextResponse } from 'next/server';
import { requirePlatformAdmin, platformErrorResponse } from '@/lib/platform';
import { supportInbox, supportUnreadCount } from '@/lib/chat';

export const dynamic = 'force-dynamic';

/** Bandeja de Soporte NIIX: dudas de todas las agencias. ?count=1 = solo sin leer (menu). */
export async function GET(request: NextRequest) {
  try {
    await requirePlatformAdmin();
    if (new URL(request.url).searchParams.get('count')) return NextResponse.json({ unread: await supportUnreadCount() });
    return NextResponse.json({ conversations: await supportInbox() });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo cargar la bandeja');
  }
}
