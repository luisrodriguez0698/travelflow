// Cajas de efectivo (servidor): crear cajas, entregas de efectivo (corte de
// caja), confirmarlas o rechazarlas y avisar cuando alguien trae efectivo
// demasiados dias. Reglas puras en lib/cash-shared.ts.
import { prisma } from './prisma';
import type { Access } from './access';
import { encrypt } from './encryption';
import { notifyUsers, usersWithPermission, formatMoney } from './activity';
import { publishToTenant } from './realtime';
import { logAudit } from './audit';
import { InsufficientFundsError, debitAccount } from './bank-balance';
import { getFileUrl, putFile, hasPrivateBucket, PRIVATE_CHAT_DIR } from './s3';
import { dayKeyMx, hourMx, shiftDay } from './automations-shared';
import {
  CASH_KIND,
  movementKind,
  mxDayStart,
  reportRangeError,
  summarizeCashPeriod,
  type CashReport,
  availableCash,
  cashBoxName,
  cashHeldSince,
  heldDays,
  isCashOverdue,
  isHandoverDestination,
  round2,
  type CashBoxDTO,
  type CashOverview,
  type HandoverDTO,
  type HandoverInput,
  type HandoverStatus,
} from './cash-shared';

export class CashError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Quien administra el dinero: puede confirmar entregas y ver todas las cajas. */
export const isCashManager = (access: Access) => access.can('bancos', 'edit');

function changed(tenantId: string) {
  publishToTenant(tenantId, 'data-changed', { entity: 'cash' });
  publishToTenant(tenantId, 'data-changed', { entity: 'bank-accounts' });
}

async function userNames(ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter(Boolean))] as string[];
  if (!unique.length) return {} as Record<string, string>;
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, email: true } });
  return Object.fromEntries(users.map((u) => [u.id, u.name || u.email || 'Usuario'])) as Record<string, string>;
}

/** Caja de efectivo de la persona: la crea si no existe (o la reactiva si estaba archivada). */
export async function ensureCashBox(tenantId: string, userId: string): Promise<{ id: string; created: boolean }> {
  const existing = await prisma.bankAccount.findFirst({
    where: { tenantId, kind: CASH_KIND, ownerUserId: userId },
    orderBy: { isActive: 'desc' },
    select: { id: true, isActive: true },
  });
  if (existing) {
    if (!existing.isActive) await prisma.bankAccount.update({ where: { id: existing.id }, data: { isActive: true } });
    return { id: existing.id, created: !existing.isActive };
  }
  const user = await prisma.user.findFirst({ where: { id: userId, tenantId, deletedAt: null }, select: { name: true, email: true } });
  if (!user) throw new CashError('Usuario no encontrado', 404);
  const box = await prisma.bankAccount.create({
    data: {
      tenantId,
      kind: CASH_KIND,
      ownerUserId: userId,
      bankName: 'Efectivo',
      accountNumber: encrypt('EFECTIVO'),
      accountType: 'DEBITO',
      referenceName: cashBoxName(user.name || user.email),
      initialBalance: 0,
      currentBalance: 0,
      shared: false,
      createdBy: userId,
    },
    select: { id: true },
  });
  return { id: box.id, created: true };
}

/** Caja de la oficina (sin responsable): a donde se entrega el efectivo si no va directo al banco. */
export async function ensureOfficeBox(tenantId: string, createdBy: string): Promise<string> {
  const existing = await prisma.bankAccount.findFirst({
    where: { tenantId, kind: CASH_KIND, ownerUserId: null },
    orderBy: { isActive: 'desc' },
    select: { id: true, isActive: true },
  });
  if (existing) {
    if (!existing.isActive) await prisma.bankAccount.update({ where: { id: existing.id }, data: { isActive: true } });
    return existing.id;
  }
  const box = await prisma.bankAccount.create({
    data: {
      tenantId,
      kind: CASH_KIND,
      bankName: 'Efectivo',
      accountNumber: encrypt('CAJA'),
      accountType: 'DEBITO',
      referenceName: 'Caja de la oficina',
      initialBalance: 0,
      currentBalance: 0,
      shared: true,
      createdBy,
    },
    select: { id: true },
  });
  return box.id;
}

/** Crea las cajas que falten: la de la oficina y una por cada persona elegida (o todo el equipo). */
export async function createTeamBoxes(access: Access, userIds?: string[]) {
  if (!access.can('bancos', 'create')) throw new CashError('No tienes permiso para crear cuentas en Bancos', 403);
  await ensureOfficeBox(access.tenantId, access.userId);
  const users = await prisma.user.findMany({
    where: { tenantId: access.tenantId, deletedAt: null, isActive: true, ...(userIds?.length ? { id: { in: userIds } } : {}) },
    select: { id: true },
  });
  let created = 0;
  for (const u of users) {
    const r = await ensureCashBox(access.tenantId, u.id);
    if (r.created) created++;
  }
  changed(access.tenantId);
  return { created };
}

/** Saldo que ya va en camino (entregas pendientes) por caja. */
async function pendingByBox(tenantId: string, boxIds: string[]) {
  if (!boxIds.length) return {} as Record<string, number>;
  const rows = await prisma.cashHandover.groupBy({
    by: ['fromAccountId'],
    where: { tenantId, status: 'PENDING', fromAccountId: { in: boxIds } },
    _sum: { amount: true },
  });
  return Object.fromEntries(rows.map((r) => [r.fromAccountId, round2(r._sum.amount || 0)])) as Record<string, number>;
}

/** Desde cuando trae efectivo cada caja (revisa sus ultimos movimientos). */
async function heldSinceByBox(boxes: { id: string; currentBalance: number }[]) {
  const out: Record<string, Date | null> = {};
  await Promise.all(
    boxes.map(async (b) => {
      if (b.currentBalance <= 0.009) {
        out[b.id] = null;
        return;
      }
      const movements = await prisma.bankTransaction.findMany({
        where: { bankAccountId: b.id, status: 'ACTIVE' },
        orderBy: { date: 'desc' },
        take: 200,
        select: { type: true, amount: true, date: true },
      });
      out[b.id] = cashHeldSince(movements, b.currentBalance);
    })
  );
  return out;
}

async function boxesWithState(tenantId: string, where: object, alertDays: number, me: string | null) {
  const boxes = await prisma.bankAccount.findMany({
    where: { tenantId, kind: CASH_KIND, isActive: true, ...where },
    orderBy: { referenceName: 'asc' },
    select: { id: true, referenceName: true, ownerUserId: true, currentBalance: true },
  });
  const [pending, since, names] = await Promise.all([
    pendingByBox(tenantId, boxes.map((b) => b.id)),
    heldSinceByBox(boxes),
    userNames(boxes.map((b) => b.ownerUserId)),
  ]);
  return boxes.map((b): CashBoxDTO => {
    const balance = round2(b.currentBalance);
    const days = heldDays(since[b.id]);
    return {
      id: b.id,
      name: b.referenceName,
      ownerUserId: b.ownerUserId,
      ownerName: b.ownerUserId ? names[b.ownerUserId] || null : null,
      mine: !!me && b.ownerUserId === me,
      balance,
      pending: pending[b.id] || 0,
      available: availableCash(balance, pending[b.id] || 0),
      since: since[b.id]?.toISOString() ?? null,
      days,
      // La caja de la oficina no "vence": ahi el efectivo ya llego
      overdue: !!b.ownerUserId && isCashOverdue(balance, days, alertDays),
    };
  });
}

/** Todo lo de la pantalla de Efectivo para esta persona. */
export async function cashOverview(access: Access): Promise<CashOverview> {
  const manager = isCashManager(access);
  const tenant = await prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { cashAlertDays: true } });
  const alertDays = tenant?.cashAlertDays ?? 3;

  // Sin permiso de administrar: solo su caja (y la de la oficina si la puede ver en Bancos)
  const boxes = await boxesWithState(access.tenantId, manager ? {} : { ownerUserId: access.userId }, alertDays, access.userId);
  const myBox = boxes.find((b) => b.mine) ?? null;

  const handoverWhere = manager
    ? { tenantId: access.tenantId }
    : { tenantId: access.tenantId, OR: [{ createdById: access.userId }, ...(myBox ? [{ fromAccountId: myBox.id }] : [])] };
  const rows = await prisma.cashHandover.findMany({ where: handoverWhere, orderBy: { createdAt: 'desc' }, take: 60 });
  // Las pendientes primero
  rows.sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING'));

  const accountIds = [...new Set(rows.flatMap((r) => [r.fromAccountId, r.toAccountId]))];
  const [accounts, names] = await Promise.all([
    prisma.bankAccount.findMany({ where: { tenantId: access.tenantId, id: { in: accountIds } }, select: { id: true, referenceName: true, bankName: true } }),
    userNames(rows.flatMap((r) => [r.createdById, r.decidedById])),
  ]);
  const accountName = Object.fromEntries(accounts.map((a) => [a.id, a.bankName === 'Efectivo' ? a.referenceName : `${a.referenceName} · ${a.bankName}`]));
  const handovers = await Promise.all(
    rows.map(async (r): Promise<HandoverDTO> => ({
      id: r.id,
      fromAccountId: r.fromAccountId,
      fromName: accountName[r.fromAccountId] || 'Caja',
      toAccountId: r.toAccountId,
      toName: accountName[r.toAccountId] || 'Cuenta',
      amount: r.amount,
      note: r.note,
      receiptUrl: r.receiptPath ? await getFileUrl(r.receiptPath).catch(() => null) : null,
      status: r.status as HandoverStatus,
      createdById: r.createdById,
      createdByName: names[r.createdById] || 'Usuario',
      decidedByName: r.decidedById ? names[r.decidedById] || null : null,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt.toISOString(),
      canDecide: manager && r.status === 'PENDING',
      canCancel: r.status === 'PENDING' && r.createdById === access.userId,
    }))
  );

  // Destinos: bancos/tarjetas que puede ver + la caja de la oficina
  const destAccounts = await prisma.bankAccount.findMany({
    where: { ...access.bankScope, isActive: true, OR: [{ kind: { not: CASH_KIND } }, { ownerUserId: null }] },
    orderBy: [{ kind: 'asc' }, { referenceName: 'asc' }],
    select: { id: true, referenceName: true, bankName: true, kind: true },
  });
  const officeBox = manager ? null : await prisma.bankAccount.findFirst({ where: { tenantId: access.tenantId, kind: CASH_KIND, ownerUserId: null, isActive: true }, select: { id: true, referenceName: true, bankName: true, kind: true } });
  const destinations = [...destAccounts, ...(officeBox && !destAccounts.some((d) => d.id === officeBox.id) ? [officeBox] : [])].map((a) => ({
    id: a.id,
    name: a.kind === CASH_KIND ? a.referenceName : `${a.referenceName} · ${a.bankName}`,
    cash: a.kind === CASH_KIND,
  }));

  let withoutBox: { id: string; name: string }[] = [];
  if (manager) {
    const owners = new Set(boxes.map((b) => b.ownerUserId).filter(Boolean));
    const team = await prisma.user.findMany({ where: { tenantId: access.tenantId, deletedAt: null, isActive: true }, select: { id: true, name: true, email: true }, orderBy: { name: 'asc' } });
    withoutBox = team.filter((u) => !owners.has(u.id)).map((u) => ({ id: u.id, name: u.name || u.email || 'Usuario' }));
  }

  const personal = boxes.filter((b) => b.ownerUserId);
  return {
    manager,
    canCreateBoxes: access.can('bancos', 'create'),
    alertDays,
    myBoxId: myBox?.id ?? null,
    boxes,
    handovers,
    destinations,
    withoutBox,
    totals: {
      held: round2(personal.reduce((s, b) => s + b.balance, 0)),
      pending: round2(personal.reduce((s, b) => s + b.pending, 0)),
      overdue: personal.filter((b) => b.overdue).length,
    },
  };
}

const RECEIPT_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

/** Revisa que el archivo sea de verdad lo que dice (firma de bytes). */
export function receiptKind(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp';
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'application/pdf';
  return null;
}

/** Corte de caja: entrega efectivo al banco o a la caja de la oficina. */
export async function createHandover(access: Access, input: HandoverInput, receipt?: Uint8Array | null) {
  const manager = isCashManager(access);
  if (input.fromAccountId === input.toAccountId) throw new CashError('El destino debe ser otra cuenta');
  const from = await prisma.bankAccount.findFirst({
    where: { id: input.fromAccountId, tenantId: access.tenantId, kind: CASH_KIND, isActive: true },
    select: { id: true, referenceName: true, ownerUserId: true, currentBalance: true },
  });
  if (!from) throw new CashError('Caja de efectivo no encontrada', 404);
  if (!manager && from.ownerUserId !== access.userId) throw new CashError('Solo puedes entregar el efectivo de tu caja', 403);
  const to = await prisma.bankAccount.findFirst({
    where: { id: input.toAccountId, tenantId: access.tenantId, isActive: true },
    select: { id: true, referenceName: true, kind: true, ownerUserId: true, shared: true, createdBy: true },
  });
  if (!to || !isHandoverDestination(to)) throw new CashError('Elige un banco, una tarjeta o la caja de la oficina', 400);

  const pending = (await pendingByBox(access.tenantId, [from.id]))[from.id] || 0;
  const available = availableCash(from.currentBalance, pending);
  if (input.amount > available + 0.009) {
    throw new CashError(
      pending > 0
        ? `Solo puedes entregar ${formatMoney(available)} (${formatMoney(pending)} ya van en camino)`
        : `En la caja solo hay ${formatMoney(available)}`
    );
  }

  let receiptPath: string | null = null;
  if (receipt && receipt.length) {
    if (receipt.length > 8 * 1024 * 1024) throw new CashError('La foto no debe pasar de 8 MB');
    const mime = receiptKind(receipt);
    if (!mime) throw new CashError('Sube una foto (JPG, PNG, WEBP) o un PDF');
    if (!hasPrivateBucket()) throw new CashError('El almacenamiento privado no está configurado: registra la entrega sin foto', 503);
    receiptPath = `tenants/${access.tenantId}/${PRIVATE_CHAT_DIR}/cash/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${RECEIPT_TYPES[mime]}`;
    await putFile(receiptPath, receipt, mime);
  }

  const handover = await prisma.cashHandover.create({
    data: {
      tenantId: access.tenantId,
      fromAccountId: from.id,
      toAccountId: to.id,
      amount: input.amount,
      note: input.note,
      receiptPath,
      createdById: access.userId,
    },
  });

  const me = (await userNames([access.userId]))[access.userId] || 'Alguien';
  await logAudit({ tenantId: access.tenantId, userId: access.userId, userName: me, action: 'CREATE', entity: 'cash_handovers', entityId: handover.id, changes: { amount: input.amount, from: from.referenceName, to: to.referenceName } });

  // Quien administra el dinero no necesita que otro le confirme: se aplica de una vez
  if (manager) return decideHandover(access, handover.id, 'confirm', null);

  const managers = (await usersWithPermission(access.tenantId, 'bancos', 'edit')).filter((id) => id !== access.userId);
  await notifyUsers({
    tenantId: access.tenantId,
    actorName: me,
    userIds: managers,
    type: 'BANK_INCOME',
    title: 'Entrega de efectivo por confirmar',
    body: `${me} entregó ${formatMoney(input.amount)} en efectivo a ${to.referenceName}. Confirma cuando lo recibas.`,
    url: '/efectivo',
  });
  changed(access.tenantId);
  return { id: handover.id, status: 'PENDING' as HandoverStatus };
}

/** Confirmar (hace el traspaso en Bancos) o rechazar una entrega en camino. */
export async function decideHandover(access: Access, id: string, decision: 'confirm' | 'reject', note: string | null) {
  if (!isCashManager(access)) throw new CashError('Solo quien administra Bancos puede confirmar entregas', 403);
  const status: HandoverStatus = decision === 'confirm' ? 'CONFIRMED' : 'REJECTED';
  const cleanNote = note?.trim().slice(0, 200) || null;

  const result = await prisma.$transaction(async (tx) => {
    const claimed = await tx.cashHandover.updateMany({
      where: { id, tenantId: access.tenantId, status: 'PENDING' },
      data: { status, decidedById: access.userId, decidedAt: new Date(), decisionNote: cleanNote },
    });
    if (!claimed.count) throw new CashError('Esta entrega ya se resolvió', 409);
    const h = await tx.cashHandover.findUniqueOrThrow({ where: { id } });
    if (decision === 'reject') return { h, transactionId: null as string | null };

    const [from, to] = await Promise.all([
      tx.bankAccount.findFirst({ where: { id: h.fromAccountId, tenantId: access.tenantId }, select: { referenceName: true, currentBalance: true, isActive: true } }),
      tx.bankAccount.findFirst({ where: { id: h.toAccountId, tenantId: access.tenantId }, select: { referenceName: true, isActive: true } }),
    ]);
    if (!from || !to || !to.isActive) throw new CashError('La cuenta de la entrega ya no existe o está archivada', 409);
    if (from.currentBalance + 0.009 < h.amount) throw new CashError(`La caja solo tiene ${formatMoney(from.currentBalance)}: rechaza la entrega o corrige el monto`, 409);

    const description = `Entrega de efectivo · ${from.referenceName}${h.note ? ` · ${h.note}` : ''}`;
    const out = await tx.bankTransaction.create({
      data: {
        tenantId: access.tenantId,
        bankAccountId: h.fromAccountId,
        type: 'TRANSFER',
        amount: h.amount,
        description,
        reference: h.note,
        destinationAccountId: h.toAccountId,
        createdBy: h.createdById,
        paymentMethod: 'CASH',
      },
    });
    await tx.bankTransaction.create({
      data: {
        tenantId: access.tenantId,
        bankAccountId: h.toAccountId,
        type: 'INCOME',
        amount: h.amount,
        description: `Transferencia desde ${from.referenceName}${h.note ? ` · ${h.note}` : ''}`,
        reference: h.note,
        createdBy: access.userId,
        paymentMethod: 'CASH',
      },
    });
    // Solo si todavia alcanza (algo pudo gastar el efectivo al mismo tiempo)
    await debitAccount(tx, h.fromAccountId, h.amount, from.referenceName);
    await tx.bankAccount.update({ where: { id: h.toAccountId }, data: { currentBalance: { increment: h.amount } } });
    await tx.cashHandover.update({ where: { id }, data: { transactionId: out.id } });
    return { h, transactionId: out.id as string | null };
  }).catch((e) => {
    if (e instanceof InsufficientFundsError) throw new CashError(`${e.message}: rechaza la entrega o corrige el monto`, 409);
    throw e;
  });

  const { h } = result;
  const me = (await userNames([access.userId]))[access.userId] || 'Alguien';
  await logAudit({ tenantId: access.tenantId, userId: access.userId, userName: me, action: 'UPDATE', entity: 'cash_handovers', entityId: id, changes: { status, amount: h.amount } });
  if (h.createdById !== access.userId) {
    await notifyUsers({
      tenantId: access.tenantId,
      actorName: me,
      userIds: [h.createdById],
      type: 'BANK_INCOME',
      title: decision === 'confirm' ? 'Recibieron tu efectivo' : 'Entrega de efectivo rechazada',
      body:
        decision === 'confirm'
          ? `${me} confirmó que recibió ${formatMoney(h.amount)}. Ya salió de tu caja.`
          : `${me} rechazó tu entrega de ${formatMoney(h.amount)}${cleanNote ? `: ${cleanNote}` : ''}. El efectivo sigue en tu caja.`,
      url: '/efectivo',
    });
  }
  changed(access.tenantId);
  return { id, status };
}

/** Quien hizo la entrega puede cancelarla mientras siga en camino. */
export async function cancelHandover(access: Access, id: string) {
  const r = await prisma.cashHandover.updateMany({
    where: { id, tenantId: access.tenantId, createdById: access.userId, status: 'PENDING' },
    data: { status: 'CANCELLED', decidedAt: new Date(), decidedById: access.userId },
  });
  if (!r.count) throw new CashError('Esta entrega ya no se puede cancelar', 409);
  changed(access.tenantId);
  return { id, status: 'CANCELLED' as HandoverStatus };
}

/** Corte de caja de una caja en un periodo (dias de Mexico, ambos incluidos). */
export async function cashReport(access: Access, boxId: string, from: string, to: string): Promise<CashReport> {
  const rangeError = reportRangeError(from, to);
  if (rangeError) throw new CashError(rangeError);
  const box = await prisma.bankAccount.findFirst({
    where: { id: boxId, tenantId: access.tenantId, kind: CASH_KIND },
    select: { id: true, referenceName: true, ownerUserId: true, currentBalance: true },
  });
  if (!box) throw new CashError('Caja no encontrada', 404);
  // Sin permiso de administrar: solo el corte de su propia caja
  if (!isCashManager(access) && box.ownerUserId !== access.userId) throw new CashError('Solo puedes ver el corte de tu caja', 403);

  const start = mxDayStart(from);
  const end = mxDayStart(shiftDay(to, 1));
  const [movements, tenant, pendingRows] = await Promise.all([
    prisma.bankTransaction.findMany({
      where: { bankAccountId: box.id, status: 'ACTIVE', date: { gte: start } },
      orderBy: { date: 'asc' },
      take: 5000,
      select: {
        id: true,
        type: true,
        amount: true,
        date: true,
        description: true,
        reference: true,
        paymentMethod: true,
        createdBy: true,
        bookingId: true,
        booking: { select: { client: { select: { fullName: true } } } },
        supplierPayment: { select: { id: true } },
      },
    }),
    prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { name: true, phone: true, email: true } }),
    prisma.cashHandover.findMany({
      where: { tenantId: access.tenantId, fromAccountId: box.id, status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      select: { amount: true, toAccountId: true, createdAt: true },
    }),
  ]);

  const summary = summarizeCashPeriod(movements, box.currentBalance, end);
  const [names, dests] = await Promise.all([
    userNames([box.ownerUserId, ...summary.rows.map((r) => r.createdBy)]),
    prisma.bankAccount.findMany({ where: { tenantId: access.tenantId, id: { in: pendingRows.map((p) => p.toAccountId) } }, select: { id: true, referenceName: true } }),
  ]);
  const destName = Object.fromEntries(dests.map((d) => [d.id, d.referenceName]));

  return {
    box: { id: box.id, name: box.referenceName, ownerName: box.ownerUserId ? names[box.ownerUserId] || null : null },
    agency: { name: tenant?.name || 'Agencia', phone: tenant?.phone || null, email: tenant?.email || null },
    from,
    to,
    generatedAt: new Date().toISOString(),
    opening: summary.opening,
    totalIn: summary.totalIn,
    totalOut: summary.totalOut,
    closing: summary.closing,
    pending: pendingRows.map((p) => ({ amount: p.amount, toName: destName[p.toAccountId] || 'Cuenta', createdAt: p.createdAt.toISOString() })),
    rows: summary.rows.map((r) => ({
      id: r.id,
      date: r.date.toISOString(),
      kind: movementKind({ type: r.type, bookingId: r.bookingId, supplierPayment: !!r.supplierPayment }),
      description: r.description,
      reference: r.reference,
      client: r.booking?.client?.fullName ?? null,
      folio: r.bookingId ? r.bookingId.slice(-8).toUpperCase() : null,
      method: r.paymentMethod,
      by: r.createdBy ? names[r.createdBy] || null : null,
      amountIn: r.amountIn,
      amountOut: r.amountOut,
      balance: r.balance,
    })),
  };
}

export async function setCashAlertDays(access: Access, days: number) {
  if (!isCashManager(access)) throw new CashError('Sin permiso', 403);
  await prisma.tenant.update({ where: { id: access.tenantId }, data: { cashAlertDays: days } });
  changed(access.tenantId);
}

/**
 * Aviso diario (desde las 9 am): quien trae efectivo mas dias de los
 * permitidos recibe un recordatorio y quien administra Bancos, el resumen.
 */
export async function runCashAlerts(now = new Date()) {
  if (hourMx(now) < 9) return;
  const today = dayKeyMx(now);
  const boxes = await prisma.bankAccount.findMany({
    where: { kind: CASH_KIND, isActive: true, ownerUserId: { not: null }, currentBalance: { gt: 0.009 } },
    select: { id: true, tenantId: true, ownerUserId: true, referenceName: true, currentBalance: true },
  });
  const byTenant = new Map<string, typeof boxes>();
  for (const b of boxes) byTenant.set(b.tenantId, [...(byTenant.get(b.tenantId) ?? []), b]);

  for (const [tenantId, list] of byTenant) {
    try {
      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { cashAlertDays: true, cashAlertedDay: true, isDemo: true } });
      if (!tenant || tenant.isDemo || tenant.cashAlertedDay === today) continue;
      const since = await heldSinceByBox(list);
      const overdue = list
        .map((b) => ({ ...b, days: heldDays(since[b.id], now) }))
        .filter((b) => isCashOverdue(b.currentBalance, b.days, tenant.cashAlertDays));
      // Se marca el dia aunque no haya nada: asi se revisa una vez al dia por agencia
      const claimed = await prisma.tenant.updateMany({
        where: { id: tenantId, OR: [{ cashAlertedDay: null }, { cashAlertedDay: { not: today } }] },
        data: { cashAlertedDay: today },
      });
      if (!claimed.count || !overdue.length) continue;

      for (const b of overdue) {
        await notifyUsers({
          tenantId,
          actorName: 'NIIX',
          userIds: [b.ownerUserId!],
          type: 'BANK_INCOME',
          title: 'Tienes efectivo por entregar',
          body: `Traes ${formatMoney(b.currentBalance)} en efectivo desde hace ${b.days} días. Entrégalo al banco o a la oficina.`,
          url: '/efectivo',
        });
      }
      const names = await userNames(overdue.map((b) => b.ownerUserId));
      const managers = await usersWithPermission(tenantId, 'bancos', 'edit');
      const total = round2(overdue.reduce((s, b) => s + b.currentBalance, 0));
      await notifyUsers({
        tenantId,
        actorName: 'NIIX',
        userIds: managers.filter((id) => !overdue.some((b) => b.ownerUserId === id)),
        type: 'BANK_INCOME',
        title: 'Efectivo sin entregar',
        body: `${formatMoney(total)} en efectivo lleva más de ${tenant.cashAlertDays} días con ${overdue.map((b) => names[b.ownerUserId!] || b.referenceName).join(', ')}.`,
        url: '/efectivo',
      });
    } catch (error) {
      console.error('Cash alerts failed for tenant', tenantId, error);
    }
  }
}
