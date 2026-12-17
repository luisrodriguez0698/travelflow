import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { loadConversation, reactTo } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';

export const dynamic = 'force-dynamic';

// Un emoji (o null para quitar la reaccion)
const schema = z.object({
  messageId: z.string().min(1).max(40),
  emoji: z
    .string()
    .max(16)
    .regex(/^\p{Extended_Pictographic}/u, 'Reacción no válida')
    .nullable(),
});

export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`inbox-react:${access.userId}`, 60, 60_000).allowed) {
      return NextResponse.json({ error: 'Vas muy rápido: espera unos segundos.' }, { status: 429 });
    }
    const conv = await loadConversation(params.id, access);
    const input = schema.parse(await request.json().catch(() => null));
    return NextResponse.json(await reactTo(conv.id, input.messageId, input.emoji));
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo enviar la reacción');
  }
}
