import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePlatformAdmin, platformErrorResponse, logPlatform } from '@/lib/platform';
import { forgetInboxEnabled } from '@/lib/inbox';
import { publishToTenant } from '@/lib/realtime';

export const dynamic = 'force-dynamic';

/** Activa o quita la Bandeja (piloto) para una agencia, aunque no este abierta para todas. */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    const body = await request.json().catch(() => null);
    if (typeof body?.enabled !== 'boolean') return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const result = await prisma.tenant.updateMany({ where: { id: params.id }, data: { inboxPilot: body.enabled } });
    if (result.count === 0) return NextResponse.json({ error: 'Agencia no encontrada' }, { status: 404 });
    forgetInboxEnabled(params.id);
    // Sus pantallas abiertas vuelven a preguntar (el menu muestra u oculta la Bandeja sin recargar)
    publishToTenant(params.id, 'inbox:update', {});
    await logPlatform(admin.email, 'tenant.inbox-pilot', params.id, { enabled: body.enabled });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo guardar');
  }
}
