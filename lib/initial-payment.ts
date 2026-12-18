import { prisma } from './prisma';
import type { Access } from './access';
import { cleanPaymentMethod } from './payment-methods';
import { canUseAccount } from './cash-shared';

// Pago inicial de una venta: el anticipo (credito) o el total (contado). Ese
// dinero entra a una cuenta bancaria; se registra como ingreso vinculado a la
// venta con una de estas referencias.
export const INITIAL_PAYMENT_REFS = {
  DOWN_PAYMENT: 'Anticipo de venta',
  CASH: 'Pago de contado',
  /** Usada antes por la conversion de cotizaciones */
  LEGACY_CONVERT: 'Conversión de cotización a venta',
} as const;

const ALL_REFS = Object.values(INITIAL_PAYMENT_REFS);

/** Cuanto dinero entra al hacer la venta. */
export function initialPaymentAmount(b: { paymentType: string; totalPrice: number; downPayment: number }) {
  return b.paymentType === 'CASH' ? b.totalPrice : b.downPayment || 0;
}

/** Movimiento bancario (activo) del pago inicial, si ya se registro. */
export function findInitialPayment(bookingId: string) {
  return prisma.bankTransaction.findFirst({
    where: { bookingId, type: 'INCOME', status: 'ACTIVE', reference: { in: [...ALL_REFS] } },
    include: { bankAccount: { select: { id: true, referenceName: true, bankName: true } } },
  });
}

/**
 * Valida la cuenta a la que entra el pago inicial. Siempre debe existir una
 * cuenta: sin cuentas registradas no se puede recibir dinero.
 */
export async function validateInitialPaymentAccount(
  access: Access,
  bankAccountId: unknown
): Promise<{ bankAccountId: string } | { error: string; status: number }> {
  if (typeof bankAccountId !== 'string' || !bankAccountId) {
    const any = await prisma.bankAccount.count({ where: { ...access.bankScope, isActive: true } });
    return any
      ? { error: 'Selecciona la cuenta bancaria donde entra el anticipo', status: 400 }
      : { error: 'No hay cuentas bancarias registradas. Primero da de alta una cuenta en Bancos.', status: 400 };
  }
  const account = await prisma.bankAccount.findFirst({
    where: { id: bankAccountId, ...access.bankScope, isActive: true },
    select: { id: true, kind: true, ownerUserId: true },
  });
  if (!account) return { error: 'Cuenta bancaria no válida', status: 400 };
  if (!canUseAccount(account, { userId: access.userId, manager: access.can('bancos', 'edit') })) {
    return { error: 'Esa caja de efectivo es de otra persona: usa la tuya', status: 403 };
  }
  return { bankAccountId: account.id };
}

/** La venta ya tiene su pago inicial: no se registra otro (doble clic, dos pestañas, reintento). */
export class InitialPaymentExistsError extends Error {
  constructor() {
    super('El anticipo de esta venta ya está registrado');
  }
}

/**
 * Registra el ingreso del pago inicial y suma el saldo a la cuenta. Un candado
 * por venta (en la base de datos) hace que dos peticiones simultaneas no puedan
 * registrarlo dos veces: la segunda espera, ve el primero y se detiene.
 */
export async function registerInitialPayment(params: {
  tenantId: string;
  booking: { id: string; paymentType: string; totalPrice: number; downPayment: number; saleDate: Date };
  bankAccountId: string;
  clientName: string;
  date?: Date;
  /** Referencia bancaria / notas que escribe quien registra (opcional) */
  note?: unknown;
  /** Usuario que registra el cobro */
  createdBy?: string | null;
  /** Forma de pago (TRANSFER, CASH…) */
  paymentMethod?: unknown;
}) {
  const amount = initialPaymentAmount(params.booking);
  if (amount <= 0) return null;
  const cash = params.booking.paymentType === 'CASH';
  const folio = params.booking.id.slice(-8).toUpperCase();
  const note = typeof params.note === 'string' ? params.note.trim().slice(0, 200) : '';
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`initial-payment:${params.booking.id}`}))::text AS locked`;
    const existing = await tx.bankTransaction.findFirst({
      where: { bookingId: params.booking.id, type: 'INCOME', status: 'ACTIVE', reference: { in: [...ALL_REFS] } },
      select: { id: true },
    });
    if (existing) throw new InitialPaymentExistsError();
    const transaction = await tx.bankTransaction.create({
      data: {
        tenantId: params.tenantId,
        bankAccountId: params.bankAccountId,
        type: 'INCOME',
        amount,
        // "reference" identifica el pago inicial; la referencia del banco va en la descripcion
        description: `${cash ? 'Pago de contado' : 'Anticipo'} - ${params.clientName} (venta ${folio})${note ? ` · Ref. ${note}` : ''}`,
        reference: cash ? INITIAL_PAYMENT_REFS.CASH : INITIAL_PAYMENT_REFS.DOWN_PAYMENT,
        bookingId: params.booking.id,
        date: params.date ?? new Date(),
        createdBy: params.createdBy ?? null,
        paymentMethod: cleanPaymentMethod(params.paymentMethod),
      },
    });
    await tx.bankAccount.update({
      where: { id: params.bankAccountId },
      data: { currentBalance: { increment: amount } },
    });
    return transaction;
  });
}
