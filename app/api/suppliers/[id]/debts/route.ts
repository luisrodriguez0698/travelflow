import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { getSessionUser } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const access = await requireAccess('proveedores');
    const tenantId = access.tenantId;
    const { id: supplierId } = await params;

    const supplier = await prisma.supplier.findFirst({
      where: { id: supplierId, tenantId },
    });

    if (!supplier) {
      return NextResponse.json({ error: 'Proveedor no encontrado' }, { status: 404 });
    }

    // Fetch bookings from both sources: booking-level supplier and item-level supplier
    const bookings = await prisma.booking.findMany({
      where: {
        ...access.bookingScope,
        type: 'SALE',
        status: { in: ['ACTIVE', 'COMPLETED'] },
        OR: [
          { supplierId, netCost: { gt: 0 } },
          { items: { some: { supplierId, cost: { gt: 0 } } } },
        ],
      },
      include: {
        client: true,
        destination: { include: { season: true } },
        items: {
          where: { supplierId, cost: { gt: 0 } },
          select: { supplierId: true, cost: true, supplierDeadline: true, type: true, description: true },
        },
        supplierPayments: {
          where: { status: 'ACTIVE', supplierId },
          orderBy: { date: 'desc' },
          include: {
            bankAccount: {
              select: { id: true, bankName: true, referenceName: true },
            },
          },
        },
      },
      orderBy: { saleDate: 'desc' },
    });

    const now = new Date();

    // Deduplicate: a booking might match both conditions (has booking.supplierId AND items with supplierId)
    // Prefer item-level if items exist for this supplier
    const seen = new Set<string>();
    const sales = bookings
      .filter((b) => {
        if (seen.has(b.id)) return false;
        seen.add(b.id);
        return true;
      })
      .map((booking) => {
        const hasItemSuppliers = booking.items.length > 0;

        // Determine netCost and deadline for this supplier
        let netCost: number;
        let supplierDeadline: Date | null;

        if (hasItemSuppliers) {
          // Item-level: sum costs of items belonging to this supplier
          netCost = booking.items.reduce((sum, item) => sum + item.cost, 0);
          // Use earliest deadline from items
          const deadlines = booking.items.map((i) => i.supplierDeadline).filter(Boolean) as Date[];
          supplierDeadline = deadlines.length > 0 ? deadlines.sort((a, b) => a.getTime() - b.getTime())[0] : null;
        } else {
          // Booking-level
          netCost = booking.netCost;
          supplierDeadline = booking.supplierDeadline;
        }

        const totalPaid = booking.supplierPayments.reduce((sum, p) => sum + p.amount, 0);
        const remaining = Math.max(0, netCost - totalPaid);

        let trafficLight: 'gray' | 'green' | 'yellow' | 'red' = 'gray';
        if (remaining <= 0) {
          trafficLight = 'green';
        } else if (supplierDeadline) {
          const deadline = new Date(supplierDeadline);
          const daysRemaining = Math.ceil((deadline.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
          if (daysRemaining < 0) trafficLight = 'red';
          else if (daysRemaining <= 7) trafficLight = 'yellow';
          else trafficLight = 'green';
        }

        return {
          id: booking.id,
          saleDate: booking.saleDate,
          departureDate: booking.departureDate,
          returnDate: booking.returnDate,
          netCost,
          totalPrice: booking.totalPrice,
          totalPaid,
          remaining,
          supplierDeadline,
          trafficLight,
          status: booking.status,
          client: booking.client,
          destination: booking.destination,
          payments: booking.supplierPayments,
        };
      });

    const summary = sales.reduce(
      (acc, sale) => ({
        totalDebt: acc.totalDebt + sale.netCost,
        totalPaid: acc.totalPaid + sale.totalPaid,
        totalRemaining: acc.totalRemaining + sale.remaining,
      }),
      { totalDebt: 0, totalPaid: 0, totalRemaining: 0 }
    );

    return NextResponse.json({ supplier, sales, summary });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error fetching supplier debts:', error);
    return NextResponse.json({ error: 'Error al cargar las deudas' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const access = await requireAccess('proveedores', 'payments');
    const tenantId = access.tenantId;
    const { id: supplierId } = await params;
    const body = await request.json();
    const { bookingId, bankAccountId, notes, date } = body;
    let amount = body.amount;

    // Pagado en otra moneda: los pesos se calculan aqui (monto x tipo de cambio)
    let fx: { fxCurrency: string; fxAmount: number; fxRate: number } | null = null;
    if (body.fx != null) {
      const { currency, amount: fxAmount, rate } = body.fx ?? {};
      const okNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 1e9;
      if (!['USD', 'EUR'].includes(currency) || !okNum(fxAmount) || !okNum(rate) || rate > 1000) {
        return NextResponse.json({ error: 'Revisa el monto y el tipo de cambio' }, { status: 400 });
      }
      fx = { fxCurrency: currency, fxAmount: Math.round(fxAmount * 100) / 100, fxRate: rate };
      amount = Math.round(fxAmount * rate * 100) / 100;
    }
    if (typeof amount !== 'number' || !Number.isFinite(amount)) {
      return NextResponse.json({ error: 'Venta, cuenta bancaria y monto (> 0) son requeridos' }, { status: 400 });
    }

    if (!bookingId || !bankAccountId || !amount || amount <= 0) {
      return NextResponse.json(
        { error: 'Venta, cuenta bancaria y monto (> 0) son requeridos' },
        { status: 400 }
      );
    }

    // Accept bookings linked to supplier either at booking level OR via items
    const booking = await prisma.booking.findFirst({
      where: {
        id: bookingId,
        ...access.bookingScope,
        OR: [
          { supplierId },
          { items: { some: { supplierId, cost: { gt: 0 } } } },
        ],
      },
      include: {
        supplier: true,
        items: {
          where: { supplierId, cost: { gt: 0 } },
          select: { cost: true },
        },
      },
    });

    if (!booking) {
      return NextResponse.json(
        { error: 'Venta no encontrada o no vinculada a este proveedor' },
        { status: 404 }
      );
    }

    // Determine total debt: prefer item-level if items exist, otherwise booking-level
    const netCost = booking.items.length > 0
      ? booking.items.reduce((sum, i) => sum + i.cost, 0)
      : booking.netCost;

    const existingPayments = await prisma.supplierPayment.findMany({
      where: { bookingId, supplierId, status: 'ACTIVE' },
    });
    const totalPaid = existingPayments.reduce((sum, p) => sum + p.amount, 0);
    const remaining = netCost - totalPaid;

    if (amount > remaining + 0.01) {
      return NextResponse.json(
        { error: `El monto excede la deuda pendiente ($${remaining.toLocaleString('es-MX', { minimumFractionDigits: 2 })})` },
        { status: 400 }
      );
    }

    const bankAccount = await prisma.bankAccount.findFirst({
      where: { id: bankAccountId, ...access.bankScope, isActive: true },
    });

    if (!bankAccount) {
      return NextResponse.json({ error: 'Cuenta bancaria no encontrada' }, { status: 404 });
    }

    if (bankAccount.currentBalance < amount) {
      return NextResponse.json(
        { error: 'Saldo insuficiente en la cuenta bancaria' },
        { status: 400 }
      );
    }

    const sessionUser = await getSessionUser();
    const txDate = date ? new Date(date) : new Date();
    const supplierName = booking.supplier?.name || 'Proveedor';

    const supplierPayment = await prisma.$transaction(async (tx) => {
      const bankTx = await tx.bankTransaction.create({
        data: {
          tenantId,
          bankAccountId,
          type: 'EXPENSE',
          amount,
          description: `Pago a proveedor: ${supplierName}`,
          reference: [fx ? `${fx.fxCurrency} ${fx.fxAmount} x ${fx.fxRate}` : null, notes || null].filter(Boolean).join(' · ') || null,
          bookingId,
          date: txDate,
        },
      });

      const sp = await tx.supplierPayment.create({
        data: {
          tenantId,
          bookingId,
          supplierId,
          bankAccountId,
          bankTransactionId: bankTx.id,
          amount,
          notes: notes || null,
          date: txDate,
          createdBy: sessionUser?.id || null,
          ...(fx ?? {}),
        },
      });

      await tx.bankAccount.update({
        where: { id: bankAccountId },
        data: { currentBalance: { decrement: amount } },
      });

      return sp;
    });

    if (sessionUser) {
      await logAudit({
        tenantId,
        userId: sessionUser.id,
        userName: sessionUser.name,
        action: 'CREATE',
        entity: 'supplier_payments',
        entityId: supplierPayment.id,
        changes: { supplierId, bookingId, amount, bankAccountId },
      });
    }

    return NextResponse.json(supplierPayment, { status: 201 });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error creating supplier payment:', error);
    return NextResponse.json({ error: 'Error al registrar el pago' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const access = await requireAccess('proveedores', 'payments');
    const tenantId = access.tenantId;
    const { searchParams } = new URL(request.url);
    const paymentId = searchParams.get('paymentId');

    if (!paymentId) {
      return NextResponse.json({ error: 'ID de pago requerido' }, { status: 400 });
    }

    const payment = await prisma.supplierPayment.findFirst({
      // Mismo alcance que al pagar: quien solo ve "lo suyo" no puede anular pagos de ventas ajenas
      where: { id: paymentId, tenantId, supplierId: params.id, booking: access.bookingScope },
    });

    if (!payment) {
      return NextResponse.json({ error: 'Pago no encontrado' }, { status: 404 });
    }

    if (payment.status === 'CANCELLED') {
      return NextResponse.json({ error: 'Este pago ya está cancelado' }, { status: 400 });
    }

    const operations: any[] = [
      prisma.supplierPayment.update({
        where: { id: paymentId },
        data: { status: 'CANCELLED' },
      }),
      prisma.bankAccount.update({
        where: { id: payment.bankAccountId },
        data: { currentBalance: { increment: payment.amount } },
      }),
    ];

    if (payment.bankTransactionId) {
      operations.push(
        prisma.bankTransaction.update({
          where: { id: payment.bankTransactionId },
          data: { status: 'CANCELLED' },
        })
      );
    }

    await prisma.$transaction(operations);

    const sessionUser = await getSessionUser();
    if (sessionUser) {
      await logAudit({
        tenantId,
        userId: sessionUser.id,
        userName: sessionUser.name,
        action: 'DELETE',
        entity: 'supplier_payments',
        entityId: paymentId,
        changes: { status: 'CANCELLED', amount: payment.amount },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error cancelling supplier payment:', error);
    return NextResponse.json({ error: 'Error al cancelar el pago' }, { status: 500 });
  }
}
