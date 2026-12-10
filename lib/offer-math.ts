// Calculos de los enlaces con descuento (sin base de datos: sirve en cliente y servidor)

export type DiscountType = 'PERCENT' | 'AMOUNT';
export interface DiscountLike {
  discountType: DiscountType | string;
  discountValue: number;
}

export type OfferState = 'active' | 'used' | 'expired' | 'disabled';

export function offerState(
  o: { disabledAt: Date | string | null; uses: number; maxUses: number; expiresAt: Date | string },
  now = new Date()
): OfferState {
  if (o.disabledAt) return 'disabled';
  if (o.uses >= o.maxUses) return 'used';
  if (new Date(o.expiresAt) <= now) return 'expired';
  return 'active';
}

export const OFFER_STATE_LABELS: Record<OfferState, string> = {
  active: 'Activo',
  used: 'Usado',
  expired: 'Vencido',
  disabled: 'Desactivado',
};

export const OFFER_STATE_COLORS: Record<OfferState, string> = {
  active: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  used: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300',
  expired: 'bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300',
  disabled: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
};

/** Precio con el descuento aplicado (nunca negativo). */
export function discounted(price: number, o: DiscountLike): number {
  const v = o.discountType === 'PERCENT' ? price * (1 - Math.min(100, o.discountValue) / 100) : price - o.discountValue;
  return Math.max(0, Math.round(v * 100) / 100);
}

export const discountText = (o: DiscountLike) =>
  o.discountType === 'PERCENT'
    ? `${o.discountValue}% de descuento`
    : `${new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(o.discountValue)} de descuento`;
