// Campañas automaticas: reglas sin base de datos (servidor y navegador; las prueban los tests).

import { z } from 'zod';
import { SEND_HOURS, paramSchema } from './campaigns-shared';

export const AUTOMATION_KINDS = {
  BIRTHDAY: {
    label: 'Cumpleaños',
    hint: 'Felicita a cada cliente el día de su cumpleaños.',
    suggestion: 'Una felicitación cálida (y, si quieres, un detalle para su próximo viaje).',
  },
  POST_TRIP: {
    label: 'Después del viaje',
    hint: 'Escríbele a cada cliente unos días después de regresar.',
    suggestion: 'A los 3-7 días: pide su opinión. A los 30-60 días: ofrécele su siguiente viaje.',
  },
  SEASON: {
    label: 'Preventa de temporada',
    hint: 'Avisa la preventa de una temporada a quienes ya viajaron en ella.',
    suggestion: 'Unos 60-90 días antes de la temporada, a quienes viajaron en ella antes.',
  },
} as const;
export type AutomationKind = keyof typeof AUTOMATION_KINDS;
export const AUTOMATION_KIND_KEYS = Object.keys(AUTOMATION_KINDS) as AutomationKind[];

const dayStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');

export const postTripConfigSchema = z.object({ daysAfter: z.number().int().min(1).max(365) });
export const seasonConfigSchema = z.object({
  seasonId: z.string().min(1, 'Elige la temporada').max(40),
  /** Dia en que sale la preventa */
  sendDay: dayStr,
  /** Se repite cada año ese mismo dia */
  yearly: z.boolean(),
  /** Tambien a prospectos interesados en sus destinos */
  includeLeads: z.boolean(),
});
export type PostTripConfig = z.infer<typeof postTripConfigSchema>;
export type SeasonConfig = z.infer<typeof seasonConfigSchema>;

export const automationInputSchema = z
  .object({
    kind: z.enum(AUTOMATION_KIND_KEYS as [AutomationKind, ...AutomationKind[]]),
    name: z.string().trim().min(2, 'Ponle un nombre').max(60),
    enabled: z.boolean(),
    connectionId: z.string().min(1).max(40),
    templateId: z.string().min(1, 'Elige la plantilla').max(40),
    params: z.array(paramSchema).max(20),
    headerImage: z.string().url().startsWith('https://', 'La imagen debe ser https').max(1000).nullable(),
    sendHour: z.number().int().min(SEND_HOURS.from).max(SEND_HOURS.to - 1),
    config: z.record(z.unknown()),
  })
  .superRefine((v, ctx) => {
    const res = v.kind === 'POST_TRIP' ? postTripConfigSchema.safeParse(v.config) : v.kind === 'SEASON' ? seasonConfigSchema.safeParse(v.config) : { success: true as const };
    if (!res.success) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['config'], message: res.error.issues[0]?.message ?? 'Configuración inválida' });
  });
export type AutomationInput = z.infer<typeof automationInputSchema>;

// ─── Fechas (hora de Mexico) ────────────────────────────────────────────────

const TZ = 'America/Mexico_City';

/** Dia en Mexico: '2026-12-16'. */
export function dayKeyMx(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function hourMx(now = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(now));
}

/** El dia 'YYYY-MM-DD' movido N dias. */
export function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/**
 * ¿Hoy es su cumpleaños? La fecha se guarda a mediodia UTC, asi que se usa el mes y dia UTC.
 * Quien nacio el 29 de febrero se felicita el 28 en años no bisiestos.
 */
export function isBirthdayOn(birthDate: Date, today: string): boolean {
  const [y, m, d] = today.split('-').map(Number);
  const bm = birthDate.getUTCMonth() + 1;
  const bd = birthDate.getUTCDate();
  if (bm === 2 && bd === 29 && !isLeap(y)) return m === 2 && d === 28;
  return bm === m && bd === d;
}

/** ¿Toca la preventa hoy? (el dia exacto, o el mismo dia cada año) */
export function seasonDue(cfg: Pick<SeasonConfig, 'sendDay' | 'yearly'>, today: string): boolean {
  if (cfg.yearly) {
    const md = cfg.sendDay.slice(5);
    if (md === '02-29' && !isLeap(Number(today.slice(0, 4)))) return today.slice(5) === '02-28';
    return today.slice(5) === md;
  }
  return today === cfg.sendDay;
}

/** ¿Le toca correr ahora? Una vez al dia, desde su hora. */
export function automationDue(a: { kind: string; sendHour: number; lastRunDay: string | null; config: unknown }, now = new Date()): boolean {
  const today = dayKeyMx(now);
  if (a.lastRunDay === today) return false;
  if (hourMx(now) < a.sendHour || hourMx(now) >= SEND_HOURS.to) return false;
  if (a.kind === 'SEASON') {
    const cfg = seasonConfigSchema.safeParse(a.config);
    return cfg.success && seasonDue(cfg.data, today);
  }
  return true;
}

/** Proxima vez que sale (para mostrarla). null = ya no volvera a salir. */
export function nextRunDay(a: { kind: string; sendHour: number; lastRunDay: string | null; config: unknown }, now = new Date()): string | null {
  const today = dayKeyMx(now);
  const todayStill = a.lastRunDay !== today && hourMx(now) < SEND_HOURS.to;
  if (a.kind !== 'SEASON') return todayStill ? today : shiftDay(today, 1);
  const cfg = seasonConfigSchema.safeParse(a.config);
  if (!cfg.success) return null;
  const { sendDay, yearly } = cfg.data;
  if (!yearly) return sendDay > today || (sendDay === today && todayStill) ? sendDay : null;
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}-${sendDay.slice(5)}`;
  return thisYear > today || (thisYear === today && todayStill) ? thisYear : `${year + 1}-${sendDay.slice(5)}`;
}

export interface AutomationDTO {
  id: string;
  kind: AutomationKind;
  name: string;
  enabled: boolean;
  connectionId: string;
  templateId: string;
  templateName: string | null;
  params: z.infer<typeof paramSchema>[];
  headerImage: string | null;
  sendHour: number;
  config: Record<string, unknown>;
  lastRunAt: string | null;
  lastResult: string | null;
  nextRun: string | null;
  /** Envios de los ultimos 90 dias */
  totals: { runs: number; sent: number; read: number; replied: number; sales: number; amount: number };
}

export const hourLabel = (h: number) => `${h > 12 ? h - 12 : h}:00 ${h < 12 ? 'am' : 'pm'}`;
