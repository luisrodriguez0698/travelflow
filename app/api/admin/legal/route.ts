import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';

export const dynamic = 'force-dynamic';

const schema = z.object({
  termsText: z.string().max(60_000).nullable(),
  privacyText: z.string().max(60_000).nullable(),
});

// Guardar terminos y aviso de privacidad (vacio = vuelve al texto base)
export async function PUT(request: NextRequest) {
  try {
    const admin = await requirePlatformAdmin();
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'El texto es demasiado largo' }, { status: 400 });
    const data = { termsText: parsed.data.termsText?.trim() || null, privacyText: parsed.data.privacyText?.trim() || null };
    await prisma.platformSetting.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data, select: { id: true } });
    await logPlatform(admin.email, 'legal.update', null, { terms: Boolean(data.termsText), privacy: Boolean(data.privacyText) });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudieron guardar los textos');
  }
}
