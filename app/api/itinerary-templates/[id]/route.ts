import { NextRequest, NextResponse } from 'next/server';
import { requireTenantId } from '@/lib/get-tenant';
import { prisma } from '@/lib/prisma';
import { isItineraryEmpty, sanitizeItinerary } from '@/lib/itinerary';
import { itineraryTemplateSchema } from '@/lib/itinerary-template';
import { itineraryTemplateError, ownDestinationId, serializeItineraryTemplate } from '@/lib/itinerary-template-server';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function PUT(request: NextRequest, { params }: Params) {
  try {
    const tenantId = await requireTenantId();
    const { id } = await params;
    const parsed = itineraryTemplateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 });
    const itinerary = sanitizeItinerary(parsed.data.itinerary);
    if (!itinerary || isItineraryEmpty(itinerary)) return NextResponse.json({ error: 'El itinerario está vacío' }, { status: 400 });

    const existing = await prisma.itineraryTemplate.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!existing) return NextResponse.json({ error: 'Itinerario no encontrado' }, { status: 404 });

    const row = await prisma.itineraryTemplate.update({
      where: { id: existing.id },
      data: {
        name: parsed.data.name,
        description: parsed.data.description || null,
        destinationId: await ownDestinationId(tenantId, parsed.data.destinationId),
        itinerary: itinerary as object,
      },
      include: { destination: { select: { id: true, name: true } } },
    });
    const creator = row.createdBy ? await prisma.user.findFirst({ where: { id: row.createdBy, tenantId }, select: { name: true, email: true } }) : null;
    return NextResponse.json(serializeItineraryTemplate(row, creator && row.createdBy ? { [row.createdBy]: creator.name || creator.email } : {}));
  } catch (error) {
    return itineraryTemplateError(error, 'Error al guardar el itinerario');
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  try {
    const tenantId = await requireTenantId();
    const { id } = await params;
    const { count } = await prisma.itineraryTemplate.deleteMany({ where: { id, tenantId } });
    if (!count) return NextResponse.json({ error: 'Itinerario no encontrado' }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return itineraryTemplateError(error, 'Error al eliminar el itinerario');
  }
}
