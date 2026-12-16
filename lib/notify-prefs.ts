import { z } from 'zod';

// Que avisos le llegan a cada usuario en su celular o PC (push).
// La campana dentro de NIIX siempre guarda todo; esto solo decide que "suena".
// Sin dependencias de servidor: lo usan la pantalla de Mi perfil y lib/push.

/** Mensajes de clientes en la Bandeja. */
export const INBOX_MODES = {
  all: { label: 'Todos los chats que puedo ver', hint: 'Te enteras de todo. Puede ser mucho si hay varios asesores.' },
  mine: { label: 'Mis chats y los que no tienen asesor', hint: 'Recomendado: lo que te toca atender.' },
  off: { label: 'Ninguno', hint: 'Solo los verás al abrir la Bandeja.' },
} as const;
export type InboxMode = keyof typeof INBOX_MODES;

/** Avisos que se pueden prender o apagar (el orden es el de la pantalla). */
export const NOTIFY_TOPICS = {
  mentions: { label: 'Te mencionan en una nota de la Bandeja', group: 'Bandeja y equipo' },
  chat: { label: 'Mensajes del chat del equipo', group: 'Bandeja y equipo' },
  leads: { label: 'Prospectos nuevos o asignados a ti', group: 'Ventas' },
  quotes: { label: 'Cotizaciones aceptadas o vistas', group: 'Ventas' },
  sales: { label: 'Ventas, abonos y metas', group: 'Ventas' },
  payments: { label: 'Cuotas de clientes por vencer o vencidas', group: 'Dinero' },
  bank: { label: 'Ingresos en bancos', group: 'Dinero' },
  expenses: { label: 'Gastos fijos por pagar', group: 'Dinero' },
  agenda: { label: 'Recordatorios de tu agenda (reuniones y eventos)', group: 'Bandeja y equipo' },
  team: { label: 'Vacaciones y permisos (solicitudes y respuestas)', group: 'Bandeja y equipo' },
  events: { label: 'Confirmaciones de invitados a eventos', group: 'Otros' },
  updates: { label: 'Novedades de NIIX', group: 'Otros' },
} as const;
export type NotifyTopic = keyof typeof NOTIFY_TOPICS;
/** Categoria de un aviso: un tema o un mensaje de la Bandeja. */
export type NotifyCategory = NotifyTopic | 'inbox';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const notifyPrefsSchema = z.object({
  inbox: z.enum(['all', 'mine', 'off']),
  topics: z.object(Object.fromEntries(Object.keys(NOTIFY_TOPICS).map((k) => [k, z.boolean()])) as Record<NotifyTopic, z.ZodBoolean>),
  /** No molestar: en ese horario no suena nada (se guarda en la campana igual). */
  quiet: z.object({ on: z.boolean(), from: hhmm, to: hhmm }),
});
export type NotifyPrefs = z.infer<typeof notifyPrefsSchema>;

export const DEFAULT_NOTIFY_PREFS: NotifyPrefs = {
  inbox: 'mine',
  topics: Object.fromEntries(Object.keys(NOTIFY_TOPICS).map((k) => [k, true])) as Record<NotifyTopic, boolean>,
  quiet: { on: false, from: '22:00', to: '08:00' },
};

/** Lo guardado, completado con los de fabrica (temas nuevos salen prendidos). */
export function readNotifyPrefs(raw: unknown): NotifyPrefs {
  const r = (raw ?? {}) as Partial<{ inbox: unknown; topics: Record<string, unknown>; quiet: Partial<NotifyPrefs['quiet']> }>;
  const topics = { ...DEFAULT_NOTIFY_PREFS.topics };
  for (const k of Object.keys(topics) as NotifyTopic[]) if (typeof r.topics?.[k] === 'boolean') topics[k] = r.topics[k] as boolean;
  const inbox = typeof r.inbox === 'string' && r.inbox in INBOX_MODES ? (r.inbox as InboxMode) : DEFAULT_NOTIFY_PREFS.inbox;
  const q = r.quiet ?? {};
  const quiet = {
    on: typeof q.on === 'boolean' ? q.on : DEFAULT_NOTIFY_PREFS.quiet.on,
    from: typeof q.from === 'string' && hhmm.safeParse(q.from).success ? q.from : DEFAULT_NOTIFY_PREFS.quiet.from,
    to: typeof q.to === 'string' && hhmm.safeParse(q.to).success ? q.to : DEFAULT_NOTIFY_PREFS.quiet.to,
  };
  return { inbox, topics, quiet };
}

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** ¿Esta en su horario de no molestar? (cruza la medianoche si "desde" es mayor que "hasta"). */
export function inQuietHours(quiet: NotifyPrefs['quiet'], now: Date, timeZone = 'America/Mexico_City'): boolean {
  if (!quiet.on || quiet.from === quiet.to) return false;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const cur = h * 60 + m;
  const from = toMinutes(quiet.from);
  const to = toMinutes(quiet.to);
  return from < to ? cur >= from && cur < to : cur >= from || cur < to;
}

/** ¿Este aviso le debe sonar? (para la Bandeja, `mine` indica si el chat es suyo o no tiene asesor). */
export function wantsPush(prefs: NotifyPrefs, category: NotifyCategory, now: Date, opts: { mine?: boolean } = {}): boolean {
  if (inQuietHours(prefs.quiet, now)) return false;
  if (category === 'inbox') return prefs.inbox === 'all' || (prefs.inbox === 'mine' && opts.mine === true);
  return prefs.topics[category];
}
