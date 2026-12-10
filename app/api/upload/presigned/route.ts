import { NextRequest, NextResponse } from 'next/server';
import { requireTenantId } from '@/lib/get-tenant';
import { generatePresignedUploadUrl } from '@/lib/s3';
import { addTenantStorage, checkUploadAllowed } from '@/lib/storage-usage';

const ALLOWED_CONTENT_TYPES = new Set([
  'image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml',
  'application/pdf',
  'video/mp4', 'video/quicktime', 'video/webm',
]);

// Carpetas válidas por contexto — evita path traversal
const VALID_FOLDERS = new Set(['hotels', 'packages', 'logos', 'uploads', 'general', 'avatars']);

export async function POST(request: NextRequest) {
  try {
    const tenantId = await requireTenantId();
    const { fileName, contentType, folder, size: rawSize } = await request.json();
    // Tamaño que declara el navegador (el recalculo diario corrige cualquier diferencia)
    const size = typeof rawSize === 'number' && Number.isFinite(rawSize) && rawSize > 0 ? Math.round(rawSize) : 0;

    if (!fileName || !contentType) {
      return NextResponse.json(
        { error: 'fileName and contentType are required' },
        { status: 400 }
      );
    }

    if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
      return NextResponse.json(
        { error: 'Tipo de archivo no permitido. Formatos aceptados: imágenes, PDF y video.' },
        { status: 400 }
      );
    }

    // Limites del plan: tamaño por archivo y espacio total
    const allowed = await checkUploadAllowed(tenantId, size);
    if (!allowed.ok) return NextResponse.json({ error: allowed.error }, { status: 413 });

    const safeFolder = VALID_FOLDERS.has(folder) ? folder : 'uploads';
    const timestamp = Date.now();
    // Sanitizar nombre: solo letras, números, guiones, puntos
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const cloudPath = `tenants/${tenantId}/${safeFolder}/${timestamp}-${safeName}`;

    const { uploadUrl, cloud_storage_path, publicUrl } = await generatePresignedUploadUrl(
      fileName,
      contentType,
      cloudPath
    );

    if (size) await addTenantStorage(tenantId, size).catch(() => {});

    return NextResponse.json({ uploadUrl, cloud_storage_path, publicUrl });
  } catch (error) {
    console.error('Error generating presigned URL:', error);
    return NextResponse.json(
      { error: 'Error generating upload URL' },
      { status: 500 }
    );
  }
}
