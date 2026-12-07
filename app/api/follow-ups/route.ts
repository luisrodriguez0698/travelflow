import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { recordFollowUp } from '@/lib/follow-ups';
import { TEMPLATE_KEYS, type TemplateKey } from '@/lib/message-templates';

export const dynamic = 'force-dynamic';

const schema = z.object({
  key: z.enum(TEMPLATE_KEYS as [TemplateKey, ...TemplateKey[]]),
  refId: z.string().min(1).max(40),
});

/** Se presiono el boton de WhatsApp de un seguimiento: se registra. */
export async function POST(request: NextRequest) {
  try {
    const access = await requireAccess(['prospectos', 'cotizaciones', 'ventas']);
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
    const ok = await recordFollowUp(access, parsed.data.key, parsed.data.refId);
    if (!ok) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error saving follow-up:', error);
    return NextResponse.json({ error: 'No se pudo registrar' }, { status: 500 });
  }
}
