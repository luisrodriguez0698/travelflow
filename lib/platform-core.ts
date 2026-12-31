import { prisma } from './prisma';

// Base de la plataforma sin sesion (la usa auth-options, por eso no importa authOptions).

/** Correos del dueño de la plataforma: variable PLATFORM_ADMINS (separados por coma). */
export function platformAdminEmails(): string[] {
  return (process.env.PLATFORM_ADMINS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isPlatformAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return platformAdminEmails().includes(email.trim().toLowerCase());
}

// ── Ajustes generales (cache corta: se leen en cada revision de sesion) ──

/** Como sale una funcion nueva en la pagina de NIIX: oculta, «Próximamente», «Beta» o normal. */
export const LANDING_STAGES = ['hide', 'soon', 'beta', 'live'] as const;
export type LandingStage = (typeof LANDING_STAGES)[number];
const landingStage = (v: unknown): LandingStage => (LANDING_STAGES.includes(v as LandingStage) ? (v as LandingStage) : 'soon');

export interface PlatformSettings {
  billingEnabled: boolean;
  stripeEnabled: boolean;
  manualEnabled: boolean;
  graceDays: number;
  transferInstructions: string | null;
  showPricing: boolean;
  /** Bandeja para todas las agencias (segun su plan) o solo para las piloto */
  inboxForAll: boolean;
  /** Bandeja de WhatsApp en la pagina de NIIX */
  landingInbox: LandingStage;
  /** Campañas automaticas en la pagina de NIIX */
  landingCampaigns: LandingStage;
}

const DEFAULTS: PlatformSettings = {
  billingEnabled: true,
  stripeEnabled: false,
  manualEnabled: true,
  graceDays: 5,
  transferInstructions: null,
  showPricing: true,
  inboxForAll: true,
  landingInbox: 'soon',
  landingCampaigns: 'soon',
};

const cache = globalThis as unknown as { tfPlatformSettings?: { at: number; value: PlatformSettings } };
const CACHE_MS = 30_000;
/** Si la lectura fallo, se reintenta pronto en vez de quedarse 30 s con los valores por defecto. */
const FAILED_CACHE_MS = 5_000;

// Se leen solo columnas conocidas, en dos grupos: el del cobro (columnas de siempre)
// y el de funciones nuevas. Asi, si se agrega una columna y el codigo llega antes que
// el `prisma db push`, la consulta del cobro no falla y no se vuelve a los valores
// por defecto (p. ej. cobro activo aunque el admin lo haya apagado).
const BILLING_SELECT = {
  billingEnabled: true,
  stripeEnabled: true,
  manualEnabled: true,
  graceDays: true,
  transferInstructions: true,
  showPricing: true,
} as const;
const FEATURES_SELECT = { inboxForAll: true, landingInbox: true, landingCampaigns: true } as const;

export async function getPlatformSettings(fresh = false): Promise<PlatformSettings> {
  const cached = cache.tfPlatformSettings;
  if (!fresh && cached && Date.now() < cached.at) return cached.value;
  let value: PlatformSettings = { ...DEFAULTS };
  let failed = false;
  try {
    const row = await prisma.platformSetting.findUnique({ where: { id: 'default' }, select: BILLING_SELECT });
    if (row) value = { ...value, ...row };
  } catch (error) {
    // Tabla aun no creada (falta prisma db push): valores por defecto
    failed = true;
    console.error('Platform settings read failed:', error);
  }
  if (!failed) {
    try {
      const row = await prisma.platformSetting.findUnique({ where: { id: 'default' }, select: FEATURES_SELECT });
      if (row) {
        value = { ...value, inboxForAll: row.inboxForAll, landingInbox: landingStage(row.landingInbox), landingCampaigns: landingStage(row.landingCampaigns) };
      }
    } catch (error) {
      // Columna nueva sin db push: esas funciones con su valor por defecto, el cobro intacto
      failed = true;
      console.error('Platform settings (features) read failed:', error);
    }
  }
  cache.tfPlatformSettings = { at: Date.now() + (failed ? FAILED_CACHE_MS : CACHE_MS), value };
  return value;
}

export async function savePlatformSettings(data: Partial<PlatformSettings>): Promise<PlatformSettings> {
  // select: id para que el upsert no pida de regreso todas las columnas
  await prisma.platformSetting.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data, select: { id: true } });
  return getPlatformSettings(true);
}

/** Llaves de Stripe en las variables de entorno. */
export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
}

/** Cobro con tarjeta disponible: llaves + encendido en Ajustes. */
export function stripeActive(settings: PlatformSettings): boolean {
  return settings.billingEnabled && settings.stripeEnabled && stripeConfigured();
}
