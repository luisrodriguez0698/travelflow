import { Prisma } from '@prisma/client';
import { sanitizeItinerary } from './itinerary';

/** Itinerario listo para guardar en Prisma (validado; vacio = NULL en la base de datos). */
export function itineraryForDb(raw: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  const clean = sanitizeItinerary(raw);
  return clean ? (clean as unknown as Prisma.InputJsonValue) : Prisma.DbNull;
}
