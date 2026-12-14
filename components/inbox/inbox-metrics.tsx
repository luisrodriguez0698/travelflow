'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, Clock, Hourglass, MessagesSquare, Percent, ShoppingBag } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { cn } from '@/lib/utils';
import { CHANNELS, type Channel, type TagColor } from '@/lib/inbox-shared';
import { durationLabel } from '@/lib/inbox-metrics-core';
import { ChannelIcon } from './channel-icon';
import { TagChip } from './tags';

interface Metrics {
  days: number;
  businessHours: boolean;
  supervisor: boolean;
  canSales: boolean;
  totals: {
    newChats: number;
    newChatsDelta: number | null;
    firstResponse: number | null;
    firstResponseDelta: number | null;
    within15: number | null;
    sales: number | null;
    salesAmount: number | null;
    salesAmountDelta: number | null;
    conversion: number | null;
    conversionDelta: number | null;
    waitingNow: number;
    waitingOver1h: number;
  };
  advisors: { id: string; name: string; chats: number; sent: number; firstResponse: number | null; sales: number; amount: number | null; waiting: number }[];
  channels: { channel: Channel; chats: number; sales: number; amount: number | null }[];
  tags: { id: string; name: string; color: TagColor; chats: number; sales: number; amount: number | null }[];
}

const PERIODS = [
  [7, '7 días'],
  [30, '30 días'],
  [90, '90 días'],
] as const;

const cache = new Map<number, Metrics>();

/** $1,284 · $12.9K · $4.2M */
function money(n: number | null) {
  if (n === null) return '—';
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 10_000) return `$${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return `$${n.toLocaleString('es-MX', { maximumFractionDigits: 0 })}`;
}

export function InboxMetrics() {
  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<Metrics | null>(() => cache.get(30) ?? null);
  const [error, setError] = useState<string | null>(null);
  const req = useRef(0);

  const load = useCallback(async (d: number) => {
    const id = ++req.current;
    try {
      const res = await fetch(`/api/inbox/metrics?days=${d}`, { cache: 'no-store' });
      const body = await res.json().catch(() => null);
      if (id !== req.current) return;
      if (!res.ok) throw new Error(body?.error ?? 'No se pudieron calcular las métricas');
      cache.set(d, body);
      setData(body);
      setError(null);
    } catch (e) {
      if (id === req.current) setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    // Lo guardado sale al instante; se actualiza atras
    setData(cache.get(days) ?? null);
    load(days);
  }, [days, load]);

  // En vivo: con cada mensaje se recalcula, como maximo cada 20 s
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useRealtimeEvent('inbox:update', () => {
    if (timer.current) return;
    const wait = Math.max(0, 20_000 - (Date.now() - last.current));
    timer.current = setTimeout(() => {
      timer.current = null;
      last.current = Date.now();
      load(days);
    }, wait);
  });
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const t = data?.totals;
  const prevLabel = `vs ${days} días anteriores`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{data && !data.supervisor ? 'Tus métricas' : 'Métricas del equipo'}</h2>
          <p className="text-xs text-muted-foreground">Qué tan rápido respondemos y cuántos chats terminan en venta.</p>
        </div>
        <div className="relative flex rounded-xl border bg-muted/40 p-1">
          {PERIODS.map(([d, label]) => (
            <button key={d} type="button" onClick={() => setDays(d)} aria-pressed={days === d} className="relative rounded-lg px-3 py-1.5 text-xs font-semibold">
              {days === d && <motion.span layoutId="inbox-metrics-period" className="absolute inset-0 rounded-lg bg-background shadow-sm" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
              <span className={cn('relative', days === d ? 'text-foreground' : 'text-muted-foreground')}>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {error && !data ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">{error}</Card>
      ) : !t ? (
        <MetricsSkeleton />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <StatTile icon={MessagesSquare} label="Chats nuevos" value={t.newChats.toLocaleString('es-MX')} delta={t.newChatsDelta} goodWhenUp hint={prevLabel} />
            <StatTile
              icon={Clock}
              label="Primera respuesta"
              value={durationLabel(t.firstResponse)}
              delta={t.firstResponseDelta}
              goodWhenUp={false}
              hint={[t.within15 !== null ? `${t.within15}% en 15 min o menos` : 'Mediana', data.businessHours && 'en horario'].filter(Boolean).join(' · ')}
            />
            {data.canSales ? (
              <StatTile icon={ShoppingBag} label="Vendido desde chats" value={money(t.salesAmount)} delta={t.salesAmountDelta} goodWhenUp hint={`${t.sales ?? 0} venta${t.sales === 1 ? '' : 's'}`} />
            ) : (
              <StatTile icon={ShoppingBag} label="Vendido desde chats" value="—" hint="Necesitas permiso de Ventas" />
            )}
            <StatTile icon={Percent} label="Conversión" value={t.conversion === null ? '—' : `${t.conversion}%`} delta={t.conversionDelta} deltaUnit="pts" goodWhenUp hint="Chats nuevos que compraron" />
            <StatTile
              icon={Hourglass}
              label="Esperando respuesta"
              value={t.waitingNow.toLocaleString('es-MX')}
              hint={t.waitingOver1h ? `${t.waitingOver1h} con más de 1 h` : 'Ahora mismo'}
              warn={t.waitingOver1h > 0}
              className="col-span-2 lg:col-span-1"
            />
          </div>

          <AdvisorTable data={data} />

          <div className="grid gap-4 lg:grid-cols-2">
            <Breakdown
              title="Por canal"
              empty="Sin chats nuevos en este periodo"
              canSales={data.canSales}
              rows={data.channels.map((c) => ({
                key: c.channel,
                label: (
                  <span className="flex items-center gap-2">
                    <ChannelIcon channel={c.channel} className="h-5 w-5" /> {CHANNELS[c.channel].label}
                  </span>
                ),
                chats: c.chats,
                sales: c.sales,
                amount: c.amount,
              }))}
            />
            <Breakdown
              title="Por etiqueta"
              empty="Etiqueta tus chats para ver qué tipo de viaje vende más"
              canSales={data.canSales}
              rows={data.tags.map((tg) => ({ key: tg.id, label: <TagChip tag={tg} className="max-w-[12rem] text-[11px]" />, chats: tg.chats, sales: tg.sales, amount: tg.amount }))}
            />
          </div>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Primera respuesta: tiempo desde que el cliente escribe hasta que una persona le contesta (mediana; las respuestas automáticas no cuentan{data.businessHours ? '; solo cuenta el tiempo dentro de tu horario de atención' : '; activa tu horario de atención en Conexiones para no contar noches ni días cerrados'}). Venta desde chat: venta registrada después de iniciar el chat, del prospecto o
            cliente ligado a esa conversación; se le cuenta a quien atiende el chat.
          </p>
        </>
      )}
    </div>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
  delta,
  deltaUnit = '%',
  goodWhenUp,
  hint,
  warn,
  className,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  delta?: number | null;
  deltaUnit?: '%' | 'pts';
  goodWhenUp?: boolean;
  hint?: string;
  warn?: boolean;
  className?: string;
}) {
  const hasDelta = delta !== null && delta !== undefined && delta !== 0;
  const good = hasDelta && (delta! > 0) === !!goodWhenUp;
  return (
    <Card className={cn('p-4 shadow-sm', className)}>
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="h-3.5 w-3.5" /> {label}
      </p>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
        {hasDelta && (
          <span className={cn('inline-flex items-center gap-0.5 font-semibold tabular-nums', good ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>
            {delta! > 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {delta! > 0 ? '+' : ''}
            {delta}
            {deltaUnit === '%' ? '%' : ' pts'}
          </span>
        )}
        {hint && <span className={cn(warn ? 'font-medium text-amber-700 dark:text-amber-300' : 'text-muted-foreground')}>{warn && '⚠ '}{hint}</span>}
      </div>
    </Card>
  );
}

/** Barra delgada: parte del total (un solo color, el numero va escrito al lado). */
function ShareBar({ value, max, title }: { value: number; max: number; title: string }) {
  const pct = max > 0 ? Math.max(value > 0 ? 3 : 0, (value / max) * 100) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-primary/10" title={title} role="img" aria-label={title}>
      <motion.div className="h-full rounded-full bg-primary" initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} />
    </div>
  );
}

function AdvisorTable({ data }: { data: Metrics }) {
  const rows = data.advisors;
  const maxBy = data.canSales ? Math.max(0, ...rows.map((r) => r.amount ?? 0)) : Math.max(0, ...rows.map((r) => r.chats));
  return (
    <Card className="overflow-hidden shadow-sm">
      <div className="border-b px-4 py-3">
        <p className="text-sm font-semibold">{data.supervisor ? 'Por asesor' : 'Tu desempeño'}</p>
      </div>
      {rows.length === 0 ? (
        <p className="p-8 text-center text-sm text-muted-foreground">Nadie ha respondido chats en este periodo.</p>
      ) : (
        <>
          {/* Celular: tarjetas */}
          <div className="divide-y md:hidden">
            {rows.map((r) => (
              <div key={r.id} className="space-y-2 p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-sm font-semibold">{r.name}</p>
                  {data.canSales && <p className="shrink-0 text-sm font-semibold tabular-nums">{money(r.amount)}</p>}
                </div>
                <ShareBar value={data.canSales ? (r.amount ?? 0) : r.chats} max={maxBy} title={data.canSales ? `${r.name}: ${money(r.amount)}` : `${r.name}: ${r.chats} chats`} />
                <div className="grid grid-cols-4 gap-2 text-center">
                  <Mini label="Chats" value={r.chats} />
                  <Mini label="Responde" value={durationLabel(r.firstResponse)} />
                  <Mini label="Ventas" value={r.sales} />
                  <Mini label="Esperando" value={r.waiting} warn={r.waiting > 0} />
                </div>
              </div>
            ))}
          </div>
          {/* Escritorio: tabla */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Asesor</th>
                  <th className="px-3 py-2 text-right font-medium">Chats atendidos</th>
                  <th className="px-3 py-2 text-right font-medium">Mensajes</th>
                  <th className="px-3 py-2 text-right font-medium">Primera respuesta</th>
                  <th className="px-3 py-2 text-right font-medium">Esperando</th>
                  <th className="px-3 py-2 text-right font-medium">Ventas</th>
                  {data.canSales && <th className="w-48 px-4 py-2 font-medium">Vendido</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-muted/40">
                    <td className="px-4 py-2.5 font-medium">{r.name}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.chats}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{r.sent}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{durationLabel(r.firstResponse)}</td>
                    <td className={cn('px-3 py-2.5 text-right tabular-nums', r.waiting > 0 ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-muted-foreground')}>{r.waiting}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{r.sales}</td>
                    {data.canSales && (
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <ShareBar value={r.amount ?? 0} max={maxBy} title={`${r.name}: ${money(r.amount)}`} />
                          <span className="w-16 shrink-0 text-right text-sm font-semibold tabular-nums">{money(r.amount)}</span>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

function Mini({ label, value, warn }: { label: string; value: string | number; warn?: boolean }) {
  return (
    <div>
      <p className={cn('text-sm font-semibold tabular-nums', warn && 'text-amber-700 dark:text-amber-300')}>{value}</p>
      <p className="text-[10px] text-muted-foreground">{label}</p>
    </div>
  );
}

function Breakdown({
  title,
  rows,
  empty,
  canSales,
}: {
  title: string;
  rows: { key: string; label: React.ReactNode; chats: number; sales: number; amount: number | null }[];
  empty: string;
  canSales: boolean;
}) {
  const max = Math.max(0, ...rows.map((r) => r.chats));
  return (
    <Card className="overflow-hidden shadow-sm">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-[11px] text-muted-foreground">chats · ventas{canSales ? ' · vendido' : ''}</p>
      </div>
      {rows.length === 0 ? (
        <p className="p-6 text-center text-xs text-muted-foreground">{empty}</p>
      ) : (
        <div className="divide-y">
          {rows.map((r) => (
            <div key={r.key} className="space-y-1.5 px-4 py-2.5">
              <div className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                <span className="shrink-0 tabular-nums">{r.chats}</span>
                <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">{r.sales}</span>
                {canSales && <span className="w-16 shrink-0 text-right font-semibold tabular-nums">{money(r.amount)}</span>}
              </div>
              <ShareBar value={r.chats} max={max} title={`${r.chats} chats`} />
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function MetricsSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className={cn('h-[6.5rem] animate-pulse rounded-xl bg-muted', i === 4 && 'col-span-2 lg:col-span-1')} />
        ))}
      </div>
      <div className="h-56 animate-pulse rounded-xl bg-muted" />
    </div>
  );
}
