import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { Prisma, type ChatConversation, type ChatMember, type ChatMessage } from '@prisma/client';
import { authOptions } from './auth-options';
import { prisma } from './prisma';
import { publishToStaff, publishToTenant, publishToUser } from './realtime';
import { BOT_NAME, HUMAN_TOPIC, SUPPORT_TOPICS, isUnsureReply, supportBotReply } from './support-bot';
import { AiError } from './ai';
import { askPiloHelp, helpAvailable, type HelpTurn } from './pilo-help';
import { notifyUsers } from './activity';
import { tenantHasPlanItem } from './tenant-plan';
import { platformAdminEmails } from './platform-core';
import { claim } from './billing-notify';
import { sendBillingEmail } from './emails/billing-email';
import { deleteFile } from './s3';
import {
  CHAT_FILE_TYPES,
  CHAT_MAX_MENTIONS,
  CHAT_MAX_PINS,
  canChangeMessage,
  CHAT_REACTIONS,
  DEFAULT_TEAM_RETENTION,
  SUPPORT_RETENTION_DAYS,
  chatPlainText,
  chatPreviewText,
  fileLabel,
  directKey,
  maskCardNumbers,
  supportOpenNow,
  type ChatConversationDTO,
  type ChatKind,
  type ChatMessageDTO,
  type ChatPinDTO,
  type ChatReminderDTO,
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
  replyTo: { select: { id: true, authorName: true, body: true, fileName: true, deletedAt: true } },
  reactions: { select: { emoji: true, userId: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.ChatMessageInclude;

type FullMessage = ChatMessage & {
  replyTo: { id: string; authorName: string; body: string; fileName: string | null; deletedAt: Date | null } | null;
  reactions: { emoji: string; userId: string }[];
};

function groupReactions(rows: { emoji: string; userId: string }[]) {
  const map = new Map<string, string[]>();
  for (const r of rows) map.set(r.emoji, [...(map.get(r.emoji) ?? []), r.userId]);
  return [...map.entries()].map(([emoji, userIds]) => ({ emoji, userIds }));
}

export const toMessageDTO = (m: FullMessage): ChatMessageDTO => {
  const deleted = !!m.deletedAt;
  const quoted = m.replyTo
    ? {
        id: m.replyTo.id,
        authorName: m.replyTo.authorName,
        body: m.replyTo.deletedAt ? '🚫 Mensaje eliminado' : preview(m.replyTo.body) || fileLabel(m.replyTo.fileName),
      }
    : null;
  return {
    id: m.id,
    conversationId: m.conversationId,
    authorId: m.authorId,
    authorName: m.authorName,
    fromSupport: m.fromSupport,
    body: deleted ? '' : m.body,
    path: m.path,
    createdAt: m.createdAt.toISOString(),
    replyTo: deleted ? null : quoted,
    mentions: deleted ? [] : m.mentions,
    file: !deleted && m.fileKey && m.fileName && m.fileType ? { name: m.fileName, type: m.fileType, size: m.fileSize ?? 0, url: `/api/chat/file/${m.id}` } : null,
    reactions: deleted ? [] : groupReactions(m.reactions),
    editedAt: m.editedAt?.toISOString() ?? null,
    deleted,
    pinnedAt: m.pinnedAt?.toISOString() ?? null,
  };
};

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

// ─── Avisos al celular (push) ────────────────────────────────────────────────
// Llegan aunque NIIX este cerrado. No se mandan a quien esta viendo esa misma
// conversacion, y varios mensajes seguidos se juntan en un solo aviso.

const memo = globalThis as unknown as {
  __chatViewing?: Map<string, { convId: string; at: number }>;
  __chatPush?: Map<string, { last: number; text: string; title: string; timer?: ReturnType<typeof setTimeout> }>;
};
const viewing = (memo.__chatViewing ??= new Map());
const pushState = (memo.__chatPush ??= new Map());
const VIEW_TTL = 45_000; // la pantalla avisa cada 25 s que sigue viendo
const PUSH_GAP = 20_000; // a lo mucho un aviso cada 20 s por conversacion

/** La pantalla avisa que conversacion tiene abierta (y visible) esta persona. */
export function setViewing(userId: string, convId: string | null) {
  if (convId) viewing.set(userId, { convId, at: Date.now() });
  else viewing.delete(userId);
}
const isViewing = (userId: string, convId: string) => {
  const v = viewing.get(userId);
  return !!v && v.convId === convId && Date.now() - v.at < VIEW_TTL;
};

/** Aviso al celular de un mensaje del chat (no va a la campanita). */
function chatPush(conv: Conv, userIds: string[], title: string, text: string) {
  for (const userId of userIds) {
    if (isViewing(userId, conv.id)) continue;
    const key = `${userId}:${conv.id}`;
    const now = Date.now();
    const st = pushState.get(key) ?? { last: 0, text, title };
    st.text = text;
    st.title = title;
    pushState.set(key, st);
    const send = async () => {
      st.last = Date.now();
      st.timer = undefined;
      if (isViewing(userId, conv.id)) return;
      // Cuantos lleva sin leer (si ya los leyo, no se avisa)
      const n = (await unreadCounts([conv.id], userId)).get(conv.id) ?? 0;
      if (n === 0) return;
      const { sendPushToUser } = await import('./push');
      await sendPushToUser(userId, {
        title: st.title,
        body: n > 1 ? `${n} mensajes nuevos · ${st.text}` : st.text,
        url: `/chat?c=${conv.id}`,
        tag: `chat-${conv.id}`,
      }, 'chat');
    };
    if (now - st.last > PUSH_GAP) void send().catch((error) => console.error('Chat push failed', error));
    else if (!st.timer) st.timer = setTimeout(() => void send().catch((error) => console.error('Chat push failed', error)), PUSH_GAP - (now - st.last));
  }
}

const preview = (raw: string) => {
  const body = chatPreviewText(raw);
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
  const { path } = input;
  // Una tarjeta nunca se guarda completa (aunque la pantalla ya avisa antes)
  const body = maskCardNumbers(input.body);
  // Respuesta: solo a un mensaje de esta misma conversacion
  const replyToId = input.replyToId
    ? (await prisma.chatMessage.findFirst({ where: { id: input.replyToId, conversationId: conv.id }, select: { id: true } }))?.id ?? null
    : null;
  // Archivo: solo los que se subieron a la carpeta de chat de esta agencia
  const file = input.file;
  const ownDir = file && (file.key.startsWith(`tenants/${conv.tenantId}/chat/`) || file.key.startsWith(`tenants/${conv.tenantId}/chat-private/`));
  if (file && (!ownDir || file.key.includes('..') || !CHAT_FILE_TYPES[file.type])) {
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
  const text = preview(body) || fileLabel(file?.name);

  // Avisos al celular: @menciones siempre; directos salvo silenciados;
  // "Toda la agencia" solo a quien pidio todos los mensajes
  if (mentions.length) chatPush(conv, mentions, `📣 ${user.name} te mencionó`, text);
  if (conv.kind === 'DIRECT') {
    const peerMember = conv.members.find((m) => m.userId !== user.id);
    if (peerMember && !peerMember.muted && !mentions.includes(peerMember.userId)) chatPush(conv, [peerMember.userId], user.name, text);
  }
  if (conv.kind === 'TEAM') {
    const wanted = conv.members.filter((m) => m.pushAll && !m.muted && m.userId !== user.id && !mentions.includes(m.userId)).map((m) => m.userId);
    if (wanted.length) chatPush(conv, wanted, `${user.name} · Toda la agencia`, text);
  }
  if (conv.kind === 'SUPPORT') {
    if (conv.handoffAt && (await humanSessionEnded(conv))) {
      // La sesion con el asesor termino por inactividad: vuelve a contestar Pilo
      await prisma.chatConversation.update({ where: { id: conv.id }, data: { handoffAt: null } });
      scheduleBotReply({ ...conv, handoffAt: null }, user, body, !!file, true);
    } else if (conv.handoffAt) {
      // Ya la atiende una persona: aviso en vivo al panel y por correo
      publishToStaff('support-message', { conversationId: conv.id, handoff: true });
      await alertSupportStaff(conv, user.name, text);
    } else {
      scheduleBotReply(conv, user, body, !!file);
    }
  }
  return dto;
}

/** Sin mensajes por este tiempo (despues de que contesto un asesor), Pilo retoma la conversacion. */
const HUMAN_SESSION_IDLE_MS = 2 * 60 * 60 * 1000;

/**
 * ¿Termino la sesion con el asesor? Solo si una persona de soporte ya contesto
 * y despues nadie escribio en 2 horas. Si aun no contesta nadie (p. ej. fuera
 * de horario), sigue esperando a una persona: Pilo no le "gana" la duda.
 */
async function humanSessionEnded(conv: Conv): Promise<boolean> {
  if (!conv.handoffAt) return false;
  // conv.lastMessageAt = ultima actividad antes de este mensaje
  if (Date.now() - conv.lastMessageAt.getTime() < HUMAN_SESSION_IDLE_MS) return false;
  const humanReply = await prisma.chatMessage.findFirst({
    where: { conversationId: conv.id, fromSupport: true, authorName: { not: BOT_NAME }, createdAt: { gte: conv.handoffAt } },
    select: { id: true },
  });
  return !!humanReply;
}

/** Pilo contesta (con un instante de "escribiendo…" para que se sienta natural). */
function scheduleBotReply(conv: Conv, user: ChatUser, body: string, hasFile: boolean, welcomeBack = false) {
  publishChat(conv, 'chat-typing', { conversationId: conv.id, userId: 'pilo', name: 'Pilo' });
  setTimeout(() => void botReply(conv, user, body, hasFile, welcomeBack).catch((error) => console.error('Support bot failed', error)), 900);
}

async function botReply(conv: Conv, user: ChatUser, body: string, hasFile: boolean, welcomeBack = false) {
  const [fresh, count, lastBot] = await Promise.all([
    prisma.chatConversation.findUnique({ where: { id: conv.id }, select: { handoffAt: true } }),
    prisma.chatMessage.count({ where: { conversationId: conv.id } }),
    prisma.chatMessage.findFirst({ where: { conversationId: conv.id, fromSupport: true }, orderBy: { createdAt: 'desc' }, select: { body: true } }),
  ]);
  if (!fresh || fresh.handoffAt) return; // mientras tanto ya la tomo una persona
  const plain = chatPlainText(body);
  const botInput = {
    text: plain,
    hasFile,
    firstName: user.name.split(' ')[0] ?? '',
    first: count <= 1,
    lastWasUnsure: !!lastBot && isUnsureReply(lastBot.body),
    open: supportOpenNow(),
  };
  let reply = supportBotReply(botInput);
  // Pregunta libre (no un boton de tema, no "asesor", no solo archivo): contesta Pilo Ayuda con IA.
  // La paga la plataforma; si no hay IA o se acabo su limite del dia, se queda la respuesta de arriba.
  const isTopicButton = SUPPORT_TOPICS.some((t) => t.label.toLowerCase() === plain.trim().toLowerCase());
  if (!reply.handoff && plain.trim() && !isTopicButton && helpAvailable()) {
    try {
      const recent = await prisma.chatMessage.findMany({
        where: { conversationId: conv.id },
        orderBy: { createdAt: 'desc' },
        take: 9,
        select: { body: true, fromSupport: true },
      });
      // El mas nuevo es la pregunta actual: va aparte
      const history: HelpTurn[] = recent
        .slice(1)
        .reverse()
        .map((m) => ({ role: m.fromSupport ? ('assistant' as const) : ('user' as const), text: chatPlainText(m.body) }));
      const answer = await askPiloHelp({ tenantId: conv.tenantId, userId: user.id, question: plain, history });
      const hello = botInput.first ? `¡Hola${botInput.firstName ? ` ${botInput.firstName}` : ''}! Soy Pilo 👋\n\n` : '';
      reply = answer.handoff
        ? { handoff: true, text: `${hello}${answer.text}\n\n${supportBotReply({ ...botInput, first: false, text: HUMAN_TOPIC }).text}` }
        : { handoff: false, text: `${hello}${answer.text}\n\n¿Te sirvió? Si no, toca **${HUMAN_TOPIC}**.` };
    } catch (error) {
      if (!(error instanceof AiError)) console.error('Pilo Ayuda failed', error);
    }
  }
  const now = new Date();
  const [message] = await prisma.$transaction([
    prisma.chatMessage.create({
      data: {
        conversationId: conv.id,
        authorId: null,
        authorName: BOT_NAME,
        fromSupport: true,
        // Regreso tras la sesion con un asesor: se presenta de nuevo
        body: welcomeBack && !reply.handoff
          ? `Hola de nuevo 👋, soy Pilo. Si necesitas otra vez a una persona, toca **Hablar con un asesor**.

${reply.text}`
          : reply.text,
      },
      include: MESSAGE_INCLUDE,
    }),
    prisma.chatConversation.update({ where: { id: conv.id }, data: { lastMessageAt: now, ...(reply.handoff && { handoffAt: now }) } }),
  ]);
  publishChat(conv, 'chat', { message: toMessageDTO(message), kind: conv.kind, handoff: reply.handoff });
  // El panel se entera siempre; solo suena cuando pidieron asesor
  publishToStaff('support-message', { conversationId: conv.id, handoff: reply.handoff });
  if (reply.handoff) {
    await alertSupportStaff(conv, user.name, `${preview(body) || '📎 Archivo'} · pidió un asesor`);
  }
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
  // Directos: palomitas azules. Grupo: "Visto por…" (cada quien sabe hasta donde leyo cada persona)
  if (conv.kind === 'DIRECT' || conv.kind === 'TEAM') publishChat(conv, 'chat-read', { conversationId: conv.id, userId: user.id, at: now.toISOString() }, user.id);
}

/** Mensajes por tanda: al abrir solo los mas nuevos; los anteriores al subir. */
const PAGE = 30;

export async function messagesOf(conversationId: string, before?: Date | null) {
  const rows = await prisma.chatMessage.findMany({
    where: { conversationId, ...(before && { createdAt: { lt: before } }) },
    orderBy: { createdAt: 'desc' },
    take: PAGE,
    include: MESSAGE_INCLUDE,
  });
  return { messages: rows.reverse().map(toMessageDTO), hasMore: rows.length === PAGE };
}

/** Mensajes que contienen el texto (sin distinguir mayusculas), los mas recientes primero. */
export async function searchMessages(conversationId: string, q: string) {
  const rows = await prisma.chatMessage.findMany({
    where: {
      conversationId,
      deletedAt: null,
      OR: [{ body: { contains: q, mode: 'insensitive' } }, { fileName: { contains: q, mode: 'insensitive' } }],
    },
    orderBy: { createdAt: 'desc' },
    take: 30,
    select: { id: true, authorId: true, authorName: true, fromSupport: true, body: true, fileName: true, createdAt: true },
  });
  return rows.map((r) => ({
    id: r.id,
    authorId: r.authorId,
    authorName: r.authorName,
    fromSupport: r.fromSupport,
    text: preview(r.body) || fileLabel(r.fileName),
    createdAt: r.createdAt.toISOString(),
  }));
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
  deletedAt: Date | null;
}

/** Ultimo mensaje de cada conversacion (una sola consulta, usa el indice conversationId+createdAt). */
async function lastMessages(ids: string[]) {
  const map = new Map<string, { body: string; authorName: string; createdAt: string }>();
  if (ids.length === 0) return map;
  const rows = await prisma.$queryRaw<LastRow[]>(Prisma.sql`
    SELECT DISTINCT ON ("conversationId") "conversationId", "body", "fileName", "authorName", "createdAt", "deletedAt"
    FROM "chat_messages"
    WHERE "conversationId" = ANY(${ids})
    ORDER BY "conversationId", "createdAt" DESC`);
  for (const r of rows) {
    const body = r.deletedAt ? '🚫 Mensaje eliminado' : preview(r.body) || fileLabel(r.fileName);
    map.set(r.conversationId, { body, authorName: r.authorName, createdAt: r.createdAt.toISOString() });
  }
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
      AND m."deletedAt" IS NULL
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

const isMuted = (conv: Conv, userId: string) => !!conv.members.find((m) => m.userId === userId)?.muted;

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
      muted: false,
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
      muted: !!team && isMuted(team, user.id),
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
        muted: isMuted(d, user.id),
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

/** Total sin leer (globito de la burbuja; las silenciadas no cuentan): 2 consultas ligeras. */
export async function unreadTotal(user: ChatUser): Promise<{ unread: number; muted: string[] }> {
  const convs = await visibleConversations(user, await teamChatEnabled(user.tenantId));
  const muted = convs.filter((c) => isMuted(c, user.id)).map((c) => c.id);
  const unread = await unreadCounts(
    convs.filter((c) => !muted.includes(c.id)).map((c) => c.id),
    user.id
  );
  let total = 0;
  for (const n of unread.values()) total += n;
  return { unread: total, muted };
}

// ─── Soporte NIIX (bandeja del panel) ────────────────────────────────────────

/** Sin leer por soporte en cada conversacion (una consulta). */
async function staffUnread(onlyOpen: boolean) {
  const rows = await prisma.$queryRaw<{ conversationId: string; n: number }[]>(Prisma.sql`
    SELECT m."conversationId", COUNT(*)::int AS n
    FROM "chat_messages" m
    JOIN "chat_conversations" c ON c."id" = m."conversationId"
    WHERE c."kind" = 'SUPPORT'
      AND c."handoffAt" IS NOT NULL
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
      handoff: !!c.handoffAt,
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
  publishToStaff('support-read', { conversationId: conv.id });
}

/** Respuesta de soporte NIIX. */
export async function staffReply(conv: Conv, staffName: string, body: string): Promise<ChatMessageDTO> {
  const first = staffName.split(' ')[0];
  const now = new Date();
  const [message] = await prisma.$transaction([
    prisma.chatMessage.create({
      data: { conversationId: conv.id, authorId: null, authorName: first ? `Soporte NIIX · ${first}` : 'Soporte NIIX', fromSupport: true, body: maskCardNumbers(body) },
      include: MESSAGE_INCLUDE,
    }),
    prisma.chatConversation.update({ where: { id: conv.id }, data: { lastMessageAt: now, staffReadAt: now, ...(!conv.handoffAt && { handoffAt: now }) } }),
  ]);
  const dto = toMessageDTO(message);
  publishChat(conv, 'chat', { message: dto, kind: conv.kind, handoff: true });
  if (conv.ownerId) chatPush(conv, [conv.ownerId], '🎧 Soporte NIIX', preview(body));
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
    const old: Prisma.ChatMessageWhereInput = { createdAt: { lt: cutoff }, pinnedAt: null, conversation: { tenantId: t.id, kind: { in: ['TEAM', 'DIRECT'] } } };
    await deleteFilesOf(old);
    await prisma.chatMessage.deleteMany({ where: old });
  }
  // Recordatorios: los hechos a los 30 dias; los pendientes ya avisados a los 90
  await prisma.chatReminder.deleteMany({
    where: { OR: [{ doneAt: { lt: new Date(now.getTime() - 30 * DAY) } }, { notifiedAt: { lt: new Date(now.getTime() - 90 * DAY) } }] },
  });
}

// ─── Editar, eliminar, fijar y silenciar ─────────────────────────────────────

/** Mensaje propio que todavia se puede cambiar (15 min). */
async function ownChangeable(conv: Conv, user: ChatUser, messageId: string) {
  const msg = await prisma.chatMessage.findFirst({ where: { id: messageId, conversationId: conv.id, authorId: user.id, fromSupport: false, deletedAt: null } });
  if (!msg) throw new ChatError(404, 'Mensaje no encontrado');
  if (!canChangeMessage(msg.createdAt)) throw new ChatError(403, 'Solo puedes cambiar un mensaje en los primeros 15 minutos');
  return msg;
}

export async function editMessage(conv: Conv, user: ChatUser, messageId: string, body: string): Promise<ChatMessageDTO> {
  const msg = await ownChangeable(conv, user, messageId);
  if (!body && !msg.fileKey) throw new ChatError(400, 'Escribe un mensaje');
  const updated = await prisma.chatMessage.update({ where: { id: msg.id }, data: { body: maskCardNumbers(body), editedAt: new Date() }, include: MESSAGE_INCLUDE });
  const dto = toMessageDTO(updated);
  publishChat(conv, 'chat-update', { message: dto });
  return dto;
}

export async function deleteMessage(conv: Conv, user: ChatUser, messageId: string): Promise<ChatMessageDTO> {
  const msg = await ownChangeable(conv, user, messageId);
  if (msg.fileKey) await deleteFile(msg.fileKey).catch(() => undefined);
  const [, updated] = await prisma.$transaction([
    prisma.chatReaction.deleteMany({ where: { messageId: msg.id } }),
    prisma.chatMessage.update({
      where: { id: msg.id },
      data: { body: '', mentions: [], fileKey: null, fileName: null, fileType: null, fileSize: null, deletedAt: new Date(), pinnedAt: null, pinnedBy: null },
      include: MESSAGE_INCLUDE,
    }),
  ]);
  const dto = toMessageDTO(updated);
  publishChat(conv, 'chat-update', { message: dto });
  if (msg.pinnedAt) publishChat(conv, 'chat-pin', { conversationId: conv.id, pins: await pinsOf(conv.id) });
  return dto;
}

/** Fijados de una conversacion (el mas reciente primero). */
export async function pinsOf(conversationId: string): Promise<ChatPinDTO[]> {
  const rows = await prisma.chatMessage.findMany({
    where: { conversationId, pinnedAt: { not: null }, deletedAt: null },
    orderBy: { pinnedAt: 'desc' },
    take: CHAT_MAX_PINS,
    select: { id: true, authorName: true, body: true, fileName: true, pinnedBy: true, pinnedAt: true },
  });
  return rows.map((r) => ({
    id: r.id,
    authorName: r.authorName,
    text: preview(r.body) || fileLabel(r.fileName),
    pinnedBy: r.pinnedBy,
    pinnedAt: r.pinnedAt!.toISOString(),
  }));
}

export async function setPinned(conv: Conv, user: ChatUser, messageId: string, pinned: boolean): Promise<ChatPinDTO[]> {
  if (conv.kind === 'SUPPORT') throw new ChatError(400, 'En soporte no se fijan mensajes');
  const msg = await prisma.chatMessage.findFirst({ where: { id: messageId, conversationId: conv.id, deletedAt: null }, select: { id: true } });
  if (!msg) throw new ChatError(404, 'Mensaje no encontrado');
  if (pinned) {
    // Maximo 3: al fijar otro se quita el mas viejo
    const current = await prisma.chatMessage.findMany({
      where: { conversationId: conv.id, pinnedAt: { not: null }, id: { not: msg.id } },
      orderBy: { pinnedAt: 'desc' },
      select: { id: true },
    });
    const extra = current.slice(CHAT_MAX_PINS - 1).map((m) => m.id);
    if (extra.length) await prisma.chatMessage.updateMany({ where: { id: { in: extra } }, data: { pinnedAt: null, pinnedBy: null } });
  }
  await prisma.chatMessage.update({ where: { id: msg.id }, data: pinned ? { pinnedAt: new Date(), pinnedBy: user.name } : { pinnedAt: null, pinnedBy: null } });
  const pins = await pinsOf(conv.id);
  publishChat(conv, 'chat-pin', { conversationId: conv.id, pins });
  return pins;
}

/** Avisos de esta conversacion para esta persona: silenciar o (grupo) todos al celular. */
export async function setNotify(conv: Conv, user: ChatUser, prefs: { muted: boolean; pushAll: boolean }) {
  if (conv.kind === 'SUPPORT') throw new ChatError(400, 'Soporte no se puede silenciar');
  const data = { muted: prefs.muted, pushAll: conv.kind === 'TEAM' && !prefs.muted && prefs.pushAll };
  await prisma.chatMember.upsert({
    where: { conversationId_userId: { conversationId: conv.id, userId: user.id } },
    create: { conversationId: conv.id, userId: user.id, ...data },
    update: data,
  });
  return data;
}

// ─── Recordatorios desde un mensaje ──────────────────────────────────────────

const whenLabel = (d: Date) =>
  new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Mexico_City' }).format(d);

/** A quien se le puede asignar en esta conversacion. */
async function canAssign(conv: Conv, user: ChatUser, assigneeId: string) {
  if (assigneeId === user.id) return true;
  if (conv.kind === 'SUPPORT') return false;
  if (conv.kind === 'DIRECT') return conv.members.some((m) => m.userId === assigneeId);
  return !!(await prisma.user.findFirst({ where: { id: assigneeId, tenantId: conv.tenantId, deletedAt: null, isActive: true }, select: { id: true } }));
}

export async function createReminder(
  conv: Conv,
  user: ChatUser,
  input: { messageId: string | null; assigneeId: string; text: string; dueAt: Date }
): Promise<ChatReminderDTO> {
  if (!(await canAssign(conv, user, input.assigneeId))) throw new ChatError(400, 'Esa persona no está en esta conversación');
  const now = Date.now();
  if (input.dueAt.getTime() < now - 60_000 || input.dueAt.getTime() > now + 366 * DAY) throw new ChatError(400, 'Elige una fecha de hoy en adelante');
  const messageId = input.messageId
    ? (await prisma.chatMessage.findFirst({ where: { id: input.messageId, conversationId: conv.id }, select: { id: true } }))?.id ?? null
    : null;
  const r = await prisma.chatReminder.create({
    data: {
      tenantId: conv.tenantId,
      conversationId: conv.id,
      messageId,
      createdById: user.id,
      createdByName: user.name,
      assigneeId: input.assigneeId,
      text: input.text,
      dueAt: input.dueAt,
    },
  });
  const assignee = await prisma.user.findUnique({ where: { id: input.assigneeId }, select: { id: true, name: true, email: true } });
  if (input.assigneeId !== user.id) {
    await notifyUsers({
      tenantId: conv.tenantId,
      actorName: user.name,
      userIds: [input.assigneeId],
      type: 'UPDATE',
      title: `⏰ ${user.name} te dejó un recordatorio`,
      body: `${input.text} · ${whenLabel(input.dueAt)}`,
      url: '/chat?recordatorios=1',
    });
  }
  publishToUser(input.assigneeId, 'chat-reminder', { id: r.id });
  return reminderDTO(r, assignee ? { id: assignee.id, name: assignee.name || assignee.email } : { id: input.assigneeId, name: 'Alguien' });
}

type ReminderRow = Prisma.ChatReminderGetPayload<object>;
const reminderDTO = (r: ReminderRow, assignee: { id: string; name: string }): ChatReminderDTO => ({
  id: r.id,
  text: r.text,
  dueAt: r.dueAt.toISOString(),
  done: !!r.doneAt,
  notified: !!r.notifiedAt,
  assignee,
  createdById: r.createdById,
  createdByName: r.createdByName,
  conversationId: r.conversationId,
  messageId: r.messageId,
});

/** Pendientes de esta persona: los suyos y los que dejo a otros. */
export async function listReminders(user: ChatUser): Promise<ChatReminderDTO[]> {
  const rows = await prisma.chatReminder.findMany({
    where: { tenantId: user.tenantId, doneAt: null, OR: [{ assigneeId: user.id }, { createdById: user.id }] },
    orderBy: { dueAt: 'asc' },
    take: 50,
  });
  const people = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.assigneeId))] } }, select: { id: true, name: true, email: true } });
  const byId = new Map(people.map((p) => [p.id, { id: p.id, name: p.name || p.email }]));
  return rows.map((r) => reminderDTO(r, byId.get(r.assigneeId) ?? { id: r.assigneeId, name: 'Alguien' }));
}

export async function setReminderDone(user: ChatUser, id: string, done: boolean) {
  const r = await prisma.chatReminder.findFirst({ where: { id, tenantId: user.tenantId, OR: [{ assigneeId: user.id }, { createdById: user.id }] } });
  if (!r) throw new ChatError(404, 'Recordatorio no encontrado');
  await prisma.chatReminder.update({ where: { id: r.id }, data: { doneAt: done ? new Date() : null } });
  // Quien lo encargo se entera cuando se termina
  if (done && r.assigneeId === user.id && r.createdById !== user.id) {
    await notifyUsers({ tenantId: r.tenantId, actorName: user.name, userIds: [r.createdById], type: 'UPDATE', title: `✅ ${user.name} terminó un recordatorio`, body: r.text, url: '/chat?recordatorios=1' });
  }
}

/** Avisa los recordatorios que ya llegaron a su hora (corre cada minuto; no repite). */
export async function runChatReminders(now = new Date()): Promise<void> {
  const due = await prisma.chatReminder.findMany({ where: { notifiedAt: null, doneAt: null, dueAt: { lte: now } }, orderBy: { dueAt: 'asc' }, take: 200 });
  for (const r of due) {
    const { count } = await prisma.chatReminder.updateMany({ where: { id: r.id, notifiedAt: null }, data: { notifiedAt: now } });
    if (!count) continue; // otro proceso ya lo aviso
    await notifyUsers({
      tenantId: r.tenantId,
      actorName: r.createdByName,
      userIds: [r.assigneeId],
      type: 'UPDATE',
      title: r.createdById === r.assigneeId ? '⏰ Recordatorio' : `⏰ Recordatorio de ${r.createdByName}`,
      body: r.text,
      url: '/chat?recordatorios=1',
    });
    publishToUser(r.assigneeId, 'chat-reminder', { id: r.id });
  }
}

export type { ChatKind };
