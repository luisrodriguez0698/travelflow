import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { bookingSupplierDebts } from '@/lib/supplier-allocation';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// Pestaña "Proveedores" del detalle de venta: lo que se le debe a cada
// proveedor por ESTA venta y los pagos que ya se le hicieron (desde un cobro o
// desde Deudas). Pagar y anular usan /api/suppliers/[id]/debts, como en Deudas.
export async function GET(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await requireAccess(['ventas', 'proveedores']);
    const { id } = params;

    const sale = await prisma.booking.findFirst({
      where: { id, ...access.bookingScope, type: 'SALE' },
      select: { id: true, supplierDeadline: true },
    });
    if (!sale) return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 });

    const [debts, payments] = await Promise.all([
      bookingSupplierDebts(sale.id, access.tenantId),
      prisma.supplierPayment.findMany({
        where: { bookingId: sale.id, tenantId: access.tenantId, status: 'ACTIVE' },
        select: {
          id: true,
          supplierId: true,
          amount: true,
          date: true,
          notes: true,
          fxCurrency: true,
          fxAmount: true,
          fxRate: true,
          bankAccount: { select: { bankName: true, referenceName: true } },
        },
        orderBy: { date: 'desc' },
      }),
    ]);

    return NextResponse.json({
      deadline: sale.supplierDeadline,
      suppliers: debts.map((d) => ({
        ...d,
        payments: payments
          .filter((p) => p.supplierId === d.supplierId)
          .map((p) => ({
            id: p.id,
            amount: p.amount,
            date: p.date,
            notes: p.notes,
            fxCurrency: p.fxCurrency,
            fxAmount: p.fxAmount,
            fxRate: p.fxRate,
            account: p.bankAccount ? `${p.bankAccount.referenceName} · ${p.bankAccount.bankName}` : null,
          })),
      })),
      can: { pay: access.can('proveedores', 'payments'), debts: access.can('proveedores') },
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading sale suppliers:', error);
    return NextResponse.json({ error: 'Error al cargar proveedores' }, { status: 500 });
  }
}
