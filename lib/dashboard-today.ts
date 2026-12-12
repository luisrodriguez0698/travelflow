import { prisma } from '@/lib/prisma';
import type { Access } from '@/lib/access';
import { monthlyEquivalent } from '@/lib/fixed-expense-rules';
import { monthCommissions } from '@/lib/commissions';
import { EXPENSE_CATEGORIES, isExpenseCategory, type ExpenseCategory } from '@/lib/bank-categories';
import { recentFollowUps } from '@/lib/follow-ups';
import { firstName, moneyText as money, renderTemplate, whatsappUrl, type TemplateBodies, type TemplateKey, type TemplateValues } from '@/lib/message-templates';

// ─── Clasificacion de egresos de Bancos ───
type ExpenseKind = 'suppliers' | 'fixed' | 'commissions' | 'variable' | 'withdrawals' | 'other';
interface ExpenseTx {
  id: string;
  description: string;
  reference: string | null;
  category: string | null;
  supplierPayment: { id: string } | null;
}
const EXPENSE_SELECT = { id: true, type: true, amount: true, description: true, reference: true, category: true, supplierPayment: { select: { id: true } } } as const;

function classifyExpense(t: ExpenseTx, fixedIds: Set<string | null>): ExpenseKind {
  if (t.supplierPayment || t.reference === 'Pago a proveedor desde cobro' || t.description.startsWith('Pago a proveedor')) return 'suppliers';
  if (fixedIds.has(t.id) || t.reference === 'Gasto fijo') return 'fixed';
  if (t.reference === 'Comisiones y sueldos') return 'commissions';
  // Cierre de una cuenta archivada: no es gasto
  if (t.description.startsWith('Ajuste de cierre')) return 'other';
  if (t.category === 'RETIRO') return 'withdrawals';
  if (t.category === 'NO_GASTO') return 'other';
  return 'variable'; // capturado a mano (sin categoria = "Otro gasto")
}

async function monthFixedPaymentIds(tenantId: string, monthStart: Date) {
  const rows = await prisma.fixedExpensePayment.findMany({
    where: { tenantId, status: 'ACTIVE', paidAt: { gte: monthStart }, bankTransactionId: { not: null } },
    select: { bankTransactionId: true },
  });
  return new Set(rows.map((r) => r.bankTransactionId));
}

// "Que hago hoy" (acciones concretas del dia, cada una con su boton) y la
// utilidad neta del mes (ganancia de ventas - gastos fijos).

const TIME_ZONE = 'America/Mexico_City';
const DAY = 86_400_000;
const dayKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const shortDate = (d: Date) => d.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: TIME_ZONE });

/** 00:00 de hoy en hora de Mexico (para que "vencido" y "hoy" sean iguales en todo el sistema) */
export function startOfTodayMx(now: Date) {
  const [y, m, d] = dayKeyFormat.format(now).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 6));
}
/** Dias calendario (en Mexico) desde hoy hasta la fecha: -3 = hace 3 dias. */
const daysFrom = (today: Date, d: Date) => Math.floor((startOfTodayMx(d).getTime() - today.getTime()) / DAY);

export type TodayKind = 'overdue' | 'due' | 'supplier' | 'quote' | 'accepted' | 'viewed' | 'departure' | 'trip' | 'review' | 'lead' | 'passport';

export interface TodayTask {
  id: string; // estable por dia (para marcar "hecho")
  kind: TodayKind;
  title: string;
  detail: string;
  amount: number | null;
  href: string;
  whatsapp: string | null;
  /** Al presionar WhatsApp se registra el seguimiento (y en el prospecto ligado) */
  followUp: { key: TemplateKey; refId: string } | null;
  /** Ya se le escribio hoy con este seguimiento */
  sent: boolean;
  urgency: number; // menor = mas urgente
}

/** Datos para llenar los mensajes */
export interface MessageContext {
  agencyName: string;
  /** Primer nombre de quien envia ('' si es la cuenta de la agencia) */
  agentName: string;
  /** https://dominio-de-la-agencia (para los links /c/ y /v/) */
  publicBase: string;
  /** Link para dejar reseña (Google o Facebook) */
  reviewUrl: string | null;
  templates: TemplateBodies;
}

const MAX_TASKS = 8;

// Seguimientos que se mandan una sola vez (si ya se mando otro dia, ya no se sugiere)
const ONE_SHOT: TemplateKey[] = ['QUOTE_ACCEPTED', 'QUOTE_VIEWED', 'QUOTE_EXPIRING', 'QUOTE_NO_REPLY', 'TRIP_PREP', 'TRIP_RETURN', 'TRIP_TOMORROW'];

export async function getTodayTasks(access: Access, ctx: MessageContext, now: Date = new Date()): Promise<{ tasks: TodayTask[]; more: number }> {
  const today = startOfTodayMx(now);
  const in3 = new Date(today.getTime() + 4 * DAY); // hasta el final del 3er dia
  const saleScope = { ...access.bookingScope, type: 'SALE', status: { not: 'CANCELLED' } };
  const canSales = access.can('ventas');
  const canQuotes = access.can('cotizaciones');
  const canSuppliers = access.can('proveedores');
  const link = (kind: 'c' | 'v', b: { shareEnabled: boolean; shareToken: string | null }) =>
    b.shareEnabled && b.shareToken ? `${ctx.publicBase}/${kind}/${b.shareToken}` : null;

  const [plans, quotes, trips, supplierBookings] = await Promise.all([
    // Abonos vencidos o que vencen hoy (pendientes)
    canSales
      ? prisma.paymentPlan.findMany({
          where: { booking: saleScope, status: { not: 'PAID' }, dueDate: { lt: new Date(today.getTime() + DAY) } },
          select: {
            bookingId: true,
            dueDate: true,
            amount: true,
            paidAmount: true,
            booking: { select: { client: { select: { fullName: true, phone: true } }, destination: { select: { name: true } } } },
          },
          orderBy: { dueDate: 'asc' },
        })
      : Promise.resolve([]),
    // Cotizaciones vigentes con algo que hacer: quiere apartar, la esta revisando,
    // vence pronto o se cotizo hace unos dias y no hay seguimiento
    canQuotes
      ? prisma.booking.findMany({
          where: {
            ...access.bookingScope,
            type: 'QUOTATION',
            status: { not: 'CANCELLED' },
            AND: [
              { OR: [{ expirationDate: null }, { expirationDate: { gte: today } }] },
              {
                OR: [
                  { quoteAcceptedAt: { gte: new Date(today.getTime() - 30 * DAY) } },
                  { shareViews: { gte: 3 }, shareLastViewedAt: { gte: new Date(now.getTime() - 3 * DAY) } },
                  { expirationDate: { gte: today, lt: in3 } },
                  { createdAt: { gte: new Date(today.getTime() - 10 * DAY), lt: new Date(today.getTime() - DAY) } },
                ],
              },
            ],
          },
          select: {
            id: true,
            totalPrice: true,
            downPayment: true,
            expirationDate: true,
            createdAt: true,
            quoteAcceptedAt: true,
            shareViews: true,
            shareLastViewedAt: true,
            shareEnabled: true,
            shareToken: true,
            client: { select: { fullName: true, phone: true } },
            destination: { select: { name: true } },
            lead: { select: { stage: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 40,
        })
      : Promise.resolve([]),
    // Viajes: salen en los proximos 7 dias o regresaron hace 1 a 5 dias
    canSales
      ? prisma.booking.findMany({
          where: {
            ...saleScope,
            OR: [
              { departureDate: { gte: new Date(today.getTime() + DAY), lt: new Date(today.getTime() + 8 * DAY) } },
              { returnDate: { gte: new Date(today.getTime() - 5 * DAY), lt: today } },
            ],
          },
          select: {
            id: true,
            departureDate: true,
            returnDate: true,
            shareEnabled: true,
            shareToken: true,
            client: { select: { fullName: true, phone: true } },
            destination: { select: { name: true } },
          },
          take: 30,
        })
      : Promise.resolve([]),
    // Pagos a proveedores con fecha limite vencida o en los proximos 3 dias
    canSuppliers
      ? prisma.booking.findMany({
          where: {
            ...saleScope,
            OR: [
              { items: { some: { supplierId: { not: null }, cost: { gt: 0 }, supplierDeadline: { lt: in3 } } } },
              { supplierId: { not: null }, netCost: { gt: 0 }, supplierDeadline: { lt: in3 }, items: { none: { supplierId: { not: null } } } },
            ],
          },
          select: {
            id: true,
            supplierId: true,
            netCost: true,
            supplierDeadline: true,
            client: { select: { fullName: true } },
            supplier: { select: { name: true } },
            items: {
              where: { supplierId: { not: null }, cost: { gt: 0 } },
              select: { supplierId: true, cost: true, supplierDeadline: true, supplier: { select: { name: true } } },
            },
            supplierPayments: { where: { status: 'ACTIVE' }, select: { supplierId: true, amount: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  // Prospectos: seguimientos del dia, nuevos sin contactar y sin asignar
  const canLeads = access.can('prospectos');
  const open = { in: ['NEW', 'CONTACTED', 'QUOTED', 'TO_BOOK'] };
  const leadSelect = { id: true, fullName: true, phone: true, stage: true, destination: true, nextActionAt: true, nextActionNote: true, createdAt: true } as const;
  const [mine, unassigned] = canLeads
    ? await Promise.all([
        prisma.lead.findMany({
          where: {
            tenantId: access.tenantId,
            assignedTo: access.userId,
            stage: open,
            OR: [{ nextActionAt: { lt: new Date(today.getTime() + DAY) } }, { stage: 'NEW', nextActionAt: null }],
          },
          select: leadSelect,
          orderBy: { nextActionAt: 'asc' },
          take: 8,
        }),
        access.can('prospectos', 'assign')
          ? prisma.lead.findMany({ where: { tenantId: access.tenantId, assignedTo: null, stage: open }, select: leadSelect, orderBy: { createdAt: 'asc' }, take: 5 })
          : Promise.resolve([]),
      ])
    : [[], []];

  // Lo que ya se le escribio (para no repetirlo y para palomearlo solo)
  const sentLog = await recentFollowUps(access.tenantId, [
    ...plans.map((p) => p.bookingId),
    ...quotes.map((q) => q.id),
    ...trips.map((t) => t.id),
    ...mine.map((l) => l.id),
  ]);
  const todayMs = today.getTime();
  /** 'today' = ya se mando hoy, 'before' = se mando antes (dentro de `days`), null = no se ha mandado */
  const sentState = (refId: string, keys: TemplateKey[], days = 30): 'today' | 'before' | null => {
    const hits = (sentLog.get(refId) ?? []).filter((s) => (keys as string[]).includes(s.key) && s.at.getTime() >= todayMs - days * DAY);
    if (hits.some((s) => s.at.getTime() >= todayMs)) return 'today';
    return hits.length ? 'before' : null;
  };

  const tasks: TodayTask[] = [];
  const todayKey = dayKeyFormat.format(today);
  /** Mensaje + registro del seguimiento */
  const message = (key: TemplateKey, refId: string, phone: string | null | undefined, vars: TemplateValues) => ({
    whatsapp: whatsappUrl(phone, renderTemplate(ctx.templates[key], { agente: ctx.agentName, agencia: ctx.agencyName, ...vars })),
    followUp: { key, refId },
  });
  /** Agrega la tarea salvo que el seguimiento de una sola vez ya se haya mandado otro dia */
  const push = (task: Omit<TodayTask, 'sent'>, opts: { hideIfSentWithinDays?: number } = {}) => {
    if (!task.followUp) return tasks.push({ ...task, sent: false });
    const { key, refId } = task.followUp;
    const state = sentState(refId, [key], opts.hideIfSentWithinDays ?? (ONE_SHOT.includes(key) ? 30 : 0));
    if (state === 'before') return;
    tasks.push({ ...task, sent: state === 'today' });
  };

  // ─── Cobranza: un pendiente por venta (suma de sus abonos atrasados) ───
  const byBooking = new Map<string, { name: string; phone: string | null; destination: string | null; owed: number; oldest: Date }>();
  for (const p of plans) {
    const owed = p.amount - (p.paidAmount || 0);
    if (owed <= 0.01) continue;
    const e = byBooking.get(p.bookingId) ?? {
      name: p.booking.client?.fullName ?? 'Cliente',
      phone: p.booking.client?.phone ?? null,
      destination: p.booking.destination?.name ?? null,
      owed: 0,
      oldest: p.dueDate,
    };
    e.owed += owed;
    if (p.dueDate < e.oldest) e.oldest = p.dueDate;
    byBooking.set(p.bookingId, e);
  }
  for (const [bookingId, e] of byBooking) {
    const days = -daysFrom(today, e.oldest);
    const isToday = days <= 0;
    push(
      {
        id: `pay-${bookingId}-${todayKey}`,
        kind: isToday ? 'due' : 'overdue',
        title: isToday ? `Cobrar a ${e.name}` : `Llamar a ${e.name}`,
        detail: isToday ? 'Su abono vence hoy' : `Debe desde hace ${days} día${days === 1 ? '' : 's'}`,
        amount: Math.round(e.owed * 100) / 100,
        href: `/sales/${bookingId}#cobros`,
        ...message(isToday ? 'PAYMENT_DUE' : 'PAYMENT_OVERDUE', bookingId, e.phone, {
          nombre: firstName(e.name),
          destino: e.destination,
          monto: money(e.owed),
          fecha: shortDate(e.oldest),
        }),
        // Lo mas atrasado y lo mas grande primero
        urgency: isToday ? 20 : 10 - Math.min(days, 9) / 10,
      },
      // A quien debe no se le insiste diario: si ya se le escribio, descansa 3 dias
      { hideIfSentWithinDays: isToday ? 0 : 3 }
    );
  }

  // ─── Proveedores: lo que falta pagar por venta y proveedor ───
  for (const b of supplierBookings) {
    const debts = new Map<string, { name: string; cost: number; deadline: Date | null }>();
    const lines = b.items.length
      ? b.items.map((it) => ({ id: it.supplierId!, name: it.supplier?.name ?? 'Proveedor', cost: it.cost, deadline: it.supplierDeadline }))
      : b.supplierId
        ? [{ id: b.supplierId, name: b.supplier?.name ?? 'Proveedor', cost: b.netCost, deadline: b.supplierDeadline }]
        : [];
    for (const l of lines) {
      const d = debts.get(l.id) ?? { name: l.name, cost: 0, deadline: null };
      d.cost += l.cost;
      if (l.deadline && (!d.deadline || l.deadline < d.deadline)) d.deadline = l.deadline;
      debts.set(l.id, d);
    }
    for (const [supplierId, d] of debts) {
      if (!d.deadline || d.deadline >= in3) continue;
      const paid = b.supplierPayments.filter((p) => p.supplierId === supplierId).reduce((t, p) => t + p.amount, 0);
      const remaining = d.cost - paid;
      if (remaining <= 0.01) continue;
      const days = daysFrom(today, d.deadline);
      push({
        id: `sup-${b.id}-${supplierId}-${todayKey}`,
        kind: 'supplier',
        title: `Pagar a ${d.name}`,
        detail: `${b.client?.fullName ?? 'Cliente'} · ${days < 0 ? `venció hace ${-days} día${days === -1 ? '' : 's'}` : days === 0 ? 'vence hoy' : `vence en ${days} día${days === 1 ? '' : 's'}`}`,
        amount: Math.round(remaining * 100) / 100,
        href: `/sales/${b.id}`,
        whatsapp: null,
        followUp: null,
        urgency: days < 0 ? 11 : 15 + days,
      });
    }
  }

  // ─── Cotizaciones: un seguimiento por cotizacion (el mas importante) ───
  for (const q of quotes) {
    if (q.lead && (q.lead.stage === 'WON' || q.lead.stage === 'LOST')) continue;
    const name = q.client?.fullName ?? 'Cliente';
    const dest = q.destination?.name ?? null;
    const vars: TemplateValues = { nombre: firstName(name), destino: dest, link: link('c', q) };
    const base = { amount: q.totalPrice, href: `/quotations/${q.id}` };
    const expDays = q.expirationDate ? daysFrom(today, q.expirationDate) : null;
    const age = -daysFrom(today, q.createdAt);
    const recentlyViewed = q.shareViews >= 3 && !!q.shareLastViewedAt && now.getTime() - q.shareLastViewedAt.getTime() < 3 * DAY;

    if (q.quoteAcceptedAt) {
      push({
        ...base,
        id: `accepted-${q.id}-${todayKey}`,
        kind: 'accepted',
        title: `¡${name} quiere apartar!`,
        detail: `Presionó «Quiero apartar»${dest ? ` · ${dest}` : ''}`,
        ...message('QUOTE_ACCEPTED', q.id, q.client?.phone, { ...vars, monto: q.downPayment > 0 ? money(q.downPayment) : null }),
        urgency: 9,
      });
    } else if (recentlyViewed && sentState(q.id, ['QUOTE_VIEWED']) !== 'before') {
      push({
        ...base,
        id: `viewed-${q.id}-${todayKey}`,
        kind: 'viewed',
        title: `${name} está viendo su cotización`,
        detail: `La abrió ${q.shareViews} veces${dest ? ` · ${dest}` : ''} · buen momento para escribirle`,
        ...message('QUOTE_VIEWED', q.id, q.client?.phone, vars),
        urgency: 16,
      });
    } else if (expDays !== null && expDays >= 0 && expDays <= 3) {
      push({
        ...base,
        id: `quote-${q.id}-${todayKey}`,
        kind: 'quote',
        title: `Seguimiento a ${name}`,
        detail: `Su cotización${dest ? ` a ${dest}` : ''} ${expDays === 0 ? 'vence hoy' : expDays === 1 ? 'vence mañana' : `vence en ${expDays} días`}`,
        ...message('QUOTE_EXPIRING', q.id, q.client?.phone, { ...vars, fecha: shortDate(q.expirationDate!) }),
        urgency: 30 + expDays,
      });
    } else if (age >= 2 && age <= 10 && !sentState(q.id, ['QUOTE_SEND', 'QUOTE_VIEWED', 'QUOTE_EXPIRING'], 2)) {
      push({
        ...base,
        id: `noreply-${q.id}-${todayKey}`,
        kind: 'quote',
        title: `¿${firstName(name)} pudo revisar su cotización?`,
        detail: `Se cotizó hace ${age} días${dest ? ` · ${dest}` : ''}${q.shareViews > 0 ? ` · la abrió ${q.shareViews} ${q.shareViews === 1 ? 'vez' : 'veces'}` : ''}`,
        ...message('QUOTE_NO_REPLY', q.id, q.client?.phone, vars),
        urgency: 35,
      });
    }
  }

  // ─── Viajes: preparar (7 dias), buen viaje (manana) y pedir reseña (regreso) ───
  for (const t of trips) {
    const name = t.client?.fullName ?? 'Cliente';
    const dest = t.destination?.name ?? null;
    const vars: TemplateValues = { nombre: firstName(name), destino: dest, link: link('v', t) };
    const dep = t.departureDate ? daysFrom(today, t.departureDate) : null;
    const ret = t.returnDate ? daysFrom(today, t.returnDate) : null;
    if (dep === 1) {
      push({
        id: `dep-${t.id}-${todayKey}`,
        kind: 'departure',
        title: `${name} viaja mañana`,
        detail: `Mándale un mensaje de buen viaje${dest ? ` a ${dest}` : ''}`,
        amount: null,
        href: `/sales/${t.id}`,
        ...message('TRIP_TOMORROW', t.id, t.client?.phone, vars),
        urgency: 40,
      });
    } else if (dep !== null && dep >= 2 && dep <= 7) {
      push({
        id: `prep-${t.id}-${todayKey}`,
        kind: 'trip',
        title: `${name} viaja en ${dep} días`,
        detail: `Mándale su checklist${dest ? ` · ${dest}` : ''}`,
        amount: null,
        href: `/sales/${t.id}`,
        ...message('TRIP_PREP', t.id, t.client?.phone, { ...vars, dias: dep }),
        urgency: 42 + dep / 10,
      });
    } else if (ret !== null && ret < 0 && ret >= -5) {
      push({
        id: `review-${t.id}-${todayKey}`,
        kind: 'review',
        title: `${name} regresó de su viaje`,
        detail: ctx.reviewUrl ? 'Pregúntale cómo le fue y pídele una reseña' : 'Pregúntale cómo le fue',
        amount: null,
        href: `/sales/${t.id}`,
        ...message('TRIP_RETURN', t.id, t.client?.phone, { ...vars, link: ctx.reviewUrl }),
        urgency: 45,
      });
    }
  }

  // ─── Pasaportes: vencen antes del viaje o con menos de 6 meses de vigencia al regresar ───
  if (canSales) {
    const upcoming = await prisma.booking.findMany({
      where: {
        ...saleScope,
        departureDate: { gte: today, lt: new Date(today.getTime() + 120 * DAY) },
        client: { passportExpiresAt: { not: null } },
      },
      select: {
        id: true,
        departureDate: true,
        returnDate: true,
        client: { select: { fullName: true, phone: true, passportExpiresAt: true } },
        destination: { select: { name: true } },
      },
      orderBy: { departureDate: 'asc' },
      take: 30,
    });
    const fmt = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    for (const t of upcoming) {
      const exp = t.client?.passportExpiresAt;
      if (!exp || !t.departureDate) continue;
      const end = t.returnDate ?? t.departureDate;
      const sixMonthsAfter = new Date(end.getTime() + 183 * DAY);
      if (exp >= sixMonthsAfter) continue;
      const name = t.client?.fullName ?? 'Cliente';
      const dest = t.destination?.name ?? null;
      const expired = exp < end;
      const text = expired
        ? `Hola ${firstName(name)}, revisando tu viaje${dest ? ` a ${dest}` : ''} vimos que tu pasaporte vence el ${fmt.format(exp)}, antes de que regreses. Es importante renovarlo antes de viajar. ¿Te ayudamos con la cita?`
        : `Hola ${firstName(name)}, revisando tu viaje${dest ? ` a ${dest}` : ''} vimos que tu pasaporte vence el ${fmt.format(exp)}. Varios países piden 6 meses de vigencia al entrar; te recomendamos revisarlo o renovarlo.`;
      push({
        id: `passport-${t.id}-${todayKey}`,
        kind: 'passport',
        title: expired ? `El pasaporte de ${name} vence antes de su viaje` : `Pasaporte de ${name}: menos de 6 meses de vigencia`,
        detail: `Vence el ${fmt.format(exp)} · viaja el ${fmt.format(t.departureDate)}${dest ? ` a ${dest}` : ''}`,
        amount: null,
        href: `/sales/${t.id}`,
        whatsapp: whatsappUrl(t.client?.phone, text),
        followUp: null,
        urgency: expired ? 8 : 38,
      });
    }
  }

  // ─── Prospectos ───
  for (const l of mine) {
    const days = l.nextActionAt ? -daysFrom(today, l.nextActionAt) : null;
    const isNew = l.stage === 'NEW' && !l.nextActionAt;
    push({
      id: `lead-${l.id}-${todayKey}`,
      kind: 'lead',
      title: isNew ? `Contactar a ${l.fullName}` : `Seguimiento a ${l.fullName}`,
      detail: isNew
        ? `Prospecto nuevo${l.destination ? ` · ${l.destination}` : ''}`
        : `${l.nextActionNote || 'Siguiente paso'}${days && days > 0 ? ` · atrasado ${days} día${days === 1 ? '' : 's'}` : ' · hoy'}`,
      amount: null,
      href: `/leads?id=${l.id}`,
      ...message(isNew ? 'LEAD_WELCOME' : 'LEAD_FOLLOWUP', l.id, l.phone, { nombre: firstName(l.fullName), destino: l.destination }),
      urgency: isNew ? 12 : days && days > 0 ? 13 : 25,
    });
  }
  for (const l of unassigned) {
    push({
      id: `lead-assign-${l.id}-${todayKey}`,
      kind: 'lead',
      title: `Asignar a ${l.fullName}`,
      detail: `Prospecto sin agente${l.destination ? ` · ${l.destination}` : ''}`,
      amount: null,
      href: `/leads?id=${l.id}`,
      whatsapp: null,
      followUp: null,
      urgency: 14,
    });
  }

  tasks.sort((a, b) => a.urgency - b.urgency || (b.amount ?? 0) - (a.amount ?? 0));
  return { tasks: tasks.slice(0, MAX_TASKS), more: Math.max(0, tasks.length - MAX_TASKS) };
}

// ─────────────────────────── Utilidad neta del mes ───────────────────────────
export interface NetProfit {
  sales: number;
  supplierCost: number;
  grossProfit: number;
  fixedExpenses: number; // gasto fijo mensual (equivalente)
  fixedPaid: number; // pagado este mes
  commissions: number; // comision generada por las ventas del mes
  variableExpenses: number; // egresos capturados a mano en Bancos (oficina, publicidad...)
  variableByCategory: { label: string; emoji: string; amount: number }[];
  net: number;
}

/** Solo para quien ve todo el negocio y tiene acceso a Gastos (null si no). */
export async function getNetProfit(access: Access, month: { sales: number; profit: number }, monthStart: Date): Promise<NetProfit | null> {
  if (access.ownOnly || !access.can('gastos')) return null;
  const [expenses, paid, commissions, bankExpenses, fixedIds] = await Promise.all([
    prisma.fixedExpense.findMany({ where: { tenantId: access.tenantId, isActive: true }, select: { amount: true, frequency: true } }),
    prisma.fixedExpensePayment.aggregate({
      where: { tenantId: access.tenantId, status: 'ACTIVE', paidAt: { gte: monthStart } },
      _sum: { amount: true },
    }),
    monthCommissions(access, monthStart),
    prisma.bankTransaction.findMany({
      where: { tenantId: access.tenantId, status: 'ACTIVE', type: 'EXPENSE', date: { gte: monthStart } },
      select: EXPENSE_SELECT,
    }),
    monthFixedPaymentIds(access.tenantId, monthStart),
  ]);
  // Gastos variables del mes: lo capturado a mano en Bancos que si es gasto del negocio
  const byCat = new Map<ExpenseCategory, number>();
  for (const t of bankExpenses) {
    if (classifyExpense(t, fixedIds) !== 'variable') continue;
    const cat: ExpenseCategory = isExpenseCategory(t.category) ? t.category : 'OTRO';
    byCat.set(cat, (byCat.get(cat) ?? 0) + t.amount);
  }
  const variable = Math.round([...byCat.values()].reduce((a, b) => a + b, 0) * 100) / 100;
  const fixed = Math.round(expenses.reduce((t, e) => t + monthlyEquivalent(e.amount, e.frequency), 0) * 100) / 100;
  return {
    sales: month.sales,
    supplierCost: month.sales - month.profit,
    grossProfit: month.profit,
    fixedExpenses: fixed,
    fixedPaid: paid._sum.amount ?? 0,
    commissions,
    variableExpenses: variable,
    variableByCategory: [...byCat.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([k, amount]) => ({ label: EXPENSE_CATEGORIES[k].label, emoji: EXPENSE_CATEGORIES[k].emoji, amount: Math.round(amount * 100) / 100 })),
    net: Math.round((month.profit - fixed - commissions - variable) * 100) / 100,
  };
}

// ─────────────────────────── Clientes para recontactar ───────────────────────────
export interface Recontact {
  id: string;
  name: string;
  reason: 'birthday' | 'anniversary';
  detail: string;
  whatsapp: string | null;
  today: boolean;
}

/** Cumpleaneros del mes y quienes viajaron hace ~1 año (sin venta nueva desde entonces). */
export async function getRecontacts(access: Access, ctx: MessageContext, now: Date = new Date()): Promise<Recontact[] | null> {
  if (!access.can('clientes') && !access.can('ventas')) return null;
  const today = startOfTodayMx(now);
  const [, curMonth, curDay] = dayKeyFormat.format(today).split('-').map(Number);
  const fill = (key: TemplateKey, vars: TemplateValues) => renderTemplate(ctx.templates[key], { agente: ctx.agentName, agencia: ctx.agencyName, ...vars });
  const yearAgoFrom = new Date(today.getTime() - 380 * DAY);
  const yearAgoTo = new Date(today.getTime() - 335 * DAY);

  const [withBirthday, trips] = await Promise.all([
    prisma.client.findMany({
      where: { ...access.clientScope, birthDate: { not: null } },
      select: { id: true, fullName: true, phone: true, birthDate: true },
    }),
    prisma.booking.findMany({
      where: { ...access.bookingScope, type: 'SALE', status: { not: 'CANCELLED' }, departureDate: { gte: yearAgoFrom, lt: yearAgoTo } },
      select: {
        departureDate: true,
        clientId: true,
        destination: { select: { name: true } },
        client: { select: { fullName: true, phone: true } },
      },
      orderBy: { departureDate: 'asc' },
      take: 40,
    }),
  ]);

  // La fecha de nacimiento se guarda como dia (00:00 UTC): se lee en UTC
  const birthdays: Recontact[] = withBirthday
    .filter((c) => c.birthDate && c.birthDate.getUTCMonth() + 1 === curMonth && c.birthDate.getUTCDate() >= curDay)
    .sort((a, b) => a.birthDate!.getUTCDate() - b.birthDate!.getUTCDate())
    .slice(0, 5)
    .map((c) => {
      const day = c.birthDate!.getUTCDate();
      const isToday = day === curDay;
      return {
        id: `b-${c.id}`,
        name: c.fullName,
        reason: 'birthday' as const,
        detail: isToday ? '¡Cumple años hoy! 🎂' : `Cumple el ${day}`,
        today: isToday,
        whatsapp: whatsappUrl(c.phone, fill('BIRTHDAY', { nombre: firstName(c.fullName) })),
      };
    });

  // Solo quienes no han vuelto a comprar desde ese viaje
  const tripClientIds = [...new Set(trips.map((t) => t.clientId))];
  const boughtAgain = tripClientIds.length
    ? await prisma.booking.findMany({
        where: { ...access.bookingScope, type: 'SALE', clientId: { in: tripClientIds }, saleDate: { gte: yearAgoFrom } },
        select: { clientId: true, departureDate: true },
      })
    : [];
  const seen = new Set<string>();
  const anniversaries: Recontact[] = [];
  for (const t of trips) {
    if (seen.has(t.clientId)) continue;
    seen.add(t.clientId);
    // Tiene otro viaje despues de este: ya volvio a comprar
    if (boughtAgain.some((b) => b.clientId === t.clientId && b.departureDate && t.departureDate && b.departureDate > t.departureDate)) continue;
    const name = t.client?.fullName ?? 'Cliente';
    const dest = t.destination?.name;
    anniversaries.push({
      id: `a-${t.clientId}`,
      name,
      reason: 'anniversary',
      detail: `Viajó${dest ? ` a ${dest}` : ''} hace un año`,
      today: false,
      whatsapp: whatsappUrl(t.client?.phone, fill('TRIP_ANNIVERSARY', { nombre: firstName(name), destino: dest })),
    });
    if (anniversaries.length >= 5) break;
  }

  return [...birthdays, ...anniversaries];
}

// ─────────────────────────── Flujo de bancos del mes ───────────────────────────
export interface MonthCashFlow {
  income: number;
  suppliers: number;
  fixed: number;
  commissions: number;
  variable: number; // gastos varios capturados a mano
  withdrawals: number; // retiros del dueño/socio
  other: number; // no es gasto (devoluciones, ajustes)
  net: number;
}

/** Lo que entro y salio de las cuentas que el usuario puede ver (sin transferencias). */
export async function getMonthCashFlow(access: Access, monthStart: Date): Promise<MonthCashFlow | null> {
  if (!access.can('bancos')) return null;
  const [txs, fixedIds] = await Promise.all([
    prisma.bankTransaction.findMany({
      where: { tenantId: access.tenantId, status: 'ACTIVE', date: { gte: monthStart }, type: { in: ['INCOME', 'EXPENSE'] }, bankAccount: access.bankScope },
      select: EXPENSE_SELECT,
    }),
    monthFixedPaymentIds(access.tenantId, monthStart),
  ]);
  const flow = { income: 0, suppliers: 0, fixed: 0, commissions: 0, variable: 0, withdrawals: 0, other: 0 };
  for (const t of txs) {
    if (t.type === 'INCOME') {
      // La entrada de una transferencia entre cuentas propias no es dinero nuevo
      if (!t.description.startsWith('Transferencia desde')) flow.income += t.amount;
      continue;
    }
    flow[classifyExpense(t, fixedIds)] += t.amount;
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return {
    income: r(flow.income),
    suppliers: r(flow.suppliers),
    fixed: r(flow.fixed),
    commissions: r(flow.commissions),
    variable: r(flow.variable),
    withdrawals: r(flow.withdrawals),
    other: r(flow.other),
    net: r(flow.income - flow.suppliers - flow.fixed - flow.commissions - flow.variable - flow.withdrawals - flow.other),
  };
}
