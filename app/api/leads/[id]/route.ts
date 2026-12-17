import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prisma } from '@/lib/prisma';
import { tenantPublicBase } from '@/lib/custom-domain';
import {
  ACTIVITY_TYPES,
  LEAD_LIST_SELECT,
  LEAD_STAGES,
  LOST_REASONS,
  actorName,
  canSeeAllLeads,
  leadPatchSchema,
  leadScope,
  logLeadActivity,
  notifyAssigned,
  optDay,
  toListItem,
  validAssignee,
  type LeadActivityType,
  type LeadDetail,
} from '@/lib/leads';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Detalle: datos, linea de tiempo y cotizaciones/ventas ligadas. */
export async function GET(request: NextRequest, props: Ctx) {
  const params = await props.params;
  try {
    const access = await requireAccess('prospectos');
    const { id } = params;
    const lead = await prisma.lead.findFirst({
      where: { id, ...leadScope(access) },
      select: {
        ...LEAD_LIST_SELECT,
        activities: { orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, type: true, body: true, actorName: true, createdAt: true } },
      },
    });
    if (!lead) return NextResponse.json({ error: 'Prospecto no encontrado' }, { status: 404 });

    // Cotizaciones y ventas: solo las que la persona puede ver
    const types = [...(access.can('ventas') ? ['SALE'] : []), ...(access.can('cotizaciones') ? ['QUOTATION'] : [])];
    const bookings = types.length
      ? await prisma.booking.findMany({
          where: { leadId: lead.id, type: { in: types }, ...access.bookingScope },
          select: {
            id: true,
            type: true,
            totalPrice: true,
            status: true,
            createdAt: true,
            shareViews: true,
            shareLastViewedAt: true,
            quoteAcceptedAt: true,
            expirationDate: true,
            shareEnabled: true,
            shareToken: true,
            destination: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const tenant = bookings.some((b) => b.type === 'QUOTATION' && b.shareEnabled && b.shareToken)
      ? await prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { id: true, customDomain: true, customDomainVerifiedAt: true } })
      : null;
    const publicBase = tenant ? await tenantPublicBase(tenant, request.nextUrl.origin) : null;

    const detail: LeadDetail = {
      ...toListItem(lead),
      activities: lead.activities.map((a) => ({
        id: a.id,
        type: (a.type in ACTIVITY_TYPES ? a.type : 'NOTE') as LeadActivityType,
        body: a.body,
        actorName: a.actorName,
        createdAt: a.createdAt.toISOString(),
      })),
      bookings: bookings.map((b) => ({
        id: b.id,
        type: b.type === 'SALE' ? 'SALE' : 'QUOTATION',
        folio: b.id.slice(-8).toUpperCase(),
        totalPrice: b.totalPrice,
        status: b.status,
        destination: b.destination?.name ?? null,
        createdAt: b.createdAt.toISOString(),
        views: b.shareViews,
        lastViewedAt: b.shareLastViewedAt?.toISOString() ?? null,
        acceptedAt: b.quoteAcceptedAt?.toISOString() ?? null,
        expirationDate: b.expirationDate?.toISOString() ?? null,
        // Link de la cotizacion para el cliente (para las plantillas de WhatsApp)
        shareUrl: b.type === 'QUOTATION' && b.shareEnabled && b.shareToken && publicBase ? `${publicBase}/c/${b.shareToken}` : null,
      })),
    };
    return NextResponse.json(detail);
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading lead:', error);
    return NextResponse.json({ error: 'No se pudo cargar el prospecto' }, { status: 500 });
  }
}

const dayLabel = (d: Date | null) => (d ? d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' }) : '');

/** Editar datos, mover de etapa, asignar o fijar el siguiente paso. */
export async function PATCH(request: NextRequest, props: Ctx) {
  const params = await props.params;
  try {
    const access = await requireAccess('prospectos', 'edit');
    const { id } = params;
    const parsed = leadPatchSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 });
    const d = parsed.data;

    const lead = await prisma.lead.findFirst({ where: { id, ...leadScope(access) } });
    if (!lead) return NextResponse.json({ error: 'Prospecto no encontrado' }, { status: 404 });
    const name = await actorName(access.userId);
    const logs: { type: LeadActivityType; body: string }[] = [];

    // Asignacion
    let assignedTo: string | null | undefined;
    let assigneeName: string | undefined;
    if (d.assignedTo !== undefined && d.assignedTo !== lead.assignedTo) {
      if (!canSeeAllLeads(access)) return NextResponse.json({ error: 'No tienes permiso para asignar prospectos' }, { status: 403 });
      const a = await validAssignee(access.tenantId, d.assignedTo);
      if (!a.ok) return NextResponse.json({ error: a.error }, { status: 400 });
      assignedTo = a.userId;
      assigneeName = 'name' in a ? a.name : undefined;
      logs.push({ type: 'ASSIGN', body: assignedTo ? `Asignó el prospecto a ${assigneeName}` : 'Quitó la asignación' });
    }

    // Etapa
    let stageData = {};
    if (d.stage && d.stage !== lead.stage) {
      if (d.stage === 'LOST' && !d.lostReason) return NextResponse.json({ error: 'Elige el motivo por el que se perdió' }, { status: 400 });
      const now = new Date();
      stageData = {
        stage: d.stage,
        stageChangedAt: now,
        wonAt: d.stage === 'WON' ? now : null,
        lostAt: d.stage === 'LOST' ? now : null,
        lostReason: d.stage === 'LOST' ? d.lostReason : null,
        lostNote: d.stage === 'LOST' ? (d.lostNote ?? null) : null,
        // Cerrado: ya no hay siguiente paso
        ...((d.stage === 'LOST' || d.stage === 'WON') && { nextActionAt: null, nextActionNote: null }),
      };
      const from = LEAD_STAGES[lead.stage as keyof typeof LEAD_STAGES]?.label ?? lead.stage;
      const reason = d.stage === 'LOST' && d.lostReason ? ` · ${LOST_REASONS[d.lostReason].label}${d.lostNote ? `: ${d.lostNote}` : ''}` : '';
      logs.push({ type: 'STAGE', body: `${from} → ${LEAD_STAGES[d.stage].label}${reason}` });
    } else if (lead.stage === 'LOST' && (d.lostReason !== undefined || d.lostNote !== undefined)) {
      stageData = { ...(d.lostReason && { lostReason: d.lostReason }), ...(d.lostNote !== undefined && { lostNote: d.lostNote }) };
    }

    const nextAt = optDay(d.nextActionAt);
    if (nextAt !== undefined || d.nextActionNote !== undefined) {
      const changedDate = nextAt !== undefined && (nextAt?.getTime() ?? null) !== (lead.nextActionAt?.getTime() ?? null);
      if (changedDate && nextAt) logs.push({ type: 'NOTE', body: `Siguiente paso: ${dayLabel(nextAt)}${d.nextActionNote ? ` · ${d.nextActionNote}` : ''}` });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.lead.update({
        where: { id: lead.id },
        data: {
          ...(d.fullName !== undefined && { fullName: d.fullName }),
          ...(d.phone !== undefined && { phone: d.phone }),
          ...(d.email !== undefined && { email: d.email }),
          ...(d.source !== undefined && { source: d.source }),
          ...(d.destination !== undefined && { destination: d.destination }),
          ...(d.travelFrom !== undefined && { travelFrom: optDay(d.travelFrom) }),
          ...(d.travelTo !== undefined && { travelTo: optDay(d.travelTo) }),
          ...(d.adults !== undefined && { adults: d.adults }),
          ...(d.children !== undefined && { children: d.children }),
          ...(d.budget !== undefined && { budget: d.budget }),
          ...(d.notes !== undefined && { notes: d.notes }),
          ...(nextAt !== undefined && { nextActionAt: nextAt }),
          ...(d.nextActionNote !== undefined && { nextActionNote: d.nextActionNote }),
          ...(d.whatsappOptIn !== undefined && { whatsappOptIn: d.whatsappOptIn }),
          ...(assignedTo !== undefined && { assignedTo }),
          ...stageData,
        },
        select: LEAD_LIST_SELECT,
      });
      for (const l of logs) await logLeadActivity(tx, { tenantId: access.tenantId, leadId: lead.id, ...l, userId: access.userId, actorName: name });
      return u;
    });

    if (assignedTo !== undefined) {
      await notifyAssigned({ tenantId: access.tenantId, leadId: lead.id, leadName: updated.fullName, assignedTo, byUserId: access.userId, byName: name });
    }
    return NextResponse.json(toListItem(updated));
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error updating lead:', error);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }
}

/** Eliminar (sus cotizaciones y ventas se conservan, solo pierden el enlace). */
export async function DELETE(_req: NextRequest, props: Ctx) {
  const params = await props.params;
  try {
    const access = await requireAccess('prospectos', 'delete');
    const { id } = params;
    const lead = await prisma.lead.findFirst({ where: { id, ...leadScope(access) }, select: { id: true } });
    if (!lead) return NextResponse.json({ error: 'Prospecto no encontrado' }, { status: 404 });
    await prisma.lead.delete({ where: { id: lead.id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error deleting lead:', error);
    return NextResponse.json({ error: 'No se pudo eliminar' }, { status: 500 });
  }
}
