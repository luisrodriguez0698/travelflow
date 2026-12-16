import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { AiError, assertAiAvailable } from '@/lib/ai';
import { draftCampaignTemplate } from '@/lib/pilo-campaign';
import { campaignAccess, campaignErrorResponse } from '@/lib/campaigns-api';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const schema = z.object({
  brief: z.string().trim().min(5, 'Cuéntale a Pilo qué quieres anunciar').max(1000),
  category: z.enum(['MARKETING', 'UTILITY']),
  current: z.string().trim().max(1024).optional(),
});

// Pilo propone el texto de la plantilla (gasta 1 uso de Pilo IA). Lo revisa y envia una persona.
export async function POST(request: NextRequest) {
  try {
    const access = await campaignAccess('create');
    if (!rateLimit(`pilo-campaign:${access.userId}`, 10, 60_000).allowed) return NextResponse.json({ error: 'Vas muy rápido: espera unos segundos.' }, { status: 429 });
    const input = schema.parse(await request.json().catch(() => null));
    const status = await assertAiAvailable(access.tenantId);
    const tenant = await prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { name: true } });
    const draft = await draftCampaignTemplate({ tenantId: access.tenantId, userId: access.userId, agency: tenant?.name ?? '', ...input });
    return NextResponse.json({ draft, status: { ...status, used: status.used + 1 } });
  } catch (error) {
    if (error instanceof AiError) return NextResponse.json({ error: error.message }, { status: error.status });
    return campaignErrorResponse(error, 'Pilo no pudo redactar la plantilla');
  }
}
