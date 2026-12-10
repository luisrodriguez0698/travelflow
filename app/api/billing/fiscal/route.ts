import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/get-tenant';
import { can } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { fiscalProfileSchema } from '@/lib/sat';

export const dynamic = 'force-dynamic';

const select = { rfc: true, legalName: true, taxRegime: true, zipCode: true, cfdiUse: true, email: true, updatedAt: true } as const;

// Datos para facturar a la agencia (los ve y edita quien administra la agencia)
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó. Vuelve a iniciar sesión.' }, { status: 401 });
    if (!can(user.permissions, 'configuracion')) return NextResponse.json({ error: 'Sin acceso' }, { status: 403 });
    const profile = await prisma.fiscalProfile.findUnique({ where: { tenantId: user.tenantId }, select });
    return NextResponse.json({ profile });
  } catch (error) {
    console.error('Fiscal profile GET error:', error);
    return NextResponse.json({ error: 'No se pudieron cargar tus datos fiscales' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó. Vuelve a iniciar sesión.' }, { status: 401 });
    if (!can(user.permissions, 'configuracion', 'edit')) return NextResponse.json({ error: 'Solo el administrador de la agencia puede cambiar esto' }, { status: 403 });
    const parsed = fiscalProfileSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    const profile = await prisma.fiscalProfile.upsert({
      where: { tenantId: user.tenantId },
      create: { tenantId: user.tenantId, ...parsed.data },
      update: parsed.data,
      select,
    });
    return NextResponse.json({ profile });
  } catch (error) {
    console.error('Fiscal profile PUT error:', error);
    return NextResponse.json({ error: 'No se pudieron guardar tus datos fiscales' }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó. Vuelve a iniciar sesión.' }, { status: 401 });
    if (!can(user.permissions, 'configuracion', 'edit')) return NextResponse.json({ error: 'Solo el administrador de la agencia puede cambiar esto' }, { status: 403 });
    await prisma.fiscalProfile.deleteMany({ where: { tenantId: user.tenantId } });
    return NextResponse.json({ profile: null });
  } catch (error) {
    console.error('Fiscal profile DELETE error:', error);
    return NextResponse.json({ error: 'No se pudieron borrar tus datos fiscales' }, { status: 500 });
  }
}
