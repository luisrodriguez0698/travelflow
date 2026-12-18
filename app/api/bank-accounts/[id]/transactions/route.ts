import { NextRequest, NextResponse } from 'next/server';
import { isExpenseCategory } from '@/lib/bank-categories';
import { getSessionUser } from '@/lib/get-tenant';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { decryptAccountFields } from '@/lib/bank-fields';
import { INITIAL_PAYMENT_REFS } from '@/lib/initial-payment';
import { notifyActivity, formatMoney } from '@/lib/activity';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { debitAccount, insufficientFundsResponse, spendError } from '@/lib/bank-balance';
import { voidCollection } from '@/lib/sale-collections';
import { voidChargePayment } from '@/lib/sale-charges';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireAccess('bancos');
    const tenantId = access.tenantId;
    const { id } = await params;
    const { searchParams } = new URL(request.url);

    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '20');
    const type = searchParams.get('type') || '';
    const dateFrom = searchParams.get('dateFrom');
    const dateTo = searchParams.get('dateTo');
    const search = searchParams.get('search');
    const skip = (page - 1) * limit;

    // Verify account ownership
    const account = await prisma.bankAccount.findFirst({
      where: { id, ...access.bankScope },
    });

    if (!account) {
      return NextResponse.json({ error: 'Cuenta no encontrada' }, { status: 404 });
    }

    const where: any = { bankAccountId: id };
    if (type && type !== 'ALL') {
      where.type = type;
    }
    if (dateFrom || dateTo) {
      where.date = {};
      if (dateFrom) where.date.gte = new Date(dateFrom);
      if (dateTo) {
        const to = new Date(dateTo);
        to.setHours(23, 59, 59, 999);
        where.date.lte = to;
      }
    }
    if (search) {
      where.OR = [
        { description: { contains: search, mode: 'insensitive' } },
        { reference: { contains: search, mode: 'insensitive' } },
      ];
    }

    // Monthly summary (always current month, independent of filters)
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    const monthlyTxs = await prisma.bankTransaction.findMany({
      where: {
        bankAccountId: id,
        status: 'ACTIVE',
        date: { gte: monthStart, lte: monthEnd },
      },
      select: { type: true, amount: true },
    });
    let monthlyIncome = 0;
    let monthlyExpense = 0;
    for (const tx of monthlyTxs) {
      if (tx.type === 'INCOME') monthlyIncome += tx.amount;
      if (tx.type === 'EXPENSE' || tx.type === 'TRANSFER') monthlyExpense += tx.amount;
    }

    const [transactions, total] = await Promise.all([
      prisma.bankTransaction.findMany({
        where,
        orderBy: { date: 'desc' },
        skip,
        take: limit,
        include: {
          booking: {
            include: {
              client: true,
              destination: { include: { season: true } },
              supplier: true,
            },
          },
        },
      }),
      prisma.bankTransaction.count({ where }),
    ]);

    return NextResponse.json({
      data: transactions,
      account: {
        ...account,
        ...decryptAccountFields(account),
        canManage: !access.ownOnly || account.createdBy === access.userId,
      },
      monthlySummary: { income: monthlyIncome, expense: monthlyExpense },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error fetching transactions:', error);
    return NextResponse.json({ error: 'Error fetching transactions' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireAccess('bancos', 'create');
    const tenantId = access.tenantId;
    const { id } = await params;
    const body = await request.json();

    const { type, amount, description, reference, bookingId, destinationAccountId } = body;
    // Categoria del egreso (para la utilidad neta); sin categoria = "Otro gasto"
    const category = type === 'EXPENSE' && isExpenseCategory(body.category) ? body.category : null;

    if (!type || !amount || amount <= 0 || !description) {
      return NextResponse.json(
        { error: 'Campos requeridos: tipo, monto (> 0) y descripción' },
        { status: 400 }
      );
    }

    // Verify account ownership
    const account = await prisma.bankAccount.findFirst({
      where: { id, ...access.bankScope },
    });

    if (!account) {
      return NextResponse.json({ error: 'Cuenta no encontrada' }, { status: 404 });
    }

    if (type === 'EXPENSE') {
      // En una caja de efectivo no se gasta lo que va en camino al banco
      const noFunds = await spendError(account, amount);
      if (noFunds) return NextResponse.json({ error: noFunds }, { status: 400 });

      const transaction = await prisma.$transaction(async (tx) => {
        const created = await tx.bankTransaction.create({
          data: {
            tenantId,
            bankAccountId: id,
            type: 'EXPENSE',
            amount,
            description,
            reference: reference || null,
            bookingId: bookingId || null,
            category,
            createdBy: access.userId,
            date: body.date ? new Date(body.date) : new Date(),
          },
        });
        // Solo si todavia alcanza (otro pago pudo gastar el saldo al mismo tiempo)
        await debitAccount(tx, id, amount, account.referenceName);
        return created;
      });

      const su = await getSessionUser();
      if (su) await logAudit({ tenantId, userId: su.id, userName: su.name, action: 'CREATE', entity: 'bank_transactions', entityId: transaction.id, changes: { type: 'EXPENSE', amount, description, category } });

      return NextResponse.json(transaction, { status: 201 });
    }

    if (type === 'INCOME') {
      const [transaction] = await prisma.$transaction([
        prisma.bankTransaction.create({
          data: {
            tenantId,
            bankAccountId: id,
            type: 'INCOME',
            amount,
            description,
            reference: reference || null,
            bookingId: bookingId || null,
            date: body.date ? new Date(body.date) : new Date(),
          },
        }),
        prisma.bankAccount.update({
          where: { id },
          data: { currentBalance: { increment: amount } },
        }),
      ]);

      const su = await getSessionUser();
      if (su) await logAudit({ tenantId, userId: su.id, userName: su.name, action: 'CREATE', entity: 'bank_transactions', entityId: transaction.id, changes: { type: 'INCOME', amount, description } });
      if (su) {
        await notifyActivity({
          tenantId,
          actor: { id: su.id, name: su.name },
          type: 'BANK_INCOME',
          title: 'Ingreso en bancos',
          body: `${su.name} registró un ingreso de ${formatMoney(amount)} en ${account.referenceName}: ${description}`,
          url: '/banks',
        });
      }

      return NextResponse.json(transaction, { status: 201 });
    }

    if (type === 'TRANSFER') {
      if (!destinationAccountId) {
        return NextResponse.json(
          { error: 'Selecciona una cuenta destino' },
          { status: 400 }
        );
      }

      if (destinationAccountId === id) {
        return NextResponse.json(
          { error: 'La cuenta destino debe ser diferente a la cuenta origen' },
          { status: 400 }
        );
      }

      // En una caja de efectivo no se gasta lo que va en camino al banco
      const noFunds = await spendError(account, amount);
      if (noFunds) return NextResponse.json({ error: noFunds }, { status: 400 });

      const destAccount = await prisma.bankAccount.findFirst({
        where: { id: destinationAccountId, ...access.bankScope },
      });

      if (!destAccount) {
        return NextResponse.json({ error: 'Cuenta destino no encontrada' }, { status: 404 });
      }

      const txDate = body.date ? new Date(body.date) : new Date();

      const outTransaction = await prisma.$transaction(async (tx) => {
        // Outgoing transaction (source account)
        const out = await tx.bankTransaction.create({
          data: {
            tenantId,
            bankAccountId: id,
            type: 'TRANSFER',
            amount,
            description,
            reference: reference || null,
            destinationAccountId,
            date: txDate,
            createdBy: access.userId,
          },
        });
        // Incoming transaction (destination account)
        await tx.bankTransaction.create({
          data: {
            tenantId,
            bankAccountId: destinationAccountId,
            type: 'INCOME',
            amount,
            description: `Transferencia desde ${account.referenceName}`,
            reference: reference || null,
            date: txDate,
            createdBy: access.userId,
          },
        });
        // Decrease source balance (solo si todavia alcanza)
        await debitAccount(tx, id, amount, account.referenceName);
        // Increase destination balance
        await tx.bankAccount.update({
          where: { id: destinationAccountId },
          data: { currentBalance: { increment: amount } },
        });
        return out;
      });

      const su = await getSessionUser();
      if (su) await logAudit({ tenantId, userId: su.id, userName: su.name, action: 'CREATE', entity: 'bank_transactions', entityId: outTransaction.id, changes: { type: 'TRANSFER', amount, description, destinationAccountId } });

      return NextResponse.json(outTransaction, { status: 201 });
    }

    return NextResponse.json({ error: 'Tipo de movimiento inválido' }, { status: 400 });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    const fundsError = insufficientFundsResponse(error);
    if (fundsError) return fundsError;
    console.error('Error creating transaction:', error);
    return NextResponse.json({ error: 'Error creating transaction' }, { status: 500 });
  }
}

// Cancel a transaction (logical delete + reverse balance)
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireAccess('bancos', 'edit');
    const tenantId = access.tenantId;
    const { id: accountId } = await params;
    const body = await request.json();
    const { transactionId } = body;

    if (!transactionId) {
      return NextResponse.json({ error: 'ID de transacción requerido' }, { status: 400 });
    }

    // Cancelar movimientos: solo en cuentas propias (en una compartida podria revertir pagos de otros)
    const ownAccount = await prisma.bankAccount.findFirst({ where: { id: accountId, ...access.bankOwnScope }, select: { id: true } });
    if (!ownAccount) {
      return NextResponse.json({ error: 'Solo quien administra la cuenta puede cancelar sus movimientos' }, { status: 403 });
    }

    // Get the transaction
    const transaction = await prisma.bankTransaction.findFirst({
      where: { id: transactionId, bankAccountId: accountId, tenantId },
    });

    if (!transaction) {
      return NextResponse.json({ error: 'Transacción no encontrada' }, { status: 404 });
    }

    if (transaction.status === 'CANCELLED') {
      return NextResponse.json({ error: 'Esta transacción ya está cancelada' }, { status: 400 });
    }

    // Cobro de un cargo extra (cambio de fecha, penalizacion…): el cargo vuelve a quedar pendiente
    if (transaction.type === 'INCOME' && transaction.saleChargeId) {
      const actor = await getSessionUser();
      const voided = await voidChargePayment({ tenantId, transactionId: transaction.id, user: actor ? { id: actor.id, name: actor.name } : null });
      if (!voided) return NextResponse.json({ error: 'Esta transacción ya está cancelada' }, { status: 400 });
      return NextResponse.json({ success: true, message: 'Cobro anulado: el cargo vuelve a quedar pendiente' });
    }

    // Cobro de una venta (anticipo, contado o abono): se anula exactamente igual que
    // desde "Cobros registrados": plan de pagos, pagos a proveedores que salieron de
    // el y saldos de las cuentas, todo en un paso.
    if (transaction.type === 'INCOME' && transaction.bookingId) {
      const actor = await getSessionUser();
      const result = await voidCollection({
        access,
        bookingId: transaction.bookingId,
        incomeId: transaction.id,
        user: actor ? { id: actor.id, name: actor.name } : null,
      });
      if (result.ok) return NextResponse.json({ success: true, message: result.message });
      // 404 = no aparece como cobro de la venta: se cancela como movimiento normal (abajo)
      if (result.status !== 404) return NextResponse.json({ error: result.error }, { status: result.status });
    }

    const operations: any[] = [
      // Mark transaction as cancelled
      prisma.bankTransaction.update({
        where: { id: transactionId },
        data: { status: 'CANCELLED' },
      }),
    ];

    if (transaction.type === 'INCOME') {
      // Reverse: subtract from account balance
      operations.push(
        prisma.bankAccount.update({
          where: { id: accountId },
          data: { currentBalance: { decrement: transaction.amount } },
        })
      );

      // Si es un abono de la venta, se revierte en el plan de pagos. El anticipo y el
      // pago de contado NO son abonos del plan: solo vuelven a quedar "sin banco".
      const isInitialPayment = (Object.values(INITIAL_PAYMENT_REFS) as string[]).includes(transaction.reference ?? '');
      if (transaction.bookingId && !isInitialPayment) {
        // Get the booking payments
        const payments = await prisma.paymentPlan.findMany({
          where: { bookingId: transaction.bookingId },
          orderBy: { paymentNumber: 'desc' },
        });

        // Reverse the payment amount from payments (last paid first)
        let amountToReverse = transaction.amount;
        for (const payment of payments) {
          if (amountToReverse <= 0) break;
          if ((payment.paidAmount || 0) <= 0) continue;

          const reverseAmount = Math.min(amountToReverse, payment.paidAmount || 0);
          const newPaidAmount = Math.round(((payment.paidAmount || 0) - reverseAmount) * 100) / 100;

          operations.push(
            prisma.paymentPlan.update({
              where: { id: payment.id },
              data: {
                paidAmount: newPaidAmount,
                status: newPaidAmount >= payment.amount - 0.01 ? 'PAID' : 'PENDING',
                paidDate: newPaidAmount >= payment.amount - 0.01 ? payment.paidDate : null,
              },
            })
          );

          amountToReverse = Math.round((amountToReverse - reverseAmount) * 100) / 100;
        }

        // If booking was COMPLETED, revert to ACTIVE
        operations.push(
          prisma.booking.updateMany({
            where: { id: transaction.bookingId, status: 'COMPLETED' },
            data: { status: 'ACTIVE' },
          })
        );
      }
    } else if (transaction.type === 'EXPENSE') {
      // Reverse: add back to account balance
      operations.push(
        prisma.bankAccount.update({
          where: { id: accountId },
          data: { currentBalance: { increment: transaction.amount } },
        })
      );
      // Si era un pago a proveedor, se cancela tambien: la deuda vuelve a quedar pendiente
      operations.push(
        prisma.supplierPayment.updateMany({
          where: { bankTransactionId: transaction.id, status: 'ACTIVE' },
          data: { status: 'CANCELLED' },
        })
      );
      // Igual con un pago de comisiones/sueldo: las comisiones vuelven a quedar pendientes
      operations.push(
        prisma.commissionPayout.updateMany({
          where: { bankTransactionId: transaction.id, tenantId: transaction.tenantId, status: 'ACTIVE' },
          data: { status: 'CANCELLED' },
        })
      );
    } else if (transaction.type === 'TRANSFER') {
      // Reverse: add back to source account
      operations.push(
        prisma.bankAccount.update({
          where: { id: accountId },
          data: { currentBalance: { increment: transaction.amount } },
        })
      );

      // Reverse: subtract from destination account
      if (transaction.destinationAccountId) {
        operations.push(
          prisma.bankAccount.update({
            where: { id: transaction.destinationAccountId },
            data: { currentBalance: { decrement: transaction.amount } },
          })
        );

        // Also cancel the corresponding INCOME transaction in destination account
        operations.push(
          prisma.bankTransaction.updateMany({
            where: {
              bankAccountId: transaction.destinationAccountId,
              type: 'INCOME',
              amount: transaction.amount,
              date: transaction.date,
              description: { contains: 'Transferencia desde' },
              status: 'ACTIVE',
            },
            data: { status: 'CANCELLED' },
          })
        );
      }
    }

    await prisma.$transaction(operations);

    return NextResponse.json({ success: true, message: 'Movimiento cancelado correctamente' });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error cancelling transaction:', error);
    return NextResponse.json({ error: 'Error al cancelar el movimiento' }, { status: 500 });
  }
}
