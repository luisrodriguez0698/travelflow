// Cambios sin guardar: compara lo que se cargo con lo que hay ahora en el
// formulario, campo por campo. Logica pura (sin React) para usarla en cualquier
// formulario y en las pruebas.
//
// Reglas de comparacion (lo que el usuario percibe como "igual"):
//   - null, undefined y '' son lo mismo (campo vacio).
//   - Los textos se comparan sin espacios al inicio y al final.
//   - Numeros y textos numericos iguales son lo mismo (5 y '5').
//   - Las fechas se comparan por dia (la hora no cuenta).
//   - Listas y objetos se comparan por contenido, en el mismo orden.

type Plain = string | number | boolean | null | Plain[] | { [k: string]: Plain };

function isDateLike(v: unknown): v is Date {
  return v instanceof Date && !Number.isNaN(v.getTime());
}

function normalize(v: unknown): Plain {
  if (v === null || v === undefined) return null;
  if (isDateLike(v)) return `${v.getFullYear()}-${v.getMonth() + 1}-${v.getDate()}`;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return null;
    // Fechas ISO (vienen asi del servidor): por dia
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
      const d = new Date(s);
      if (!Number.isNaN(d.getTime())) return normalize(d);
    }
    return s;
  }
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.map(normalize);
  if (typeof v === 'object') {
    const out: { [k: string]: Plain } = {};
    for (const k of Object.keys(v as object).sort()) {
      const n = normalize((v as Record<string, unknown>)[k]);
      if (n !== null) out[k] = n;
    }
    return out;
  }
  return null;
}

/** Igual para el usuario (ver reglas arriba). */
export function sameValue(a: unknown, b: unknown): boolean {
  const na = normalize(a);
  const nb = normalize(b);
  if (typeof na === 'number' && typeof nb === 'string') return String(na) === nb;
  if (typeof na === 'string' && typeof nb === 'number') return na === String(nb);
  return JSON.stringify(na) === JSON.stringify(nb);
}

/**
 * Campos que cambiaron. Sin original (formulario nuevo) no hay cambios que marcar:
 * todo es nuevo y marcarlo en amarillo solo estorbaria.
 */
export function changedKeys<T extends object>(original: T | null | undefined, current: T, keys?: readonly (keyof T)[]): (keyof T)[] {
  if (!original) return [];
  const list = keys ?? (Object.keys({ ...original, ...current }) as (keyof T)[]);
  return list.filter((k) => !sameValue(original[k], current[k]));
}

const DATE_FMT: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };

/** Texto corto del valor anterior para el aviso ("antes: Plan Europeo"). */
export function beforeLabel(value: unknown, max = 60): string {
  if (isDateLike(value)) return value.toLocaleDateString('es-MX', DATE_FMT);
  const ymd = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim()) : null;
  if (ymd) return new Date(+ymd[1], +ymd[2] - 1, +ymd[3]).toLocaleDateString('es-MX', DATE_FMT);
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value.trim())) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString('es-MX', DATE_FMT);
  }
  const n = normalize(value);
  if (n === null) return 'vacío';
  if (typeof n === 'boolean') return n ? 'Sí' : 'No';
  if (Array.isArray(n)) return n.length === 0 ? 'vacío' : `${n.length} elemento${n.length === 1 ? '' : 's'}`;
  if (typeof n === 'object') return 'otro valor';
  const s = String(n);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** HH:mm de una hora guardada sin fecha (hora de Mexico, como se muestra en la app). */
function timeOfDay(v: unknown): unknown {
  const d = isDateLike(v) ? v : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) return v;
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' });
}

export interface ListDiff<T> {
  /** Posiciones (en la lista actual) de lo agregado sin guardar. */
  added: Set<number>;
  /** Posiciones (en la lista actual) de lo que cambio. */
  modified: Set<number>;
  /** Lo que estaba guardado y se quito. */
  removed: T[];
  count: number;
}

/**
 * Cambios en una lista de registros con id (p. ej. los servicios de una venta):
 * agregados (sin id o con id nuevo), modificados y quitados. ignore: campos que
 * no cuentan (orden, datos solo de pantalla).
 */
export function diffById<T extends { id?: string | null }>(original: T[] | null | undefined, current: T[], ignore: readonly string[] = []): ListDiff<T> {
  const added = new Set<number>();
  const modified = new Set<number>();
  if (!original) return { added, modified, removed: [], count: 0 };
  const strip = (item: T) => {
    const copy: Record<string, unknown> = { ...item };
    for (const k of ignore) delete copy[k];
    // Horas (departureTime...): se guardan sin fecha, se comparan solo HH:mm
    for (const k of Object.keys(copy)) if (k.endsWith('Time')) copy[k] = timeOfDay(copy[k]);
    return copy;
  };
  const byId = new Map(original.filter((o) => o.id).map((o) => [o.id as string, o]));
  const seen = new Set<string>();
  current.forEach((item, i) => {
    const before = item.id ? byId.get(item.id) : undefined;
    if (!before) return void added.add(i);
    seen.add(item.id as string);
    if (!sameValue(strip(before), strip(item))) modified.add(i);
  });
  const removed = original.filter((o) => o.id && !seen.has(o.id));
  return { added, modified, removed, count: added.size + modified.size + removed.length };
}
