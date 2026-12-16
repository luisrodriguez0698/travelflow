// Reglas de los planes y suscripciones (sin base de datos: sirve en servidor y navegador).

import { ALL_MODULES, MODULE_LABELS, type ModulePermission } from './permissions';
import { discounted } from './offer-math';

/** Siempre incluidos: sin ellos la agencia no podria ni entrar ni administrarse. */
export const CORE_MODULES: ModulePermission[] = ['dashboard', 'configuracion', 'usuarios'];
/** Los que se pueden quitar o poner en un plan. */
export const OPTIONAL_MODULES = ALL_MODULES.filter((m) => !CORE_MODULES.includes(m));
export { MODULE_LABELS };

/** Funciones del plan que no son un modulo del menu. */
export const PLAN_FEATURES = ['web', 'chat', 'omnicanal', 'ia', 'respaldo', 'ausencias'] as const;
export type PlanFeature = (typeof PLAN_FEATURES)[number];
export const FEATURE_LABELS: Record<PlanFeature, string> = {
  web: 'Página web de la agencia',
  chat: 'Chat del equipo',
  omnicanal: 'Bandeja WhatsApp, Facebook e Instagram',
  ia: 'Pilo IA: asistente con inteligencia artificial',
  respaldo: 'Respaldo completo de tus datos (.zip)',
  ausencias: 'Vacaciones y permisos del equipo',
};
/** Pilo IA cuesta por uso: se prende a mano en cada plan (no viene de fabrica en uno nuevo). */
export const AI_PLAN_ITEM: PlanFeature = 'ia';
/** Respaldo completo (.zip): por plan. Las descargas sueltas (CSV) son de todos: los datos son de la agencia. */
export const BACKUP_PLAN_ITEM: PlanFeature = 'respaldo';
/** Bandeja omnicanal: sin ella no hay numero de WhatsApp conectado (ni avisos automaticos). */
export const INBOX_PLAN_ITEM: PlanFeature = 'omnicanal';
/** Equipo: vacaciones y permisos (solicitar, aprobar y saldo segun la ley). */
export const ABSENCE_PLAN_ITEM: PlanFeature = 'ausencias';
/** Todo lo que se puede prender o apagar en un plan (modulos + funciones). */
export const PLAN_ITEMS: string[] = [...OPTIONAL_MODULES, ...PLAN_FEATURES];
export const planItemLabel = (key: string): string =>
  (MODULE_LABELS as Record<string, string>)[key] ?? (FEATURE_LABELS as Record<string, string>)[key] ?? key;

/**
 * Modulos y funciones que tiene la agencia: los del plan + los regalados.
 * null = sin plan (agencia anterior a los planes): tiene todo.
 */
export function planModules(sub: { plan: { modules: string[] } | null; extraModules?: string[] | null } | null | undefined): string[] | null {
  if (!sub?.plan) return null;
  return Array.from(new Set([...sub.plan.modules, ...(sub.extraModules ?? [])]));
}
export const hasPlanItem = (modules: string[] | null | undefined, key: string) => modules == null || modules.includes(key);

/** Estilo de la insignia del plan dentro del sistema. */
export const BADGE_STYLES = ['slate', 'blue', 'violet', 'gold'] as const;
export type BadgeStyle = (typeof BADGE_STYLES)[number];
export const BADGE_STYLE_LABELS: Record<BadgeStyle, string> = {
  slate: 'Gris (básico)',
  blue: 'Azul',
  violet: 'Morado',
  gold: 'Dorado con corona',
};
/** Plan dentro de la sesion (null = sin plan: todo incluido). */
export interface SessionPlan {
  name: string;
  badgeStyle: BadgeStyle;
  /** Funciones incluidas (p. ej. 'web'). */
  features: string[];
  /** Modulo o funcion bloqueada -> plan que la incluye (o null si ninguno). */
  locked: Record<string, string | null>;
}
export const asBadgeStyle = (v: string | null | undefined): BadgeStyle => (BADGE_STYLES as readonly string[]).includes(v ?? '') ? (v as BadgeStyle) : 'slate';

export const SUBSCRIPTION_STATUSES = ['TRIAL', 'PENDING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCELED'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const STATUS_LABELS: Record<SubscriptionStatus, string> = {
  TRIAL: 'En prueba',
  PENDING: 'Falta el primer pago',
  ACTIVE: 'Activa',
  PAST_DUE: 'Pago atrasado',
  PAUSED: 'Pausada',
  CANCELED: 'Cancelada',
};

export const STATUS_COLORS: Record<SubscriptionStatus, string> = {
  TRIAL: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  PENDING: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  ACTIVE: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  PAST_DUE: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  PAUSED: 'bg-gray-200 text-gray-700 dark:bg-gray-500/20 dark:text-gray-300',
  CANCELED: 'bg-gray-200 text-gray-500 line-through dark:bg-gray-500/20 dark:text-gray-400',
};

export const BILLING_MODES = ['STRIPE', 'MANUAL', 'NONE'] as const;
export type BillingMode = (typeof BILLING_MODES)[number];
export const BILLING_MODE_LABELS: Record<BillingMode, string> = {
  STRIPE: 'Tarjeta (Stripe, automático)',
  MANUAL: 'Manual (transferencia)',
  NONE: 'Sin cobro (cortesía)',
};

export const PAYMENT_METHODS = ['TRANSFER', 'CASH', 'CARD', 'STRIPE', 'OTHER'] as const;
export const PAYMENT_METHOD_LABELS: Record<(typeof PAYMENT_METHODS)[number], string> = {
  TRANSFER: 'Transferencia',
  CASH: 'Efectivo',
  CARD: 'Tarjeta (terminal)',
  STRIPE: 'Stripe',
  OTHER: 'Otro',
};

export interface PlanLike {
  name: string;
  priceMonthly: number;
  priceYearly: number | null;
  modules: string[];
  maxUsers: number | null;
  maxStorageMb: number | null;
  maxFileMb: number | null;
  maxWaMessages?: number | null;
  maxAiRequests?: number | null;
  maxCampaignContacts?: number | null;
  campaignPackPrice?: number | null;
}

export interface SubscriptionLike {
  status: string;
  billingMode: string;
  interval: string;
  priceOverride: number | null;
  trialEndsAt: Date | string | null;
  currentPeriodEnd: Date | string | null;
  /** Alta de la suscripcion: cuenta la tolerancia del primer pago. */
  startedAt?: Date | string | null;
  /** Descuento temporal o permanente (p. ej. de un enlace). */
  discountType?: string | null;
  discountValue?: number | null;
  discountEndsAt?: Date | string | null;
  /** Usuarios extra contratados aparte del plan (se suman al cobro y al limite). */
  extraUsers?: number | null;
  extraUserPrice?: number | null;
  /** GB extra contratados aparte del plan (se suman al cobro y al limite de espacio). */
  extraStorageGb?: number | null;
  extraStoragePrice?: number | null;
  /** Paquetes extra de Pilo IA (cada uno = AI_PACK_SIZE usos al mes). */
  extraAiPacks?: number | null;
  extraAiPackPrice?: number | null;
  plan: PlanLike | null;
}

export interface BillingSettingsLike {
  billingEnabled: boolean;
  graceDays: number;
}

export type BlockReason = 'paused' | 'canceled' | 'trial_ended' | 'pending' | 'unpaid';

export const BLOCK_MESSAGES: Record<BlockReason, string> = {
  paused: 'La cuenta de tu agencia está pausada.',
  canceled: 'La suscripción de tu agencia fue cancelada.',
  trial_ended: 'Terminó el periodo de prueba de tu agencia.',
  pending: 'Falta el primer pago de tu plan.',
  unpaid: 'El pago de tu plan está vencido.',
};

const DAY = 86_400_000;
const toDate = (d: Date | string | null) => (d ? new Date(d) : null);

type PriceSub = Pick<SubscriptionLike, 'priceOverride' | 'interval' | 'plan' | 'discountType' | 'discountValue' | 'discountEndsAt' | 'extraUsers' | 'extraUserPrice' | 'extraStorageGb' | 'extraStoragePrice' | 'extraAiPacks' | 'extraAiPackPrice'>;

/** ¿Tiene un descuento vigente? */
export function activeDiscount(sub: Partial<PriceSub>, now = new Date()): { type: string; value: number; endsAt: Date | null } | null {
  if (!sub.discountType || !sub.discountValue) return null;
  const endsAt = sub.discountEndsAt ? new Date(sub.discountEndsAt) : null;
  if (endsAt && endsAt <= now) return null;
  return { type: sub.discountType, value: sub.discountValue, endsAt };
}

/** Precio del plan sin descuento ni extras (el especial manda sobre el del plan). */
export function planPrice(sub: Pick<SubscriptionLike, 'priceOverride' | 'interval' | 'plan'>): number {
  if (sub.priceOverride != null) return sub.priceOverride;
  if (!sub.plan) return 0;
  return sub.interval === 'YEARLY' ? (sub.plan.priceYearly ?? sub.plan.priceMonthly * 12) : sub.plan.priceMonthly;
}

/** Cobro por usuarios extra en el periodo (mensual x 12 si paga anual). Sin descuento. */
export function seatsPrice(sub: Pick<SubscriptionLike, 'interval' | 'extraUsers' | 'extraUserPrice'>): number {
  const n = Math.max(0, sub.extraUsers ?? 0);
  const each = Math.max(0, sub.extraUserPrice ?? 0);
  return n * each * (sub.interval === 'YEARLY' ? 12 : 1);
}

/** Cobro por GB extra de espacio en el periodo (mensual x 12 si paga anual). Sin descuento. */
export function storagePrice(sub: Pick<SubscriptionLike, 'interval' | 'extraStorageGb' | 'extraStoragePrice'>): number {
  const gb = Math.max(0, sub.extraStorageGb ?? 0);
  const each = Math.max(0, sub.extraStoragePrice ?? 0);
  return gb * each * (sub.interval === 'YEARLY' ? 12 : 1);
}

/** Usos de Pilo IA que trae cada paquete extra. */
export const AI_PACK_SIZE = 100;

/** Cobro por paquetes extra de Pilo IA en el periodo (mensual x 12 si paga anual). Sin descuento. */
export function aiPacksPrice(sub: Pick<SubscriptionLike, 'interval' | 'extraAiPacks' | 'extraAiPackPrice'>): number {
  const n = Math.max(0, sub.extraAiPacks ?? 0);
  const each = Math.max(0, sub.extraAiPackPrice ?? 0);
  return n * each * (sub.interval === 'YEARLY' ? 12 : 1);
}

/** Usos de Pilo IA al mes: los del plan + los paquetes extra (null = sin limite). */
export function aiLimit(sub: { plan: Pick<PlanLike, 'maxAiRequests'> | null; extraAiPacks?: number | null }): number | null {
  if (sub.plan?.maxAiRequests == null) return null;
  return sub.plan.maxAiRequests + Math.max(0, sub.extraAiPacks ?? 0) * AI_PACK_SIZE;
}

type AddonFields = 'interval' | 'extraUsers' | 'extraUserPrice' | 'extraStorageGb' | 'extraStoragePrice' | 'extraAiPacks' | 'extraAiPackPrice';

/** Todo lo contratado aparte del plan (usuarios + espacio + Pilo IA). */
export function addonsPrice(sub: Pick<SubscriptionLike, AddonFields>): number {
  return seatsPrice(sub) + storagePrice(sub) + aiPacksPrice(sub);
}

/** Precio sin descuento: plan + extras. */
export function basePrice(sub: Pick<SubscriptionLike, 'priceOverride' | 'plan' | AddonFields>): number {
  return planPrice(sub) + addonsPrice(sub);
}

/** Espacio total en MB: el del plan + los GB extra (null = sin limite). */
export function storageLimitMb(sub: { plan: Pick<PlanLike, 'maxStorageMb'> | null; extraStorageGb?: number | null }): number | null {
  if (sub.plan?.maxStorageMb == null) return null;
  return sub.plan.maxStorageMb + Math.max(0, sub.extraStorageGb ?? 0) * 1024;
}

/** Limite de usuarios: el del plan + los extra (null = sin limite). */
export function userLimit(sub: { plan: Pick<PlanLike, 'maxUsers'> | null; extraUsers?: number | null }): number | null {
  if (sub.plan?.maxUsers == null) return null;
  return sub.plan.maxUsers + Math.max(0, sub.extraUsers ?? 0);
}

/** Precio que paga la agencia por periodo (con su descuento, si sigue vigente). */
export function effectivePrice(sub: PriceSub, now = new Date()): number {
  // El descuento aplica al plan; los extras se cobran completos
  const base = planPrice(sub);
  const d = activeDiscount(sub, now);
  return (d ? discounted(base, { discountType: d.type, discountValue: d.value }) : base) + addonsPrice(sub);
}

/** Ingreso mensual equivalente (para sumar anuales y mensuales). */
export function monthlyValue(sub: PriceSub & Pick<SubscriptionLike, 'billingMode'>): number {
  if (sub.billingMode === 'NONE') return 0;
  const p = effectivePrice(sub);
  return sub.interval === 'YEARLY' ? p / 12 : p;
}

export interface AccessState {
  blocked: BlockReason | null;
  /** Aviso suave (prueba por terminar, pago vencido dentro de la tolerancia). */
  warning: string | null;
}

/** ¿Puede usar el sistema la agencia? Sin suscripcion = agencia anterior a los planes: si. */
export function accessState(sub: SubscriptionLike | null, settings: BillingSettingsLike, now = new Date()): AccessState {
  if (!sub) return { blocked: null, warning: null };
  if (sub.status === 'PAUSED') return { blocked: 'paused', warning: null };
  if (sub.status === 'CANCELED') return { blocked: 'canceled', warning: null };
  // Cortesia o cobro apagado en toda la plataforma: nunca se bloquea por pago
  if (sub.billingMode === 'NONE' || !settings.billingEnabled) return { blocked: null, warning: null };

  // Sin pagar (primer pago o prueba terminada): dias de tolerancia y despues se pausa
  const grace = (from: Date, reason: BlockReason): AccessState => {
    const limit = new Date(from.getTime() + settings.graceDays * DAY);
    if (now > limit) return { blocked: reason, warning: null };
    const left = Math.max(1, Math.ceil((limit.getTime() - now.getTime()) / DAY));
    const what = reason === 'pending' ? 'Falta el primer pago de tu plan' : 'Terminó tu periodo de prueba';
    return { blocked: null, warning: `${what}. Te quedan ${left} día${left === 1 ? '' : 's'} de tolerancia; después se pausará la cuenta hasta que pagues.` };
  };

  if (sub.status === 'PENDING') {
    const from = toDate(sub.startedAt ?? null);
    return from ? grace(from, 'pending') : { blocked: 'pending', warning: null };
  }

  if (sub.status === 'TRIAL') {
    const end = toDate(sub.trialEndsAt);
    if (!end) return { blocked: null, warning: null };
    if (end < now) return grace(end, 'trial_ended');
    const left = Math.ceil((end.getTime() - now.getTime()) / DAY);
    return { blocked: null, warning: left <= 5 ? `Tu prueba termina en ${left} día${left === 1 ? '' : 's'}.` : null };
  }

  // ACTIVE / PAST_DUE: se bloquea al pasar la tolerancia despues del vencimiento
  const due = toDate(sub.currentPeriodEnd);
  if (!due) return { blocked: null, warning: sub.status === 'PAST_DUE' ? 'Tu último pago no se pudo cobrar.' : null };
  const limit = new Date(due.getTime() + settings.graceDays * DAY);
  if (now > limit) return { blocked: 'unpaid', warning: null };
  if (now > due || sub.status === 'PAST_DUE') {
    const left = Math.max(0, Math.ceil((limit.getTime() - now.getTime()) / DAY));
    return { blocked: null, warning: `Tu pago está vencido. Te quedan ${left} día${left === 1 ? '' : 's'} de tolerancia; después se pausará la cuenta hasta que pagues.` };
  }
  return { blocked: null, warning: null };
}

/**
 * Permisos de la sesion recortados al plan: el rol dice que puede hacer cada persona,
 * el plan dice que modulos tiene la agencia. Sin plan = todo.
 */
export function filterPermissionsByPlan(permissions: string[], planModules: string[] | null | undefined): string[] {
  if (!planModules) return permissions;
  const allowed = new Set<string>([...CORE_MODULES, ...planModules]);
  return permissions.filter((p) => allowed.has(p.split(':')[0]));
}

export const MB = 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${(bytes / (1024 * MB)).toFixed(2)} GB`;
}

export function formatMoney(amount: number, currency = 'MXN'): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency, maximumFractionDigits: amount % 1 === 0 ? 0 : 2 }).format(amount);
}

/** Promo de marketing del plan: precio "antes" tachado (no cambia lo que se cobra). */
export interface PlanPromoLike {
  priceMonthly: number;
  compareAtPrice?: number | null;
  promoLabel?: string | null;
  promoStartsAt?: Date | string | null;
  promoEndsAt?: Date | string | null;
}
export interface ActivePromo {
  before: number;
  label: string | null;
  endsAt: Date | null;
  percent: number;
}
/** Promo vigente: precio antes mayor al actual y dentro de las fechas (sin fechas = siempre). */
export function activePromo(plan: PlanPromoLike, now = new Date()): ActivePromo | null {
  const before = plan.compareAtPrice ?? 0;
  if (!(before > plan.priceMonthly) || plan.priceMonthly < 0) return null;
  const start = plan.promoStartsAt ? new Date(plan.promoStartsAt) : null;
  const end = plan.promoEndsAt ? new Date(plan.promoEndsAt) : null;
  if (start && now < start) return null;
  if (end && now > end) return null;
  return { before, label: plan.promoLabel?.trim() || null, endsAt: end, percent: Math.round((1 - plan.priceMonthly / before) * 100) };
}
