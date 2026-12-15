// Explica el plan de pagos con los cobros reales: que abono cubrio cada cuota y
// si el cliente va al corriente, adelantado o atrasado. Es solo lectura: no
// cambia lo guardado (paidAmount de cada cuota), solo lo reparte para mostrarlo.
// Sirve en el servidor y en el navegador (sin prisma).

const round2 = (n: number) => Math.round(n * 100) / 100;
const EPS = 0.01;

export interface ReceivedPayment {
  /** Id del cobro (opcional): permite saber a que cuotas se aplico */
  id?: string;
  /** Fecha en que entro el dinero (ISO) */
  date: string;
  amount: number;
  kind: 'anticipo' | 'contado' | 'abono';
}

export interface PlanRow {
  paymentNumber: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
}

export interface CoverPiece {
  sourceId?: string;
  date: string;
  amount: number;
}

export type CoverState = 'paid' | 'partial' | 'overdue' | 'pending';

export interface CoveredRow {
  paymentNumber: number;
  /** Abonos (fecha y monto) que cubren esta cuota, en orden */
  pieces: CoverPiece[];
  /** Dia en que la cuota quedo completa */
  completedOn: string | null;
  /** Se completo despues de su vencimiento */
  paidLate: boolean;
  /** Se completo antes de su vencimiento (pago adelantado) */
  paidEarly: boolean;
  state: CoverState;
  pending: number;
}

export interface PlanStanding {
  /** Lo que el plan pedia tener pagado a hoy */
  expected: number;
  /** Lo abonado al plan (sin anticipo) */
  paid: number;
  /** paid - expected: positivo = adelantado, negativo = atrasado */
  diff: number;
  status: 'settled' | 'ahead' | 'on-track' | 'behind';
  overdueCount: number;
  overdueAmount: number;
  /** Proxima cuota con saldo */
  next: { paymentNumber: number; dueDate: string; pending: number } | null;
}

const dayKey = (d: string | Date) => new Date(d).toISOString().slice(0, 10);

/**
 * Reparte los abonos (por fecha, el mas antiguo primero) sobre las cuotas en
 * orden, usando como tope lo que cada cuota tiene abonado. Asi las piezas
 * siempre suman lo guardado y nunca contradicen las columnas Abonado/Pendiente.
 */
export function coverPlan(plans: PlanRow[], received: ReceivedPayment[], now = new Date()): CoveredRow[] {
  const queue = received
    .filter((r) => r.kind === 'abono' && r.amount > 0)
    .map((r) => ({ id: r.id, date: r.date, left: round2(r.amount) }))
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const today = dayKey(now);
  let qi = 0;

  return [...plans]
    .sort((a, b) => a.paymentNumber - b.paymentNumber)
    .map((p) => {
      const pieces: CoverPiece[] = [];
      let need = round2(Math.min(p.paidAmount || 0, p.amount));
      while (need > EPS && qi < queue.length) {
        const take = round2(Math.min(need, queue[qi].left));
        pieces.push({ sourceId: queue[qi].id, date: queue[qi].date, amount: take });
        need = round2(need - take);
        queue[qi].left = round2(queue[qi].left - take);
        if (queue[qi].left <= EPS) qi++;
      }
      const pending = round2(Math.max(0, p.amount - (p.paidAmount || 0)));
      const done = pending <= EPS;
      // Si faltan cobros para explicar lo guardado (datos viejos), no se inventa fecha
      const explained = need <= EPS;
      const completedOn = done && explained && pieces.length ? pieces[pieces.length - 1].date : null;
      const due = dayKey(p.dueDate);
      const state: CoverState = done ? 'paid' : due < today ? 'overdue' : (p.paidAmount || 0) > EPS ? 'partial' : 'pending';
      return {
        paymentNumber: p.paymentNumber,
        pieces,
        completedOn,
        paidLate: !!completedOn && dayKey(completedOn) > due,
        paidEarly: !!completedOn && dayKey(completedOn) < due,
        state,
        pending,
      };
    });
}

export interface AbonoPreview {
  rows: { paymentNumber: number; take: number; completes: boolean; leftAfter: number }[];
  /** Parte del monto que ya no cabe en el plan (mayor al saldo) */
  excess: number;
}

/** Como se repartiria un abono nuevo: siempre desde la cuota mas antigua con saldo. */
export function previewAbono(plans: PlanRow[], amount: number): AbonoPreview {
  let left = round2(amount > 0 ? amount : 0);
  const rows: AbonoPreview['rows'] = [];
  for (const p of [...plans].sort((a, b) => a.paymentNumber - b.paymentNumber)) {
    if (left <= EPS) break;
    const pending = round2(p.amount - (p.paidAmount || 0));
    if (pending <= EPS) continue;
    const take = round2(Math.min(left, pending));
    rows.push({ paymentNumber: p.paymentNumber, take, completes: take >= pending - EPS, leftAfter: round2(pending - take) });
    left = round2(left - take);
  }
  return { rows, excess: left > EPS ? left : 0 };
}

/** Como va el cliente contra su plan a hoy. */
export function planStanding(plans: PlanRow[], now = new Date()): PlanStanding {
  const today = dayKey(now);
  const sorted = [...plans].sort((a, b) => a.paymentNumber - b.paymentNumber);
  const total = round2(sorted.reduce((s, p) => s + p.amount, 0));
  const paid = round2(sorted.reduce((s, p) => s + Math.min(p.paidAmount || 0, p.amount), 0));
  const expected = round2(sorted.filter((p) => dayKey(p.dueDate) <= today).reduce((s, p) => s + p.amount, 0));
  const overdue = sorted.filter((p) => dayKey(p.dueDate) < today && p.amount - (p.paidAmount || 0) > EPS);
  const nextRow = sorted.find((p) => p.amount - (p.paidAmount || 0) > EPS);
  const diff = round2(paid - expected);
  const status: PlanStanding['status'] =
    paid >= total - EPS ? 'settled' : diff < -EPS ? 'behind' : diff > EPS ? 'ahead' : 'on-track';
  return {
    expected,
    paid,
    diff,
    status,
    overdueCount: overdue.length,
    overdueAmount: round2(overdue.reduce((s, p) => s + (p.amount - (p.paidAmount || 0)), 0)),
    next: nextRow
      ? { paymentNumber: nextRow.paymentNumber, dueDate: nextRow.dueDate, pending: round2(nextRow.amount - (nextRow.paidAmount || 0)) }
      : null,
  };
}

export interface SuggestedPayment {
  amount: number;
  /** Fecha sugerida (siempre hoy o futura); null si ya no quedan fechas por delante */
  dueDate: string | null;
}

/**
 * Pago sugerido para el CLIENTE: lo que le deja al dia en su siguiente fecha del
 * plan. Nunca habla de atrasos ni muestra fechas ya pasadas: si debe cuotas
 * vencidas se suman en silencio al monto; si ya no hay fechas por delante, se
 * sugiere el saldo sin fecha. El cliente puede abonar mas o menos: es solo guia.
 */
export function suggestedPayment(plans: PlanRow[], now = new Date()): SuggestedPayment | null {
  const today = dayKey(now);
  const open = [...plans]
    .sort((a, b) => a.paymentNumber - b.paymentNumber)
    .map((p) => ({ due: dayKey(p.dueDate), dueDate: p.dueDate, pending: round2(Math.max(0, p.amount - (p.paidAmount || 0))) }))
    .filter((p) => p.pending > EPS);
  if (!open.length) return null;
  const upcoming = open.find((p) => p.due >= today);
  if (!upcoming) return { amount: round2(open.reduce((s, p) => s + p.pending, 0)), dueDate: null };
  const amount = round2(open.filter((p) => p.due <= upcoming.due).reduce((s, p) => s + p.pending, 0));
  return { amount, dueDate: upcoming.dueDate };
}
