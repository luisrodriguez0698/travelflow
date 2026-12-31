// Texto del detalle de cada servicio de una venta (hotel, vuelo, tour, traslado).
// Logica pura (sin React) para la tarjeta de la columna "Servicios" y sus pruebas.

import { nightsBetween, toDate, type DateInput } from './item-dates';

export interface ServiceItem {
  type: string;
  description?: string | null;
  reservationNumber?: string | null;
  hotel?: { name: string } | null;
  roomType?: string | null;
  plan?: string | null;
  numAdults?: number | null;
  numChildren?: number | null;
  checkIn?: DateInput;
  checkOut?: DateInput;
  airline?: string | null;
  flightNumber?: string | null;
  origin?: string | null;
  flightDestination?: string | null;
  flightClass?: string | null;
  direction?: string | null;
  serviceDate?: DateInput;
  returnServiceDate?: DateInput;
  departureTime?: DateInput;
  tourName?: string | null;
  tourDate?: DateInput;
  numPeople?: number | null;
  transportType?: string | null;
  supplier?: { name: string } | null;
}

const TYPE_LABEL: Record<string, string> = { HOTEL: 'Hotel', FLIGHT: 'Vuelo', TOUR: 'Tour', TRANSFER: 'Traslado', OTHER: 'Otro' };
export const serviceTypeLabel = (t: string) => TYPE_LABEL[t] ?? TYPE_LABEL.OTHER;

const CLASS: Record<string, string> = { ECONOMICA: 'Económica', BUSINESS: 'Business', PRIMERA: 'Primera clase' };
const DIRECTION: Record<string, string> = { IDA: 'Solo ida', REGRESO: 'Regreso', IDA_Y_VUELTA: 'Ida y vuelta' };

const day = (v: DateInput) => toDate(v)?.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) ?? null;
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const join = (parts: (string | null | undefined | false)[], sep = ' · ') => parts.filter(Boolean).join(sep);

/** Titulo y lineas de detalle de un servicio. */
export function describeService(item: ServiceItem): { title: string; lines: string[] } {
  switch (item.type) {
    case 'HOTEL': {
      const nights = nightsBetween(item.checkIn, item.checkOut);
      const people = join(
        [item.numAdults ? plural(item.numAdults, 'adulto', 'adultos') : null, item.numChildren ? plural(item.numChildren, 'menor', 'menores') : null],
        ', ',
      );
      return {
        title: item.hotel?.name || item.description || 'Hotel',
        lines: [
          join([item.roomType && `Habitación ${item.roomType}`, item.plan]),
          join([
            day(item.checkIn) && day(item.checkOut) ? `${day(item.checkIn)} → ${day(item.checkOut)}` : null,
            nights ? plural(nights, 'noche', 'noches') : null,
          ]),
          people,
        ].filter(Boolean),
      };
    }
    case 'FLIGHT': {
      const route = item.origin || item.flightDestination ? `${item.origin || '?'} → ${item.flightDestination || '?'}` : null;
      const go = day(item.serviceDate ?? item.departureTime);
      const back = item.direction === 'IDA_Y_VUELTA' ? day(item.returnServiceDate) : null;
      return {
        title: join([item.airline, item.flightNumber], ' ') || 'Vuelo',
        lines: [
          route ?? '',
          join([
            item.direction ? (DIRECTION[item.direction] ?? item.direction) : null,
            item.flightClass ? (CLASS[item.flightClass] ?? item.flightClass) : null,
          ]),
          go ? (back ? `${go} · regreso ${back}` : go) : '',
        ].filter(Boolean),
      };
    }
    case 'TOUR':
      return {
        title: item.tourName || item.description || 'Tour',
        lines: [join([day(item.tourDate), item.numPeople ? plural(item.numPeople, 'persona', 'personas') : null])].filter(Boolean),
      };
    case 'TRANSFER': {
      const go = day(item.serviceDate);
      const back = item.direction === 'IDA_Y_VUELTA' ? day(item.returnServiceDate) : null;
      return {
        title: item.transportType ? `Traslado en ${item.transportType.toLowerCase()}` : item.description || 'Traslado',
        lines: [item.transportType && item.description ? item.description : '', go ? (back ? `${go} · regreso ${back}` : go) : ''].filter(Boolean),
      };
    }
    default:
      return { title: item.description || 'Otro servicio', lines: [] };
  }
}

/** "Hotel · Vuelo · 2 traslados" (para la tarjeta del celular). */
export function servicesSummary(items: ServiceItem[]): string {
  const counts = items.reduce<Record<string, number>>((acc, i) => ({ ...acc, [i.type]: (acc[i.type] ?? 0) + 1 }), {});
  const many: Record<string, string> = { HOTEL: 'hoteles', FLIGHT: 'vuelos', TOUR: 'tours', TRANSFER: 'traslados', OTHER: 'otros' };
  return Object.entries(counts)
    .map(([t, n]) => (n > 1 ? `${n} ${many[t] ?? 'otros'}` : serviceTypeLabel(t)))
    .join(' · ');
}
