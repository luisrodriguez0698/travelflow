import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getDownloadUrl, getFileUrl } from '@/lib/s3';
import { conversationScope } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';

export const dynamic = 'force-dynamic';

// Archivo de un mensaje: solo si la persona puede ver esa conversacion.
// Redirige a un enlace firmado que caduca (el archivo no tiene direccion publica).
export async function GET(request: NextRequest, props: { params: Promise<{ messageId: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess();
    const msg = await prisma.inboxMessage.findFirst({
      where: { id: params.messageId, tenantId: access.tenantId, conversation: conversationScope(access) },
      select: { fileKey: true, fileName: true },
    });
    if (!msg?.fileKey) return NextResponse.json({ error: 'Archivo no encontrado' }, { status: 404 });
    const url = request.nextUrl.searchParams.get('download') === '1' ? await getDownloadUrl(msg.fileKey, msg.fileName ?? 'archivo') : await getFileUrl(msg.fileKey);
    return NextResponse.redirect(url, { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo abrir el archivo');
  }
}
