// Agenda de la agencia: tipos, capas y reglas que comparten servidor y navegador.
// Los cumpleaños/aniversarios/feriados/viajes no se guardan: se calculan al pedir
// la agenda. Solo las reuniones/eventos/asuetos propios viven en AgendaEvent.

import { z } from 'zod';

export const AGENDA_LAYERS = {
  events: { label: 'Reuniones y eventos', emoji: '📅', dot: 'bg-blue-500' },
  team: { label: 'Equipo', emoji: '🎂', dot: 'bg-violet-500' },
  clients: { label: 'Cumpleaños de clientes', emoji: '🎈', dot: 'bg-pink-500' },
  suppliers: { label: 'Proveedores', emoji: '🤝', dot: 'bg-amber-500' },
  holidays: { label: 'Feriados y asuetos', emoji: '🇲🇽', dot: 'bg-emerald-500' },
  trips: { label: 'Viajes', emoji: '✈️', dot: 'bg-sky-500' },
} as const;
export type AgendaLayer = keyof typeof AGENDA_LAYERS;
export const LAYER_KEYS = Object.keys(AGENDA_LAYERS) as AgendaLayer[];
/** Viajes ya tienen su calendario: en la Agenda arrancan apagados */
export const DEFAULT_LAYERS: AgendaLayer[] = ['events', 'team', 'clients', 'suppliers', 'holidays'];

export const EVENT_KINDS = {
  MEETING: { label: 'Reunión', emoji: '👥' },
  VIRTUAL: { label: 'Reunión virtual', emoji: '💻' },
  BREAKFAST: { label: 'Desayuno / comida', emoji: '☕' },
  EVENT: { label: 'Evento', emoji: '🎉' },
  TRAINING: { label: 'Capacitación', emoji: '🎓' },
  DAY_OFF: { label: 'Asueto de la agencia', emoji: '🏖️' },
  OTHER: { label: 'Otro', emoji: '📌' },
} as const;
export type EventKind = keyof typeof EVENT_KINDS;

export const VISIBILITY = {
  TEAM: { label: 'Todo el equipo', hint: 'Lo ve toda la agencia' },
  INVITED: { label: 'Solo invitados', hint: 'Tú y quienes invites' },
  PRIVATE: { label: 'Solo yo', hint: 'Nadie más lo ve' },
} as const;
export type Visibility = keyof typeof VISIBILITY;

export const REMIND_OPTIONS = [
  { value: null, label: 'Sin aviso' },
  { value: 5, label: '5 min antes' },
  { value: 15, label: '15 min antes' },
  { value: 30, label: '30 min antes' },
  { value: 60, label: '1 hora antes' },
  { value: 1440, label: '1 día antes' },
] as const;

/** Elemento de la agenda tal como lo pinta la pantalla. */
export interface AgendaItem {
  id: string;
  layer: AgendaLayer;
  title: string;
  /** Todo el dia: YYYY-MM-DD; con hora: ISO */
  start: string;
  end?: string;
  allDay: boolean;
  emoji: string;
  /** Texto corto extra (p. ej. "Cumple 34", "Cliente") */
  detail?: string;
  /** A donde lleva al tocarlo */
  href?: string;
  /** Para felicitar o escribir por WhatsApp */
  phone?: string | null;
  meetingUrl?: string | null;
  /** Solo eventos propios: datos para editar */
  event?: AgendaEventDTO;
}

export interface AgendaEventDTO {
  id: string;
  title: string;
  kind: EventKind;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  location: string | null;
  meetingUrl: string | null;
  notes: string | null;
  visibility: Visibility;
  attendeeIds: string[];
  clientId: string | null;
  clientName: string | null;
  supplierId: string | null;
  supplierName: string | null;
  remindMinutes: number | null;
  createdById: string;
  canEdit: boolean;
}

// Solo links web (nunca javascript: ni otros esquemas)
const meetingUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^https:\/\/[^\s]+$/i.test(v), 'El link debe empezar con https://');

export const agendaEventSchema = z
  .object({
    title: z.string().trim().min(1, 'Ponle un título').max(120),
    kind: z.enum(Object.keys(EVENT_KINDS) as [EventKind, ...EventKind[]]),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    allDay: z.boolean(),
    location: z.string().trim().max(200).optional().nullable(),
    meetingUrl: meetingUrl.optional().nullable(),
    notes: z.string().trim().max(2000).optional().nullable(),
    visibility: z.enum(['TEAM', 'INVITED', 'PRIVATE']),
    attendeeIds: z.array(z.string().max(40)).max(50).default([]),
    clientId: z.string().max(40).optional().nullable(),
    supplierId: z.string().max(40).optional().nullable(),
    remindMinutes: z.number().int().min(0).max(10080).nullable(),
  })
  .refine((v) => new Date(v.endsAt) >= new Date(v.startsAt), { message: 'La hora de fin debe ser después del inicio', path: ['endsAt'] });
export type AgendaEventInput = z.infer<typeof agendaEventSchema>;

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Fechas (YYYY-MM-DD) en que cae un aniversario dentro del rango, con los años
 * cumplidos. El 29 de febrero se celebra el 28 en años no bisiestos.
 */
export function yearlyOccurrences(date: Date, from: string, to: string): { day: string; years: number }[] {
  const m = date.getUTCMonth() + 1;
  const d = date.getUTCDate();
  const y0 = date.getUTCFullYear();
  const out: { day: string; years: number }[] = [];
  for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) {
    if (y < y0) continue;
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const dd = m === 2 && d === 29 && !leap ? 28 : d;
    const day = `${y}-${pad(m)}-${pad(dd)}`;
    if (day >= from && day <= to) out.push({ day, years: y - y0 });
  }
  return out;
}

/** Hoy en hora de Mexico (YYYY-MM-DD). */
export function todayMx(now = new Date()): string {
  return new Date(now.getTime() - 6 * 3600_000).toISOString().slice(0, 10);
}

/** Mensaje de felicitacion por WhatsApp (lo puede editar la persona antes de enviar). */
export function birthdayMessage(name: string, agency: string): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return `¡Feliz cumpleaños, ${first}! 🎉🎂 De parte de todo el equipo de ${agency}, te deseamos un día increíble y un año lleno de viajes y momentos inolvidables. ✈️`;
}

/**
 * Fecha de un formulario (YYYY-MM-DD) para guardar cumpleaños y aniversarios.
 * undefined = no vino (no tocar), null = borrar. Se guarda a mediodia UTC para
 * que la zona horaria no la recorra de dia.
 */
export function dayInput(v: unknown): Date | null | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}
