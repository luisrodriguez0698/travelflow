import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { campaignConnections, campaignQuota } from '@/lib/campaigns';
import { listAutomations, previewAutomation, saveAutomation } from '@/lib/campaign-automations';
import { campaignAccess, campaignErrorResponse } from '@/lib/campaigns-api';
import { templateShape, type CampaignParam } from '@/lib/campaigns-shared';
import { AUTOMATION_KIND_KEYS, automationInputSchema, type AutomationKind } from '@/lib/automations-shared';

export const dynamic = 'force-dynamic';

// Automaticas de la agencia + lo necesario para configurarlas
export async function GET() {
  try {
    const access = await campaignAccess();
    const conns = await campaignConnections(access);
    const [automations, templates, seasons, tenant, quota] = await Promise.all([
      listAutomations(access.tenantId),
      prisma.waMetaTemplate.findMany({ where: { tenantId: access.tenantId, connectionId: { in: conns.map((c) => c.id) } }, orderBy: { name: 'asc' } }),
      prisma.season.findMany({
        where: { tenantId: access.tenantId },
        select: { id: true, name: true, color: true, departures: { where: { departureDate: { gte: new Date() } }, orderBy: { departureDate: 'asc' }, take: 1, select: { departureDate: true } } },
        orderBy: { name: 'asc' },
      }),
      prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { name: true } }),
      campaignQuota(access.tenantId),
    ]);
    return NextResponse.json({
      automations,
      agency: tenant?.name ?? '',
      connections: conns.map((c) => ({ id: c.id, label: c.displayName ?? 'WhatsApp', isDefault: c.isDefault })),
      templates: templates.map((t) => ({
        id: t.id,
        connectionId: t.connectionId,
        name: t.name,
        category: t.category,
        status: t.status,
        shape: templateShape(t.components),
        defaults: (t.defaults ?? null) as { params?: CampaignParam[]; headerImage?: string } | null,
      })),
      seasons: seasons.map((s) => ({ id: s.id, name: s.name, color: s.color, nextDeparture: s.departures[0]?.departureDate.toISOString() ?? null })),
      quota,
      canEdit: access.can('campanas', 'edit'),
    });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudieron cargar las automáticas');
  }
}

const previewSchema = z.object({
  action: z.literal('preview'),
  kind: z.enum(AUTOMATION_KIND_KEYS as [AutomationKind, ...AutomationKind[]]),
  config: z.record(z.unknown()),
});

// Crear una automatica, o ver a cuantos les tocaria (action: 'preview')
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (body?.action === 'preview') {
      const access = await campaignAccess('create');
      if (!rateLimit(`automation-preview:${access.userId}`, 60, 60_000).allowed) return NextResponse.json({ error: 'Vas muy rápido.' }, { status: 429 });
      const input = previewSchema.parse(body);
      return NextResponse.json(await previewAutomation(access, input));
    }
    const access = await campaignAccess('edit');
    const input = automationInputSchema.parse(body);
    const id = await saveAutomation(access, input);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudo guardar la automática');
  }
}
