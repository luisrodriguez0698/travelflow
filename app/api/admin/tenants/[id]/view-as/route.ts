import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePlatformAdmin, platformErrorResponse, logPlatform } from '@/lib/platform';
import { rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * Soporte entra a ver una agencia (solo lectura). Solo si la agencia dio permiso
 * vigente; queda en la bitacora de la plataforma y en la de la agencia. La sesion
 * se cambia despues desde el navegador con update({ viewAs }), que vuelve a validar todo.
 */
export async function POST(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    if (!rateLimit(`view-as:${admin.email}`, 20, 60 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Demasiados intentos. Espera un rato.' }, { status: 429 });
    }
    const [tenant, me] = await Promise.all([
      prisma.tenant.findFirst({ where: { id: params.id, isPlatform: false }, select: { id: true, name: true, supportAccessUntil: true } }),
      prisma.user.findFirst({ where: { email: { equals: admin.email, mode: 'insensitive' }, deletedAt: null }, select: { id: true, tenantId: true } }),
    ]);
    if (!tenant || !me) return NextResponse.json({ error: 'Agencia no encontrada' }, { status: 404 });
    if (tenant.id === me.tenantId) return NextResponse.json({ error: 'Esta es tu propia agencia.' }, { status: 400 });
    if (!tenant.supportAccessUntil || tenant.supportAccessUntil <= new Date()) {
      return NextResponse.json({ error: 'La agencia no ha dado permiso. Pídeles que lo activen en Configuración › Soporte de NIIX.' }, { status: 403 });
    }

    await prisma.auditLog.create({
      data: {
        tenantId: tenant.id,
        userId: me.id,
        userName: `Soporte NIIX (${admin.name})`,
        action: 'VIEW',
        entity: 'support_access',
        entityId: tenant.id,
        changes: { modo: 'solo lectura' },
      },
    });
    await logPlatform(admin.email, 'tenant.view-as', tenant.id, { name: tenant.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo entrar a ver la agencia');
  }
}
