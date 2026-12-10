// Reglas para que una agencia suba de plan por su cuenta (sin precio especial negociado).

export interface PlanChangeSub {
  status: string;
  billingMode: string;
  interval: string;
  priceOverride: number | null;
  plan: { priceMonthly: number } | null;
}
export interface PlanChangeTarget {
  priceMonthly: number;
  priceYearly: number | null;
  isActive: boolean;
}

/** null = puede subir; si no, el motivo. */
export function selfUpgradeBlocker(sub: PlanChangeSub | null, target: PlanChangeTarget): string | null {
  if (!sub?.plan) return 'Tu agencia no tiene un plan de pago.';
  if (sub.billingMode === 'NONE') return 'Tu plan es de cortesía: escríbenos para cambiarlo.';
  if (!['TRIAL', 'ACTIVE'].includes(sub.status)) return 'Primero regulariza tu pago para cambiar de plan.';
  if (sub.priceOverride != null) return 'Tienes un precio especial: escríbenos para cambiar de plan.';
  if (!target.isActive) return 'Ese plan ya no está disponible.';
  if (target.priceMonthly <= sub.plan.priceMonthly) return 'Para bajar de plan escríbenos.';
  if (sub.interval === 'YEARLY' && target.priceYearly == null) return 'Ese plan no tiene pago anual: escríbenos para cambiarlo.';
  return null;
}
