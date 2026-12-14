import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAccess } from '@/lib/access';
import { conversationScope } from '@/lib/inbox';
import { inboxAccess } from '@/lib/inbox-api';
import { getPlatformSettings } from '@/lib/platform-core';
import { startOfTodayMx } from '@/lib/dashboard-today';

export const dynamic = 'force-dynamic';

const DAY = 86_400_000;
const OPEN_LEADS = { in: ['NEW', 'CONTACTED', 'QUOTED', 'TO_BOOK'] };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Numeritos del menu lateral, por usuario: lo que tiene que atender HOY en cada apartado.
 * Mismos criterios que "Qué hago hoy" del Inicio, para que los numeros cuadren.
 * Si no tiene acceso a un apartado, su numero simplemente no viene.
 */
export async function GET() {
  const badges: Record<string, number> = {};
  const hints: Record<string, string> = {};
  // Apartados que esta agencia no tiene (p. ej. la Bandeja en piloto): se esconden del menu
  const off: string[] = [];
  // ¿Puede usar la Bandeja? (para mostrar la burbuja flotante)
  let inbox = false;
  const set = (href: string, n: number, hint: string) => {
    if (n > 0) {
      badges[href] = n;
      hints[href] = hint;
    }
  };

  const access = await getAccess(['prospectos', 'cotizaciones', 'ventas']).catch(() => null);
  if (!access) return NextResponse.json({ badges, hints, off }, { headers: { 'Cache-Control': 'no-store' } });

  // Bandeja en piloto y esta agencia no esta en el piloto: ni se ve (no es "mejora tu plan")
  const [settings, pilot] = await Promise.all([getPlatformSettings(), prisma.tenant.findUnique({ where: { id: access.tenantId }, select: { inboxPilot: true } })]);
  if (!settings.inboxForAll && !pilot?.inboxPilot) off.push('/bandeja');

  const now = new Date();
  const today = startOfTodayMx(now);
  const tomorrow = new Date(today.getTime() + DAY);
  const none = Promise.resolve(0);
  const canLeads = access.can('prospectos');
  const canQuotes = access.can('cotizaciones');
  const canSales = access.can('ventas');
  const quoteBase = { ...access.bookingScope, type: 'QUOTATION', status: { not: 'CANCELLED' }, OR: [{ expirationDate: null }, { expirationDate: { gte: today } }] };

  const [chats, myLeads, freeLeads, accepted, expiring, overdue] = await Promise.all([
    // Bandeja: chats sin leer que le tocan (inboxAccess revisa permiso y que la bandeja este activa)
    inboxAccess()
      .then((a) => {
        inbox = true;
        return prisma.inboxConversation.count({
          where: { AND: [conversationScope(a), { unread: { gt: 0 } }, { status: { not: 'CLOSED' } }, { connection: { status: { not: 'DISCONNECTED' } } }] },
        });
      })
      .catch(() => 0),
    // Prospectos suyos: nuevos sin contactar o con seguimiento para hoy (o atrasado)
    canLeads
      ? prisma.lead.count({
          where: {
            tenantId: access.tenantId,
            assignedTo: access.userId,
            stage: OPEN_LEADS,
            OR: [{ nextActionAt: { lt: tomorrow } }, { stage: 'NEW', nextActionAt: null }],
          },
        })
      : none,
    // Quien reparte: prospectos que nadie atiende
    canLeads && access.can('prospectos', 'assign') ? prisma.lead.count({ where: { tenantId: access.tenantId, assignedTo: null, stage: OPEN_LEADS } }) : none,
    // Cotizaciones: el cliente presiono "Quiero apartar"
    canQuotes ? prisma.booking.count({ where: { ...quoteBase, quoteAcceptedAt: { gte: new Date(today.getTime() - 30 * DAY) } } }) : none,
    // ...o vencen hoy o mañana
    canQuotes ? prisma.booking.count({ where: { ...quoteBase, quoteAcceptedAt: null, expirationDate: { gte: today, lt: new Date(today.getTime() + 2 * DAY) } } }) : none,
    // Ventas con abonos vencidos o que vencen hoy
    canSales
      ? prisma.booking.count({
          where: { ...access.bookingScope, type: 'SALE', status: { not: 'CANCELLED' }, payments: { some: { status: { not: 'PAID' }, dueDate: { lt: tomorrow } } } },
        })
      : none,
  ]);

  set('/bandeja', chats, plural(chats, 'chat sin leer', 'chats sin leer'));
  set(
    '/leads',
    myLeads + freeLeads,
    [myLeads && plural(myLeads, 'prospecto por atender hoy', 'prospectos por atender hoy'), freeLeads && plural(freeLeads, 'sin asignar', 'sin asignar')].filter(Boolean).join(' · ')
  );
  set(
    '/quotations',
    accepted + expiring,
    [accepted && plural(accepted, 'quiere apartar', 'quieren apartar'), expiring && plural(expiring, 'vence hoy o mañana', 'vencen hoy o mañana')].filter(Boolean).join(' · ')
  );
  set('/sales', overdue, plural(overdue, 'venta con abono vencido o de hoy', 'ventas con abonos vencidos o de hoy'));

  return NextResponse.json({ badges, hints, off, inbox }, { headers: { 'Cache-Control': 'no-store' } });
}
