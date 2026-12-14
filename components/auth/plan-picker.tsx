'use client';

import { Check, Sparkles } from 'lucide-react';
import type { PublicPlan } from '@/lib/public-plans';
import { activePromo, formatMoney } from '@/lib/plans';
import { cn } from '@/lib/utils';

/** Elegir plan al registrar la agencia. */
export function PlanPicker({
  plans,
  value,
  onChange,
  yearly,
  onYearlyChange,
  disabled,
  priceFor,
  trialDays,
}: {
  plans: PublicPlan[];
  value: string;
  onChange: (id: string) => void;
  yearly: boolean;
  onYearlyChange: (y: boolean) => void;
  disabled?: boolean;
  /** Precio final (p. ej. con el descuento de un enlace); si cambia, se muestra el original tachado. */
  priceFor?: (price: number) => number;
  /** Dias de prueba que sustituyen a los del plan. */
  trialDays?: number | null;
}) {
  const hasYearly = plans.some((p) => p.priceYearly != null);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">Elige tu plan *</span>
        {hasYearly && (
          <div className="inline-flex rounded-full border bg-muted/50 p-0.5 text-xs">
            {[false, true].map((y) => (
              <button
                key={String(y)}
                type="button"
                disabled={disabled}
                onClick={() => onYearlyChange(y)}
                className={cn('rounded-full px-3 py-1 font-medium', yearly === y ? 'bg-background shadow-sm' : 'text-muted-foreground')}
              >
                {y ? 'Anual' : 'Mensual'}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid gap-2">
        {plans.map((p) => {
          const selected = value === p.id;
          const showYearly = yearly && p.priceYearly != null;
          const base = showYearly ? p.priceYearly! : p.priceMonthly;
          const final = priceFor ? priceFor(base) : base;
          const promo = showYearly ? null : activePromo(p);
          const was = final !== base ? base : promo?.before ?? null;
          const trial = trialDays ?? p.trialDays;
          return (
            <button
              key={p.id}
              type="button"
              disabled={disabled}
              onClick={() => onChange(p.id)}
              className={cn(
                'flex items-center gap-3 rounded-xl border p-3 text-left transition-all',
                selected ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-500/30 dark:bg-blue-500/10' : 'hover:border-blue-300 hover:bg-muted/40'
              )}
            >
              <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full border', selected ? 'border-blue-600 bg-blue-600 text-white' : 'border-input')}>
                {selected && <Check className="h-3 w-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-semibold">
                  {p.name}
                  {(p.badge || p.highlighted) && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                      <Sparkles className="h-2.5 w-2.5" />
                      {p.badge || 'Recomendado'}
                    </span>
                  )}
                </span>
                {p.description && <span className="block truncate text-xs text-muted-foreground">{p.description}</span>}
              </span>
              <span className="shrink-0 text-right">
                {promo?.label && <span className="block text-[10px] font-semibold uppercase tracking-wide text-rose-600">{promo.label}</span>}
                {was != null && <span className="block text-[11px] text-muted-foreground line-through">{formatMoney(was, p.currency)}</span>}
                <span className={cn('block font-bold', was != null && 'text-emerald-600 dark:text-emerald-400')}>{formatMoney(final, p.currency)}</span>
                <span className="block text-[11px] text-muted-foreground">
                  /{showYearly ? 'año' : 'mes'}
                  {trial > 0 ? ` · ${trial} días de prueba` : ''}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
