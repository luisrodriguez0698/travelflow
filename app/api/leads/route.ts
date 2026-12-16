import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prisma } from '@/lib/prisma';
import {
  LEAD_LIST_SELECT,
  actorName,
  canSeeAllLeads,
  leadFolio,
  leadInputSchema,
  leadScope,
  logLeadActivity,
  notifyAssigned,
  optDay,
  toListItem,
  validAssignee,
} from '@/lib/leads';

export const dynamic = 'force-dynamic';

const CLOSED_DAYS = 90; // Vendidos/perdidos que se muestran en el tablero

/** Prospectos visibles: abiertos + cerrados de los ultimos 90 dias. */
export async function GET() {
  try {
    const access = await requireAccess('prospectos');
    const since = new Date(Date.now() - CLOSED_DAYS * 86_400_000);
    const leads = await prisma.lead.findMany({
      where: {
        ...leadScope(access),
        OR: [{ stage: { in: ['NEW', 'CONTACTED', 'QUOTED', 'TO_BOOK'] } }, { stageChangedAt: { gte: since } }],
      },
      select: LEAD_LIST_SELECT,
      orderBy: [{ lastActivityAt: 'desc' }],
      take: 1000,
    });
    const ids = [...new Set(leads.map((l) => l.assignedTo).filter((x): x is string => !!x))];
    const users = await prisma.user.findMany({
      where: { tenantId: access.tenantId, id: { in: ids } },
      select: { id: true, name: true, email: true, avatar: true },
    });
    return NextResponse.json({
      leads: leads.map(toListItem),
      agents: users.map((u) => ({ id: u.id, name: u.name?.trim() || u.email.split('@')[0], avatar: u.avatar })),
      me: access.userId,
      canAssign: canSeeAllLeads(access),
      canCreate: access.can('prospectos', 'create'),
      canEdit: access.can('prospectos', 'edit'),
      canDelete: access.can('prospectos', 'delete'),
      canQuote: access.can('cotizaciones', 'create'),
      canSell: access.can('ventas', 'create'),
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading leads:', error);
    return NextResponse.json({ error: 'No se pudieron cargar los prospectos' }, { status: 500 });
  }
}

/** Alta de un prospecto. Sin "Asignar", queda a nombre de quien lo da de alta. */
export async function POST(request: NextRequest) {
  try {
    const access = await requireAccess('prospectos', 'create');
    const parsed = leadInputSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 });
    const d = parsed.data;

    let assignedTo: string | null = access.userId;
    if (canSeeAllLeads(access) && d.assignedTo !== undefined) {
      const a = await validAssignee(access.tenantId, d.assignedTo);
      if (!a.ok) return NextResponse.json({ error: a.error }, { status: 400 });
      assignedTo = a.userId;
    }
    const name = await actorName(access.userId);

    const lead = await prisma.$transaction(async (tx) => {
      const created = await tx.lead.create({
        data: {
          tenantId: access.tenantId,
          fullName: d.fullName,
          phone: d.phone,
          email: d.email,
          source: d.source,
          destination: d.destination,
          travelFrom: optDay(d.travelFrom) ?? null,
          travelTo: optDay(d.travelTo) ?? null,
          adults: d.adults ?? null,
          children: d.children ?? null,
          budget: d.budget ?? null,
          notes: d.notes,
          assignedTo,
          createdBy: access.userId,
          nextActionAt: optDay(d.nextActionAt) ?? null,
          nextActionNote: d.nextActionNote,
          whatsappOptIn: d.whatsappOptIn === true,
        },
        select: { id: true, fullName: true },
      });
      await logLeadActivity(tx, { tenantId: access.tenantId, leadId: created.id, type: 'CREATED', body: 'Dio de alta el prospecto', userId: access.userId, actorName: name });
      return created;
    });

    await notifyAssigned({ tenantId: access.tenantId, leadId: lead.id, leadName: lead.fullName, assignedTo, byUserId: access.userId, byName: name });
    return NextResponse.json({ id: lead.id, folio: leadFolio(lead.id) }, { status: 201 });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error creating lead:', error);
    return NextResponse.json({ error: 'No se pudo guardar el prospecto' }, { status: 500 });
  }
}
