import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { campaignQuota, launchCampaign } from '@/lib/campaigns';
import { campaignAccess, campaignErrorResponse } from '@/lib/campaigns-api';
import { audienceSchema, funnel, paramSchema } from '@/lib/campaigns-shared';

export const dynamic = 'force-dynamic';

/** Conteos por estado de varias campañas a la vez. */
async function countsFor(ids: string[]) {
  if (!ids.length) return new Map<string, Record<string, number>>();
  const [byStatus, replied] = await Promise.all([
    prisma.campaignRecipient.groupBy({ by: ['campaignId', 'status'], where: { campaignId: { in: ids } }, _count: true }),
    prisma.campaignRecipient.groupBy({ by: ['campaignId'], where: { campaignId: { in: ids }, repliedAt: { not: null } }, _count: true }),
  ]);
  const map = new Map<string, Record<string, number>>();
  for (const r of byStatus) map.set(r.campaignId, { ...(map.get(r.campaignId) ?? {}), [r.status]: r._count });
  for (const r of replied) map.set(r.campaignId, { ...(map.get(r.campaignId) ?? {}), REPLIED: r._count });
  return map;
}


// Campañas de la agencia con sus numeros, y lo que queda del plan
export async function GET() {
  try {
    const access = await campaignAccess();
    const [rows, quota] = await Promise.all([
      prisma.campaign.findMany({ where: { tenantId: access.tenantId }, orderBy: { createdAt: 'desc' }, take: 100 }),
      campaignQuota(access.tenantId),
    ]);
    const counts = await countsFor(rows.map((r) => r.id));
    return NextResponse.json({
      campaigns: rows.map((r) => ({
        id: r.id,
        name: r.name,
        status: r.status,
        pauseReason: r.pauseReason,
        scheduledAt: r.scheduledAt?.toISOString() ?? null,
        startedAt: r.startedAt?.toISOString() ?? null,
        finishedAt: r.finishedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        stats: funnel(counts.get(r.id)),
        sales: { count: r.salesCount, amount: r.salesAmount },
        automatic: !!r.automationId,
      })),
      quota,
      canCreate: access.can('campanas', 'create'),
      canEdit: access.can('campanas', 'edit'),
      // Comprar contactos extra: quien administra la agencia
      canBuy: access.can('configuracion', 'edit'),
    });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudieron cargar las campañas');
  }
}

const launchSchema = z.object({
  name: z.string().trim().min(1, 'Ponle un nombre a la campaña').max(80),
  connectionId: z.string().min(1).max(40),
  templateId: z.string().min(1).max(40),
  params: z.array(paramSchema).max(20),
  headerImage: z.string().url().startsWith('https://', 'La imagen debe ser https').max(1000).nullable(),
  audience: audienceSchema,
  scheduledAt: z.string().datetime({ offset: true }).nullable(),
  /** La agencia confirma que tiene su tarjeta en Meta (Meta le cobra cada mensaje) */
  paymentConfirmed: z.literal(true, { errorMap: () => ({ message: 'Confirma que tienes tu forma de pago en Meta' }) }),
});

// Lanzar (o programar) una campaña
export async function POST(request: NextRequest) {
  try {
    const access = await campaignAccess('create');
    if (!rateLimit(`campaign-launch:${access.tenantId}`, 10, 60 * 60 * 1000).allowed) {
      return NextResponse.json({ error: 'Demasiadas campañas seguidas. Intenta en un rato.' }, { status: 429 });
    }
    const input = launchSchema.parse(await request.json().catch(() => null));
    const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
    if (scheduledAt && scheduledAt.getTime() - Date.now() > 60 * 86_400_000) return NextResponse.json({ error: 'Se puede programar hasta 60 días adelante.' }, { status: 400 });
    const id = await launchCampaign(access, { ...input, scheduledAt });
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudo lanzar la campaña');
  }
}
