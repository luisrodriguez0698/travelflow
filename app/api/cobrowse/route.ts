import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { agencyMoved, endCobrowse, supportAllowed, supportMoved } from '@/lib/cobrowse';

export const dynamic = 'force-dynamic';

// Mismo limite que el modo "ver como la agencia" (lib/auth-options)
const VIEW_AS_MAX_MS = 2 * 60 * 60 * 1000;

const schema = z.object({
  path: z.string().max(300).regex(/^\/[^\s]*$/),
  x: z.number().min(0).max(1).nullable(),
  y: z.number().min(-100_000).max(1_000_000).nullable(),
  click: z.boolean().optional(),
  leave: z.boolean().optional(),
});

/**
 * Posicion del cursor en la vista compartida con soporte. Se llama muy seguido,
 * por eso lee el token directo (sin consultar la base de datos). El permiso de
 * soporte ya lo valida el login en cada carga de pagina; aqui se revisa que la
 * visita siga dentro de su tiempo.
 */
export async function POST(request: NextRequest) {
  const token = await getToken({ req: request });
  const id = token?.id as string | undefined;
  const tenantId = token?.tenantId as string | undefined;
  if (!id || !tenantId) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!rateLimit(`cobrowse:${id}`, 25, 1000).allowed) return NextResponse.json({ ok: false }, { status: 429 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
  const pos = parsed.data;

  if (token?.viewAs) {
    const since = (token.viewAsSince as number | undefined) ?? 0;
    if (token.platformAdmin !== true || token.viewAs !== tenantId || Date.now() - since > VIEW_AS_MAX_MS) {
      return NextResponse.json({ error: 'La visita de soporte terminó' }, { status: 403 });
    }
    // La agencia pudo quitar el permiso hace un momento
    if (!(await supportAllowed(tenantId))) {
      endCobrowse(tenantId);
      return NextResponse.json({ error: 'La agencia quitó el permiso de soporte' }, { status: 403 });
    }
    const first = String(token.name ?? '').split(' ')[0];
    supportMoved(tenantId, { id, name: first ? `Soporte NIIX · ${first}` : 'Soporte NIIX' }, pos);
    return NextResponse.json({ ok: true });
  }

  const support = agencyMoved(tenantId, { id, name: String(token?.name ?? 'Agencia') }, { path: pos.path, x: pos.x, y: pos.y, click: pos.click });
  return NextResponse.json({ active: !!support, support: support ? { id: support.userId, name: support.name, path: support.path } : null });
}
