'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, BarChart3, Lightbulb, Loader2, Table2, Trophy, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/page-header';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { usePlan } from '@/hooks/use-plan';
import { cn } from '@/lib/utils';
import { MIN_SENT_TO_COMPARE, type CampaignResults, type CampaignRow, type GroupResult, type ResultKind, type ResultRange } from '@/lib/campaign-results';
import { CampaignsLocked, fmt, money } from './campaigns-board';

const RANGES: { key: ResultRange; label: string }[] = [
  { key: '30', label: '30 días' },
  { key: '90', label: '90 días' },
  { key: '365', label: '12 meses' },
  { key: 'all', label: 'Todo' },
];
const KINDS: { key: ResultKind; label: string }[] = [
  { key: 'all', label: 'Todas' },
  { key: 'manual', label: 'Manuales' },
  { key: 'auto', label: 'Automáticas' },
];

const money2 = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 });
const roiText = (r: number | null) => (r === null ? '—' : `${r.toLocaleString('es-MX', { maximumFractionDigits: 1 })}×`);
const monthLabel = (m: string, long = false) =>
  new Date(`${m}-15T12:00:00Z`).toLocaleDateString('es-MX', { month: long ? 'long' : 'short', year: long ? 'numeric' : '2-digit', timeZone: 'UTC' });
const dayLabel = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: '2-digit' }) : '—');

/** Un solo color (magnitud): la serie 1 de la paleta validada de graficas */
const BAR = 'var(--chart-series-1)';

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { key: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            'min-h-9 rounded-md px-3 text-sm transition-colors',
            value === o.key ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Tile({ label, value, hint, hero }: { label: string; value: string; hint?: string; hero?: boolean }) {
  return (
    <div className={cn('rounded-2xl border bg-card p-4', hero && 'border-primary/30 bg-primary/5')}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-semibold tabular-nums', hero ? 'text-2xl' : 'text-xl')}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Tooltip al pasar el mouse (y al tocar en celular, con foco) */
function Tip({ children, lines }: { children: React.ReactNode; lines: string[] }) {
  return (
    <div className="group/tip relative" tabIndex={0}>
      {children}
      <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-lg group-hover/tip:block group-focus/tip:block">
        {lines.map((l, i) => (
          <p key={i} className={i === 0 ? 'font-semibold' : 'text-muted-foreground'}>
            {l}
          </p>
        ))}
      </div>
    </div>
  );
}

function Funnel({ data }: { data: CampaignResults['funnel'] }) {
  return (
    <section className="rounded-2xl border bg-card p-4">
      <h2 className="mb-3 text-sm font-semibold">Embudo</h2>
      <div className="space-y-2.5">
        {data.map((f, i) => {
          const prev = i > 0 ? data[i - 1].value : null;
          return (
            <Tip key={f.key} lines={[f.label, `${fmt(f.value)} personas · ${f.pct}% de los enviados`, ...(prev ? [`${prev > 0 ? Math.round((f.value / prev) * 1000) / 10 : 0}% del paso anterior`] : [])]}>
              <div className="grid grid-cols-[96px_1fr_auto] items-center gap-3 sm:grid-cols-[120px_1fr_auto]">
                <span className="text-sm text-muted-foreground">{f.label}</span>
                <div className="h-3 rounded-full bg-muted/60">
                  <div className="h-3 rounded-full transition-[width] duration-500" style={{ width: `${Math.max(f.value > 0 ? 1.5 : 0, f.pct)}%`, background: BAR }} />
                </div>
                <span className="min-w-[88px] text-right text-sm tabular-nums">
                  <span className="font-semibold">{fmt(f.value)}</span>
                  <span className="ml-1.5 text-xs text-muted-foreground">{f.pct}%</span>
                </span>
              </div>
            </Tip>
          );
        })}
      </div>
    </section>
  );
}

function Months({ data }: { data: CampaignResults['months'] }) {
  const [table, setTable] = useState(false);
  const max = Math.max(...data.map((m) => m.amount), 0);
  return (
    <section className="rounded-2xl border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Vendido por mes</h2>
        <Button variant="ghost" size="sm" className="h-8" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? <BarChart3 className="mr-1.5 h-4 w-4" /> : <Table2 className="mr-1.5 h-4 w-4" />}
          {table ? 'Gráfica' : 'Tabla'}
        </Button>
      </div>
      {table ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 text-left font-medium">Mes</th>
                <th className="py-2 text-right font-medium">Enviados</th>
                <th className="py-2 text-right font-medium">Ventas</th>
                <th className="py-2 text-right font-medium">Vendido</th>
              </tr>
            </thead>
            <tbody>
              {[...data].reverse().map((m) => (
                <tr key={m.month} className="border-b last:border-0">
                  <td className="py-2 capitalize">{monthLabel(m.month, true)}</td>
                  <td className="py-2 text-right tabular-nums">{fmt(m.sent)}</td>
                  <td className="py-2 text-right tabular-nums">{fmt(m.sales)}</td>
                  <td className="py-2 text-right tabular-nums">{money(m.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : max === 0 ? (
        <p className="flex h-40 items-center justify-center text-sm text-muted-foreground">Aún no hay ventas atribuidas en este periodo</p>
      ) : (
        <div className="flex h-48 items-end gap-1.5 border-b sm:gap-3" role="img" aria-label={`Vendido por mes: ${data.map((m) => `${monthLabel(m.month, true)} ${money(m.amount)}`).join(', ')}`}>
          {data.map((m, i) => (
            <Tip key={m.month} lines={[monthLabel(m.month, true), `Vendido: ${money(m.amount)}`, `${fmt(m.sales)} ventas · ${fmt(m.sent)} enviados`]}>
              <div className="flex h-48 min-w-[18px] flex-1 flex-col items-center justify-end">
                {/* Etiqueta directa solo en el ultimo mes */}
                {i === data.length - 1 && m.amount > 0 && <span className="mb-1 text-[11px] tabular-nums text-muted-foreground">{money(m.amount)}</span>}
                <div className="w-full max-w-[36px] rounded-t" style={{ height: `${Math.max(m.amount > 0 ? 2 : 0, (m.amount / max) * 85)}%`, background: BAR }} />
              </div>
            </Tip>
          ))}
        </div>
      )}
      {!table && max > 0 && (
        <div className="mt-1.5 flex gap-1.5 sm:gap-3">
          {data.map((m) => (
            <span key={m.month} className="min-w-[18px] flex-1 text-center text-[11px] capitalize text-muted-foreground">
              {monthLabel(m.month)}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function GroupTable({ title, icon, rows, emptyText, bestKey }: { title: string; icon: React.ReactNode; rows: GroupResult[]; emptyText: string; bestKey?: string | null }) {
  return (
    <section className="rounded-2xl border bg-card">
      <h2 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
        {icon} {title}
      </h2>
      {rows.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <>
          {/* PC y tablet: tabla */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-4 py-2 text-left font-medium">Nombre</th>
                  <th className="px-2 py-2 text-right font-medium">Campañas</th>
                  <th className="px-2 py-2 text-right font-medium">Enviados</th>
                  <th className="px-2 py-2 text-right font-medium">Respuestas</th>
                  <th className="px-2 py-2 text-right font-medium">Conversión</th>
                  <th className="px-2 py-2 text-right font-medium">Ventas</th>
                  <th className="px-4 py-2 text-right font-medium">Vendido</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-b last:border-0">
                    <td className="px-4 py-2.5">
                      <span className="font-medium">{r.name}</span>
                      {bestKey === r.key && <BestBadge />}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{fmt(r.campaigns)}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{fmt(r.sent)}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{r.replyRate}%</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{r.conversion}%</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{fmt(r.sales)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{money(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Celular: tarjetas */}
          <div className="divide-y md:hidden">
            {rows.map((r) => (
              <div key={r.key} className="space-y-1 px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 font-medium">
                    {r.name}
                    {bestKey === r.key && <BestBadge />}
                  </p>
                  <p className="shrink-0 font-semibold tabular-nums">{money(r.amount)}</p>
                </div>
                <p className="text-xs text-muted-foreground">
                  {fmt(r.sent)} enviados · {r.replyRate}% respondió · {r.conversion}% compró · {fmt(r.sales)} ventas
                </p>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function BestBadge() {
  return (
    <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 align-middle text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
      <Trophy className="h-3 w-3" /> Mejor
    </span>
  );
}

type SortKey = 'date' | 'amount' | 'roi' | 'replyRate';
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'date', label: 'Recientes' },
  { key: 'amount', label: 'Más vendido' },
  { key: 'roi', label: 'Mejor retorno' },
  { key: 'replyRate', label: 'Más respuestas' },
];

function CampaignsTable({ rows }: { rows: CampaignRow[] }) {
  const [sort, setSort] = useState<SortKey>('amount');
  const [asc, setAsc] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const sorted = useMemo(() => {
    const val = (r: CampaignRow) => (sort === 'date' ? r.startedAt ?? '' : sort === 'roi' ? r.roi ?? -1 : sort === 'amount' ? r.amount : r.replyRate);
    const list = [...rows].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number);
      return asc ? c : -c;
    });
    return list;
  }, [rows, sort, asc]);
  const visible = showAll ? sorted : sorted.slice(0, 15);

  return (
    <section className="rounded-2xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">Campañas ({rows.length})</h2>
        <div className="flex items-center gap-1">
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="h-9 rounded-lg border bg-background px-2 text-sm"
            aria-label="Ordenar campañas"
          >
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => setAsc((a) => !a)} aria-label={asc ? 'Orden ascendente' : 'Orden descendente'}>
            {asc ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />}
          </Button>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">No hay campañas enviadas en este periodo.</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-4 py-2 text-left font-medium">Campaña</th>
                  <th className="px-2 py-2 text-right font-medium">Enviados</th>
                  <th className="px-2 py-2 text-right font-medium">Leídos</th>
                  <th className="px-2 py-2 text-right font-medium">Respuestas</th>
                  <th className="px-2 py-2 text-right font-medium">Ventas</th>
                  <th className="px-2 py-2 text-right font-medium">Vendido</th>
                  <th className="px-4 py-2 text-right font-medium">Retorno</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.id} className="border-b last:border-0 hover:bg-muted/40">
                    <td className="px-4 py-2.5">
                      <Link href={`/campanas/${r.id}`} className="font-medium hover:text-primary hover:underline">
                        {r.name}
                      </Link>
                      <p className="flex items-center gap-1 text-xs text-muted-foreground">
                        {dayLabel(r.startedAt)}
                        {r.automatic && (
                          <>
                            {' · '}
                            <Zap className="h-3 w-3" /> Automática
                          </>
                        )}
                      </p>
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{fmt(r.sent)}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{r.readRate}%</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{r.replyRate}%</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{fmt(r.sales)}</td>
                    <td className="px-2 py-2.5 text-right font-semibold tabular-nums">{money(r.amount)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{roiText(r.roi)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="divide-y md:hidden">
            {visible.map((r) => (
              <Link key={r.id} href={`/campanas/${r.id}`} className="block space-y-1 px-4 py-3 active:bg-muted/50">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 font-medium">{r.name}</p>
                  <p className="shrink-0 font-semibold tabular-nums">{money(r.amount)}</p>
                </div>
                <p className="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
                  {dayLabel(r.startedAt)}
                  {r.automatic && (
                    <>
                      · <Zap className="h-3 w-3" /> Automática
                    </>
                  )}
                  · {fmt(r.sent)} enviados · {r.replyRate}% respondió · {fmt(r.sales)} ventas · retorno {roiText(r.roi)}
                </p>
              </Link>
            ))}
          </div>
          {sorted.length > 15 && (
            <div className="border-t p-2 text-center">
              <Button variant="ghost" size="sm" onClick={() => setShowAll((s) => !s)}>
                {showAll ? 'Ver menos' : `Ver las ${sorted.length}`}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function ResultsBoard() {
  const { lockedBy } = usePlan();
  const [range, setRange] = useState<ResultRange>('90');
  const [kind, setKind] = useState<ResultKind>('all');
  const [data, setData] = useState<(CampaignResults & { truncated?: boolean }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/campaigns/results?range=${range}&kind=${kind}`, { cache: 'no-store' }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    setLoading(false);
    if (!res?.ok) {
      setError(body.error || 'No se pudieron cargar los resultados');
      return;
    }
    setError(null);
    setData(body);
  }, [range, kind]);

  useEffect(() => {
    load();
  }, [load]);

  useRealtimeEvent<{ entity?: string }>('data-changed', (d) => {
    if (d?.entity === 'campaigns') load();
  });

  // Mejor plantilla: la que mas convierte entre las que tienen suficientes envios
  const bestTemplate = useMemo(() => {
    const ok = (data?.templates ?? []).filter((t) => t.sent >= MIN_SENT_TO_COMPARE && t.conversion > 0);
    if (ok.length < 2) return null;
    return [...ok].sort((a, b) => b.conversion - a.conversion)[0].key;
  }, [data]);

  if (lockedBy('campanas') !== undefined) return <CampaignsLocked />;

  const t = data?.totals;
  return (
    <div className="space-y-5">
      <PageHeader title="Resultados" description="Cuánto vendiste gracias a tus campañas de WhatsApp y qué funciona mejor" />

      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={range} options={RANGES} onChange={setRange} />
        <Segmented value={kind} options={KINDS} onChange={setKind} />
        {loading && data && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {error ? (
        <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">{error}</div>
      ) : !data || !t ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted/60" />
          ))}
        </div>
      ) : t.campaigns === 0 ? (
        <div className="rounded-2xl border bg-card p-8 text-center">
          <BarChart3 className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
          <p className="font-medium">No hay campañas enviadas en este periodo</p>
          <p className="mt-1 text-sm text-muted-foreground">Cuando mandes campañas, aquí verás cuánto vendiste con ellas.</p>
          <Button asChild className="mt-4">
            <Link href="/campanas/nueva">Crear campaña</Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Tile hero label="Vendido" value={money(t.amount)} hint={`${fmt(t.sales)} venta${t.sales === 1 ? '' : 's'}`} />
            <Tile label="Retorno" value={roiText(t.roi)} hint="Vendido ÷ costo" />
            <Tile label="Costo estimado" value={money2(t.cost)} hint={`${fmt(t.delivered)} entregados`} />
            <Tile label="Costo por venta" value={t.costPerSale === null ? '—' : money2(t.costPerSale)} />
            <Tile label="Respondieron" value={`${t.replyRate}%`} hint={`${fmt(t.replied)} de ${fmt(t.sent)}`} />
            <Tile label="Compraron" value={`${t.conversion}%`} hint={`${fmt(t.campaigns)} campaña${t.campaigns === 1 ? '' : 's'}`} />
          </div>

          {data.insights.length > 0 && (
            <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <Lightbulb className="h-4 w-4 text-amber-600" /> Lo más importante
              </h2>
              <ul className="space-y-1 text-sm">
                {data.insights.map((s) => (
                  <li key={s}>• {s}</li>
                ))}
              </ul>
            </section>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Funnel data={data.funnel} />
            {data.months.length >= 1 && <Months data={data.months} />}
          </div>

          <GroupTable
            title="Plantillas"
            icon={<BarChart3 className="h-4 w-4 text-primary" />}
            rows={data.templates}
            emptyText="Sin plantillas en este periodo."
            bestKey={bestTemplate}
          />

          {kind !== 'manual' && data.automations.length > 0 && (
            <GroupTable title="Campañas automáticas" icon={<Zap className="h-4 w-4 text-primary" />} rows={data.automations} emptyText="Sin envíos automáticos en este periodo." />
          )}

          <CampaignsTable rows={data.campaigns} />

          <p className="text-xs text-muted-foreground">
            <b>Ventas:</b> compras del cliente o prospecto hasta 30 días después de recibir el mensaje. <b>Costo estimado:</b>{' '}
            {money2(data.costPerMessage)} por mensaje entregado (tarifa aproximada de Meta para marketing en México; Meta te la cobra directo). No incluye tu plan de
            NIIX.
            {data.truncated && ' Se muestran las 500 campañas más recientes del periodo.'}
          </p>
        </>
      )}
    </div>
  );
}
