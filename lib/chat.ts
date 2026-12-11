import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { Prisma, type ChatConversation, type ChatMember, type ChatMessage } from '@prisma/client';
import { authOptions } from './auth-options';
import { prisma } from './prisma';
import { publishToTenant, publishToUser, onlineUsers } from './realtime';
import { notifyUsers } from './activity';
import { tenantHasPlanItem } from './tenant-plan';
import { platformAdminEmails } from './platform-core';
import { claim } from './billing-notify';
import { sendBillingEmail } from './emails/billing-email';
import { deleteFile } from './s3';
import {
  CHAT_FILE_TYPES,
  CHAT_MAX_MENTIONS,
  CHAT_REACTIONS,
  DEFAULT_TEAM_RETENTION,
  SUPPORT_RETENTION_DAYS,
  chatPlainText,
  directKey,
  type ChatConversationDTO,
  type ChatKind,
  type ChatMessageDTO,
} from './chat-shared';

// Chat de la agencia: "Toda la agencia" y directos (solo planes con 'chat') y
// Soporte NIIX (todas las agencias, cada persona su propia conversacion).
// Privacidad: los directos solo los ven esas dos personas; soporte NIIX solo ve
// las conversaciones de soporte, nunca las del equipo (ni en "ver como la agencia").

export class ChatError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

export const chatErrorResponse = (error: unknown) =>
  error instanceof ChatError ? NextResponse.json({ error: error.message }, { status: error.status }) : null;

export interface ChatUser {
  id: string;
  tenantId: string;
  name: string;
}

type Conv = ChatConversation & { members: ChatMember[] };

const DAY = 86_400_000;

/** Quien usa el chat. Soporte viendo la agencia no entra al chat del equipo. */
export async function chatUser(): Promise<ChatUser> {
  const session = await getServerSession(authOptions);
  const u = session?.user as { id?: string; tenantId?: string; name?: string; email?: string; viewAs?: string | null; platformOnly?: boolean } | undefined;
  if (!u?.id || !u.tenantId) throw new ChatError(401, 'Tu sesión terminó. Vuelve a iniciar sesión.');
  if (u.viewAs) throw new ChatError(403, 'El chat de la agencia es privado: soporte no puede verlo.');
  if (u.platformOnly) throw new ChatError(403, 'Usa la bandeja de chats del panel.');
  return { id: u.id, tenantId: u.tenantId, name: u.name || u.email || 'Alguien' };
}

// ¿El plan trae chat del equipo? Se consulta a lo mucho cada minuto por agencia
const planCache = new Map<string, { on: boolean; at: number }>();
export async function teamChatEnabled(tenantId: string): Promise<boolean> {
  const hit = planCache.get(tenantId);
  if (hit && Date.now() - hit.at < 60_000) return hit.on;
  const on = await tenantHasPlanItem(tenantId, 'chat');
  planCache.set(tenantId, { on, at: Date.now() });
  return on;
}

const TEAM_LOCKED = 'El chat del equipo no viene en tu plan. Mejóralo para platicar con tu equipo.';

/** Lo que se trae junto con cada mensaje (respuesta citada y reacciones). */
export const MESSAGE_INCLUDE = {
  replyTo: { select: { id: true, authorName: true, body: true, fileName: true } },
  reactions: { select: { emoji: true, userId: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.ChatMessageInclude;

type FullMessage = ChatMessage & {
  replyTo: { id: string; authorName: string; body: string; fileName: string | null } | null;
  reactions: { emoji: string; userId: string }[];
};

function groupReactions(rows: { emoji: string; userId: string }[]) {
  const map = new Map<string, string[]>();
  for (const r of rows) map.set(r.emoji, [...(map.get(r.emoji) ?? []), r.userId]);
  return [...map.entries()].map(([emoji, userIds]) => ({ emoji, userIds }));
}

export const toMessageDTO = (m: FullMessage): ChatMessageDTO => ({
  id: m.id,
  conversationId: m.conversationId,
  authorId: m.authorId,
  authorName: m.authorName,
  fromSupport: m.fromSupport,
  body: m.body,
  path: m.path,
  createdAt: m.createdAt.toISOString(),
  replyTo: m.replyTo ? { id: m.replyTo.id, authorName: m.replyTo.authorName, body: preview(m.replyTo.body) || `📎 ${m.replyTo.fileName ?? 'Archivo'}` } : null,
  mentions: m.mentions,
  file: m.fileKey && m.fileName && m.fileType ? { name: m.fileName, type: m.fileType, size: m.fileSize ?? 0, url: `/api/chat/file/${m.id}` } : null,
  reactions: groupReactions(m.reactions),
});

// ─── Acceso ──────────────────────────────────────────────────────────────────

/** Conversacion que esta persona puede ver (si no, 404 sin revelar que existe). */
export async function loadConversation(id: string, user: ChatUser): Promise<Conv> {
  const conv = await prisma.chatConversation.findFirst({ where: { id, tenantId: user.tenantId }, include: { members: true } });
  const notFound = new ChatError(404, 'Conversación no encontrada');
  if (!conv) throw notFound;
  if (conv.kind === 'SUPPORT') {
    if (conv.ownerId !== user.id) throw notFound;
    return conv;
  }
  if (conv.kind === 'DIRECT' && !conv.members.some((m) => m.userId === user.id)) throw notFound;
  if (!(await teamChatEnabled(user.tenantId))) throw new ChatError(403, TEAM_LOCKED);
  return conv;
}

export type ChatTarget = { kind: 'SUPPORT' } | { kind: 'TEAM' } | { kind: 'DIRECT'; userId: string };

/** La conversacion a la que se escribe; se crea con el primer mensaje. */
export async function findOrCreate(target: ChatTarget, user: ChatUser): Promise<Conv> {
  const include = { members: true } as const;
  if (target.kind === 'SUPPORT') {
    const key = `support:${user.id}`;
    return prisma.chatConversation.upsert({
      where: { tenantId_key: { tenantId: user.tenantId, key } },
      create: { tenantId: user.tenantId, kind: 'SUPPORT', key, ownerId: user.id, members: { create: { userId: user.id } } },
      update: {},
      include,
    });
  }
  if (!(await teamChatEnabled(user.tenantId))) throw new ChatError(403, TEAM_LOCKED);
  if (target.kind === 'TEAM') {
    return prisma.chatConversation.upsert({
      where: { tenantId_key: { tenantId: user.tenantId, key: 'team' } },
      create: { tenantId: user.tenantId, kind: 'TEAM', key: 'team' },
      update: {},
      include,
    });
  }
  if (target.userId === user.id) throw new ChatError(400, 'Elige a otra persona');
  const peer = await prisma.user.findFirst({ where: { id: target.userId, tenantId: user.tenantId, deletedAt: null, isActive: true }, select: { id: true } });
  if (!peer) throw new ChatError(404, 'Esa persona ya no está en el equipo');
  const key = directKey(user.id, peer.id);
  return prisma.chatConversation.upsert({
    where: { tenantId_key: { tenantId: user.tenantId, key } },
    create: { tenantId: user.tenantId, kind: 'DIRECT', key, members: { create: [{ userId: user.id }, { userId: peer.id }] } },
    update: {},
    include,
  });
}

// ─── Tiempo real ─────────────────────────────────────────────────────────────

/** Manda un evento solo a quienes pueden ver la conversacion. */
export function publishChat(conv: Conv, event: string, data: unknown, exceptUserId?: string) {
  if (conv.kind === 'TEAM') return publishToTenant(conv.tenantId, event, data);
  const ids = conv.kind === 'SUPPORT' ? [conv.ownerId] : conv.members.map((m) => m.userId);
  for (const id of ids) if (id && id !== exceptUserId) publishToUser(id, event, data);
}

const isOnline = (tenantId: string, userId: string) => onlineUsers(tenantId).some((u) => u.id === userId);
const preview = (raw: string) => {
  const body = chatPlainText(raw);
  return body.length > 120 ? `${body.slice(0, 120)}…` : body;
};

export interface MessageInput {
  body: string;
  path: string | null;
  replyToId?: string | null;
  mentions?: string[];
  file?: { key: string; name: string; type: string; size: number } | null;
}

/** Quienes pueden ser mencionados en esta conversacion (solo ellos reciben el aviso). */
async function mentionable(conv: Conv, ids: string[], authorId: string): Promise<string[]> {
  const wanted = [...new Set(ids)].filter((id) => id !== authorId).slice(0, CHAT_MAX_MENTIONS);
  if (wanted.length === 0 || conv.kind === 'SUPPORT') return [];
  if (conv.kind === 'DIRECT') return wanted.filter((id) => conv.members.some((m) => m.userId === id));
  const valid = await prisma.user.findMany({ where: { id: { in: wanted }, tenantId: conv.tenantId, deletedAt: null, isActive: true }, select: { id: true } });
  return valid.map((u) => u.id);
}

/** Mensaje de alguien de la agencia. */
export async function postMessage(conv: Conv, user: ChatUser, input: MessageInput): Promise<ChatMessageDTO> {
  const { body, path } = input;
  // Respuesta: solo a un mensaje de esta misma conversacion
  const replyToId = input.replyToId
    ? (await prisma.chatMessage.findFirst({ where: { id: input.replyToId, conversationId: conv.id }, select: { id: true } }))?.id ?? null
    : null;
  // Archivo: solo los que se subieron a la carpeta de chat de esta agencia
  const file = input.file;
  if (file && (!file.key.startsWith(`tenants/${conv.tenantId}/chat/`) || file.key.includes('..') || !CHAT_FILE_TYPES[file.type])) {
    throw new ChatError(400, 'Archivo no válido');
  }
  if (!body && !file) throw new ChatError(400, 'Escribe un mensaje');
  const mentions = await mentionable(conv, input.mentions ?? [], user.id);

  const now = new Date();
  const [message] = await prisma.$transaction([
    prisma.chatMessage.create({
      data: {
        conversationId: conv.id,
        authorId: user.id,
        authorName: user.name,
        body,
        path,
        replyToId,
        mentions,
        ...(file && { fileKey: file.key, fileName: file.name.slice(0, 120), fileType: file.type, fileSize: file.size }),
      },
      include: MESSAGE_INCLUDE,
    }),
    // Escribir de nuevo reabre una duda resuelta
    prisma.chatConversation.update({ where: { id: conv.id }, data: { lastMessageAt: now, ...(conv.kind === 'SUPPORT' && { resolvedAt: null }) } }),
    prisma.chatMember.upsert({
      where: { conversationId_userId: { conversationId: conv.id, userId: user.id } },
      create: { conversationId: conv.id, userId: user.id, lastReadAt: now },
      update: { lastReadAt: now },
    }),
  ]);
  const dto = toMessageDTO(message);
  publishChat(conv, 'chat', { message: dto, kind: conv.kind });
  const text = preview(body) || `📎 ${file?.name ?? 'Archivo'}`;

  // @menciones: aviso en la campanita aunque esten conectados
  if (mentions.length) {
    await notifyUsers({ tenantId: conv.tenantId, actorName: user.name, userIds: mentions, type: 'UPDATE', title: `📣 ${user.name} te mencionó`, body: text, url: '/chat' });
  }
  // Directo: si la otra persona no esta conectada, le queda el aviso en la campanita
  if (conv.kind === 'DIRECT') {
    const peer = conv.members.find((m) => m.userId !== user.id)?.userId;
    if (peer && !mentions.includes(peer) && !isOnline(conv.tenantId, peer)) {
      await notifyUsers({ tenantId: conv.tenantId, actorName: user.name, userIds: [peer], type: 'UPDATE', title: `💬 ${user.name} te escribió`, body: text, url: '/chat' });
    }
  }
  if (conv.kind === 'SUPPORT') await alertSupportStaff(conv, user.name, text);
  return dto;
}

/** Aviso por correo a soporte NIIX (a lo mucho uno cada 30 min por conversacion). */
async function alertSupportStaff(conv: Conv, authorName: string, body: string) {
  try {
    const bucket = Math.floor(Date.now() / (30 * 60 * 1000));
    if (!(await claim(conv.tenantId, `chat-mail:${conv.id}:${bucket}`))) return;
    const tenant = await prisma.tenant.findUnique({ where: { id: conv.tenantId }, select: { name: true } });
    for (const to of platformAdminEmails()) {
      await sendBillingEmail({
        to,
        subject: `💬 ${tenant?.name ?? 'Una agencia'}: nueva duda en el chat`,
        heading: `${authorName} (${tenant?.name ?? 'agencia'}) escribió a soporte`,
        paragraphs: [preview(body), 'Contesta desde la bandeja de chats del panel.'],
        ctaLabel: 'Responder',
        ctaPath: `/admin/chats?c=${conv.id}`,
        tone: 'info',
      });
    }
  } catch (error) {
    console.error('Chat staff alert failed', error);
  }
}

/** Marca como leido hasta ahora y avisa a la otra persona (para el "Visto"). */
export async function markRead(conv: Conv, user: ChatUser) {
  const now = new Date();
  await prisma.chatMember.upsert({
    where: { conversationId_userId: { conversationId: conv.id, userId: user.id } },
    create: { conversationId: conv.id, userId: user.id, lastReadAt: now },
    update: { lastReadAt: now },
  });
  if (conv.kind === 'DIRECT') publishChat(conv, 'chat-read', { conversationId: conv.id, userId: user.id, at: now.toISOString() }, user.id);
}

export async function messagesOf(conversationId: string, before?: Date | null) {
  const rows = await prisma.chatMessage.findMany({
    where: { conversationId, ...(before && { createdAt: { lt: before } }) },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: MESSAGE_INCLUDE,
  });
  return { messages: rows.reverse().map(toMessageDTO), hasMore: rows.length === 50 };
}

/** Poner o quitar una reaccion; todos los de la conversacion la ven al instante. */
export async function toggleReaction(conv: Conv, userId: string, messageId: string, emoji: string) {
  if (!(CHAT_REACTIONS as readonly string[]).includes(emoji)) throw new ChatError(400, 'Reacción no válida');
  const msg = await prisma.chatMessage.findFirst({ where: { id: messageId, conversationId: conv.id }, select: { id: true } });
  if (!msg) throw new ChatError(404, 'Mensaje no encontrado');
  const key = { messageId_userId_emoji: { messageId, userId, emoji } };
  const had = await prisma.chatReaction.findUnique({ where: key, select: { emoji: true } });
  if (had) await prisma.chatReaction.delete({ where: key });
  else await prisma.chatReaction.create({ data: { messageId, userId, emoji } });
  const rows = await prisma.chatReaction.findMany({ where: { messageId }, select: { emoji: true, userId: true }, orderBy: { createdAt: 'asc' } });
  const reactions = groupReactions(rows);
  publishChat(conv, 'chat-react', { conversationId: conv.id, messageId, reactions });
  return reactions;
}

/** Archivo de un mensaje, si quien lo pide puede ver esa conversacion. */
export async function messageFile(messageId: string) {
  return prisma.chatMessage.findUnique({
    where: { id: messageId },
    select: { fileKey: true, fileName: true, fileType: true, conversation: { select: { id: true, tenantId: true, kind: true } } },
  });
}

// ─── Lista de conversaciones ─────────────────────────────────────────────────
// Pocas consultas fijas, sin importar cuantas conversaciones haya (no una por chat).

interface LastRow {
  conversationId: string;
  body: string;
  fileName: string | null;
  authorName: string;
  createdAt: Date;
}

/** Ultimo mensaje de cada conversacion (una sola consulta, usa el indice conversationId+createdAt). */
async function lastMessages(ids: string[]) {
  const map = new Map<string, { body: string; authorName: string; createdAt: string }>();
  if (ids.length === 0) return map;
  const rows = await prisma.$queryRaw<LastRow[]>(Prisma.sql`
    SELECT DISTINCT ON ("conversationId") "conversationId", "body", "fileName", "authorName", "createdAt"
    FROM "chat_messages"
    WHERE "conversationId" = ANY(${ids})
    ORDER BY "conversationId", "createdAt" DESC`);
  for (const r of rows) map.set(r.conversationId, { body: preview(r.body) || `📎 ${r.fileName ?? 'Archivo'}`, authorName: r.authorName, createdAt: r.createdAt.toISOString() });
  return map;
}

/** Sin leer por conversacion para una persona (lo que escribieron otros despues de su ultima lectura). */
async function unreadCounts(ids: string[], userId: string) {
  const map = new Map<string, number>();
  if (ids.length === 0) return map;
  const rows = await prisma.$queryRaw<{ conversationId: string; n: number }[]>(Prisma.sql`
    SELECT m."conversationId", COUNT(*)::int AS n
    FROM "chat_messages" m
    LEFT JOIN "chat_members" mb ON mb."conversationId" = m."conversationId" AND mb."userId" = ${userId}
    WHERE m."conversationId" = ANY(${ids})
      AND (m."authorId" IS NULL OR m."authorId" <> ${userId})
      AND (mb."lastReadAt" IS NULL OR m."createdAt" > mb."lastReadAt")
    GROUP BY m."conversationId"`);
  for (const r of rows) map.set(r.conversationId, r.n);
  return map;
}

/** Conversaciones que esta persona puede ver (soporte propio, equipo y sus directos). */
async function visibleConversations(user: ChatUser, teamEnabled: boolean) {
  return prisma.chatConversation.findMany({
    where: {
      tenantId: user.tenantId,
      OR: [
        { key: `support:${user.id}` },
        ...(teamEnabled ? [{ key: 'team' }, { kind: 'DIRECT', members: { some: { userId: user.id } } }] : []),
      ],
    },
    include: { members: true },
    orderBy: { lastMessageAt: 'desc' },
  });
}

export async function listConversations(user: ChatUser) {
  const [teamEnabled, tenant] = await Promise.all([
    teamChatEnabled(user.tenantId),
    prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { chatRetentionDays: true } }),
  ]);
  const [convs, users] = await Promise.all([
    visibleConversations(user, teamEnabled),
    teamEnabled
      ? prisma.user.findMany({
          where: { tenantId: user.tenantId, deletedAt: null, isActive: true, id: { not: user.id } },
          select: { id: true, name: true, email: true, avatar: true },
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
  ]);
  const ids = convs.map((c) => c.id);
  const [lasts, unread] = await Promise.all([lastMessages(ids), unreadCounts(ids, user.id)]);

  const people = users.map((u) => ({ id: u.id, name: u.name || u.email, avatar: u.avatar }));
  const byId = new Map(people.map((p) => [p.id, p]));
  const support = convs.find((c) => c.kind === 'SUPPORT');
  const team = convs.find((c) => c.kind === 'TEAM');

  const conversations: ChatConversationDTO[] = [
    {
      id: support?.id ?? null,
      kind: 'SUPPORT',
      peer: null,
      title: 'Soporte NIIX',
      lastMessage: support ? lasts.get(support.id) ?? null : null,
      unread: support ? unread.get(support.id) ?? 0 : 0,
      peerReadAt: support?.staffReadAt?.toISOString() ?? null,
    },
  ];
  if (teamEnabled) {
    conversations.push({
      id: team?.id ?? null,
      kind: 'TEAM',
      peer: null,
      title: 'Toda la agencia',
      lastMessage: team ? lasts.get(team.id) ?? null : null,
      unread: team ? unread.get(team.id) ?? 0 : 0,
      peerReadAt: null,
    });
    for (const d of convs.filter((c) => c.kind === 'DIRECT')) {
      const peerId = d.members.find((m) => m.userId !== user.id)?.userId;
      const peer = peerId ? byId.get(peerId) : undefined;
      const last = lasts.get(d.id);
      if (!peer || !last) continue; // ya no esta en el equipo, o sin mensajes
      conversations.push({
        id: d.id,
        kind: 'DIRECT',
        peer,
        title: peer.name,
        lastMessage: last,
        unread: unread.get(d.id) ?? 0,
        peerReadAt: d.members.find((m) => m.userId === peerId)?.lastReadAt?.toISOString() ?? null,
      });
    }
  }

  return {
    me: user.id,
    teamEnabled,
    retentionDays: tenant?.chatRetentionDays ?? DEFAULT_TEAM_RETENTION,
    conversations,
    people,
  };
}

/** Total sin leer (globito de la burbuja): 2 consultas ligeras. */
export async function unreadTotal(user: ChatUser): Promise<number> {
  const convs = await visibleConversations(user, await teamChatEnabled(user.tenantId));
  const unread = await unreadCounts(
    convs.map((c) => c.id),
    user.id
  );
  let total = 0;
  for (const n of unread.values()) total += n;
  return total;
}

// ─── Soporte NIIX (bandeja del panel) ────────────────────────────────────────

/** Sin leer por soporte en cada conversacion (una consulta). */
async function staffUnread(onlyOpen: boolean) {
  const rows = await prisma.$queryRaw<{ conversationId: string; n: number }[]>(Prisma.sql`
    SELECT m."conversationId", COUNT(*)::int AS n
    FROM "chat_messages" m
    JOIN "chat_conversations" c ON c."id" = m."conversationId"
    WHERE c."kind" = 'SUPPORT'
      AND m."fromSupport" = false
      AND (c."staffReadAt" IS NULL OR m."createdAt" > c."staffReadAt")
      ${onlyOpen ? Prisma.sql`AND c."resolvedAt" IS NULL` : Prisma.empty}
    GROUP BY m."conversationId"`);
  return new Map(rows.map((r) => [r.conversationId, r.n]));
}

export async function supportInbox() {
  const convs = await prisma.chatConversation.findMany({
    where: { kind: 'SUPPORT', messages: { some: {} } },
    orderBy: { lastMessageAt: 'desc' },
    take: 300,
    include: { tenant: { select: { id: true, name: true } } },
  });
  const ids = convs.map((c) => c.id);
  const [owners, lasts, unread] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: convs.map((c) => c.ownerId).filter((x): x is string => !!x) } },
      select: { id: true, name: true, email: true, phone: true, avatar: true },
    }),
    lastMessages(ids),
    staffUnread(false),
  ]);
  const byId = new Map(owners.map((o) => [o.id, o]));
  return convs.map((c) => {
    const owner = c.ownerId ? byId.get(c.ownerId) : undefined;
    return {
      id: c.id,
      tenant: c.tenant,
      person: { name: owner?.name || owner?.email || 'Alguien', email: owner?.email ?? null, phone: owner?.phone ?? null, avatar: owner?.avatar ?? null },
      lastMessage: lasts.get(c.id) ?? null,
      lastMessageAt: c.lastMessageAt.toISOString(),
      resolved: !!c.resolvedAt,
      unread: unread.get(c.id) ?? 0,
    };
  });
}

export async function supportConversation(id: string) {
  const conv = await prisma.chatConversation.findFirst({ where: { id, kind: 'SUPPORT' }, include: { members: true } });
  if (!conv) throw new ChatError(404, 'Conversación no encontrada');
  return conv;
}

/** Soporte NIIX leyo la conversacion: el cliente ve "Visto". */
export async function staffRead(conv: Conv) {
  const now = new Date();
  await prisma.chatConversation.update({ where: { id: conv.id }, data: { staffReadAt: now } });
  publishChat(conv, 'chat-read', { conversationId: conv.id, userId: 'support', at: now.toISOString() });
}

/** Respuesta de soporte NIIX. */
export async function staffReply(conv: Conv, staffName: string, body: string): Promise<ChatMessageDTO> {
  const first = staffName.split(' ')[0];
  const now = new Date();
  const [message] = await prisma.$transaction([
    prisma.chatMessage.create({
      data: { conversationId: conv.id, authorId: null, authorName: first ? `Soporte NIIX · ${first}` : 'Soporte NIIX', fromSupport: true, body },
      include: MESSAGE_INCLUDE,
    }),
    prisma.chatConversation.update({ where: { id: conv.id }, data: { lastMessageAt: now, staffReadAt: now } }),
  ]);
  const dto = toMessageDTO(message);
  publishChat(conv, 'chat', { message: dto, kind: conv.kind });
  if (conv.ownerId && !isOnline(conv.tenantId, conv.ownerId)) {
    await notifyUsers({ tenantId: conv.tenantId, actorName: 'Soporte NIIX', userIds: [conv.ownerId], type: 'UPDATE', title: '💬 Soporte NIIX te respondió', body: preview(body), url: '/chat' });
  }
  return dto;
}

/** Contador para el menu del panel. */
/** Contador para el menu del panel (una consulta). */
export async function supportUnreadCount(): Promise<number> {
  let total = 0;
  for (const n of (await staffUnread(true)).values()) total += n;
  return total;
}


// ─── Limpieza (programador, cada hora) ───────────────────────────────────────

/** Borra de R2 los archivos de los mensajes que se van a eliminar. */
async function deleteFilesOf(where: Prisma.ChatMessageWhereInput) {
  const rows = await prisma.chatMessage.findMany({ where: { ...where, fileKey: { not: null } }, select: { fileKey: true }, take: 2000 });
  for (const r of rows) await deleteFile(r.fileKey!).catch(() => undefined);
}

export async function runChatRetention(now = new Date()): Promise<void> {
  // Soporte: la conversacion completa a los 7 dias sin mensajes
  const supportOld = { kind: 'SUPPORT', lastMessageAt: { lt: new Date(now.getTime() - SUPPORT_RETENTION_DAYS * DAY) } };
  await deleteFilesOf({ conversation: supportOld });
  await prisma.chatConversation.deleteMany({ where: supportOld });
  // Equipo: los mensajes mas viejos que lo que eligio cada agencia
  const tenants = await prisma.tenant.findMany({
    where: { chatConversations: { some: { kind: { in: ['TEAM', 'DIRECT'] } } } },
    select: { id: true, chatRetentionDays: true },
  });
  for (const t of tenants) {
    const cutoff = new Date(now.getTime() - t.chatRetentionDays * DAY);
    const old: Prisma.ChatMessageWhereInput = { createdAt: { lt: cutoff }, conversation: { tenantId: t.id, kind: { in: ['TEAM', 'DIRECT'] } } };
    await deleteFilesOf(old);
    await prisma.chatMessage.deleteMany({ where: old });
  }
}

export type { ChatKind };
