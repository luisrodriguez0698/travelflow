import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/get-tenant';
import { rateLimit } from '@/lib/rate-limit';
import { AiError } from '@/lib/ai';
import { askPiloHelp, helpAvailable, helpRemaining } from '@/lib/pilo-help';

export const dynamic = 'force-dynamic';

const schema = z.object({
  question: z.string().trim().min(1).max(600),
  /** Pantalla donde esta la persona (solo rutas internas) */
  path: z.string().max(200).regex(/^\/[^\s]*$/).optional(),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(1500) }))
    .max(6)
    .optional(),
});

// Cuantas preguntas le quedan hoy (y si la ayuda con IA esta disponible)
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
  if (!helpAvailable()) return NextResponse.json({ available: false, remaining: 0 });
  return NextResponse.json({ available: true, remaining: await helpRemaining(user.tenantId, user.id) });
}

// Pilo Ayuda: dudas de como usar el sistema. La paga la plataforma (no cuenta para Pilo IA de la agencia).
export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó. Vuelve a iniciar sesión.' }, { status: 401 });
    // Freno de rafagas (el limite diario lo cuida askPiloHelp)
    if (!rateLimit(`help-ask:${user.id}`, 8, 60 * 1000).allowed) return NextResponse.json({ error: 'Vas muy rápido 🙂 Espera unos segundos.' }, { status: 429 });
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Escribe tu pregunta (máx. 600 letras).' }, { status: 400 });

    const answer = await askPiloHelp({ tenantId: user.tenantId, userId: user.id, ...parsed.data });
    const remaining = await helpRemaining(user.tenantId, user.id);
    return NextResponse.json({ ...answer, remaining });
  } catch (error) {
    if (error instanceof AiError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Help ask error:', error);
    return NextResponse.json({ error: 'Pilo tuvo un problema. Intenta de nuevo.' }, { status: 500 });
  }
}
