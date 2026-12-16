import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { Access } from '@/lib/access';
import { notifyUsers } from '@/lib/activity';
import {
  LEAD_SOURCES,
  LEAD_STAGES,
  LOST_REASONS,
  OPEN_STAGES,
  leadFolio,
  type LeadActivityType,
  type LeadListItem,
  type LeadStage,
  type LostReason,
  type LeadSource,
} from '@/lib/lead-rules';

export * from '@/lib/lead-rules';

// ─── Quien ve que ───
// Con "Asignar" (prospectos:assign) se ven todos; sin el, solo los asignados a
// la persona y los que dio de alta sin asignar a nadie.

export const canSeeAllLeads = (access: Access) => access.can('prospectos', 'assign');

export function leadScope(access: Access): Prisma.LeadWhereInput {
  if (canSeeAllLeads(access)) return { tenantId: access.tenantId };
  return {
    tenantId: access.tenantId,
    AND: [{ OR: [{ assignedTo: access.userId }, { createdBy: access.userId, assignedTo: null }] }],
  };
}

// ─── Validacion ───
const dayStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');
const optText = (max: number) =>
  z
    .string()
    .max(max)
    .nullish()
    .transform((v) => (v && v.trim() ? v.trim() : null));

export const leadInputSchema = z.object({
  fullName: z.string().trim().min(2, 'Escribe el nombre').max(120),
  phone: optText(30),
  email: z
    .string()
    .trim()
    .max(160)
    .email('Correo inválido')
    .nullish()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  source: z.enum(Object.keys(LEAD_SOURCES) as [LeadSource, ...LeadSource[]]).default('OTHER'),
  destination: optText(120),
  travelFrom: dayStr.nullish(),
  travelTo: dayStr.nullish(),
  adults: z.number().int().min(0).max(999).nullish(),
  children: z.number().int().min(0).max(999).nullish(),
  budget: z.number().min(0).max(100_000_000).nullish(),
  notes: optText(4000),
  assignedTo: z.string().min(1).nullish(),
  nextActionAt: dayStr.nullish(),
  nextActionNote: optText(200),
  /** Acepta promociones por WhatsApp (campañas) */
  whatsappOptIn: z.boolean().optional(),
});
export type LeadInput = z.infer<typeof leadInputSchema>;

/** Cambios parciales: cualquier campo del alta, mas etapa y motivo de perdida */
export const leadPatchSchema = leadInputSchema.partial().extend({
  stage: z.enum(Object.keys(LEAD_STAGES) as [LeadStage, ...LeadStage[]]).optional(),
  lostReason: z.enum(Object.keys(LOST_REASONS) as [LostReason, ...LostReason[]]).nullish(),
  lostNote: optText(500),
});

/** "2026-12-10" -> 12:00 de Mexico (no se corre de dia por la zona horaria) */
export const dayToDate = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 18));
};
export const optDay = (v: string | null | undefined) => (v === undefined ? undefined : v ? dayToDate(v) : null);

// ─── Lectura ───
export const LEAD_LIST_SELECT = {
  id: true,
  fullName: true,
  phone: true,
  email: true,
  source: true,
  stage: true,
  destination: true,
  travelFrom: true,
  travelTo: true,
  adults: true,
  children: true,
  budget: true,
  notes: true,
  assignedTo: true,
  nextActionAt: true,
  nextActionNote: true,
  lostReason: true,
  lostNote: true,
  clientId: true,
  whatsappOptIn: true,
  stageChangedAt: true,
  lastActivityAt: true,
  createdAt: true,
  bookings: { select: { type: true, totalPrice: true, status: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
} satisfies Prisma.LeadSelect;

type LeadRow = Prisma.LeadGetPayload<{ select: typeof LEAD_LIST_SELECT }>;

export function toListItem(l: LeadRow): LeadListItem {
  const live = l.bookings.filter((b) => b.status !== 'CANCELLED');
  const sale = live.find((b) => b.type === 'SALE');
  return {
    id: l.id,
    folio: leadFolio(l.id),
    fullName: l.fullName,
    phone: l.phone,
    email: l.email,
    source: (l.source in LEAD_SOURCES ? l.source : 'OTHER') as LeadSource,
    stage: (l.stage in LEAD_STAGES ? l.stage : 'NEW') as LeadStage,
    destination: l.destination,
    travelFrom: l.travelFrom?.toISOString() ?? null,
    travelTo: l.travelTo?.toISOString() ?? null,
    adults: l.adults,
    children: l.children,
    budget: l.budget,
    notes: l.notes,
    assignedTo: l.assignedTo,
    nextActionAt: l.nextActionAt?.toISOString() ?? null,
    nextActionNote: l.nextActionNote,
    lostReason: (l.lostReason && l.lostReason in LOST_REASONS ? l.lostReason : null) as LostReason | null,
    lostNote: l.lostNote,
    clientId: l.clientId,
    whatsappOptIn: l.whatsappOptIn,
    quotes: live.filter((b) => b.type === 'QUOTATION').length,
    sales: live.filter((b) => b.type === 'SALE').length,
    amount: (sale ?? live[0])?.totalPrice ?? null,
    stageChangedAt: l.stageChangedAt.toISOString(),
    lastActivityAt: l.lastActivityAt.toISOString(),
    createdAt: l.createdAt.toISOString(),
  };
}

// ─── Escritura ───
export async function actorName(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
  return u?.name?.trim() || u?.email.split('@')[0] || 'Alguien';
}

type Db = Pick<typeof prisma, 'lead' | 'leadActivity'>;

export async function logLeadActivity(
  db: Db,
  input: { tenantId: string; leadId: string; type: LeadActivityType; body: string; userId?: string | null; actorName?: string | null }
) {
  await db.leadActivity.create({
    data: {
      tenantId: input.tenantId,
      leadId: input.leadId,
      type: input.type,
      body: input.body.slice(0, 4000),
      userId: input.userId ?? null,
      actorName: input.actorName ?? null,
    },
  });
  await db.lead.update({ where: { id: input.leadId }, data: { lastActivityAt: new Date() } });
}

/** Agente valido para asignar (usuario activo de la agencia) o error. */
export async function validAssignee(tenantId: string, userId: string | null | undefined) {
  if (!userId) return { ok: true as const, userId: null };
  const u = await prisma.user.findFirst({ where: { id: userId, tenantId, deletedAt: null, isActive: true }, select: { id: true, name: true, email: true } });
  if (!u) return { ok: false as const, error: 'Agente no válido' };
  return { ok: true as const, userId: u.id, name: u.name?.trim() || u.email.split('@')[0] };
}

/** Avisa a quien le asignaron el prospecto (si no es quien lo asigno). */
export async function notifyAssigned(input: { tenantId: string; leadId: string; leadName: string; assignedTo: string | null; byUserId: string | null; byName: string }) {
  if (!input.assignedTo || input.assignedTo === input.byUserId) return;
  await notifyUsers({
    tenantId: input.tenantId,
    userIds: [input.assignedTo],
    actorName: input.byName,
    type: 'LEAD',
    title: 'Te asignaron un prospecto',
    body: `${input.leadName} · ${leadFolio(input.leadId)}`,
    url: `/leads?id=${input.leadId}`,
  });
}

// ─── Enlace con cotizaciones y ventas ───
const money = (n: number) => `$${n.toLocaleString('es-MX', { maximumFractionDigits: 2 })}`;

/**
 * Liga una cotizacion/venta recien creada con su prospecto y lo avanza de etapa:
 * cotizacion -> Cotizado (si iba antes), venta -> Vendido. Nunca lanza error:
 * un fallo aqui no debe tumbar la venta.
 */
export async function linkBookingToLead(
  access: Access,
  leadId: unknown,
  booking: { id: string; type: 'SALE' | 'QUOTATION'; totalPrice: number; clientId: string }
) {
  try {
    if (typeof leadId !== 'string' || !leadId || !access.can('prospectos')) return;
    const lead = await prisma.lead.findFirst({ where: { id: leadId, ...leadScope(access) }, select: { id: true, stage: true, clientId: true, tenantId: true } });
    if (!lead) return;
    const name = await actorName(access.userId);
    const isSale = booking.type === 'SALE';
    const advance = isSale ? lead.stage !== 'WON' : ['NEW', 'CONTACTED'].includes(lead.stage);
    await prisma.$transaction(async (tx) => {
      await tx.booking.update({ where: { id: booking.id }, data: { leadId: lead.id } });
      await tx.lead.update({
        where: { id: lead.id },
        data: {
          clientId: lead.clientId ?? booking.clientId,
          ...(advance && {
            stage: isSale ? 'WON' : 'QUOTED',
            stageChangedAt: new Date(),
            ...(isSale && { wonAt: new Date(), lostAt: null, lostReason: null, lostNote: null, nextActionAt: null, nextActionNote: null }),
          }),
        },
      });
      await logLeadActivity(tx, {
        tenantId: lead.tenantId,
        leadId: lead.id,
        type: isSale ? 'SALE' : 'QUOTE',
        body: `${isSale ? 'Venta registrada' : 'Cotización creada'} por ${money(booking.totalPrice)}`,
        userId: access.userId,
        actorName: name,
      });
    });
  } catch (error) {
    console.error('Lead link error:', error);
  }
}

/** Una cotizacion ligada a un prospecto se convirtio en venta: el prospecto pasa a Vendido. */
export async function markLeadWonFromBooking(bookingId: string, userId: string) {
  try {
    const b = await prisma.booking.findUnique({ where: { id: bookingId }, select: { leadId: true, totalPrice: true, tenantId: true } });
    if (!b?.leadId) return;
    const lead = await prisma.lead.findFirst({ where: { id: b.leadId, tenantId: b.tenantId }, select: { id: true, stage: true } });
    if (!lead) return;
    const name = await actorName(userId);
    await prisma.$transaction(async (tx) => {
      if (lead.stage !== 'WON') {
        await tx.lead.update({
          where: { id: lead.id },
          data: { stage: 'WON', stageChangedAt: new Date(), wonAt: new Date(), lostAt: null, lostReason: null, lostNote: null, nextActionAt: null, nextActionNote: null },
        });
      }
      await logLeadActivity(tx, { tenantId: b.tenantId, leadId: lead.id, type: 'SALE', body: `La cotización se convirtió en venta por ${money(b.totalPrice)}`, userId, actorName: name });
    });
  } catch (error) {
    console.error('Lead won error:', error);
  }
}

export const isOpenStage = (stage: string) => (OPEN_STAGES as string[]).includes(stage);
