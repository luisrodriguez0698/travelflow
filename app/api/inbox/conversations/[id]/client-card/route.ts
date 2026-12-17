import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { loadConversation } from '@/lib/inbox';
import { inboxAccess, inboxErrorResponse } from '@/lib/inbox-api';
import { bookingDestination } from '@/lib/booking-destination';
import { digitsOnly } from '@/lib/inbox-shared';

export const dynamic = 'force-dynamic';

const DAY = 86_400_000;

/** Dias para su proximo cumpleaños (0 = hoy). */
function daysToBirthday(birth: Date, now = new Date()): number {
  const next = new Date(now.getFullYear(), birth.getUTCMonth(), birth.getUTCDate());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (next < today) next.setFullYear(now.getFullYear() + 1);
  return Math.round((next.getTime() - today.getTime()) / DAY);
}

const DEST_SELECT = {
  destination: { select: { name: true, season: { select: { name: true, color: true } } } },
  items: {
    select: {
      type: true,
      flightDestination: true,
      direction: true,
      destination: { select: { name: true, season: { select: { name: true, color: true } } } },
      hotel: { select: { name: true, destination: { select: { name: true, season: { select: { name: true, color: true } } } } } },
    },
    orderBy: { sortOrder: 'asc' as const },
  },
};

/**
 * Ficha del cliente para el chat: viajes, saldo, proximo pago, cotizaciones (y si
 * las abrio) y cumpleaños. Solo lo que la persona puede ver (ventas/cotizaciones).
 */
export async function GET(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const access = await inboxAccess('view');
    const conv = await loadConversation(params.id, access);

    // Cliente ligado al chat, al prospecto o con el mismo telefono
    let clientId = conv.contact.clientId ?? null;
    if (!clientId && conv.lead?.id) {
      clientId = (await prisma.lead.findFirst({ where: { id: conv.lead.id, tenantId: access.tenantId }, select: { clientId: true } }))?.clientId ?? null;
    }
    const where = { ...access.clientScope };
    let client = clientId
      ? await prisma.client.findFirst({ where: { ...where, id: clientId }, select: { id: true, fullName: true, phone: true, email: true, birthDate: true, createdAt: true } })
      : null;
    if (!client && conv.connection.channel === 'WHATSAPP') {
      const last10 = digitsOnly(conv.contact.phone ?? conv.contact.externalId).slice(-10);
      if (last10.length === 10) {
        client = await prisma.client.findFirst({
          where: { ...where, phone: { endsWith: last10 } },
          orderBy: { createdAt: 'desc' },
          select: { id: true, fullName: true, phone: true, email: true, birthDate: true, createdAt: true },
        });
      }
    }
    if (!client) return NextResponse.json({ client: null });

    const canSales = access.can('ventas');
    const canQuotes = access.can('cotizaciones');
    const [sales, quotes] = await Promise.all([
      canSales
        ? prisma.booking.findMany({
            where: { ...access.bookingScope, clientId: client.id, type: 'SALE', status: { not: 'CANCELLED' } },
            orderBy: [{ departureDate: 'desc' }, { saleDate: 'desc' }],
            take: 20,
            select: {
              id: true,
              departureDate: true,
              returnDate: true,
              totalPrice: true,
              paymentType: true,
              downPayment: true,
              payments: { select: { amount: true, paidAmount: true, dueDate: true }, orderBy: { paymentNumber: 'asc' } },
              ...DEST_SELECT,
            },
          })
        : [],
      canQuotes
        ? prisma.booking.findMany({
            where: { ...access.bookingScope, clientId: client.id, type: 'QUOTATION' },
            orderBy: { saleDate: 'desc' },
            take: 3,
            select: { id: true, totalPrice: true, expirationDate: true, shareViews: true, shareLastViewedAt: true, quoteAcceptedAt: true, ...DEST_SELECT },
          })
        : [],
    ]);

    const now = Date.now();
    const trips = sales.map((s) => {
      const isCash = s.paymentType === 'CASH';
      const paid = isCash ? s.totalPrice : s.payments.reduce((sum, p) => sum + (p.paidAmount || 0), 0) + (s.downPayment || 0);
      const pending = isCash ? [] : s.payments.filter((p) => p.amount - (p.paidAmount || 0) > 0.01);
      const next = pending[0] ?? null;
      return {
        id: s.id,
        destination: bookingDestination(s).name,
        departureDate: s.departureDate,
        returnDate: s.returnDate,
        total: s.totalPrice,
        balance: Math.max(0, s.totalPrice - paid),
        nextPayment: next ? { amount: next.amount - (next.paidAmount || 0), dueDate: next.dueDate } : null,
        overdue: pending.some((p) => new Date(p.dueDate).getTime() < now),
      };
    });
    // Proximo pago entre todos sus viajes (el mas cercano)
    const nextPayment =
      trips
        .map((t) => t.nextPayment && { ...t.nextPayment, saleId: t.id, destination: t.destination })
        .filter((p): p is NonNullable<typeof p> => !!p)
        .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())[0] ?? null;

    return NextResponse.json({
      client: {
        id: client.id,
        fullName: client.fullName,
        email: client.email,
        since: client.createdAt,
        birthday: client.birthDate ? { date: client.birthDate, inDays: daysToBirthday(client.birthDate) } : null,
      },
      can: { sales: canSales, quotes: canQuotes, client: access.can('clientes') },
      totals: {
        trips: trips.length,
        spent: trips.reduce((s, t) => s + t.total, 0),
        balance: trips.reduce((s, t) => s + t.balance, 0),
        overdue: trips.some((t) => t.overdue),
      },
      nextPayment,
      // Proximo viaje primero, luego los pasados
      trips: trips.slice(0, 4),
      quotes: quotes.map((q) => ({
        id: q.id,
        destination: bookingDestination(q).name,
        total: q.totalPrice,
        views: q.shareViews,
        lastViewedAt: q.shareLastViewedAt,
        acceptedAt: q.quoteAcceptedAt,
        expired: q.expirationDate ? new Date(q.expirationDate).getTime() < now : false,
      })),
    });
  } catch (error) {
    return inboxErrorResponse(error, 'No se pudo cargar la ficha del cliente');
  }
}
