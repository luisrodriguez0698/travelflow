// Sacar dinero de una cuenta sin dejarla en negativo, aunque dos personas
// paguen desde la misma cuenta al mismo tiempo: el descuento y la revision del
// saldo son un solo paso en la base de datos.
import { NextResponse } from 'next/server';
import { prisma } from './prisma';
import { CASH_KIND, availableCash } from './cash-shared';

/** Cliente o transaccion (el cliente del proyecto tiene extensiones) */
type Db = Pick<typeof prisma, 'bankAccount'>;

const fmt = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Lo que se puede gastar de una cuenta. En una caja de efectivo no cuenta lo
 * que ya va en camino al banco (entregas sin confirmar).
 */
export async function spendableBalance(account: { id: string; kind?: string | null; currentBalance: number }) {
  if (account.kind !== CASH_KIND) return account.currentBalance;
  const pending = await prisma.cashHandover.aggregate({
    where: { fromAccountId: account.id, status: 'PENDING' },
    _sum: { amount: true },
  });
  return availableCash(account.currentBalance, pending._sum.amount || 0);
}

/** Mensaje de error si no alcanza para sacar ese monto (o null si alcanza). */
export async function spendError(
  account: { id: string; kind?: string | null; currentBalance: number; referenceName: string },
  amount: number
): Promise<string | null> {
  const usable = await spendableBalance(account);
  if (usable + 0.009 >= amount) return null;
  const inTransit = Math.round((account.currentBalance - usable) * 100) / 100;
  return inTransit > 0
    ? `En ${account.referenceName} solo hay ${fmt(usable)} disponibles (${fmt(inTransit)} van en camino al banco)`
    : `Saldo insuficiente en ${account.referenceName} (tiene ${fmt(usable)})`;
}

export class InsufficientFundsError extends Error {
  constructor(public account: string) {
    super(`Saldo insuficiente en ${account}`);
  }
}

/** Descuenta el monto solo si todavia alcanza; si no, lanza InsufficientFundsError (y se revierte la transaccion). */
export async function debitAccount(tx: Db, accountId: string, amount: number, accountName: string) {
  const r = await tx.bankAccount.updateMany({
    where: { id: accountId, currentBalance: { gte: Math.round(amount * 100) / 100 - 0.009 } },
    data: { currentBalance: { decrement: amount } },
  });
  if (!r.count) throw new InsufficientFundsError(accountName);
}

/** Respuesta para la API cuando el saldo cambio mientras se guardaba. */
export function insufficientFundsResponse(error: unknown): NextResponse | null {
  if (!(error instanceof InsufficientFundsError)) return null;
  return NextResponse.json(
    { error: `${error.message}: el saldo cambió mientras guardabas. Revisa y vuelve a intentar.` },
    { status: 409 }
  );
}
