import Link from 'next/link';
import { format, startOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import { prisma } from '@/lib/prisma';
import { platformAdminOr404 } from '@/lib/platform';
import { loadTenantRows, type TenantRow } from '@/lib/admin-data';
import { loadAdminStats } from '@/lib/admin-stats';
import { formatMoney } from '@/lib/plans';
import { getPlatformSettings, stripeActive } from '@/lib/platform-core';
import { StatusPill, fmtDate, fromNow } from '@/components/admin/ui';
import { ActivityFeed, ChartCard, PlanBreakdown, RevenueChart, SignupsChart, StatCard, StatusDonut } from '@/components/admin/charts';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const DAY = 86_400_000;

function MiniList({ rows, empty, right }: { rows: TenantRow[]; empty: string; right: (r: TenantRow) => React.ReactNode }) {
  if (rows.length === 0) return <p className="py-4 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="-my-1 divide-y">
      {rows.slice(0, 6).map((r) => (
        <li key={r.id}>
          <Link href={`/admin/agencias/${r.id}`} className="flex items-center justify-between gap-3 rounded-lg px-1 py-2 transition-colors hover:bg-muted/50">
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{r.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{r.planName ?? 'Sin plan'}</span>
            </span>
            <span className="shrink-0 text-right text-xs">{right(r)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function greeting() {
  const h = Number(new Intl.DateTimeFormat('es-MX', { hour: 'numeric', hour12: false, timeZone: 'America/Mexico_City' }).format(new Date()));
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
}

function Pill({ on, label }: { on: boolean; label: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset', on ? 'bg-emerald-400/10 text-emerald-200 ring-emerald-400/30' : 'bg-white/5 text-slate-400 ring-white/10')}>
      <span className={cn('h-1.5 w-1.5 rounded-full', on ? 'bg-emerald-400' : 'bg-slate-500')} />
      {label}
    </span>
  );
}

export default async function AdminHome() {
  const admin = await platformAdminOr404();
  const [rows, settings, paidThisMonth, me] = await Promise.all([
    loadTenantRows(),
    getPlatformSettings(true),
    prisma.subscriptionPayment.aggregate({ where: { paidAt: { gte: startOfMonth(new Date()) } }, _sum: { amount: true }, _count: true }),
    prisma.user.findUnique({ where: { email: admin.email }, select: { totpEnabledAt: true } }),
  ]);
  const stats = await loadAdminStats(rows);
  const now = Date.now();
  const soon = (d: Date | null) => d != null && d.getTime() >= now && d.getTime() - now <= 7 * DAY;

  const paying = rows.filter((r) => r.status === 'ACTIVE' && r.billingMode !== 'NONE');
  const trials = rows.filter((r) => r.status === 'TRIAL');
  const problems = rows.filter((r) => r.blocked || r.status === 'PAST_DUE' || r.warning);
  const legacy = rows.filter((r) => !r.status);
  const mrr = rows.filter((r) => !r.blocked && (r.status === 'ACTIVE' || r.status === 'PAST_DUE')).reduce((s, r) => s + r.monthly, 0);

  const upcoming = rows.filter((r) => r.status !== 'TRIAL' && soon(r.currentPeriodEnd)).sort((a, b) => +a.currentPeriodEnd! - +b.currentPeriodEnd!);
  const trialsEnding = trials.filter((r) => soon(r.trialEndsAt)).sort((a, b) => +a.trialEndsAt! - +b.trialEndsAt!);
  const overLimits = rows.filter((r) => r.overUsers || r.overStorage);
  const firstName = admin.name.split(' ')[0];

  return (
    <div className="space-y-6">
      {/* Tu cuenta controla todas las agencias: recomendar la verificacion en dos pasos */}
      {me && !me.totpEnabledAt && (
        <Link href="/profile" className="flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
          <span className="text-lg">🔐</span>
          <span className="flex-1">
            <b>Protege este panel:</b> activa la verificación en dos pasos en Mi perfil. Es gratis y toma 1 minuto.
          </span>
          <span className="font-semibold">Activar →</span>
        </Link>
      )}
      {/* Encabezado */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-indigo-950 to-blue-900 p-6 text-white shadow-xl sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-indigo-500/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-cyan-400/20 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm capitalize text-indigo-200">{format(new Date(), "EEEE d 'de' MMMM", { locale: es })}</p>
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl">
              {greeting()}, {firstName} 👋
            </h1>
            <p className="mt-1 text-sm text-indigo-100/80">Así va TravelFlow hoy.</p>
          </div>
          <div className="text-right">
            <p className="text-xs uppercase tracking-wider text-indigo-200">Ingreso mensual estimado</p>
            <p className="text-3xl font-bold sm:text-4xl">{formatMoney(mrr)}</p>
          </div>
        </div>
        <div className="relative mt-5 flex flex-wrap gap-2">
          <Pill on={settings.billingEnabled} label="Cobro" />
          <Pill on={stripeActive(settings)} label="Tarjeta" />
          <Pill on={settings.manualEnabled} label="Transferencia" />
          <Pill on={settings.showPricing} label="Precios en la página" />
          <span className="inline-flex items-center rounded-full bg-white/5 px-2.5 py-1 text-xs text-slate-300 ring-1 ring-inset ring-white/10">Tolerancia {settings.graceDays} días</span>
        </div>
      </section>

      {/* Indicadores */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Agencias" value={rows.length} icon="building" accent="bg-indigo-500" href="/admin/agencias" />
        <StatCard label="Pagando" value={paying.length} icon="check" accent="bg-emerald-500" href="/admin/agencias?estado=ACTIVE" delay={0.05} />
        <StatCard label="En prueba" value={trials.length} icon="clock" accent="bg-sky-500" href="/admin/agencias?estado=TRIAL" delay={0.1} />
        <StatCard label="Con problema" value={problems.length} hint="Bloqueadas o pago vencido" icon="alert" accent="bg-red-500" href="/admin/agencias?estado=PROBLEM" delay={0.15} />
        <StatCard label="Ingreso mensual" value={mrr} currency hint="Anuales ÷ 12" icon="coins" accent="bg-violet-500" delay={0.2} />
        <StatCard label="Cobrado este mes" value={paidThisMonth._sum.amount ?? 0} currency hint={`${paidThisMonth._count} pago(s)`} icon="wallet" accent="bg-amber-500" delay={0.25} />
      </div>

      {legacy.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
          <span>
            <b>{legacy.length} agencia(s) sin plan</b>: tienen todo incluido y no se les cobra.
          </span>
          <Link href="/admin/agencias?estado=NONE" className="font-medium underline">
            Asignarles un plan
          </Link>
        </div>
      )}

      {/* Graficas */}
      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard title="Cobrado por mes" subtitle="Pagos de los últimos 12 meses" className="lg:col-span-2" delay={0.1}>
          <RevenueChart data={stats.months} />
        </ChartCard>
        <ChartCard title="Agencias por estado" delay={0.15}>
          <StatusDonut data={stats.statuses} />
        </ChartCard>
        <ChartCard title="Altas por mes" subtitle="Agencias nuevas" delay={0.2}>
          <SignupsChart data={stats.months} />
        </ChartCard>
        <ChartCard title="Por plan" subtitle="Agencias e ingreso mensual" delay={0.25}>
          <PlanBreakdown data={stats.plans} />
        </ChartCard>
        <ChartCard title="Actividad en vivo" subtitle="Altas, pagos y uso de las agencias" className="lg:row-span-2" delay={0.3}>
          <ActivityFeed items={stats.feed} />
        </ChartCard>
        <ChartCard title="Próximos cobros" subtitle="Siguientes 7 días" delay={0.35}>
          <MiniList rows={upcoming} empty="Nadie tiene cobro esta semana." right={(r) => <><b className="block">{formatMoney(r.price, r.currency)}</b>{fmtDate(r.currentPeriodEnd)}</>} />
        </ChartCard>
        <ChartCard title="Pruebas por terminar" subtitle="Siguientes 7 días" delay={0.4}>
          <MiniList rows={trialsEnding} empty="Ninguna prueba termina esta semana." right={(r) => <>{fromNow(r.trialEndsAt)}</>} />
        </ChartCard>
        <ChartCard title="Con problema" delay={0.45}>
          <MiniList rows={problems} empty="Todo en orden. 🎉" right={(r) => <StatusPill status={r.status} blocked={r.blocked} />} />
        </ChartCard>
        <ChartCard title="Pasaron su límite" delay={0.5}>
          <MiniList
            rows={overLimits}
            empty="Nadie ha pasado los límites de su plan."
            right={(r) => <span className="text-red-600 dark:text-red-400">{[r.overUsers && 'usuarios', r.overStorage && 'espacio'].filter(Boolean).join(' y ')}</span>}
          />
        </ChartCard>
      </div>
    </div>
  );
}
