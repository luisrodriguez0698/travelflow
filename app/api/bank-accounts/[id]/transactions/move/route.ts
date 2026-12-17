import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { getSessionUser } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { debitAccount, insufficientFundsResponse, spendError } from '@/lib/bank-balance';

export const dynamic = 'force-dynamic';

/**
 * Corrige la cuenta de un movimiento (se registro en la cuenta equivocada):
 * lo pasa a la cuenta correcta y ajusta ambos saldos. No toca la venta, sus
 * abonos ni la deuda del proveedor (solo cambia DONDE entro/salio el dinero).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const access = await requireAccess('bancos', 'edit');
    const { id: accountId } = await params;
    const body = await request.json().catch(() => ({}));
    const transactionId = typeof body.transactionId === 'string' ? body.transactionId : '';
    const targetAccountId = typeof body.targetAccountId === 'string' ? body.targetAccountId : '';
    if (!transactionId || !targetAccountId) {
      return NextResponse.json({ error: 'Indica el movimiento y la cuenta correcta' }, { status: 400 });
    }
    if (targetAccountId === accountId) {
      return NextResponse.json({ error: 'Elige una cuenta distinta' }, { status: 400 });
    }

    // Solo quien administra la cuenta de origen puede corregir sus movimientos
    const source = await prisma.bankAccount.findFirst({ where: { id: accountId, ...access.bankOwnScope } });
    if (!source) {
      return NextResponse.json({ error: 'Solo quien administra la cuenta puede corregir sus movimientos' }, { status: 403 });
    }
    const target = await prisma.bankAccount.findFirst({ where: { id: targetAccountId, ...access.bankScope, isActive: true } });
    if (!target) return NextResponse.json({ error: 'Cuenta destino no válida' }, { status: 400 });

    const tx = await prisma.bankTransaction.findFirst({
      where: { id: transactionId, bankAccountId: accountId, tenantId: access.tenantId },
    });
    if (!tx) return NextResponse.json({ error: 'Movimiento no encontrado' }, { status: 404 });
    if (tx.status !== 'ACTIVE') return NextResponse.json({ error: 'El movimiento está cancelado' }, { status: 400 });
    if (tx.type !== 'INCOME' && tx.type !== 'EXPENSE') {
      return NextResponse.json({ error: 'Las transferencias no se mueven: cancélala y vuelve a hacerla' }, { status: 400 });
    }
    const noFunds = tx.type === 'EXPENSE' ? await spendError(target, tx.amount) : null;
    if (noFunds) return NextResponse.json({ error: noFunds }, { status: 400 });

    const income = tx.type === 'INCOME';
    await prisma.$transaction(async (db) => {
      await db.bankTransaction.update({ where: { id: tx.id }, data: { bankAccountId: target.id } });
      if (income) {
        // Un ingreso mal ubicado: se quita de donde estaba (correccion: se permite aunque ya se haya gastado)
        await db.bankAccount.update({ where: { id: source.id }, data: { currentBalance: { decrement: tx.amount } } });
        await db.bankAccount.update({ where: { id: target.id }, data: { currentBalance: { increment: tx.amount } } });
      } else {
        await db.bankAccount.update({ where: { id: source.id }, data: { currentBalance: { increment: tx.amount } } });
        // El egreso pasa a la otra cuenta solo si le alcanza
        await debitAccount(db, target.id, tx.amount, target.referenceName);
      }
      // Si era un pago a proveedor, su registro tambien queda en la cuenta correcta
      await db.supplierPayment.updateMany({ where: { bankTransactionId: tx.id }, data: { bankAccountId: target.id } });
    });

    const user = await getSessionUser();
    if (user) {
      await logAudit({
        tenantId: access.tenantId,
        userId: user.id,
        userName: user.name,
        action: 'UPDATE',
        entity: 'bank_accounts',
        entityId: source.id,
        changes: {
          _context: `Movimiento movido de cuenta: ${tx.description} ($${tx.amount.toLocaleString('es-MX')})`,
          bankAccountId: { old: source.id, new: target.id },
        },
      });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    const fundsError = insufficientFundsResponse(error);
    if (fundsError) return fundsError;
    console.error('Error moving transaction:', error);
    return NextResponse.json({ error: 'No se pudo mover el movimiento' }, { status: 500 });
  }
}
