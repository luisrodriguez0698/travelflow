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

export interface PlatformSettings {
  billingEnabled: boolean;
  stripeEnabled: boolean;
  manualEnabled: boolean;
  graceDays: number;
  transferInstructions: string | null;
  showPricing: boolean;
  /** Bandeja para todas las agencias (segun su plan) o solo para las piloto */
  inboxForAll: boolean;
}

const DEFAULTS: PlatformSettings = {
  billingEnabled: true,
  stripeEnabled: false,
  manualEnabled: true,
  graceDays: 5,
  transferInstructions: null,
  showPricing: true,
  inboxForAll: true,
};

const cache = globalThis as unknown as { tfPlatformSettings?: { at: number; value: PlatformSettings } };

export async function getPlatformSettings(fresh = false): Promise<PlatformSettings> {
  if (!fresh && cache.tfPlatformSettings && Date.now() - cache.tfPlatformSettings.at < 30_000) return cache.tfPlatformSettings.value;
  let value = DEFAULTS;
  try {
    const row = await prisma.platformSetting.findUnique({ where: { id: 'default' } });
    if (row) {
      value = {
        billingEnabled: row.billingEnabled,
        stripeEnabled: row.stripeEnabled,
        manualEnabled: row.manualEnabled,
        graceDays: row.graceDays,
        transferInstructions: row.transferInstructions,
        showPricing: row.showPricing,
        inboxForAll: row.inboxForAll,
      };
    }
  } catch (error) {
    // Tabla aun no creada (falta prisma db push): valores por defecto
    console.error('Platform settings read failed:', error);
  }
  cache.tfPlatformSettings = { at: Date.now(), value };
  return value;
}

export async function savePlatformSettings(data: Partial<PlatformSettings>): Promise<PlatformSettings> {
  await prisma.platformSetting.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data });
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
