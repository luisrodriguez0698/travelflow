import { prisma } from '@/lib/prisma';
import { requireAccess } from '@/lib/access';
import { MetricsCards } from '@/components/dashboard/metrics-cards';
import { PaymentAlerts } from '@/components/dashboard/payment-alerts';
import { RecentSales } from '@/components/dashboard/recent-sales';
import { SalesChart, type MonthlySalesPoint } from '@/components/dashboard/sales-chart';
import { LiveRefresh } from '@/components/live-refresh';
import { DashboardGreeting } from '@/components/dashboard/greeting';
import { PlanReminder } from '@/components/billing/plan-reminder';
import { CockpitGauges, type CockpitData } from '@/components/dashboard/cockpit-gauges';
import { getDashboardInsights } from '@/lib/dashboard-insights';
import { getMonthCashFlow, getNetProfit, getRecontacts, getTodayTasks, startOfTodayMx, type MessageContext } from '@/lib/dashboard-today';
import { getTemplateBodies } from '@/lib/follow-ups';
import { tenantPublicBase } from '@/lib/custom-domain';
import { headers } from 'next/headers';
import { MonthCashFlowCard, MonthPace, RecontactCard } from '@/components/dashboard/extras';
import { DashboardSections, type DashboardSection } from '@/components/dashboard/dashboard-sections';
import { TodayTasks } from '@/components/dashboard/today-tasks';
import { AgendaToday } from '@/components/agenda/agenda-today';
import { OnboardingChecklist } from '@/components/dashboard/onboarding-checklist';
import { getFirstSale, getOnboarding } from '@/lib/onboarding';
import { NetProfitCard } from '@/components/dashboard/net-profit';
import { AgentRanking, CollectionForecast, PaymentMixCard, QuoteFunnelCard, TopDestinations } from '@/components/dashboard/insights';

export const dynamic = 'force-dynamic';

// Los meses se cuentan en hora de Mexico: el servidor corre en UTC y una venta
// de las 7 pm del ultimo dia caeria en el mes siguiente.
const TIME_ZONE = 'America/Mexico_City';
const CHART_MONTHS = 12;

const monthKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit' });
const monthKey = (d: Date) => monthKeyFormat.format(d).slice(0, 7); // "2026-10"
const dayKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayKey = (d: Date) => dayKeyFormat.format(d); // "2026-10-09"

function lastMonths(now: Date, count: number) {
  const [year, month] = monthKey(now).split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - (count - 1 - i), 15));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    return {
      key,
      label: d.toLocaleDateString('es-MX', { month: 'short', timeZone: 'UTC' }).replace('.', ''),
      fullLabel: d.toLocaleDateString('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
      start: d,
    };
  });
}

export default async function DashboardPage() {
  // Con "solo lo mio" los indicadores muestran solo las ventas/clientes del usuario
  const access = await requireAccess('dashboard');

  // Get current month metrics
  const now = new Date();
  // Mismas reglas que la Torre de control: vencido = antes de hoy (hora de Mexico);
  // proximos = de hoy a 7 dias completos. Solo ventas (no cotizaciones) y sin canceladas.
  const todayStart = startOfTodayMx(now);
  const nextWeek = new Date(todayStart.getTime() + 8 * 86_400_000);
  const saleScope = { ...access.bookingScope, type: 'SALE', status: { not: 'CANCELLED' } };
  const unpaid = { in: ['PENDING', 'OVERDUE'] };

  // Run all queries in parallel for faster load
  // 24 meses: los 12 de la grafica + los 12 anteriores para comparar contra el año pasado
  const months = lastMonths(now, CHART_MONTHS * 2);
  // Un dia de margen antes del primer mes por la diferencia de zona horaria
  const chartFrom = new Date(Date.UTC(months[0].start.getUTCFullYear(), months[0].start.getUTCMonth(), 1) - 86_400_000);

  const [chartSales, departingSoon, upcomingPayments, overduePayments, recentSales] =
    await Promise.all([
      // Ventas de los ultimos 12 meses (grafica + tarjetas del mes)
      prisma.booking.findMany({
        where: {
          ...access.bookingScope,
          type: 'SALE',
          status: { not: 'CANCELLED' },
          saleDate: { gte: chartFrom },
        },
        select: { saleDate: true, totalPrice: true, netCost: true },
      }),

      // Viajan en los proximos 7 dias (para revisar que todo este listo)
      prisma.booking.count({
        where: { ...saleScope, departureDate: { gte: todayStart, lt: nextWeek } },
      }),

      // Upcoming payments (next 7 days)
      prisma.paymentPlan.findMany({
        where: {
          booking: saleScope,
          status: unpaid,
          dueDate: {
            gte: todayStart,
            lt: nextWeek,
          },
        },
        include: {
          booking: {
            include: {
              client: true,
            },
          },
        },
        orderBy: {
          dueDate: 'asc',
        },
      }),

      // Overdue payments
      prisma.paymentPlan.findMany({
        where: {
          booking: saleScope,
          status: unpaid,
          dueDate: {
            lt: todayStart,
          },
        },
        include: {
          booking: {
            include: {
              client: true,
            },
          },
        },
        orderBy: {
          dueDate: 'asc',
        },
      }),

      // Recent sales (las cotizaciones no: el enlace va a /sales/[id])
      prisma.booking.findMany({
        where: { ...access.bookingScope, type: 'SALE' },
        include: {
          client: true,
          destination: true,
        },
        orderBy: {
          saleDate: 'desc',
        },
        take: 5,
      }),
    ]);

  const byMonth = new Map<string, MonthlySalesPoint>(
    months.map((m) => [m.key, { month: m.key, label: m.label, fullLabel: m.fullLabel, sales: 0, profit: 0, count: 0 }])
  );
  for (const sale of chartSales) {
    const point = byMonth.get(monthKey(sale.saleDate));
    if (!point) continue;
    point.sales += sale.totalPrice;
    point.profit += sale.totalPrice - sale.netCost;
    point.count += 1;
  }
  const allPoints = [...byMonth.values()];
  const chartData = allPoints.slice(-CHART_MONTHS).map((p, i) => ({ ...p, lastYear: allPoints[i].sales }));
  const currentMonth = chartData[chartData.length - 1];

  // ─── Saludo: nombre y lo de hoy ───
  const todayKey = dayKey(now);
  const [me, departuresSoon] = await Promise.all([
    prisma.user.findUnique({
      where: { id: access.userId },
      select: {
        name: true,
        tenant: { select: { id: true, name: true, logo: true, anniversaryDate: true, customDomain: true, customDomainVerifiedAt: true, googleReviewUrl: true, facebookReviewUrl: true } },
      },
    }),
    prisma.booking.findMany({
      where: {
        ...access.bookingScope,
        type: 'SALE',
        status: { not: 'CANCELLED' },
        departureDate: { gte: new Date(now.getTime() - 36 * 3600_000), lte: new Date(now.getTime() + 36 * 3600_000) },
      },
      select: { departureDate: true },
    }),
  ]);
  // El propietario suele llamarse igual que la agencia: en ese caso no se usa como nombre
  const rawName = me?.name?.trim() || '';
  const firstName =
    rawName && rawName.toLowerCase() !== (me?.tenant.name || '').trim().toLowerCase()
      ? rawName.split(/\s+/)[0].replace(/^./, (c) => c.toUpperCase())
      : null;
  const paymentsDueToday = [...upcomingPayments, ...overduePayments].filter((p) => dayKey(p.dueDate) === todayKey).length;
  const departuresToday = departuresSoon.filter((b) => b.departureDate && dayKey(b.departureDate) === todayKey).length;
  const overdueBeforeToday = overduePayments.filter((p) => dayKey(p.dueDate) !== todayKey).length;

  // ─── Cabina de vuelo: meta, margen y cobranza del mes ───
  const [cy, cm] = currentMonth.month.split('-').map(Number);
  const monthStart = new Date(Date.UTC(cy, cm - 1, 1, 6)); // 00:00 en Mexico (UTC-6)
  // Comparacion justa: el mes en curso contra el mismo tramo del mes pasado
  // (del 1 al mismo dia), no contra el mes pasado completo.
  const prevMonthStart = new Date(Date.UTC(cy, cm - 2, 1, 6));
  const prevCutoff = new Date(Math.min(prevMonthStart.getTime() + (now.getTime() - monthStart.getTime()), monthStart.getTime()));
  const prevPeriod = chartSales.filter((s) => s.saleDate >= prevMonthStart && s.saleDate < prevCutoff);
  const prevLastDay = new Date(prevCutoff.getTime() - 1);
  const prevLabel = `vs 1–${prevLastDay.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: TIME_ZONE }).replace('.', '')}`;

  // Datos para llenar los mensajes de WhatsApp (plantillas de la agencia)
  const reqHeaders = await headers();
  const host = reqHeaders.get('host') ?? 'localhost';
  const origin = `${reqHeaders.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')}://${host}`;
  const agencyName = me?.tenant.name ?? '';
  const messageCtx: MessageContext = {
    agencyName,
    agentName: firstName ?? '',
    publicBase: me ? await tenantPublicBase(me.tenant, origin) : origin,
    reviewUrl: me?.tenant.googleReviewUrl || me?.tenant.facebookReviewUrl || null,
    templates: await getTemplateBodies(access.tenantId),
  };

  const [goals, dueThisMonth, insights, today, netProfit, recontacts, cashFlow, onboarding, firstSale] = await Promise.all([
    prisma.salesGoal.findMany({
      // Con "solo lo mio" se compara contra la meta propia; si no, la del equipo
      where: { tenantId: access.tenantId, month: cm, year: cy, ...(access.ownOnly && { userId: access.userId }) },
      select: { goalAmount: true },
    }),
    prisma.paymentPlan.findMany({
      where: { booking: { ...access.bookingScope, type: 'SALE', status: { not: 'CANCELLED' } }, dueDate: { gte: monthStart, lte: now } },
      select: { amount: true, paidAmount: true },
    }),
    getDashboardInsights(access, monthStart, now),
    getTodayTasks(access, messageCtx, now),
    getNetProfit(access, currentMonth, monthStart),
    getRecontacts(access, messageCtx, now),
    getMonthCashFlow(access, monthStart),
    getOnboarding(access),
    getFirstSale(access),
  ]);
  const goalAmount = goals.reduce((sum, g) => sum + g.goalAmount, 0);
  const due = dueThisMonth.reduce((sum, p) => sum + p.amount, 0);
  const collected = dueThisMonth.reduce((sum, p) => sum + Math.min(p.paidAmount || 0, p.amount), 0);
  const cockpit: CockpitData = {
    goalPct: goalAmount > 0 ? (currentMonth.sales / goalAmount) * 100 : null,
    monthSales: currentMonth.sales,
    goalAmount,
    suggestedGoal: (() => {
      // Promedio de los 3 meses completos anteriores (los que tuvieron ventas)
      const prev3 = chartData.slice(-4, -1).filter((p) => p.sales > 0);
      return prev3.length ? Math.round(prev3.reduce((t, p) => t + p.sales, 0) / prev3.length) : null;
    })(),
    canSetGoal: access.can('ventas', 'edit'),
    // Margen sobre el costo (igual que en Margenes y en cada venta)
    marginPct: currentMonth.sales - currentMonth.profit > 0 ? (currentMonth.profit / (currentMonth.sales - currentMonth.profit)) * 100 : 0,
    profit: currentMonth.profit,
    collectionPct: due > 0 ? (collected / due) * 100 : null,
    dueThisMonth: due,
    collectedThisMonth: collected,
  };

  // Lo que falta por cobrar de cada pago (un abono parcial ya cuenta)
  const owed = (list: { amount: number; paidAmount: number | null; bookingId: string }[]) => {
    const open = list.filter((p) => p.amount - (p.paidAmount || 0) > 0.01);
    return {
      amount: Math.round(open.reduce((t, p) => t + p.amount - (p.paidAmount || 0), 0) * 100) / 100,
      clients: new Set(open.map((p) => p.bookingId)).size,
      count: open.length,
    };
  };
  const upcomingOwed = owed(upcomingPayments);
  const overdueOwed = owed(overduePayments);
  const metrics = {
    monthlySales: currentMonth.sales,
    salesCount: currentMonth.count,
    departingSoon,
    upcomingAmount: upcomingOwed.amount,
    upcomingCount: upcomingOwed.count,
    upcomingClients: upcomingOwed.clients,
    overdueAmount: overdueOwed.amount,
    overdueClients: overdueOwed.clients,
    prevMonthlySales: prevPeriod.reduce((t, s) => t + s.totalPrice, 0),
    prevSalesCount: prevPeriod.length,
    prevLabel,
  };

  // Con un solo agente (o "solo lo mio") el ranking no aporta: se muestra el ritmo del mes
  const soloAgent = !insights.agents || insights.agents.length <= 1;
  // Tu tablero: cada quien muestra, oculta y ordena (lo repetido viene oculto de inicio)
  const sections: DashboardSection[] = [
    { id: 'cabina', label: 'Cabina de vuelo', full: true, tour: 'dash-cockpit', node: <CockpitGauges data={cockpit} /> },
    ...(netProfit ? [{ id: 'utilidad', label: 'Utilidad neta del mes', full: true, tour: 'dash-net', node: <NetProfitCard data={netProfit} /> }] : []),
    { id: 'grafica', label: 'Ventas por mes', full: true, tour: 'dash-chart', node: <SalesChart data={chartData} /> },
    { id: 'cobranza', label: 'Cobranza que viene', wide: true, node: <CollectionForecast weeks={insights.forecast} /> },
    soloAgent
      ? { id: 'ritmo', label: 'Tu ritmo del mes', node: <MonthPace weeks={insights.pace} agentName={insights.agents?.[0]?.name ?? firstName ?? undefined} /> }
      : { id: 'ritmo', label: 'Ranking de agentes', node: <AgentRanking agents={insights.agents!} /> },
    ...(cashFlow ? [{ id: 'flujo', label: 'Flujo de bancos del mes', node: <MonthCashFlowCard flow={cashFlow} /> }] : []),
    ...(recontacts?.length ? [{ id: 'recontactar', label: 'Para recontactar', node: <RecontactCard people={recontacts} /> }] : []),
    { id: 'destinos', label: 'Destinos y hoteles top', defaultHidden: true, node: <TopDestinations destinations={insights.destinations} hotels={insights.hotels} /> },
    { id: 'embudo', label: 'Embudo de cotizaciones', node: <QuoteFunnelCard funnel={insights.funnel} /> },
    { id: 'mezcla', label: 'Contado vs crédito', defaultHidden: true, node: <PaymentMixCard mix={insights.mix} /> },
    {
      id: 'alertas',
      label: 'Alertas de cobranza',
      tour: 'dash-activity',
      defaultHidden: true,
      node: <PaymentAlerts upcomingPayments={upcomingPayments} overduePayments={overduePayments} />,
    },
    { id: 'recientes', label: 'Ventas recientes', defaultHidden: true, node: <RecentSales sales={recentSales} /> },
  ];

  return (
    <div className="space-y-6">
      <DashboardGreeting
        firstName={firstName}
        paymentsDueToday={paymentsDueToday}
        departuresToday={departuresToday}
        overdueCount={overdueBeforeToday}
        agencyId={me?.tenant.id ?? access.tenantId}
        agencyName={agencyName}
        agencyLogo={me?.tenant.logo ?? null}
        agencyAnniversary={me?.tenant.anniversaryDate ? me.tenant.anniversaryDate.toISOString().slice(0, 10) : null}
      />

      {/* Recordatorio del plan: proximo pago y uso (solo administradores) */}
      <PlanReminder />

      {/* Tiempo real: si alguien vende o registra un abono, el Dashboard se actualiza solo */}
      <LiveRefresh entities={['sales', 'clients']} />

      {/* Agencia nueva: pasos para dejarla lista (solo administradores) */}
      {onboarding && <OnboardingChecklist steps={onboarding} tenantId={access.tenantId} />}

      {/* Agente nuevo: los pasos para su primera venta */}
      {firstSale && (
        <OnboardingChecklist
          steps={firstSale}
          tenantId={access.tenantId}
          storageId={`sale:${access.userId}`}
          texts={{ title: 'Tu primera venta', doneTitle: '¡Felicidades por tu primera venta! 🎉', doneText: 'Ya sabes el camino: cliente, cotización, link y venta. ¡A por la siguiente! ✈️' }}
        />
      )}

      {/* Lista de trabajo del dia: cobrar, pagar, dar seguimiento */}
      <div data-tour="dash-today">
        <TodayTasks tasks={today.tasks} more={today.more} />
      </div>

      {/* Cumpleaños y reuniones de hoy (se oculta si no hay nada) */}
      <AgendaToday />

      <div data-tour="dash-metrics">
        <MetricsCards metrics={metrics} />
      </div>

      {/* Tu tablero: cabina, utilidad, grafica y analitica; cada persona elige que ver y en que orden */}
      <DashboardSections sections={sections} />
    </div>
  );
}
