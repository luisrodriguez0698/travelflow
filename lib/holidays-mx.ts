// Dias feriados de Mexico para la Agenda. Sin servidor: lo prueban los tests.
// - Oficiales (descanso obligatorio, Ley Federal del Trabajo art. 74).
// - Comunes: no son obligatorios, pero muchas agencias descansan o trabajan distinto.

export interface Holiday {
  /** YYYY-MM-DD */
  day: string;
  name: string;
  official: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const key = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Dia del mes del n-esimo lunes (n = 1, 2, 3...). */
function nthMonday(y: number, month: number, n: number): number {
  const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay(); // 0 = domingo
  const firstMonday = 1 + ((8 - first) % 7);
  return firstMonday + (n - 1) * 7;
}

/** Domingo de Pascua (algoritmo de Meeus/Jones/Butcher). */
export function easterSunday(y: number): { month: number; day: number } {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

function shift(y: number, month: number, day: number, delta: number): string {
  const d = new Date(Date.UTC(y, month - 1, day + delta));
  return key(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Feriados de un año. */
export function mexicanHolidays(y: number): Holiday[] {
  const list: Holiday[] = [
    { day: key(y, 1, 1), name: 'Año Nuevo', official: true },
    { day: key(y, 2, nthMonday(y, 2, 1)), name: 'Día de la Constitución', official: true },
    { day: key(y, 3, nthMonday(y, 3, 3)), name: 'Natalicio de Benito Juárez', official: true },
    { day: key(y, 5, 1), name: 'Día del Trabajo', official: true },
    { day: key(y, 9, 16), name: 'Día de la Independencia', official: true },
    { day: key(y, 11, nthMonday(y, 11, 3)), name: 'Día de la Revolución', official: true },
    { day: key(y, 12, 25), name: 'Navidad', official: true },
  ];
  // Transmision del Poder Ejecutivo Federal: cada 6 años (2024, 2030...)
  if (y >= 2024 && (y - 2024) % 6 === 0) list.push({ day: key(y, 10, 1), name: 'Transmisión del Poder Ejecutivo', official: true });
  const easter = easterSunday(y);
  list.push(
    { day: shift(y, easter.month, easter.day, -3), name: 'Jueves Santo', official: false },
    { day: shift(y, easter.month, easter.day, -2), name: 'Viernes Santo', official: false },
    { day: key(y, 11, 2), name: 'Día de Muertos', official: false },
    { day: key(y, 12, 12), name: 'Día de la Virgen de Guadalupe', official: false },
    { day: key(y, 12, 24), name: 'Nochebuena', official: false },
    { day: key(y, 12, 31), name: 'Fin de año', official: false }
  );
  return list.sort((a, b) => a.day.localeCompare(b.day));
}

/** Feriados entre dos dias (YYYY-MM-DD, inclusive). */
export function holidaysBetween(from: string, to: string): Holiday[] {
  const y0 = +from.slice(0, 4);
  const y1 = +to.slice(0, 4);
  const out: Holiday[] = [];
  for (let y = y0; y <= y1; y++) out.push(...mexicanHolidays(y).filter((h) => h.day >= from && h.day <= to));
  return out;
}
