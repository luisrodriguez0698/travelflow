import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { bookingDestination } from '@/lib/booking-destination';
import { bookingSupplierDebts } from '@/lib/supplier-allocation';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// Vistazo rapido de una venta (panel lateral desde Deudas, calendario, etc.).
// Lo puede abrir quien ve Ventas o Proveedores (Deudas ya muestra estas ventas).
export async function GET(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await requireAccess(['ventas', 'proveedores']);
    const { id } = params;

    // Quien solo ve sus propias ventas (ownDataOnly) tambien aqui
    const sale = await prisma.booking.findFirst({
      where: { id, ...access.bookingScope, type: 'SALE' },
      select: {
        id: true,
        status: true,
        saleDate: true,
        departureDate: true,
        returnDate: true,
        totalPrice: true,
        paymentType: true,
        downPayment: true,
        numAdults: true,
        numChildren: true,
        reservationNumber: true,
        createdBy: true,
        clientId: true,
        leadId: true,
        client: { select: { fullName: true, phone: true } },
        destination: { select: { name: true, season: { select: { name: true, color: true } } } },
        hotel: { select: { name: true } },
        items: {
          select: {
            type: true,
            flightDestination: true,
            direction: true,
            destination: { select: { name: true, season: { select: { name: true, color: true } } } },
            hotel: { select: { name: true, destination: { select: { name: true, season: { select: { name: true, color: true } } } } } },
          },
          orderBy: { sortOrder: 'asc' },
        },
        payments: { select: { amount: true, paidAmount: true, dueDate: true, status: true }, orderBy: { paymentNumber: 'asc' } },
      },
    });
    if (!sale) return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 });

    const [agent, suppliers] = await Promise.all([
      sale.createdBy
        ? prisma.user.findFirst({ where: { id: sale.createdBy, tenantId: access.tenantId }, select: { name: true, email: true } })
        : null,
      bookingSupplierDebts(sale.id, access.tenantId),
    ]);

    const isCash = sale.paymentType === 'CASH';
    const paid = isCash ? sale.totalPrice : sale.payments.reduce((s, p) => s + (p.paidAmount || 0), 0) + (sale.downPayment || 0);
    const now = Date.now();
    const pendingPlans = isCash ? [] : sale.payments.filter((p) => p.amount - (p.paidAmount || 0) > 0.01);
    const next = pendingPlans[0] ?? null;
    const overdue = pendingPlans.filter((p) => new Date(p.dueDate).getTime() < now).length;
    const hotelName = sale.hotel?.name ?? sale.items.find((i) => i.type === 'HOTEL' && i.hotel?.name)?.hotel?.name ?? null;

    return NextResponse.json({
      id: sale.id,
      folio: sale.id.slice(-8).toUpperCase(),
      status: sale.status,
      saleDate: sale.saleDate,
      departureDate: sale.departureDate,
      returnDate: sale.returnDate,
      reservationNumber: sale.reservationNumber,
      adults: sale.numAdults,
      children: sale.numChildren,
      client: sale.client ? { id: sale.clientId, name: sale.client.fullName, phone: sale.client.phone } : null,
      destination: bookingDestination(sale).name,
      hotel: hotelName,
      agent: agent ? agent.name || agent.email : null,
      leadId: sale.leadId,
      total: sale.totalPrice,
      paid: Math.min(paid, sale.totalPrice),
      balance: Math.max(0, sale.totalPrice - paid),
      nextPayment: next ? { dueDate: next.dueDate, amount: next.amount - (next.paidAmount || 0) } : null,
      overdue,
      suppliers,
      can: {
        openSale: access.can('ventas'),
        clientPayments: access.can('ventas', 'payments'),
        supplierPayments: access.can('proveedores', 'payments'),
        suppliers: access.can('proveedores'),
        clients: access.can('clientes'),
        leads: access.can('prospectos'),
      },
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error fetching sale peek:', error);
    return NextResponse.json({ error: 'Error al cargar la venta' }, { status: 500 });
  }
}
