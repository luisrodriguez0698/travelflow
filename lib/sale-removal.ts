import { prisma } from './prisma';
import type { Access } from './access';
import { logAudit } from './audit';

// Eliminar una venta: solo para errores de captura (duplicada, cliente equivocado).
// Antes de borrarla se anula TODO su dinero en un solo paso: cobros (anticipo,
// abonos, cargos extra), pagos a proveedores y devoluciones, regresando los
// saldos de las cuentas como si la venta nunca hubiera existido. Si el cliente
// existio y se echo para atras, lo correcto es Cancelar (decide devolucion).

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface RemovalMovement {
  id: string;
  type: 'INCOME' | 'EXPENSE';
  amount: number;
  description: string;
  date: string;
  account: string;
}

export interface RemovalAccountEffect {
  id: string;
  name: string;
  /** Lo que cambia el saldo al eliminar (negativo: baja) */
  delta: number;
  balanceAfter: number;
}

export interface RemovalPreview {
  folio: string;
  clientName: string;
  status: string;
  movements: RemovalMovement[];
  accounts: RemovalAccountEffect[];
  incomeTotal: number;
  expenseTotal: number;
  /** Comisiones ya pagadas por esta venta: hay que cancelarlas primero */
  commissionPaid: boolean;
  /** Dias desde que se registro (una venta vieja casi nunca es un error de captura) */
  ageDays: number;
}

export class SaleRemovalError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

const accountName = (a: { referenceName: string; bankName: string | null }) => a.referenceName || a.bankName || 'Cuenta';

async function load(bookingId: string, access: Access) {
  const booking = await prisma.booking.findFirst({
    where: { id: bookingId, ...access.bookingScope, type: 'SALE' },
    select: { id: true, status: true, createdAt: true, client: { select: { fullName: true } } },
  });
  if (!booking) return null;
  const [movements, commissionPaid] = await Promise.all([
    prisma.bankTransaction.findMany({
      where: { bookingId, tenantId: access.tenantId, status: 'ACTIVE', type: { in: ['INCOME', 'EXPENSE'] } },
      select: {
        id: true,
        type: true,
        amount: true,
        description: true,
        date: true,
        bankAccount: { select: { id: true, referenceName: true, bankName: true, currentBalance: true } },
      },
      orderBy: { date: 'asc' },
    }),
    prisma.commissionPayoutItem.count({ where: { bookingId, payout: { status: { not: 'CANCELLED' } } } }).catch(() => 0),
  ]);
  return { booking, movements, commissionPaid: commissionPaid > 0 };
}

/** Lo que pasaria con el dinero si se elimina la venta. */
export async function saleRemovalPreview(bookingId: string, access: Access): Promise<RemovalPreview | null> {
  const data = await load(bookingId, access);
  if (!data) return null;
  const accounts = new Map<string, RemovalAccountEffect>();
  for (const m of data.movements) {
    const a = accounts.get(m.bankAccount.id) ?? {
      id: m.bankAccount.id,
      name: accountName(m.bankAccount),
      delta: 0,
      balanceAfter: m.bankAccount.currentBalance,
    };
    const change = m.type === 'INCOME' ? -m.amount : m.amount;
    a.delta = round2(a.delta + change);
    a.balanceAfter = round2(a.balanceAfter + change);
    accounts.set(a.id, a);
  }
  return {
    folio: data.booking.id.slice(-8).toUpperCase(),
    clientName: data.booking.client?.fullName || 'Cliente',
    status: data.booking.status,
    movements: data.movements.map((m) => ({
      id: m.id,
      type: m.type as 'INCOME' | 'EXPENSE',
      amount: m.amount,
      description: m.description,
      date: m.date.toISOString(),
      account: accountName(m.bankAccount),
    })),
    accounts: [...accounts.values()],
    incomeTotal: round2(data.movements.filter((m) => m.type === 'INCOME').reduce((s, m) => s + m.amount, 0)),
    expenseTotal: round2(data.movements.filter((m) => m.type === 'EXPENSE').reduce((s, m) => s + m.amount, 0)),
    commissionPaid: data.commissionPaid,
    ageDays: Math.floor((Date.now() - data.booking.createdAt.getTime()) / 86_400_000),
  };
}

/**
 * Elimina la venta anulando su dinero. Si tiene movimientos, `confirmMoney`
 * debe ir en true (quien elimina vio el resumen y lo acepto).
 */
export async function deleteSaleWithMoney(params: {
  access: Access;
  bookingId: string;
  confirmMoney: boolean;
  user: { id: string; name: string } | null;
}): Promise<{ reversed: number }> {
  const { access, bookingId, confirmMoney, user } = params;
  const data = await load(bookingId, access);
  if (!data) throw new SaleRemovalError('Venta no encontrada', 404);
  if (data.commissionPaid) {
    throw new SaleRemovalError('Esta venta ya tiene comisión pagada. Cancela ese pago de comisión primero o usa «Cancelar venta».', 409);
  }
  const hasIncome = data.movements.some((m) => m.type === 'INCOME');
  const hasExpense = data.movements.some((m) => m.type === 'EXPENSE');
  if (data.movements.length && !confirmMoney) {
    throw new SaleRemovalError('Esta venta tiene dinero registrado: confirma que se anule junto con la venta.', 409);
  }
  if (hasIncome && !access.can('ventas', 'payments')) {
    throw new SaleRemovalError('Esta venta tiene cobros: se necesita permiso de cobros para anularlos', 403);
  }
  if (hasExpense && !access.can('proveedores', 'payments')) {
    throw new SaleRemovalError('Esta venta tiene pagos a proveedores: se necesita permiso de pagos a proveedores para anularlos', 403);
  }

  let reversed = 0;
  await prisma.$transaction(async (tx) => {
    // Se vuelven a leer DENTRO del paso: lo que haya cambiado mientras se confirmaba
    const rows = await tx.bankTransaction.findMany({
      where: { bookingId, tenantId: access.tenantId, status: 'ACTIVE', type: { in: ['INCOME', 'EXPENSE'] } },
      select: { id: true, type: true, amount: true, bankAccountId: true },
    });
    for (const r of rows) {
      const claimed = await tx.bankTransaction.updateMany({ where: { id: r.id, status: 'ACTIVE' }, data: { status: 'CANCELLED' } });
      if (claimed.count === 0) continue;
      await tx.bankAccount.update({
        where: { id: r.bankAccountId },
        data: { currentBalance: r.type === 'INCOME' ? { decrement: r.amount } : { increment: r.amount } },
      });
      reversed++;
    }
    await tx.supplierPayment.updateMany({ where: { bookingId, status: 'ACTIVE' }, data: { status: 'CANCELLED' } });
    await tx.paymentPlan.deleteMany({ where: { bookingId } });
    await tx.booking.delete({ where: { id: bookingId } });
  });

  if (user) {
    await logAudit({
      tenantId: access.tenantId,
      userId: user.id,
      userName: user.name,
      action: 'DELETE',
      entity: 'bookings',
      entityId: bookingId,
      changes: { motivo: 'Eliminada por error de captura', movimientosAnulados: reversed, ingresos: hasIncome, pagosProveedor: hasExpense },
    });
  }
  return { reversed };
}
