import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { publishToTenant } from '@/lib/realtime';
import { CampaignError, campaignQuota, refreshCampaignSales, runCampaigns } from '@/lib/campaigns';
import { campaignAccess, campaignErrorResponse } from '@/lib/campaigns-api';
import { PARAM_SOURCES, estimateCostMxn, fillTemplate, funnel, templateShape, type CampaignParam } from '@/lib/campaigns-shared';

export const dynamic = 'force-dynamic';

const FILTERS = ['all', 'replied', 'sold', 'read', 'failed', 'pending', 'optedOut'] as const;

// Detalle: embudo, plantilla y destinatarios (?f=replied|failed|...&page=1)
export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await campaignAccess();
    const c = await prisma.campaign.findFirst({ where: { id: params.id, tenantId: access.tenantId } });
    if (!c) throw new CampaignError('Campaña no encontrada', 404);
    // Ventas de quienes la recibieron: se recalculan al abrirla (como mucho cada 2 min)
    const sales = !c.salesAt || Date.now() - c.salesAt.getTime() > 2 * 60_000 ? await refreshCampaignSales(c.id) : { count: c.salesCount, amount: c.salesAmount };
    const fRaw = request.nextUrl.searchParams.get('f') ?? 'all';
    const f = (FILTERS as readonly string[]).includes(fRaw) ? fRaw : 'all';
    const page = Math.max(1, Math.min(200, Number(request.nextUrl.searchParams.get('page')) || 1));
    const where = {
      campaignId: c.id,
      ...(f === 'replied' ? { repliedAt: { not: null } } : {}),
      ...(f === 'read' ? { status: 'READ' } : {}),
      ...(f === 'failed' ? { status: 'FAILED' } : {}),
      ...(f === 'pending' ? { status: { in: ['PENDING', 'SENDING'] } } : {}),
      ...(f === 'optedOut' ? { optedOutAt: { not: null } } : {}),
      ...(f === 'sold' ? { soldAt: { not: null } } : {}),
    };
    const [tpl, byStatus, replied, optedOut, rows, total, conn, creator] = await Promise.all([
      prisma.waMetaTemplate.findUnique({ where: { id: c.templateId } }),
      prisma.campaignRecipient.groupBy({ by: ['status'], where: { campaignId: c.id }, _count: true }),
      prisma.campaignRecipient.count({ where: { campaignId: c.id, repliedAt: { not: null } } }),
      prisma.campaignRecipient.count({ where: { campaignId: c.id, optedOutAt: { not: null } } }),
      prisma.campaignRecipient.findMany({ where, orderBy: [{ repliedAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }], skip: (page - 1) * 50, take: 50 }),
      prisma.campaignRecipient.count({ where }),
      prisma.channelConnection.findUnique({ where: { id: c.connectionId }, select: { displayName: true } }),
      prisma.user.findUnique({ where: { id: c.createdById }, select: { name: true, email: true } }),
    ]);
    const counts: Record<string, number> = Object.fromEntries(byStatus.map((r) => [r.status, r._count]));
    counts.REPLIED = replied;
    const shape = tpl ? templateShape(tpl.components) : null;
    const params0 = (Array.isArray(c.params) ? c.params : []) as CampaignParam[];
    const stats = funnel(counts);
    // Chat de cada persona en la Bandeja (mismo numero, ultimos 10 digitos)
    const keys = rows.map((r) => r.phone.replace(/\D/g, '').slice(-10)).filter((k) => k.length === 10);
    const chats = keys.length
      ? await prisma.inboxConversation.findMany({
          where: { tenantId: access.tenantId, connectionId: c.connectionId, contact: { OR: keys.map((k) => ({ externalId: { endsWith: k } })) } },
          select: { id: true, contact: { select: { externalId: true } } },
        })
      : [];
    const chatOf = new Map(chats.map((ch) => [ch.contact.externalId.replace(/\D/g, '').slice(-10), ch.id]));
    return NextResponse.json({
      campaign: {
        id: c.id,
        name: c.name,
        status: c.status,
        pauseReason: c.pauseReason,
        scheduledAt: c.scheduledAt?.toISOString() ?? null,
        startedAt: c.startedAt?.toISOString() ?? null,
        finishedAt: c.finishedAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
        createdBy: creator?.name || creator?.email || null,
        connection: conn?.displayName ?? 'WhatsApp',
        template: tpl ? { name: tpl.name, category: tpl.category, shape } : null,
        headerImage: c.headerImage,
        preview: shape ? fillTemplate(shape.body, shape.variables, params0.map((p) => (p.source === 'text' ? (p.text ?? '') : `[${PARAM_SOURCES[p.source]}]`))) : '',
        audience: c.audience,
        stats: { ...stats, optedOut },
        costMxn: tpl ? estimateCostMxn(stats.sent, tpl.category) : null,
        sales,
      },
      recipients: rows.map((r) => ({
        id: r.id,
        name: r.name,
        phone: r.phone,
        status: r.status,
        error: r.error,
        sentAt: r.sentAt?.toISOString() ?? null,
        repliedAt: r.repliedAt?.toISOString() ?? null,
        optedOut: !!r.optedOutAt,
        sold: !!r.soldAt,
        clientId: r.clientId,
        leadId: r.leadId,
        chatId: chatOf.get(r.phone.replace(/\D/g, '').slice(-10)) ?? null,
      })),
      total,
      page,
      canEdit: access.can('campanas', 'edit'),
    });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudo abrir la campaña');
  }
}

const actionSchema = z.object({ action: z.enum(['pause', 'resume', 'cancel']) });

// Pausar, reanudar o cancelar
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await campaignAccess('edit');
    const { action } = actionSchema.parse(await request.json().catch(() => null));
    const c = await prisma.campaign.findFirst({ where: { id: params.id, tenantId: access.tenantId } });
    if (!c) throw new CampaignError('Campaña no encontrada', 404);

    if (action === 'pause') {
      const res = await prisma.campaign.updateMany({ where: { id: c.id, status: { in: ['SENDING', 'SCHEDULED'] } }, data: { status: 'PAUSED', pauseReason: 'La pausaste tú.' } });
      if (!res.count) throw new CampaignError('Ya no se está enviando.');
    } else if (action === 'resume') {
      if (c.status !== 'PAUSED') throw new CampaignError('No está en pausa.');
      // Puede que se haya pausado por el limite del plan: se revisa antes de seguir
      const quota = await campaignQuota(access.tenantId);
      if (quota.limit != null && quota.used >= quota.limit) throw new CampaignError('Ya usaste los contactos de campañas de tu plan este mes.');
      const later = c.scheduledAt && c.scheduledAt.getTime() > Date.now() && !c.startedAt;
      await prisma.campaign.update({ where: { id: c.id }, data: { status: later ? 'SCHEDULED' : 'SENDING', pauseReason: null, ...(later ? {} : { startedAt: c.startedAt ?? new Date() }) } });
      if (!later) void runCampaigns().catch((e) => console.error('Campaign resume kick', e));
    } else {
      const res = await prisma.campaign.updateMany({ where: { id: c.id, status: { in: ['SENDING', 'SCHEDULED', 'PAUSED', 'DRAFT'] } }, data: { status: 'CANCELLED', finishedAt: new Date() } });
      if (!res.count) throw new CampaignError('Ya terminó.');
    }
    publishToTenant(access.tenantId, 'data-changed', { entity: 'campaigns' });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudo actualizar la campaña');
  }
}
