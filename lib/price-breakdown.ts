// Como ve el cliente el precio de una cotizacion (link, presentacion y PDF):
//
//   TOTAL: solo el precio total (como siempre).
//   ITEMS: el precio de cada servicio, sin el total.
//   BOTH:  el precio de cada servicio y el total.
//
// El precio de cada servicio es su precio de venta (BookingItem.salePrice). Nunca
// se muestran costos ni ganancia. Sin dependencias de servidor: lo usan el
// formulario, la API, el portal y el PDF.

import { toDate, type DateInput } from './item-dates';

export const PRICE_DISPLAYS = ['TOTAL', 'ITEMS', 'BOTH'] as const;
export type PriceDisplay = (typeof PRICE_DISPLAYS)[number];

/** Valor valido para guardar (cualquier otra cosa es TOTAL). */
export function normalizePriceDisplay(value: unknown): PriceDisplay {
  return PRICE_DISPLAYS.includes(value as PriceDisplay) ? (value as PriceDisplay) : 'TOTAL';
}

export const showsTotal = (mode: PriceDisplay) => mode !== 'ITEMS';
export const showsItems = (mode: PriceDisplay) => mode !== 'TOTAL';

export interface BreakdownItem {
  type: string;
  salePrice?: number | string | null;
  description?: string | null;
  hotelName?: string | null;
  roomType?: string | null;
  plan?: string | null;
  numNights?: number | null;
  numAdults?: number | null;
  numChildren?: number | null;
  checkIn?: DateInput;
  checkOut?: DateInput;
  airline?: string | null;
  flightNumber?: string | null;
  origin?: string | null;
  flightDestination?: string | null;
  direction?: string | null;
  serviceDate?: DateInput;
  returnServiceDate?: DateInput;
  tourName?: string | null;
  tourDate?: DateInput;
  numPeople?: number | null;
  transportType?: string | null;
}

export type BreakdownKind = 'HOTEL' | 'FLIGHT' | 'TOUR' | 'TRANSFER' | 'OTHER';

export interface BreakdownLine {
  kind: BreakdownKind;
  title: string;
  detail: string;
  price: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "4 jul" (zona de Mexico, igual que el portal). */
export function shortServiceDay(value: DateInput): string {
  const d = toDate(value);
  return d ? d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' }).replace('.', '') : '';
}

const span = (from: DateInput, to: DateInput) => {
  const a = shortServiceDay(from);
  const b = shortServiceDay(to);
  return a && b ? `${a} → ${b}` : a || b;
};

const route = (origin?: string | null, destination?: string | null) => [origin, destination].filter(Boolean).join(' → ');

const directionLabel = (direction?: string | null) =>
  direction === 'IDA_Y_VUELTA' ? 'Ida y vuelta' : direction === 'REGRESO' ? 'Regreso' : direction === 'IDA' ? 'Ida' : '';

const roundTrip = (item: BreakdownItem) => item.direction === 'IDA_Y_VUELTA';

function people(item: BreakdownItem) {
  const adults = item.numAdults || 0;
  const children = item.numChildren || 0;
  if (!adults && !children) return '';
  return `${plural(adults, 'adulto', 'adultos')}${children ? `, ${plural(children, 'menor', 'menores')}` : ''}`;
}

function line(item: BreakdownItem): Omit<BreakdownLine, 'price'> {
  switch (item.type) {
    case 'HOTEL':
      return {
        kind: 'HOTEL',
        title: [item.hotelName || 'Hospedaje', item.roomType].filter(Boolean).join(' · '),
        detail: [item.plan, item.numNights ? plural(item.numNights, 'noche', 'noches') : '', span(item.checkIn, item.checkOut), people(item)]
          .filter(Boolean)
          .join(' · '),
      };
    case 'FLIGHT': {
      const dates = roundTrip(item) ? span(item.serviceDate, item.returnServiceDate) : shortServiceDay(item.serviceDate);
      return {
        kind: 'FLIGHT',
        title: `Vuelo ${route(item.origin, item.flightDestination)}`.trim(),
        detail: [item.airline, directionLabel(item.direction), dates].filter(Boolean).join(' · '),
      };
    }
    case 'TOUR':
      return {
        kind: 'TOUR',
        title: item.tourName || item.description || 'Tour',
        detail: [shortServiceDay(item.tourDate), item.numPeople ? plural(item.numPeople, 'persona', 'personas') : ''].filter(Boolean).join(' · '),
      };
    case 'TRANSFER': {
      const dates = roundTrip(item) ? span(item.serviceDate, item.returnServiceDate) : shortServiceDay(item.serviceDate);
      return {
        kind: 'TRANSFER',
        title: `Traslado ${route(item.origin, item.flightDestination)}`.trim(),
        detail: [item.transportType, directionLabel(item.direction), dates, item.numPeople ? plural(item.numPeople, 'persona', 'personas') : '']
          .filter(Boolean)
          .join(' · '),
      };
    }
    default:
      return { kind: 'OTHER', title: item.description || 'Servicio', detail: '' };
  }
}

/** Precio de venta valido del servicio, o null si no lo tiene. */
function priceOf(item: BreakdownItem): number | null {
  if (item.salePrice === null || item.salePrice === undefined || item.salePrice === '') return null;
  const n = Number(item.salePrice);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Un renglon por servicio con precio de venta (los que no tienen precio no salen). */
export function priceBreakdown(items: BreakdownItem[]): BreakdownLine[] {
  const lines: BreakdownLine[] = [];
  for (const item of items) {
    const price = priceOf(item);
    if (price !== null) lines.push({ ...line(item), price });
  }
  return lines;
}

/** Todos los servicios tienen precio de venta (requisito para mostrar precio por servicio). */
export function allItemsPriced(items: Pick<BreakdownItem, 'salePrice'>[]): boolean {
  return items.length > 0 && items.every((i) => priceOf(i as BreakdownItem) !== null);
}
