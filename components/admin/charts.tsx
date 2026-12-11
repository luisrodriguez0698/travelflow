'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { animate, motion } from 'framer-motion';
import { formatDistanceToNowStrict } from 'date-fns';
import { es } from 'date-fns/locale';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from 'recharts';
import { Activity, AlertTriangle, Building2, CheckCircle2, Clock, Coins, CreditCard, ShieldCheck, Wallet, HeartPulse, UserMinus } from 'lucide-react';
import type { FeedItem, MonthPoint, PlanStat, Slice } from '@/lib/admin-stats';
import { cn } from '@/lib/utils';

// Graficas y piezas animadas del resumen de /admin

const money = (n: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);
const compact = (n: number) => new Intl.NumberFormat('es-MX', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** Numero que sube animado hasta su valor. */
export function AnimatedNumber({ value, currency = false }: { value: number; currency?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const controls = animate(prev.current, value, {
      duration: 1.1,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        el.textContent = currency ? money(v) : Math.round(v).toLocaleString('es-MX');
      },
    });
    prev.current = value;
    return () => controls.stop();
  }, [value, currency]);
  return <span ref={ref}>{currency ? money(0) : '0'}</span>;
}

export function ChartCard({ title, subtitle, children, className, delay = 0 }: { title: string; subtitle?: string; children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
      className={cn('rounded-2xl border bg-card p-5 shadow-sm', className)}
    >
      <div className="mb-4">
        <h2 className="font-semibold">{title}</h2>
        {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
      </div>
      {children}
    </motion.section>
  );
}

function MoneyTooltip({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as MonthPoint;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="font-medium capitalize">{p.full}</p>
      <p className="text-muted-foreground">
        Cobrado: <b className="text-foreground">{money(p.collected)}</b>
      </p>
      <p className="text-muted-foreground">
        Altas: <b className="text-foreground">{p.signups}</b>
      </p>
    </div>
  );
}

/** Cobrado por mes (area). */
export function RevenueChart({ data }: { data: MonthPoint[] }) {
  const empty = data.every((d) => d.collected === 0);
  return (
    <div className="relative h-64">
      {empty && <p className="absolute inset-0 z-10 flex items-center justify-center text-sm text-muted-foreground">Aún no hay pagos registrados.</p>}
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="rev-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6366f1" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#6366f1" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-muted" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} className="capitalize" />
          <YAxis tickLine={false} axisLine={false} fontSize={11} width={48} tickFormatter={(v: number) => `$${compact(v)}`} />
          <Tooltip content={<MoneyTooltip />} cursor={{ stroke: '#6366f1', strokeOpacity: 0.3 }} />
          <Area type="monotone" dataKey="collected" stroke="#6366f1" strokeWidth={2.5} fill="url(#rev-fill)" animationDuration={1200} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Altas de agencias por mes (barras). */
export function SignupsChart({ data }: { data: MonthPoint[] }) {
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-muted" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
          <Tooltip content={<MoneyTooltip />} cursor={{ fill: 'rgba(14,165,233,0.08)' }} />
          <Bar dataKey="signups" radius={[6, 6, 0, 0]} fill="#0ea5e9" animationDuration={1000} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Agencias por estado (dona). */
export function StatusDonut({ data }: { data: Slice[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative h-44 w-44 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="label" innerRadius={52} outerRadius={78} paddingAngle={data.length > 1 ? 3 : 0} stroke="none" animationDuration={1000}>
              {data.map((d) => (
                <Cell key={d.key} fill={d.color} />
              ))}
            </Pie>
            <Tooltip formatter={(v: number, n: string) => [`${v} agencia(s)`, n]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold">{total}</span>
          <span className="text-[11px] text-muted-foreground">agencias</span>
        </div>
      </div>
      <ul className="w-full space-y-1.5 text-sm">
        {data.map((d) => (
          <li key={d.key} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: d.color }} />
              {d.label}
            </span>
            <span className="font-semibold tabular-nums">{d.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Agencias e ingreso mensual por plan. */
export function PlanBreakdown({ data }: { data: PlanStat[] }) {
  const max = Math.max(1, ...data.map((d) => d.agencies));
  return (
    <ul className="space-y-3">
      {data.map((p, i) => (
        <li key={p.name}>
          <div className="mb-1 flex items-center justify-between text-sm">
            <span className="font-medium">{p.name}</span>
            <span className="text-xs text-muted-foreground">
              {p.agencies} agencia(s) · <b className="text-foreground">{money(p.monthly)}</b>/mes
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${(p.agencies / max) * 100}%` }}
              transition={{ duration: 0.9, delay: 0.1 * i, ease: [0.16, 1, 0.3, 1] }}
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400"
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

const FEED_ICONS = {
  signup: { icon: Building2, cls: 'bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300' },
  payment: { icon: CreditCard, cls: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300' },
  admin: { icon: ShieldCheck, cls: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300' },
  usage: { icon: Activity, cls: 'bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300' },
};

/** Lo ultimo que paso en la plataforma (se actualiza solo). */
export function ActivityFeed({ items }: { items: FeedItem[] }) {
  // Re-render cada 30 s para que "hace X" avance
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  if (items.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">Sin actividad todavía.</p>;
  return (
    <ul className="space-y-1">
      {items.map((it, i) => {
        const { icon: Icon, cls } = FEED_ICONS[it.kind];
        const body = (
          <>
            <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', cls)}>
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{it.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{it.detail}</span>
            </span>
            <span className="shrink-0 text-[11px] text-muted-foreground">{formatDistanceToNowStrict(new Date(it.at), { locale: es, addSuffix: true })}</span>
          </>
        );
        return (
          <motion.li key={it.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.03 * i }}>
            {it.href ? (
              <Link href={it.href} className="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted/60">
                {body}
              </Link>
            ) : (
              <div className="flex items-center gap-3 p-2">{body}</div>
            )}
          </motion.li>
        );
      })}
    </ul>
  );
}

// Iconos por nombre: desde una pagina del servidor no se pueden pasar componentes a uno del navegador
const STAT_ICONS = { building: Building2, check: CheckCircle2, clock: Clock, alert: AlertTriangle, coins: Coins, wallet: Wallet, heart: HeartPulse, leave: UserMinus } as const;
export type StatIcon = keyof typeof STAT_ICONS;

/** Tarjeta de indicador con icono, numero animado y acento de color. */
export function StatCard({
  label,
  value,
  currency,
  hint,
  icon,
  accent,
  href,
  delay = 0,
}: {
  label: string;
  value: number;
  currency?: boolean;
  hint?: string;
  icon: StatIcon;
  accent: string;
  href?: string;
  delay?: number;
}) {
  const Icon = STAT_ICONS[icon];
  const inner = (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
      whileHover={{ y: -3 }}
      className="group relative h-full overflow-hidden rounded-2xl border bg-card p-4 shadow-sm transition-shadow hover:shadow-lg"
    >
      <div className={cn('absolute -right-6 -top-6 h-24 w-24 rounded-full opacity-15 blur-2xl transition-opacity group-hover:opacity-30', accent)} />
      <div className="relative flex items-start justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg text-white shadow-sm', accent)}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="relative mt-2 text-2xl font-bold tabular-nums">
        <AnimatedNumber value={value} currency={currency} />
      </p>
      {hint && <p className="relative mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </motion.div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}
