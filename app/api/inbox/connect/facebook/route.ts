import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/rate-limit';
import { exchangeCode, listPages, longLivedUserToken } from '@/lib/meta';
import { canManageShared, InboxError } from '@/lib/inbox';
import { seal } from '@/lib/inbox-connect';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';

export const dynamic = 'force-dynamic';

const schema = z.object({ code: z.string().trim().min(10).max(2000) });

// Paso 1 de Facebook/Instagram: cambia el code por el token y devuelve las
// paginas que administra (sin tokens). Los tokens viajan sellados y cifrados.
export async function POST(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    if (!canManageShared(access)) throw new InboxError('Solo quien administra la agencia puede conectar Facebook o Instagram.', 403);
    if (!rateLimit(`inbox-connect:${access.userId}`, 10, 10 * 60_000).allowed) {
      return NextResponse.json({ error: 'Demasiados intentos. Espera unos minutos.' }, { status: 429 });
    }
    const { code } = schema.parse(await request.json().catch(() => null));
    const userToken = await longLivedUserToken(await exchangeCode(code));
    const pages = await listPages(userToken);
    if (pages.length === 0) {
      throw new InboxError('No encontramos páginas de Facebook. Necesitas ser administrador de una página (los perfiles personales no sirven) y marcarla al dar permisos.');
    }
    const blob = seal({
      tenantId: access.tenantId,
      userId: access.userId,
      exp: Date.now() + 15 * 60_000,
      pages: pages.map((p) => ({ id: p.id, name: p.name, token: p.accessToken, instagram: p.instagram })),
    });
    return NextResponse.json({
      blob,
      pages: pages.map((p) => ({ id: p.id, name: p.name, instagram: p.instagram })),
    });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo conectar con Facebook');
  }
}
