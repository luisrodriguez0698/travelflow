import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { buildAudience, campaignConnections, campaignQuota, connectionFor, phoneHealth, syncTemplates } from '@/lib/campaigns';
import { campaignAccess, campaignErrorResponse } from '@/lib/campaigns-api';
import { audienceSchema, templateShape, type CampaignParam } from '@/lib/campaigns-shared';
import { LEAD_STAGES, STAGE_ORDER } from '@/lib/lead-rules';

export const dynamic = 'force-dynamic';

// Lo necesario para armar una campaña: numeros, plantillas, etiquetas, etapas y limite
export async function GET() {
  try {
    const access = await campaignAccess('create');
    const conns = await campaignConnections(access);
    const [templates, tags, quota, tenant, healths] = await Promise.all([
      prisma.waMetaTemplate.findMany({ where: { tenantId: access.tenantId, connectionId: { in: conns.map((c) => c.id) } }, orderBy: [{ status: 'asc' }, { name: 'asc' }] }),
      prisma.inboxTag.findMany({ where: { tenantId: access.tenantId }, select: { id: true, name: true, color: true }, orderBy: { name: 'asc' } }),
      campaignQuota(access.tenantId),
      prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { name: true } }),
      Promise.all(conns.map((c) => phoneHealth(c))),
    ]);
    return NextResponse.json({
      agency: tenant?.name ?? '',
      connections: conns.map((c, i) => ({ id: c.id, label: c.displayName ?? 'WhatsApp', isDefault: c.isDefault, personal: !!c.ownerUserId, quality: healths[i].quality, dailyLimit: healths[i].dailyLimit })),
      templates: templates.map((t) => ({
        id: t.id,
        connectionId: t.connectionId,
        name: t.name,
        language: t.language,
        category: t.category,
        status: t.status,
        rejectedReason: t.rejectedReason,
        shape: templateShape(t.components),
        defaults: (t.defaults ?? null) as { params?: CampaignParam[]; headerImage?: string } | null,
        syncedAt: t.syncedAt.toISOString(),
      })),
      tags,
      stages: STAGE_ORDER.map((s) => ({ key: s, label: LEAD_STAGES[s].label })),
      quota,
      canBuy: access.can('configuracion', 'edit'),
    });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudo preparar la campaña');
  }
}

const postSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('sync'), connectionId: z.string().min(1).max(40) }),
  z.object({ action: z.literal('audience'), audience: audienceSchema }),
]);

// sync: traer plantillas de Meta · audience: contar a quien le llegaria
export async function POST(request: NextRequest) {
  try {
    const access = await campaignAccess('create');
    const input = postSchema.parse(await request.json().catch(() => null));
    if (input.action === 'sync') {
      if (!rateLimit(`campaign-sync:${access.tenantId}`, 20, 60 * 60 * 1000).allowed) return NextResponse.json({ error: 'Espera un momento antes de volver a sincronizar.' }, { status: 429 });
      const conn = await connectionFor(access, input.connectionId);
      const count = await syncTemplates(conn);
      return NextResponse.json({ count });
    }
    if (!rateLimit(`campaign-audience:${access.userId}`, 60, 60_000).allowed) return NextResponse.json({ error: 'Vas muy rápido.' }, { status: 429 });
    const { summary } = await buildAudience(access, input.audience);
    return NextResponse.json({ summary });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudo completar');
  }
}
