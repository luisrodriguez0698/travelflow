import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';
import { getAnnouncement } from '@/lib/announcement';

export const dynamic = 'force-dynamic';

const schema = z.object({
  text: z.string().trim().max(280).nullable(),
  level: z.enum(['info', 'warning']),
  endsAt: z.string().datetime().nullable(),
});

// Publicar o quitar el aviso para todas las agencias
export async function PUT(request: NextRequest) {
  try {
    const admin = await requirePlatformAdmin();
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Revisa el texto (máximo 280 letras) y la fecha' }, { status: 400 });
    const text = parsed.data.text || null;
    const data = {
      announcementText: text,
      announcementLevel: parsed.data.level,
      announcementEndsAt: text && parsed.data.endsAt ? new Date(parsed.data.endsAt) : null,
      // Id nuevo: el aviso vuelve a salir aunque alguien haya cerrado el anterior
      announcementId: text ? randomBytes(6).toString('hex') : null,
    };
    await prisma.platformSetting.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data, select: { id: true } });
    await getAnnouncement(true);
    await logPlatform(admin.email, text ? 'announcement.publish' : 'announcement.clear', null, text ? { text, level: data.announcementLevel } : undefined);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo guardar el aviso');
  }
}
