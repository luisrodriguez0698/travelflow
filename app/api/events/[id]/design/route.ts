import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { eventPublicUrl, publishEventChange, rsvpClosedReason } from '@/lib/special-events';
import { designSchema, parseDesign } from '@/lib/event-design';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Datos para el editor del diseño (evento + diseño guardado). */
export async function GET(request: NextRequest, props: Params) {
  const params = await props.params;
  try {
    const access = await requireAccess('eventos');
    const event = await prisma.specialEvent.findFirst({
      where: { id: params.id, tenantId: access.tenantId },
      include: { tenant: { select: { id: true, name: true, logo: true, phone: true, customDomain: true, customDomainVerifiedAt: true, exclusiveInvitation: true } } },
    });
    if (!event) return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 });
    const aviationAllowed = event.tenant.exclusiveInvitation;
    return NextResponse.json({
      aviationAllowed,
      // Sin el diseño exclusivo, lo que ven los invitados es el diseño propio (o la plantilla base)
      design: aviationAllowed ? event.design : 'CUSTOM',
      customDesign: parseDesign(event.customDesign),
      publicUrl: await eventPublicUrl(event, event.tenant, request.nextUrl.origin),
      // Mismo formato que la pagina publica (para la vista previa)
      event: {
        id: event.id,
        name: event.name,
        message: event.message,
        startsAt: event.startsAt.toISOString(),
        venueName: event.venueName,
        address: event.address,
        googleMapsUrl: event.googleMapsUrl,
        appleMapsUrl: event.appleMapsUrl,
        dressCode: event.dressCode,
        rsvpDeadline: event.rsvpDeadline?.toISOString() ?? null,
        closedReason: rsvpClosedReason(event),
        agency: { name: event.tenant.name, logo: null, phone: event.tenant.phone },
      },
    });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading event design:', error);
    return NextResponse.json({ error: 'No se pudo cargar el diseño' }, { status: 500 });
  }
}

const bodySchema = z.object({ design: z.enum(['AVIATION', 'CUSTOM']), customDesign: designSchema.optional() });

/** Guarda el diseño. Elegir el de NIIX no borra el propio (se puede regresar a el). */
export async function PUT(request: NextRequest, props: Params) {
  const params = await props.params;
  try {
    const access = await requireAccess('eventos', 'edit');
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Diseño no válido' }, { status: 400 });
    const { design, customDesign } = parsed.data;
    if (design === 'CUSTOM' && !customDesign) return NextResponse.json({ error: 'Falta el diseño' }, { status: 400 });
    if (design === 'AVIATION') {
      const tenant = await prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { exclusiveInvitation: true } });
      if (!tenant?.exclusiveInvitation) return NextResponse.json({ error: 'Ese diseño no está disponible para tu agencia' }, { status: 403 });
    }

    const result = await prisma.specialEvent.updateMany({
      where: { id: params.id, tenantId: access.tenantId },
      data: { design, ...(customDesign ? { customDesign: customDesign as unknown as Prisma.InputJsonValue } : {}) },
    });
    if (result.count === 0) return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 });
    publishEventChange(access.tenantId, params.id, access.userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error saving event design:', error);
    return NextResponse.json({ error: 'No se pudo guardar el diseño' }, { status: 500 });
  }
}
