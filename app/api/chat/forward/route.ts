import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { ChatError, chatErrorResponse, chatUser, findOrCreate, loadConversation, postMessage, type ChatTarget } from '@/lib/chat';
import { CHAT_FILE_TYPES, CHAT_FORWARDED_PATH, CHAT_MAX_FORWARD, type ChatMessageDTO } from '@/lib/chat-shared';
import { PRIVATE_CHAT_DIR, copyFile, hasPrivateBucket } from '@/lib/s3';
import { addTenantStorage, checkUploadAllowed } from '@/lib/storage-usage';

export const dynamic = 'force-dynamic';

const target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('TEAM') }),
  z.object({ kind: z.literal('DIRECT'), userId: z.string().max(40) }),
]);

const schema = z.object({
  messageId: z.string().max(40),
  targets: z.array(target).min(1).max(CHAT_MAX_FORWARD),
});

/**
 * Reenviar un mensaje a otras conversaciones del equipo. Solo se puede reenviar
 * lo que uno puede ver; el archivo se copia (cada mensaje tiene el suyo, asi
 * borrar uno no deja al otro sin archivo).
 */
export async function POST(request: NextRequest) {
  try {
    const user = await chatUser();
    if (!rateLimit(`chat-forward:${user.id}`, 10, 60_000).allowed) {
      return NextResponse.json({ error: 'Espera un momento antes de reenviar más' }, { status: 429 });
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const { messageId, targets } = parsed.data;

    const src = await prisma.chatMessage.findUnique({
      where: { id: messageId },
      select: { body: true, fileKey: true, fileName: true, fileType: true, fileSize: true, deletedAt: true, conversation: { select: { id: true, tenantId: true } } },
    });
    if (!src || src.deletedAt || src.conversation.tenantId !== user.tenantId) throw new ChatError(404, 'Mensaje no encontrado');
    // Debe poder ver la conversacion de donde viene
    await loadConversation(src.conversation.id, user);

    const hasFile = !!(src.fileKey && src.fileName && src.fileType && CHAT_FILE_TYPES[src.fileType]);
    if (!src.body && !hasFile) throw new ChatError(400, 'Ese mensaje no se puede reenviar');
    if (hasFile && /^https?:\/\//.test(src.fileKey!)) throw new ChatError(400, 'Ese archivo es muy antiguo para reenviarse');

    const sent: { conversationId: string; message: ChatMessageDTO }[] = [];
    const seen = new Set<string>();
    for (const t of targets) {
      const key = t.kind === 'TEAM' ? 'team' : t.userId;
      if (seen.has(key)) continue;
      seen.add(key);
      const conv = await findOrCreate(t as ChatTarget, user);
      let file: { key: string; name: string; type: string; size: number } | null = null;
      if (hasFile) {
        const size = src.fileSize ?? 0;
        const allowed = await checkUploadAllowed(user.tenantId, size);
        if (!allowed.ok) return NextResponse.json({ error: allowed.error, sent }, { status: 413 });
        const dir = hasPrivateBucket() ? PRIVATE_CHAT_DIR : 'chat';
        const safeName = src.fileName!.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
        const newKey = `tenants/${user.tenantId}/${dir}/${randomUUID()}-${safeName}`;
        await copyFile(src.fileKey!, newKey);
        await addTenantStorage(user.tenantId, size).catch(() => undefined);
        file = { key: newKey, name: src.fileName!, type: src.fileType!, size };
      }
      const message = await postMessage(conv, user, { body: src.body, path: CHAT_FORWARDED_PATH, file });
      sent.push({ conversationId: conv.id, message });
    }
    return NextResponse.json({ sent });
  } catch (error) {
    const chatError = chatErrorResponse(error);
    if (chatError) return chatError;
    console.error('Chat forward error:', error);
    return NextResponse.json({ error: 'No se pudo reenviar' }, { status: 500 });
  }
}
