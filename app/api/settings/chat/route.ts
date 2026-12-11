import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { TEAM_RETENTION_OPTIONS } from '@/lib/chat-shared';

export const dynamic = 'force-dynamic';

const schema = z.object({ retentionDays: z.number().int().refine((d) => (TEAM_RETENTION_OPTIONS as readonly number[]).includes(d)) });

/** Cuantos dias se guardan los mensajes del chat del equipo (7, 30 o 90). */
export async function PUT(request: NextRequest) {
  try {
    const access = await requireAccess('configuracion', 'edit');
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Elige 7, 30 o 90 días' }, { status: 400 });
    await prisma.tenant.update({ where: { id: access.tenantId }, data: { chatRetentionDays: parsed.data.retentionDays } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Chat settings error:', error);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}
