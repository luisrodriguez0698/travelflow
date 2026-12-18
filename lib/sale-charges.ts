import { prisma } from './prisma';
import type { Access } from './access';
import { logAudit } from './audit';
import { canUseAccount } from './cash-shared';
import { cleanPaymentMethod } from './payment-methods';
import { CHARGE_KINDS, chargeCollectError, chargePending, chargeStatusFor, type ChargeKind } from './sale-changes';

// Cargos extra de una venta (cambio de fecha, de nombre, mejora, penalizacion…).
// Van APARTE del total y del plan de pagos: se cobran por separado y cada cobro
// es un ingreso ligado a la venta y al cargo (saleChargeId).

export const CHARGE_PAYMENT_REF = 'Cargo extra de venta';

const round2 = (n: number) => Math.round(n * 100) / 100;

export class SaleChargeError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

type User = { id: string; name: string } | null;

export interface ChargeView {
  id: string;
  kind: ChargeKind;
  kindLabel: string;
  description: string;
  amount: number;
  paidAmount: number;
  pending: number;
  supplierCost: number;
  supplierName: string | null;
  status: string;
  createdAt: Date;
  payments: { id: string; amount: number; date: Date; account: string }[];
}

async function findSale(bookingId: string, access: Access) {
  const booking = await prisma.booking.findFirst({
    where: { id: bookingId, ...access.bookingScope, type: 'SALE' },
    select: { id: true, client: { select: { fullName: true } } },
  });
  if (!booking) throw new SaleChargeError('Venta no encontrada', 404);
  return booking;
}

export async function listCharges(bookingId: string, access: Access): Promise<ChargeView[]> {
  await findSale(bookingId, access);
  const charges = await prisma.saleCharge.findMany({
    where: { bookingId, tenantId: access.tenantId },
    orderBy: { createdAt: 'asc' },
  });
  if (!charges.length) return [];
  const [payments, suppliers] = await Promise.all([
    prisma.bankTransaction.findMany({
      where: { tenantId: access.tenantId, saleChargeId: { in: charges.map((c) => c.id) }, status: 'ACTIVE' },
      orderBy: { date: 'asc' },
      select: { id: true, amount: true, date: true, saleChargeId: true, bankAccount: { select: { referenceName: true, bankName: true } } },
    }),
    prisma.supplier.findMany({
      where: { tenantId: access.tenantId, id: { in: charges.map((c) => c.supplierId).filter(Boolean) as string[] } },
      select: { id: true, name: true },
    }),
  ]);
  return charges.map((c) => ({
    id: c.id,
    kind: (c.kind in CHARGE_KINDS ? c.kind : 'OTHER') as ChargeKind,
    kindLabel: CHARGE_KINDS[(c.kind in CHARGE_KINDS ? c.kind : 'OTHER') as ChargeKind],
    description: c.description,
    amount: c.amount,
    paidAmount: c.paidAmount,
    pending: chargePending(c),
    supplierCost: c.supplierCost,
    supplierName: suppliers.find((s) => s.id === c.supplierId)?.name ?? null,
    status: c.status,
    createdAt: c.createdAt,
    payments: payments
      .filter((p) => p.saleChargeId === c.id)
      .map((p) => ({ id: p.id, amount: p.amount, date: p.date, account: p.bankAccount.referenceName || p.bankAccount.bankName || 'Cuenta' })),
  }));
}

/** El proveedor tiene que ser de esta agencia. */
export async function validSupplier(tenantId: string, supplierId: string | null | undefined) {
  if (!supplierId) return null;
  const s = await prisma.supplier.findFirst({ where: { id: supplierId, tenantId }, select: { id: true } });
  if (!s) throw new SaleChargeError('Proveedor no válido', 400);
  return s.id;
}

export async function createCharge(p: {
  access: Access;
  bookingId: string;
  kind: ChargeKind;
  description: string;
  amount: number;
  supplierCost: number;
  supplierId?: string | null;
  details?: Record<string, unknown>;
  user: User;
}) {
  await findSale(p.bookingId, p.access);
  const supplierId = await validSupplier(p.access.tenantId, p.supplierId);
  const charge = await prisma.saleCharge.create({
    data: {
      tenantId: p.access.tenantId,
      bookingId: p.bookingId,
      kind: p.kind,
      description: p.description.trim().slice(0, 300) || CHARGE_KINDS[p.kind],
      amount: round2(p.amount),
      supplierCost: round2(p.supplierCost),
      supplierId,
      details: p.details ? JSON.parse(JSON.stringify(p.details)) : undefined,
      createdBy: p.user?.id ?? null,
    },
  });
  if (p.user) {
    await logAudit({
      tenantId: p.access.tenantId,
      userId: p.user.id,
      userName: p.user.name,
      action: 'UPDATE',
      entity: 'sales',
      entityId: p.bookingId,
      changes: { _context: `Cargo extra: ${CHARGE_KINDS[p.kind]} $${charge.amount.toLocaleString('es-MX')}` },
    });
  }
  return charge;
}

/** Valida la cuenta a la que entra un cobro (de las que esta persona puede usar). */
async function collectAccount(access: Access, bankAccountId: string) {
  const account = await prisma.bankAccount.findFirst({
    where: { id: bankAccountId, ...access.bankScope, isActive: true, deletedAt: null },
    select: { id: true, kind: true, ownerUserId: true },
  });
  if (!account) throw new SaleChargeError('Elige a qué cuenta entra el pago', 400);
  if (!canUseAccount(account, { userId: access.userId, manager: access.can('bancos', 'edit') })) {
    throw new SaleChargeError('Esa caja de efectivo es de otra persona: usa la tuya', 403);
  }
  return account.id;
}

/**
 * Cobra (todo o parte de) un cargo. Un candado por cargo evita cobrarlo dos
 * veces con doble clic o dos pestañas.
 */
export async function collectCharge(p: {
  access: Access;
  bookingId: string;
  chargeId: string;
  amount: number;
  bankAccountId: string;
  paymentMethod?: unknown;
  note?: string;
  user: User;
}) {
  const sale = await findSale(p.bookingId, p.access);
  const accountId = await collectAccount(p.access, p.bankAccountId);
  const amount = round2(p.amount);
  const tenantId = p.access.tenantId;

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`sale-charge:${p.chargeId}`}))::text AS locked`;
    const charge = await tx.saleCharge.findFirst({ where: { id: p.chargeId, bookingId: p.bookingId, tenantId } });
    if (!charge) throw new SaleChargeError('Cargo no encontrado', 404);
    const err = chargeCollectError(charge, amount);
    if (err) throw new SaleChargeError(err, 400);
    const label = CHARGE_KINDS[(charge.kind in CHARGE_KINDS ? charge.kind : 'OTHER') as ChargeKind];
    const note = (p.note ?? '').trim().slice(0, 200);
    const income = await tx.bankTransaction.create({
      data: {
        tenantId,
        bankAccountId: accountId,
        type: 'INCOME',
        amount,
        description: `${label} - ${sale.client?.fullName || 'cliente'} (venta ${p.bookingId.slice(-8).toUpperCase()})${note ? ` · Ref. ${note}` : ''}`,
        reference: CHARGE_PAYMENT_REF,
        bookingId: p.bookingId,
        saleChargeId: charge.id,
        createdBy: p.user?.id ?? null,
        paymentMethod: cleanPaymentMethod(p.paymentMethod),
      },
    });
    await tx.bankAccount.update({ where: { id: accountId }, data: { currentBalance: { increment: amount } } });
    const paidAmount = round2(charge.paidAmount + amount);
    await tx.saleCharge.update({ where: { id: charge.id }, data: { paidAmount, status: chargeStatusFor(charge.amount, paidAmount) } });
    return { income, label };
  });

  if (p.user) {
    await logAudit({
      tenantId,
      userId: p.user.id,
      userName: p.user.name,
      action: 'UPDATE',
      entity: 'sales',
      entityId: p.bookingId,
      changes: { _context: `Cobro de cargo extra (${result.label}): $${amount.toLocaleString('es-MX')}` },
    });
  }
  return result.income;
}

/** Quitar un cargo (ya no se cobra). Solo si no tiene cobros activos. */
export async function waiveCharge(p: { access: Access; bookingId: string; chargeId: string; user: User }) {
  await findSale(p.bookingId, p.access);
  const charge = await prisma.saleCharge.findFirst({ where: { id: p.chargeId, bookingId: p.bookingId, tenantId: p.access.tenantId } });
  if (!charge) throw new SaleChargeError('Cargo no encontrado', 404);
  if (charge.status === 'WAIVED') throw new SaleChargeError('Ese cargo ya se quitó', 400);
  if (charge.paidAmount > 0.005) throw new SaleChargeError('Ese cargo ya tiene cobros: anúlalos primero en Bancos', 409);
  const updated = await prisma.saleCharge.updateMany({ where: { id: charge.id, paidAmount: { lte: 0.005 }, status: { not: 'WAIVED' } }, data: { status: 'WAIVED' } });
  if (updated.count === 0) throw new SaleChargeError('El cargo cambió: recarga e intenta de nuevo', 409);
  if (p.user) {
    await logAudit({
      tenantId: p.access.tenantId,
      userId: p.user.id,
      userName: p.user.name,
      action: 'UPDATE',
      entity: 'sales',
      entityId: p.bookingId,
      changes: { _context: `Cargo extra quitado: ${charge.description} ($${charge.amount.toLocaleString('es-MX')})` },
    });
  }
}

/**
 * Anula el cobro de un cargo (desde Bancos): cancela el ingreso, regresa el
 * saldo y el cargo vuelve a quedar pendiente por ese monto.
 */
export async function voidChargePayment(p: { tenantId: string; transactionId: string; user: User }) {
  const done = await prisma.$transaction(async (tx) => {
    const t = await tx.bankTransaction.findFirst({ where: { id: p.transactionId, tenantId: p.tenantId, type: 'INCOME', saleChargeId: { not: null } } });
    if (!t) return null;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`sale-charge:${t.saleChargeId}`}))::text AS locked`;
    const claimed = await tx.bankTransaction.updateMany({ where: { id: t.id, status: 'ACTIVE' }, data: { status: 'CANCELLED' } });
    if (claimed.count === 0) return null;
    await tx.bankAccount.update({ where: { id: t.bankAccountId }, data: { currentBalance: { decrement: t.amount } } });
    const charge = await tx.saleCharge.findUnique({ where: { id: t.saleChargeId! } });
    if (charge) {
      const paidAmount = round2(Math.max(0, charge.paidAmount - t.amount));
      await tx.saleCharge.update({
        where: { id: charge.id },
        data: { paidAmount, status: charge.status === 'WAIVED' ? 'WAIVED' : chargeStatusFor(charge.amount, paidAmount) },
      });
    }
    return t;
  });
  if (done && p.user && done.bookingId) {
    await logAudit({
      tenantId: p.tenantId,
      userId: p.user.id,
      userName: p.user.name,
      action: 'UPDATE',
      entity: 'sales',
      entityId: done.bookingId,
      changes: { _context: `Cobro de cargo extra anulado: $${done.amount.toLocaleString('es-MX')}` },
    });
  }
  return done;
}
