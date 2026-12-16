import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { getPlatformSettings, stripeActive } from '@/lib/platform-core';
import { appUrl, createCampaignPackCheckout } from '@/lib/stripe';
import { CampaignError } from '@/lib/campaigns';
import { campaignAccess, campaignErrorResponse } from '@/lib/campaigns-api';
import { MAX_PACKS_PER_PURCHASE } from '@/lib/campaigns-shared';

export const dynamic = 'force-dynamic';

const schema = z.object({ packs: z.number().int().min(1).max(MAX_PACKS_PER_PURCHASE) });

// Comprar contactos extra de campañas para este mes: abre la pantalla de pago de Stripe
export async function POST(request: NextRequest) {
  try {
    const access = await campaignAccess('create');
    // Pagar es cosa de quien administra la agencia (igual que el plan)
    if (!access.can('configuracion', 'edit')) throw new CampaignError('Pídele a quien administra la agencia que compre más contactos.', 403);
    if (!rateLimit(`campaign-pack:${access.tenantId}`, 10, 60_000).allowed) return NextResponse.json({ error: 'Espera un momento e inténtalo de nuevo.' }, { status: 429 });
    const { packs } = schema.parse(await request.json().catch(() => null));

    const settings = await getPlatformSettings();
    if (!stripeActive(settings)) throw new CampaignError('El pago con tarjeta no está disponible por ahora. Escríbenos para sumarte contactos.');
    const sub = await prisma.subscription.findUnique({ where: { tenantId: access.tenantId }, select: { billingMode: true } });
    if (sub?.billingMode !== 'STRIPE') throw new CampaignError('Tu plan se paga por transferencia: escríbenos y te sumamos los contactos.');

    const url = await createCampaignPackCheckout(access.tenantId, access.userId, packs, appUrl(new URL(request.url).origin));
    return NextResponse.json({ url });
  } catch (error) {
    return campaignErrorResponse(error, 'No se pudo abrir la pantalla de pago');
  }
}
