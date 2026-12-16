import { createHash, randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { decrypt } from './encryption';
import type { Access } from './access';
import { publishToTenant } from './realtime';
import { getFileUrl, hasPrivateBucket, PRIVATE_CHAT_DIR, putFile } from './s3';
import { addTenantStorage } from './storage-usage';
import { logLeadActivity } from './leads';
import { OPEN_STAGES, type LeadSource } from './lead-rules';
import { notifyUsers } from './activity';
import { pushInboxMessage } from './inbox-push';
import { tenantHasPlanItem } from './tenant-plan';
import { getPlatformSettings } from './platform-core';
import * as meta from './meta';
import { getInboxSettings, takeTurn } from './inbox-settings';
import { awayMessage, isOpen } from './inbox-hours';
import { CHANNELS, digitsOnly, isChannel, previewOf, windowOpen, type Channel, type InboxCardDTO, type InboxMessageDTO } from './inbox-shared';

// Bandeja omnicanal (WhatsApp Cloud API, Messenger, Instagram).
// Separada del chat del equipo: otras tablas, otras rutas.

export class InboxError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'InboxError';
  }
}

export const INBOX_PLAN_ITEM = 'omnicanal';
/**
 * ¿La agencia tiene la Bandeja? Piloto (se activa por agencia en /admin) o, si esta abierta
 * para todas, segun su plan. Se cachea 30 s: se consulta en cada peticion de la bandeja.
 */
const enabledCache = new Map<string, { at: number; on: boolean }>();
export async function inboxEnabled(tenantId: string): Promise<boolean> {
  const hit = enabledCache.get(tenantId);
  if (hit && Date.now() - hit.at < 30_000) return hit.on;
  const [tenant, settings] = await Promise.all([prisma.tenant.findUnique({ where: { id: tenantId }, select: { inboxPilot: true } }), getPlatformSettings()]);
  const on = !!tenant?.inboxPilot || (settings.inboxForAll && (await tenantHasPlanItem(tenantId, INBOX_PLAN_ITEM)));
  enabledCache.set(tenantId, { at: Date.now(), on });
  return on;
}
/** Tras cambiarlo en /admin, para que se note al instante */
export const forgetInboxEnabled = (tenantId?: string) => (tenantId ? enabledCache.delete(tenantId) : enabledCache.clear());

/** El token guardado (cifrado) listo para usar; '' si el canal esta desconectado. */
export const tokenOf = (c: { accessToken: string }) => (c.accessToken ? decrypt(c.accessToken) : '');

// ─── Quien ve que ──────────────────────────────────────────────────────────
// Facebook e Instagram (sin dueño): todo el equipo. WhatsApp de un asesor: lo
// decide EL (ChannelConnection.visibility), sea o no admin quien lo quiera ver:
// solo el · el y quien supervisa · todo el equipo. Ademas cada quien ve los
// chats que le asignaron o que el dueño le compartio.

export const canSupervise = (access: Access) => access.can('prospectos', 'assign');
export const canManageShared = (access: Access) => access.can('configuracion', 'edit');

export function conversationScope(access: Access): Prisma.InboxConversationWhereInput {
  const visible: Prisma.InboxConversationWhereInput[] = [
    { connection: { ownerUserId: null } },
    { connection: { ownerUserId: access.userId } },
    { assignedUserId: access.userId },
    { sharedWith: { has: access.userId } },
    { connection: { visibility: 'TEAM' } },
  ];
  if (canSupervise(access)) visible.push({ connection: { visibility: 'SUPERVISORS' } });
  return { tenantId: access.tenantId, OR: visible };
}

export async function loadConversation(id: string, access: Access) {
  const conv = await prisma.inboxConversation.findFirst({
    where: { AND: [{ id }, conversationScope(access)] },
    include: { connection: true, contact: true, lead: { select: { id: true, stage: true, fullName: true, assignedTo: true } } },
  });
  if (!conv) throw new InboxError('Conversación no encontrada', 404);
  return conv;
}
type FullConversation = Awaited<ReturnType<typeof loadConversation>>;

// ─── DTOs ──────────────────────────────────────────────────────────────────

export const CARD_INCLUDE = {
  connection: { select: { channel: true, displayName: true, ownerUserId: true, status: true } },
  contact: { select: { name: true, phone: true, externalId: true } },
  lead: { select: { stage: true } },
} satisfies Prisma.InboxConversationInclude;
type CardRow = Prisma.InboxConversationGetPayload<{ include: typeof CARD_INCLUDE }>;

export function toCard(c: CardRow, names: Map<string, string>): InboxCardDTO {
  const channel = (isChannel(c.connection.channel) ? c.connection.channel : 'WHATSAPP') as Channel;
  return {
    id: c.id,
    channel,
    connectionLabel: c.connection.displayName,
    personal: !!c.connection.ownerUserId,
    contactName: c.contact.name?.trim() || (c.contact.phone ? `+${digitsOnly(c.contact.phone)}` : 'Sin nombre'),
    contactPhone: c.contact.phone,
    leadId: c.leadId,
    stage: c.lead?.stage ?? 'CLIENT',
    assignedUserId: c.assignedUserId,
    assignedName: c.assignedUserId ? (names.get(c.assignedUserId) ?? null) : null,
    attention: c.attention,
    status: c.status,
    pinnedBy: c.pinnedBy,
    ownerUserId: c.connection.ownerUserId,
    sharedWith: c.sharedWith,
    lastMessageAt: c.lastMessageAt.toISOString(),
    lastInboundAt: c.lastInboundAt?.toISOString() ?? null,
    lastPreview: c.lastPreview,
    lastDirection: c.lastDirection,
    unread: c.unread,
    connectionActive: c.connection.status !== 'DISCONNECTED',
    snoozedUntil: c.snoozedUntil?.toISOString() ?? null,
    snoozedBy: c.snoozedBy,
    tags: c.tags,
  };
}

export async function userNames(tenantId: string): Promise<Map<string, string>> {
  const users = await prisma.user.findMany({ where: { tenantId }, select: { id: true, name: true, email: true } });
  return new Map(users.map((u) => [u.id, u.name?.trim() || u.email.split('@')[0]]));
}

/** Lo que se necesita del mensaje citado para dibujarlo */
export const MESSAGE_INCLUDE = {
  replyTo: { select: { id: true, direction: true, sender: true, userId: true, type: true, body: true, fileName: true } },
} satisfies Prisma.InboxMessageInclude;
type MessageRow = Prisma.InboxMessageGetPayload<object> & { replyTo?: Prisma.InboxMessageGetPayload<{ include: typeof MESSAGE_INCLUDE }>['replyTo'] };
const dirOf = (d: string): 'IN' | 'OUT' | 'NOTE' => (d === 'OUT' ? 'OUT' : d === 'NOTE' ? 'NOTE' : 'IN');
export function toMessage(m: MessageRow, names: Map<string, string>): InboxMessageDTO {
  const q = m.replyTo;
  return {
    id: m.id,
    direction: m.direction === 'OUT' ? 'OUT' : m.direction === 'NOTE' ? 'NOTE' : 'IN',
    sender: m.sender,
    senderName: m.userId ? (names.get(m.userId) ?? null) : m.sender === 'AUTO' ? 'Respuesta automática' : null,
    type: m.type,
    body: m.body,
    file: m.fileKey ? { name: m.fileName ?? 'archivo', type: m.fileType ?? 'application/octet-stream', size: m.fileSize } : null,
    status: m.status,
    error: m.error,
    createdAt: m.createdAt.toISOString(),
    replyTo: q
      ? {
          id: q.id,
          direction: dirOf(q.direction),
          senderName: q.userId ? (names.get(q.userId) ?? null) : q.sender === 'AUTO' ? 'Respuesta automática' : null,
          type: q.type,
          body: q.body ? q.body.slice(0, 300) : null,
          fileName: q.fileName,
        }
      : null,
    reactionIn: m.reactionIn,
    reactionOut: m.reactionOut,
  };
}

const notify = (tenantId: string, conversationId: string) => publishToTenant(tenantId, 'inbox:update', { conversationId });

// ─── Webhook: guardar rapido, procesar despues ─────────────────────────────

/** Guarda el evento crudo. null = ya se habia recibido (Meta reintenta). */
export async function storeWebhook(raw: string): Promise<string | null> {
  const payload = JSON.parse(raw) as Prisma.InputJsonValue;
  const dedupeKey = createHash('sha256').update(raw).digest('hex');
  try {
    const ev = await prisma.webhookEvent.create({ data: { dedupeKey, payload }, select: { id: true } });
    return ev.id;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
    throw error;
  }
}

const MAX_ATTEMPTS = 5;

/** Procesa un evento (lo toma primero para que dos procesos no lo repitan). */
export async function processWebhookEvent(id: string): Promise<void> {
  const claimed = await prisma.webhookEvent.updateMany({
    where: { id, status: { in: ['PENDING', 'FAILED'] }, attempts: { lt: MAX_ATTEMPTS } },
    data: { status: 'PROCESSING', attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return;
  const ev = await prisma.webhookEvent.findUnique({ where: { id } });
  if (!ev) return;
  try {
    await handlePayload(ev.payload as MetaPayload);
    await prisma.webhookEvent.update({ where: { id }, data: { status: 'DONE', processedAt: new Date(), error: null } });
  } catch (error) {
    console.error('Inbox webhook processing failed', id, error);
    await prisma.webhookEvent.update({ where: { id }, data: { status: 'FAILED', error: String((error as Error)?.message ?? error).slice(0, 500) } });
  }
}

/** Reintenta lo pendiente o fallido y limpia lo viejo (lo corre el programador interno). */
export async function processPendingWebhooks(): Promise<void> {
  const now = Date.now();
  // Si el servidor se reinicio a medio proceso, se vuelve a intentar
  await prisma.webhookEvent.updateMany({ where: { status: 'PROCESSING', receivedAt: { lt: new Date(now - 10 * 60_000) } }, data: { status: 'FAILED' } });
  const pending = await prisma.webhookEvent.findMany({
    where: { status: { in: ['PENDING', 'FAILED'] }, attempts: { lt: MAX_ATTEMPTS }, receivedAt: { lt: new Date(now - 60_000) } },
    orderBy: { receivedAt: 'asc' },
    select: { id: true },
    take: 100,
  });
  for (const ev of pending) await processWebhookEvent(ev.id);
  await prisma.webhookEvent.deleteMany({ where: { status: 'DONE', receivedAt: { lt: new Date(now - 7 * 86_400_000) } } });
}

// ─── Forma de los eventos de Meta (solo lo que usamos) ─────────────────────

interface WaMedia {
  id?: string;
  mime_type?: string;
  caption?: string;
  filename?: string;
}
interface WaMsg {
  id: string;
  from: string;
  timestamp?: string;
  type: string;
  text?: { body?: string };
  image?: WaMedia;
  audio?: WaMedia;
  video?: WaMedia;
  document?: WaMedia;
  sticker?: WaMedia;
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  context?: { id?: string };
  reaction?: { message_id?: string; emoji?: string };
}
interface WaStatus {
  id: string;
  status: string;
  errors?: { title?: string; message?: string; error_data?: { details?: string } }[];
}
interface WaValue {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: WaMsg[];
  statuses?: WaStatus[];
}
interface PageEvent {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: { mid?: string; text?: string; is_echo?: boolean; is_deleted?: boolean; attachments?: { type?: string; payload?: { url?: string } }[]; reply_to?: { mid?: string } };
  reaction?: { mid?: string; action?: string; emoji?: string; reaction?: string };
  delivery?: { mids?: string[]; watermark?: number };
  read?: { watermark?: number };
}
export interface MetaPayload {
  object?: string;
  entry?: { id?: string; changes?: { field?: string; value?: WaValue }[]; messaging?: PageEvent[] }[];
}

/** Canal conectado que recibe el evento (desconectado = se ignora). */
async function connectionFor(channel: Channel, externalId: string | undefined) {
  if (!externalId) return null;
  return prisma.channelConnection.findFirst({ where: { channel, externalId, status: { not: 'DISCONNECTED' } } });
}
export type Connection = NonNullable<Awaited<ReturnType<typeof connectionFor>>>;

export async function handlePayload(payload: MetaPayload): Promise<void> {
  if (payload.object === 'whatsapp_business_account') {
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        // Meta aprobo o rechazo una plantilla (campañas)
        if (change.field === 'message_template_status_update' && change.value) {
          const value = change.value as unknown as { event?: string; message_template_id?: number | string; reason?: string | null };
          await import('./campaigns').then((c) => c.templateStatusUpdate(value)).catch((e) => console.error('Template status', e));
          continue;
        }
        if (change.field !== 'messages' || !change.value) continue;
        const v = change.value;
        const conn = await connectionFor('WHATSAPP', v.metadata?.phone_number_id);
        if (!conn) continue;
        for (const m of v.messages ?? []) {
          // Reaccion del cliente: no es un mensaje nuevo, se pega al mensaje reaccionado
          if (m.type === 'reaction') {
            if (m.reaction?.message_id) await applyReaction(conn.tenantId, m.reaction.message_id, m.reaction.emoji || null, 'IN');
            continue;
          }
          const name = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ?? null;
          const normalized = normalizeWa(m);
          await ingestInbound(conn, { contactId: m.from, name, phone: m.from, ...normalized, at: m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date() });
          // Campañas: cuenta como respuesta y, si pide BAJA, deja de recibir promociones
          await import('./campaigns').then((c) => c.campaignInbound(conn, m.from, normalized.body ?? null)).catch((e) => console.error('Campaign inbound', e));
        }
        for (const s of v.statuses ?? []) await applyStatus(conn.tenantId, s.id, s.status, s.errors?.[0]);
      }
    }
    return;
  }
  if (payload.object === 'page' || payload.object === 'instagram') {
    const channel: Channel = payload.object === 'page' ? 'MESSENGER' : 'INSTAGRAM';
    for (const entry of payload.entry ?? []) {
      const conn = await connectionFor(channel, entry.id);
      if (!conn) continue;
      for (const ev of entry.messaging ?? []) await handlePageEvent(conn, channel, ev);
    }
  }
}

interface Normalized {
  externalId: string;
  /** externalId del mensaje que cita (si responde a uno) */
  replyToExt?: string | null;
  type: string;
  body: string | null;
  media: { waId?: string; url?: string; mime?: string; fileName?: string } | null;
}

function normalizeWa(m: WaMsg): Normalized {
  const base = { externalId: m.id, replyToExt: m.context?.id ?? null };
  switch (m.type) {
    case 'text':
      return { ...base, type: 'TEXT', body: m.text?.body ?? '', media: null };
    case 'image':
    case 'audio':
    case 'video':
    case 'document':
    case 'sticker': {
      const media = m[m.type] ?? {};
      return {
        ...base,
        type: m.type.toUpperCase(),
        body: media.caption ?? null,
        media: { waId: media.id, mime: media.mime_type, fileName: media.filename },
      };
    }
    case 'location': {
      const l = m.location ?? {};
      const label = [l.name, l.address].filter(Boolean).join(' · ');
      return { ...base, type: 'LOCATION', body: `${label ? label + '\n' : ''}https://maps.google.com/?q=${l.latitude},${l.longitude}`, media: null };
    }
    case 'button':
      return { ...base, type: 'TEXT', body: m.button?.text ?? '', media: null };
    case 'interactive':
      return { ...base, type: 'TEXT', body: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '', media: null };
    default:
      return { ...base, type: 'UNSUPPORTED', body: 'Mensaje no compatible (revísalo en el celular)', media: null };
  }
}

async function handlePageEvent(conn: Connection, channel: Channel, ev: PageEvent) {
  const own = conn.externalId;
  if (ev.reaction?.mid) {
    const mine = ev.sender?.id === own;
    const emoji = ev.reaction.action === 'unreact' ? null : ev.reaction.emoji || (ev.reaction.reaction === 'love' ? '❤️' : ev.reaction.reaction) || '❤️';
    await applyReaction(conn.tenantId, ev.reaction.mid, emoji, mine ? 'OUT' : 'IN');
    return;
  }
  if (ev.message && !ev.message.is_deleted) {
    const echo = !!ev.message.is_echo || ev.sender?.id === own;
    const contactExt = echo ? ev.recipient?.id : ev.sender?.id;
    if (!contactExt || !ev.message.mid) return;
    const att = ev.message.attachments?.[0];
    const kind = att?.type === 'image' ? 'IMAGE' : att?.type === 'audio' ? 'AUDIO' : att?.type === 'video' ? 'VIDEO' : att?.type === 'file' ? 'DOCUMENT' : att ? 'UNSUPPORTED' : 'TEXT';
    const n: Normalized = {
      externalId: ev.message.mid,
      replyToExt: ev.message.reply_to?.mid ?? null,
      type: kind,
      body: ev.message.text ?? (kind === 'UNSUPPORTED' ? 'Mensaje no compatible (revísalo en la app)' : null),
      media: att?.payload?.url && kind !== 'UNSUPPORTED' ? { url: att.payload.url } : null,
    };
    const at = ev.timestamp ? new Date(ev.timestamp) : new Date();
    if (echo) await ingestEcho(conn, contactExt, n, at);
    else {
      const token = tokenOf(conn);
      const name = token ? await meta.profileName(contactExt, token, channel) : null;
      await ingestInbound(conn, { contactId: contactExt, name, phone: null, ...n, at });
    }
    return;
  }
  const contactExt = ev.sender?.id;
  if (!contactExt) return;
  if (ev.delivery?.mids?.length) {
    for (const mid of ev.delivery.mids) await applyStatus(conn.tenantId, mid, 'delivered');
  }
  if (ev.read?.watermark) {
    const conv = await prisma.inboxConversation.findFirst({ where: { connectionId: conn.id, contact: { externalId: contactExt } }, select: { id: true } });
    if (conv) {
      await prisma.inboxMessage.updateMany({
        where: { conversationId: conv.id, direction: 'OUT', status: { in: ['SENT', 'DELIVERED'] }, createdAt: { lte: new Date(ev.read.watermark) } },
        data: { status: 'READ' },
      });
      notify(conn.tenantId, conv.id);
    }
  }
}

/** Reaccion (del cliente o desde la app de Meta) a un mensaje que ya tenemos. */
async function applyReaction(tenantId: string, externalId: string, emoji: string | null, side: 'IN' | 'OUT') {
  const msg = await prisma.inboxMessage.findUnique({ where: { tenantId_externalId: { tenantId, externalId } }, select: { id: true, conversationId: true } });
  if (!msg) return;
  const value = emoji ? emoji.slice(0, 16) : null;
  await prisma.inboxMessage.update({ where: { id: msg.id }, data: side === 'IN' ? { reactionIn: value } : { reactionOut: value } });
  notify(tenantId, msg.conversationId);
}

/** id interno del mensaje citado (si lo tenemos). */
async function replyIdFor(tenantId: string, externalId: string | null | undefined) {
  if (!externalId) return null;
  const q = await prisma.inboxMessage.findUnique({ where: { tenantId_externalId: { tenantId, externalId } }, select: { id: true } });
  return q?.id ?? null;
}

const STATUS_RANK: Record<string, number> = { PENDING: 0, SENT: 1, DELIVERED: 2, READ: 3 };

async function applyStatus(tenantId: string, externalId: string, raw: string, err?: { title?: string; message?: string; error_data?: { details?: string } }) {
  const status = raw.toUpperCase();
  // Campañas: entregado / leido / fallido de cada destinatario
  await import('./campaigns')
    .then((c) => c.campaignStatus(tenantId, externalId, raw, err?.error_data?.details || err?.message || err?.title))
    .catch((e) => console.error('Campaign status', e));
  const msg = await prisma.inboxMessage.findUnique({ where: { tenantId_externalId: { tenantId, externalId } }, select: { id: true, status: true, conversationId: true } });
  if (!msg) return;
  if (status === 'FAILED') {
    const text = err?.error_data?.details || err?.message || err?.title || 'Meta no pudo entregar el mensaje';
    await prisma.inboxMessage.update({ where: { id: msg.id }, data: { status: 'FAILED', error: text.slice(0, 300) } });
  } else if ((STATUS_RANK[status] ?? -1) > (STATUS_RANK[msg.status] ?? -1)) {
    await prisma.inboxMessage.update({ where: { id: msg.id }, data: { status } });
  } else return;
  notify(tenantId, msg.conversationId);
}

// ─── Mensaje entrante ──────────────────────────────────────────────────────

interface Inbound extends Normalized {
  contactId: string;
  name: string | null;
  phone: string | null;
  at: Date;
}

const last10 = (v: string | null | undefined) => digitsOnly(v).slice(-10);

/** Prospecto abierto con ese telefono, o uno nuevo (ligado al cliente si ya existe). */
async function leadFor(conn: Connection, input: { name: string | null; phone: string | null }, assignedTo: string | null, from?: { source: LeadSource; label: string }) {
  const channel = conn.channel as Channel;
  const tail = last10(input.phone);
  if (tail.length === 10) {
    const leads = await prisma.lead.findMany({
      where: { tenantId: conn.tenantId, stage: { in: OPEN_STAGES }, phone: { endsWith: tail.slice(-4) } },
      orderBy: { lastActivityAt: 'desc' },
      select: { id: true, phone: true },
      take: 20,
    });
    const found = leads.find((l) => last10(l.phone) === tail);
    if (found) return found.id;
  }
  let clientId: string | null = null;
  if (tail.length === 10) {
    const clients = await prisma.client.findMany({ where: { tenantId: conn.tenantId, phone: { endsWith: tail.slice(-4) } }, select: { id: true, phone: true }, take: 20 });
    clientId = clients.find((c) => last10(c.phone) === tail)?.id ?? null;
  }
  const lead = await prisma.lead.create({
    data: {
      tenantId: conn.tenantId,
      fullName: (input.name?.trim() || (input.phone ? `+${digitsOnly(input.phone)}` : `Contacto de ${CHANNELS[channel].label}`)).slice(0, 120),
      phone: input.phone ? `+${digitsOnly(input.phone)}` : null,
      source: from?.source ?? CHANNELS[channel].leadSource,
      stage: 'NEW',
      assignedTo,
      clientId,
    },
    select: { id: true },
  });
  await logLeadActivity(prisma, { tenantId: conn.tenantId, leadId: lead.id, type: 'CREATED', body: from?.label ?? `Escribió por ${CHANNELS[channel].label}` });
  return lead.id;
}

async function contactFor(conn: Connection, externalId: string, name: string | null, phone: string | null) {
  return prisma.inboxContact.upsert({
    where: { tenantId_channel_externalId: { tenantId: conn.tenantId, channel: conn.channel, externalId } },
    create: { tenantId: conn.tenantId, channel: conn.channel, externalId, name, phone },
    update: name ? { name } : {},
  });
}

/** Copia el archivo de Meta a nuestro almacenamiento privado. */
async function storeMedia(conn: Connection, media: NonNullable<Normalized['media']>, kind: string) {
  try {
    const token = tokenOf(conn);
    const file = media.waId ? (token ? await meta.waDownloadMedia(media.waId, token) : null) : media.url ? await meta.downloadUrl(media.url) : null;
    if (!file) return null;
    const ext = file.mime.split('/')[1]?.split('+')[0]?.replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'bin';
    const name = (media.fileName || `${kind === 'AUDIO' ? 'Audio' : kind === 'IMAGE' ? 'Foto' : kind === 'VIDEO' ? 'Video' : 'Archivo'}.${ext}`).replace(/[^\w.\- ]+/g, '_').slice(-80);
    const dir = hasPrivateBucket() ? PRIVATE_CHAT_DIR : 'chat';
    const key = `tenants/${conn.tenantId}/${dir}/inbox/${randomUUID()}-${name.replace(/\s+/g, '_')}`;
    await putFile(key, file.bytes, file.mime);
    await addTenantStorage(conn.tenantId, file.bytes.byteLength).catch(() => undefined);
    return { key, name, type: file.mime, size: file.bytes.byteLength };
  } catch (error) {
    console.error('Inbox media download failed', error);
    return null;
  }
}

async function ingestInbound(conn: Connection, input: Inbound) {
  const dup = await prisma.inboxMessage.findUnique({ where: { tenantId_externalId: { tenantId: conn.tenantId, externalId: input.externalId } }, select: { id: true } });
  if (dup) return;

  const contact = await contactFor(conn, input.contactId, input.name, input.phone);
  let conv = await prisma.inboxConversation.findUnique({ where: { connectionId_contactId: { connectionId: conn.id, contactId: contact.id } } });
  const isNew = !conv;
  const settings = await getInboxSettings(conn.tenantId);
  if (!conv) {
    // Numero personal: es de su dueño. Canal de la agencia: reparto por turnos (si esta activo)
    const assignee = conn.ownerUserId ?? (settings.autoAssign === 'ROUND_ROBIN' ? await takeTurn(conn.tenantId, settings.assignPool) : null);
    const leadId = await leadFor(conn, input, assignee);
    conv = await prisma.inboxConversation.create({
      data: { tenantId: conn.tenantId, connectionId: conn.id, contactId: contact.id, leadId, assignedUserId: assignee },
    });
  }
  const freshSession = isNew || !conv.lastInboundAt || input.at.getTime() - conv.lastInboundAt.getTime() > 24 * 3_600_000;

  const file = input.media ? await storeMedia(conn, input.media, input.type) : null;
  await prisma.inboxMessage.create({
    data: {
      tenantId: conn.tenantId,
      conversationId: conv.id,
      direction: 'IN',
      sender: 'CONTACT',
      type: input.type,
      body: input.body,
      fileKey: file?.key ?? null,
      fileName: file?.name ?? null,
      fileType: file?.type ?? null,
      fileSize: file?.size ?? null,
      externalId: input.externalId,
      status: 'RECEIVED',
      replyToId: await replyIdFor(conn.tenantId, input.replyToExt),
      createdAt: input.at,
    },
  });
  await prisma.inboxConversation.update({
    where: { id: conv.id },
    data: {
      lastMessageAt: input.at,
      lastInboundAt: input.at,
      lastPreview: previewOf(input.type, input.body, file?.name).slice(0, 200),
      lastDirection: 'IN',
      unread: { increment: 1 },
      status: 'OPEN',
      // Si el cliente escribe, el recordatorio ya no hace falta: el chat vuelve solo
      snoozedUntil: null,
      snoozedBy: null,
    },
  });
  if (conv.leadId) await prisma.lead.update({ where: { id: conv.leadId }, data: { lastActivityAt: new Date() } }).catch(() => undefined);
  notify(conn.tenantId, conv.id);

  // Aviso al celular/PC de quien lo atiende (al asignado de un chat nuevo ya le llega el de "Nuevo chat")
  void pushInboxMessage(
    conv,
    conn,
    contact.name || input.name || contact.phone || 'Cliente',
    previewOf(input.type, input.body, file?.name).slice(0, 140),
    isNew && conv.assignedUserId ? [conv.assignedUserId] : []
  ).catch((error) => console.error('Inbox push failed', error));

  if (isNew && conv.assignedUserId) {
    await notifyUsers({
      tenantId: conn.tenantId,
      userIds: [conv.assignedUserId],
      actorName: input.name || 'Cliente',
      type: 'LEAD',
      title: `Nuevo chat de ${CHANNELS[conn.channel as Channel].label}`,
      body: previewOf(input.type, input.body, file?.name).slice(0, 120),
      url: `/bandeja?c=${conv.id}`,
    });
  }

  // Fuera de horario: avisa cuando le contestan (una vez cada 12 h, no en cada mensaje).
  // Si toca, reemplaza a la bienvenida para no mandarle dos mensajes seguidos.
  const closed = settings.hoursEnabled && settings.awayText.trim() && !isOpen(settings.hours, settings.timezone, input.at);
  if (closed && conv.attention === 'HUMAN') {
    if (!conv.awaySentAt || input.at.getTime() - conv.awaySentAt.getTime() > 12 * 3_600_000) {
      await prisma.inboxConversation.update({ where: { id: conv.id }, data: { awaySentAt: input.at } });
      await sendMessage(conv.id, { text: awayMessage(settings.awayText.trim(), settings.hours, settings.timezone, input.at) }, { userId: null, sender: 'AUTO' }).catch((e) =>
        console.error('Inbox away reply failed', e)
      );
    }
    return;
  }

  // Bienvenida automatica: al primer mensaje o cuando vuelve despues de 24 h
  if (freshSession && conn.welcomeText?.trim() && conv.attention === 'HUMAN') {
    await sendMessage(conv.id, { text: conn.welcomeText.trim() }, { userId: null, sender: 'AUTO' }).catch((e) => console.error('Inbox welcome failed', e));
  }
}

/** Lo que alguien respondio desde la app de Meta (Business Suite / Instagram). */
async function ingestEcho(conn: Connection, contactExt: string, n: Normalized, at: Date) {
  const dup = await prisma.inboxMessage.findUnique({ where: { tenantId_externalId: { tenantId: conn.tenantId, externalId: n.externalId } }, select: { id: true } });
  if (dup) return;
  const contact = await prisma.inboxContact.findUnique({ where: { tenantId_channel_externalId: { tenantId: conn.tenantId, channel: conn.channel, externalId: contactExt } } });
  if (!contact) return;
  const conv = await prisma.inboxConversation.findUnique({ where: { connectionId_contactId: { connectionId: conn.id, contactId: contact.id } } });
  if (!conv) return;
  const file = n.media ? await storeMedia(conn, n.media, n.type) : null;
  await prisma.inboxMessage.create({
    data: {
      tenantId: conn.tenantId,
      conversationId: conv.id,
      direction: 'OUT',
      sender: 'USER',
      type: n.type,
      body: n.body,
      fileKey: file?.key ?? null,
      fileName: file?.name ?? null,
      fileType: file?.type ?? null,
      fileSize: file?.size ?? null,
      externalId: n.externalId,
      status: 'SENT',
      replyToId: await replyIdFor(conn.tenantId, n.replyToExt),
      createdAt: at,
    },
  });
  await prisma.inboxConversation.update({
    where: { id: conv.id },
    data: { lastMessageAt: at, lastPreview: previewOf(n.type, n.body, file?.name).slice(0, 200), lastDirection: 'OUT' },
  });
  notify(conn.tenantId, conv.id);
}

// ─── Enviar ────────────────────────────────────────────────────────────────

export interface SendInput {
  text?: string;
  file?: { key: string; name: string; type: string; size: number };
  /** id interno del mensaje que se responde (de esta misma conversacion) */
  replyToId?: string;
}

const kindOf = (mime: string): meta.OutKind =>
  mime.startsWith('image/') ? 'IMAGE' : mime.startsWith('audio/') ? 'AUDIO' : mime.startsWith('video/') ? 'VIDEO' : 'DOCUMENT';

/** Envia texto o archivo dentro de la ventana de 24 h. */
export async function sendMessage(conversationId: string, input: SendInput, by: { userId: string | null; sender: 'USER' | 'AUTO' | 'AI' }): Promise<InboxMessageDTO> {
  const conv = await prisma.inboxConversation.findUnique({ where: { id: conversationId }, include: { connection: true, contact: true } });
  if (!conv) throw new InboxError('Conversación no encontrada', 404);
  const conn = conv.connection;
  const token = tokenOf(conn);
  if (conn.status === 'DISCONNECTED' || !token) throw new InboxError('Este canal está desconectado. Vuelve a conectarlo para responder.');
  if (!windowOpen(conv.lastInboundAt)) {
    throw new InboxError('Pasaron más de 24 h desde el último mensaje del cliente. Meta solo deja escribirle cuando él vuelva a escribir (o con una plantilla aprobada).');
  }
  const text = input.text?.trim() ?? '';
  const type = input.file ? kindOf(input.file.type) : 'TEXT';
  const quoted = input.replyToId
    ? await prisma.inboxMessage.findFirst({ where: { id: input.replyToId, conversationId: conv.id, direction: { in: ['IN', 'OUT'] } }, select: { id: true, externalId: true } })
    : null;
  const row = await prisma.inboxMessage.create({
    data: {
      tenantId: conv.tenantId,
      conversationId: conv.id,
      direction: 'OUT',
      sender: by.sender,
      userId: by.userId,
      type,
      body: text || null,
      fileKey: input.file?.key ?? null,
      fileName: input.file?.name ?? null,
      fileType: input.file?.type ?? null,
      fileSize: input.file?.size ?? null,
      status: 'PENDING',
      replyToId: quoted?.id ?? null,
    },
  });

  let saved: MessageRow;
  try {
    const link = input.file ? await getFileUrl(input.file.key) : undefined;
    // WhatsApp muestra la cita nativa; en Facebook/Instagram la cita se ve solo en NIIX
    const out: meta.OutMessage = { kind: type, text, link, fileName: input.file?.name, replyTo: quoted?.externalId ?? undefined };
    const externalId =
      conn.channel === 'WHATSAPP'
        ? await meta.waSend(conn.externalId, token, conv.contact.externalId, out)
        : await meta.pageSend(conn.channel === 'INSTAGRAM' ? (conn.parentId ?? conn.externalId) : conn.externalId, token, conv.contact.externalId, out);
    saved = await prisma.inboxMessage.update({ where: { id: row.id }, data: { status: 'SENT', externalId }, include: MESSAGE_INCLUDE });
    if (conn.status === 'ERROR') await prisma.channelConnection.update({ where: { id: conn.id }, data: { status: 'ACTIVE', lastError: null } });
  } catch (error) {
    const message = error instanceof meta.MetaError ? error.message : 'No se pudo enviar el mensaje';
    saved = await prisma.inboxMessage.update({ where: { id: row.id }, data: { status: 'FAILED', error: message.slice(0, 300) }, include: MESSAGE_INCLUDE });
    if (error instanceof meta.MetaError && error.code === 190) {
      await prisma.channelConnection.update({ where: { id: conn.id }, data: { status: 'ERROR', lastError: message } });
    }
  }

  await prisma.inboxConversation.update({
    where: { id: conv.id },
    data: {
      lastMessageAt: new Date(),
      lastPreview: previewOf(type, text, input.file?.name).slice(0, 200),
      lastDirection: 'OUT',
      ...(by.sender === 'USER' ? { unread: 0, snoozedUntil: null, snoozedBy: null } : {}),
    },
  });
  // El prospecto que estaba en "Nuevo" pasa a "Contactado" al primer mensaje de una persona
  if (by.sender === 'USER' && conv.leadId && saved.status === 'SENT') {
    await prisma.lead.updateMany({ where: { id: conv.leadId, stage: 'NEW' }, data: { stage: 'CONTACTED', stageChangedAt: new Date() } }).catch(() => undefined);
  }
  notify(conv.tenantId, conv.id);
  const names = by.userId ? new Map([[by.userId, (await prisma.user.findUnique({ where: { id: by.userId }, select: { name: true, email: true } }))?.name ?? '']]) : new Map<string, string>();
  return toMessage(saved, names);
}

/**
 * Reaccionar a un mensaje (WhatsApp). Como en WhatsApp: una reaccion por mensaje;
 * el mismo emoji otra vez la quita. Tambien necesita la ventana de 24 h.
 */
export async function reactTo(conversationId: string, messageId: string, emoji: string | null): Promise<{ reactionOut: string | null }> {
  const conv = await prisma.inboxConversation.findUnique({ where: { id: conversationId }, include: { connection: true, contact: true } });
  if (!conv) throw new InboxError('Conversación no encontrada', 404);
  const conn = conv.connection;
  if (conn.channel !== 'WHATSAPP') throw new InboxError('Las reacciones desde NIIX por ahora solo van por WhatsApp.');
  const token = tokenOf(conn);
  if (conn.status === 'DISCONNECTED' || !token) throw new InboxError('Este canal está desconectado.');
  if (!windowOpen(conv.lastInboundAt)) throw new InboxError('Pasaron más de 24 h desde el último mensaje del cliente: Meta no deja reaccionar.');
  const msg = await prisma.inboxMessage.findFirst({ where: { id: messageId, conversationId: conv.id, direction: { in: ['IN', 'OUT'] }, externalId: { not: null } }, select: { id: true, externalId: true } });
  if (!msg?.externalId) throw new InboxError('No se puede reaccionar a ese mensaje.');
  await meta.waReact(conn.externalId, token, conv.contact.externalId, msg.externalId, emoji ?? '');
  await prisma.inboxMessage.update({ where: { id: msg.id }, data: { reactionOut: emoji } });
  notify(conv.tenantId, conv.id);
  return { reactionOut: emoji };
}

/** Marca como leida (y avisa a WhatsApp para las palomitas azules). */
export async function markRead(conv: FullConversation): Promise<void> {
  if (conv.unread === 0) return;
  await prisma.inboxConversation.update({ where: { id: conv.id }, data: { unread: 0 } });
  if (conv.connection.channel === 'WHATSAPP' && conv.connection.status !== 'DISCONNECTED') {
    const last = await prisma.inboxMessage.findFirst({
      where: { conversationId: conv.id, direction: 'IN', externalId: { not: null } },
      orderBy: { createdAt: 'desc' },
      select: { externalId: true },
    });
    const token = tokenOf(conv.connection);
    if (last?.externalId && token) await meta.waMarkRead(conv.connection.externalId, token, last.externalId);
  }
  notify(conv.tenantId, conv.id);
}

// Ultimo "escribiendo…" mandado al cliente por chat (Meta lo muestra ~25 s)
const typingSentAt = new Map<string, number>();

/** El cliente ve "escribiendo…" en su app. Solo dentro de las 24 h (si no, no se le puede escribir). */
export async function sendTypingToCustomer(conv: FullConversation): Promise<void> {
  const now = Date.now();
  if (now - (typingSentAt.get(conv.id) ?? 0) < 20_000) return;
  if (!conv.lastInboundAt || now - conv.lastInboundAt.getTime() > 24 * 3_600_000) return;
  if (conv.connection.status === 'DISCONNECTED') return;
  const token = tokenOf(conv.connection);
  if (!token) return;
  typingSentAt.set(conv.id, now);
  if (typingSentAt.size > 5000) typingSentAt.clear();
  if (conv.connection.channel === 'WHATSAPP') {
    const last = await prisma.inboxMessage.findFirst({
      where: { conversationId: conv.id, direction: 'IN', externalId: { not: null } },
      orderBy: { createdAt: 'desc' },
      select: { externalId: true },
    });
    if (last?.externalId) await meta.waTyping(conv.connection.externalId, token, last.externalId);
  } else if (conv.contact.externalId) {
    const pageId = conv.connection.channel === 'INSTAGRAM' ? (conv.connection.parentId ?? conv.connection.externalId) : conv.connection.externalId;
    await meta.pageTyping(pageId, token, conv.contact.externalId);
  }
}

/**
 * Plantilla aprobada (avisos automaticos). Se guarda en la conversacion del
 * cliente para que el equipo vea lo que se le envio.
 */
export async function sendTemplateTo(
  conn: Connection,
  to: string,
  template: { name: string; language: string; params: string[]; preview: string; extras?: meta.TemplateExtras },
  contactName: string | null,
  /** Campañas: el chat nuevo nace archivado (no llena la Bandeja); vuelve solo si el cliente responde */
  opts: { quiet?: boolean } = {},
): Promise<string> {
  const token = tokenOf(conn);
  if (!token) throw new InboxError('El canal está desconectado');
  const externalId = await meta.waSendTemplate(conn.externalId, token, to, template.name, template.language, template.params, template.extras);
  try {
    const contact = await contactFor(conn, to, contactName, to);
    const conv = await prisma.inboxConversation.upsert({
      where: { connectionId_contactId: { connectionId: conn.id, contactId: contact.id } },
      create: { tenantId: conn.tenantId, connectionId: conn.id, contactId: contact.id, assignedUserId: conn.ownerUserId, ...(opts.quiet ? { status: 'CLOSED' } : {}) },
      update: {},
    });
    await prisma.inboxMessage.create({
      data: { tenantId: conn.tenantId, conversationId: conv.id, direction: 'OUT', sender: 'AUTO', type: 'TEMPLATE', body: template.preview, externalId, status: 'SENT' },
    });
    await prisma.inboxConversation.update({
      where: { id: conv.id },
      data: { lastMessageAt: new Date(), lastPreview: previewOf('TEMPLATE', template.preview).slice(0, 200), lastDirection: 'OUT' },
    });
    notify(conn.tenantId, conv.id);
  } catch (error) {
    // El aviso ya salio; si falla el registro no se reintenta el envio
    console.error('Inbox template record failed', error);
  }
  return externalId;
}

/**
 * Alguien respondio a una campaña: su chat queda ligado a un prospecto (el que ya
 * tenia abierto o uno nuevo con origen "Campaña") y con asesor (el que ya tenia,
 * el del turno si el reparto esta activo o, si no, quien lanzo la campaña), y a
 * ese asesor le llega el aviso.
 */
export async function claimCampaignReply(
  conn: Connection,
  from: string,
  input: { campaignName: string; fallbackUserId: string; text: string | null }
): Promise<{ conversationId: string; leadId: string; assignedUserId: string | null } | null> {
  const key = last10(from);
  const conv = await prisma.inboxConversation.findFirst({
    where: { connectionId: conn.id, contact: { OR: [{ externalId: from }, { phone: { endsWith: key } }] } },
    orderBy: { lastMessageAt: 'desc' },
    include: { contact: { select: { name: true, phone: true } }, lead: { select: { id: true, assignedTo: true, stage: true } } },
  });
  if (!conv) return null;
  const settings = await getInboxSettings(conn.tenantId);
  const openLead = conv.lead && (OPEN_STAGES as string[]).includes(conv.lead.stage) ? conv.lead : null;
  const assignee =
    conv.assignedUserId ??
    conn.ownerUserId ??
    openLead?.assignedTo ??
    (settings.autoAssign === 'ROUND_ROBIN' ? await takeTurn(conn.tenantId, settings.assignPool) : null) ??
    input.fallbackUserId;
  const leadId =
    openLead?.id ??
    (await leadFor(conn, { name: conv.contact.name, phone: conv.contact.phone ?? from }, assignee, { source: 'CAMPAIGN', label: `Respondió a la campaña «${input.campaignName}»` }));
  await prisma.inboxConversation.update({ where: { id: conv.id }, data: { assignedUserId: assignee, leadId } });
  await prisma.lead.updateMany({ where: { id: leadId, assignedTo: null }, data: { assignedTo: assignee } });
  if (openLead) {
    await logLeadActivity(prisma, { tenantId: conn.tenantId, leadId, type: 'NOTE', body: `Respondió a la campaña «${input.campaignName}»` });
  }
  if (assignee) {
    const who = conv.contact.name || `+${digitsOnly(conv.contact.phone ?? from)}`;
    await notifyUsers({
      tenantId: conn.tenantId,
      actorName: who,
      userIds: [assignee],
      type: 'INBOX',
      title: `${who} respondió a la campaña`,
      body: `${input.campaignName}${input.text ? ` · “${input.text.slice(0, 120)}”` : ''}`,
      url: `/bandeja?c=${conv.id}`,
    }).catch((e) => console.error('Campaign reply notify failed', e));
  }
  publishToTenant(conn.tenantId, 'inbox:update', { conversationId: conv.id });
  return { conversationId: conv.id, leadId, assignedUserId: assignee };
}
