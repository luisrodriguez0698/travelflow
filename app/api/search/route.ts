import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { requireAccess, accessErrorResponse } from '@/lib/access';
import { prismaBase } from '@/lib/prisma';
import { leadScope } from '@/lib/leads';
import { leadFolio } from '@/lib/lead-rules';

export const dynamic = 'force-dynamic';

// Buscador global (Ctrl+K). Cada grupo solo aparece con su permiso y respeta
// "solo lo mio". Todo va por Prisma con parametros: nada de SQL armado a mano.

export type SearchKind = 'lead' | 'client' | 'sale' | 'quote' | 'destination' | 'hotel' | 'supplier';
export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

const LIMIT = 5;
const money = (n: number) => `$${Math.round(n).toLocaleString('es-MX')}`;
const ci = (q: string) => ({ contains: q, mode: 'insensitive' as const });

export async function GET(request: NextRequest) {
  try {
    const access = await requireAccess(['dashboard', 'prospectos', 'clientes', 'ventas', 'cotizaciones', 'destinos', 'proveedores']);
    const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 60);
    if (q.length < 2) return NextResponse.json({ hits: [] });

    // Folio: los ultimos 8 caracteres del id (en mayusculas en pantalla). "P-XXXXX" = prospecto.
    const folio = q.replace(/^#/, '').replace(/^p-/i, '').toLowerCase();
    const looksLikeFolio = /^[a-z0-9]{4,8}$/.test(folio);
    const digits = q.replace(/\D/g, '');
    const phone = digits.length >= 4 ? { contains: digits } : undefined;

    const bookingWhere = (type: 'SALE' | 'QUOTATION'): Prisma.BookingWhereInput => ({
      ...access.bookingScope,
      type,
      OR: [
        { client: { fullName: ci(q) } },
        { destination: { name: ci(q) } },
        ...(looksLikeFolio ? [{ id: { endsWith: folio } }, { id: { contains: folio } }] : []),
      ],
    });
    const bookingSelect = {
      id: true,
      totalPrice: true,
      status: true,
      client: { select: { fullName: true } },
      destination: { select: { name: true } },
    } as const;

    const [leads, clients, sales, quotes, destinations, hotels, suppliers] = await Promise.all([
      access.can('prospectos')
        ? prismaBase.lead.findMany({
            where: {
              AND: [
                leadScope(access),
                {
                  OR: [
                    { fullName: ci(q) },
                    { destination: ci(q) },
                    ...(phone ? [{ phone }] : []),
                    ...(looksLikeFolio && folio.length <= 5 ? [{ id: { endsWith: folio } }] : []),
                  ],
                },
              ],
            },
            select: { id: true, fullName: true, destination: true, stage: true },
            orderBy: { lastActivityAt: 'desc' },
            take: LIMIT,
          })
        : [],
      access.can('clientes')
        ? prismaBase.client.findMany({
            where: { ...access.clientScope, OR: [{ fullName: ci(q) }, { email: ci(q) }, ...(phone ? [{ phone }] : [])] },
            select: { id: true, fullName: true, phone: true, email: true },
            orderBy: { fullName: 'asc' },
            take: LIMIT,
          })
        : [],
      access.can('ventas')
        ? prismaBase.booking.findMany({ where: bookingWhere('SALE'), select: bookingSelect, orderBy: { createdAt: 'desc' }, take: LIMIT })
        : [],
      access.can('cotizaciones')
        ? prismaBase.booking.findMany({ where: bookingWhere('QUOTATION'), select: bookingSelect, orderBy: { createdAt: 'desc' }, take: LIMIT })
        : [],
      access.can('destinos')
        ? prismaBase.destination.findMany({ where: { tenantId: access.tenantId, name: ci(q) }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: LIMIT })
        : [],
      access.can('destinos')
        ? prismaBase.hotel.findMany({
            where: { tenantId: access.tenantId, name: ci(q) },
            select: { id: true, name: true, destination: { select: { name: true } } },
            orderBy: { name: 'asc' },
            take: LIMIT,
          })
        : [],
      access.can('proveedores')
        ? prismaBase.supplier.findMany({
            where: { tenantId: access.tenantId, OR: [{ name: ci(q) }, ...(phone ? [{ phone }] : [])] },
            select: { id: true, name: true, phone: true },
            orderBy: { name: 'asc' },
            take: LIMIT,
          })
        : [],
    ]);

    const booking = (kind: 'sale' | 'quote') => (b: (typeof sales)[number]): SearchHit => ({
      kind,
      id: b.id,
      title: `${b.client?.fullName ?? 'Cliente'} · ${b.id.slice(-8).toUpperCase()}`,
      subtitle: [b.destination?.name, money(b.totalPrice), b.status === 'CANCELLED' ? 'cancelada' : null].filter(Boolean).join(' · '),
      href: `/${kind === 'sale' ? 'sales' : 'quotations'}/${b.id}`,
    });

    const hits: SearchHit[] = [
      ...leads.map((l) => ({
        kind: 'lead' as const,
        id: l.id,
        title: l.fullName,
        subtitle: [leadFolio(l.id), l.destination].filter(Boolean).join(' · '),
        href: `/leads?id=${l.id}`,
      })),
      ...clients.map((c) => ({
        kind: 'client' as const,
        id: c.id,
        title: c.fullName,
        subtitle: [c.phone, c.email].filter(Boolean).join(' · '),
        href: `/clients/${c.id}`,
      })),
      ...sales.map(booking('sale')),
      ...quotes.map(booking('quote')),
      ...destinations.map((d) => ({ kind: 'destination' as const, id: d.id, title: d.name, subtitle: 'Destino', href: `/destinations?q=${encodeURIComponent(d.name)}` })),
      ...hotels.map((h) => ({
        kind: 'hotel' as const,
        id: h.id,
        title: h.name,
        subtitle: h.destination?.name ?? 'Hotel',
        href: `/hotels?q=${encodeURIComponent(h.name)}`,
      })),
      ...suppliers.map((s) => ({ kind: 'supplier' as const, id: s.id, title: s.name, subtitle: s.phone || 'Proveedor', href: `/suppliers?q=${encodeURIComponent(s.name)}` })),
    ];
    return NextResponse.json({ hits });
  } catch (error) {
    const accessError = accessErrorResponse(error);
    if (accessError) return accessError;
    console.error('Search error:', error);
    return NextResponse.json({ error: 'Error al buscar' }, { status: 500 });
  }
}
