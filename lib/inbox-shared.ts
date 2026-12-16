// Bandeja omnicanal: tipos y reglas sin dependencias de servidor (API y pantalla).

export const CHANNELS = {
  WHATSAPP: {
    label: 'WhatsApp',
    short: 'WA',
    leadSource: 'WHATSAPP',
    // Colores por red (tarjetas del tablero, insignias y filtros)
    dot: 'bg-[#25D366]',
    ring: 'ring-[#25D366]/40',
    bar: 'from-[#25D366] to-[#128C7E]',
    chip: 'bg-[#25D366]/12 text-[#128C7E] dark:text-[#5ee39a]',
  },
  INSTAGRAM: {
    label: 'Instagram',
    short: 'IG',
    leadSource: 'INSTAGRAM',
    dot: 'bg-gradient-to-br from-[#feda75] via-[#d62976] to-[#4f5bd5]',
    ring: 'ring-[#d62976]/40',
    bar: 'from-[#f58529] via-[#dd2a7b] to-[#8134af]',
    chip: 'bg-[#d62976]/10 text-[#c13584] dark:text-[#f77fbe]',
  },
  MESSENGER: {
    label: 'Facebook',
    short: 'FB',
    leadSource: 'FACEBOOK',
    dot: 'bg-[#0866FF]',
    ring: 'ring-[#0866FF]/40',
    bar: 'from-[#0866FF] to-[#00B2FF]',
    chip: 'bg-[#0866FF]/10 text-[#0866FF] dark:text-[#6aa6ff]',
  },
} as const;
export type Channel = keyof typeof CHANNELS;
export const CHANNEL_KEYS = Object.keys(CHANNELS) as Channel[];
export const isChannel = (v: unknown): v is Channel => typeof v === 'string' && v in CHANNELS;
/** Canales de la agencia (los conecta el admin y los ve todo el equipo). */
export const SHARED_CHANNELS: Channel[] = ['MESSENGER', 'INSTAGRAM'];

/** Meta deja responder libre solo 24 h despues del ultimo mensaje del cliente. */
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const windowOpen = (lastInboundAt: string | Date | null | undefined, now = Date.now()) =>
  !!lastInboundAt && now - new Date(lastInboundAt).getTime() < SERVICE_WINDOW_MS;
/** Horas que le quedan a la ventana (0 = cerrada). */
export const windowHoursLeft = (lastInboundAt: string | Date | null | undefined, now = Date.now()) =>
  lastInboundAt ? Math.max(0, Math.ceil((SERVICE_WINDOW_MS - (now - new Date(lastInboundAt).getTime())) / 3_600_000)) : 0;

export const MESSAGE_KINDS = ['TEXT', 'IMAGE', 'AUDIO', 'VIDEO', 'DOCUMENT', 'STICKER', 'LOCATION', 'TEMPLATE', 'UNSUPPORTED'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** Texto corto para la tarjeta / lista. */
export function previewOf(type: string, body: string | null | undefined, fileName?: string | null): string {
  const text = (body ?? '').replace(/\s+/g, ' ').trim();
  switch (type) {
    case 'IMAGE':
      return text ? `📷 ${text}` : '📷 Foto';
    case 'AUDIO':
      return '🎤 Audio';
    case 'VIDEO':
      return text ? `🎬 ${text}` : '🎬 Video';
    case 'DOCUMENT':
      return `📎 ${fileName || text || 'Documento'}`;
    case 'STICKER':
      return 'Sticker';
    case 'LOCATION':
      return '📍 Ubicación';
    case 'TEMPLATE':
      return `🔔 ${text || 'Aviso automático'}`;
    case 'UNSUPPORTED':
      return text || 'Mensaje no compatible';
    default:
      return text.slice(0, 160);
  }
}

export interface InboxCardDTO {
  id: string;
  channel: Channel;
  connectionLabel: string | null;
  /** Numero personal de un asesor (WhatsApp) */
  personal: boolean;
  contactName: string;
  contactPhone: string | null;
  leadId: string | null;
  stage: string; // etapa del prospecto (NEW si aun no hay)
  assignedUserId: string | null;
  assignedName: string | null;
  attention: string;
  status: string;
  lastMessageAt: string;
  lastInboundAt: string | null;
  lastPreview: string | null;
  lastDirection: string | null;
  unread: number;
  connectionActive: boolean;
  /** Pospuesto: oculto hasta esta fecha; al pasar vuelve arriba como recordatorio */
  snoozedUntil: string | null;
  snoozedBy: string | null;
  /** Usuarios que fijaron el chat arriba de su lista */
  pinnedBy: string[];
  /** Dueño del WhatsApp (null = Facebook/Instagram de la agencia) */
  ownerUserId: string | null;
  /** A quien le compartio el dueño este chat */
  sharedWith: string[];
  /** ids de etiquetas (InboxTagDTO) */
  tags: string[];
}

// ── Etiquetas ───────────────────────────────────────────────────────────────

/** Colores disponibles (las clases viven en components/inbox/tags.tsx) */
export const TAG_COLOR_KEYS = ['violet', 'sky', 'emerald', 'amber', 'rose', 'orange', 'teal', 'slate'] as const;
export type TagColor = (typeof TAG_COLOR_KEYS)[number];
export const isTagColor = (v: unknown): v is TagColor => typeof v === 'string' && (TAG_COLOR_KEYS as readonly string[]).includes(v);
export const MAX_TAGS_PER_CHAT = 8;
/** Chats que cada quien puede fijar arriba */
export const MAX_PINS = 3;

export interface InboxTagDTO {
  id: string;
  name: string;
  color: TagColor;
  /** chats abiertos que la tienen */
  count?: number;
}

export interface InboxMessageDTO {
  id: string;
  /** NOTE = nota interna del equipo (no se envia al cliente) */
  direction: 'IN' | 'OUT' | 'NOTE';
  sender: string;
  senderName: string | null;
  type: string;
  body: string | null;
  file: { name: string; type: string; size: number | null } | null;
  status: string;
  error: string | null;
  createdAt: string;
  /** Mensaje citado ("responder") */
  replyTo: { id: string; direction: 'IN' | 'OUT' | 'NOTE'; senderName: string | null; type: string; body: string | null; fileName: string | null } | null;
  /** Reaccion del cliente y de la agencia (un emoji cada uno, como WhatsApp) */
  reactionIn: string | null;
  reactionOut: string | null;
}

/** Emojis rapidos para reaccionar */
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '✈️'] as const;

/** Quien ve los chats del WhatsApp de un asesor (lo decide el dueño del numero) */
export const VISIBILITIES = ['PRIVATE', 'SUPERVISORS', 'TEAM'] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const VISIBILITY_INFO: Record<Visibility, { label: string; hint: string }> = {
  PRIVATE: { label: 'Solo yo', hint: 'Nadie más ve tus chats, ni los administradores. Puedes compartir un chat suelto cuando quieras.' },
  SUPERVISORS: { label: 'Yo y supervisores', hint: 'Quien supervisa prospectos también los ve, para que no se pierdan si faltas.' },
  TEAM: { label: 'Todo el equipo', hint: 'Cualquiera de la agencia con acceso a la Bandeja puede verlos y ayudarte a contestar.' },
};
export const isVisibility = (v: unknown): v is Visibility => typeof v === 'string' && (VISIBILITIES as readonly string[]).includes(v);

export interface ConnectionDTO {
  id: string;
  channel: Channel;
  externalId: string;
  parentId: string | null;
  displayName: string | null;
  ownerUserId: string | null;
  ownerName: string | null;
  isDefault: boolean;
  status: string;
  lastError: string | null;
  welcomeText: string | null;
  connectedAt: string;
  disconnectedAt: string | null;
  conversations: number;
  mine: boolean;
  visibility: Visibility;
}

// ─── Avisos automaticos por plantilla ───

/**
 * Plantillas que la agencia registra en Meta (categoria Utility). El orden de las
 * variables es fijo: {{1}} nombre, {{2}} monto, {{3}} destino, {{4}} fecha.
 */
export const WA_TEMPLATE_KEYS = {
  PAYMENT_DUE: {
    label: 'Abono por vencer',
    when: 'Uno o dos días antes de que venza un abono',
    suggestedName: 'recordatorio_abono',
    sample: 'Hola {{1}}, te recordamos que tu abono de {{2}} de tu viaje a {{3}} vence el {{4}}. Si ya lo realizaste, por favor ignora este mensaje. ¡Gracias!',
  },
  PAYMENT_OVERDUE: {
    label: 'Abono vencido',
    when: 'Cada 3 días mientras siga atrasado',
    suggestedName: 'abono_vencido',
    sample: 'Hola {{1}}, tienes un saldo pendiente de {{2}} de tu viaje a {{3}} desde el {{4}}. ¿Nos ayudas a ponerte al corriente? Si ya pagaste, ignora este mensaje.',
  },
} as const;
export type WaTemplateKey = keyof typeof WA_TEMPLATE_KEYS;
export const WA_TEMPLATE_KEY_LIST = Object.keys(WA_TEMPLATE_KEYS) as WaTemplateKey[];

/** Solo digitos (los numeros de WhatsApp van sin + ni espacios). */
export const digitsOnly = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');
/** Numero para WhatsApp: si son 10 digitos se asume Mexico (52). */
export function waNumber(phone: string | null | undefined): string | null {
  const d = digitsOnly(phone);
  if (d.length === 10) return `52${d}`;
  if (d.length >= 11 && d.length <= 15) return d;
  return null;
}

/**
 * Numero al que se le RESPONDE por WhatsApp. Meta entrega los celulares de Mexico
 * como 521 + 10 digitos (y Argentina 549 + 10), pero para enviar los espera sin ese
 * 1/9 extra; si no, falla ("no esta en la lista permitida" con el numero de prueba).
 */
export function waRecipient(id: string): string {
  const d = digitsOnly(id);
  if (d.length === 13 && d.startsWith('521')) return `52${d.slice(3)}`;
  if (d.length === 13 && d.startsWith('549')) return `54${d.slice(3)}`;
  return d || id;
}

/** Dia 1 del mes en curso, 00:00 hora de Mexico (el limite mensual se reinicia ahi). */
export function monthStartMx(now = new Date()): Date {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit' }).format(now).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1, 6));
}

// ─── Respuestas rapidas (botones arriba del cuadro de texto) ───
// {nombre} se cambia por el primer nombre del contacto. Cada quien puede agregar
// o quitar las suyas (se guardan en su navegador).
export interface QuickReply {
  id: string;
  label: string;
  text: string;
}
export const DEFAULT_QUICK_REPLIES: QuickReply[] = [
  { id: 'hola', label: 'Saludo', text: '¡Hola {nombre}! 👋 Gracias por escribirnos. ¿A qué destino te gustaría viajar?' },
  { id: 'datos', label: 'Pedir datos', text: 'Para cotizarte, ¿me compartes fechas aproximadas, cuántos adultos y menores viajan, y desde qué ciudad salen? ✈️' },
  { id: 'cotizo', label: 'Ya te cotizo', text: 'Perfecto {nombre}, déjame armar tu cotización y en unos minutos te la envío 🙌' },
  { id: 'apartar', label: 'Cómo apartar', text: 'Para apartar tu lugar solo necesitamos el anticipo y los nombres completos de quienes viajan. ¿Te comparto los datos para depositar?' },
  { id: 'gracias', label: 'Gracias', text: '¡Gracias {nombre}! Cualquier duda aquí estoy 😊' },
];
export const fillQuickReply = (text: string, contactName: string) => text.replace(/\{nombre\}/g, contactName.trim().split(/\s+/)[0] || '');

// ── Seguimiento: chats esperando respuesta y recordatorios ──────────────────

/** Sigue pospuesto (oculto de la lista) */
export const isSnoozed = (c: Pick<InboxCardDTO, 'snoozedUntil'>, now = Date.now()) => !!c.snoozedUntil && new Date(c.snoozedUntil).getTime() > now;

/** El recordatorio ya llego y nadie ha escrito desde entonces */
export const isReminder = (c: Pick<InboxCardDTO, 'snoozedUntil'>, now = Date.now()) => !!c.snoozedUntil && new Date(c.snoozedUntil).getTime() <= now;

/** Minutos que lleva el cliente esperando respuesta (null si ya se le contesto) */
export function waitingMinutes(c: Pick<InboxCardDTO, 'lastDirection' | 'lastInboundAt'>, now = Date.now()): number | null {
  if (c.lastDirection !== 'IN' || !c.lastInboundAt) return null;
  return Math.max(0, Math.floor((now - new Date(c.lastInboundAt).getTime()) / 60_000));
}

export function waitingLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

/** Resultado de buscar dentro de los mensajes */
export interface MessageHit {
  messageId: string;
  conversationId: string;
  contactName: string;
  channel: Channel;
  direction: 'IN' | 'OUT' | 'NOTE';
  createdAt: string;
  /** Pedazo del mensaje alrededor de lo que se busco */
  snippet: string;
}

/**
 * Por que no se puede programar un mensaje para esa hora (null = si se puede).
 * Meta solo deja escribir libre 24 h despues del ultimo mensaje del cliente.
 */
export function scheduleError(sendAt: Date, lastInboundAt: Date | null, now = Date.now()): string | null {
  if (Number.isNaN(sendAt.getTime()) || sendAt.getTime() < now + 60_000) return 'Elige una hora al menos un minuto en el futuro.';
  if (sendAt.getTime() - now > 30 * 24 * 60 * 60 * 1000) return 'Se puede programar hasta 30 días adelante.';
  const end = lastInboundAt ? lastInboundAt.getTime() + SERVICE_WINDOW_MS : 0;
  if (end <= now) return 'Ya pasaron 24 h desde el último mensaje del cliente: Meta no deja escribirle hasta que vuelva a escribir.';
  if (sendAt.getTime() > end) {
    const hora = new Date(end).toLocaleString('es-MX', { weekday: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Mexico_City' });
    return `Meta solo deja escribirle hasta el ${hora} (24 h desde su último mensaje). Elige una hora antes.`;
  }
  return null;
}
