import crypto from 'crypto';
import { waRecipient } from './inbox-shared';

// Cliente minimo de la Graph API de Meta (WhatsApp Cloud API, Messenger e Instagram).
// Solo servidor: usa tokens descifrados que nunca salen hacia el navegador.

const GRAPH = 'https://graph.facebook.com';
export const graphVersion = () => process.env.META_GRAPH_VERSION || 'v23.0';

export class MetaError extends Error {
  constructor(message: string, readonly code?: number, readonly status?: number) {
    super(message);
    this.name = 'MetaError';
  }
}

/** Mensaje entendible a partir del error de Meta (sin exponer tokens). */
function metaMessage(body: unknown, status: number): MetaError {
  const err = (body as { error?: { message?: string; code?: number; error_user_msg?: string } } | null)?.error;
  const code = err?.code;
  if (code === 190) return new MetaError('El token de Meta caducó o es inválido. Vuelve a conectar el canal.', code, status);
  if (code === 131047 || code === 10) return new MetaError('Pasaron más de 24 h desde el último mensaje del cliente: solo se puede enviar una plantilla aprobada.', code, status);
  if (code === 132001) return new MetaError('La plantilla no existe o no está aprobada en Meta (revisa el nombre y el idioma).', code, status);
  if (code === 131026) return new MetaError('Ese número no tiene WhatsApp o no puede recibir el mensaje.', code, status);
  return new MetaError(err?.error_user_msg || err?.message || `Meta respondió ${status}`, code, status);
}

async function graph<T>(path: string, token: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${GRAPH}/${graphVersion()}/${path}`, {
    method: init?.method ?? 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw metaMessage(data, res.status);
  return data as T;
}

// ─── Firma del webhook ──────────────────────────────────────────────────────

/**
 * Valida X-Hub-Signature-256 (HMAC-SHA256 del cuerpo crudo con el App Secret).
 * META_APP_SECRET acepta varias claves separadas por coma (p. ej. una app para
 * WhatsApp y otra para Facebook/Instagram): basta con que coincida una.
 */
export function validSignature(rawBody: string, header: string | null, appSecret = process.env.META_APP_SECRET): boolean {
  if (!appSecret || !header?.startsWith('sha256=')) return false;
  let given: Buffer;
  try {
    given = Buffer.from(header.slice(7), 'hex');
  } catch {
    return false;
  }
  return appSecret
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .some((secret) => {
      const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest();
      return given.length === expected.length && crypto.timingSafeEqual(given, expected);
    });
}

// ─── Envio ─────────────────────────────────────────────────────────────────

export type OutKind = 'TEXT' | 'IMAGE' | 'AUDIO' | 'VIDEO' | 'DOCUMENT';

export interface OutMessage {
  kind: OutKind;
  text?: string;
  /** URL temporal (firmada) desde donde Meta descarga el archivo */
  link?: string;
  fileName?: string;
  /** WhatsApp: wamid del mensaje que se cita ("responder") */
  replyTo?: string;
}

/** WhatsApp: envia texto o archivo. Devuelve el wamid. */
export async function waSend(phoneNumberId: string, token: string, to: string, msg: OutMessage): Promise<string> {
  const body: Record<string, unknown> = { messaging_product: 'whatsapp', recipient_type: 'individual', to: waRecipient(to) };
  if (msg.kind === 'TEXT') {
    body.type = 'text';
    body.text = { body: msg.text ?? '', preview_url: true };
  } else {
    const type = msg.kind.toLowerCase();
    const media: Record<string, string> = { link: msg.link ?? '' };
    if (msg.text && msg.kind !== 'AUDIO') media.caption = msg.text;
    if (msg.kind === 'DOCUMENT' && msg.fileName) media.filename = msg.fileName;
    body.type = type;
    body[type] = media;
  }
  if (msg.replyTo) body.context = { message_id: msg.replyTo };
  const res = await graph<{ messages?: { id: string }[] }>(`${encodeURIComponent(phoneNumberId)}/messages`, token, { method: 'POST', body });
  const id = res.messages?.[0]?.id;
  if (!id) throw new MetaError('Meta no confirmó el envío');
  return id;
}

/** WhatsApp: reacciona con un emoji a un mensaje (emoji vacio = quitar la reaccion). */
export async function waReact(phoneNumberId: string, token: string, to: string, wamid: string, emoji: string): Promise<void> {
  await graph(`${encodeURIComponent(phoneNumberId)}/messages`, token, {
    method: 'POST',
    body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: waRecipient(to), type: 'reaction', reaction: { message_id: wamid, emoji } },
  });
}

export interface TemplateExtras {
  /** Plantilla con variables con nombre ({{nombre}}): el nombre de cada una, en orden */
  paramNames?: string[];
  /** Plantilla con imagen arriba: URL publica de la imagen */
  headerImage?: string;
}

/** WhatsApp: plantilla aprobada con variables del cuerpo ({{1}}, {{2}}... o con nombre) y, si lleva, imagen arriba. */
export async function waSendTemplate(phoneNumberId: string, token: string, to: string, name: string, language: string, params: string[], extras: TemplateExtras = {}): Promise<string> {
  const components: unknown[] = [];
  if (extras.headerImage) components.push({ type: 'header', parameters: [{ type: 'image', image: { link: extras.headerImage } }] });
  if (params.length) {
    components.push({
      type: 'body',
      parameters: params.map((text, i) => ({
        type: 'text',
        text: text.slice(0, 900) || '-',
        ...(extras.paramNames?.[i] ? { parameter_name: extras.paramNames[i] } : {}),
      })),
    });
  }
  const res = await graph<{ messages?: { id: string }[] }>(`${encodeURIComponent(phoneNumberId)}/messages`, token, {
    method: 'POST',
    body: {
      messaging_product: 'whatsapp',
      to: waRecipient(to),
      type: 'template',
      template: { name, language: { code: language }, components },
    },
  });
  const id = res.messages?.[0]?.id;
  if (!id) throw new MetaError('Meta no confirmó el envío');
  return id;
}

/** WhatsApp: marca como leido el mensaje del cliente (palomitas azules). */
export async function waMarkRead(phoneNumberId: string, token: string, wamid: string): Promise<void> {
  await graph(`${encodeURIComponent(phoneNumberId)}/messages`, token, {
    method: 'POST',
    body: { messaging_product: 'whatsapp', status: 'read', message_id: wamid },
  }).catch(() => undefined);
}

/**
 * WhatsApp: el cliente ve "escribiendo…" (hasta 25 s o hasta que llegue la respuesta).
 * Meta lo pide junto con marcar como leido su ultimo mensaje.
 */
export async function waTyping(phoneNumberId: string, token: string, wamid: string): Promise<void> {
  await graph(`${encodeURIComponent(phoneNumberId)}/messages`, token, {
    method: 'POST',
    body: { messaging_product: 'whatsapp', status: 'read', message_id: wamid, typing_indicator: { type: 'text' } },
  }).catch(() => undefined);
}

/** Messenger / Instagram: el cliente ve "escribiendo…". */
export async function pageTyping(pageId: string, token: string, recipientId: string): Promise<void> {
  await graph(`${encodeURIComponent(pageId)}/messages`, token, {
    method: 'POST',
    body: { recipient: { id: recipientId }, sender_action: 'typing_on' },
  }).catch(() => undefined);
}

/** Messenger / Instagram: envia por la pagina (Instagram usa la pagina ligada). */
export async function pageSend(pageId: string, token: string, recipientId: string, msg: OutMessage): Promise<string> {
  const message =
    msg.kind === 'TEXT'
      ? { text: msg.text ?? '' }
      : {
          attachment: {
            type: msg.kind === 'IMAGE' ? 'image' : msg.kind === 'AUDIO' ? 'audio' : msg.kind === 'VIDEO' ? 'video' : 'file',
            payload: { url: msg.link, is_reusable: false },
          },
        };
  const res = await graph<{ message_id?: string }>(`${encodeURIComponent(pageId)}/messages`, token, {
    method: 'POST',
    body: { recipient: { id: recipientId }, messaging_type: 'RESPONSE', message },
  });
  if (!res.message_id) throw new MetaError('Meta no confirmó el envío');
  return res.message_id;
}

// ─── Archivos recibidos ─────────────────────────────────────────────────────

const MAX_MEDIA = 25 * 1024 * 1024;

/** WhatsApp: descarga un archivo por su media id. */
export async function waDownloadMedia(mediaId: string, token: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const info = await graph<{ url?: string; mime_type?: string; file_size?: number }>(encodeURIComponent(mediaId), token);
  if (!info.url || (info.file_size ?? 0) > MAX_MEDIA) return null;
  return download(info.url, token, info.mime_type);
}

/** Messenger / Instagram: el archivo viene con una URL temporal del CDN de Meta. */
export async function downloadUrl(url: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  // Solo dominios de Meta: evita que un payload falso nos haga descargar de cualquier sitio
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  if (!/(^|\.)(fbcdn\.net|fbsbx\.com|facebook\.com|cdninstagram\.com|instagram\.com|whatsapp\.net)$/.test(host)) return null;
  return download(url);
}

async function download(url: string, token?: string, mime?: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : undefined, cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  if (!res.ok) return null;
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > MAX_MEDIA) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_MEDIA) return null;
  return { bytes, mime: (mime || res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim() };
}

// ─── Verificar credenciales al conectar ─────────────────────────────────────

/** Comprueba que el token sirve para ese numero/pagina y trae su nombre para mostrar. */
export async function describeChannel(channel: string, externalId: string, token: string): Promise<string | null> {
  if (channel === 'WHATSAPP') {
    const r = await graph<{ display_phone_number?: string; verified_name?: string }>(`${encodeURIComponent(externalId)}?fields=display_phone_number,verified_name`, token);
    return [r.display_phone_number, r.verified_name].filter(Boolean).join(' · ') || null;
  }
  if (channel === 'INSTAGRAM') {
    const r = await graph<{ username?: string }>(`${encodeURIComponent(externalId)}?fields=username`, token);
    return r.username ? `@${r.username}` : null;
  }
  const r = await graph<{ name?: string }>(`${encodeURIComponent(externalId)}?fields=name`, token);
  return r.name ?? null;
}

/**
 * Suscribe nuestra app a la cuenta para que Meta mande los mensajes al webhook:
 * WhatsApp -> la WABA; Facebook / Instagram -> la pagina (Instagram usa la pagina ligada).
 */
export async function subscribeApp(channel: string, id: string, token: string): Promise<void> {
  if (channel === 'WHATSAPP') {
    await graph(`${encodeURIComponent(id)}/subscribed_apps`, token, { method: 'POST' });
    return;
  }
  const fields = 'messages,message_echoes,message_deliveries,message_reads,message_reactions';
  await graph(`${encodeURIComponent(id)}/subscribed_apps?subscribed_fields=${fields}`, token, { method: 'POST' });
}

// ─── Conexion con un clic (Embedded Signup / Facebook Login for Business) ───

export const metaAppId = () => process.env.META_APP_ID?.trim() || '';
/** Con varias apps (secretos separados por coma) la del registro es la primera. */
const primarySecret = () => (process.env.META_APP_SECRET ?? '').split(',')[0]?.trim() || '';

/** Cambia el "code" que entrega el boton de Facebook por un token (solo servidor). */
export async function exchangeCode(code: string): Promise<string> {
  const appId = metaAppId();
  const secret = primarySecret();
  if (!appId || !secret) throw new MetaError('Falta configurar META_APP_ID y META_APP_SECRET en el servidor.');
  const qs = new URLSearchParams({ client_id: appId, client_secret: secret, code });
  const res = await fetch(`${GRAPH}/${graphVersion()}/oauth/access_token?${qs}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  const data = (await res.json().catch(() => null)) as { access_token?: string } | null;
  if (!res.ok || !data?.access_token) throw metaMessage(data, res.status);
  return data.access_token;
}

/** Token de usuario de larga duracion (los tokens de pagina que salen de el no caducan). */
export async function longLivedUserToken(token: string): Promise<string> {
  const qs = new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: metaAppId(), client_secret: primarySecret(), fb_exchange_token: token });
  const res = await fetch(`${GRAPH}/${graphVersion()}/oauth/access_token?${qs}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  const data = (await res.json().catch(() => null)) as { access_token?: string } | null;
  return data?.access_token || token;
}

export interface PageInfo {
  id: string;
  name: string;
  accessToken: string;
  instagram: { id: string; username: string | null } | null;
}

/** Paginas que administra quien inicio sesion (con su Instagram ligado). */
export async function listPages(userToken: string): Promise<PageInfo[]> {
  const r = await graph<{ data?: { id: string; name: string; access_token?: string; instagram_business_account?: { id: string; username?: string } }[] }>(
    'me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100',
    userToken,
  );
  return (r.data ?? [])
    .filter((p) => p.access_token)
    .map((p) => ({
      id: p.id,
      name: p.name,
      accessToken: p.access_token!,
      instagram: p.instagram_business_account ? { id: p.instagram_business_account.id, username: p.instagram_business_account.username ?? null } : null,
    }));
}

/** WhatsApp: registra un numero nuevo en la Cloud API con su PIN de dos pasos. */
export async function registerPhone(phoneNumberId: string, token: string, pin: string): Promise<void> {
  await graph(`${encodeURIComponent(phoneNumberId)}/register`, token, { method: 'POST', body: { messaging_product: 'whatsapp', pin } });
}

/** Messenger / Instagram: nombre del perfil de quien escribe (si Meta lo permite). */
export async function profileName(userId: string, token: string, channel: string): Promise<string | null> {
  try {
    const fields = channel === 'INSTAGRAM' ? 'name,username' : 'first_name,last_name';
    const r = await graph<{ name?: string; username?: string; first_name?: string; last_name?: string }>(`${encodeURIComponent(userId)}?fields=${fields}`, token);
    return r.name || r.username || [r.first_name, r.last_name].filter(Boolean).join(' ') || null;
  } catch {
    return null;
  }
}

// ─── Campañas ──────────────────────────────────────────────────────────────

export interface MetaTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  rejected_reason?: string;
  components: unknown[];
}

/** Plantillas de la cuenta de WhatsApp Business (todas las paginas). */
export async function waListTemplates(wabaId: string, token: string): Promise<MetaTemplate[]> {
  const out: MetaTemplate[] = [];
  let path = `${encodeURIComponent(wabaId)}/message_templates?fields=id,name,language,category,status,rejected_reason,components&limit=100`;
  for (let page = 0; page < 10 && path; page++) {
    const res = await graph<{ data?: MetaTemplate[]; paging?: { next?: string; cursors?: { after?: string } } }>(path, token);
    out.push(...(res.data ?? []));
    const after = res.paging?.next ? res.paging.cursors?.after : undefined;
    path = after ? `${encodeURIComponent(wabaId)}/message_templates?fields=id,name,language,category,status,rejected_reason,components&limit=100&after=${encodeURIComponent(after)}` : '';
  }
  return out;
}

export interface PhoneHealth {
  /** GREEN | YELLOW | RED | UNKNOWN */
  quality: string;
  /** Personas distintas por dia que Meta deja escribirle con plantillas (null = sin limite / no se sabe) */
  dailyLimit: number | null;
}

const TIER_LIMIT: Record<string, number | null> = { TIER_50: 50, TIER_250: 250, TIER_1K: 1000, TIER_2K: 2000, TIER_10K: 10_000, TIER_100K: 100_000, TIER_UNLIMITED: null };

/** Calificacion del numero y su limite diario de conversaciones iniciadas por la agencia. */
export async function waPhoneHealth(phoneNumberId: string, token: string): Promise<PhoneHealth> {
  const res = await graph<{ quality_rating?: string; messaging_limit_tier?: string }>(`${encodeURIComponent(phoneNumberId)}?fields=quality_rating,messaging_limit_tier`, token);
  const tier = res.messaging_limit_tier ?? '';
  return { quality: (res.quality_rating ?? 'UNKNOWN').toUpperCase(), dailyLimit: tier in TIER_LIMIT ? TIER_LIMIT[tier] : 250 };
}

// ─── Crear plantillas ──────────────────────────────────────────────────────

/**
 * Sube la imagen de ejemplo de una plantilla (API de subida reanudable de Meta) y
 * devuelve el "handle" que pide la plantilla. Necesita META_APP_ID.
 */
export async function waUploadHandle(token: string, bytes: Uint8Array, mime: string, fileName: string): Promise<string> {
  const appId = metaAppId();
  if (!appId) throw new MetaError('Falta configurar META_APP_ID en el servidor para subir imágenes de plantillas.');
  const qs = new URLSearchParams({ file_name: fileName.slice(0, 80), file_length: String(bytes.byteLength), file_type: mime });
  const start = await fetch(`${GRAPH}/${graphVersion()}/${encodeURIComponent(appId)}/uploads?${qs}`, {
    method: 'POST',
    headers: { Authorization: `OAuth ${token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
  const session = (await start.json().catch(() => null)) as { id?: string } | null;
  if (!start.ok || !session?.id) throw metaMessage(session, start.status);
  const up = await fetch(`${GRAPH}/${graphVersion()}/${session.id}`, {
    method: 'POST',
    headers: { Authorization: `OAuth ${token}`, file_offset: '0' },
    body: Buffer.from(bytes),
    cache: 'no-store',
    signal: AbortSignal.timeout(60_000),
  });
  const done = (await up.json().catch(() => null)) as { h?: string } | null;
  if (!up.ok || !done?.h) throw metaMessage(done, up.status);
  return done.h;
}

/** Manda la plantilla a revision de Meta. */
export async function waCreateTemplate(
  wabaId: string,
  token: string,
  t: { name: string; language: string; category: string; components: Record<string, unknown>[] }
): Promise<{ id: string; status: string; category: string }> {
  const res = await graph<{ id: string; status?: string; category?: string }>(`${encodeURIComponent(wabaId)}/message_templates`, token, {
    method: 'POST',
    body: { name: t.name, language: t.language, category: t.category, parameter_format: 'NAMED', components: t.components },
  });
  return { id: res.id, status: (res.status ?? 'PENDING').toUpperCase(), category: (res.category ?? t.category).toUpperCase() };
}
