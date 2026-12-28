import { NextResponse } from 'next/server';
import type { ItineraryTemplate } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { emptyItinerary, sanitizeItinerary } from '@/lib/itinerary';
import type { ItineraryTemplateSummary } from '@/lib/itinerary-template';

type Row = ItineraryTemplate & { destination: { id: string; name: string } | null };

export function serializeItineraryTemplate(r: Row, creatorNames: Record<string, string>): ItineraryTemplateSummary {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    destinationId: r.destinationId,
    destination: r.destination,
    itinerary: sanitizeItinerary(r.itinerary) ?? emptyItinerary(),
    creatorName: r.createdBy ? creatorNames[r.createdBy] || null : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Solo acepta destinos de la propia agencia (si no, se guarda sin destino). */
export async function ownDestinationId(tenantId: string, id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  const d = await prisma.destination.findFirst({ where: { id, tenantId }, select: { id: true } });
  return d?.id ?? null;
}

export function itineraryTemplateError(error: unknown, fallback: string) {
  if ((error as Error)?.message === 'Unauthorized') return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  console.error(fallback, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}
