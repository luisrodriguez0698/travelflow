import Link from 'next/link';
import { Search } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { platformAdminOr404 } from '@/lib/platform';
import { loadTenantRows } from '@/lib/admin-data';
import { BILLING_MODE_LABELS, STATUS_LABELS, SUBSCRIPTION_STATUSES, formatBytes, formatMoney, type BillingMode } from '@/lib/plans';
import { StatusPill, UsageBar, fmtDate, fromNow, since } from '@/components/admin/ui';

export const dynamic = 'force-dynamic';

const FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Todas' },
  ...SUBSCRIPTION_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] })),
  { value: 'PROBLEM', label: 'Con problema' },
  { value: 'NONE', label: 'Sin plan' },
];

const selectCls = 'h-9 rounded-md border border-input bg-background px-2 text-sm';

export default async function AdminTenantsPage({ searchParams }: { searchParams: { q?: string; estado?: string; plan?: string } }) {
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
        <form className="flex flex-wrap items-center gap-2" action="/admin/agencias">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <input name="q" defaultValue={searchParams.q ?? ''} placeholder="Nombre, correo o teléfono" className={`${selectCls} w-56 pl-8`} />
          </div>
          <select name="estado" defaultValue={estado} className={selectCls}>
            {FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
          <select name="plan" defaultValue={planFilter} className={selectCls}>
            <option value="">Todos los planes</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button type="submit" className="h-9 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            Filtrar
          </button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Agencia</th>
              <th className="px-3 py-3 font-medium">Plan</th>
              <th className="px-3 py-3 font-medium">Estado</th>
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
                <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">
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
