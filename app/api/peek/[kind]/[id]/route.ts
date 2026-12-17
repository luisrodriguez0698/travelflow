import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { bookingDestination } from '@/lib/booking-destination';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// Tarjeta de vista previa al pasar el mouse sobre un cliente, proveedor o
// cotizacion (las ventas usan /api/sales/[id]/peek). Cada tipo exige su permiso
// y respeta "solo lo mio".

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function GET(
  _request: NextRequest,
  props: { params: Promise<{ kind: string; id: string }> }
) {
  const params = await props.params;
  try {
    const { kind, id } = params;

    if (kind === 'client') {
      const access = await requireAccess('clientes');
      const client = await prisma.client.findFirst({
        where: { id, ...access.clientScope },
        select: { id: true, fullName: true, phone: true, email: true, birthDate: true },
      });
      if (!client) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

      // Sus ventas solo si puede ver ventas (y dentro de su alcance)
      let sales: { count: number; total: number; balance: number; nextTrip: { date: Date; destination: string | null } | null } | null = null;
      if (access.can('ventas')) {
        const rows = await prisma.booking.findMany({
          where: { ...access.bookingScope, clientId: client.id, type: 'SALE', status: { not: 'CANCELLED' } },
          select: {
            totalPrice: true,
            paymentType: true,
            downPayment: true,
            departureDate: true,
            payments: { select: { paidAmount: true } },
            destination: { select: { name: true } },
            items: { select: { type: true, flightDestination: true, direction: true, destination: { select: { name: true } }, hotel: { select: { destination: { select: { name: true } } } } } },
          },
        });
        const now = Date.now();
        const upcoming = rows
          .filter((r) => r.departureDate && r.departureDate.getTime() >= now - 24 * 3600 * 1000)
          .sort((a, b) => a.departureDate!.getTime() - b.departureDate!.getTime())[0];
        sales = {
          count: rows.length,
          total: round2(rows.reduce((s, r) => s + r.totalPrice, 0)),
          balance: round2(
            rows.reduce((s, r) => {
              const paid = r.paymentType === 'CASH' ? r.totalPrice : r.payments.reduce((x, p) => x + (p.paidAmount || 0), 0) + (r.downPayment || 0);
              return s + Math.max(0, r.totalPrice - paid);
            }, 0)
          ),
          nextTrip: upcoming ? { date: upcoming.departureDate!, destination: bookingDestination(upcoming).name } : null,
        };
      }
      return NextResponse.json({ kind, id: client.id, name: client.fullName, phone: client.phone, email: client.email, birthDate: client.birthDate, sales });
    }

    if (kind === 'supplier') {
      const access = await requireAccess('proveedores');
      const supplier = await prisma.supplier.findFirst({
        where: { id, tenantId: access.tenantId },
        select: { id: true, name: true, phone: true, email: true, serviceType: true },
      });
      if (!supplier) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

      // Misma regla que Deudas: costo por servicios del proveedor (o el de la venta, en ventas anteriores)
      const bookings = await prisma.booking.findMany({
        where: {
          ...access.bookingScope,
          type: 'SALE',
          status: { in: ['ACTIVE', 'COMPLETED'] },
          OR: [{ supplierId: id, netCost: { gt: 0 } }, { items: { some: { supplierId: id, cost: { gt: 0 } } } }],
        },
        select: {
          netCost: true,
          items: { where: { supplierId: id, cost: { gt: 0 } }, select: { cost: true } },
          supplierPayments: { where: { status: 'ACTIVE', supplierId: id }, select: { amount: true } },
        },
      });
      let pending = 0;
      let salesWithDebt = 0;
      for (const b of bookings) {
        const cost = b.items.length ? b.items.reduce((s, i) => s + i.cost, 0) : b.netCost;
        const left = cost - b.supplierPayments.reduce((s, p) => s + p.amount, 0);
        if (left > 0.01) {
          pending += left;
          salesWithDebt += 1;
        }
      }
      return NextResponse.json({ kind, ...supplier, pending: round2(pending), salesWithDebt, sales: bookings.length });
    }

    if (kind === 'quote') {
      const access = await requireAccess('cotizaciones');
      const quote = await prisma.booking.findFirst({
        where: { id, ...access.bookingScope, type: 'QUOTATION' },
        select: {
          id: true,
          totalPrice: true,
          expirationDate: true,
          departureDate: true,
          shareViews: true,
          quoteAcceptedAt: true,
          client: { select: { fullName: true } },
          destination: { select: { name: true } },
          items: { select: { type: true, flightDestination: true, direction: true, destination: { select: { name: true } }, hotel: { select: { destination: { select: { name: true } } } } } },
        },
      });
      if (!quote) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
      return NextResponse.json({
        kind,
        id: quote.id,
        folio: quote.id.slice(-8).toUpperCase(),
        client: quote.client?.fullName ?? null,
        destination: bookingDestination(quote).name,
        total: quote.totalPrice,
        expirationDate: quote.expirationDate,
        departureDate: quote.departureDate,
        views: quote.shareViews,
        acceptedAt: quote.quoteAcceptedAt,
      });
    }

    return NextResponse.json({ error: 'Tipo no válido' }, { status: 400 });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading peek:', error);
    return NextResponse.json({ error: 'Error al cargar' }, { status: 500 });
  }
}
