import Link from 'next/link';
import { startOfMonth } from 'date-fns';
import { prisma } from '@/lib/prisma';
import { platformAdminOr404 } from '@/lib/platform';
import { loadTenantRows, type TenantRow } from '@/lib/admin-data';
import { formatMoney } from '@/lib/plans';
import { getPlatformSettings, stripeActive } from '@/lib/platform-core';
import { Kpi, SectionCard, StatusPill, fmtDate, fromNow } from '@/components/admin/ui';

export const dynamic = 'force-dynamic';

const DAY = 86_400_000;

function MiniList({ rows, empty, right }: { rows: TenantRow[]; empty: string; right: (r: TenantRow) => React.ReactNode }) {
  if (rows.length === 0) return <p className="py-4 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="-my-2 divide-y">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={`/admin/agencias/${r.id}`} className="flex items-center justify-between gap-3 py-2 hover:text-primary">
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

export default async function AdminHome() {
  await platformAdminOr404();
  const [rows, settings, paidThisMonth] = await Promise.all([
    loadTenantRows(),
    getPlatformSettings(true),
    prisma.subscriptionPayment.aggregate({ where: { paidAt: { gte: startOfMonth(new Date()) } }, _sum: { amount: true }, _count: true }),
  ]);
  const now = Date.now();
  const soon = (d: Date | null) => d != null && d.getTime() >= now && d.getTime() - now <= 7 * DAY;

  const paying = rows.filter((r) => r.status === 'ACTIVE' && r.billingMode !== 'NONE');
  const trials = rows.filter((r) => r.status === 'TRIAL');
  const problems = rows.filter((r) => r.blocked || r.status === 'PAST_DUE' || r.warning);
  const legacy = rows.filter((r) => !r.status);
  const mrr = rows.filter((r) => !r.blocked && (r.status === 'ACTIVE' || r.status === 'PAST_DUE')).reduce((s, r) => s + r.monthly, 0);

  const upcoming = rows.filter((r) => r.status !== 'TRIAL' && soon(r.currentPeriodEnd)).sort((a, b) => +a.currentPeriodEnd! - +b.currentPeriodEnd!);
  const trialsEnding = trials.filter((r) => soon(r.trialEndsAt)).sort((a, b) => +a.trialEndsAt! - +b.trialEndsAt!);
  const newest = rows.slice(0, 6);
  const overLimits = rows.filter((r) => r.overUsers || r.overStorage);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Resumen de la plataforma</h1>
        <p className="text-sm text-muted-foreground">
          Cobro {settings.billingEnabled ? 'activo' : 'apagado (nadie se bloquea por pago)'} · Tarjeta {stripeActive(settings) ? 'activa' : 'apagada'} · Transferencia{' '}
          {settings.manualEnabled ? 'activa' : 'apagada'} · Tolerancia {settings.graceDays} días
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Agencias" value={rows.length} href="/admin/agencias" />
        <Kpi label="Pagando" value={paying.length} tone="good" href="/admin/agencias?estado=ACTIVE" />
        <Kpi label="En prueba" value={trials.length} href="/admin/agencias?estado=TRIAL" />
        <Kpi label="Con problema" value={problems.length} tone={problems.length ? 'bad' : 'default'} hint="Bloqueadas o pago vencido" href="/admin/agencias?estado=PROBLEM" />
        <Kpi label="Ingreso mensual" value={formatMoney(mrr)} hint="Estimado (anuales ÷ 12)" tone="good" />
        <Kpi label="Cobrado este mes" value={formatMoney(paidThisMonth._sum.amount ?? 0)} hint={`${paidThisMonth._count} pago(s)`} />
      </div>

      {legacy.length > 0 && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
          <b>{legacy.length} agencia(s) sin plan</b> (registradas antes de los planes): tienen todo incluido y no se les cobra.{' '}
          <Link href="/admin/agencias?estado=NONE" className="font-medium underline">
            Asignarles un plan
          </Link>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Próximos cobros (7 días)">
          <MiniList rows={upcoming} empty="Nadie tiene cobro esta semana." right={(r) => <><b className="block">{formatMoney(r.price, r.currency)}</b>{fmtDate(r.currentPeriodEnd)}</>} />
        </SectionCard>
        <SectionCard title="Pruebas que terminan (7 días)">
          <MiniList rows={trialsEnding} empty="Ninguna prueba termina esta semana." right={(r) => <>{fromNow(r.trialEndsAt)}</>} />
        </SectionCard>
        <SectionCard title="Con problema">
          <MiniList rows={problems} empty="Todo en orden." right={(r) => <StatusPill status={r.status} blocked={r.blocked} />} />
        </SectionCard>
        <SectionCard title="Pasaron su límite">
          <MiniList
            rows={overLimits}
            empty="Nadie ha pasado los límites de su plan."
            right={(r) => <span className="text-red-600 dark:text-red-400">{[r.overUsers && 'usuarios', r.overStorage && 'espacio'].filter(Boolean).join(' y ')}</span>}
          />
        </SectionCard>
        <SectionCard title="Últimas altas" className="lg:col-span-2">
          <MiniList rows={newest} empty="Aún no hay agencias." right={(r) => <><StatusPill status={r.status} blocked={r.blocked} /><span className="mt-0.5 block text-muted-foreground">{fromNow(r.createdAt)}</span></>} />
        </SectionCard>
      </div>
    </div>
  );
}
