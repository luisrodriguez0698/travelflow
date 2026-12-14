// Horario de atencion de la bandeja y reparto por turnos (sin base de datos: se prueba solo).

export interface DayHours {
  /** 0 = domingo ... 6 = sabado */
  day: number;
  open: string; // "09:00"
  close: string; // "19:00"
  closed: boolean;
}

export const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export const DEFAULT_HOURS: DayHours[] = [
  { day: 0, open: '10:00', close: '14:00', closed: true },
  { day: 1, open: '09:00', close: '19:00', closed: false },
  { day: 2, open: '09:00', close: '19:00', closed: false },
  { day: 3, open: '09:00', close: '19:00', closed: false },
  { day: 4, open: '09:00', close: '19:00', closed: false },
  { day: 5, open: '09:00', close: '19:00', closed: false },
  { day: 6, open: '10:00', close: '14:00', closed: false },
];

export const DEFAULT_AWAY_TEXT = '¡Hola! 👋 Gracias por escribirnos. En este momento estamos fuera de horario, te respondemos {abre}. 😊';

export const TIMEZONES = [
  ['America/Mexico_City', 'Centro de México'],
  ['America/Cancun', 'Quintana Roo'],
  ['America/Chihuahua', 'Chihuahua'],
  ['America/Mazatlan', 'Pacífico (Sinaloa, Nayarit, BCS)'],
  ['America/Hermosillo', 'Sonora'],
  ['America/Tijuana', 'Baja California'],
  ['America/Bogota', 'Colombia'],
  ['America/Lima', 'Perú'],
  ['America/Guatemala', 'Centroamérica'],
  ['America/New_York', 'EE. UU. Este'],
  ['America/Los_Angeles', 'EE. UU. Pacífico'],
  ['Europe/Madrid', 'España'],
] as const;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Horario guardado (JSON) a uno valido: dias faltantes o con horas raras toman el de fabrica. */
export function parseHours(raw: unknown): DayHours[] {
  const list = Array.isArray(raw) ? raw : [];
  return DEFAULT_HOURS.map((def) => {
    const d = list.find((x) => x && typeof x === 'object' && (x as DayHours).day === def.day) as Partial<DayHours> | undefined;
    if (!d) return def;
    const open = typeof d.open === 'string' && HHMM.test(d.open) ? d.open : def.open;
    const close = typeof d.close === 'string' && HHMM.test(d.close) ? d.close : def.close;
    return { day: def.day, open, close, closed: !!d.closed || toMin(close) <= toMin(open) };
  });
}

// Un formateador por zona horaria (crearlos es caro y las metricas lo usan miles de veces)
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    const opts = { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
    try {
      f = new Intl.DateTimeFormat('en-US', { ...opts, timeZone });
    } catch {
      f = new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'America/Mexico_City' });
    }
    formatters.set(timeZone, f);
  }
  return f;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Dia de la semana y minuto del dia en la zona horaria de la agencia. */
export function localTime(date: Date, timeZone: string): { day: number; minute: number } {
  const parts = formatterFor(timeZone).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { day: WEEKDAYS.indexOf(get('weekday')), minute: Number(get('hour')) * 60 + Number(get('minute')) };
}

export function isOpen(hours: DayHours[], timeZone: string, date = new Date()): boolean {
  const { day, minute } = localTime(date, timeZone);
  const h = hours.find((x) => x.day === day);
  return !!h && !h.closed && minute >= toMin(h.open) && minute < toMin(h.close);
}

/** "hoy a las 16:00" · "mañana a las 9:00" · "el lunes a las 9:00" (null si no abre nunca). */
export function nextOpeningLabel(hours: DayHours[], timeZone: string, date = new Date()): string | null {
  const { day, minute } = localTime(date, timeZone);
  for (let i = 0; i < 8; i++) {
    const d = (day + i) % 7;
    const h = hours.find((x) => x.day === d);
    if (!h || h.closed) continue;
    if (i === 0 && minute >= toMin(h.open)) continue; // hoy ya abrio (o ya cerro)
    const at = h.open.replace(/^0/, '');
    if (i === 0) return `hoy a las ${at}`;
    if (i === 1) return `mañana a las ${at}`;
    return `el ${DAY_NAMES[d].toLowerCase()} a las ${at}`;
  }
  return null;
}

/** Texto de fuera de horario con {abre} reemplazado. */
export function awayMessage(text: string, hours: DayHours[], timeZone: string, date = new Date()): string {
  return text.replace(/\{abre\}/g, nextOpeningLabel(hours, timeZone, date) ?? 'en cuanto volvamos');
}

/** Reparto por turnos: el siguiente despues del ultimo que recibio un chat. */
export function nextInTurn(pool: string[], last: string | null): string | null {
  if (!pool.length) return null;
  const i = last ? pool.indexOf(last) : -1;
  return pool[(i + 1) % pool.length];
}

/**
 * Minutos HABILES entre dos momentos: solo cuenta lo que cae dentro del horario.
 * Un mensaje de las 23:00 contestado a las 9:05 del dia siguiente = 5 min.
 * Recorre dia por dia en la hora local de la agencia (maximo 60 dias).
 */
export function businessMinutes(hours: DayHours[], timeZone: string, start: Date, end: Date): number {
  if (end <= start) return 0;
  let total = 0;
  let cursor = start;
  for (let i = 0; i < 60 && cursor < end; i++) {
    const { day, minute } = localTime(cursor, timeZone);
    const toMidnight = 24 * 60 - minute;
    const left = (end.getTime() - cursor.getTime()) / 60_000;
    const until = minute + Math.min(toMidnight, left); // fin del tramo de hoy (minuto local)
    const h = hours.find((x) => x.day === day);
    if (h && !h.closed) {
      const from = Math.max(minute, toMin(h.open));
      const to = Math.min(until, toMin(h.close));
      if (to > from) total += to - from;
    }
    if (left <= toMidnight) break;
    cursor = new Date(cursor.getTime() + toMidnight * 60_000);
  }
  return total;
}
