'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { motion } from 'framer-motion';
import { ArrowRight, CalendarClock, HardDrive, Sparkles, Users, X } from 'lucide-react';
import { formatBytes, formatMoney } from '@/lib/plans';
import { cn } from '@/lib/utils';
import { SnowCap } from '@/components/seasonal';
import { PlanBadge } from './plan-badge';
import { MiniBar, planCountdown, toneFor, usagePct, usePlanSummary } from './plan-usage';

const HIDE_KEY = 'tf-plan-reminder-hidden';

/**
 * Recordatorio del plan en el Inicio (solo administradores): proximo pago o fin de la
 * prueba y el uso. Si no hay nada urgente se puede ocultar por un dia.
 */
export function PlanReminder() {
  const data = usePlanSummary();
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    const until = Number(localStorage.getItem(HIDE_KEY) || 0);
    setHidden(until > Date.now());
  }, []);

  if (!data?.hasPlan) return null;

  const countdown = planCountdown(data);
  const usersPct = usagePct(data.users, data.maxUsers);
  const storagePct = usagePct(data.storageBytes, data.maxStorageBytes);
  const aiPct = data.ai ? usagePct(data.ai.used, data.ai.limit) : null;
  const usageTone = [toneFor(usersPct), toneFor(storagePct), toneFor(aiPct)];
  const urgent = Boolean(data.warning) || (countdown != null && countdown.days <= 3) || usageTone.includes('bad');
  const attention = urgent || (countdown != null && countdown.days <= 7) || usageTone.includes('warn');
  if (hidden && !urgent) return null;

  const hide = () => {
    localStorage.setItem(HIDE_KEY, String(Date.now() + 24 * 3600_000));
    setHidden(true);
  };

  const when = countdown
    ? countdown.days < 0
      ? `venció el ${format(countdown.date, "d 'de' MMM", { locale: es })}`
      : countdown.days === 0
        ? 'vence hoy'
        : `en ${countdown.days} día${countdown.days === 1 ? '' : 's'} · ${format(countdown.date, "d 'de' MMM", { locale: es })}`
    : null;

  return (
    // Envuelto: la tarjeta recorta lo que sale de su borde y la nieve va encimita
    <div className="relative">
    <SnowCap radius={16} />
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        'relative flex flex-col gap-4 overflow-hidden rounded-2xl border p-4 shadow-sm lg:flex-row lg:items-center',
        urgent
          ? 'border-red-200 bg-gradient-to-r from-red-50 to-rose-50 dark:border-red-500/30 dark:from-red-500/10 dark:to-rose-500/5'
          : attention
            ? 'border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 dark:border-amber-500/30 dark:from-amber-500/10 dark:to-orange-500/5'
            : 'bg-gradient-to-r from-blue-50/70 via-card to-cyan-50/70 dark:from-blue-500/5 dark:via-card dark:to-cyan-500/5'
      )}
    >
      <div className="flex min-w-0 items-center gap-3 lg:w-80">
        <span
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm',
            urgent ? 'bg-gradient-to-br from-red-500 to-rose-600' : attention ? 'bg-gradient-to-br from-amber-400 to-orange-500' : 'bg-gradient-to-br from-blue-500 to-cyan-500'
          )}
        >
          <CalendarClock className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold">Tu plan</span>
            {data.planName && <PlanBadge name={data.planName} badgeStyle={data.badgeStyle} size="xs" />}
          </div>
          <p className="truncate text-sm text-muted-foreground">
            {data.warning ??
              (countdown
                ? `${countdown.kind === 'trial' ? 'Tu prueba termina' : `Próximo pago${data.price > 0 ? ` de ${formatMoney(data.price, data.currency)}` : ''}`} ${when}`
                : 'Todo en orden')}
          </p>
        </div>
      </div>

      <div className={cn('grid flex-1 gap-3 sm:grid-cols-2', data.ai && 'lg:grid-cols-3')}>
        <div className="space-y-1">
          <p className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Users className="h-3.5 w-3.5" /> Usuarios
            </span>
            <span className="font-medium text-foreground">
              {data.users}
              {data.maxUsers != null ? ` de ${data.maxUsers}` : ''}
            </span>
          </p>
          <MiniBar pct={usersPct ?? 0} tone={toneFor(usersPct)} />
        </div>
        <div className="space-y-1">
          <p className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <HardDrive className="h-3.5 w-3.5" /> Espacio
            </span>
            <span className="font-medium text-foreground">
              {formatBytes(data.storageBytes)}
              {data.maxStorageBytes != null ? ` de ${formatBytes(data.maxStorageBytes)}` : ''}
            </span>
          </p>
          <MiniBar pct={storagePct ?? 0} tone={toneFor(storagePct)} />
        </div>
        {data.ai && (
          <div className="space-y-1">
            <p className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="flex items-center gap-1">
                <Sparkles className="h-3.5 w-3.5" /> Pilo IA
              </span>
              <span className="font-medium text-foreground">
                {data.ai.used}
                {data.ai.limit != null ? ` de ${data.ai.limit}` : ''}
              </span>
            </p>
            <MiniBar pct={aiPct ?? 0} tone={toneFor(aiPct)} />
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Link
          href="/cuenta"
          className={cn(
            'inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors',
            urgent ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-background hover:bg-muted border'
          )}
        >
          {urgent ? 'Pagar / revisar' : 'Ver mi plan'} <ArrowRight className="h-4 w-4" />
        </Link>
        {!urgent && (
          <button type="button" onClick={hide} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted" title="Ocultar por hoy">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </motion.div>
    </div>
  );
}
