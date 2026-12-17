import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { refreshCampaignSales } from '@/lib/campaigns';
import { campaignAccess, campaignErrorResponse } from '@/lib/campaigns-api';
import { funnel, monthKeyMx, SALES_WINDOW_DAYS } from '@/lib/campaigns-shared';
import { RESULT_KINDS, RESULT_RANGES, campaignResults, type CampaignResultInput, type ResultKind, type ResultRange } from '@/lib/campaign-results';

export const dynamic = 'force-dynamic';

const DAY = 86_400_000;
/** Ventas de campañas recientes: se recalculan si tienen mas de esto */
const SALES_STALE_MS = 30 * 60 * 1000;
const MAX_REFRESH = 8;

/** Tablero de resultados: ?range=30|90|365|all&kind=all|manual|auto */
export async function GET(request: NextRequest) {
  try {
    const access = await campaignAccess();
    const { searchParams } = new URL(request.url);
    const range = (Object.keys(RESULT_RANGES).includes(searchParams.get('range') || '') ? searchParams.get('range') : '90') as ResultRange;
    const kind = ((RESULT_KINDS as readonly string[]).includes(searchParams.get('kind') || '') ? searchParams.get('kind') : 'all') as ResultKind;
    const days = RESULT_RANGES[range];
    const since = days ? new Date(Date.now() - days * DAY) : null;

    const campaigns = await prisma.campaign.findMany({
      where: { tenantId: access.tenantId, startedAt: since ? { gte: since } : { not: null } },
      orderBy: { startedAt: 'desc' },
      take: 500,
      select: { id: true, name: true, startedAt: true, templateId: true, automationId: true, salesCount: true, salesAmount: true, salesAt: true },
    });

    // Ventas al dia: las campañas que todavia pueden sumar ventas y no se han revisado hace rato
    const now = Date.now();
    const stale = campaigns
      .filter((c) => c.startedAt && now - c.startedAt.getTime() < (SALES_WINDOW_DAYS + 15) * DAY && (!c.salesAt || now - c.salesAt.getTime() > SALES_STALE_MS))
      .slice(0, MAX_REFRESH);
    const fresh = new Map<string, { count: number; amount: number }>();
    await Promise.all(
      stale.map(async (c) => {
        try {
          fresh.set(c.id, await refreshCampaignSales(c.id));
        } catch (error) {
          console.error('Campaign results: sales refresh failed', c.id, error);
        }
      })
    );

    const ids = campaigns.map((c) => c.id);
    const [byStatus, replied, optedOut, templates, automations] = ids.length
      ? await Promise.all([
          prisma.campaignRecipient.groupBy({ by: ['campaignId', 'status'], where: { campaignId: { in: ids } }, _count: true }),
          prisma.campaignRecipient.groupBy({ by: ['campaignId'], where: { campaignId: { in: ids }, repliedAt: { not: null } }, _count: true }),
          prisma.campaignRecipient.groupBy({ by: ['campaignId'], where: { campaignId: { in: ids }, optedOutAt: { not: null } }, _count: true }),
          prisma.waMetaTemplate.findMany({ where: { id: { in: [...new Set(campaigns.map((c) => c.templateId))] } }, select: { id: true, name: true } }),
          prisma.campaignAutomation.findMany({
            where: { tenantId: access.tenantId, id: { in: [...new Set(campaigns.map((c) => c.automationId).filter((x): x is string => !!x))] } },
            select: { id: true, name: true },
          }),
        ])
      : [[], [], [], [], []];

    const counts = new Map<string, Record<string, number>>();
    for (const r of byStatus) counts.set(r.campaignId, { ...(counts.get(r.campaignId) ?? {}), [r.status]: r._count });
    for (const r of replied) counts.set(r.campaignId, { ...(counts.get(r.campaignId) ?? {}), REPLIED: r._count });
    const optOut = new Map(optedOut.map((r) => [r.campaignId, r._count]));
    const templateName = new Map(templates.map((t) => [t.id, t.name]));
    const automationName = new Map(automations.map((a) => [a.id, a.name]));

    const rows: CampaignResultInput[] = campaigns.map((c) => {
      const sales = fresh.get(c.id) ?? { count: c.salesCount, amount: c.salesAmount };
      return {
        id: c.id,
        name: c.name,
        month: monthKeyMx(c.startedAt ?? new Date()),
        startedAt: c.startedAt?.toISOString() ?? null,
        templateId: c.templateId,
        templateName: templateName.get(c.templateId) ?? 'Plantilla eliminada',
        automationId: c.automationId,
        automationName: c.automationId ? automationName.get(c.automationId) ?? 'Automática eliminada' : null,
        stats: funnel(counts.get(c.id)),
        optedOut: optOut.get(c.id) ?? 0,
        salesCount: sales.count,
        salesAmount: sales.amount,
      };
    });

    return NextResponse.json({ ...campaignResults(rows, range, kind), truncated: campaigns.length >= 500 });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudieron cargar los resultados');
  }
}
