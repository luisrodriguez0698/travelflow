'use client';

import { Check, LayoutList, ListOrdered, Sigma } from 'lucide-react';
import type { PriceDisplay } from '@/lib/price-breakdown';
import { cn } from '@/lib/utils';

const OPTIONS = [
  { value: 'TOTAL' as const, title: 'Solo total', text: 'Un solo precio, como siempre', icon: Sigma },
  { value: 'ITEMS' as const, title: 'Por servicio', text: 'El precio de cada servicio, sin total', icon: ListOrdered },
  { value: 'BOTH' as const, title: 'Ambos', text: 'Cada servicio y el total', icon: LayoutList },
];

/**
 * Como ve el cliente el precio en su link, la presentacion y el PDF.
 * "Por servicio" y "Ambos" necesitan que todos los servicios tengan precio de venta.
 */
export function PriceDisplayPicker({ value, onChange, itemsReady }: { value: PriceDisplay; onChange: (v: PriceDisplay) => void; itemsReady: boolean }) {
  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label="Cómo ve el precio tu cliente" className="grid gap-2 sm:grid-cols-3">
        {OPTIONS.map((o) => {
          const on = value === o.value;
          const disabled = o.value !== 'TOTAL' && !itemsReady;
          const Icon = o.icon;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              onClick={() => onChange(o.value)}
              className={cn(
                'relative flex items-start gap-2.5 rounded-xl border-2 p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                on ? 'border-primary bg-primary/[0.06] shadow-sm' : 'border-border hover:border-primary/40 hover:bg-muted/40',
                disabled && 'cursor-not-allowed opacity-50 hover:border-border hover:bg-transparent',
              )}
            >
              <span
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
                  on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 pr-4">
                <span className="block text-sm font-semibold">{o.title}</span>
                <span className="block text-xs leading-snug text-muted-foreground">{o.text}</span>
              </span>
              {on && (
                <span className="absolute right-2 top-2 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Check className="h-2.5 w-2.5" />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!itemsReady && <p className="text-xs text-muted-foreground">Para mostrar el precio de cada servicio, ponle precio de venta a todos los servicios.</p>}
    </div>
  );
}
