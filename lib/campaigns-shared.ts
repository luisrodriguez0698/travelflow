// Campañas de WhatsApp: reglas sin base de datos (servidor y navegador; las prueban los tests).

import { z } from 'zod';

/** Costo aproximado que Meta le cobra a la agencia por mensaje de marketing en Mexico (MXN). Verificar en la tabla de Meta. */
export const META_MARKETING_MXN = 0.73;
/** Envio: de 9:00 a 20:00 (hora de Mexico) */
export const SEND_HOURS = { from: 9, to: 20 } as const;
/** No se le manda otra campaña a quien recibio una en estos dias */
export const COOLDOWN_DAYS = 7;
/** Tope de personas en una sola campaña */
export const MAX_AUDIENCE = 5000;

export const CAMPAIGN_STATUS = {
  DRAFT: { label: 'Borrador', tone: 'slate' },
  SCHEDULED: { label: 'Programada', tone: 'sky' },
  SENDING: { label: 'Enviando', tone: 'violet' },
  PAUSED: { label: 'En pausa', tone: 'amber' },
  DONE: { label: 'Terminada', tone: 'emerald' },
  CANCELLED: { label: 'Cancelada', tone: 'slate' },
} as const;
export type CampaignStatus = keyof typeof CAMPAIGN_STATUS;

/** De donde sale cada variable de la plantilla. */
export const PARAM_SOURCES = {
  firstName: 'Nombre (primer nombre)',
  fullName: 'Nombre completo',
  destination: 'Destino (último viaje o de interés)',
  agency: 'Nombre de tu agencia',
  text: 'Texto fijo',
} as const;
export type ParamSource = keyof typeof PARAM_SOURCES;
export const paramSchema = z.object({
  source: z.enum(Object.keys(PARAM_SOURCES) as [ParamSource, ...ParamSource[]]),
  text: z.string().trim().max(200).optional(),
});
export type CampaignParam = z.infer<typeof paramSchema>;

// ─── Plantillas de Meta ─────────────────────────────────────────────────────

interface RawComponent {
  type?: string;
  format?: string;
  text?: string;
  buttons?: { type?: string; text?: string }[];
}

export interface TemplateShape {
  header: { format: 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'LOCATION' | null; text: string | null };
  body: string;
  footer: string | null;
  buttons: { type: string; text: string }[];
  /** Variables del cuerpo en orden: '1','2'... o nombres */
  variables: string[];
  named: boolean;
  /** Se puede usar en una campaña (cabecera de texto sin variables, imagen o nada) */
  supported: boolean;
  unsupportedReason: string | null;
}

/** Lee la plantilla tal como la entrega Meta. */
export function templateShape(components: unknown): TemplateShape {
  const list = (Array.isArray(components) ? components : []) as RawComponent[];
  const header = list.find((c) => c.type?.toUpperCase() === 'HEADER');
  const body = list.find((c) => c.type?.toUpperCase() === 'BODY');
  const footer = list.find((c) => c.type?.toUpperCase() === 'FOOTER');
  const buttons = list.find((c) => c.type?.toUpperCase() === 'BUTTONS');
  const text = body?.text ?? '';
  const found = Array.from(text.matchAll(/\{\{\s*([\w]+)\s*\}\}/g)).map((m) => m[1]);
  const variables = Array.from(new Set(found));
  const named = variables.some((v) => !/^\d+$/.test(v));
  if (!named) variables.sort((a, b) => Number(a) - Number(b));
  const format = (header?.format?.toUpperCase() ?? null) as TemplateShape['header']['format'];
  let unsupportedReason: string | null = null;
  if (format === 'VIDEO' || format === 'DOCUMENT' || format === 'LOCATION') unsupportedReason = 'Por ahora solo se usan plantillas con texto o con imagen arriba.';
  else if (format === 'TEXT' && /\{\{/.test(header?.text ?? '')) unsupportedReason = 'El título de la plantilla tiene variables; por ahora no se pueden usar.';
  else if ((buttons?.buttons ?? []).some((b) => /URL/i.test(b.type ?? '') && /\{\{/.test(JSON.stringify(b)))) unsupportedReason = 'Tiene un botón con link variable; por ahora no se puede usar.';
  return {
    header: { format, text: format === 'TEXT' ? (header?.text ?? null) : null },
    body: text,
    footer: footer?.text ?? null,
    buttons: (buttons?.buttons ?? []).map((b) => ({ type: (b.type ?? '').toUpperCase(), text: b.text ?? '' })),
    variables,
    named,
    supported: !unsupportedReason && !!text,
    unsupportedReason,
  };
}

/** El cuerpo con las variables ya puestas (vista previa y lo que queda en la Bandeja). */
export function fillTemplate(body: string, variables: string[], values: string[]): string {
  return body.replace(/\{\{\s*([\w]+)\s*\}\}/g, (all, key: string) => {
    const i = variables.indexOf(key);
    return i >= 0 ? (values[i] ?? '') : all;
  });
}

export interface ContactData {
  fullName: string;
  destination: string | null;
}

/** Valor de cada variable para una persona. */
export function resolveParams(params: CampaignParam[], who: ContactData, agency: string): string[] {
  const first = who.fullName.trim().split(/\s+/)[0] ?? '';
  return params.map((p) => {
    const v =
      p.source === 'firstName' ? first
      : p.source === 'fullName' ? who.fullName.trim()
      : p.source === 'destination' ? (who.destination ?? '').trim() || 'tu próximo destino'
      : p.source === 'agency' ? agency
      : (p.text ?? '').trim();
    return v || '-';
  });
}

// ─── Bajas ──────────────────────────────────────────────────────────────────

const OPT_OUT = /^(baja|stop|alto|cancelar|no recibir promociones|no quiero (mas|más) (mensajes|promociones)|darme de baja|dar de baja)[.!¡ ]*$/i;
/** ¿El cliente pidio no recibir mas promociones? (palabra clave o el boton de la plantilla) */
export const isOptOut = (text: string | null | undefined) => !!text && OPT_OUT.test(text.normalize('NFC').trim());

// ─── A quien ────────────────────────────────────────────────────────────────

export const audienceSchema = z.object({
  clients: z.boolean().default(true),
  leads: z.boolean().default(true),
  /** Clientes: viajaron a un destino (texto que contiene) */
  destination: z.string().trim().max(80).optional(),
  /** Clientes: viajaron entre estas fechas (salida) */
  tripFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  tripTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** Clientes: sin viajar desde hace X meses (o nunca) */
  noTripMonths: z.number().int().min(1).max(60).optional(),
  /** Cumpleaños en este mes (1-12) */
  birthdayMonth: z.number().int().min(1).max(12).optional(),
  /** Prospectos: en estas etapas */
  stages: z.array(z.string().max(20)).max(10).optional(),
  /** Solo quien tiene alguna de estas etiquetas en la Bandeja */
  tagIds: z.array(z.string().max(40)).max(20).optional(),
  /** Saltarse a quien recibio una campaña en los ultimos 7 dias */
  cooldown: z.boolean().default(true),
});
export type AudienceFilter = z.infer<typeof audienceSchema>;

export interface AudienceSummary {
  total: number;
  fromClients: number;
  fromLeads: number;
  excluded: { noPhone: number; noOptIn: number; optedOut: number; recent: number; duplicates: number };
  sample: { name: string; phone: string; kind: 'client' | 'lead' }[];
}

/** Costo aproximado en pesos (solo marketing; utilidad suele ser menor). */
export const estimateCostMxn = (contacts: number, category: string) => (category === 'MARKETING' ? Math.round(contacts * META_MARKETING_MXN) : null);

/** ¿Dentro del horario de envio? */
export function inSendHours(now: Date): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', hourCycle: 'h23' }).format(now));
  return hour >= SEND_HOURS.from && hour < SEND_HOURS.to;
}

export interface CampaignStats {
  total: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  pending: number;
  replied: number;
}

/** Embudo a partir del conteo por estado (leido cuenta como entregado y enviado). */
export function funnel(c: Record<string, number> | undefined): CampaignStats {
  const n = (k: string) => c?.[k] ?? 0;
  const read = n('READ');
  const delivered = n('DELIVERED') + read;
  const sent = n('SENT') + delivered;
  return { total: sent + n('FAILED') + n('PENDING') + n('SENDING'), sent, delivered, read, failed: n('FAILED'), pending: n('PENDING') + n('SENDING'), replied: n('REPLIED') };
}

// ─── Paquetes extra ─────────────────────────────────────────────────────────

/** Contactos que trae cada paquete extra (solo valen el mes en que se compran). */
export const CAMPAIGN_PACK_SIZE = 1000;
export const MAX_PACKS_PER_PURCHASE = 20;

/** Mes en hora de Mexico: '2026-12'. */
export function monthKeyMx(now = new Date()): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit' }).formatToParts(now);
  return `${p.find((x) => x.type === 'year')?.value}-${p.find((x) => x.type === 'month')?.value}`;
}

// ─── Ventas por campaña ─────────────────────────────────────────────────────

/** Una venta cuenta para la campaña si se hizo dentro de estos dias despues de recibirla. */
export const SALES_WINDOW_DAYS = 30;

export interface SaleCandidate {
  id: string;
  clientId: string | null;
  leadId: string | null;
  totalPrice: number;
  createdAt: Date;
}
export interface SentRecipient {
  id: string;
  clientId: string | null;
  leadId: string | null;
  sentAt: Date;
}

/**
 * A quien le vendimos despues de la campaña. Cada venta cuenta una sola vez (para el
 * primero que la recibio y le corresponde), y solo dentro de la ventana de 30 dias.
 */
export function attributeSales(recipients: SentRecipient[], sales: SaleCandidate[]): { count: number; amount: number; soldAt: Map<string, Date> } {
  const window = SALES_WINDOW_DAYS * 86_400_000;
  const soldAt = new Map<string, Date>();
  let count = 0;
  let amount = 0;
  const byClient = new Map<string, SentRecipient[]>();
  const byLead = new Map<string, SentRecipient[]>();
  for (const r of recipients) {
    if (r.clientId) byClient.set(r.clientId, [...(byClient.get(r.clientId) ?? []), r]);
    if (r.leadId) byLead.set(r.leadId, [...(byLead.get(r.leadId) ?? []), r]);
  }
  for (const s of [...sales].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const pool = [...(s.clientId ? (byClient.get(s.clientId) ?? []) : []), ...(s.leadId ? (byLead.get(s.leadId) ?? []) : [])];
    const who = pool.find((r) => s.createdAt.getTime() >= r.sentAt.getTime() && s.createdAt.getTime() - r.sentAt.getTime() <= window);
    if (!who) continue;
    count++;
    amount += s.totalPrice;
    if (!soldAt.has(who.id)) soldAt.set(who.id, s.createdAt);
  }
  return { count, amount: Math.round(amount * 100) / 100, soldAt };
}

// ─── Crear plantillas desde NIIX ────────────────────────────────────────────

/** Variables con nombre que entiende NIIX (las demas se llenan con texto fijo en cada campaña). */
export const NAMED_VARS: Record<string, { source: ParamSource; label: string; example: string }> = {
  nombre: { source: 'firstName', label: 'Nombre', example: 'María' },
  nombre_completo: { source: 'fullName', label: 'Nombre completo', example: 'María López' },
  destino: { source: 'destination', label: 'Destino', example: 'Cancún' },
  agencia: { source: 'agency', label: 'Agencia', example: 'Tu agencia' },
};

/** Variables sugeridas al usar una plantilla: lo que se guardo al crearla, o por su nombre. */
export function defaultParams(shape: TemplateShape, saved?: CampaignParam[] | null): CampaignParam[] {
  if (saved && saved.length === shape.variables.length) return saved;
  return shape.variables.map((v, i) => {
    const known = NAMED_VARS[v];
    if (known) return { source: known.source };
    return { source: !shape.named && i === 0 ? 'firstName' : 'text', text: '' };
  });
}

export const TEMPLATE_BUTTON = { interest: 'Me interesa', optOut: 'No recibir promociones' } as const;

export const templateDraftSchema = z.object({
  connectionId: z.string().min(1).max(40),
  title: z.string().trim().min(3, 'Ponle un nombre a la plantilla').max(60),
  category: z.enum(['MARKETING', 'UTILITY']),
  headerType: z.enum(['NONE', 'TEXT', 'IMAGE']),
  headerText: z.string().trim().max(60, 'El título es de máximo 60 letras').optional(),
  body: z.string().trim().min(10, 'Escribe el mensaje').max(1024, 'El mensaje es de máximo 1,024 letras'),
  footer: z.string().trim().max(60, 'El pie es de máximo 60 letras').optional(),
  interestButton: z.boolean(),
  optOutButton: z.boolean(),
  link: z
    .object({
      text: z.string().trim().min(1).max(25, 'El texto del botón es de máximo 25 letras'),
      url: z.string().trim().url('El link no es válido').startsWith('https://', 'El link debe empezar con https://').max(2000),
    })
    .nullable()
    .optional(),
  /** Texto de ejemplo de cada variable que no es de NIIX (Meta pide ejemplos para aprobarla) */
  examples: z.record(z.string().max(40), z.string().trim().max(200)).optional(),
});
export type TemplateDraft = z.infer<typeof templateDraftSchema>;

const VAR_RE = /\{\{\s*([^}]*?)\s*\}\}/g;

/** Revisa el cuerpo como lo revisa Meta (para no esperar un rechazo). null = bien. */
export function templateBodyError(body: string): string | null {
  const names = Array.from(body.matchAll(VAR_RE)).map((m) => m[1]);
  for (const n of names) {
    if (!/^[a-z][a-z0-9_]{0,29}$/.test(n)) return `La variable {{${n}}} solo puede llevar minúsculas, números y guion bajo (ej. {{nombre}}).`;
  }
  const t = body.trim();
  if (/^\{\{/.test(t)) return 'El mensaje no puede empezar con una variable: pon un saludo antes (ej. “Hola {{nombre}}”).';
  if (/\}\}[.!?¡¿…\s]*$/.test(t)) return 'El mensaje no puede terminar con una variable: agrega texto después.';
  if (/\}\}\s*\{\{/.test(t)) return 'Separa las variables con texto (no pueden ir pegadas).';
  if (names.length && t.replace(VAR_RE, '').trim().length < names.length * 8) return 'Hay muchas variables para tan poco texto; Meta la rechazaría.';
  if (/\n{3,}/.test(t)) return 'Quita los renglones vacíos de más.';
  return null;
}

/** Variables del cuerpo en orden, sin repetir. */
export const draftVariables = (body: string) => Array.from(new Set(Array.from(body.matchAll(VAR_RE)).map((m) => m[1])));

/** Nombre interno para Meta: minusculas, sin acentos, con guion bajo y un sufijo unico. */
export function templateNameFrom(title: string, suffix: string): string {
  const base = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return `${base || 'promo'}_${suffix.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6)}`;
}

/** Ejemplo de cada variable (para Meta y para la vista previa). */
export function draftExample(name: string, agency: string, examples?: Record<string, string>): string {
  if (name === 'agencia') return agency || NAMED_VARS.agencia.example;
  return NAMED_VARS[name]?.example ?? (examples?.[name]?.trim() || 'ejemplo');
}

/** Componentes que se mandan a Meta al crear la plantilla. */
export function buildTemplateComponents(d: TemplateDraft, agency: string, headerHandle?: string | null): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  if (d.headerType === 'TEXT' && d.headerText) out.push({ type: 'HEADER', format: 'TEXT', text: d.headerText });
  if (d.headerType === 'IMAGE' && headerHandle) out.push({ type: 'HEADER', format: 'IMAGE', example: { header_handle: [headerHandle] } });
  const vars = draftVariables(d.body);
  out.push({
    type: 'BODY',
    text: d.body,
    ...(vars.length ? { example: { body_text_named_params: vars.map((v) => ({ param_name: v, example: draftExample(v, agency, d.examples) })) } } : {}),
  });
  if (d.footer) out.push({ type: 'FOOTER', text: d.footer });
  const buttons: Record<string, unknown>[] = [];
  if (d.interestButton) buttons.push({ type: 'QUICK_REPLY', text: TEMPLATE_BUTTON.interest });
  if (d.optOutButton) buttons.push({ type: 'QUICK_REPLY', text: TEMPLATE_BUTTON.optOut });
  if (d.link) buttons.push({ type: 'URL', text: d.link.text, url: d.link.url });
  if (buttons.length) out.push({ type: 'BUTTONS', buttons });
  return out;
}
