import { NextRequest, NextResponse } from 'next/server';
import { getPlatformSettings, logPlatform, platformErrorResponse, requirePlatformAdmin, savePlatformSettings, stripeConfigured } from '@/lib/platform';
import { settingsSchema } from '@/lib/admin-schemas';
import { forgetInboxEnabled } from '@/lib/inbox';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requirePlatformAdmin();
    return NextResponse.json({ settings: await getPlatformSettings(true), stripeConfigured: stripeConfigured() });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudieron cargar los ajustes');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const admin = await requirePlatformAdmin();
    const parsed = settingsSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' }, { status: 400 });
    if (parsed.data.stripeEnabled && !stripeConfigured()) {
      return NextResponse.json({ error: 'Faltan las llaves de Stripe (STRIPE_SECRET_KEY y STRIPE_WEBHOOK_SECRET) en el servidor.' }, { status: 400 });
    }
    const settings = await savePlatformSettings({ ...parsed.data, transferInstructions: parsed.data.transferInstructions?.trim() || null });
    forgetInboxEnabled();
    await logPlatform(admin.email, 'settings.update', null, JSON.parse(JSON.stringify(parsed.data)));
    return NextResponse.json({ settings });
  } catch (error) {
    return platformErrorResponse(error, 'No se pudieron guardar los ajustes');
  }
}
