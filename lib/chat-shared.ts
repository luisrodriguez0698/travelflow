// Chat (sin dependencias de servidor: lo usan las pantallas y las APIs).

export const CHAT_MAX_LENGTH = 2000;
/** Soporte NIIX: se borra la conversacion a los 7 dias sin mensajes. */
export const SUPPORT_RETENTION_DAYS = 7;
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
}

// ─── Reacciones, archivos y referencias ──────────────────────────────────────

export const CHAT_REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '✅'] as const;
export const CHAT_MAX_MENTIONS = 10;

export const CHAT_FILE_TYPES: Record<string, string> = {
  'image/jpeg': 'Imagen',
  'image/png': 'Imagen',
  'image/webp': 'Imagen',
  'image/gif': 'Imagen',
  'application/pdf': 'PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel',
};
export const isImageType = (t: string) => t.startsWith('image/');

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
