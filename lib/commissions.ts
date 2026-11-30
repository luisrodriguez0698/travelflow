import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import type { Access } from '@/lib/access';

// Comisiones de agentes. No se guardan "calculadas": se obtienen de las ventas
// + la regla de cada agente (AgentPaySetting) + los ajustes por venta, y lo
// pagado sale de CommissionPayoutItem. Asi, si cambia un precio o se cancela una
// venta, la comision se recalcula sola.

import type { AgentSummary, CommissionBase, CommissionRow, CommissionStatus, EarnedWhen, SalaryFrequency } from '@/lib/commission-rules';
import { NO_PROFIT_REASON } from '@/lib/commission-rules';

export * from '@/lib/commission-rules';

const round2 = (n: number) => Math.round(n * 100) / 100;
const dayStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');

export const paySettingSchema = z.object({
  userId: z.string().min(1),
  baseSalary: z.number().min(0).max(10_000_000),
  salaryFrequency: z.enum(['SEMANAL', 'QUINCENAL', 'MENSUAL']),
  commissionRate: z.number().min(0).max(100),
  commissionBase: z.enum(['PROFIT', 'SALE']),
  earnedWhen: z.enum(['PAID', 'PROPORTIONAL', 'SALE']),
  startDate: dayStr,
  isActive: z.boolean(),
  notes: z.string().max(1000).optional().nullable(),
});

export const overrideSchema = z.object({
  bookingId: z.string().min(1),
  // null en ambos = quitar el ajuste (vuelve a la regla del agente)
  rate: z.number().min(0).max(100).nullable(),
  amount: z.number().min(0).max(10_000_000).nullable(),
  note: z.string().max(500).optional().nullable(),
});

export const payoutSchema = z.object({
  userId: z.string().min(1),
  items: z.array(z.object({ bookingId: z.string().min(1), amount: z.number() })).max(500),
  salaryAmount: z.number().min(0).max(10_000_000),
  bonusAmount: z.number().min(0).max(10_000_000),
  deductionAmount: z.number().min(0).max(10_000_000),
  bankAccountId: z.string().min(1).nullable(),
  paidAt: dayStr.optional(),
  notes: z.string().max(1000).optional().nullable(),
  /** Comisiones que ya se pagaron antes de usar el modulo: no mueve Bancos */
  previous: z.boolean().optional(),
});

/** "2026-11-25" -> Date a las 12:00 de Mexico (no se corre de dia por la zona horaria) */
export const dayToDate = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 18));
};

function statusOf(r: { cancelled: boolean; excluded: boolean; commission: number; earned: number; paid: number; pending: number }): CommissionStatus {
  if (r.cancelled) return r.paid > 0.01 ? 'CLAWBACK' : 'CANCELLED';
  if (r.pending < -0.01) return 'CLAWBACK';
  if (r.excluded) return 'EXCLUDED';
  if (r.earned <= 0.01) return 'WAITING';
  if (r.paid >= r.commission - 0.01) return 'PAID';
  if (r.earned < r.commission - 0.01) return 'PARTIAL';
  return 'EARNED';
}

/**
 * Comisiones de las ventas de los agentes con regla configurada.
 * Con "solo lo mio" solo las del usuario. `userId` filtra a un agente.
 */
/** 00:00 (Mexico) del dia 1 del mes actual */
export function currentMonthStart(now: Date = new Date()) {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit' })
    .format(now)
    .split('-')
    .map(Number);
  return new Date(Date.UTC(y, m - 1, 1, 6));
}

/**
 * Comisiones de las ventas de los agentes con regla configurada.
 * Con "solo lo mio" solo las del usuario. `userId` filtra a un agente.
 *
 * La fecha "desde" de cada agente depende de cuando se gana la comision:
 *  - Al vender: cuentan las ventas registradas desde esa fecha.
 *  - Cuando el cliente liquida: cuentan las ventas que se liquidan desde esa
 *    fecha (aunque se hayan vendido antes) y las que siguen pendientes.
 *  - Segun lo cobrado: cuentan los abonos cobrados desde esa fecha.
 * Cada comision se asigna al mes en que se gana (earnedAt / earnedInMonth).
 */
export async function computeCommissions(access: Access, opts: { userId?: string; monthStart?: Date } = {}) {
  const onlyUser = access.ownOnly ? access.userId : opts.userId;
  const monthStart = opts.monthStart ?? currentMonthStart();
  const monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1, 6));
  const settings = await prisma.agentPaySetting.findMany({
    where: { tenantId: access.tenantId, ...(onlyUser && { userId: onlyUser }) },
  });
  const settingByUser = new Map(settings.map((s) => [s.userId, s]));

  const agentConditions = settings.map((s) =>
    s.earnedWhen === 'SALE'
      ? { createdBy: s.userId, saleDate: { gte: s.startDate } }
      : {
          createdBy: s.userId,
          OR: [
            { saleDate: { gte: s.startDate } },
            { status: 'ACTIVE' }, // aun no se liquida: se ganara despues
            { bankTransactions: { some: { type: 'INCOME', status: 'ACTIVE', date: { gte: s.startDate } } } },
          ],
        }
  );
  const paidBookingIds = (
    await prisma.commissionPayoutItem.findMany({
      where: { payout: { tenantId: access.tenantId, status: 'ACTIVE', ...(onlyUser && { userId: onlyUser }) } },
      select: { bookingId: true },
      distinct: ['bookingId'],
    })
  ).map((i) => i.bookingId);

  if (agentConditions.length === 0 && paidBookingIds.length === 0) return { rows: [] as CommissionRow[], settingByUser };

  const bookings = await prisma.booking.findMany({
    where: {
      tenantId: access.tenantId,
      type: 'SALE',
      OR: [...agentConditions, ...(paidBookingIds.length ? [{ id: { in: paidBookingIds } }] : [])],
    },
    select: {
      id: true,
      createdBy: true,
      saleDate: true,
      totalPrice: true,
      netCost: true,
      status: true,
      downPayment: true,
      client: { select: { fullName: true } },
      payments: { select: { paidAmount: true, paidDate: true } },
      // Cobros con su fecha (anticipo y abonos que entraron a Bancos)
      bankTransactions: { where: { type: 'INCOME', status: 'ACTIVE' }, select: { date: true, amount: true } },
      commissionOverride: { select: { rate: true, amount: true, note: true } },
      commissionItems: { where: { payout: { status: 'ACTIVE' } }, select: { amount: true, payout: { select: { userId: true } } } },
    },
    orderBy: { saleDate: 'desc' },
  });

  const rows: CommissionRow[] = [];
  for (const b of bookings) {
    const agentId = b.createdBy || b.commissionItems[0]?.payout.userId || '';
    if (!agentId || (onlyUser && agentId !== onlyUser)) continue;
    const setting = settingByUser.get(agentId);
    const cancelled = b.status === 'CANCELLED';
    const total = b.totalPrice;
    const cost = b.netCost;
    const base = setting?.commissionBase === 'SALE' ? total : Math.max(0, total - cost);
    const when = setting?.earnedWhen ?? 'PAID';
    const startDate = setting?.startDate ?? new Date(8.64e15);

    // ─── Linea de tiempo de cobros ───
    const collected = (b.downPayment || 0) + b.payments.reduce((t, p) => t + (p.paidAmount || 0), 0);
    const fullyPaid = b.status === 'COMPLETED' || total <= 0 || collected >= total - 0.01;
    const collectedPct = fullyPaid ? 1 : Math.min(1, collected / total);
    const events = b.bankTransactions.map((t) => ({ date: t.date, amount: t.amount })).sort((x, y) => x.date.getTime() - y.date.getTime());
    const known = events.reduce((t, e) => t + e.amount, 0);
    const target = fullyPaid ? total : collected;
    if (target - known > 0.01) {
      // Lo cobrado sin movimiento en Bancos: a la fecha del ultimo abono liquidado o de la venta
      const lastPaid = b.payments.map((p) => p.paidDate).filter((d): d is Date => !!d).sort((x, y) => y.getTime() - x.getTime())[0];
      events.push({ date: fullyPaid && lastPaid ? lastPaid : b.saleDate, amount: target - known });
      events.sort((x, y) => x.date.getTime() - y.date.getTime());
    }
    // Fecha en que el cliente termino de pagar
    let paidOffAt: Date | null = null;
    if (fullyPaid) {
      let acc = 0;
      for (const e of events) {
        acc += e.amount;
        if (acc >= total - 0.01) {
          paidOffAt = e.date;
          break;
        }
      }
      paidOffAt = paidOffAt ?? events[events.length - 1]?.date ?? b.saleDate;
    }
    const cobradoDesde = (from: Date, to?: Date) =>
      Math.min(total, events.filter((e) => e.date >= from && (!to || e.date < to)).reduce((t, e) => t + e.amount, 0));

    // ─── ¿Entra esta venta? ───
    const soldInRange = b.saleDate >= startDate;
    const inRange =
      !!setting &&
      (when === 'SALE'
        ? soldInRange
        : when === 'PAID'
          ? soldInRange || !fullyPaid || (paidOffAt !== null && paidOffAt >= startDate)
          : soldInRange || !fullyPaid || cobradoDesde(startDate) > 0.01);

    // ─── ¿Lleva comision? ───
    // "Sin comision" manual = ajuste con monto 0. Si la venta no deja ganancia tampoco
    // lleva comision (aunque se pague sobre el total), salvo que se ajuste a mano.
    const ov = b.commissionOverride;
    const manualExcluded = ov?.amount === 0;
    const manualCommission = !!ov && !manualExcluded && (ov.amount != null || ov.rate != null);
    const noProfit = total > 0 && total - cost <= 0.005;
    const excludedReason = cancelled
      ? null
      : manualExcluded
        ? ov?.note?.trim() || 'Sin comisión'
        : noProfit && !manualCommission
          ? NO_PROFIT_REASON
          : null;
    const excluded = excludedReason !== null;

    const rate = excluded ? 0 : ov?.rate ?? (inRange ? setting!.commissionRate : 0);
    const commission =
      cancelled || excluded ? 0 : round2(ov?.amount ?? (inRange || ov?.rate != null ? (base * rate) / 100 : 0));

    // ─── Lo ganado y cuando ───
    let earned = 0;
    let earnedAt: Date | null = null;
    let earnedInMonth = 0;
    if (!cancelled && commission > 0) {
      if (when === 'SALE') {
        earned = commission;
        earnedAt = b.saleDate;
        if (b.saleDate >= monthStart && b.saleDate < monthEnd) earnedInMonth = commission;
      } else if (when === 'PAID') {
        if (fullyPaid) {
          earned = commission;
          earnedAt = paidOffAt;
          if (paidOffAt && paidOffAt >= monthStart && paidOffAt < monthEnd) earnedInMonth = commission;
        }
      } else if (total > 0) {
        // Segun lo cobrado: solo los abonos desde la fecha de inicio (o todo si se vendio despues)
        const from = soldInRange ? new Date(0) : startDate;
        earned = commission * Math.min(1, cobradoDesde(from) / total);
        earnedAt = events.filter((e) => e.date >= from).pop()?.date ?? null;
        const monthFrom = monthStart > from ? monthStart : from;
        earnedInMonth = commission * Math.min(1, cobradoDesde(monthFrom, monthEnd) / total);
      }
    }
    earned = round2(earned);
    const paid = round2(b.commissionItems.reduce((t, i) => t + i.amount, 0));
    const pending = round2(earned - paid);
    // Las ventas sin comision se muestran (para saber por que), si son del agente con regla
    if (commission === 0 && paid === 0 && !(excluded && (inRange || manualExcluded))) continue;

    rows.push({
      bookingId: b.id,
      folio: b.id.slice(-8).toUpperCase(),
      client: b.client?.fullName ?? 'Cliente',
      saleDate: b.saleDate.toISOString(),
      agentId,
      total: round2(total),
      cost: round2(cost),
      baseAmount: round2(base),
      rate,
      commission,
      collectedPct: Math.round(collectedPct * 100),
      earned,
      earnedAt: earnedAt ? earnedAt.toISOString() : null,
      earnedInMonth: round2(earnedInMonth),
      paid,
      pending,
      status: statusOf({ cancelled, excluded, commission, earned, paid, pending }),
      cancelled,
      excludedReason,
      override: b.commissionOverride,
    });
  }
  return { rows, settingByUser };
}

/** Resumen por agente (todos los usuarios activos de la agencia, o solo el propio). */
export async function agentSummaries(access: Access, monthStart: Date): Promise<{ agents: AgentSummary[]; rows: CommissionRow[] }> {
  const { rows, settingByUser } = await computeCommissions(access, { monthStart });
  const users = await prisma.user.findMany({
    where: { tenantId: access.tenantId, deletedAt: null, ...(access.ownOnly && { id: access.userId }) },
    select: { id: true, name: true, email: true, avatar: true, isActive: true },
    orderBy: { name: 'asc' },
  });
  const lastPayouts = await prisma.commissionPayout.groupBy({
    by: ['userId'],
    where: { tenantId: access.tenantId, status: 'ACTIVE' },
    _max: { paidAt: true },
  });
  const lastByUser = new Map(lastPayouts.map((p) => [p.userId, p._max.paidAt]));

  const agents: AgentSummary[] = users
    // Usuarios inactivos solo si tienen algo de comisiones
    .filter((u) => u.isActive || settingByUser.has(u.id) || rows.some((r) => r.agentId === u.id))
    .map((u) => {
      const mine = rows.filter((r) => r.agentId === u.id);
      const s = settingByUser.get(u.id);
      const sum = (f: (r: CommissionRow) => number) => round2(mine.reduce((t, r) => t + f(r), 0));
      return {
        userId: u.id,
        name: u.name?.trim() || u.email.split('@')[0],
        avatar: u.avatar,
        setting: s
          ? {
              baseSalary: s.baseSalary,
              salaryFrequency: s.salaryFrequency as SalaryFrequency,
              commissionRate: s.commissionRate,
              commissionBase: s.commissionBase as CommissionBase,
              earnedWhen: s.earnedWhen as EarnedWhen,
              startDate: s.startDate.toISOString().slice(0, 10),
              isActive: s.isActive,
              notes: s.notes,
            }
          : null,
        salesCount: mine.filter((r) => !r.cancelled && !r.excludedReason).length,
        generated: sum((r) => r.commission),
        earned: sum((r) => r.earned),
        paid: sum((r) => r.paid),
        pending: sum((r) => Math.max(0, r.pending)),
        toDeduct: sum((r) => Math.max(0, -r.pending)),
        waiting: sum((r) => Math.max(0, r.commission - r.earned)),
        monthEarned: sum((r) => r.earnedInMonth),
        lastPayoutAt: lastByUser.get(u.id)?.toISOString() ?? null,
      };
    });
  return { agents, rows };
}

/** Comision ganada en el mes (para la utilidad neta del Dashboard). */
export async function monthCommissions(access: Access, monthStart: Date) {
  const { rows } = await computeCommissions(access, { monthStart });
  return round2(rows.reduce((t, r) => t + r.earnedInMonth, 0));
}
