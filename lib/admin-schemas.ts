import { z } from 'zod';
import { BADGE_STYLES, BILLING_MODES, PAYMENT_METHODS, PLAN_ITEMS, SUBSCRIPTION_STATUSES } from './plans';

// Validacion de lo que llega a las APIs de /admin

const optionalLimit = z.number().int().min(1).max(10_000_000).nullable();

export const planSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es requerido').max(60),
  description: z.string().trim().max(300).nullable().optional(),
  priceMonthly: z.number().min(0).max(1_000_000),
  priceYearly: z.number().min(0).max(10_000_000).nullable(),
  currency: z.enum(['MXN', 'USD']).default('MXN'),
  trialDays: z.number().int().min(0).max(365),
  modules: z.array(z.enum(PLAN_ITEMS as [string, ...string[]])).max(50),
  maxUsers: optionalLimit,
  maxStorageMb: optionalLimit,
  maxFileMb: optionalLimit,
  maxWaMessages: optionalLimit,
  maxAiRequests: optionalLimit,
  maxCampaignContacts: optionalLimit,
  /** Precio de cada paquete extra de contactos de campaña (null = no se venden) */
  campaignPackPrice: z.number().min(1).max(100_000).nullable().optional(),
  features: z.array(z.string().trim().min(1).max(120)).max(20),
  isActive: z.boolean(),
  isPublic: z.boolean(),
  highlighted: z.boolean(),
  badge: z.string().trim().max(30).nullable().optional(),
  badgeStyle: z.enum(BADGE_STYLES).default('slate'),
  sortOrder: z.number().int().min(0).max(1000),
  compareAtPrice: z.number().min(0).max(1_000_000).nullable().optional(),
  promoLabel: z.string().trim().max(30).nullable().optional(),
  promoStartsAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Fecha inválida").transform((s) => new Date(s)).nullable().optional(),
  promoEndsAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Fecha inválida").transform((s) => new Date(s)).nullable().optional(),
});
export type PlanInput = z.infer<typeof planSchema>;

const dateish = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Fecha inválida')
  .transform((s) => new Date(s));

export const tenantActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update'),
    planId: z.string().min(1).max(40),
    interval: z.enum(['MONTHLY', 'YEARLY']),
    billingMode: z.enum(BILLING_MODES),
    status: z.enum(SUBSCRIPTION_STATUSES),
    priceOverride: z.number().min(0).max(10_000_000).nullable(),
    trialEndsAt: dateish.nullable(),
    currentPeriodEnd: dateish.nullable(),
    notes: z.string().max(5000).nullable(),
  }),
  z.object({ action: z.literal('pause'), reason: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal('resume') }),
  z.object({ action: z.literal('cancel') }),
  z.object({ action: z.literal('extend_trial'), days: z.number().int().min(1).max(365) }),
  // Modulos o funciones regalados a esta agencia fuera de su plan
  // Descuento de la agencia (null = quitarlo); sin fecha = para siempre
  z.object({
    action: z.literal('discount'),
    discountType: z.enum(['PERCENT', 'AMOUNT']).nullable(),
    discountValue: z.number().positive().max(10_000_000).nullable(),
    discountEndsAt: dateish.nullable(),
  }),
  // Usuarios extra contratados aparte del plan (se suman a su mensualidad)
  z.object({ action: z.literal('seats'), extraUsers: z.number().int().min(0).max(500), extraUserPrice: z.number().min(0).max(100_000) }),
  // GB extra de espacio (se suman a su mensualidad)
  z.object({ action: z.literal('storage'), extraStorageGb: z.number().int().min(0).max(10_000), extraStoragePrice: z.number().min(0).max(100_000) }),
  // Paquetes extra de Pilo IA (cada uno = AI_PACK_SIZE usos al mes; se suman a su mensualidad)
  z.object({ action: z.literal('ai'), extraAiPacks: z.number().int().min(0).max(1_000), extraAiPackPrice: z.number().min(0).max(100_000) }),
  z.object({ action: z.literal('extras'), extraModules: z.array(z.enum(PLAN_ITEMS as [string, ...string[]])).max(50) }),
  /** Regalar (o cobrar por transferencia) contactos extra de campañas para este mes */
  z.object({ action: z.literal('campaignCredit'), contacts: z.number().int().min(1).max(1_000_000), amount: z.number().min(0).max(1_000_000).default(0) }),
]);

export const paymentSchema = z.object({
  amount: z.number().positive().max(10_000_000),
  method: z.enum(PAYMENT_METHODS),
  paidAt: dateish,
  reference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  /** Mueve el proximo cobro un periodo (mes o año) */
  extendPeriod: z.boolean().default(true),
});

export const settingsSchema = z.object({
  billingEnabled: z.boolean(),
  stripeEnabled: z.boolean(),
  manualEnabled: z.boolean(),
  graceDays: z.number().int().min(0).max(60),
  transferInstructions: z.string().max(2000).nullable(),
  showPricing: z.boolean(),
  inboxForAll: z.boolean(),
  landingInbox: z.enum(['hide', 'soon', 'beta', 'live']),
  landingCampaigns: z.enum(['hide', 'soon', 'beta', 'live']),
});

// Enlace de registro con descuento
export const offerSchema = z
  .object({
    label: z.string().trim().max(80).nullable().optional(),
    email: z.string().trim().toLowerCase().email('Correo inválido').max(120).nullable().optional().or(z.literal('').transform(() => null)),
    planId: z.string().min(1).max(40).nullable().optional(),
    discountType: z.enum(['PERCENT', 'AMOUNT']),
    discountValue: z.number().positive('El descuento debe ser mayor a 0').max(1_000_000),
    trialDays: z.number().int().min(0).max(365).nullable().optional(),
    // Meses con descuento (null = para siempre)
    discountMonths: z.number().int().min(1).max(36).nullable().optional(),
    // Vigencia en minutos: de 5 minutos a 30 dias
    minutes: z.number().int().min(5, 'Mínimo 5 minutos').max(60 * 24 * 30, 'Máximo 30 días'),
    maxUses: z.number().int().min(1).max(100).default(1),
  })
  .refine((o) => o.discountType !== 'PERCENT' || o.discountValue <= 100, { message: 'El porcentaje no puede pasar de 100', path: ['discountValue'] });
export type OfferInput = z.infer<typeof offerSchema>;

// Eliminar una agencia: nombre exacto + contraseña del dueño de la plataforma
export const deleteTenantSchema = z.object({
  confirmName: z.string().min(1).max(200),
  password: z.string().min(1).max(200),
});

// Factura (CFDI) de un pago: folio y link al PDF/XML (solo https). Folio vacio = quitarla.
export const invoiceSchema = z.object({
  paymentId: z.string().min(1).max(40),
  invoiceFolio: z.string().trim().max(60).nullable(),
  invoiceUrl: z
    .string()
    .trim()
    .max(500)
    .url('El link no es válido')
    .refine((u) => u.startsWith('https://'), 'El link debe empezar con https://')
    .nullable(),
});
