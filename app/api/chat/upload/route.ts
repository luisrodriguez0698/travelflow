import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { chatErrorResponse, chatUser } from '@/lib/chat';
import { CHAT_FILE_TYPES } from '@/lib/chat-shared';
import { PRIVATE_CHAT_DIR, generatePresignedUploadUrl, hasPrivateBucket } from '@/lib/s3';
import { addTenantStorage, checkUploadAllowed } from '@/lib/storage-usage';

export const dynamic = 'force-dynamic';

const schema = z.object({
  fileName: z.string().trim().min(1).max(200),
  contentType: z.string().refine((t) => t in CHAT_FILE_TYPES),
  size: z.number().int().min(1),
});

/**
 * Permiso para subir un archivo del chat. Va a su propia carpeta con un nombre
 * aleatorio (nadie lo puede adivinar) y cuenta en el espacio del plan.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await chatUser();
    if (!rateLimit(`chat-upload:${user.id}`, 20, 60_000).allowed) {
      return NextResponse.json({ error: 'Espera un momento antes de subir más archivos' }, { status: 429 });
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Solo imágenes, PDF, Word, Excel o audio' }, { status: 400 });
    const { fileName, contentType, size } = parsed.data;

    const allowed = await checkUploadAllowed(user.tenantId, size);
    if (!allowed.ok) return NextResponse.json({ error: allowed.error }, { status: 413 });

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
    // Con bucket privado configurado, el archivo no tiene ninguna direccion publica
    const dir = hasPrivateBucket() ? PRIVATE_CHAT_DIR : 'chat';
    const key = `tenants/${user.tenantId}/${dir}/${randomUUID()}-${safeName}`;
    const { uploadUrl } = await generatePresignedUploadUrl(fileName, contentType, key);
    await addTenantStorage(user.tenantId, size).catch(() => undefined);
    return NextResponse.json({ uploadUrl, key });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat upload error:', error);
    return NextResponse.json({ error: 'No se pudo preparar el archivo' }, { status: 500 });
  }
}
