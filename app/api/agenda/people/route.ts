import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAccess } from '@/lib/access';
import { agendaUser } from '@/lib/agenda-server';

export const dynamic = 'force-dynamic';

// Para el formulario de evento: equipo (invitados), proveedores y clientes (?q= busca clientes)
export async function GET(request: NextRequest) {
  try {
    const user = await agendaUser();
    if (!user) return NextResponse.json({ error: 'Tu sesión terminó.' }, { status: 401 });
    const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 60);

    if (q) {
      const access = await getAccess('clientes');
      if (!access) return NextResponse.json({ clients: [] });
      const clients = await prisma.client.findMany({
        where: {
          ...access.clientScope,
          OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }, { email: { contains: q, mode: 'insensitive' } }],
        },
        select: { id: true, fullName: true, phone: true },
        orderBy: { fullName: 'asc' },
        take: 8,
      });
      return NextResponse.json({ clients });
    }

    const [team, suppliersAccess] = await Promise.all([
      prisma.user.findMany({
        where: { tenantId: user.tenantId, deletedAt: null, isActive: true },
        select: { id: true, name: true, email: true, avatar: true, jobTitle: true },
        orderBy: { name: 'asc' },
      }),
      getAccess('proveedores'),
    ]);
    const suppliers = suppliersAccess
      ? await prisma.supplier.findMany({ where: { tenantId: user.tenantId }, select: { id: true, name: true, phone: true }, orderBy: { name: 'asc' }, take: 500 })
      : [];
    return NextResponse.json({
      team: team.map((u) => ({ id: u.id, name: u.name || u.email, avatar: u.avatar, jobTitle: u.jobTitle })),
      suppliers,
      canClients: !!(await getAccess('clientes')),
    });
  } catch (error) {
    console.error('Agenda people error:', error);
    return NextResponse.json({ error: 'No se pudo cargar' }, { status: 500 });
  }
}
