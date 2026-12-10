'use client';

import Link from 'next/link';
import { Crown, Lock } from 'lucide-react';
import { usePlan } from '@/hooks/use-plan';
import { cn } from '@/lib/utils';

/** Chip pequeño en lugar de un control bloqueado por el plan (p. ej. el switch "Web"). */
export function LockChip({ feature, className }: { feature: string; className?: string }) {
  const { lockedBy } = usePlan();
  const planName = lockedBy(feature);
  return (
    <Link
      href={`/mejorar?modulo=${feature}`}
      title={`Disponible en ${planName ? `el plan ${planName}` : 'otro plan'}`}
      className={cn(
        'inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-700 transition-colors hover:bg-amber-200 dark:bg-amber-500/15 dark:text-amber-300',
        className
      )}
    >
      <Lock className="h-2.5 w-2.5" />
      {planName ?? 'Bloqueado'}
    </Link>
  );
}

/** Aviso dentro de una seccion bloqueada por el plan, con boton para mejorar. */
export function UpgradeNotice({ feature, title, text, className }: { feature: string; title: string; text: string; className?: string }) {
  const { lockedBy } = usePlan();
  const planName = lockedBy(feature);
  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50 via-yellow-50 to-orange-50 p-4 sm:flex-row sm:items-center dark:border-amber-500/30 dark:from-amber-500/10 dark:via-yellow-500/5 dark:to-orange-500/10',
        className
      )}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-300 to-amber-500 text-amber-950 shadow-sm">
        <Crown className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-amber-900 dark:text-amber-100">
          {title}
          {planName ? ` · Disponible en ${planName}` : ''}
        </p>
        <p className="text-sm text-amber-800/80 dark:text-amber-200/80">{text}</p>
      </div>
      <Link
        href={`/mejorar?modulo=${feature}`}
        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2 text-sm font-semibold text-amber-950 shadow-sm transition hover:brightness-105"
      >
        <Crown className="h-4 w-4" /> Mejorar mi plan
      </Link>
    </div>
  );
}
