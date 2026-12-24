// Decoraciones de temporada (Navidad, Día de Muertos, 14 de febrero…).
// Logica pura, sin React: decide que temporada aplica en una fecha dada
// (hora del centro de México) para que sea facil de probar.

export type SeasonId = 'navidad' | 'anio-nuevo' | 'amor' | 'madres' | 'patrias' | 'muertos';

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
};

/** [mes, dia] inclusive. Si inicio > fin, el rango cruza el año (dic → ene). */
const RANGES: { id: SeasonId; from: [number, number]; to: [number, number] }[] = [
  { id: 'anio-nuevo', from: [12, 31], to: [1, 2] },
  { id: 'navidad', from: [12, 1], to: [1, 6] },
  { id: 'amor', from: [2, 10], to: [2, 14] },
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

export function setSeasonalEnabled(on: boolean) {
  try {
    if (on) localStorage.removeItem(PREF_KEY);
    else localStorage.setItem(PREF_KEY, '1');
  } catch {
    /* modo privado: no se guarda */
  }
  window.dispatchEvent(new Event(SEASONAL_CHANGE_EVENT));
}
