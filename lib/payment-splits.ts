// Pago repartido entre varias cuentas (p. ej. $3,000 de la caja de efectivo
// + $2,000 de la tarjeta). Cada parte se guarda como su propio pago, asi Bancos
// cuadra por cuenta y cada parte se puede anular por separado.

export const MAX_PAYMENT_SPLITS = 5;

export interface PaymentSplit {
  bankAccountId: string;
  amount: number;
}

/** Fila extra del formulario: la cuenta principal se queda con lo que falte. */
export interface ExtraSplitRow {
  accountId: string;
  amount: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Lo que le toca a la cuenta principal: el total menos las otras cuentas. */
export function primaryShare(total: number, extras: ExtraSplitRow[]) {
  return round2(total - extras.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0));
}

/** Convierte el formulario en partes (la principal primero). */
export function resolveSplits(primaryId: string, total: number, extras: ExtraSplitRow[]): PaymentSplit[] {
  return [
    { bankAccountId: primaryId, amount: primaryShare(total, extras) },
    ...extras.map((r) => ({ bankAccountId: r.accountId, amount: round2(parseFloat(r.amount) || 0) })),
  ];
}

/** Problema con el reparto (o null si esta bien). balances: lo que se puede usar de cada cuenta. */
export function splitsError(splits: PaymentSplit[], balances: Record<string, number> = {}): string | null {
  if (splits.length > MAX_PAYMENT_SPLITS) return `Máximo ${MAX_PAYMENT_SPLITS} cuentas por pago`;
  const seen = new Set<string>();
  for (const s of splits) {
    if (!s.bankAccountId) return 'Elige la cuenta de cada parte';
    if (seen.has(s.bankAccountId)) return 'Repetiste una cuenta: junta esos montos en una sola';
    seen.add(s.bankAccountId);
    if (!(s.amount > 0)) return 'Cada cuenta debe pagar más de $0';
    const bal = balances[s.bankAccountId];
    if (bal !== undefined && s.amount > bal + 0.009) return 'Una de las cuentas no tiene saldo suficiente para su parte';
  }
  return null;
}

/** Lo que llega al servidor: valida forma y montos. */
export function parsePaymentSplits(input: unknown): { splits: PaymentSplit[]; total: number } | { error: string } {
  if (!Array.isArray(input) || input.length === 0) return { error: 'Indica de qué cuentas sale el pago' };
  const splits: PaymentSplit[] = [];
  for (const raw of input) {
    const r = raw as { bankAccountId?: unknown; amount?: unknown };
    if (typeof r?.bankAccountId !== 'string' || !r.bankAccountId) return { error: 'Elige la cuenta de cada parte' };
    if (typeof r.amount !== 'number' || !Number.isFinite(r.amount) || r.amount > 1e9) return { error: 'Monto inválido' };
    splits.push({ bankAccountId: r.bankAccountId, amount: round2(r.amount) });
  }
  const error = splitsError(splits);
  if (error) return { error };
  return { splits, total: round2(splits.reduce((s, x) => s + x.amount, 0)) };
}
