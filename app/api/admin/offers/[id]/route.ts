import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logPlatform, platformErrorResponse, requirePlatformAdmin } from '@/lib/platform';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({ disabled: z.boolean() });

// Desactivar / reactivar un enlace
export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
    const found = await prisma.signupOffer.findUnique({ where: { id: params.id }, select: { id: true, label: true } });
    if (!found) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

    const offer = await prisma.signupOffer.update({
      where: { id: found.id },
      data: { disabledAt: parsed.data.disabled ? new Date() : null },
    });
    await logPlatform(admin.email, parsed.data.disabled ? 'offer.disable' : 'offer.enable', null, { offerId: offer.id, label: found.label });
    return NextResponse.json({ offer });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo actualizar el enlace');
  }
}

export async function DELETE(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const admin = await requirePlatformAdmin();
    const found = await prisma.signupOffer.findUnique({ where: { id: params.id }, select: { id: true, label: true } });
    if (!found) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
    await prisma.signupOffer.delete({ where: { id: found.id } });
    await logPlatform(admin.email, 'offer.delete', null, { offerId: found.id, label: found.label });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudo eliminar el enlace');
  }
}
