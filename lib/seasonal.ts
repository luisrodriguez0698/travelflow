// Decoraciones de temporada (Navidad, Día de Muertos, 14 de febrero…).
// Logica pura, sin React: decide que temporada aplica en una fecha dada
// (hora del centro de México) para que sea facil de probar.

// 'aniversario' no tiene fechas fijas: es el aniversario de cada agencia (ver anniversaryYears)
export type SeasonId = 'navidad' | 'anio-nuevo' | 'amor' | 'madres' | 'patrias' | 'muertos' | 'aniversario';

export type ParticleKind = 'snow' | 'emoji' | 'confetti';

export interface SeasonTheme {
  id: SeasonId;
  /** Saludo corto (lo dice Pilo al pasarle el mouse). */
  greeting: string;
  particle: ParticleKind;
  /** Emojis que caen (particle = 'emoji'). */
  emojis?: string[];
  /** Colores del confeti (particle = 'confetti'). */
  colors?: string[];
}

export const SEASONS: Record<SeasonId, SeasonTheme> = {
  navidad: { id: 'navidad', greeting: '¡Felices fiestas!', particle: 'snow' },
  'anio-nuevo': {
    id: 'anio-nuevo',
    greeting: '¡Feliz año nuevo!',
    particle: 'confetti',
    colors: ['#fbbf24', '#f59e0b', '#fde68a', '#e5e7eb', '#a78bfa'],
  },
  amor: { id: 'amor', greeting: '¡Feliz día del amor y la amistad!', particle: 'emoji', emojis: ['❤️', '💕', '💗', '🩷'] },
  madres: { id: 'madres', greeting: '¡Feliz día de las madres!', particle: 'emoji', emojis: ['🌸', '🌷', '🌺', '💐'] },
  patrias: {
    id: 'patrias',
    greeting: '¡Viva México!',
    particle: 'confetti',
    colors: ['#16a34a', '#f8fafc', '#dc2626'],
  },
  muertos: { id: 'muertos', greeting: '¡Feliz Día de Muertos!', particle: 'emoji', emojis: ['🌼', '🏵️', '🕯️', '💀'] },
  aniversario: {
    id: 'aniversario',
    greeting: '¡Feliz aniversario!',
    particle: 'confetti',
    colors: ['#fbbf24', '#f59e0b', '#f472b6', '#38bdf8', '#a78bfa'],
  },
};

/** [mes, dia] inclusive. Si inicio > fin, el rango cruza el año (dic → ene). */
const RANGES: { id: SeasonId; from: [number, number]; to: [number, number] }[] = [
  { id: 'anio-nuevo', from: [12, 31], to: [1, 2] },
  { id: 'navidad', from: [12, 1], to: [1, 6] },
  // Todo febrero hasta el 14 (corazones); despues ya paso el dia
  { id: 'amor', from: [2, 1], to: [2, 14] },
  { id: 'madres', from: [5, 6], to: [5, 10] },
  { id: 'patrias', from: [9, 13], to: [9, 16] },
  { id: 'muertos', from: [10, 28], to: [11, 2] },
];

/** Mes y dia en la hora del centro de México. */
export function mexicoMonthDay(date: Date): [number, number] {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', month: 'numeric', day: 'numeric' }).formatToParts(date);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);
  return [month, day];
}

/** Temporada activa en esa fecha, o null. Año nuevo gana sobre Navidad. */
export function seasonFor(date: Date): SeasonTheme | null {
  const [m, d] = mexicoMonthDay(date);
  const v = m * 100 + d;
  for (const r of RANGES) {
    const from = r.from[0] * 100 + r.from[1];
    const to = r.to[0] * 100 + r.to[1];
    const inside = from <= to ? v >= from && v <= to : v >= from || v <= to;
    if (inside) return SEASONS[r.id];
  }
  return null;
}

/** Dias que dura la carta de aniversario (el dia y los 2 siguientes, por si cae en fin de semana). */
export const ANNIVERSARY_DAYS = 3;

/**
 * Años que cumple la agencia si su aniversario (YYYY-MM-DD, el que guardo en
 * Configuracion) cae en esta fecha o en los dias siguientes; si no, null.
 * Cada agencia tiene su fecha. Desde el primer año (no el dia que se fundo).
 * Un 29 de febrero se celebra el 28 en años no bisiestos.
 */
export function anniversaryYears(anniversary: string | null | undefined, date: Date): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(anniversary ?? '');
  if (!m) return null;
  const [y0, m0, d0] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const year = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', year: 'numeric' }).format(date));
  const [month, day] = mexicoMonthDay(date);
  const today = Date.UTC(year, month - 1, day);
  // El de este año y el del año pasado (si cae el 31 de diciembre, la ventana cruza el año)
  for (const y of [year, year - 1]) {
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const dd = m0 === 2 && d0 === 29 && !leap ? 28 : d0;
    const diff = (today - Date.UTC(y, m0 - 1, dd)) / 86_400_000;
    if (diff >= 0 && diff < ANNIVERSARY_DAYS) return y - y0 >= 1 ? y - y0 : null;
  }
  return null;
}

export function isSeasonId(value: string | null | undefined): value is SeasonId {
  return !!value && Object.prototype.hasOwnProperty.call(SEASONS, value);
}

// ── Preferencia por dispositivo ──
const PREF_KEY = 'niix:seasonal-off';
export const SEASONAL_CHANGE_EVENT = 'niix:seasonal-change';

export function isSeasonalEnabled(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== '1';
  } catch {
    return true;
  }
}

/** Solo el fondo animado (nieve, corazones, confeti y la nieve sobre tarjetas). Pilo y la postal siguen. */
const BACKDROP_KEY = 'niix:seasonal-backdrop-off';

export function isSeasonalBackdropEnabled(): boolean {
  try {
    return localStorage.getItem(BACKDROP_KEY) !== '1';
  } catch {
    return true;
  }
}

export function setSeasonalBackdropEnabled(on: boolean) {
  try {
    if (on) localStorage.removeItem(BACKDROP_KEY);
    else localStorage.setItem(BACKDROP_KEY, '1');
  } catch {
    /* modo privado: no se guarda */
  }
  window.dispatchEvent(new Event(SEASONAL_CHANGE_EVENT));
}

export function setSeasonalEnabled(on: boolean) {
  try {
    if (on) localStorage.removeItem(PREF_KEY);
    else localStorage.setItem(PREF_KEY, '1');
  } catch {
    /* modo privado: no se guarda */
  }
  window.dispatchEvent(new Event(SEASONAL_CHANGE_EVENT));
}
