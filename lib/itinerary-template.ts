import { z } from 'zod';
import type { Itinerary } from './itinerary';

// Biblioteca de itinerarios de la agencia (sin servicios ni precio).

export const itineraryTemplateSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es requerido').max(120, 'El nombre es muy largo'),
  description: z.string().trim().max(300, 'La descripción es muy larga').nullish(),
  destinationId: z.string().trim().max(60).nullish(),
  itinerary: z.unknown(),
});

export interface ItineraryTemplateSummary {
  id: string;
  name: string;
  description: string | null;
  destinationId: string | null;
  destination: { id: string; name: string } | null;
  itinerary: Itinerary;
  creatorName: string | null;
  createdAt: string;
  updatedAt: string;
}
