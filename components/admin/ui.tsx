import Link from 'next/link';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle } from 'lucide-react';
import { BLOCK_MESSAGES, STATUS_COLORS, STATUS_LABELS, type BlockReason, type SubscriptionStatus } from '@/lib/plans';
import { cn } from '@/lib/utils';
import { HEALTH_LABELS, type Health } from '@/lib/tenant-health';

// Piezas visuales de /admin (sirven en servidor y cliente)

const HEALTH_COLORS = {
  ok: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  watch: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  risk: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  gone: 'bg-muted text-muted-foreground',
} as const;

/** Salud de la agencia: color + puntaje; los motivos van en el tooltip. */
export function HealthPill({ health }: { health: Health }) {
  return (
    <span
      title={health.reasons.join(' · ') || 'Todo bien'}
      className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums', HEALTH_COLORS[health.level])}
    >
      {health.level !== 'gone' && <span className="font-semibold">{health.score}</span>}
      {HEALTH_LABELS[health.level]}
    </span>
  );
}

export function StatusPill({ status, blocked }: { status: string | null; blocked?: BlockReason | null }) {
  if (!status) {
    return <span className="inline-flex rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">Sin plan</span>;
  }
  const s = status as SubscriptionStatus;
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium', STATUS_COLORS[s] ?? 'bg-muted')}>{STATUS_LABELS[s] ?? status}</span>
      {blocked && blocked !== 'paused' && blocked !== 'canceled' && (
        <span title={BLOCK_MESSAGES[blocked]} className="inline-flex items-center gap-0.5 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">
          <AlertTriangle className="h-3 w-3" /> Bloqueada
        </span>
      )}
    </span>
  );
}

export function Kpi({ label, value, hint, tone = 'default', href }: { label: string; value: React.ReactNode; hint?: string; tone?: 'default' | 'good' | 'warn' | 'bad'; href?: string }) {
  const body = (
    <div
      className={cn(
        'h-full rounded-xl border bg-card p-4 shadow-sm transition-colors',
        href && 'hover:border-primary/50',
        tone === 'good' && 'border-emerald-200 dark:border-emerald-500/30',
        tone === 'warn' && 'border-amber-200 dark:border-amber-500/30',
        tone === 'bad' && 'border-red-200 dark:border-red-500/30'
      )}
    >
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p
        className={cn(
          'mt-1 text-2xl font-bold tabular-nums',
          tone === 'good' && 'text-emerald-600 dark:text-emerald-400',
          tone === 'warn' && 'text-amber-600 dark:text-amber-400',
          tone === 'bad' && 'text-red-600 dark:text-red-400'
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function UsageBar({ used, max, label }: { used: number; max: number | null; label: string }) {
  const pct = max ? Math.min(100, (used / max) * 100) : 0;
  return (
    <div className="min-w-[90px]">
      <p className={cn('text-xs tabular-nums', max != null && used > max ? 'font-semibold text-red-600 dark:text-red-400' : 'text-foreground')}>{label}</p>
      {max != null && (
        <div className="mt-1 h-1.5 w-full rounded-full bg-muted">
          <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${Math.max(3, pct)}%` }} />
        </div>
      )}
    </div>
  );
}

export const fmtDate = (d: Date | string | null | undefined) => (d ? format(new Date(d), 'd MMM yyyy', { locale: es }) : '—');
export const fmtDateTime = (d: Date | string | null | undefined) => (d ? format(new Date(d), "d MMM yyyy, HH:mm", { locale: es }) : '—');
export const fromNow = (d: Date | string | null | undefined) => (d ? formatDistanceToNowStrict(new Date(d), { locale: es, addSuffix: true }) : '—');
export const since = (d: Date | string) => formatDistanceToNowStrict(new Date(d), { locale: es });

export function SectionCard({ title, children, action, className }: { title: React.ReactNode; children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-xl border bg-card shadow-sm', className)}>
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}
