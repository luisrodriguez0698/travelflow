import { NextRequest, NextResponse } from 'next/server';
import { getFileUrl, deleteFile, PRIVATE_CHAT_DIR } from '@/lib/s3';
import { requireTenantId } from '@/lib/get-tenant';
import { isAllowedFileUrl } from '@/lib/file-hosts';
import { logSecurityEvent } from '@/lib/security-events';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path } = await params;
    const cloudStoragePath = path.join('/');

    if (!cloudStoragePath) {
      return NextResponse.json({ error: 'Path is required' }, { status: 400 });
    }

    // URL completa guardada en la BD: solo si es de nuestros servidores
    // (si no, serviria para mandar al usuario a cualquier pagina)
    if (/^https?:/i.test(cloudStoragePath)) {
      if (!isAllowedFileUrl(cloudStoragePath)) {
        return NextResponse.json({ error: 'File not found' }, { status: 404 });
      }
      return NextResponse.redirect(cloudStoragePath);
    }

    if (cloudStoragePath.includes('..')) {
      return NextResponse.json({ error: 'File not found' }, { status: 404 });
    }

    // Archivos privados (comprobantes, chat): solo la agencia duena, con sesion
    if (cloudStoragePath.includes(`/${PRIVATE_CHAT_DIR}/`)) {
      const tenantId = await requireTenantId().catch(() => null);
      if (!tenantId || !cloudStoragePath.startsWith(`tenants/${tenantId}/`)) {
        // Con sesion pidiendo el archivo privado de otra agencia: no pasa por accidente
        if (tenantId) void logSecurityEvent({ type: 'CROSS_TENANT_DENIED', tenantId, headers: request.headers, details: { path: cloudStoragePath.slice(0, 160) } });
        return NextResponse.json({ error: 'File not found' }, { status: 404 });
      }
    }

    // Check if it's a public file
    const isPublic = cloudStoragePath.includes('/public/');
    const url = await getFileUrl(cloudStoragePath, isPublic);

    // Redirect to the actual file URL
    return NextResponse.redirect(url);
  } catch (error) {
    console.error('Error serving file:', error);
    return NextResponse.json({ error: 'File not found' }, { status: 404 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const tenantId = await requireTenantId();
    const { path } = await params;
    const cloudStoragePath = path.join('/');

    if (!cloudStoragePath) {
      return NextResponse.json({ error: 'Path is required' }, { status: 400 });
    }

    // Verificar que el archivo pertenece al tenant autenticado
    if (!cloudStoragePath.startsWith(`tenants/${tenantId}/`) || cloudStoragePath.includes('..')) {
      void logSecurityEvent({ type: 'CROSS_TENANT_DENIED', tenantId, headers: request.headers, details: { path: cloudStoragePath.slice(0, 160), action: 'borrar' } });
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await deleteFile(cloudStoragePath);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error deleting file:', error);
    return NextResponse.json({ error: 'Error deleting file' }, { status: 500 });
  }
}
