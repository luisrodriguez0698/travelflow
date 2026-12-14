import Link from 'next/link';
import { format, startOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import { prisma } from '@/lib/prisma';
import { platformAdminOr404 } from '@/lib/platform';
import { loadTenantRows, type TenantRow } from '@/lib/admin-data';
import { loadAdminStats } from '@/lib/admin-stats';
import { formatMoney } from '@/lib/plans';
import { getPlatformSettings, stripeActive } from '@/lib/platform-core';
import { HealthPill, StatusPill, fmtDate, fromNow } from '@/components/admin/ui';
import { Mail, MessageCircle } from 'lucide-react';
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

/** WhatsApp de la agencia (10 digitos = Mexico). */
function waLink(phone: string, agency: string): string | null {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 10) digits = `52${digits}`;
  if (digits.length < 11) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(`Hola, te escribo de NIIX. ¿Cómo les va con el sistema en ${agency}? ¿Te puedo ayudar en algo?`)}`;
}

function RiskList({ rows }: { rows: TenantRow[] }) {
  if (rows.length === 0) return <p className="py-4 text-center text-sm text-muted-foreground">Ninguna agencia en riesgo. 🎉</p>;
  return (
    <ul className="-my-1 divide-y">
      {rows.slice(0, 8).map((r) => {
        const wa = waLink(r.phone, r.name);
        return (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <Link href={`/admin/agencias/${r.id}`} className="min-w-0 flex-1 rounded-lg px-1 hover:bg-muted/50">
              <span className="flex items-center gap-2">
                <span className="min-w-0 truncate text-sm font-medium">{r.name}</span>
                <HealthPill health={r.health} />
              </span>
              <span className="block truncate text-xs text-muted-foreground">{r.health.reasons.join(' · ')}</span>
            </Link>
            <span className="flex shrink-0 gap-1.5">
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300">
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                </a>
              )}
              {r.email && (
                <a href={`mailto:${r.email}`} className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-500/20 dark:text-sky-300">
                  <Mail className="h-3.5 w-3.5" /> Correo
                </a>
              )}
            </span>
          </li>
        );
      })}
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
  const [rows, settings, paidThisMonth] = await Promise.all([
    loadTenantRows(),
    getPlatformSettings(true),
    prisma.subscriptionPayment.aggregate({ where: { paidAt: { gte: startOfMonth(new Date()) } }, _sum: { amount: true }, _count: true }),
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
  // Salud: en riesgo (peor primero) y las que se fueron en 30 dias
  const atRisk = rows.filter((r) => r.health.level === 'risk').sort((a, b) => a.health.score - b.health.score);
  const watch = rows.filter((r) => r.health.level === 'watch');
  const left30 = rows.filter((r) => r.status === 'CANCELED' && r.canceledAt && now - r.canceledAt.getTime() <= 30 * DAY);
  const base30 = paying.length + left30.length;
  const churn = base30 > 0 ? Math.round((left30.length / base30) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-indigo-950 to-blue-900 p-5 text-white shadow-xl sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-indigo-500/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-cyan-400/20 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm capitalize text-indigo-200">{format(new Date(), "EEEE d 'de' MMMM", { locale: es })}</p>
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl">
              {greeting()}, {firstName} 👋
            </h1>
            <p className="mt-1 text-sm text-indigo-100/80">Así va NIIX hoy.</p>
          </div>
          <div className="sm:text-right">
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
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Agencias" value={rows.length} icon="building" accent="bg-indigo-500" href="/admin/agencias" />
        <StatCard label="Pagando" value={paying.length} icon="check" accent="bg-emerald-500" href="/admin/agencias?estado=ACTIVE" delay={0.05} />
        <StatCard label="En prueba" value={trials.length} icon="clock" accent="bg-sky-500" href="/admin/agencias?estado=TRIAL" delay={0.1} />
        <StatCard label="Con problema" value={problems.length} hint="Bloqueadas o pago vencido" icon="alert" accent="bg-red-500" href="/admin/agencias?estado=PROBLEM" delay={0.15} />
        <StatCard label="Ingreso mensual" value={mrr} currency hint="Anuales ÷ 12" icon="coins" accent="bg-violet-500" delay={0.2} />
        <StatCard label="Cobrado este mes" value={paidThisMonth._sum.amount ?? 0} currency hint={`${paidThisMonth._count} pago(s)`} icon="wallet" accent="bg-amber-500" delay={0.25} />
        <StatCard label="En riesgo de irse" value={atRisk.length} hint={`${watch.length} para vigilar`} icon="heart" accent="bg-rose-500" href="/admin/agencias?estado=RISK" delay={0.3} />
        <StatCard label="Se fueron (30 días)" value={left30.length} hint={`Cancelación ${churn}%`} icon="leave" accent="bg-slate-500" href="/admin/agencias?estado=CANCELED" delay={0.35} />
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

      {/* Salud: a quien escribirle antes de que se vaya */}
      <ChartCard title="Agencias en riesgo de irse" subtitle="No entran, no venden o tienen el pago atrasado. Escríbeles antes de que cancelen." delay={0.05}>
        <RiskList rows={atRisk} />
      </ChartCard>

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
