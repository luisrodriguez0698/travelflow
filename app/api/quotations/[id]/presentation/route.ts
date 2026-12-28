import { NextResponse } from 'next/server';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prisma } from '@/lib/prisma';
import { loadQuoteData } from '@/lib/client-portal';

export const dynamic = 'force-dynamic';

/**
 * Datos de la presentacion de una cotizacion (para mostrarla frente al cliente).
 * Son los mismos que ve el cliente en su link: nunca costos, ganancia ni proveedores.
 * No cuenta como visita del cliente.
 */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  try {
    const access = await requireAccess('cotizaciones');
    const quote = await prisma.booking.findFirst({ where: { id, ...access.bookingScope, type: 'QUOTATION' }, select: { id: true } });
    if (!quote) return NextResponse.json({ error: 'Cotización no encontrada' }, { status: 404 });
    const data = await loadQuoteData(quote.id);
    if (!data) return NextResponse.json({ error: 'Cotización no encontrada' }, { status: 404 });
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Error loading quote presentation:', error);
    return NextResponse.json({ error: 'No se pudo cargar la presentación' }, { status: 500 });
  }
}
