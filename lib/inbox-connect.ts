import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from 'crypto';
import { prisma } from './prisma';
import { encrypt } from './encryption';
import type { Access } from './access';
import { describeChannel, subscribeApp } from './meta';
import { canManageShared, InboxError } from './inbox';
import type { Channel } from './inbox-shared';

export interface SaveConnectionInput {
  channel: Channel;
  externalId: string;
  parentId?: string | null;
  token: string;
  welcomeText?: string | null;
  coexistence?: boolean;
  twoStepPin?: string | null;
}

export interface SaveConnectionResult {
  id: string;
  displayName: string | null;
  restored: boolean;
  conversations: number;
}

/**
 * Conecta (o reconecta) un canal: valida reglas de la agencia, comprueba el
 * token con Meta, suscribe la app y guarda el token cifrado. Si el mismo
 * numero/pagina ya estuvo conectado aqui, reactiva la fila y vuelven sus chats.
 */
export async function saveConnection(access: Access, input: SaveConnectionInput): Promise<SaveConnectionResult> {
  const shared = input.channel !== 'WHATSAPP';
  if (shared && !canManageShared(access)) throw new InboxError('Solo quien administra la agencia puede conectar Facebook o Instagram.', 403);
  if (input.channel === 'INSTAGRAM' && !input.parentId) throw new InboxError('Falta el ID de la página de Facebook ligada a tu Instagram.');
  if (input.channel === 'WHATSAPP' && !input.parentId) throw new InboxError('Falta el ID de la cuenta de WhatsApp Business (WABA).');

  // El mismo numero no puede estar activo en dos agencias
  const elsewhere = await prisma.channelConnection.findFirst({
    where: { channel: input.channel, externalId: input.externalId, status: { not: 'DISCONNECTED' }, tenantId: { not: access.tenantId } },
    select: { id: true },
  });
  if (elsewhere) throw new InboxError('Ese número o página ya está conectado en otra cuenta de NIIX.', 409);

  const existing = await prisma.channelConnection.findUnique({
    where: { tenantId_channel_externalId: { tenantId: access.tenantId, channel: input.channel, externalId: input.externalId } },
  });
  if (existing && existing.status !== 'DISCONNECTED' && input.channel === 'WHATSAPP' && existing.ownerUserId && existing.ownerUserId !== access.userId) {
    throw new InboxError('Ese número ya lo tiene conectado otra persona de tu agencia.', 409);
  }

  // Se comprueba con Meta antes de guardar: token valido para ese numero/pagina
  const displayName = await describeChannel(input.channel, input.externalId, input.token);
  await subscribeApp(input.channel, input.channel === 'MESSENGER' ? input.externalId : input.parentId!, input.token);

  const hasDefault = await prisma.channelConnection.count({
    where: { tenantId: access.tenantId, channel: 'WHATSAPP', isDefault: true, status: { not: 'DISCONNECTED' } },
  });
  const data = {
    parentId: input.parentId ?? null,
    displayName,
    ownerUserId: shared ? null : access.userId,
    accessToken: encrypt(input.token),
    status: 'ACTIVE',
    lastError: null,
    connectedAt: new Date(),
    disconnectedAt: null,
    ...(input.welcomeText !== undefined ? { welcomeText: input.welcomeText || null } : {}),
    ...(input.coexistence !== undefined ? { coexistence: input.coexistence } : {}),
    ...(input.twoStepPin ? { twoStepPin: encrypt(input.twoStepPin) } : {}),
    ...(input.channel === 'WHATSAPP' && hasDefault === 0 ? { isDefault: true } : {}),
  };
  const saved = existing
    ? await prisma.channelConnection.update({ where: { id: existing.id }, data })
    : await prisma.channelConnection.create({
        data: { ...data, tenantId: access.tenantId, channel: input.channel, externalId: input.externalId, createdBy: access.userId },
      });
  // Los chats de un WhatsApp que cambia de dueño pasan al nuevo dueño
  if (existing && input.channel === 'WHATSAPP' && existing.ownerUserId !== access.userId) {
    await prisma.inboxConversation.updateMany({ where: { connectionId: saved.id, assignedUserId: existing.ownerUserId }, data: { assignedUserId: access.userId } });
  }
  return {
    id: saved.id,
    displayName,
    restored: !!existing,
    conversations: existing ? await prisma.inboxConversation.count({ where: { connectionId: saved.id } }) : 0,
  };
}

/** PIN de 6 digitos para la verificacion en dos pasos de un numero nuevo. */
export const newTwoStepPin = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

// ─── Paquete sellado para elegir pagina sin mandar tokens al navegador ───
// AES-256-GCM con llave derivada de ENCRYPTION_KEY; caduca en 15 minutos y
// solo sirve para la misma agencia y persona que inicio sesion con Facebook.

export interface SealedPages {
  tenantId: string;
  userId: string;
  exp: number;
  pages: { id: string; name: string; token: string; instagram: { id: string; username: string | null } | null }[];
}

function sealKey(): Buffer {
  const base = process.env.ENCRYPTION_KEY;
  if (!base) throw new InboxError('Falta ENCRYPTION_KEY en el servidor.', 500);
  return createHash('sha256').update(`inbox-connect:${base}`).digest();
}

export function seal(value: SealedPages): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sealKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function unseal(blob: string, access: Access): SealedPages {
  try {
    const raw = Buffer.from(blob, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', sealKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const value = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')) as SealedPages;
    if (value.tenantId !== access.tenantId || value.userId !== access.userId || value.exp < Date.now()) throw new Error('expired');
    return value;
  } catch {
    throw new InboxError('La sesión con Facebook caducó. Vuelve a dar clic en "Conectar con Facebook".', 400);
  }
}
