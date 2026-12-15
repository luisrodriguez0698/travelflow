'use client';

import { useEffect, useId, useState } from 'react';
import { motion } from 'framer-motion';
import type { BadgeStyle } from '@/lib/plans';
import { cn } from '@/lib/utils';

// Datos y graficas del plan: los usan la tarjeta "Tu plan" (Configuracion) y el recordatorio del Inicio.

export interface PlanSummary {
  hasPlan: boolean;
  planName: string | null;
  badgeStyle: BadgeStyle;
  included: string[] | null;
  lockedItems: string[];
  status: string | null;
  billingMode: string | null;
  interval: string | null;
  price: number;
  normalPrice: number;
  discount: { type: string; value: number; endsAt: string | null } | null;
  currency: string;
  startedAt: string | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  warning: string | null;
  users: number;
  maxUsers: number | null;
  storageBytes: number;
  maxStorageBytes: number | null;
  /** Avisos automaticos de WhatsApp: null = el plan no incluye la bandeja */
  wa: { used: number; limit: number | null; resetsAt: string } | null;
  /** Usos de Pilo IA este mes: null = el plan no lo incluye */
  ai: { used: number; limit: number | null; resetsAt: string } | null;
  payments: { id: string; amount: number; currency: string; paidAt: string; method: string; receiptUrl: string | null; invoiceFolio: string | null; invoiceUrl: string | null }[];
}

/** Resumen del plan (solo para quien puede ver Configuracion; al resto le llega null). */
export function usePlanSummary() {
  const [data, setData] = useState<PlanSummary | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/billing/summary', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setData(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return data;
}

const DAY = 86_400_000;

/** Cuenta regresiva del plan: prueba o proximo pago. null si no aplica. */
export function planCountdown(d: PlanSummary, now = Date.now()): { kind: 'trial' | 'payment'; days: number; total: number; date: Date } | null {
  if (!d.hasPlan || d.billingMode === 'NONE') return null;
  if (d.status === 'TRIAL' && d.trialEndsAt) {
    const end = new Date(d.trialEndsAt);
    const start = d.startedAt ? new Date(d.startedAt).getTime() : end.getTime() - 14 * DAY;
    return { kind: 'trial', days: Math.ceil((end.getTime() - now) / DAY), total: Math.max(1, Math.round((end.getTime() - start) / DAY)), date: end };
  }
  if (d.currentPeriodEnd) {
    const end = new Date(d.currentPeriodEnd);
    return { kind: 'payment', days: Math.ceil((end.getTime() - now) / DAY), total: d.interval === 'YEARLY' ? 365 : 30, date: end };
  }
  return null;
}

export const usagePct = (used: number, max: number | null) => (max == null || max <= 0 ? null : Math.min(100, (used / max) * 100));

/** Color segun que tan lleno esta (o que tan cerca esta la fecha). */
export function toneFor(pct: number | null): 'ok' | 'warn' | 'bad' {
  if (pct == null) return 'ok';
  return pct >= 90 ? 'bad' : pct >= 75 ? 'warn' : 'ok';
}

const RING_COLORS = {
  ok: ['#3b82f6', '#06b6d4'],
  warn: ['#f59e0b', '#f97316'],
  bad: ['#ef4444', '#e11d48'],
} as const;

/** Anillo animado de progreso. */
export function Ring({
  pct,
  tone = 'ok',
  size = 92,
  stroke = 9,
  children,
  className,
}: {
  pct: number;
  tone?: 'ok' | 'warn' | 'bad';
  size?: number;
  stroke?: number;
  children?: React.ReactNode;
  className?: string;
}) {
  const id = `ring-${useId().replace(/:/g, '')}`;
  const r = (size - stroke) / 2;
  const [from, to] = RING_COLORS[tone];
  return (
    <div className={cn('relative shrink-0', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={from} />
            <stop offset="100%" stopColor={to} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-muted" />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: Math.max(0.001, Math.min(1, pct / 100)) }}
          transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

/** Barra delgada animada (para el recordatorio compacto). */
export function MiniBar({ pct, tone = 'ok' }: { pct: number; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <motion.div
        className={cn(
          'h-full rounded-full bg-gradient-to-r',
          tone === 'ok' && 'from-blue-500 to-cyan-500',
          tone === 'warn' && 'from-amber-400 to-orange-500',
          tone === 'bad' && 'from-red-500 to-rose-600'
        )}
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(2, pct)}%` }}
        transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
      />
    </div>
  );
}
