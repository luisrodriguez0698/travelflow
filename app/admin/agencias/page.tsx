import Link from 'next/link';
import { Suspense } from 'react';
import { TenantFilters } from '@/components/admin/tenant-filters';
import { prisma } from '@/lib/prisma';
import { platformAdminOr404 } from '@/lib/platform';
import { loadTenantRows } from '@/lib/admin-data';
import { BILLING_MODE_LABELS, STATUS_LABELS, SUBSCRIPTION_STATUSES, formatBytes, formatMoney, type BillingMode } from '@/lib/plans';
import { HealthPill, StatusPill, UsageBar, fmtDate, fromNow, since } from '@/components/admin/ui';

export const dynamic = 'force-dynamic';

const FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Todas' },
  ...SUBSCRIPTION_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] })),
  { value: 'PROBLEM', label: 'Con problema' },
  { value: 'RISK', label: 'En riesgo de irse' },
  { value: 'WATCH', label: 'Vigilar' },
  { value: 'NONE', label: 'Sin plan' },
];

export default async function AdminTenantsPage(
  props: { searchParams: Promise<{ q?: string; estado?: string; plan?: string }> }
) {
  const searchParams = await props.searchParams;
  await platformAdminOr404();
  const q = (searchParams.q ?? '').trim().toLowerCase();
  const estado = searchParams.estado ?? '';
  const planFilter = searchParams.plan ?? '';
  const [all, plans] = await Promise.all([loadTenantRows(), prisma.plan.findMany({ orderBy: { sortOrder: 'asc' }, select: { id: true, name: true } })]);

  const rows = all.filter((r) => {
    if (q && !`${r.name} ${r.email} ${r.phone}`.toLowerCase().includes(q)) return false;
    if (planFilter && r.planId !== planFilter) return false;
    if (estado === 'NONE') return !r.status;
    if (estado === 'PROBLEM') return Boolean(r.blocked || r.status === 'PAST_DUE' || r.warning);
    if (estado === 'RISK') return r.health.level === 'risk';
    if (estado === 'WATCH') return r.health.level === 'watch';
    if (estado) return r.status === estado;
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Agencias</h1>
          <p className="text-sm text-muted-foreground">
            {rows.length} de {all.length} agencia(s)
          </p>
        </div>
        <Suspense fallback={null}>
          <TenantFilters statuses={FILTERS.filter((f) => f.value)} plans={plans} />
        </Suspense>
      </div>

      {/* Celular: una tarjeta por agencia (sin deslizar de lado) */}
      <div className="space-y-2.5 lg:hidden">
        {rows.length === 0 && <p className="rounded-2xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground">Ninguna agencia coincide con el filtro.</p>}
        {rows.map((r) => (
          <Link key={r.id} href={`/admin/agencias/${r.id}`} className="block rounded-2xl border bg-card p-4 shadow-sm transition active:scale-[0.99]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{r.name}</p>
                <p className="truncate text-xs text-muted-foreground">{r.email}</p>
              </div>
              <HealthPill health={r.health} />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
              <StatusPill status={r.status} blocked={r.blocked} />
              <span className="rounded-full bg-muted px-2 py-0.5 font-medium">{r.planName ?? 'Todo incluido'}</span>
              {r.billingMode && (
                <span className="font-medium tabular-nums text-muted-foreground">
                  {r.billingMode === 'NONE' ? 'Sin costo' : `${formatMoney(r.price, r.currency)}/${r.interval === 'YEARLY' ? 'año' : 'mes'}`}
                </span>
              )}
            </div>
            {r.health.reasons[0] && <p className="mt-1.5 line-clamp-2 text-[11px] text-muted-foreground">{r.health.reasons[0]}</p>}
            <div className="mt-3 grid grid-cols-2 gap-3 border-t pt-3">
              <UsageBar used={r.users} max={r.maxUsers} label={r.maxUsers != null ? `${r.users} / ${r.maxUsers} usuarios` : `${r.users} usuarios`} />
              <UsageBar
                used={r.storageBytes}
                max={r.maxStorageBytes}
                label={r.maxStorageBytes != null ? `${formatBytes(r.storageBytes)} / ${formatBytes(r.maxStorageBytes)}` : formatBytes(r.storageBytes)}
              />
            </div>
            <p className="mt-2.5 text-[11px] text-muted-foreground">
              {r.status === 'TRIAL'
                ? `Prueba hasta ${fmtDate(r.trialEndsAt)} (${fromNow(r.trialEndsAt)})`
                : r.currentPeriodEnd
                  ? `Próximo cobro ${fmtDate(r.currentPeriodEnd)} (${fromNow(r.currentPeriodEnd)})`
                  : `Con nosotros ${since(r.createdAt)}`}
            </p>
          </Link>
        ))}
      </div>

      <div className="hidden overflow-x-auto rounded-2xl border bg-card shadow-sm lg:block">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Agencia</th>
              <th className="px-3 py-3 font-medium">Plan</th>
              <th className="px-3 py-3 font-medium">Estado</th>
              <th className="px-3 py-3 font-medium">Salud</th>
              <th className="px-3 py-3 font-medium">Cobro</th>
              <th className="px-3 py-3 font-medium">Próximo cobro / prueba</th>
              <th className="px-3 py-3 font-medium">Usuarios</th>
              <th className="px-3 py-3 font-medium">Espacio</th>
              <th className="px-3 py-3 font-medium">Con nosotros</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-muted-foreground">
                  Ninguna agencia coincide con el filtro.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-muted/30">
                <td className="px-4 py-3">
                  <Link href={`/admin/agencias/${r.id}`} className="font-medium hover:text-primary hover:underline">
                    {r.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">{r.email}</p>
                </td>
                <td className="px-3 py-3">{r.planName ?? <span className="text-muted-foreground">Todo incluido</span>}</td>
                <td className="px-3 py-3">
                  <StatusPill status={r.status} blocked={r.blocked} />
                </td>
                <td className="px-3 py-3">
                  <HealthPill health={r.health} />
                  {r.health.reasons[0] && <p className="mt-0.5 max-w-[11rem] truncate text-[11px] text-muted-foreground">{r.health.reasons[0]}</p>}
                </td>
                <td className="px-3 py-3">
                  {r.billingMode ? (
                    <>
                      <p className="font-medium tabular-nums">
                        {r.billingMode === 'NONE' ? 'Sin costo' : `${formatMoney(r.price, r.currency)}/${r.interval === 'YEARLY' ? 'año' : 'mes'}`}
                      </p>
                      <p className="text-xs text-muted-foreground">{BILLING_MODE_LABELS[r.billingMode as BillingMode]?.split(' (')[0]}</p>
                    </>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-3 py-3 text-xs">
                  {r.status === 'TRIAL' ? (
                    <>
                      <p>Prueba hasta {fmtDate(r.trialEndsAt)}</p>
                      <p className="text-muted-foreground">{fromNow(r.trialEndsAt)}</p>
                    </>
                  ) : r.currentPeriodEnd ? (
                    <>
                      <p className={r.currentPeriodEnd < new Date() ? 'font-semibold text-red-600 dark:text-red-400' : ''}>{fmtDate(r.currentPeriodEnd)}</p>
                      <p className="text-muted-foreground">{fromNow(r.currentPeriodEnd)}</p>
                    </>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-3 py-3">
                  <UsageBar used={r.users} max={r.maxUsers} label={r.maxUsers != null ? `${r.users} / ${r.maxUsers}` : `${r.users}`} />
                </td>
                <td className="px-3 py-3">
                  <UsageBar
                    used={r.storageBytes}
                    max={r.maxStorageBytes}
                    label={r.maxStorageBytes != null ? `${formatBytes(r.storageBytes)} / ${formatBytes(r.maxStorageBytes)}` : formatBytes(r.storageBytes)}
                  />
                </td>
                <td className="px-3 py-3 text-xs">
                  <p>{since(r.createdAt)}</p>
                  <p className="text-muted-foreground">desde {fmtDate(r.createdAt)}</p>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
