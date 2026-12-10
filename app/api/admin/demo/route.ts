import { NextResponse } from 'next/server';
import { prismaBase } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';
import { rateLimit } from '@/lib/rate-limit';
import { resetDemoTenant } from '@/lib/demo-seed';

export const dynamic = 'force-dynamic';

// Crear o reiniciar la agencia de demostracion (datos ficticios, solo lectura)
export async function POST() {
  try {
    const admin = await requirePlatformAdmin();
    if (!rateLimit(`demo-reset:${admin.email}`, 5, 10 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Espera unos minutos.' }, { status: 429 });
    }
    await resetDemoTenant();
    await logPlatform(admin.email, 'demo.reset', null);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo crear la demostración');
  }
}

// Quitar la demo (el boton "Ver demo" deja de salir)
export async function DELETE() {
  try {
    const admin = await requirePlatformAdmin();
    const old = await prismaBase.tenant.findMany({ where: { isDemo: true }, select: { id: true } });
    for (const t of old) {
      await prismaBase.$transaction([
        prismaBase.supplierPayment.deleteMany({ where: { tenantId: t.id } }),
        prismaBase.booking.deleteMany({ where: { tenantId: t.id } }),
        prismaBase.tenant.delete({ where: { id: t.id } }),
      ]);
    }
    await logPlatform(admin.email, 'demo.delete', null);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo quitar la demostración');
  }
}
