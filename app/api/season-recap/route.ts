import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// Resumen del año para la postal de fin de año de Pilo: cuantos viajes,
// clientes y destinos tuvo la agencia (o solo lo del usuario si ve "solo lo mio").
// Sin montos: la postal se puede compartir en redes.

/** 1 de enero 00:00 en hora del centro de México (UTC-6, sin horario de verano). */
const mxYearStart = (year: number) => new Date(Date.UTC(year, 0, 1, 6, 0, 0));

export async function GET(req: NextRequest) {
  try {
    const access = await requireAccess('dashboard');
    const year = Number(req.nextUrl.searchParams.get('year'));
    const thisYear = new Date().getUTCFullYear();
    if (!Number.isInteger(year) || year < 2020 || year > thisYear + 1) {
      return NextResponse.json({ error: 'Año no válido' }, { status: 400 });
    }

    const where = {
      ...access.bookingScope,
      type: 'SALE',
      status: { not: 'CANCELLED' },
      saleDate: { gte: mxYearStart(year), lt: mxYearStart(year + 1) },
    };

    const [trips, clients, destinations] = await Promise.all([
      prisma.booking.count({ where }),
      prisma.booking.groupBy({ by: ['clientId'], where }),
      prisma.booking.groupBy({
        by: ['destinationId'],
        where: { ...where, destinationId: { not: null } },
        _count: { _all: true },
        orderBy: { _count: { destinationId: 'desc' } },
      }),
    ]);

    const topId = destinations[0]?.destinationId;
    const top = topId ? await prisma.destination.findFirst({ where: { id: topId, tenantId: access.tenantId }, select: { name: true } }) : null;

    return NextResponse.json({
      year,
      trips,
      clients: clients.length,
      destinations: destinations.length,
      topDestination: top?.name ?? null,
    });
  } catch (error) {
    const denied = accessErrorResponse(error);
    if (denied) return denied;
    console.error('Error season recap:', error);
    return NextResponse.json({ error: 'No se pudo calcular el resumen' }, { status: 500 });
  }
}
