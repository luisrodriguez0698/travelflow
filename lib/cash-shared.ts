// Cajas de efectivo: reglas puras (cliente y servidor).
//
// Una caja de efectivo es una cuenta de Bancos con kind = 'CASH'. Si tiene
// responsable (ownerUserId) es el efectivo que trae esa persona; sin
// responsable es la caja de la oficina. El efectivo sale de la caja con una
// "entrega" (corte de caja) que queda en camino hasta que alguien con permiso
// de editar Bancos confirma que lo recibio.
import { z } from 'zod';

export const CASH_KIND = 'CASH';
export const DEFAULT_CASH_ALERT_DAYS = 3;
export const MAX_CASH_ALERT_DAYS = 60;

export const HANDOVER_STATUS = {
  PENDING: { label: 'En camino', tone: 'amber' },
  CONFIRMED: { label: 'Recibido', tone: 'emerald' },
  REJECTED: { label: 'Rechazado', tone: 'red' },
  CANCELLED: { label: 'Cancelado', tone: 'muted' },
} as const;
export type HandoverStatus = keyof typeof HANDOVER_STATUS;

export const handoverInputSchema = z.object({
  fromAccountId: z.string().min(1, 'Elige la caja de donde sale el efectivo'),
  toAccountId: z.string().min(1, 'Elige a dónde entregas el efectivo'),
  amount: z.coerce
    .number({ invalid_type_error: 'Monto inválido' })
    .positive('El monto debe ser mayor a 0')
    .max(10_000_000, 'Monto demasiado alto')
    .transform((n) => Math.round(n * 100) / 100),
  note: z.string().trim().max(200).optional().transform((s) => s || null),
});
export type HandoverInput = z.infer<typeof handoverInputSchema>;

export const cashSettingsSchema = z.object({
  alertDays: z.coerce.number().int().min(1).max(MAX_CASH_ALERT_DAYS),
});

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function isCashAccount(a: { kind?: string | null }) {
  return a.kind === CASH_KIND;
}

/** Nombre de la caja de una persona: "Caja de Ana". */
export function cashBoxName(userName: string | null | undefined) {
  const first = (userName || '').trim().split(/\s+/)[0];
  return first ? `Caja de ${first}` : 'Mi caja de efectivo';
}

/** Lo que se puede entregar: el saldo menos lo que ya va en camino. */
export function availableCash(balance: number, pending: number) {
  return Math.max(0, round2(balance - pending));
}

/** Dias completos que lleva el efectivo en la caja. */
export function heldDays(since: Date | string | null, now: Date = new Date()) {
  if (!since) return 0;
  const ms = now.getTime() - new Date(since).getTime();
  return ms > 0 ? Math.floor(ms / 86_400_000) : 0;
}

/** ¿Ya paso el limite de dias sin entregar? (solo si hay dinero) */
export function isCashOverdue(balance: number, days: number, alertDays: number) {
  return balance > 0.009 && days >= alertDays;
}

/**
 * ¿Puede usar esta cuenta para registrar un cobro? Las cajas de efectivo
 * personales solo las usa su responsable (o quien administra Bancos): asi el
 * efectivo de cada quien queda a su nombre.
 */
export function canUseAccount(
  account: { kind?: string | null; ownerUserId?: string | null },
  user: { userId: string; manager: boolean }
) {
  if (account.kind !== CASH_KIND || !account.ownerUserId) return true;
  return user.manager || account.ownerUserId === user.userId;
}

/** ¿A donde se puede entregar efectivo? A un banco/tarjeta o a la caja de la oficina. */
export function isHandoverDestination(account: { kind?: string | null; ownerUserId?: string | null }) {
  return account.kind !== CASH_KIND || !account.ownerUserId;
}

/** Desde cuando trae el efectivo: el primer ingreso despues de la ultima vez que la caja se vacio. */
export function cashHeldSince(
  movements: { type: string; amount: number; date: Date | string }[],
  balance: number
): Date | null {
  if (balance <= 0.009) return null;
  // De lo mas reciente a lo mas viejo: se "regresa" el saldo hasta llegar a 0
  const sorted = [...movements].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  let running = balance;
  let since: Date | null = null;
  for (const m of sorted) {
    if (running <= 0.009) break;
    if (m.type === 'INCOME') {
      running = round2(running - m.amount);
      since = new Date(m.date);
    } else {
      running = round2(running + m.amount);
    }
  }
  return since;
}

export interface CashBoxDTO {
  id: string;
  name: string;
  ownerUserId: string | null;
  ownerName: string | null;
  mine: boolean;
  balance: number;
  pending: number;
  available: number;
  since: string | null;
  days: number;
  overdue: boolean;
}

export interface HandoverDTO {
  id: string;
  fromAccountId: string;
  fromName: string;
  toAccountId: string;
  toName: string;
  amount: number;
  note: string | null;
  receiptUrl: string | null;
  status: HandoverStatus;
  createdById: string;
  createdByName: string;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  canDecide: boolean;
  canCancel: boolean;
}

export interface CashOverview {
  manager: boolean;
  canCreateBoxes: boolean;
  alertDays: number;
  myBoxId: string | null;
  boxes: CashBoxDTO[];
  handovers: HandoverDTO[];
  destinations: { id: string; name: string; cash: boolean }[];
  /** Usuarios del equipo que aun no tienen caja (para crearlas de un clic) */
  withoutBox: { id: string; name: string }[];
  totals: { held: number; pending: number; overdue: number };
}

/** Apartados que registran cobros: con cualquiera de ellos se puede tener caja de efectivo. */
export const CASH_MODULES = ['bancos', 'ventas', 'cotizaciones', 'proveedores', 'rifas'];

// ─── Corte de caja (reporte por periodo) ───────────────────────────────────

export const MAX_REPORT_DAYS = 366;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Inicio de un dia de Mexico (UTC-6) en UTC. */
export function mxDayStart(day: string) {
  return new Date(`${day}T06:00:00.000Z`);
}

/** Valida el periodo (YYYY-MM-DD, de <= a, maximo un año). */
export function reportRangeError(from: unknown, to: unknown): string | null {
  if (typeof from !== 'string' || typeof to !== 'string' || !DAY_RE.test(from) || !DAY_RE.test(to)) return 'Elige las fechas del corte';
  if (from > to) return 'La fecha inicial debe ser antes de la final';
  const days = (mxDayStart(to).getTime() - mxDayStart(from).getTime()) / 86_400_000;
  if (days > MAX_REPORT_DAYS) return 'El corte puede ser de máximo un año';
  return null;
}

export type CashMovementKind = 'COBRO' | 'INGRESO' | 'ENTREGA' | 'PAGO_PROVEEDOR' | 'EGRESO';

export const CASH_MOVEMENT_LABEL: Record<CashMovementKind, string> = {
  COBRO: 'Cobro',
  INGRESO: 'Ingreso',
  ENTREGA: 'Entrega / traspaso',
  PAGO_PROVEEDOR: 'Pago a proveedor',
  EGRESO: 'Egreso',
};

export function movementKind(m: { type: string; bookingId?: string | null; supplierPayment?: boolean }): CashMovementKind {
  if (m.type === 'INCOME') return m.bookingId ? 'COBRO' : 'INGRESO';
  if (m.type === 'TRANSFER') return 'ENTREGA';
  return m.supplierPayment ? 'PAGO_PROVEEDOR' : 'EGRESO';
}

/**
 * Saldo inicial, movimientos del periodo con saldo acumulado y totales.
 * movements: todos los movimientos activos desde el inicio del periodo hasta hoy.
 */
export function summarizeCashPeriod<T extends { type: string; amount: number; date: Date | string }>(
  movements: T[],
  currentBalance: number,
  periodEnd: Date
) {
  const sign = (m: { type: string }) => (m.type === 'INCOME' ? 1 : -1);
  const sorted = [...movements].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  // Lo que hay hoy menos todo lo que se movio desde el inicio = lo que habia al empezar
  const opening = round2(currentBalance - sorted.reduce((s, m) => s + sign(m) * m.amount, 0));
  let running = opening;
  let totalIn = 0;
  let totalOut = 0;
  const rows: (T & { amountIn: number; amountOut: number; balance: number })[] = [];
  for (const m of sorted) {
    if (new Date(m.date).getTime() >= periodEnd.getTime()) break;
    const isIn = sign(m) > 0;
    running = round2(running + sign(m) * m.amount);
    if (isIn) totalIn += m.amount;
    else totalOut += m.amount;
    rows.push({ ...m, amountIn: isIn ? m.amount : 0, amountOut: isIn ? 0 : m.amount, balance: running });
  }
  return { opening, rows, totalIn: round2(totalIn), totalOut: round2(totalOut), closing: running };
}

export interface CashReportRow {
  id: string;
  date: string;
  kind: CashMovementKind;
  description: string;
  reference: string | null;
  client: string | null;
  folio: string | null;
  method: string | null;
  by: string | null;
  amountIn: number;
  amountOut: number;
  balance: number;
}

export interface CashReport {
  box: { id: string; name: string; ownerName: string | null };
  agency: { name: string; phone: string | null; email: string | null };
  from: string;
  to: string;
  generatedAt: string;
  opening: number;
  totalIn: number;
  totalOut: number;
  closing: number;
  /** Entregas sin confirmar al momento del reporte */
  pending: { amount: number; toName: string; createdAt: string }[];
  rows: CashReportRow[];
}
