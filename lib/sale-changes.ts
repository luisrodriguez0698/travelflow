// Cancelaciones, cambios de fecha y cargos extra de una venta: reglas puras
// (sin base de datos) que usan el servidor, los dialogos y las pruebas.

const round2 = (n: number) => Math.round(n * 100) / 100;

// ── Politica de cancelacion ──────────────────────────────────────────────────

/** "Si faltan al menos `days` dias para el viaje, se retiene `percent`% del total." */
export interface PolicyTier {
  days: number;
  percent: number;
}

/** De ejemplo (cada agencia la cambia en Ajustes). */
export const DEFAULT_CANCELLATION_POLICY: PolicyTier[] = [
  { days: 31, percent: 10 },
  { days: 15, percent: 50 },
  { days: 0, percent: 100 },
];

export const MAX_POLICY_TIERS = 6;

/** Ordena de mas a menos dias y descarta lo invalido. Vacia o rota = la de ejemplo. */
export function normalizePolicy(raw: unknown): PolicyTier[] {
  if (!Array.isArray(raw)) return DEFAULT_CANCELLATION_POLICY;
  const tiers = raw
    .map((t) => ({ days: Math.floor(Number((t as PolicyTier)?.days)), percent: Number((t as PolicyTier)?.percent) }))
    .filter((t) => Number.isFinite(t.days) && t.days >= 0 && t.days <= 730 && Number.isFinite(t.percent) && t.percent >= 0 && t.percent <= 100)
    .sort((a, b) => b.days - a.days);
  const unique = tiers.filter((t, i) => i === 0 || t.days !== tiers[i - 1].days);
  return unique.length ? unique.slice(0, MAX_POLICY_TIERS) : DEFAULT_CANCELLATION_POLICY;
}

/** Error para mostrar al guardar la politica (null si esta bien). */
export function policyError(tiers: PolicyTier[]): string | null {
  if (tiers.length === 0) return 'Agrega al menos un renglón';
  if (tiers.length > MAX_POLICY_TIERS) return `Máximo ${MAX_POLICY_TIERS} renglones`;
  for (const t of tiers) {
    if (!Number.isInteger(t.days) || t.days < 0 || t.days > 730) return 'Los días deben ser un número entero de 0 a 730';
    if (!Number.isFinite(t.percent) || t.percent < 0 || t.percent > 100) return 'El porcentaje debe ser de 0 a 100';
  }
  if (new Set(tiers.map((t) => t.days)).size !== tiers.length) return 'Hay dos renglones con los mismos días';
  if (!tiers.some((t) => t.days === 0)) return 'Agrega un renglón de 0 días: aplica cuando falta poco o el viaje ya pasó';
  return null;
}

/** Dias completos que faltan para el viaje (hora de Mexico). Negativo si ya paso. */
export function daysUntil(departure: Date, now: Date = new Date()): number {
  const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const a = Date.parse(`${day(departure)}T00:00:00Z`);
  const b = Date.parse(`${day(now)}T00:00:00Z`);
  return Math.round((a - b) / 86_400_000);
}

/** Porcentaje que aplica segun los dias que faltan (viaje ya pasado = el del ultimo renglon). */
export function policyPercent(tiers: PolicyTier[], daysLeft: number): number {
  const sorted = normalizePolicy(tiers);
  for (const t of sorted) if (daysLeft >= t.days) return t.percent;
  return sorted[sorted.length - 1]?.percent ?? 100;
}

export interface CancellationSuggestion {
  percent: number;
  /** Penalizacion = % del total de la venta */
  penalty: number;
  /** Lo que se le devolveria al cliente segun la politica */
  refund: number;
  /** Lo que el cliente quedaria debiendo si la penalizacion pasa de lo que pago */
  owed: number;
}

/** Lo que sugiere la politica. Sin fecha de salida no hay sugerencia (null). */
export function suggestCancellation(p: { tiers: PolicyTier[]; daysLeft: number | null; total: number; paid: number }): CancellationSuggestion | null {
  if (p.daysLeft === null) return null;
  const percent = policyPercent(p.tiers, p.daysLeft);
  const penalty = round2((Math.max(0, p.total) * percent) / 100);
  return {
    percent,
    penalty,
    refund: round2(Math.max(0, p.paid - penalty)),
    owed: round2(Math.max(0, penalty - p.paid)),
  };
}

/** Texto de cada renglon de la politica (ya ordenada): "Faltan 15 a 30 días: 50 %". */
export function policyLines(tiers: PolicyTier[]): string[] {
  const sorted = normalizePolicy(tiers);
  return sorted.map((t, i) => {
    const upper = i > 0 ? sorted[i - 1].days - 1 : null;
    const range =
      upper === null ? `Faltan ${t.days} días o más` : t.days === 0 ? `Faltan menos de ${upper + 1} días (o ya pasó)` : `Faltan de ${t.days} a ${upper} días`;
    return `${range}: retiene ${t.percent} % del total`;
  });
}

// ── Cargos extra ─────────────────────────────────────────────────────────────

export const CHARGE_KINDS = {
  DATE_CHANGE: 'Cambio de fecha',
  NAME_CHANGE: 'Cambio de nombre',
  UPGRADE: 'Mejora / servicio extra',
  CANCELLATION_FEE: 'Penalización por cancelación',
  OTHER: 'Otro cargo',
} as const;
export type ChargeKind = keyof typeof CHARGE_KINDS;
export const isChargeKind = (v: unknown): v is ChargeKind => typeof v === 'string' && v in CHARGE_KINDS;

export type ChargeStatus = 'PENDING' | 'PAID' | 'WAIVED';

/** Lo que falta cobrar de un cargo. */
export const chargePending = (c: { amount: number; paidAmount: number; status: string }) =>
  c.status === 'WAIVED' ? 0 : round2(Math.max(0, c.amount - c.paidAmount));

/** Estado despues de un cobro o de anular un cobro. */
export function chargeStatusFor(amount: number, paidAmount: number): ChargeStatus {
  return paidAmount >= amount - 0.005 ? 'PAID' : 'PENDING';
}

/** Error del cobro de un cargo (null si esta bien). */
export function chargeCollectError(c: { amount: number; paidAmount: number; status: string }, amount: number): string | null {
  if (c.status === 'WAIVED') return 'Ese cargo se quitó: ya no se cobra';
  const pending = chargePending(c);
  if (pending <= 0) return 'Ese cargo ya está pagado';
  if (!Number.isFinite(amount) || amount <= 0) return 'Escribe cuánto te pagó';
  if (amount > pending + 0.005) return `No puedes cobrar más de lo pendiente ($${pending.toLocaleString('es-MX')})`;
  return null;
}

/** Resumen de los cargos de una venta. */
export function chargesSummary(charges: Array<{ amount: number; paidAmount: number; status: string; supplierCost: number }>) {
  const active = charges.filter((c) => c.status !== 'WAIVED');
  return {
    total: round2(active.reduce((s, c) => s + c.amount, 0)),
    collected: round2(active.reduce((s, c) => s + c.paidAmount, 0)),
    pending: round2(active.reduce((s, c) => s + chargePending(c), 0)),
    supplierCost: round2(active.reduce((s, c) => s + c.supplierCost, 0)),
  };
}

// ── Cambio de fecha ──────────────────────────────────────────────────────────

/** Dias entre la salida anterior y la nueva (para mover las fechas de los servicios igual). */
export function shiftDays(oldDate: Date | null, newDate: Date): number {
  if (!oldDate) return 0;
  return Math.round((newDate.getTime() - oldDate.getTime()) / 86_400_000);
}

/** Recorre una fecha N dias (null se queda null). */
export function shiftDate(d: Date | null | undefined, days: number): Date | null {
  if (!d) return null;
  return new Date(d.getTime() + days * 86_400_000);
}

/** Error del cambio de fecha (null si esta bien). */
export function rescheduleError(p: { departure: Date | null; returnDate: Date | null; charge: number; supplierCost: number }): string | null {
  if (!p.departure || Number.isNaN(p.departure.getTime())) return 'Elige la nueva fecha de salida';
  if (p.returnDate && p.returnDate.getTime() < p.departure.getTime()) return 'El regreso no puede ser antes de la salida';
  if (!Number.isFinite(p.charge) || p.charge < 0) return 'El cargo debe ser de 0 en adelante';
  if (!Number.isFinite(p.supplierCost) || p.supplierCost < 0) return 'El costo del proveedor debe ser de 0 en adelante';
  return null;
}
