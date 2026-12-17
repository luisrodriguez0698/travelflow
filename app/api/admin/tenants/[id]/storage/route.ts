import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';
import { recomputeTenantStorage } from '@/lib/storage-usage';

export const dynamic = 'force-dynamic';

// Recalcular ahora el espacio que usa la agencia
export async function POST(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    await requirePlatformAdmin();
    const tenant = await prisma.tenant.findUnique({ where: { id: params.id }, select: { id: true } });
    if (!tenant) return NextResponse.json({ error: 'Agencia no encontrada' }, { status: 404 });
    const bytes = await recomputeTenantStorage(tenant.id);
    return NextResponse.json({ bytes });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo calcular el espacio');
  }
}
