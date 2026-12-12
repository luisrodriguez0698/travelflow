// Chat (sin dependencias de servidor: lo usan las pantallas y las APIs).

export const CHAT_MAX_LENGTH = 2000;
/** Soporte NIIX: se borra la conversacion a los 7 dias sin mensajes. */
export const SUPPORT_RETENTION_DAYS = 7;

/** Soporte pide permiso para "ver como la agencia" (solo lectura). El cliente ve un boton para darlo. */
export const ACCESS_REQUEST_MARK = '🔐 Permiso de soporte';
export const ACCESS_REQUEST_TEXT =
  `${ACCESS_REQUEST_MARK}: para ayudarte más rápido, ¿nos dejas ver tu cuenta en modo solo lectura por 1 hora? ` +
  'No podemos cambiar nada, queda registrado en tu bitácora y lo puedes quitar cuando quieras.';
export const isAccessRequest = (m: { fromSupport: boolean; body: string; deleted?: boolean }) =>
  m.fromSupport && !m.deleted && m.body.startsWith(ACCESS_REQUEST_MARK);
/** Chat del equipo: el administrador elige cuantos dias se guardan los mensajes. */
export const TEAM_RETENTION_OPTIONS = [7, 30, 90] as const;
export const DEFAULT_TEAM_RETENTION = 30;

export type ChatKind = 'TEAM' | 'DIRECT' | 'SUPPORT';

export interface ChatMessageDTO {
  id: string;
  conversationId: string;
  authorId: string | null;
  authorName: string;
  fromSupport: boolean;
  body: string;
  path: string | null;
  createdAt: string;
  replyTo: { id: string; authorName: string; body: string } | null;
  mentions: string[];
  /** url = /api/chat/file/<id> (revisa el acceso antes de abrirlo) */
  file: { name: string; type: string; size: number; url: string } | null;
  reactions: { emoji: string; userIds: string[] }[];
  editedAt: string | null;
  /** Eliminado: sin texto ni archivo, se ve "Se eliminó este mensaje" */
  deleted: boolean;
  pinnedAt: string | null;
}

// ─── Editar, eliminar, fijar y recordatorios ─────────────────────────────────

/** Se puede editar o eliminar un mensaje propio durante 15 minutos. */
export const CHAT_EDIT_WINDOW_MS = 15 * 60 * 1000;
export const canChangeMessage = (createdAt: string | Date, now = Date.now()) => now - new Date(createdAt).getTime() < CHAT_EDIT_WINDOW_MS;

/** Mensajes fijados por conversacion (al fijar otro, se quita el mas viejo). */
export const CHAT_MAX_PINS = 3;

export interface ChatPinDTO {
  id: string;
  authorName: string;
  text: string;
  pinnedBy: string | null;
  pinnedAt: string;
}

export const REMINDER_MAX_LENGTH = 300;

export interface ChatReminderDTO {
  id: string;
  text: string;
  dueAt: string;
  done: boolean;
  notified: boolean;
  assignee: { id: string; name: string };
  createdById: string;
  createdByName: string;
  conversationId: string | null;
  messageId: string | null;
}

// ─── Reacciones, archivos y referencias ──────────────────────────────────────

export const CHAT_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '✅'] as const;
export const CHAT_MAX_MENTIONS = 10;

export const CHAT_FILE_TYPES: Record<string, string> = {
  'image/jpeg': 'Imagen',
  'image/png': 'Imagen',
  'image/webp': 'Imagen',
  'image/gif': 'Imagen',
  'application/pdf': 'PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel',
  // Notas de voz (Chrome/Android graba webm u ogg; iPhone graba mp4) y audios
  'audio/webm': 'Audio',
  'audio/ogg': 'Audio',
  'audio/mp4': 'Audio',
  'audio/mpeg': 'Audio',
};
export const isImageType = (t: string) => t.startsWith('image/');
export const isAudioType = (t: string) => t.startsWith('audio/');
/** Nombre con el que se guardan las notas de voz grabadas en el chat */
export const VOICE_NOTE_NAME = 'Nota de voz';
/** Mensaje reenviado: se marca en "path" (pantalla de origen), sin cambiar la base de datos */
export const CHAT_FORWARDED_PATH = '/#reenviado';
export const CHAT_MAX_FORWARD = 5;

/** Texto corto para un adjunto sin mensaje (lista de chats, avisos, citas) */
export const fileLabel = (name?: string | null) => {
  if (name?.startsWith(VOICE_NOTE_NAME)) return '🎤 Nota de voz';
  if (name && /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(name)) return '📷 Foto';
  if (name && /\.(webm|ogg|m4a|mp3)$/i.test(name)) return `🎵 ${name}`;
  return `📎 ${name || 'Archivo'}`;
};

/** Venta, cotizacion, cliente... dentro del texto: [[sale:<id>|Fatima Torres · AB12CD34]] */
export type ChatRefKind = 'sale' | 'quote' | 'client' | 'supplier' | 'lead';
const REF_RE = /\[\[(sale|quote|client|supplier|lead):([a-z0-9]{8,40})\|([^\]\n]{1,80})\]\]/g;

export const refToken = (kind: ChatRefKind, id: string, label: string) => `[[${kind}:${id}|${label.replace(/[\[\]|\n]/g, ' ').trim().slice(0, 80)}]]`;

export type ChatSegment = { type: 'text'; text: string } | { type: 'ref'; kind: ChatRefKind; id: string; label: string };

/** Separa el texto y las referencias (para pintarlas como tarjeta). */
export function parseChatBody(body: string): ChatSegment[] {
  const out: ChatSegment[] = [];
  let last = 0;
  for (const m of body.matchAll(REF_RE)) {
    if (m.index! > last) out.push({ type: 'text', text: body.slice(last, m.index) });
    out.push({ type: 'ref', kind: m[1] as ChatRefKind, id: m[2], label: m[3] });
    last = m.index! + m[0].length;
  }
  if (last < body.length) out.push({ type: 'text', text: body.slice(last) });
  return out;
}

/** Texto plano (vista previa, correos, avisos): las referencias quedan como su nombre. */
export const chatPlainText = (body: string) => body.replace(REF_RE, (_m, _k, _id, label: string) => label);

/** Como chatPlainText, pero tambien sin el formato de soporte (**negritas** y [links](/ruta)). */
export const chatPreviewText = (body: string) =>
  chatPlainText(body)
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/\[([^\]\n]{1,80})\]\(\/[^)\s]{0,200}\)/g, '$1');

// ─── Numeros de tarjeta: nunca se guardan completos ──────────────────────────
// 15 o 16 digitos (con o sin espacios/guiones), con inicio de Visa, Mastercard,
// Amex o Discover y digito verificador valido (Luhn). Asi no se confunde con
// telefonos, folios ni CLABE (18 digitos).
const CARD_RE = /(?<![\d-])\d(?:[ -]?\d){14,15}(?![\d-])/g;

function luhnOk(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

function looksLikeCard(raw: string): boolean {
  const d = raw.replace(/\D/g, '');
  if (d.length === 15 && !/^3[47]/.test(d)) return false;
  if (d.length === 16 && !/^(4|5[1-5]|2[2-7]|6011|65)/.test(d)) return false;
  return luhnOk(d);
}

/** ¿El texto trae algo que parece un numero de tarjeta? */
export const hasCardNumber = (text: string) => [...text.matchAll(CARD_RE)].some((m) => looksLikeCard(m[0]));

/** Deja solo los ultimos 4 digitos: "•••• •••• •••• 1234". */
export const maskCardNumbers = (text: string) =>
  text.replace(CARD_RE, (m) => (looksLikeCard(m) ? `•••• •••• •••• ${m.replace(/\D/g, '').slice(-4)}` : m));

/** Para editar: el texto escrito por un lado y las referencias (#venta) por otro. */
export function splitRefs(body: string): { text: string; tokens: string } {
  const tokens = [...body.matchAll(REF_RE)].map((m) => m[0]).join(' ');
  return { text: body.replace(REF_RE, '').replace(/[ \t]+\n/g, '\n').trim(), tokens };
}

export interface ChatConversationDTO {
  /** null = aun no existe (Soporte o "Toda la agencia" antes del primer mensaje) */
  id: string | null;
  kind: ChatKind;
  /** Con quien (DIRECT) */
  peer: { id: string; name: string; avatar: string | null } | null;
  title: string;
  lastMessage: { body: string; authorName: string; createdAt: string } | null;
  unread: number;
  /** DIRECT: hasta donde leyo la otra persona; SUPPORT: hasta donde leyo soporte */
  peerReadAt: string | null;
  /** Silenciada por esta persona */
  muted: boolean;
}

// ─── Horario de soporte (hora del centro de Mexico, UTC-6) ───────────────────

export const SUPPORT_HOURS = { days: [1, 2, 3, 4, 5], from: 9, to: 18 } as const;
export const SUPPORT_HOURS_LABEL = 'Lunes a viernes de 9:00 a.m. a 6:00 p.m. (hora del centro de México)';

export function supportOpenNow(now = new Date()): boolean {
  const local = new Date(now.getTime() - 6 * 60 * 60 * 1000);
  const h = local.getUTCHours();
  return (SUPPORT_HOURS.days as readonly number[]).includes(local.getUTCDay()) && h >= SUPPORT_HOURS.from && h < SUPPORT_HOURS.to;
}

/** Clave de la conversacion directa entre dos personas (siempre la misma). */
export const directKey = (a: string, b: string) => `dm:${[a, b].sort().join(':')}`;

/** "10:32 a.m." hoy, "ayer", o "3 dic". */
export function chatTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const tz = 'America/Mexico_City';
  const day = (x: Date) => new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeZone: tz }).format(x);
  if (day(d) === day(now)) return new Intl.DateTimeFormat('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(d);
  if (day(d) === day(new Date(now.getTime() - 86_400_000))) return 'ayer';
  return new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: tz }).format(d);
}
