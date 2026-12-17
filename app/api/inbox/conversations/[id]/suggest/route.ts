import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { loadConversation } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { AiError, assertAiAvailable } from '@/lib/ai';
import { suggestReply } from '@/lib/pilo-inbox';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const schema = z.object({ draft: z.string().max(4000).optional() });

/** Pilo IA sugiere la respuesta (o mejora el borrador). No envia nada: lo revisa el agente. */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`pilo-suggest:${access.userId}`, 12, 60_000).allowed || !rateLimit(`pilo-suggest-t:${access.tenantId}`, 60, 60_000).allowed) {
      return NextResponse.json({ error: 'Vas muy rápido: espera unos segundos.' }, { status: 429 });
    }
    const input = schema.parse(await request.json().catch(() => ({})));
    const conv = await loadConversation(params.id, access);
    const status = await assertAiAvailable(access.tenantId);
    const text = await suggestReply(conv, access, input.draft);
    return NextResponse.json({ text, status: { ...status, used: status.used + 1 } });
  } catch (error) {
    if (error instanceof AiError) return NextResponse.json({ error: error.message }, { status: error.status });
    return inboxErrorResponse(error, 'Pilo no pudo sugerir una respuesta');
  }
}
