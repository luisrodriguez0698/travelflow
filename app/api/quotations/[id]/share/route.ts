import { NextRequest, NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prisma } from '@/lib/prisma';
import { newShareToken } from '@/lib/client-portal';
import { tenantPublicBase } from '@/lib/custom-domain';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

async function loadQuote(id: string, scope: object) {
  return prisma.booking.findFirst({
    where: { id, ...scope, type: 'QUOTATION' },
    select: {
      id: true,
      shareToken: true,
      shareEnabled: true,
      shareViews: true,
      shareLastViewedAt: true,
      quoteAcceptedAt: true,
      expirationDate: true,
      client: { select: { phone: true, fullName: true } },
      destination: { select: { name: true } },
      tenant: { select: { id: true, customDomain: true, customDomainVerifiedAt: true } },
    },
  });
}

async function view(request: NextRequest, b: NonNullable<Awaited<ReturnType<typeof loadQuote>>>) {
  return {
    enabled: b.shareEnabled && !!b.shareToken,
    url: b.shareToken ? `${await tenantPublicBase(b.tenant, request.nextUrl.origin)}/c/${b.shareToken}` : null,
    views: b.shareViews,
    lastViewedAt: b.shareLastViewedAt,
    acceptedAt: b.quoteAcceptedAt,
    expirationDate: b.expirationDate,
    clientName: b.client.fullName,
    clientPhone: b.client.phone,
    destination: b.destination?.name ?? null,
  };
}

export async function GET(request: NextRequest, props: Params) {
  const params = await props.params;
  try {
    const access = await requireAccess('cotizaciones');
    const b = await loadQuote(params.id, access.bookingScope);
    if (!b) return NextResponse.json({ error: 'Cotización no encontrada' }, { status: 404 });
    return NextResponse.json(await view(request, b));
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading quote link:', error);
    return NextResponse.json({ error: 'Error al cargar el link' }, { status: 500 });
  }
}

/** body.action: 'enable' | 'disable' | 'regenerate' */
export async function POST(request: NextRequest, props: Params) {
  const params = await props.params;
  try {
    const access = await requireAccess('cotizaciones', 'edit');
    const body = await request.json().catch(() => ({}));
    const b = await loadQuote(params.id, access.bookingScope);
    if (!b) return NextResponse.json({ error: 'Cotización no encontrada' }, { status: 404 });

    let data: Record<string, unknown>;
    switch (body.action) {
      case 'enable':
        // Al convertirse en venta el portal pide PIN (si el cliente tiene telefono)
        data = { shareEnabled: true, shareToken: b.shareToken ?? newShareToken() };
        break;
      case 'disable':
        data = { shareEnabled: false };
        break;
      case 'regenerate':
        // El link anterior deja de funcionar de inmediato
        data = { shareEnabled: true, shareToken: newShareToken(), shareViews: 0, shareLastViewedAt: null, shareNotifiedAt: null, quoteAcceptedAt: null, quoteAcceptedName: null, quoteSignature: null, quoteAcceptedIp: null, quoteAcceptedUa: null };
        break;
      default:
        return NextResponse.json({ error: 'Acción no válida' }, { status: 400 });
    }
    await prisma.booking.update({ where: { id: b.id }, data });
    const updated = await loadQuote(b.id, access.bookingScope);
    return NextResponse.json(await view(request, updated!));
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error updating quote link:', error);
    return NextResponse.json({ error: 'Error al actualizar el link' }, { status: 500 });
  }
}
