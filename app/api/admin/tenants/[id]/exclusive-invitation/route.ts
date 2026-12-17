import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePlatformAdmin, platformErrorResponse, logPlatform } from '@/lib/platform';

export const dynamic = 'force-dynamic';

/** Activa o quita la invitacion "pase de abordar" (diseño exclusivo) a una agencia. */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    const body = await request.json().catch(() => null);
    if (typeof body?.enabled !== 'boolean') return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const result = await prisma.tenant.updateMany({ where: { id: params.id, isPlatform: false }, data: { exclusiveInvitation: body.enabled } });
    if (result.count === 0) return NextResponse.json({ error: 'Agencia no encontrada' }, { status: 404 });
    await logPlatform(admin.email, 'tenant.exclusive-invitation', params.id, { enabled: body.enabled });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo guardar');
  }
}
