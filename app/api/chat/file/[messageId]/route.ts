import { NextRequest, NextResponse } from 'next/server';
import { chatUser, loadConversation, messageFile } from '@/lib/chat';
import { getPlatformAdmin } from '@/lib/platform';
import { getFileUrl } from '@/lib/s3';

export const dynamic = 'force-dynamic';

/**
 * Abre el archivo de un mensaje: revisa que quien lo pide pueda ver esa
 * conversacion y lo manda a un enlace temporal (1 hora). Soporte NIIX solo
 * abre archivos de conversaciones de soporte.
 */
export async function GET(_request: NextRequest, { params }: { params: { messageId: string } }) {
  const notFound = NextResponse.json({ error: 'Archivo no encontrado' }, { status: 404 });
  const msg = await messageFile(params.messageId);
  if (!msg?.fileKey) return notFound;

  let allowed = false;
  const admin = await getPlatformAdmin().catch(() => null);
  if (admin?.has2fa && msg.conversation.kind === 'SUPPORT') {
    allowed = true;
  } else {
    try {
      const user = await chatUser();
      if (user.tenantId === msg.conversation.tenantId) {
        await loadConversation(msg.conversation.id, user);
        allowed = true;
      }
    } catch {
      allowed = false;
    }
  }
  if (!allowed) return notFound;

  const url = await getFileUrl(msg.fileKey);
  return NextResponse.redirect(url, { status: 302, headers: { 'Cache-Control': 'private, max-age=300' } });
}
