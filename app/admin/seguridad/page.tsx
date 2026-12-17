import Link from 'next/link';
import type { Prisma } from '@prisma/client';
import { prismaBase } from '@/lib/prisma';
import { platformAdminOr404 } from '@/lib/platform';
import { Kpi, SectionCard } from '@/components/admin/ui';
import {
  ALERT_LIMITS,
  SECURITY_EVENTS,
  SECURITY_RANGES,
  SECURITY_RANGE_LABEL,
  SECURITY_RETENTION_DAYS,
  isSecurityEventType,
  parseSecurityRange,
  securityLabel,
  summarizeSecurity,
  type SecurityRange,
  type SecuritySeverity,
} from '@/lib/security-shared';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const LIST_LIMIT = 200;
const SUMMARY_LIMIT = 20000;

// Hora de Mexico (el servidor corre en UTC)
const fmtWhen = (d: Date) =>
  new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Mexico_City' }).format(d);

const SEVERITY_STYLE: Record<SecuritySeverity, string> = {
  info: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  warning: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  critical: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
};

type Filters = { range: SecurityRange; type?: string; tenant?: string; q?: string };

function hrefWith(current: Filters, change: Partial<Filters>): string {
  const next = { ...current, ...change };
  const sp = new URLSearchParams();
  if (next.range !== '7d') sp.set('range', next.range);
  if (next.type) sp.set('type', next.type);
  if (next.tenant) sp.set('tenant', next.tenant);
  if (next.q) sp.set('q', next.q);
  const qs = sp.toString();
  return `/admin/seguridad${qs ? `?${qs}` : ''}`;
}

function detailText(details: Prisma.JsonValue | null): string {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return '';
  const d = details as Record<string, unknown>;
  if (typeof d.detail === 'string') return d.detail;
  const parts: string[] = [];
  if (typeof d.portal === 'string') parts.push(`portal ${d.portal}`);
  if (typeof d.event === 'string') parts.push(`evento ${d.event.slice(0, 8)}…`);
  if (typeof d.path === 'string') parts.push(d.path);
  if (d.scope === 'ip') parts.push('por IP');
  if (d.linkValid === false) parts.push('link inexistente');
  if (typeof d.where === 'string') parts.push(d.where);
  return parts.join(' · ');
}

export default async function AdminSecurityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await platformAdminOr404();
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  const filters: Filters = {
    range: parseSecurityRange(one(sp.range)),
    type: isSecurityEventType(one(sp.type)) ? one(sp.type) : undefined,
    tenant: one(sp.tenant)?.slice(0, 40),
    q: one(sp.q)?.slice(0, 120),
  };

  const since = new Date(Date.now() - SECURITY_RANGES[filters.range] * 24 * 60 * 60 * 1000);
  const base: Prisma.SecurityEventWhereInput = {
    createdAt: { gte: since },
    ...(filters.tenant ? { tenantId: filters.tenant } : {}),
    ...(filters.q ? { OR: [{ ip: filters.q }, { email: { contains: filters.q.toLowerCase() } }] } : {}),
  };
  const listWhere: Prisma.SecurityEventWhereInput = { ...base, ...(filters.type ? { type: filters.type } : {}) };

  const [lite, events, alerts] = await Promise.all([
    prismaBase.securityEvent.findMany({
      where: base,
      select: { type: true, ip: true, email: true, tenantId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: SUMMARY_LIMIT,
    }),
    prismaBase.securityEvent.findMany({ where: listWhere, orderBy: { createdAt: 'desc' }, take: LIST_LIMIT }),
    prismaBase.securityEvent.findMany({ where: { ...base, type: 'SECURITY_ALERT' }, orderBy: { createdAt: 'desc' }, take: 10 }),
  ]);
  const summary = summarizeSecurity(lite);

  const tenantIds = [
    ...new Set([...events.map((e) => e.tenantId), ...summary.topTenants.map((t) => t.tenantId), filters.tenant].filter((id): id is string => Boolean(id))),
  ];
  const tenants = new Map(
    (await prismaBase.tenant.findMany({ where: { id: { in: tenantIds } }, select: { id: true, name: true } })).map((t) => [t.id, t.name])
  );
  const tenantName = (id: string | null) => (id ? tenants.get(id) ?? 'Agencia eliminada' : null);
  const hasFilters = Boolean(filters.type || filters.tenant || filters.q);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Seguridad</h1>
        <p className="text-sm text-muted-foreground">
          Intentos fallidos, bloqueos y accesos indebidos en todas las agencias. Si algo se sale de lo normal te llega un correo. Se guardan{' '}
          {SECURITY_RETENTION_DAYS} días.
        </p>
      </div>

      {/* Filtros: periodo, tipo y busqueda (IP o correo) */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border bg-card p-0.5 shadow-sm">
          {(Object.keys(SECURITY_RANGES) as SecurityRange[]).map((r) => (
            <Link
              key={r}
              href={hrefWith(filters, { range: r })}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium',
                filters.range === r ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {SECURITY_RANGE_LABEL[r]}
            </Link>
          ))}
        </div>
        <form action="/admin/seguridad" className="flex flex-1 flex-wrap items-center gap-2">
          {filters.range !== '7d' && <input type="hidden" name="range" value={filters.range} />}
          {filters.tenant && <input type="hidden" name="tenant" value={filters.tenant} />}
          <select
            name="type"
            defaultValue={filters.type ?? ''}
            aria-label="Tipo de evento"
            className="h-8 rounded-md border bg-background px-2 text-xs"
          >
            <option value="">Todos los tipos</option>
            {Object.entries(SECURITY_EVENTS).map(([key, v]) => (
              <option key={key} value={key}>
                {v.label}
              </option>
            ))}
          </select>
          <input
            name="q"
            defaultValue={filters.q ?? ''}
            placeholder="IP o correo"
            aria-label="Buscar por IP o correo"
            className="h-8 w-44 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs sm:flex-none"
          />
          <button type="submit" className="h-8 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground">
            Filtrar
          </button>
          {hasFilters && (
            <Link href={hrefWith({ range: filters.range }, {})} className="text-xs text-muted-foreground hover:text-foreground hover:underline">
              Quitar filtros
            </Link>
          )}
        </form>
      </div>

      {filters.tenant && (
        <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          Solo la agencia{' '}
          <Link href={`/admin/agencias/${filters.tenant}`} className="font-medium text-primary hover:underline">
            {tenantName(filters.tenant)}
          </Link>
          .
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Inicios fallidos"
          value={summary.failedLogins.toLocaleString('es-MX')}
          hint="Contraseña, correo o 2FA incorrectos"
          tone={summary.failedLogins >= ALERT_LIMITS.failedLogins ? 'warn' : 'default'}
          href={hrefWith(filters, { type: 'LOGIN_FAILED' })}
        />
        <Kpi
          label="Bloqueos"
          value={summary.blocks.toLocaleString('es-MX')}
          hint="Login, PIN del portal y eventos"
          tone={summary.blocks > 0 ? 'warn' : 'default'}
        />
        <Kpi
          label="Accesos indebidos"
          value={summary.critical.toLocaleString('es-MX')}
          hint="Otra agencia o el panel de NIIX"
          tone={summary.critical > 0 ? 'bad' : 'good'}
          href={hrefWith(filters, { type: 'CROSS_TENANT_DENIED' })}
        />
        <Kpi
          label="Alertas enviadas"
          value={summary.alerts.toLocaleString('es-MX')}
          hint={`${summary.distinctIps.toLocaleString('es-MX')} IPs distintas`}
          tone={summary.alerts > 0 ? 'bad' : 'good'}
          href={hrefWith(filters, { type: 'SECURITY_ALERT' })}
        />
      </div>
      {lite.length >= SUMMARY_LIMIT && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Hay muchísimos eventos en este periodo: los totales cuentan los {SUMMARY_LIMIT.toLocaleString('es-MX')} más recientes.
        </p>
      )}

      {alerts.length > 0 && (
        <SectionCard title="Alertas">
          <ul className="space-y-2">
            {alerts.map((a) => {
              const d = (a.details ?? {}) as Record<string, unknown>;
              return (
                <li key={a.id} className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm dark:border-red-500/30 dark:bg-red-500/10">
                  <p className="font-medium text-red-800 dark:text-red-300">{typeof d.title === 'string' ? d.title : 'Alerta'}</p>
                  <p className="text-red-900/80 dark:text-red-200/80">{typeof d.detail === 'string' ? d.detail : ''}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{fmtWhen(a.createdAt)}</p>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      )}

      {/* Lo mas repetido: de donde vienen y a quien atacan */}
      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="IPs con más problemas">
          <TopList
            empty="Sin intentos fallidos."
            rows={summary.topIps.map((r) => ({
              key: r.ip,
              label: r.ip,
              sub: r.accounts > 1 ? `${r.accounts} cuentas distintas` : undefined,
              count: r.count,
              href: hrefWith(filters, { q: r.ip, type: undefined }),
              warn: r.accounts >= ALERT_LIMITS.emailsPerIp,
            }))}
          />
        </SectionCard>
        <SectionCard title="Cuentas más intentadas">
          <TopList
            empty="Sin intentos fallidos."
            rows={summary.topEmails.map((r) => ({ key: r.email, label: r.email, count: r.count, href: hrefWith(filters, { q: r.email, type: undefined }) }))}
          />
        </SectionCard>
        <SectionCard title="Agencias con más eventos">
          <TopList
            empty="Ninguna agencia con problemas."
            rows={summary.topTenants.map((r) => ({
              key: r.tenantId,
              label: tenantName(r.tenantId) ?? '—',
              count: r.count,
              href: hrefWith(filters, { tenant: r.tenantId, type: undefined }),
            }))}
          />
        </SectionCard>
      </div>

      <SectionCard title={`Eventos${filters.type ? `: ${securityLabel(filters.type)}` : ''}`} action={<span className="text-xs text-muted-foreground">Últimos {LIST_LIMIT}</span>}>
        {events.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nada en este periodo. Todo tranquilo.</p>
        ) : (
          <>
            {/* Celular: lista compacta */}
            <ul className="divide-y md:hidden">
              {events.map((e) => (
                <li key={e.id} className="space-y-1 py-2.5 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <SeverityBadge severity={e.severity as SecuritySeverity} label={securityLabel(e.type)} />
                    <span className="shrink-0 text-xs text-muted-foreground">{fmtWhen(e.createdAt)}</span>
                  </div>
                  {e.email && <p className="break-all">{e.email}</p>}
                  <p className="break-all text-xs text-muted-foreground">
                    {[tenantName(e.tenantId), e.ip, detailText(e.details)].filter(Boolean).join(' · ')}
                  </p>
                </li>
              ))}
            </ul>
            <div className="-mx-4 hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Cuándo</th>
                    <th className="px-3 py-2 font-medium">Qué</th>
                    <th className="px-3 py-2 font-medium">Cuenta</th>
                    <th className="px-3 py-2 font-medium">Agencia</th>
                    <th className="px-3 py-2 font-medium">IP</th>
                    <th className="px-3 py-2 font-medium">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td className="whitespace-nowrap px-4 py-2 text-xs text-muted-foreground">{fmtWhen(e.createdAt)}</td>
                      <td className="px-3 py-2">
                        <SeverityBadge severity={e.severity as SecuritySeverity} label={securityLabel(e.type)} />
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-2" title={e.email ?? undefined}>
                        {e.email ? (
                          <Link href={hrefWith(filters, { q: e.email, type: undefined })} className="hover:text-primary hover:underline">
                            {e.email}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="max-w-[160px] truncate px-3 py-2">
                        {e.tenantId ? (
                          <Link href={hrefWith(filters, { tenant: e.tenantId, type: undefined })} className="hover:text-primary hover:underline">
                            {tenantName(e.tenantId)}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                        {e.ip ? (
                          <Link href={hrefWith(filters, { q: e.ip, type: undefined })} className="hover:text-primary hover:underline">
                            {e.ip}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="max-w-[260px] truncate px-3 py-2 text-xs text-muted-foreground" title={e.userAgent ?? undefined}>
                        {detailText(e.details) || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </SectionCard>

      <p className="text-xs text-muted-foreground">
        Alertas por correo cuando en 15 minutos hay {ALERT_LIMITS.failedLogins}+ inicios fallidos, una IP prueba {ALERT_LIMITS.emailsPerIp}+ cuentas,
        una agencia recibe {ALERT_LIMITS.failuresPerTenant}+ intentos, hay {ALERT_LIMITS.blocks}+ bloqueos o cualquier intento de acceso indebido (máximo una
        por tipo cada hora).
      </p>
    </div>
  );
}

function SeverityBadge({ severity, label }: { severity: SecuritySeverity; label: string }) {
  return <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium', SEVERITY_STYLE[severity] ?? SEVERITY_STYLE.info)}>{label}</span>;
}

function TopList({ rows, empty }: { rows: Array<{ key: string; label: string; sub?: string; count: number; href: string; warn?: boolean }>; empty: string }) {
  if (rows.length === 0) return <p className="py-2 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map((r) => (
        <li key={r.key} className="flex items-center justify-between gap-2">
          <Link href={r.href} className="min-w-0 hover:text-primary hover:underline">
            <span className="block truncate">{r.label}</span>
            {r.sub && <span className={cn('block text-xs', r.warn ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')}>{r.sub}</span>}
          </Link>
          <span className="shrink-0 tabular-nums text-muted-foreground">{r.count.toLocaleString('es-MX')}</span>
        </li>
      ))}
    </ul>
  );
}
