// Campañas de WhatsApp (servidor): plantillas de Meta, a quien se manda, limite del
// plan, envio por tandas (lo mueve el programador interno cada minuto) y lo que
// llega de Meta (entregado, leido, respuestas y bajas).

import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import type { Access } from './access';
import { notifyUsers } from './activity';
import { publishToTenant } from './realtime';
import * as meta from './meta';
import { getPublicFileUrl, putFile } from './s3';
import { addTenantStorage } from './storage-usage';
import { InboxError, claimCampaignReply, sendMessage, sendTemplateTo, tokenOf, type Connection } from './inbox';
import { digitsOnly, monthStartMx, waNumber } from './inbox-shared';
import {
  CAMPAIGN_PACK_SIZE,
  COOLDOWN_DAYS,
  MAX_AUDIENCE,
  fillTemplate,
  attributeSales,
  buildTemplateComponents,
  draftVariables,
  inSendHours,
  isOptOut,
  monthKeyMx,
  NAMED_VARS,
  SALES_WINDOW_DAYS,
  templateBodyError,
  templateNameFrom,
  resolveParams,
  templateShape,
  type AudienceFilter,
  type AudienceSummary,
  type CampaignParam,
  type TemplateDraft,
} from './campaigns-shared';

const DAY = 86_400_000;
const BATCH = 40;
const last10 = (v: string | null | undefined) => digitsOnly(v).slice(-10);

export class CampaignError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

// ─── Numeros y plantillas ──────────────────────────────────────────────────

/**
 * Numeros de WhatsApp desde los que esta persona puede mandar campañas: los de la
 * agencia (sin dueño) y el suyo; quien administra la configuracion, cualquiera.
 */
export async function campaignConnections(access: Access) {
  const all = await prisma.channelConnection.findMany({
    where: { tenantId: access.tenantId, channel: 'WHATSAPP', status: { not: 'DISCONNECTED' } },
    orderBy: [{ isDefault: 'desc' }, { connectedAt: 'asc' }],
  });
  const admin = access.can('configuracion', 'edit');
  return all.filter((c) => admin || !c.ownerUserId || c.ownerUserId === access.userId);
}

export async function connectionFor(access: Access, id: string) {
  const conn = (await campaignConnections(access)).find((c) => c.id === id);
  if (!conn) throw new CampaignError('Ese número de WhatsApp no está disponible.', 404);
  return conn;
}

/** Trae de Meta las plantillas del numero (aprobadas, en revision y rechazadas). */
export async function syncTemplates(conn: Connection): Promise<number> {
  const token = tokenOf(conn);
  if (!token || !conn.parentId) throw new CampaignError('Vuelve a conectar este número para traer sus plantillas.');
  const list = await meta.waListTemplates(conn.parentId, token);
  const before = new Map((await prisma.waMetaTemplate.findMany({ where: { connectionId: conn.id }, select: { metaId: true, status: true } })).map((t) => [t.metaId, t.status]));
  const seen: string[] = [];
  for (const t of list) {
    seen.push(t.id);
    const data = {
      metaId: t.id,
      category: (t.category ?? '').toUpperCase(),
      status: (t.status ?? '').toUpperCase(),
      rejectedReason: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : null,
      components: (t.components ?? []) as Prisma.InputJsonValue,
      syncedAt: new Date(),
    };
    const saved = await prisma.waMetaTemplate.upsert({
      where: { connectionId_name_language: { connectionId: conn.id, name: t.name, language: t.language } },
      create: { tenantId: conn.tenantId, connectionId: conn.id, name: t.name, language: t.language, ...data },
      update: data,
    });
    const old = before.get(t.id);
    if (old && old !== data.status) await templateDecided(saved);
  }
  // Las que ya no existen en Meta
  await prisma.waMetaTemplate.deleteMany({ where: { connectionId: conn.id, metaId: { notIn: seen } } });
  changed(conn.tenantId);
  return list.length;
}

/** Meta aprobo o rechazo una plantilla creada desde NIIX: se le avisa a quien la hizo. */
async function templateDecided(t: { id: string; tenantId: string; name: string; status: string; rejectedReason: string | null; createdById: string | null }) {
  if (!t.createdById || (t.status !== 'APPROVED' && t.status !== 'REJECTED')) return;
  const ok = t.status === 'APPROVED';
  await notifyUsers({
    tenantId: t.tenantId,
    actorName: 'Meta',
    userIds: [t.createdById],
    type: 'INBOX',
    title: ok ? `Plantilla aprobada: ${t.name}` : `Plantilla rechazada: ${t.name}`,
    body: ok ? 'Ya puedes usarla en una campaña.' : `Motivo: ${t.rejectedReason ?? 'Meta no dio el motivo'}. Ajústala y vuelve a enviarla.`,
    url: ok ? `/campanas/nueva?plantilla=${t.id}` : '/campanas/plantillas',
  }).catch((e) => console.error('Template notify failed', e));
}

/** Aviso de Meta (webhook message_template_status_update). */
export async function templateStatusUpdate(value: { event?: string; message_template_id?: number | string; reason?: string | null }) {
  if (!value.message_template_id || !value.event) return;
  const status = value.event.toUpperCase();
  const t = await prisma.waMetaTemplate.findFirst({ where: { metaId: String(value.message_template_id) } });
  if (!t || t.status === status) return;
  const reason = value.reason && value.reason !== 'NONE' ? value.reason : null;
  const saved = await prisma.waMetaTemplate.update({ where: { id: t.id }, data: { status, rejectedReason: status === 'REJECTED' ? reason : null, syncedAt: new Date() } });
  changed(t.tenantId);
  await templateDecided(saved);
}

// Por si Meta no avisa por webhook: las plantillas en revision se revisan cada 10 min
let lastPendingCheck = 0;
async function checkPendingTemplates() {
  if (Date.now() - lastPendingCheck < 10 * 60_000) return;
  lastPendingCheck = Date.now();
  const pending = await prisma.waMetaTemplate.findMany({
    where: { status: 'PENDING', createdById: { not: null }, syncedAt: { gt: new Date(Date.now() - 7 * DAY) } },
    distinct: ['connectionId'],
    select: { connectionId: true },
    take: 50,
  });
  for (const p of pending) {
    const conn = await prisma.channelConnection.findFirst({ where: { id: p.connectionId, status: { not: 'DISCONNECTED' } } });
    if (conn) await syncTemplates(conn).catch((e) => console.error('Pending templates check failed', conn.id, e));
  }
}

// Salud del numero (calificacion y limite diario): se pregunta a Meta como mucho cada hora
const healthCache = new Map<string, { at: number; value: meta.PhoneHealth }>();
export async function phoneHealth(conn: Connection, fresh = false): Promise<meta.PhoneHealth> {
  const hit = healthCache.get(conn.id);
  if (!fresh && hit && Date.now() - hit.at < 60 * 60_000) return hit.value;
  try {
    const value = await meta.waPhoneHealth(conn.externalId, tokenOf(conn));
    healthCache.set(conn.id, { at: Date.now(), value });
    return value;
  } catch {
    // Sin respuesta de Meta: lo prudente (limite bajo, calificacion desconocida)
    return hit?.value ?? { quality: 'UNKNOWN', dailyLimit: 250 };
  }
}

// ─── Limite del plan ───────────────────────────────────────────────────────

export interface CampaignQuota {
  /** null = sin limite */
  limit: number | null;
  used: number;
  /** Apartados por campañas programadas o enviandose */
  reserved: number;
  /** null = sin limite */
  remaining: number | null;
  resetsAt: string;
  /** Contactos del plan (sin los extra) */
  planLimit: number | null;
  /** Contactos extra comprados (o regalados) para este mes */
  extra: number;
  /** Paquete extra: precio (null = el plan no los vende) */
  pack: { size: number; price: number; currency: string } | null;
}

export async function campaignQuota(tenantId: string, now = new Date()): Promise<CampaignQuota> {
  const start = monthStartMx(now);
  const [sub, used, reserved, credits] = await Promise.all([
    prisma.subscription.findUnique({ where: { tenantId }, select: { plan: { select: { maxCampaignContacts: true, campaignPackPrice: true, currency: true } } } }),
    prisma.campaignRecipient.count({ where: { tenantId, sentAt: { gte: start } } }),
    prisma.campaignRecipient.count({ where: { tenantId, status: { in: ['PENDING', 'SENDING'] }, campaign: { status: { in: ['SCHEDULED', 'SENDING', 'PAUSED'] } } } }),
    prisma.campaignCredit.aggregate({ where: { tenantId, month: monthKeyMx(now) }, _sum: { contacts: true } }),
  ]);
  const planLimit = sub?.plan?.maxCampaignContacts ?? null;
  const extra = credits._sum.contacts ?? 0;
  const limit = planLimit == null ? null : planLimit + extra;
  const next = new Date(start);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const price = sub?.plan?.campaignPackPrice ?? null;
  return {
    limit,
    used,
    reserved,
    remaining: limit == null ? null : Math.max(0, limit - used - reserved),
    resetsAt: next.toISOString(),
    planLimit,
    extra,
    pack: planLimit != null && price != null && price > 0 ? { size: CAMPAIGN_PACK_SIZE, price, currency: sub?.plan?.currency ?? 'MXN' } : null,
  };
}

/** Suma contactos extra al mes (pago de Stripe o regalo de la plataforma). Idempotente por sesion de Stripe. */
export async function grantCampaignCredit(input: {
  tenantId: string;
  month: string;
  contacts: number;
  amount: number;
  currency: string;
  source: 'STRIPE' | 'ADMIN';
  stripeSessionId?: string | null;
  createdById?: string | null;
  invoiceId?: string | null;
  receiptUrl?: string | null;
}): Promise<boolean> {
  if (input.stripeSessionId && (await prisma.campaignCredit.findUnique({ where: { stripeSessionId: input.stripeSessionId }, select: { id: true } }))) return false;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.campaignCredit.create({
        data: {
          tenantId: input.tenantId,
          month: input.month,
          contacts: input.contacts,
          amount: input.amount,
          currency: input.currency,
          source: input.source,
          stripeSessionId: input.stripeSessionId ?? null,
          createdById: input.createdById ?? null,
        },
      });
      // Queda en el historial de pagos de la agencia
      if (input.source === 'STRIPE' && input.amount > 0) {
        await tx.subscriptionPayment.create({
          data: {
            tenantId: input.tenantId,
            amount: input.amount,
            currency: input.currency,
            method: 'STRIPE',
            reference: `Contactos de campañas +${input.contacts.toLocaleString('es-MX')} (${input.month})`,
            stripeInvoiceId: input.invoiceId ?? null,
            receiptUrl: input.receiptUrl ?? null,
            notes: 'Paquete extra de campañas de WhatsApp',
            createdBy: 'stripe',
          },
        });
      }
    });
  } catch (e) {
    // Stripe reenvio el mismo evento a la vez: ya quedo
    if ((e as { code?: string }).code === 'P2002') return false;
    throw e;
  }
  if (input.createdById) {
    await notifyUsers({
      tenantId: input.tenantId,
      actorName: 'NIIX',
      userIds: [input.createdById],
      type: 'INBOX',
      title: `+${input.contacts.toLocaleString('es-MX')} contactos para campañas`,
      body: 'Ya están disponibles este mes.',
      url: '/campanas',
    }).catch(() => undefined);
  }
  changed(input.tenantId);
  return true;
}

// ─── A quien ───────────────────────────────────────────────────────────────

export interface AudienceMember {
  phone: string;
  name: string;
  clientId: string | null;
  leadId: string | null;
  destination: string | null;
}

const CLIENT_ONLY = (f: AudienceFilter) => !!(f.tripFrom || f.tripTo || f.noTripMonths || f.birthdayMonth);

/** Arma la lista con los filtros y cuenta a quien se deja fuera y por que. */
export async function buildAudience(access: Access, f: AudienceFilter, now = new Date()): Promise<{ members: AudienceMember[]; summary: AudienceSummary }> {
  const tenantId = access.tenantId;
  const excluded = { noPhone: 0, noOptIn: 0, optedOut: 0, recent: 0, duplicates: 0 };
  const candidates: (AudienceMember & { optIn: boolean; kind: 'client' | 'lead' })[] = [];

  if (f.clients) {
    const bookingOk: Prisma.BookingWhereInput = { status: { not: 'CANCELLED' } };
    const trip: Prisma.BookingWhereInput = {
      ...bookingOk,
      ...(f.destination ? { destination: { name: { contains: f.destination, mode: 'insensitive' } } } : {}),
      ...(f.tripFrom || f.tripTo
        ? { departureDate: { ...(f.tripFrom ? { gte: new Date(`${f.tripFrom}T00:00:00-06:00`) } : {}), ...(f.tripTo ? { lte: new Date(`${f.tripTo}T23:59:59-06:00`) } : {}) } }
        : {}),
    };
    const and: Prisma.ClientWhereInput[] = [access.clientScope as Prisma.ClientWhereInput];
    if (f.destination || f.tripFrom || f.tripTo) and.push({ bookings: { some: trip } });
    if (f.noTripMonths) and.push({ bookings: { none: { ...bookingOk, departureDate: { gte: new Date(now.getTime() - f.noTripMonths * 30 * DAY) } } } });
    const clients = await prisma.client.findMany({
      where: { AND: and },
      select: {
        id: true,
        fullName: true,
        phone: true,
        whatsappOptIn: true,
        birthDate: true,
        bookings: { where: bookingOk, orderBy: { departureDate: 'desc' }, take: 1, select: { destination: { select: { name: true } } } },
      },
      take: 20_000,
    });
    for (const c of clients) {
      if (f.birthdayMonth && (!c.birthDate || c.birthDate.getUTCMonth() + 1 !== f.birthdayMonth)) continue;
      candidates.push({
        kind: 'client',
        phone: c.phone ?? '',
        name: c.fullName,
        clientId: c.id,
        leadId: null,
        destination: c.bookings[0]?.destination?.name ?? null,
        optIn: c.whatsappOptIn,
      });
    }
  }

  if (f.leads && !CLIENT_ONLY(f)) {
    const seeAll = access.can('prospectos', 'assign');
    const leads = await prisma.lead.findMany({
      where: {
        tenantId,
        ...(seeAll ? {} : { OR: [{ assignedTo: access.userId }, { createdBy: access.userId }] }),
        ...(f.stages?.length ? { stage: { in: f.stages } } : {}),
        ...(f.destination ? { destination: { contains: f.destination, mode: 'insensitive' } } : {}),
      },
      select: { id: true, fullName: true, phone: true, whatsappOptIn: true, destination: true, clientId: true, client: { select: { whatsappOptIn: true } } },
      take: 20_000,
    });
    for (const l of leads) {
      candidates.push({
        kind: 'lead',
        phone: l.phone ?? '',
        name: l.fullName,
        clientId: l.clientId,
        leadId: l.id,
        destination: l.destination,
        optIn: l.whatsappOptIn || !!l.client?.whatsappOptIn,
      });
    }
  }

  // Etiquetas de la Bandeja: solo los numeros con chats que las tengan
  let tagged: Set<string> | null = null;
  if (f.tagIds?.length) {
    const convs = await prisma.inboxConversation.findMany({
      where: { tenantId, tags: { hasSome: f.tagIds } },
      select: { contact: { select: { phone: true, externalId: true } } },
      take: 20_000,
    });
    tagged = new Set(convs.map((c) => last10(c.contact.phone ?? c.contact.externalId)).filter((p) => p.length === 10));
  }

  return finalizeAudience(tenantId, candidates, { cooldown: f.cooldown, tagged, excluded, now });
}


export type AudienceCandidate = AudienceMember & { optIn: boolean; kind: 'client' | 'lead' };

/** Telefonos validos, sin bajas, con permiso, sin repetir y (si se pide) sin campaña reciente. */
export async function finalizeAudience(
  tenantId: string,
  candidates: AudienceCandidate[],
  opts: { cooldown: boolean; tagged?: Set<string> | null; excluded?: AudienceSummary['excluded']; now?: Date }
): Promise<{ members: AudienceMember[]; summary: AudienceSummary }> {
  const now = opts.now ?? new Date();
  const tagged = opts.tagged ?? null;
  const excluded = opts.excluded ?? { noPhone: 0, noOptIn: 0, optedOut: 0, recent: 0, duplicates: 0 };
  const [optOuts, recent] = await Promise.all([
    prisma.waOptOut.findMany({ where: { tenantId }, select: { phone: true } }),
    opts.cooldown
      ? prisma.campaignRecipient.findMany({ where: { tenantId, sentAt: { gte: new Date(now.getTime() - COOLDOWN_DAYS * DAY) } }, select: { phone: true } })
      : Promise.resolve([] as { phone: string }[]),
  ]);
  const out = new Set(optOuts.map((o) => o.phone));
  const recentSet = new Set(recent.map((r) => last10(r.phone)));

  const members: AudienceMember[] = [];
  const seen = new Set<string>();
  let fromClients = 0;
  let fromLeads = 0;
  // Clientes primero: si alguien es cliente y prospecto, cuenta como cliente
  for (const c of candidates) {
    const phone = waNumber(c.phone);
    const key = last10(phone);
    if (!phone || key.length !== 10) {
      excluded.noPhone++;
      continue;
    }
    if (tagged && !tagged.has(key)) continue;
    if (seen.has(key)) {
      excluded.duplicates++;
      continue;
    }
    seen.add(key);
    if (out.has(key)) excluded.optedOut++;
    else if (!c.optIn) excluded.noOptIn++;
    else if (recentSet.has(key)) excluded.recent++;
    else {
      members.push({ phone, name: c.name, clientId: c.clientId, leadId: c.leadId, destination: c.destination });
      if (c.kind === 'client') fromClients++;
      else fromLeads++;
    }
  }
  return {
    members,
    summary: {
      total: members.length,
      fromClients,
      fromLeads,
      excluded,
      sample: members.slice(0, 5).map((m) => ({ name: m.name, phone: m.phone, kind: m.clientId && !m.leadId ? 'client' : m.leadId ? 'lead' : 'client' })),
    },
  };
}

// ─── Lanzar ────────────────────────────────────────────────────────────────

export interface LaunchInput {
  name: string;
  connectionId: string;
  templateId: string;
  params: CampaignParam[];
  headerImage: string | null;
  audience: AudienceFilter;
  scheduledAt: Date | null;
}

export async function launchCampaign(access: Access, input: LaunchInput): Promise<string> {
  const conn = await connectionFor(access, input.connectionId);
  const tpl = await prisma.waMetaTemplate.findFirst({ where: { id: input.templateId, tenantId: access.tenantId, connectionId: conn.id } });
  if (!tpl) throw new CampaignError('Esa plantilla ya no existe. Vuelve a sincronizar.');
  if (tpl.status !== 'APPROVED') throw new CampaignError('La plantilla aún no está aprobada por Meta.');
  const shape = templateShape(tpl.components);
  if (!shape.supported) throw new CampaignError(shape.unsupportedReason ?? 'Esta plantilla no se puede usar.');
  if (input.params.length !== shape.variables.length) throw new CampaignError('Llena todas las variables de la plantilla.');
  if (input.params.some((p) => p.source === 'text' && !p.text?.trim())) throw new CampaignError('Escribe el texto fijo de cada variable.');
  if (shape.header.format === 'IMAGE' && !input.headerImage) throw new CampaignError('Esta plantilla lleva una imagen arriba: súbela.');

  const health = await phoneHealth(conn, true);
  if (health.quality === 'RED') throw new CampaignError('Meta marcó la calidad de este número en rojo. Espera unos días antes de mandar campañas para no perderlo.');

  const { members } = await buildAudience(access, input.audience);
  if (members.length === 0) throw new CampaignError('No hay a quién mandarla con esos filtros.');
  if (members.length > MAX_AUDIENCE) throw new CampaignError(`Máximo ${MAX_AUDIENCE.toLocaleString('es-MX')} personas por campaña. Usa más filtros.`);
  const quota = await campaignQuota(access.tenantId);
  if (quota.remaining != null && members.length > quota.remaining) {
    throw new CampaignError(`Tu plan te deja ${quota.remaining.toLocaleString('es-MX')} contactos más este mes y esta campaña tiene ${members.length.toLocaleString('es-MX')}. Usa más filtros o mejora tu plan.`);
  }

  const now = new Date();
  const later = !!input.scheduledAt && input.scheduledAt.getTime() > now.getTime() + 60_000;
  return createCampaignRun({
    tenantId: access.tenantId,
    createdById: access.userId,
    name: input.name,
    connectionId: conn.id,
    templateId: tpl.id,
    params: input.params,
    headerImage: input.headerImage,
    audience: input.audience,
    members,
    scheduledAt: later ? input.scheduledAt : null,
  });
}

/** Crea la campaña con sus destinatarios (manual o automatica). Si es para ya, arranca la primera tanda. */
export async function createCampaignRun(input: {
  tenantId: string;
  createdById: string;
  name: string;
  connectionId: string;
  templateId: string;
  params: CampaignParam[];
  headerImage: string | null;
  audience: unknown;
  members: AudienceMember[];
  scheduledAt: Date | null;
  automationId?: string | null;
}): Promise<string> {
  const tenant = await prisma.tenant.findUnique({ where: { id: input.tenantId }, select: { name: true } });
  const agency = tenant?.name ?? '';
  const now = new Date();
  const later = !!input.scheduledAt;
  const campaign = await prisma.campaign.create({
    data: {
      tenantId: input.tenantId,
      name: input.name.slice(0, 80),
      connectionId: input.connectionId,
      templateId: input.templateId,
      params: input.params as Prisma.InputJsonValue,
      headerImage: input.headerImage,
      audience: (input.audience ?? {}) as Prisma.InputJsonValue,
      status: later ? 'SCHEDULED' : 'SENDING',
      scheduledAt: later ? input.scheduledAt : now,
      startedAt: later ? null : now,
      createdById: input.createdById,
      automationId: input.automationId ?? null,
    },
  });
  await prisma.campaignRecipient.createMany({
    data: input.members.map((m) => ({
      campaignId: campaign.id,
      tenantId: input.tenantId,
      phone: m.phone,
      name: m.name.slice(0, 120),
      clientId: m.clientId,
      leadId: m.leadId,
      vars: resolveParams(input.params, { fullName: m.name, destination: m.destination }, agency),
    })),
    skipDuplicates: true,
  });
  changed(input.tenantId);
  // Si es para ya, la primera tanda sale sin esperar al minuto
  if (!later) void runCampaigns().catch((e) => console.error('Campaign kickoff failed', e));
  return campaign.id;
}

const changed = (tenantId: string) => publishToTenant(tenantId, 'data-changed', { entity: 'campaigns' });

// ─── Enviar (cada minuto) ──────────────────────────────────────────────────

async function pause(c: { id: string; tenantId: string; name: string; createdById: string }, reason: string) {
  await prisma.campaign.update({ where: { id: c.id }, data: { status: 'PAUSED', pauseReason: reason } });
  await notifyUsers({ tenantId: c.tenantId, actorName: 'NIIX', userIds: [c.createdById], type: 'INBOX', title: `Campaña en pausa: ${c.name}`, body: reason, url: `/campanas/${c.id}` });
  changed(c.tenantId);
}

// Errores de Meta que detienen toda la campaña (no solo a una persona)
const STOP_CODES = new Set([190, 131031, 131042, 132000, 132001, 132005, 132007, 132012, 132015, 132016, 133010]);

let running = false;
export async function runCampaigns(now = new Date()): Promise<void> {
  if (running) return;
  running = true;
  try {
    // Se quedo "enviando" (reinicio a medias): no se reintenta para no duplicar
    await prisma.campaignRecipient.updateMany({
      where: { status: 'SENDING', sentAt: null, campaign: { updatedAt: { lt: new Date(now.getTime() - 10 * 60_000) } } },
      data: { status: 'FAILED', error: 'No confirmamos si salió.' },
    });
    await prisma.campaign.updateMany({ where: { status: 'SCHEDULED', scheduledAt: { lte: now } }, data: { status: 'SENDING', startedAt: now } });
    // Fuera del envio: plantillas en revision y ventas de campañas recientes
    await checkPendingTemplates().catch((e) => console.error('Pending templates failed', e));
    await refreshRecentSales(now).catch((e) => console.error('Campaign sales failed', e));
    if (!inSendHours(now)) return;

    // Automaticas del dia (cumpleaños, regreso, preventas): crean su campaña y sale en esta misma vuelta
    await import('./campaign-automations').then((m) => m.runAutomations(now)).catch((e) => console.error('Automations failed', e));
    const active = await prisma.campaign.findMany({ where: { status: 'SENDING' }, orderBy: { startedAt: 'asc' }, take: 20 });
    for (const c of active) await sendBatch(c, now).catch((e) => console.error('Campaign batch failed', c.id, e));
  } finally {
    running = false;
  }
}

async function sendBatch(c: Prisma.CampaignGetPayload<object>, now: Date) {
  const conn = await prisma.channelConnection.findFirst({ where: { id: c.connectionId, tenantId: c.tenantId } });
  if (!conn || conn.status === 'DISCONNECTED' || !tokenOf(conn)) return pause(c, 'El número de WhatsApp se desconectó. Vuelve a conectarlo y reanuda la campaña.');
  const tpl = await prisma.waMetaTemplate.findUnique({ where: { id: c.templateId } });
  if (!tpl || tpl.status !== 'APPROVED') return pause(c, 'La plantilla ya no está aprobada en Meta.');

  const health = await phoneHealth(conn);
  if (health.quality === 'RED') return pause(c, 'Meta bajó la calidad del número a rojo. Pausamos para protegerlo.');

  // Limite diario de Meta para este numero (personas distintas en 24 h)
  let room = BATCH;
  if (health.dailyLimit != null) {
    const last24 = await prisma.campaignRecipient.count({ where: { campaign: { connectionId: conn.id }, sentAt: { gte: new Date(now.getTime() - DAY) } } });
    room = Math.min(room, health.dailyLimit - last24);
    if (room <= 0) return; // sigue mañana sola
  }
  // Limite del plan
  const quota = await campaignQuota(c.tenantId, now);
  if (quota.limit != null) {
    if (quota.used >= quota.limit) return pause(c, 'Se acabaron los contactos de campañas de tu plan este mes.');
    room = Math.min(room, quota.limit - quota.used);
  }

  const batch = await prisma.campaignRecipient.findMany({ where: { campaignId: c.id, status: 'PENDING' }, orderBy: { id: 'asc' }, take: room });
  if (batch.length === 0) {
    await prisma.campaign.update({ where: { id: c.id }, data: { status: 'DONE', finishedAt: now } });
    const sent = await prisma.campaignRecipient.count({ where: { campaignId: c.id, status: { in: ['SENT', 'DELIVERED', 'READ'] } } });
    await notifyUsers({ tenantId: c.tenantId, actorName: 'NIIX', userIds: [c.createdById], type: 'INBOX', title: `Campaña terminada: ${c.name}`, body: `Salió a ${sent.toLocaleString('es-MX')} personas. Mira quién la leyó y quién respondió.`, url: `/campanas/${c.id}` });
    changed(c.tenantId);
    return;
  }

  const shape = templateShape(tpl.components);
  for (const r of batch) {
    const claimed = await prisma.campaignRecipient.updateMany({ where: { id: r.id, status: 'PENDING' }, data: { status: 'SENDING' } });
    if (claimed.count === 0) continue;
    const values = Array.isArray(r.vars) ? (r.vars as string[]) : [];
    try {
      const externalId = await sendTemplateTo(
        conn,
        r.phone,
        {
          name: tpl.name,
          language: tpl.language,
          params: values,
          preview: fillTemplate(shape.body, shape.variables, values),
          extras: { paramNames: shape.named ? shape.variables : undefined, headerImage: c.headerImage ?? undefined },
        },
        r.name,
        { quiet: true }
      );
      await prisma.campaignRecipient.update({ where: { id: r.id }, data: { status: 'SENT', externalId, sentAt: new Date() } });
    } catch (e) {
      const message = e instanceof meta.MetaError || e instanceof InboxError ? e.message : 'No se pudo enviar';
      await prisma.campaignRecipient.update({ where: { id: r.id }, data: { status: 'FAILED', error: message.slice(0, 300) } });
      if (e instanceof meta.MetaError && e.code != null && STOP_CODES.has(e.code)) {
        await pause(c, `Meta detuvo el envío: ${message}`);
        break;
      }
    }
  }

  // Muchos fallos seguidos: se pausa para cuidar la calidad del numero
  const counts = await prisma.campaignRecipient.groupBy({ by: ['status'], where: { campaignId: c.id }, _count: true });
  const n = (s: string) => counts.find((x) => x.status === s)?._count ?? 0;
  const tried = n('SENT') + n('DELIVERED') + n('READ') + n('FAILED');
  if (tried >= 30 && n('FAILED') / tried > 0.3) {
    const fresh = await prisma.campaign.findUnique({ where: { id: c.id }, select: { status: true } });
    if (fresh?.status === 'SENDING') await pause(c, 'Muchos mensajes no se pudieron entregar. Revisa los fallidos antes de reanudar.');
  }
  await prisma.campaign.update({ where: { id: c.id }, data: { updatedAt: new Date() } });
  changed(c.tenantId);
}

// ─── Lo que llega de Meta ──────────────────────────────────────────────────

const RANK: Record<string, number> = { PENDING: 0, SENDING: 0, SENT: 1, DELIVERED: 2, READ: 3 };

/** Entregado / leido / fallido de un mensaje de campaña. */
export async function campaignStatus(tenantId: string, externalId: string, raw: string, error?: string) {
  const r = await prisma.campaignRecipient.findFirst({ where: { tenantId, externalId }, select: { id: true, status: true } });
  if (!r) return;
  const status = raw.toUpperCase();
  if (status === 'FAILED') await prisma.campaignRecipient.update({ where: { id: r.id }, data: { status: 'FAILED', error: (error ?? 'Meta no pudo entregarlo').slice(0, 300) } });
  else if ((RANK[status] ?? -1) > (RANK[r.status] ?? -1)) await prisma.campaignRecipient.update({ where: { id: r.id }, data: { status } });
  else return;
  changed(tenantId);
}

/** El cliente escribio: si venia de una campaña cuenta como respuesta; si pide BAJA, se da de baja. */
export async function campaignInbound(conn: Connection, from: string, body: string | null) {
  const key = last10(from);
  if (key.length !== 10) return;
  const since = new Date(Date.now() - 7 * DAY);
  const recent = await prisma.campaignRecipient.findMany({
    where: { tenantId: conn.tenantId, phone: { endsWith: key }, sentAt: { gte: since } },
    select: { id: true, repliedAt: true, leadId: true, sentAt: true, campaign: { select: { name: true, createdById: true } } },
    orderBy: { sentAt: 'desc' },
  });
  const optOut = isOptOut(body);
  const first = recent.filter((r) => !r.repliedAt);
  if (recent.length) {
    await prisma.campaignRecipient.updateMany({
      where: { id: { in: recent.map((r) => r.id) }, repliedAt: null },
      data: { repliedAt: new Date(), ...(optOut ? { optedOutAt: new Date() } : {}) },
    });
    changed(conn.tenantId);
  }
  // Primera respuesta (no BAJA): prospecto + asesor + aviso, para que nadie se quede sin atender
  if (!optOut && first.length) {
    const c = first[0].campaign;
    const claimed = await claimCampaignReply(conn, from, { campaignName: c.name, fallbackUserId: c.createdById, text: body }).catch((e) => {
      console.error('Campaign reply claim failed', e);
      return null;
    });
    if (claimed) await prisma.campaignRecipient.updateMany({ where: { id: { in: first.map((r) => r.id) }, leadId: null }, data: { leadId: claimed.leadId } });
  }
  if (!optOut) return;
  await prisma.waOptOut.upsert({
    where: { tenantId_phone: { tenantId: conn.tenantId, phone: key } },
    create: { tenantId: conn.tenantId, phone: key, source: /recibir/i.test(body ?? '') ? 'BUTTON' : 'KEYWORD' },
    update: {},
  });
  // Confirmacion (habla la agencia, nunca un bot)
  try {
    const conv = await prisma.inboxConversation.findFirst({
      where: { connectionId: conn.id, contact: { OR: [{ externalId: from }, { phone: { endsWith: key } }] } },
      orderBy: { lastMessageAt: 'desc' },
      select: { id: true },
    });
    if (conv) {
      await sendMessage(conv.id, { text: 'Listo, ya no te enviaremos promociones por aquí. Si necesitas algo de tu viaje, con gusto te atendemos en este mismo chat. 🙌' }, { userId: null, sender: 'AUTO' });
    }
  } catch (e) {
    console.error('Opt-out confirmation failed', e);
  }
}

/** Dar de baja o de alta un numero a mano (desde la ficha). */
export async function setOptOut(tenantId: string, phone: string, out: boolean) {
  const key = last10(phone);
  if (key.length !== 10) return;
  if (out) await prisma.waOptOut.upsert({ where: { tenantId_phone: { tenantId, phone: key } }, create: { tenantId, phone: key, source: 'MANUAL' }, update: {} });
  else await prisma.waOptOut.deleteMany({ where: { tenantId, phone: key } });
}

// ─── Ventas por campaña ────────────────────────────────────────────────────

/** Ventas de quienes recibieron la campaña (30 dias despues). Se guardan en la campaña. */
export async function refreshCampaignSales(campaignId: string): Promise<{ count: number; amount: number }> {
  const c = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { id: true, tenantId: true, startedAt: true, salesCount: true, salesAmount: true } });
  if (!c?.startedAt) return { count: 0, amount: 0 };
  const recipients = await prisma.campaignRecipient.findMany({
    where: { campaignId, sentAt: { not: null }, OR: [{ clientId: { not: null } }, { leadId: { not: null } }] },
    select: { id: true, clientId: true, leadId: true, sentAt: true, soldAt: true },
  });
  const sent = recipients.filter((r): r is typeof r & { sentAt: Date } => !!r.sentAt);
  if (!sent.length) return { count: 0, amount: 0 };
  const last = Math.max(...sent.map((r) => r.sentAt.getTime()));
  const clientIds = Array.from(new Set(sent.map((r) => r.clientId).filter((v): v is string => !!v)));
  const leadIds = Array.from(new Set(sent.map((r) => r.leadId).filter((v): v is string => !!v)));
  const sales = await prisma.booking.findMany({
    where: {
      tenantId: c.tenantId,
      type: 'SALE',
      status: { not: 'CANCELLED' },
      createdAt: { gte: c.startedAt, lte: new Date(last + SALES_WINDOW_DAYS * DAY) },
      OR: [...(clientIds.length ? [{ clientId: { in: clientIds } }] : []), ...(leadIds.length ? [{ leadId: { in: leadIds } }] : [])],
    },
    select: { id: true, clientId: true, leadId: true, totalPrice: true, createdAt: true },
  });
  const result = attributeSales(sent, sales);
  // Quien compro (para filtrar en el detalle)
  const soldIds = Array.from(result.soldAt.keys());
  const stale = sent.filter((r) => r.soldAt && !result.soldAt.has(r.id)).map((r) => r.id);
  if (stale.length) await prisma.campaignRecipient.updateMany({ where: { id: { in: stale } }, data: { soldAt: null } });
  for (const id of soldIds) {
    const r = sent.find((x) => x.id === id);
    const at = result.soldAt.get(id) ?? null;
    if (r && r.soldAt?.getTime() !== at?.getTime()) await prisma.campaignRecipient.update({ where: { id }, data: { soldAt: at } });
  }
  if (c.salesCount !== result.count || c.salesAmount !== result.amount) {
    await prisma.campaign.update({ where: { id: c.id }, data: { salesCount: result.count, salesAmount: result.amount, salesAt: new Date() } });
  } else {
    await prisma.campaign.update({ where: { id: c.id }, data: { salesAt: new Date() } });
  }
  return { count: result.count, amount: result.amount };
}

// Una vez por hora: las campañas de los ultimos 45 dias recalculan sus ventas
let lastSales = 0;
async function refreshRecentSales(now: Date) {
  if (now.getTime() - lastSales < 60 * 60_000) return;
  lastSales = now.getTime();
  const recent = await prisma.campaign.findMany({
    where: { startedAt: { gte: new Date(now.getTime() - (SALES_WINDOW_DAYS + 15) * DAY) }, status: { in: ['SENDING', 'PAUSED', 'DONE', 'CANCELLED'] } },
    select: { id: true, tenantId: true, salesCount: true },
    take: 500,
  });
  const touched = new Set<string>();
  for (const c of recent) {
    const r = await refreshCampaignSales(c.id).catch((e) => {
      console.error('Campaign sales refresh failed', c.id, e);
      return null;
    });
    if (r && r.count !== c.salesCount) touched.add(c.tenantId);
  }
  touched.forEach((t) => changed(t));
}

// ─── Crear plantillas desde NIIX ───────────────────────────────────────────

export interface TemplateImage {
  bytes: Uint8Array;
  mime: string;
  name: string;
}

/** Manda una plantilla nueva a Meta para su aprobacion y la deja guardada "en revision". */
export async function createTemplate(access: Access, d: TemplateDraft, image: TemplateImage | null): Promise<string> {
  const conn = await connectionFor(access, d.connectionId);
  const token = tokenOf(conn);
  if (!token || !conn.parentId) throw new CampaignError('Vuelve a conectar este número para crear plantillas.');
  const bodyError = templateBodyError(d.body);
  if (bodyError) throw new CampaignError(bodyError);
  if (d.headerType === 'TEXT' && !d.headerText) throw new CampaignError('Escribe el título o quítalo.');
  if (d.headerType === 'IMAGE' && !image) throw new CampaignError('Sube la imagen de la plantilla.');
  if (d.headerType === 'TEXT' && /\{\{/.test(d.headerText ?? '')) throw new CampaignError('El título no puede llevar variables.');
  const custom = draftVariables(d.body).filter((v) => !NAMED_VARS[v]);
  const missing = custom.find((v) => !d.examples?.[v]?.trim());
  if (missing) throw new CampaignError(`Escribe un ejemplo para {{${missing}}} (Meta lo pide para revisarla).`);

  const tenant = await prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { name: true } });
  const agency = tenant?.name ?? '';
  // La imagen: a Meta (para revisarla) y a nuestro almacenamiento (para usarla en las campañas)
  let handle: string | null = null;
  let headerImage: string | null = null;
  if (d.headerType === 'IMAGE' && image) {
    handle = await meta.waUploadHandle(token, image.bytes, image.mime, image.name);
    const key = `tenants/${access.tenantId}/general/${Date.now()}-${image.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60)}`;
    await putFile(key, image.bytes, image.mime);
    await addTenantStorage(access.tenantId, image.bytes.byteLength).catch(() => undefined);
    headerImage = getPublicFileUrl(key);
  }

  const name = templateNameFrom(d.title, Math.random().toString(36).slice(2, 8));
  const language = 'es_MX';
  const components = buildTemplateComponents(d, agency, handle);
  const res = await meta.waCreateTemplate(conn.parentId, token, { name, language, category: d.category, components });
  const vars = draftVariables(d.body);
  const params: CampaignParam[] = vars.map((v) => (NAMED_VARS[v] ? { source: NAMED_VARS[v].source } : { source: 'text', text: d.examples?.[v] ?? '' }));
  const t = await prisma.waMetaTemplate.upsert({
    where: { connectionId_name_language: { connectionId: conn.id, name, language } },
    create: {
      tenantId: access.tenantId,
      connectionId: conn.id,
      metaId: res.id,
      name,
      language,
      category: res.category,
      status: res.status,
      components: components as Prisma.InputJsonValue,
      createdById: access.userId,
      defaults: { params, ...(headerImage ? { headerImage } : {}) } as Prisma.InputJsonValue,
    },
    update: { metaId: res.id, status: res.status, category: res.category, components: components as Prisma.InputJsonValue },
  });
  changed(access.tenantId);
  // A veces Meta la aprueba al instante
  if (res.status === 'APPROVED') await templateDecided(t);
  return t.id;
}
