// Cuentas de dinero de una venta. Sin dependencias de servidor (las usan APIs,
// pantallas y las pruebas de tests/). Si cambias algo aqui, corre `npm test`.

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Lo que el cliente ha pagado: contado = todo; credito = anticipo + abonos. */
export function salePaid(b: { paymentType: string; totalPrice: number; downPayment: number | null }, payments: { paidAmount: number | null }[]): number {
  if (b.paymentType === 'CASH') return round2(b.totalPrice);
  return round2((b.downPayment || 0) + payments.reduce((s, p) => s + (p.paidAmount || 0), 0));
}

/** Lo que le falta pagar al cliente (nunca negativo). */
export function saleBalance(totalPrice: number, paid: number): number {
  return Math.max(0, round2(totalPrice - paid));
}

export interface CancellationInput {
  /** Lo que el cliente pago hasta hoy */
  paid: number;
  /** Lo que se le devuelve al cliente */
  refund: number;
  /** Lo que la agencia ya le pago a proveedores por esta venta */
  supplierPaid: number;
  /** Lo que los proveedores le regresan a la agencia */
  supplierRecovered: number;
}

export interface CancellationSummary {
  /** Lo que la agencia se queda del cliente (penalizacion) */
  retained: number;
  /** Lo que la agencia pierde con proveedores (pagado y no recuperado) */
  supplierLoss: number;
  /** Resultado de la cancelacion para la agencia (+ gana / - pierde) */
  result: number;
}

/** Error de los montos de la cancelacion, o null si cuadran. */
export function cancellationError(c: CancellationInput): string | null {
  const nums = [c.paid, c.refund, c.supplierPaid, c.supplierRecovered];
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return 'Revisa los montos: deben ser números de 0 en adelante';
  if (c.refund > c.paid + 0.01) return `No puedes devolver más de lo que pagó el cliente ($${c.paid.toLocaleString('es-MX')})`;
  if (c.supplierRecovered > c.supplierPaid + 0.01) return `Los proveedores no pueden regresar más de lo que les pagaste ($${c.supplierPaid.toLocaleString('es-MX')})`;
  return null;
}

/** Cuanto se queda, cuanto se pierde y el resultado final de cancelar. */
export function cancellationSummary(c: CancellationInput): CancellationSummary {
  const retained = round2(c.paid - c.refund);
  const supplierLoss = round2(c.supplierPaid - c.supplierRecovered);
  return { retained, supplierLoss, result: round2(retained - supplierLoss) };
}
