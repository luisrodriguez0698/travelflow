import { NextRequest, NextResponse } from 'next/server';
import { chatUser, loadConversation, messageFile } from '@/lib/chat';
import { getPlatformAdmin } from '@/lib/platform';
import { getDownloadUrl, getFileUrl } from '@/lib/s3';

export const dynamic = 'force-dynamic';

/**
 * Abre el archivo de un mensaje: revisa que quien lo pide pueda ver esa
 * conversacion y lo manda a un enlace temporal (1 hora). Soporte NIIX solo
 * abre archivos de conversaciones de soporte.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ messageId: string }> }) {
  const params = await props.params;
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

  // ?download=1: lo descarga con su nombre (boton "Descargar" del chat)
  const download = new URL(request.url).searchParams.get('download') === '1';
  const url = download ? await getDownloadUrl(msg.fileKey, msg.fileName || 'archivo') : await getFileUrl(msg.fileKey);
  return NextResponse.redirect(url, { status: 302, headers: { 'Cache-Control': 'private, max-age=300' } });
}
