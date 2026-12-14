import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { publishToTenant } from '@/lib/realtime';
import { InboxError } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { TAG_COLOR_KEYS } from '@/lib/inbox-shared';
import { listTags } from '@/lib/inbox-tags';

export const dynamic = 'force-dynamic';

const MAX_TAGS = 40;

export async function GET() {
  try {
    const access = await inboxAccess();
    return NextResponse.json({ tags: await listTags(access.tenantId) });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudieron cargar las etiquetas');
  }
}

const schema = z.object({
  name: z.string().trim().min(1, 'Escribe un nombre').max(24, 'Máximo 24 letras'),
  color: z.enum(TAG_COLOR_KEYS).default('violet'),
});

export async function POST(request: NextRequest) {
  try {
    const access = await inboxAccess('edit');
    if (!rateLimit(`inbox-tags:${access.userId}`, 30, 60_000).allowed) {
      return NextResponse.json({ error: 'Vas muy rápido: espera unos segundos.' }, { status: 429 });
    }
    const input = schema.parse(await request.json().catch(() => null));
    if ((await prisma.inboxTag.count({ where: { tenantId: access.tenantId } })) >= MAX_TAGS) {
      throw new InboxError(`Máximo ${MAX_TAGS} etiquetas por agencia.`);
    }
    try {
      const tag = await prisma.inboxTag.create({
        data: { tenantId: access.tenantId, name: input.name, color: input.color, createdBy: access.userId },
        select: { id: true, name: true, color: true },
      });
      publishToTenant(access.tenantId, 'inbox:tags', {});
      return NextResponse.json({ tag: { ...tag, count: 0 } }, { status: 201 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new InboxError('Ya existe una etiqueta con ese nombre.');
      throw e;
    }
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo crear la etiqueta');
  }
}
