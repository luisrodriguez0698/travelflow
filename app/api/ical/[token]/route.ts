import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { permissionsOf } from '@/lib/activity';
import { can } from '@/lib/permissions';
import { rateLimit } from '@/lib/rate-limit';
import { appBaseUrl } from '@/lib/emails/billing-email';
import { buildIcal, mexicoDay, type IcalEvent } from '@/lib/ical';

export const dynamic = 'force-dynamic';

const DAY = 86_400_000;
const money = (n: number) => `$${n.toLocaleString('es-MX', { maximumFractionDigits: 2 })}`;

/**
 * Calendario personal (publico con el token secreto de la persona): salidas,
 * regresos, pagos de clientes y fechas limite con proveedores. Respeta sus
 * permisos y "solo lo suyo". Si cambia el link, el anterior deja de servir.
 */
export async function GET(_req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const token = (params.token || '').replace(/\.ics$/, '');
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) return new NextResponse('Not found', { status: 404 });
  if (!rateLimit(`ical:${token}`, 60, 60 * 60 * 1000).allowed) return new NextResponse('Too many requests', { status: 429 });

  const user = await prisma.user.findFirst({
    where: { calendarToken: token, deletedAt: null, isActive: true, tenant: { isDemo: false } },
    select: {
      id: true,
      tenantId: true,
      role: true,
      roleRef: { select: { name: true, permissions: true, ownDataOnly: true, isDefault: true } },
      tenant: { select: { name: true } },
    },
  });
  if (!user) return new NextResponse('Not found', { status: 404 });

  const permissions = permissionsOf(user);
  const ownOnly = user.roleRef?.ownDataOnly === true;
  const scope = ownOnly ? { tenantId: user.tenantId, createdBy: user.id } : { tenantId: user.tenantId };
  const sales = { ...scope, type: 'SALE', status: { not: 'CANCELLED' } };
  const from = new Date(Date.now() - 60 * DAY);
  const to = new Date(Date.now() + 400 * DAY);
  const base = appBaseUrl();
  const events: IcalEvent[] = [];

  if (can(permissions, 'ventas')) {
    const trips = await prisma.booking.findMany({
      where: { ...sales, OR: [{ departureDate: { gte: from, lt: to } }, { returnDate: { gte: from, lt: to } }] },
      select: { id: true, departureDate: true, returnDate: true, client: { select: { fullName: true } }, destination: { select: { name: true } } },
      take: 1500,
    });
    for (const t of trips) {
      const who = t.client?.fullName ?? 'Cliente';
      const where = t.destination?.name ? ` → ${t.destination.name}` : '';
      const url = `${base}/sales/${t.id}`;
      if (t.departureDate) events.push({ uid: `dep-${t.id}`, day: mexicoDay(t.departureDate), title: `✈️ Sale ${who}${where}`, url });
      if (t.returnDate) events.push({ uid: `ret-${t.id}`, day: mexicoDay(t.returnDate), title: `🏠 Regresa ${who}${where}`, url });
    }

    const dues = await prisma.paymentPlan.findMany({
      where: { status: { not: 'PAID' }, dueDate: { gte: from, lt: to }, booking: sales },
      select: {
        id: true,
        dueDate: true,
        amount: true,
        paidAmount: true,
        paymentNumber: true,
        bookingId: true,
        booking: { select: { client: { select: { fullName: true } } } },
      },
      take: 2000,
    });
    for (const p of dues) {
      const left = p.amount - (p.paidAmount || 0);
      if (left <= 0.01) continue;
      events.push({
        uid: `pay-${p.id}`,
        day: mexicoDay(p.dueDate),
        title: `💵 Pago ${p.paymentNumber} de ${p.booking.client?.fullName ?? 'cliente'}: ${money(left)}`,
        url: `${base}/sales/${p.bookingId}`,
      });
    }
  }

  if (can(permissions, 'proveedores') || can(permissions, 'ventas')) {
    const deadlines = await prisma.booking.findMany({
      where: { ...sales, supplierDeadline: { gte: from, lt: to } },
      select: { id: true, supplierDeadline: true, client: { select: { fullName: true } }, supplier: { select: { name: true } } },
      take: 1500,
    });
    for (const d of deadlines) {
      events.push({
        uid: `sup-${d.id}`,
        day: mexicoDay(d.supplierDeadline!),
        title: `🏨 Límite ${d.supplier?.name ?? 'proveedor'} (${d.client?.fullName ?? 'cliente'})`,
        url: `${base}/sales/${d.id}`,
      });
    }
  }

  const body = buildIcal(`NIIX · ${user.tenant.name}`, events);
  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="niix.ics"',
      'Cache-Control': 'private, max-age=900',
      'X-Robots-Tag': 'noindex',
    },
  });
}
