import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { getSessionUser } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { CASH_KIND, availableCash, canUseAccount } from '@/lib/cash-shared';
import { parsePaymentSplits, type PaymentSplit } from '@/lib/payment-splits';

/** Otro movimiento gasto el saldo entre la revision y el cobro. */
class BalanceRaceError extends Error {
  constructor(public account: string) {
    super('balance changed');
  }
}

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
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
  { params }: { params: Promise<{ id: string }> }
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
    // Pago repartido entre varias cuentas (solo en pesos)
    let lines: PaymentSplit[] | null = null;
    if (body.splits != null) {
      if (fx) return NextResponse.json({ error: 'Un pago en otra moneda sale de una sola cuenta' }, { status: 400 });
      const parsed = parsePaymentSplits(body.splits);
      if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
      lines = parsed.splits;
      amount = parsed.total;
    }

    if (typeof amount !== 'number' || !Number.isFinite(amount)) {
      return NextResponse.json({ error: 'Venta, cuenta bancaria y monto (> 0) son requeridos' }, { status: 400 });
    }
    if (!lines) lines = [{ bankAccountId, amount }];

    if (!bookingId || lines.some((l) => !l.bankAccountId) || !amount || amount <= 0) {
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

    // Cada cuenta: que exista, que la pueda usar y que le alcance para su parte
    const who = { userId: access.userId, manager: access.can('bancos', 'edit') };
    const names: Record<string, string> = {};
    for (const line of lines) {
      const bankAccount = await prisma.bankAccount.findFirst({
        where: { id: line.bankAccountId, ...access.bankScope, isActive: true },
      });
      if (!bankAccount) {
        return NextResponse.json({ error: 'Cuenta bancaria no encontrada' }, { status: 404 });
      }
      if (!canUseAccount(bankAccount, who)) {
        return NextResponse.json({ error: 'Esa caja de efectivo es de otra persona: paga desde la tuya' }, { status: 403 });
      }
      names[bankAccount.id] = bankAccount.referenceName;

      // Caja de efectivo: lo que ya va en camino (entregado al banco) no se puede gastar
      let usable = bankAccount.currentBalance;
      if (bankAccount.kind === CASH_KIND) {
        const pending = await prisma.cashHandover.aggregate({
          where: { tenantId, fromAccountId: bankAccount.id, status: 'PENDING' },
          _sum: { amount: true },
        });
        usable = availableCash(bankAccount.currentBalance, pending._sum.amount || 0);
      }
      if (usable + 0.009 < line.amount) {
        const left = usable.toLocaleString('es-MX', { minimumFractionDigits: 2 });
        return NextResponse.json(
          {
            error:
              bankAccount.kind === CASH_KIND
                ? `En ${bankAccount.referenceName} solo hay $${left} disponibles. Paga esa parte en efectivo y el resto con otra cuenta.`
                : `Saldo insuficiente en ${bankAccount.referenceName} (tiene $${left})`,
          },
          { status: 400 }
        );
      }
    }

    const sessionUser = await getSessionUser();
    const txDate = date ? new Date(date) : new Date();
    const supplierName = booking.supplier?.name || 'Proveedor';
    const split = lines.length > 1;
    const splitNote = split ? `Pago combinado (${lines.length} cuentas, total $${amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })})` : null;

    // Todo o nada: si una parte falla no se guarda ninguna
    const payments = await prisma.$transaction(async (tx) => {
      const created = [];
      for (const line of lines!) {
        const bankTx = await tx.bankTransaction.create({
          data: {
            tenantId,
            bankAccountId: line.bankAccountId,
            type: 'EXPENSE',
            amount: line.amount,
            description: `Pago a proveedor: ${supplierName}`,
            reference: [fx ? `${fx.fxCurrency} ${fx.fxAmount} x ${fx.fxRate}` : null, splitNote, notes || null].filter(Boolean).join(' · ') || null,
            bookingId,
            date: txDate,
            createdBy: sessionUser?.id || null,
          },
        });

        created.push(
          await tx.supplierPayment.create({
            data: {
              tenantId,
              bookingId,
              supplierId,
              bankAccountId: line.bankAccountId,
              bankTransactionId: bankTx.id,
              amount: line.amount,
              notes: [splitNote, notes || null].filter(Boolean).join(' · ') || null,
              date: txDate,
              createdBy: sessionUser?.id || null,
              ...(fx ?? {}),
            },
          })
        );

        // Se descuenta solo si todavia alcanza: si otro pago gasto el saldo
        // al mismo tiempo, se cancela todo el pago (ninguna parte queda guardada)
        const debited = await tx.bankAccount.updateMany({
          where: { id: line.bankAccountId, currentBalance: { gte: line.amount - 0.009 } },
          data: { currentBalance: { decrement: line.amount } },
        });
        if (!debited.count) throw new BalanceRaceError(names[line.bankAccountId] || 'la cuenta');
      }
      return created;
    }).catch((e) => {
      if (e instanceof BalanceRaceError) return e;
      throw e;
    });
    if (payments instanceof BalanceRaceError) {
      return NextResponse.json({ error: `El saldo de ${payments.account} cambió mientras pagabas y ya no alcanza. Revisa y vuelve a intentar.` }, { status: 409 });
    }

    if (sessionUser) {
      for (const p of payments) {
        await logAudit({
          tenantId,
          userId: sessionUser.id,
          userName: sessionUser.name,
          action: 'CREATE',
          entity: 'supplier_payments',
          entityId: p.id,
          changes: { supplierId, bookingId, amount: p.amount, bankAccountId: p.bankAccountId, account: names[p.bankAccountId], ...(split ? { total: amount } : {}) },
        });
      }
    }

    return NextResponse.json(split ? { ...payments[0], payments } : payments[0], { status: 201 });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error creating supplier payment:', error);
    return NextResponse.json({ error: 'Error al registrar el pago' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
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
