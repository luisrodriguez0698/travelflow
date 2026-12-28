import { NextRequest, NextResponse } from 'next/server';
import { canUseAccount } from '@/lib/cash-shared';
import { cleanPaymentMethod } from '@/lib/payment-methods';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { withIdempotency } from '@/lib/idempotency';
import { bookingDestination } from '@/lib/booking-destination';
import { findInitialPayment, initialPaymentAmount, INITIAL_PAYMENT_REFS } from '@/lib/initial-payment';
import { allocationPermissionError, bookingSupplierDebts, paySuppliersFromIncome, validateAllocations } from '@/lib/supplier-allocation';
import { getSessionUser } from '@/lib/get-tenant';
import { notifyActivity, formatMoney } from '@/lib/activity';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// Registrar un abono - puede aplicarse a múltiples pagos si hay excedente
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    // Un abono reintentado (sin conexion, doble clic) no se registra dos veces
    return await withIdempotency(request, 'payment', async () => (await requireAccess('ventas', 'payments')).tenantId, async () => registerPayment(request, { params: await ctx.params }), {
      idOf: (b) => (typeof b.collectionId === 'string' ? b.collectionId : undefined),
      replay: (collectionId) => NextResponse.json({ success: true, replayed: true, updatedPayments: [], collectionId, message: 'Abono registrado correctamente' }),
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error registering payment:', error);
    return NextResponse.json({ error: 'Error al registrar el abono' }, { status: 500 });
  }
}

async function registerPayment(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const access = await requireAccess('ventas', 'payments');
    const tenantId = access.tenantId;
    const { id: bookingId } = await params;
    const body = await request.json();

    // Verify ownership
    const booking = await prisma.booking.findFirst({
      where: { id: bookingId, ...access.bookingScope },
    });

    if (!booking) {
      return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 });
    }

    if (booking.status === 'CANCELLED') {
      return NextResponse.json({ error: 'La venta está cancelada: no se pueden registrar abonos' }, { status: 400 });
    }

    const { paymentId, notes, bankAccountId } = body;
    // Monto en centavos exactos (llega como numero o texto desde el formulario)
    const amount = Math.round(Number(body.amount) * 100) / 100;

    if (!paymentId || !Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { error: 'Se requiere un pago válido y un monto mayor a 0' },
        { status: 400 }
      );
    }

    if (!bankAccountId) {
      return NextResponse.json(
        { error: 'Selecciona una cuenta bancaria' },
        { status: 400 }
      );
    }

    // Fecha en que entro el dinero (por defecto ahora). No puede ser futura.
    let paidAt = new Date();
    if (body.paidAt) {
      const parsed = new Date(body.paidAt);
      if (Number.isNaN(parsed.getTime())) {
        return NextResponse.json({ error: 'Fecha del abono no válida' }, { status: 400 });
      }
      if (parsed.getTime() > Date.now() + 60 * 60 * 1000) {
        return NextResponse.json({ error: 'La fecha del abono no puede ser futura' }, { status: 400 });
      }
      paidAt = parsed;
    }

    // Verify bank account ownership
    const bankAccount = await prisma.bankAccount.findFirst({
      where: { id: bankAccountId, ...access.bankScope, isActive: true },
    });

    if (!bankAccount) {
      return NextResponse.json({ error: 'Cuenta bancaria no encontrada' }, { status: 404 });
    }
    if (!canUseAccount(bankAccount, { userId: access.userId, manager: access.can('bancos', 'edit') })) {
      return NextResponse.json({ error: 'Esa caja de efectivo es de otra persona: usa la tuya' }, { status: 403 });
    }

    // Parte del abono que se paga en ese momento a proveedores (se valida antes de tocar nada)
    const supplierDebts = await bookingSupplierDebts(bookingId, tenantId);
    const alloc = validateAllocations(body.supplierAllocations, supplierDebts, amount);
    if ('error' in alloc) return NextResponse.json({ error: alloc.error }, { status: 400 });
    const permError = allocationPermissionError(access, alloc.allocations);
    if (permError) return NextResponse.json({ error: permError }, { status: 403 });

    // Get all pending payments ordered by payment number
    const allPayments = await prisma.paymentPlan.findMany({
      where: { bookingId },
      orderBy: { paymentNumber: 'asc' },
    });

    // Find the starting payment
    // Nunca mas de lo que falta en el plan: el excedente entraria al banco sin cuota y descuadraria la venta
    const planPending = Math.round(allPayments.reduce((s: number, p: any) => s + Math.max(0, p.amount - (p.paidAmount || 0)), 0) * 100) / 100;
    if (amount > planPending + 0.01) {
      return NextResponse.json(
        { error: `El abono supera el saldo del plan. Máximo: $${planPending.toLocaleString('es-MX')}` },
        { status: 400 }
      );
    }

    const selectedIndex = allPayments.findIndex((p: any) => p.id === paymentId);
    if (selectedIndex === -1) {
      return NextResponse.json({ error: 'Pago no encontrado' }, { status: 404 });
    }
    // El dinero siempre cubre primero la cuota mas antigua con saldo: asi el plan
    // nunca deja huecos (ej. abonar en la #5 con la #3 aun pendiente). Ver la transaccion abajo.

    const bookingWithClient = await prisma.booking.findFirst({
      where: { id: bookingId },
      include: { client: true, destination: true },
    });

    // Plan + movimiento bancario + saldo: todo o nada. Se relee el plan dentro de la
    // transaccion para que dos abonos al mismo tiempo no paguen dos veces la misma cuota.
    let incomeTx: { id: string };
    const updatedPayments: unknown[] = [];
    try {
      incomeTx = await prisma.$transaction(async (tx) => {
        const fresh = await tx.paymentPlan.findMany({ where: { bookingId }, orderBy: { paymentNumber: 'asc' } });
        const freshPending = fresh.reduce((s, p) => s + Math.max(0, p.amount - (p.paidAmount || 0)), 0);
        if (amount > freshPending + 0.01) throw new Error('PLAN_CHANGED');
        const start = fresh.findIndex((p) => p.amount - (p.paidAmount || 0) > 0.01);

        let remainingAmount = amount;
        for (let i = Math.max(0, start); i < fresh.length && remainingAmount > 0.001; i++) {
          const payment = fresh[i];
          const pendingForThisPayment = payment.amount - (payment.paidAmount || 0);
          if (pendingForThisPayment <= 0.001) continue; // ya pagada

          const amountToApply = Math.min(remainingAmount, pendingForThisPayment);
          const newPaidAmount = Math.round(((payment.paidAmount || 0) + amountToApply) * 100) / 100;
          const isPaid = newPaidAmount >= payment.amount - 0.01;

          updatedPayments.push(
            await tx.paymentPlan.update({
              where: { id: payment.id },
              data: {
                paidAmount: newPaidAmount,
                paidDate: isPaid ? paidAt : payment.paidDate,
                status: isPaid ? 'PAID' : 'PENDING',
                notes: i === start ? (notes || payment.notes) : payment.notes,
              },
            })
          );
          remainingAmount -= amountToApply;
        }

        // Liquidada cuando todas las cuotas quedan pagadas
        const left = await tx.paymentPlan.count({ where: { bookingId, status: { not: 'PAID' } } });
        if (left === 0) await tx.booking.update({ where: { id: bookingId }, data: { status: 'COMPLETED' } });

        const created = await tx.bankTransaction.create({
          data: {
            tenantId,
            bankAccountId,
            type: 'INCOME',
            amount,
            description: `Abono venta - ${bookingWithClient?.client?.fullName || ''} - ${bookingWithClient?.destination?.name || ''}`,
            reference: notes || null,
            bookingId,
            date: paidAt,
            createdBy: access.userId,
            paymentMethod: cleanPaymentMethod(body.paymentMethod),
          },
        });
        await tx.bankAccount.update({
          where: { id: bankAccountId },
          data: { currentBalance: { increment: amount } },
        });
        return created;
      });
    } catch (e) {
      if (e instanceof Error && e.message === 'PLAN_CHANGED') {
        return NextResponse.json(
          { error: 'El saldo de la venta cambió (quizá se registró otro abono). Recarga la página e inténtalo de nuevo.' },
          { status: 409 }
        );
      }
      throw e;
    }

    const actor = await getSessionUser();
    await paySuppliersFromIncome({
      sourceTransactionId: incomeTx.id,
      access,
      bookingId,
      bankAccountId,
      allocations: alloc.allocations,
      debts: supplierDebts,
      source: 'abono',
      user: actor ? { id: actor.id, name: actor.name } : null,
      date: paidAt,
    });
    if (actor) {
      await notifyActivity({
        tenantId,
        actor: { id: actor.id, name: actor.name },
        type: 'PAYMENT_RECEIVED',
        title: 'Abono registrado',
        body: `${actor.name} registró un abono de ${formatMoney(amount)} de ${bookingWithClient?.client?.fullName || 'un cliente'} en ${bankAccount.referenceName}`,
        url: `/sales/${bookingId}`,
      });
    }

    return NextResponse.json({
      success: true,
      updatedPayments,
      // Para ofrecer "Enviar comprobante" de este cobro justo despues de registrarlo
      collectionId: incomeTx.id,
      message: updatedPayments.length > 1
        ? `Abono aplicado a ${updatedPayments.length} pagos`
        : 'Abono registrado correctamente'
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error registering payment:', error);
    return NextResponse.json(
      { error: 'Error al registrar el abono' },
      { status: 500 }
    );
  }
}

// Obtener historial de pagos de una venta
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireAccess('ventas');
    const tenantId = access.tenantId;
    const { id: bookingId } = await params;

    // Verify ownership
    const booking = await prisma.booking.findFirst({
      where: { id: bookingId, ...access.bookingScope, type: 'SALE' },
      include: {
        client: true,
        destination: {
          include: { season: true },
        },
        payments: {
          orderBy: { paymentNumber: 'asc' },
        },
        tenant: true,
        supplier: true,
        // Para el PDF del itinerario (viajeros)
        passengers: { select: { name: true, type: true, isHolder: true } },
        items: {
          include: { hotel: { include: { destination: { include: { season: true } } } }, destination: { include: { season: true } } },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });

    if (!booking) {
      return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 });
    }

    // Fetch creator name if createdBy exists
    let creatorName: string | null = null;
    if (booking.createdBy) {
      const creator = await prisma.user.findUnique({
        where: { id: booking.createdBy },
        select: { name: true, email: true },
      });
      creatorName = creator?.name || creator?.email || null;
    }

    // Destino general (ventas nuevas: el de sus servicios) para el detalle y el PDF
    const derived = bookingDestination(booking);
    const destination = booking.destination ?? (derived.name ? { name: derived.name, season: derived.season } : null);

    // Anticipo / pago de contado: si ya entro a un banco
    const initialTx = initialPaymentAmount(booking) > 0 ? await findInitialPayment(booking.id) : null;
    const initialPayment = {
      amount: initialPaymentAmount(booking),
      account: initialTx ? { name: initialTx.bankAccount.referenceName, bank: initialTx.bankAccount.bankName, date: initialTx.date } : null,
    };

    // Flujo del expediente: dinero que de verdad entro (anticipo + abonos activos)
    // menos lo que ya se pago a proveedores por esta venta (desde cobros o desde Deudas)
    const [incomeSum, supplierSum, incomes] = await Promise.all([
      prisma.bankTransaction.aggregate({
        where: { bookingId: booking.id, tenantId, type: 'INCOME', status: 'ACTIVE' },
        _sum: { amount: true },
      }),
      prisma.supplierPayment.aggregate({
        where: { bookingId: booking.id, tenantId, status: 'ACTIVE' },
        _sum: { amount: true },
      }),
      // Cobros reales (para explicar que abono cubrio cada cuota)
      prisma.bankTransaction.findMany({
        where: { bookingId: booking.id, tenantId, type: 'INCOME', status: 'ACTIVE', saleChargeId: null },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
        select: { date: true, amount: true, reference: true },
      }),
    ]);
    const received = incomes.map((t) => ({
      date: t.date.toISOString(),
      amount: t.amount,
      kind: t.reference === INITIAL_PAYMENT_REFS.CASH
        ? 'contado'
        : (Object.values(INITIAL_PAYMENT_REFS) as string[]).includes(t.reference ?? '') ? 'anticipo' : 'abono',
    }));
    // Anticipo sin banco todavia: igual cuenta como pagado en la venta, se muestra con la fecha de venta
    if (initialPayment.amount > 0 && !initialTx) {
      received.unshift({
        date: booking.saleDate.toISOString(),
        amount: initialPayment.amount,
        kind: booking.paymentType === 'CASH' ? 'contado' : 'anticipo',
      });
    }
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const clientPaid = round2(incomeSum._sum.amount ?? 0);
    const supplierPaid = round2(supplierSum._sum.amount ?? 0);
    const cashFlow = { clientPaid, supplierPaid, available: round2(clientPaid - supplierPaid) };

    return NextResponse.json({ ...booking, destination, creatorName, initialPayment, cashFlow, received });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error fetching payments:', error);
    return NextResponse.json(
      { error: 'Error al obtener los pagos' },
      { status: 500 }
    );
  }
}
