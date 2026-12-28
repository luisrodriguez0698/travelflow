import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser, requireTenantId } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { sanitizeItinerary, isItineraryEmpty } from '@/lib/itinerary';
import { itineraryTemplateSchema } from '@/lib/itinerary-template';
import { serializeItineraryTemplate, ownDestinationId, itineraryTemplateError } from '@/lib/itinerary-template-server';

export const dynamic = 'force-dynamic';

// Itinerarios guardados: compartidos por toda la agencia (como las plantillas de paquete).

export async function GET() {
  try {
    const tenantId = await requireTenantId();
    const rows = await prisma.itineraryTemplate.findMany({
      where: { tenantId },
      include: { destination: { select: { id: true, name: true } } },
      orderBy: { updatedAt: 'desc' },
    });
    const creatorIds = [...new Set(rows.map((r) => r.createdBy).filter((v): v is string => !!v))];
    const creators = creatorIds.length
      ? await prisma.user.findMany({ where: { id: { in: creatorIds }, tenantId }, select: { id: true, name: true, email: true } })
      : [];
    const names = Object.fromEntries(creators.map((u) => [u.id, u.name || u.email]));
    return NextResponse.json(
      rows.map((r) => serializeItineraryTemplate(r, names)),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return itineraryTemplateError(error, 'Error al cargar los itinerarios');
  }
}

export async function POST(request: NextRequest) {
  try {
    const tenantId = await requireTenantId();
    const parsed = itineraryTemplateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 });
    const itinerary = sanitizeItinerary(parsed.data.itinerary);
    if (!itinerary || isItineraryEmpty(itinerary)) return NextResponse.json({ error: 'El itinerario está vacío' }, { status: 400 });

    const user = await getSessionUser();
    const row = await prisma.itineraryTemplate.create({
      data: {
        tenantId,
        name: parsed.data.name,
        description: parsed.data.description || null,
        destinationId: await ownDestinationId(tenantId, parsed.data.destinationId),
        itinerary: itinerary as object,
        createdBy: user?.id || null,
      },
      include: { destination: { select: { id: true, name: true } } },
    });
    return NextResponse.json(serializeItineraryTemplate(row, user ? { [user.id]: user.name } : {}), { status: 201 });
  } catch (error) {
    return itineraryTemplateError(error, 'Error al guardar el itinerario');
  }
}
