// Campañas automaticas (servidor): cada dia, a su hora, arman la lista del dia
// (cumpleañeros, quienes regresaron hace X dias, o la preventa de una temporada) y
// crean una campaña normal: mismo envio por tandas, limites, bajas, seguimiento y ventas.

import type { CampaignAutomation, Prisma } from '@prisma/client';
import { prisma } from './prisma';
import type { Access } from './access';
import { notifyUsers } from './activity';
import { publishToTenant } from './realtime';
import { OPEN_STAGES } from './lead-rules';
import {
  CampaignError,
  campaignQuota,
  connectionFor,
  createCampaignRun,
  finalizeAudience,
  phoneHealth,
  type AudienceCandidate,
  type AudienceMember,
} from './campaigns';
import { MAX_AUDIENCE, templateShape, type AudienceSummary, type CampaignParam } from './campaigns-shared';
import {
  AUTOMATION_KINDS,
  automationDue,
  dayKeyMx,
  isBirthdayOn,
  nextRunDay,
  postTripConfigSchema,
  seasonConfigSchema,
  shiftDay,
  type AutomationDTO,
  type AutomationInput,
  type AutomationKind,
} from './automations-shared';

const DAY = 86_400_000;
const changed = (tenantId: string) => publishToTenant(tenantId, 'data-changed', { entity: 'campaigns' });

/** Inicio y fin (UTC) de un dia de Mexico. */
function mxDayRange(day: string): { gte: Date; lt: Date } {
  // Mexico (centro) es UTC-6 todo el año desde 2022
  const gte = new Date(`${day}T06:00:00Z`);
  return { gte, lt: new Date(gte.getTime() + DAY) };
}

// ─── A quien le toca hoy ───────────────────────────────────────────────────

async function candidatesFor(a: Pick<CampaignAutomation, 'tenantId' | 'kind' | 'config'>, today: string): Promise<AudienceCandidate[]> {
  const tenantId = a.tenantId;
  const lastTrip = { where: { status: { not: 'CANCELLED' } }, orderBy: { departureDate: 'desc' as const }, take: 1, select: { destination: { select: { name: true } } } };

  if (a.kind === 'BIRTHDAY') {
    const clients = await prisma.client.findMany({
      where: { tenantId, birthDate: { not: null }, phone: { not: null } },
      select: { id: true, fullName: true, phone: true, whatsappOptIn: true, birthDate: true, bookings: lastTrip },
      take: 50_000,
    });
    return clients
      .filter((c) => c.birthDate && isBirthdayOn(c.birthDate, today))
      .map((c) => ({ kind: 'client', phone: c.phone ?? '', name: c.fullName, clientId: c.id, leadId: null, destination: c.bookings[0]?.destination?.name ?? null, optIn: c.whatsappOptIn }));
  }

  if (a.kind === 'POST_TRIP') {
    const cfg = postTripConfigSchema.parse(a.config);
    const range = mxDayRange(shiftDay(today, -cfg.daysAfter));
    // Regreso ese dia (o, si no tiene regreso capturado, salida ese dia)
    const bookings = await prisma.booking.findMany({
      where: { tenantId, type: 'SALE', status: { not: 'CANCELLED' }, OR: [{ returnDate: range }, { returnDate: null, departureDate: range }] },
      select: { leadId: true, destination: { select: { name: true } }, client: { select: { id: true, fullName: true, phone: true, whatsappOptIn: true } } },
      take: 5_000,
    });
    return bookings.map((b) => ({
      kind: 'client',
      phone: b.client.phone ?? '',
      name: b.client.fullName,
      clientId: b.client.id,
      leadId: b.leadId,
      destination: b.destination?.name ?? null,
      optIn: b.client.whatsappOptIn,
    }));
  }

  // Preventa: quienes viajaron en esa temporada (por salida o por destino) y, si se pide, prospectos interesados en sus destinos
  const cfg = seasonConfigSchema.parse(a.config);
  const season = await prisma.season.findFirst({ where: { id: cfg.seasonId, tenantId }, select: { destinations: { select: { name: true } } } });
  if (!season) return [];
  const clients = await prisma.client.findMany({
    where: {
      tenantId,
      bookings: { some: { status: { not: 'CANCELLED' }, type: 'SALE', OR: [{ departure: { seasonId: cfg.seasonId } }, { destination: { seasonId: cfg.seasonId } }] } },
    },
    select: { id: true, fullName: true, phone: true, whatsappOptIn: true, bookings: lastTrip },
    take: 20_000,
  });
  const out: AudienceCandidate[] = clients.map((c) => ({
    kind: 'client',
    phone: c.phone ?? '',
    name: c.fullName,
    clientId: c.id,
    leadId: null,
    destination: c.bookings[0]?.destination?.name ?? null,
    optIn: c.whatsappOptIn,
  }));
  const names = season.destinations.map((d) => d.name.trim()).filter((n) => n.length >= 3);
  if (cfg.includeLeads && names.length) {
    const leads = await prisma.lead.findMany({
      where: { tenantId, stage: { in: OPEN_STAGES }, OR: names.map((n) => ({ destination: { contains: n, mode: 'insensitive' as const } })) },
      select: { id: true, fullName: true, phone: true, whatsappOptIn: true, destination: true, clientId: true, client: { select: { whatsappOptIn: true } } },
      take: 20_000,
    });
    for (const l of leads) {
      out.push({ kind: 'lead', phone: l.phone ?? '', name: l.fullName, clientId: l.clientId, leadId: l.id, destination: l.destination, optIn: l.whatsappOptIn || !!l.client?.whatsappOptIn });
    }
  }
  return out;
}

/** Lista de hoy (o de un dia) ya filtrada: permiso, bajas, repetidos y, en preventas, sin campaña reciente. */
export async function automationAudience(a: Pick<CampaignAutomation, 'tenantId' | 'kind' | 'config'>, day: string): Promise<{ members: AudienceMember[]; summary: AudienceSummary }> {
  const candidates = await candidatesFor(a, day);
  // Felicitar o dar seguimiento al viaje no se salta por haber recibido una promo; la preventa si
  return finalizeAudience(a.tenantId, candidates, { cooldown: a.kind === 'SEASON' });
}

// ─── Correr (cada minuto, desde el envio de campañas) ──────────────────────

async function finish(a: CampaignAutomation, result: string, opts: { notify?: boolean; disable?: boolean } = {}) {
  await prisma.campaignAutomation.update({ where: { id: a.id }, data: { lastResult: result, ...(opts.disable ? { enabled: false } : {}) } });
  if (opts.notify) {
    await notifyUsers({
      tenantId: a.tenantId,
      actorName: 'NIIX',
      userIds: [a.createdById],
      type: 'INBOX',
      title: `${opts.disable ? 'Automática detenida' : 'Automática'}: ${a.name}`,
      body: result,
      url: '/campanas/automaticas',
    }).catch(() => undefined);
  }
  changed(a.tenantId);
}

async function runOne(a: CampaignAutomation, now: Date) {
  const today = dayKeyMx(now);
  // Se aparta el dia antes de enviar: nunca corre dos veces el mismo dia
  const claimed = await prisma.campaignAutomation.updateMany({
    where: { id: a.id, enabled: true, OR: [{ lastRunDay: null }, { lastRunDay: { not: today } }] },
    data: { lastRunDay: today, lastRunAt: now },
  });
  if (!claimed.count) return;

  const conn = await prisma.channelConnection.findFirst({ where: { id: a.connectionId, tenantId: a.tenantId, status: { not: 'DISCONNECTED' } } });
  if (!conn) return finish(a, 'El número de WhatsApp se desconectó. Vuelve a conectarlo y actívala de nuevo.', { notify: true, disable: true });
  const tpl = await prisma.waMetaTemplate.findFirst({ where: { id: a.templateId, tenantId: a.tenantId } });
  if (!tpl || tpl.status !== 'APPROVED') return finish(a, 'La plantilla ya no está aprobada en Meta. Elige otra y actívala de nuevo.', { notify: true, disable: true });
  const health = await phoneHealth(conn, true);
  if (health.quality === 'RED') return finish(a, 'Hoy no salió: Meta bajó la calidad del número a rojo. Lo intentamos mañana.', { notify: true });

  const { members } = await automationAudience(a, today);
  if (!members.length) return finish(a, `${today}: hoy no le tocaba a nadie.`);

  let list = members.slice(0, MAX_AUDIENCE);
  const quota = await campaignQuota(a.tenantId, now);
  let skipped = members.length - list.length;
  if (quota.remaining != null && list.length > quota.remaining) {
    skipped += list.length - quota.remaining;
    list = list.slice(0, quota.remaining);
  }
  if (!list.length) return finish(a, `${today}: no salió, se acabaron los contactos de campañas del mes (${members.length} pendientes).`, { notify: true });

  const label = new Date(`${today}T12:00:00Z`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  await createCampaignRun({
    tenantId: a.tenantId,
    createdById: a.createdById,
    name: `${a.name} · ${label}`,
    connectionId: a.connectionId,
    templateId: a.templateId,
    params: (Array.isArray(a.params) ? a.params : []) as CampaignParam[],
    headerImage: a.headerImage,
    audience: { automation: a.kind, day: today },
    members: list,
    scheduledAt: null,
    automationId: a.id,
  });
  await finish(
    a,
    `${today}: salió a ${list.length.toLocaleString('es-MX')} persona${list.length === 1 ? '' : 's'}${skipped ? ` (${skipped} sin enviar por el límite del mes)` : ''}.`,
    { notify: skipped > 0 }
  );
}

let lastCheck = 0;
/** Revisa las automaticas activas (una vez por minuto como mucho). */
export async function runAutomations(now = new Date()): Promise<void> {
  if (now.getTime() - lastCheck < 55_000) return;
  lastCheck = now.getTime();
  const today = dayKeyMx(now);
  const pending = await prisma.campaignAutomation.findMany({
    where: { enabled: true, OR: [{ lastRunDay: null }, { lastRunDay: { not: today } }] },
    take: 200,
  });
  for (const a of pending) {
    if (!automationDue(a, now)) continue;
    await runOne(a, now).catch((e) => console.error('Automation failed', a.id, e));
  }
}

// ─── Guardar ───────────────────────────────────────────────────────────────

async function validate(access: Access, input: AutomationInput) {
  const conn = await connectionFor(access, input.connectionId);
  const tpl = await prisma.waMetaTemplate.findFirst({ where: { id: input.templateId, tenantId: access.tenantId, connectionId: conn.id } });
  if (!tpl) throw new CampaignError('Esa plantilla no existe en este número.');
  if (input.enabled && tpl.status !== 'APPROVED') throw new CampaignError('La plantilla aún no está aprobada por Meta: guárdala apagada y actívala cuando la aprueben.');
  const shape = templateShape(tpl.components);
  if (!shape.supported) throw new CampaignError(shape.unsupportedReason ?? 'Esta plantilla no se puede usar.');
  if (input.params.length !== shape.variables.length) throw new CampaignError('Llena todas las variables de la plantilla.');
  if (input.params.some((p) => p.source === 'text' && !p.text?.trim())) throw new CampaignError('Escribe el texto fijo de cada variable.');
  if (shape.header.format === 'IMAGE' && !input.headerImage) throw new CampaignError('Esta plantilla lleva una imagen arriba: súbela.');
  if (input.kind === 'SEASON') {
    const cfg = seasonConfigSchema.parse(input.config);
    const season = await prisma.season.findFirst({ where: { id: cfg.seasonId, tenantId: access.tenantId }, select: { id: true } });
    if (!season) throw new CampaignError('Esa temporada no existe.');
    if (!cfg.yearly && cfg.sendDay < dayKeyMx()) throw new CampaignError('La fecha de la preventa ya pasó.');
  }
  return { config: (input.kind === 'POST_TRIP' ? postTripConfigSchema.parse(input.config) : input.kind === 'SEASON' ? seasonConfigSchema.parse(input.config) : {}) as Prisma.InputJsonValue };
}

export async function saveAutomation(access: Access, input: AutomationInput, id?: string): Promise<string> {
  const { config } = await validate(access, input);
  const data = {
    kind: input.kind,
    name: input.name,
    enabled: input.enabled,
    connectionId: input.connectionId,
    templateId: input.templateId,
    params: input.params as Prisma.InputJsonValue,
    headerImage: input.headerImage,
    sendHour: input.sendHour,
    config,
  };
  let savedId: string;
  if (id) {
    const res = await prisma.campaignAutomation.updateMany({ where: { id, tenantId: access.tenantId }, data: { ...data, lastResult: null } });
    if (!res.count) throw new CampaignError('Esa automática ya no existe.', 404);
    savedId = id;
  } else {
    if ((await prisma.campaignAutomation.count({ where: { tenantId: access.tenantId } })) >= 30) throw new CampaignError('Máximo 30 automáticas por agencia.');
    savedId = (await prisma.campaignAutomation.create({ data: { ...data, tenantId: access.tenantId, createdById: access.userId } })).id;
  }
  changed(access.tenantId);
  return savedId;
}

export async function setAutomationEnabled(access: Access, id: string, enabled: boolean) {
  const a = await prisma.campaignAutomation.findFirst({ where: { id, tenantId: access.tenantId } });
  if (!a) throw new CampaignError('Esa automática ya no existe.', 404);
  if (enabled) {
    const tpl = await prisma.waMetaTemplate.findFirst({ where: { id: a.templateId, tenantId: access.tenantId }, select: { status: true } });
    if (tpl?.status !== 'APPROVED') throw new CampaignError('La plantilla aún no está aprobada por Meta.');
    const conn = await prisma.channelConnection.findFirst({ where: { id: a.connectionId, tenantId: access.tenantId, status: { not: 'DISCONNECTED' } }, select: { id: true } });
    if (!conn) throw new CampaignError('El número de WhatsApp está desconectado.');
  }
  await prisma.campaignAutomation.update({ where: { id }, data: { enabled, ...(enabled ? { lastResult: null } : {}) } });
  changed(access.tenantId);
}

export async function deleteAutomation(access: Access, id: string) {
  const res = await prisma.campaignAutomation.deleteMany({ where: { id, tenantId: access.tenantId } });
  if (!res.count) throw new CampaignError('Esa automática ya no existe.', 404);
  changed(access.tenantId);
}

// ─── Mostrar ───────────────────────────────────────────────────────────────

export async function listAutomations(tenantId: string, now = new Date()): Promise<AutomationDTO[]> {
  const rows = await prisma.campaignAutomation.findMany({ where: { tenantId }, orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }] });
  if (!rows.length) return [];
  const since = new Date(now.getTime() - 90 * DAY);
  const [templates, runs] = await Promise.all([
    prisma.waMetaTemplate.findMany({ where: { id: { in: rows.map((r) => r.templateId) } }, select: { id: true, name: true } }),
    prisma.campaign.findMany({
      where: { tenantId, automationId: { in: rows.map((r) => r.id) }, createdAt: { gte: since } },
      select: { id: true, automationId: true, salesCount: true, salesAmount: true },
    }),
  ]);
  const runIds = runs.map((r) => r.id);
  const [byStatus, replied] = runIds.length
    ? await Promise.all([
        prisma.campaignRecipient.groupBy({ by: ['campaignId', 'status'], where: { campaignId: { in: runIds } }, _count: true }),
        prisma.campaignRecipient.groupBy({ by: ['campaignId'], where: { campaignId: { in: runIds }, repliedAt: { not: null } }, _count: true }),
      ])
    : [[], []];
  const autoOf = new Map(runs.map((r) => [r.id, r.automationId]));
  const tplName = new Map(templates.map((t) => [t.id, t.name]));
  return rows.map((a) => {
    const mine = runs.filter((r) => r.automationId === a.id);
    const st = byStatus.filter((s) => autoOf.get(s.campaignId) === a.id);
    const n = (k: string[]) => st.filter((s) => k.includes(s.status)).reduce((x, s) => x + s._count, 0);
    return {
      id: a.id,
      kind: (a.kind in AUTOMATION_KINDS ? a.kind : 'BIRTHDAY') as AutomationKind,
      name: a.name,
      enabled: a.enabled,
      connectionId: a.connectionId,
      templateId: a.templateId,
      templateName: tplName.get(a.templateId) ?? null,
      params: (Array.isArray(a.params) ? a.params : []) as CampaignParam[],
      headerImage: a.headerImage,
      sendHour: a.sendHour,
      config: (a.config ?? {}) as Record<string, unknown>,
      lastRunAt: a.lastRunAt?.toISOString() ?? null,
      lastResult: a.lastResult,
      nextRun: a.enabled ? nextRunDay(a, now) : null,
      totals: {
        runs: mine.length,
        sent: n(['SENT', 'DELIVERED', 'READ']),
        read: n(['READ']),
        replied: replied.filter((r) => autoOf.get(r.campaignId) === a.id).reduce((x, r) => x + r._count, 0),
        sales: mine.reduce((x, r) => x + r.salesCount, 0),
        amount: mine.reduce((x, r) => x + r.salesAmount, 0),
      },
    };
  });
}

/** Cuantos recibirian la proxima vez (vista previa al configurar). */
export async function previewAutomation(access: Access, input: Pick<AutomationInput, 'kind' | 'config'>): Promise<{ day: string | null; summary: AudienceSummary }> {
  const kind = input.kind;
  const config = kind === 'POST_TRIP' ? postTripConfigSchema.parse(input.config) : kind === 'SEASON' ? seasonConfigSchema.parse(input.config) : {};
  if (kind === 'SEASON') {
    const season = await prisma.season.findFirst({ where: { id: (config as { seasonId: string }).seasonId, tenantId: access.tenantId }, select: { id: true } });
    if (!season) throw new CampaignError('Esa temporada no existe.');
  }
  const day = nextRunDay({ kind, sendHour: 9, lastRunDay: null, config }) ?? dayKeyMx();
  const { summary } = await automationAudience({ tenantId: access.tenantId, kind, config: config as Prisma.JsonValue }, day);
  return { day, summary };
}
