// Agenda del viaje armada con las fechas de los servicios (Etapa 1): que pasa
// cada dia (vuelos, traslados, check-in / check-out, tours). Se muestra en vivo
// en cada dia del itinerario y sirve para "Armar desde los servicios", que solo
// llena dias vacios y nunca pisa lo que la agencia escribio. Logica pura.

import { dayNumber, type DateInput } from './item-dates';
import { daySpan, dayRanges, LIMITS, totalDays, emptyItinerary, type Itinerary, type ItineraryDay } from './itinerary';

export type AgendaKind = 'CHECK_IN' | 'CHECK_OUT' | 'FLIGHT' | 'TRANSFER' | 'TOUR';

export interface AgendaEvent {
  /** Dia del viaje, 0 = dia de salida. */
  day: number;
  kind: AgendaKind;
  text: string;
  /** "10:30" o null. */
  time: string | null;
}

export interface AgendaItem {
  type: string;
  hotelName?: string | null;
  hotel?: { name?: string | null } | null;
  checkIn?: DateInput;
  checkOut?: DateInput;
  origin?: string | null;
  flightDestination?: string | null;
  airline?: string | null;
  flightNumber?: string | null;
  returnFlightNumber?: string | null;
  direction?: string | null;
  serviceDate?: DateInput;
  returnServiceDate?: DateInput;
  departureTime?: DateInput;
  returnDepartureTime?: DateInput;
  tourName?: string | null;
  description?: string | null;
  tourDate?: DateInput;
  transportType?: string | null;
}

/** Hora guardada sin fecha (zona de Mexico, igual que el portal). */
function hhmm(value: DateInput): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' });
}

const route = (a?: string | null, b?: string | null) => [a, b].filter(Boolean).join(' → ');
const extra = (...parts: (string | null | undefined)[]) => {
  const s = parts.filter(Boolean).join(' ');
  return s ? ` (${s})` : '';
};

// Sin hora: orden natural del dia (salida del hotel temprano, tours en la manana, llegada en la tarde)
const DEFAULT_MINUTES: Record<AgendaKind, number> = { CHECK_OUT: 600, TOUR: 540, TRANSFER: 720, FLIGHT: 720, CHECK_IN: 900 };
const minutes = (e: AgendaEvent) => (e.time ? Number(e.time.slice(0, 2)) * 60 + Number(e.time.slice(3, 5)) : DEFAULT_MINUTES[e.kind]);

/** Eventos del viaje por dia (ordenados por dia y hora). Sin fecha de salida no hay agenda. */
export function serviceAgenda(items: AgendaItem[], departure: DateInput): AgendaEvent[] {
  const start = dayNumber(departure);
  if (start === null) return [];
  const events: AgendaEvent[] = [];
  const push = (date: DateInput, kind: AgendaKind, text: string, time: DateInput = null) => {
    const n = dayNumber(date);
    if (n === null || n < start || n - start >= LIMITS.days * LIMITS.span) return;
    events.push({ day: n - start, kind, text, time: hhmm(time) });
  };

  for (const item of items) {
    const roundTrip = item.direction === 'IDA_Y_VUELTA';
    switch (item.type) {
      case 'HOTEL': {
        const name = item.hotelName || item.hotel?.name || 'el hotel';
        push(item.checkIn, 'CHECK_IN', `Check-in en ${name}`);
        push(item.checkOut, 'CHECK_OUT', `Check-out de ${name}`);
        break;
      }
      case 'FLIGHT':
        push(
          item.serviceDate,
          'FLIGHT',
          `Vuelo ${route(item.origin, item.flightDestination)}${extra(item.airline, item.flightNumber)}`.trim(),
          item.departureTime,
        );
        if (roundTrip)
          push(
            item.returnServiceDate,
            'FLIGHT',
            `Vuelo de regreso ${route(item.flightDestination, item.origin)}${extra(item.airline, item.returnFlightNumber)}`.trim(),
            item.returnDepartureTime,
          );
        break;
      case 'TRANSFER':
        push(item.serviceDate, 'TRANSFER', `Traslado ${route(item.origin, item.flightDestination)}${extra(item.transportType)}`.trim(), item.departureTime);
        if (roundTrip)
          push(
            item.returnServiceDate,
            'TRANSFER',
            `Traslado ${route(item.flightDestination, item.origin)}${extra(item.transportType)}`.trim(),
            item.returnDepartureTime,
          );
        break;
      case 'TOUR':
        push(item.tourDate, 'TOUR', item.tourName || item.description || 'Tour');
        break;
    }
  }
  return events.sort((a, b) => a.day - b.day || minutes(a) - minutes(b));
}

/** Eventos de una entrada del itinerario (dia 1 = indice 0; una entrada puede abarcar varios dias). */
export function eventsForRange(events: AgendaEvent[], from: number, to: number): AgendaEvent[] {
  return events.filter((e) => e.day >= from - 1 && e.day <= to - 1);
}

// ── Armar desde los servicios ──

function suggestDay(day: number, lastDay: number, events: AgendaEvent[], destination?: string | null): ItineraryDay {
  const today = events.filter((e) => e.day === day);
  const tours = today.filter((e) => e.kind === 'TOUR').map((e) => e.text);
  const checkIn = today.find((e) => e.kind === 'CHECK_IN');
  const hotel = checkIn?.text.replace(/^Check-in en /, '');
  if (day === 0) {
    return {
      title: destination ? `Llegada a ${destination}` : 'Llegada',
      description: hotel && hotel !== 'el hotel' ? `Llegada al destino y registro en ${hotel}.` : 'Llegada al destino.',
    };
  }
  if (day === lastDay && lastDay > 0) {
    return { title: 'Regreso a casa', description: today.some((e) => e.kind === 'CHECK_OUT') ? 'Check-out y regreso.' : 'Regreso.' };
  }
  if (tours.length) return { title: tours.join(' · '), description: `Disfruta de: ${tours.join(', ')}.` };
  if (hotel && hotel !== 'el hotel') return { title: `Cambio a ${hotel}`, description: `Check-out y registro en ${hotel}.` };
  return { title: 'Día libre', description: 'Día libre para disfrutar del destino.' };
}

export interface BuildResult {
  itinerary: Itinerary;
  /** Entradas nuevas al final. */
  added: number;
  /** Entradas que estaban vacias y se llenaron. */
  filled: number;
}

/**
 * Llena el itinerario con los servicios: completa las entradas vacias y agrega
 * los dias que faltan hasta el regreso. Lo que ya tiene texto no se toca.
 */
export function buildItineraryFromServices(
  current: Itinerary | null,
  opts: { items: AgendaItem[]; departure: DateInput; returnDate?: DateInput; destination?: string | null },
): BuildResult {
  const it = current ?? emptyItinerary();
  const events = serviceAgenda(opts.items, opts.departure);
  const start = dayNumber(opts.departure);
  const end = dayNumber(opts.returnDate);
  const lastFromServices = events.length ? events[events.length - 1].day : 0;
  const tripDays = Math.min(start !== null && end !== null && end >= start ? end - start + 1 : lastFromServices + 1, LIMITS.days);
  const lastDay = tripDays - 1;

  let filled = 0;
  const ranges = dayRanges(it.days);
  const days = it.days.map((d, i) => {
    if (d.title.trim() || d.description.trim() || d.note?.trim()) return d;
    filled++;
    return { ...suggestDay(ranges[i].from - 1, lastDay, events, opts.destination), ...(daySpan(d) > 1 && { span: d.span }) };
  });

  let added = 0;
  for (let day = totalDays(it); day < tripDays && days.length < LIMITS.days; day++) {
    days.push(suggestDay(day, lastDay, events, opts.destination));
    added++;
  }
  return { itinerary: { ...it, days }, added, filled };
}
