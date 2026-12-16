// Reglas de vacaciones y permisos del equipo (sin base de datos: sirve en
// servidor y navegador, y lo prueban los tests).
//
// Vacaciones segun la Ley Federal del Trabajo (art. 76, reforma 2023):
// 1 año = 12 dias, +2 por año hasta 20 (5 años); despues +2 cada 5 años.

import { z } from 'zod';
import { holidaysBetween } from './holidays-mx';

export const ABSENCE_KINDS = {
  VACATION: { label: 'Vacaciones', emoji: '🌴', public: 'de vacaciones' },
  PERSONAL: { label: 'Permiso personal', emoji: '🙋', public: 'fuera' },
  SICK: { label: 'Incapacidad', emoji: '🤒', public: 'fuera' },
  HOME_OFFICE: { label: 'Home office', emoji: '🏠', public: 'en home office' },
  OTHER: { label: 'Otro', emoji: '📝', public: 'fuera' },
} as const;
export type AbsenceKind = keyof typeof ABSENCE_KINDS;
export const ABSENCE_KIND_KEYS = Object.keys(ABSENCE_KINDS) as AbsenceKind[];

export const ABSENCE_STATUS = {
  PENDING: { label: 'Por aprobar', tone: 'amber' },
  APPROVED: { label: 'Aprobada', tone: 'emerald' },
  REJECTED: { label: 'Rechazada', tone: 'red' },
  CANCELLED: { label: 'Cancelada', tone: 'slate' },
} as const;
export type AbsenceStatus = keyof typeof ABSENCE_STATUS;

/** Quien trabaja desde casa sigue disponible (p. ej. para recibir chats). */
export const isUnavailable = (kind: string) => kind !== 'HOME_OFFICE';

export const WEEKDAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5];

/** "1,2,3,4,5" -> [1,2,3,4,5] (si viene mal, lunes a viernes). */
export function parseWorkDays(raw: string | null | undefined): number[] {
  const days = Array.from(new Set((raw ?? '').split(',').filter((s) => s.trim() !== '').map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))).sort((a, b) => a - b);
  return days.length ? days : DEFAULT_WORK_DAYS;
}

/** Dias de vacaciones que corresponden por años cumplidos (LFT art. 76). */
export function lftVacationDays(years: number): number {
  if (years < 1) return 0;
  if (years <= 5) return 10 + 2 * years;
  return 22 + 2 * Math.floor((years - 6) / 5);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, '0');
const at = (day: string) => new Date(`${day}T12:00:00Z`);
const keyOf = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/**
 * Dias habiles entre dos fechas (inclusive): solo los dias laborables de la
 * agencia y sin los feriados oficiales (los no oficiales si cuentan).
 */
export function countWorkDays(start: string, end: string, workDays: number[]): number {
  if (!DAY_RE.test(start) || !DAY_RE.test(end) || end < start) return 0;
  const off = new Set(holidaysBetween(start, end).filter((h) => h.official).map((h) => h.day));
  let n = 0;
  for (let d = at(start); keyOf(d) <= end && n < 400; d.setUTCDate(d.getUTCDate() + 1)) {
    const k = keyOf(d);
    if (workDays.includes(d.getUTCDay()) && !off.has(k)) n++;
  }
  return n;
}

/** Feriados oficiales que caen en el rango (para explicarlo al pedir). */
export const officialHolidaysIn = (start: string, end: string) => holidaysBetween(start, end).filter((h) => h.official);

/** ¿Se enciman dos rangos de dias (inclusive)? */
export const overlaps = (a: { startDay: string; endDay: string }, b: { startDay: string; endDay: string }) =>
  a.startDay <= b.endDay && b.startDay <= a.endDay;

function addYears(day: string, years: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const yy = y + years;
  const leap = (yy % 4 === 0 && yy % 100 !== 0) || yy % 400 === 0;
  return `${yy}-${pad(m)}-${pad(m === 2 && d === 29 && !leap ? 28 : d)}`;
}

export interface VacationBalance {
  /** Sin fecha de ingreso no se puede calcular */
  hasHireDate: boolean;
  /** Años cumplidos en la agencia */
  years: number;
  /** Inicio del periodo actual (ultimo aniversario o la fecha de ingreso) */
  periodStart: string | null;
  /** Proximo aniversario */
  nextAnniversary: string | null;
  /** Dias que tocan en el proximo aniversario */
  nextDays: number;
  /** Dias que le corresponden en este periodo (ley) */
  entitled: number;
  /** Ajuste manual (dias pendientes de antes, regalados o descontados) */
  adjust: number;
  /** Aprobados en este periodo */
  used: number;
  /** Por aprobar en este periodo */
  pending: number;
  /** entitled + adjust - used */
  available: number;
}

/**
 * Saldo de vacaciones del periodo actual: lo que toca por ley en el ultimo
 * aniversario, mas el ajuste, menos lo aprobado desde ese aniversario.
 */
export function vacationBalance(
  hireDay: string | null,
  adjust: number,
  absences: { kind: string; status: string; startDay: string; days: number }[],
  today: string
): VacationBalance {
  if (!hireDay || !DAY_RE.test(hireDay) || hireDay > today) {
    return { hasHireDate: !!hireDay, years: 0, periodStart: null, nextAnniversary: null, nextDays: 12, entitled: 0, adjust, used: 0, pending: 0, available: adjust };
  }
  let years = Number(today.slice(0, 4)) - Number(hireDay.slice(0, 4));
  if (addYears(hireDay, years) > today) years--;
  const periodStart = addYears(hireDay, years);
  const inPeriod = absences.filter((a) => a.kind === 'VACATION' && a.startDay >= periodStart);
  const sum = (s: string) => Math.round(inPeriod.filter((a) => a.status === s).reduce((t, a) => t + a.days, 0) * 10) / 10;
  const entitled = lftVacationDays(years);
  const used = sum('APPROVED');
  return {
    hasHireDate: true,
    years,
    periodStart,
    nextAnniversary: addYears(hireDay, years + 1),
    nextDays: lftVacationDays(years + 1),
    entitled,
    adjust,
    used,
    pending: sum('PENDING'),
    available: Math.round((entitled + adjust - used) * 10) / 10,
  };
}

export const absenceRequestSchema = z
  .object({
    kind: z.enum(ABSENCE_KIND_KEYS as [AbsenceKind, ...AbsenceKind[]]),
    startDay: z.string().regex(DAY_RE, 'Fecha inválida'),
    endDay: z.string().regex(DAY_RE, 'Fecha inválida'),
    halfDay: z.boolean().default(false),
    reason: z.string().trim().max(500).nullable().optional(),
    /** Solo quien aprueba: registrarla a nombre de otra persona */
    userId: z.string().min(1).max(40).optional(),
  })
  .refine((v) => v.endDay >= v.startDay, { message: 'La fecha final debe ser igual o después del inicio', path: ['endDay'] })
  .refine((v) => !v.halfDay || v.startDay === v.endDay, { message: 'Medio día solo aplica a un solo día', path: ['halfDay'] });
export type AbsenceRequest = z.infer<typeof absenceRequestSchema>;

/** Lo que una persona ve de una ausencia (el motivo solo si le toca). */
export interface AbsenceDTO {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string | null;
  kind: AbsenceKind;
  startDay: string;
  endDay: string;
  halfDay: boolean;
  days: number;
  status: AbsenceStatus;
  reason: string | null;
  decisionNote: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  createdAt: string;
  /** Puede aprobarla / rechazarla */
  canDecide: boolean;
  /** Puede cancelarla */
  canCancel: boolean;
}

export interface TeamMemberDTO {
  id: string;
  name: string;
  avatar: string | null;
  jobTitle: string | null;
  hireDate: string | null;
  birthDate: string | null;
  vacationAdjust: number;
  balance: VacationBalance;
  /** Hoy fuera (aprobada) */
  outToday: { kind: AbsenceKind; until: string } | null;
}

/** "3 al 7 de feb" / "12 de feb" (para listas cortas). */
export function rangeLabel(start: string, end: string): string {
  const f = (d: string, withMonth: boolean) =>
    at(d).toLocaleDateString('es-MX', { day: 'numeric', ...(withMonth ? { month: 'short' } : {}), timeZone: 'UTC' });
  if (start === end) return f(start, true);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return `${f(start, !sameMonth)} al ${f(end, true)}`;
}

export const daysLabel = (n: number) => `${n % 1 === 0 ? n : n.toFixed(1)} ${n === 1 ? 'día' : 'días'}`;
