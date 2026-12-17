import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prisma } from '@/lib/prisma';
import { leadScope } from '@/lib/leads';

export const dynamic = 'force-dynamic';

/**
 * Cliente del prospecto (para cotizarle o venderle): si ya tiene uno, ese; si no,
 * busca un cliente con el mismo telefono y, si no existe, lo crea.
 */
export async function POST(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await requireAccess('prospectos');
    const lead = await prisma.lead.findFirst({
      where: { id: params.id, ...leadScope(access) },
      select: { id: true, fullName: true, phone: true, email: true, clientId: true },
    });
    if (!lead) return NextResponse.json({ error: 'Prospecto no encontrado' }, { status: 404 });

    // Ya ligado (y visible para la persona)
    if (lead.clientId) {
      const existing = await prisma.client.findFirst({ where: { id: lead.clientId, ...access.clientScope }, select: { id: true } });
      if (existing) return NextResponse.json({ clientId: existing.id, created: false });
    }

    // Mismo telefono (ultimos 10 digitos) entre los clientes que puede ver
    const digits = (lead.phone ?? '').replace(/\D/g, '').slice(-10);
    if (digits.length >= 8) {
      const match = await prisma.client.findFirst({
        where: { ...access.clientScope, phone: { endsWith: digits } },
        select: { id: true },
        orderBy: { createdAt: 'desc' },
      });
      if (match) {
        await prisma.lead.update({ where: { id: lead.id }, data: { clientId: match.id } });
        return NextResponse.json({ clientId: match.id, created: false });
      }
    }

    if (!access.can('clientes', 'create')) {
      return NextResponse.json({ error: 'Este prospecto aún no es cliente y no tienes permiso para crear clientes' }, { status: 403 });
    }
    const client = await prisma.client.create({
      data: { tenantId: access.tenantId, fullName: lead.fullName, phone: lead.phone, email: lead.email, createdBy: access.userId },
      select: { id: true },
    });
    await prisma.lead.update({ where: { id: lead.id }, data: { clientId: client.id } });
    return NextResponse.json({ clientId: client.id, created: true }, { status: 201 });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error linking lead client:', error);
    return NextResponse.json({ error: 'No se pudo preparar el cliente' }, { status: 500 });
  }
}
