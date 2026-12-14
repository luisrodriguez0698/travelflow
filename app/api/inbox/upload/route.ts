import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { generatePresignedUploadUrl, hasPrivateBucket, PRIVATE_CHAT_DIR } from '@/lib/s3';
import { addTenantStorage, checkUploadAllowed } from '@/lib/storage-usage';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';

export const dynamic = 'force-dynamic';

// Tipos que WhatsApp, Messenger e Instagram aceptan
const TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'audio/mpeg',
  'audio/mp4',
  'audio/ogg',
  'audio/aac',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

const schema = z.object({
  fileName: z.string().trim().min(1).max(120),
  contentType: z.enum(TYPES),
  // Limites de Meta: 5 MB imagen, 16 MB audio/video, 100 MB documento. Aqui 16 MB para todo.
  size: z.number().int().min(1).max(16 * 1024 * 1024),
});

export async function POST(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`inbox-upload:${access.userId}`, 20, 60_000).allowed) {
      return NextResponse.json({ error: 'Espera un momento antes de subir más archivos' }, { status: 429 });
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Solo fotos (JPG/PNG), video MP4, audio MP3/OGG, PDF, Word o Excel de hasta 16 MB' }, { status: 400 });
    const { fileName, contentType, size } = parsed.data;
    if (contentType.startsWith('image/') && size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'Las fotos pueden pesar hasta 5 MB' }, { status: 400 });
    }
    const allowed = await checkUploadAllowed(access.tenantId, size);
    if (!allowed.ok) return NextResponse.json({ error: allowed.error }, { status: 413 });

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
    const dir = hasPrivateBucket() ? PRIVATE_CHAT_DIR : 'chat';
    const key = `tenants/${access.tenantId}/${dir}/inbox/${randomUUID()}-${safeName}`;
    const { uploadUrl } = await generatePresignedUploadUrl(fileName, contentType, key);
    await addTenantStorage(access.tenantId, size).catch(() => undefined);
    return NextResponse.json({ uploadUrl, key });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo preparar el archivo');
  }
}
