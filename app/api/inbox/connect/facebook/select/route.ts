import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { canManageShared, InboxError } from '@/lib/inbox';
import { saveConnection, unseal } from '@/lib/inbox-connect';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';

export const dynamic = 'force-dynamic';

const schema = z.object({
  blob: z.string().min(20).max(50_000),
  pageId: z.string().trim().regex(/^\d{5,25}$/),
  messenger: z.boolean(),
  instagram: z.boolean(),
});

// Paso 2: guarda Messenger y/o Instagram de la pagina elegida.
export async function POST(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    if (!canManageShared(access)) throw new InboxError('Solo quien administra la agencia puede conectar Facebook o Instagram.', 403);
    const input = schema.parse(await request.json().catch(() => null));
    if (!input.messenger && !input.instagram) throw new InboxError('Elige Messenger, Instagram o ambos.');

    const page = unseal(input.blob, access).pages.find((p) => p.id === input.pageId);
    if (!page) throw new InboxError('Esa página no está en tu sesión de Facebook.');
    if (input.instagram && !page.instagram) {
      throw new InboxError('Esa página no tiene una cuenta profesional de Instagram ligada. Lígala desde la configuración de Instagram o de la página.');
    }

    const connected: string[] = [];
    if (input.messenger) {
      await saveConnection(access, { channel: 'MESSENGER', externalId: page.id, token: page.token });
      connected.push('Messenger');
    }
    if (input.instagram && page.instagram) {
      await saveConnection(access, { channel: 'INSTAGRAM', externalId: page.instagram.id, parentId: page.id, token: page.token });
      connected.push('Instagram');
    }
    return NextResponse.json({ ok: true, connected });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo conectar la página');
  }
}
