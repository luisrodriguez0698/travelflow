// Fechas de cada servicio de una venta / cotizacion, siempre dentro del viaje
// (Fecha de Salida → Fecha de Regreso). Lo usan el formulario (para avisar y no
// dejar guardar) y la API (para no aceptar fechas fuera del viaje).
//
//   Habitacion: Entrada (checkIn) y Salida (checkOut). Obligatorias si el viaje
//               tiene fecha de salida; las noches salen de ellas.
//   Tour:       tourDate (opcional), dentro del viaje.
//   Vuelo / Transporte: serviceDate (ida) y returnServiceDate (regreso, solo
//               ida y vuelta), opcionales, dentro del viaje.

export type DateInput = Date | string | null | undefined;

export interface DatedItem {
  type: string;
  checkIn?: DateInput;
  checkOut?: DateInput;
  tourDate?: DateInput;
  serviceDate?: DateInput;
  returnServiceDate?: DateInput;
  direction?: string | null;
  tourName?: string | null;
  roomType?: string | null;
  airline?: string | null;
  transportType?: string | null;
}

export interface TripRange {
  start?: DateInput;
  end?: DateInput;
}

export const ITEM_DATE_KEYS = ['checkIn', 'checkOut', 'serviceDate', 'returnServiceDate'] as const;

/** Fecha valida o null (acepta Date o texto ISO). */
export function toDate(value: DateInput): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Numero de dia (sin hora) para comparar fechas sin que importe la hora guardada. */
export function dayNumber(value: DateInput): number | null {
  const d = toDate(value);
  return d ? Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000) : null;
}

/** Noches entre la entrada y la salida (null si falta alguna). */
export function nightsBetween(checkIn: DateInput, checkOut: DateInput): number | null {
  const a = dayNumber(checkIn);
  const b = dayNumber(checkOut);
  return a === null || b === null ? null : b - a;
}

/** Mismo dia a medianoche local + n dias. */
export function addDays(value: Date, n: number): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate() + n);
}

const fmt = (value: DateInput) => {
  const d = toDate(value);
  return d ? d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '';
};

/** Nombre corto del servicio para los mensajes. */
export function itemLabel(item: DatedItem): string {
  if (item.type === 'HOTEL') return item.roomType ? `Habitación ${item.roomType}` : 'Habitación';
  if (item.type === 'TOUR') return item.tourName ? `Tour ${item.tourName}` : 'Tour';
  if (item.type === 'FLIGHT') return item.airline ? `Vuelo ${item.airline}` : 'Vuelo';
  if (item.type === 'TRANSFER') return item.transportType ? `Transporte ${item.transportType}` : 'Transporte';
  return 'Servicio';
}

/** Problemas de fechas de un servicio respecto al viaje ([] = todo bien). */
export function itemDateProblems(item: DatedItem, trip: TripRange): string[] {
  const start = dayNumber(trip.start);
  const end = dayNumber(trip.end);
  const problems: string[] = [];
  const outside = (value: DateInput, what: string) => {
    const d = dayNumber(value);
    if (d === null) return;
    if (start !== null && d < start) problems.push(`${what} (${fmt(value)}) es antes de la salida del viaje (${fmt(trip.start)})`);
    else if (end !== null && d > end) problems.push(`${what} (${fmt(value)}) es después del regreso del viaje (${fmt(trip.end)})`);
  };

  if (item.type === 'HOTEL') {
    const inDay = dayNumber(item.checkIn);
    const outDay = dayNumber(item.checkOut);
    if (start !== null && (inDay === null || outDay === null)) {
      problems.push('Faltan las fechas de entrada y salida');
      return problems;
    }
    if (inDay !== null && outDay !== null && outDay <= inDay) problems.push('La salida debe ser al menos un día después de la entrada');
    outside(item.checkIn, 'La entrada');
    outside(item.checkOut, 'La salida');
  } else if (item.type === 'TOUR') {
    outside(item.tourDate, 'La fecha del tour');
  } else if (item.type === 'FLIGHT' || item.type === 'TRANSFER') {
    outside(item.serviceDate, 'La fecha de ida');
    if (item.direction === 'IDA_Y_VUELTA') {
      outside(item.returnServiceDate, 'La fecha de regreso');
      const a = dayNumber(item.serviceDate);
      const b = dayNumber(item.returnServiceDate);
      if (a !== null && b !== null && b < a) problems.push('La fecha de regreso es antes de la de ida');
    }
  }
  return problems;
}

/** Primer problema de fechas de la lista, listo para mostrarse ("Habitación Doble: ..."), o null. */
export function firstItemDateProblem(items: DatedItem[], trip: TripRange): string | null {
  for (const item of items) {
    const [problem] = itemDateProblems(item, trip);
    if (problem) return `${itemLabel(item)}: ${problem}`;
  }
  return null;
}

/** Fechas del servicio listas para guardar (solo las que aplican a su tipo). */
export function itemDbDates(item: DatedItem): { checkIn: Date | null; checkOut: Date | null; serviceDate: Date | null; returnServiceDate: Date | null } {
  const hotel = item.type === 'HOTEL';
  const route = item.type === 'FLIGHT' || item.type === 'TRANSFER';
  return {
    checkIn: hotel ? toDate(item.checkIn) : null,
    checkOut: hotel ? toDate(item.checkOut) : null,
    serviceDate: route ? toDate(item.serviceDate) : null,
    returnServiceDate: route && item.direction === 'IDA_Y_VUELTA' ? toDate(item.returnServiceDate) : null,
  };
}

/** Noches de una habitacion con fechas (las fechas mandan sobre lo capturado). */
export function hotelNights(item: DatedItem): number | null {
  if (item.type !== 'HOTEL') return null;
  const n = nightsBetween(item.checkIn, item.checkOut);
  return n !== null && n > 0 ? n : null;
}
