import { NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { loadConversation } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { AiError, aiStatus, assertAiAvailable } from '@/lib/ai';
import { savedSummary, summarizeConversation } from '@/lib/pilo-summary';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Resumen guardado del chat (no gasta usos). null si aun no hay. */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('view');
    const conv = await loadConversation(params.id, access);
    if (!(await aiStatus(access.tenantId)).included) return NextResponse.json({ error: 'Pilo IA no viene en tu plan.' }, { status: 403 });
    return NextResponse.json({ saved: await savedSummary(conv.id) });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo cargar el resumen');
  }
}

/** Pilo hace (o actualiza) el resumen: gasta 1 uso. Lo ve todo el equipo. */
export async function POST(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('view');
    if (!rateLimit(`pilo-summary:${access.userId}`, 8, 60_000).allowed || !rateLimit(`pilo-suggest-t:${access.tenantId}`, 60, 60_000).allowed) {
      return NextResponse.json({ error: 'Vas muy rápido: espera unos segundos.' }, { status: 429 });
    }
    const conv = await loadConversation(params.id, access);
    const status = await assertAiAvailable(access.tenantId);
    const result = await summarizeConversation(conv, access);
    return NextResponse.json({ saved: result, status: { ...status, used: status.used + 1 } });
  } catch (error) {
    if (error instanceof AiError) return NextResponse.json({ error: error.message }, { status: error.status });
    return inboxErrorResponse(error, 'Pilo no pudo hacer el resumen');
  }
}
