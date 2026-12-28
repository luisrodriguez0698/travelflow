'use client';

import { useState } from 'react';
import { Banknote, Check, ChevronDown, CircleAlert, CalendarRange, Loader2, Moon, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const money = (n: number) => `$${(Number.isFinite(n) ? n : 0).toLocaleString('es-MX', { maximumFractionDigits: 2 })}`;

// ─── Paso numerado ───────────────────────────────────────────────────────────

interface FormStepProps {
  n: number;
  title: string;
  description?: string;
  /** Lo obligatorio de este paso ya esta completo. */
  done?: boolean;
  /** Todo el paso es opcional (se puede guardar sin llenarlo). */
  optional?: boolean;
  tour?: string;
  className?: string;
  /** Acciones a la derecha del titulo. */
  aside?: React.ReactNode;
  children: React.ReactNode;
}

/** Tarjeta de un paso del formulario: numero, titulo y una palomita cuando esta listo. */
export function FormStep({ n, title, description, done, optional, tour, className, aside, children }: FormStepProps) {
  return (
    <Card data-tour={tour} className={cn('overflow-hidden', className)}>
      <div className="flex items-start gap-3 border-b bg-muted/20 px-5 py-4">
        <span
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors duration-300',
            done ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/30' : 'bg-primary/10 text-primary',
          )}
          aria-label={done ? `Paso ${n} completo` : `Paso ${n}`}
        >
          {done ? <Check className="h-4 w-4 animate-in zoom-in-50 duration-300" /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">{title}</h2>
            {optional && (
              <span className="rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Opcional</span>
            )}
          </div>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {aside}
      </div>
      <div className="space-y-4 p-5">{children}</div>
    </Card>
  );
}

/** Texto gris «(opcional)» para poner junto a una etiqueta. */
export function OptionalTag() {
  return <span className="text-xs font-normal text-muted-foreground">(opcional)</span>;
}

// ─── Contado / Credito ───────────────────────────────────────────────────────

const PAYMENT_OPTIONS = [
  {
    value: 'CASH' as const,
    title: 'Contado',
    text: 'Paga todo en una sola exhibición',
    icon: Banknote,
  },
  {
    value: 'CREDIT' as const,
    title: 'Crédito',
    text: 'Anticipo y pagos programados',
    icon: CalendarRange,
  },
];

/** Contado o credito como dos tarjetas: es la decision principal del cobro. */
export function PaymentTypePicker({ value, onChange }: { value: 'CASH' | 'CREDIT'; onChange: (v: 'CASH' | 'CREDIT') => void }) {
  return (
    <div role="radiogroup" aria-label="Tipo de pago" className="grid grid-cols-2 gap-3">
      {PAYMENT_OPTIONS.map((o) => {
        const on = value === o.value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'relative flex items-start gap-3 rounded-xl border-2 p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-4',
              on ? 'border-primary bg-primary/[0.06] shadow-sm' : 'border-border hover:border-primary/40 hover:bg-muted/40',
            )}
          >
            <span
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors',
                on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">{o.title}</span>
              <span className="block text-xs leading-snug text-muted-foreground">{o.text}</span>
            </span>
            {on && (
              <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Check className="h-3 w-3" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ─── Noches ──────────────────────────────────────────────────────────────────

export function nightsBetween(from: Date | null | undefined, to: Date | null | undefined): number | null {
  if (!from || !to) return null;
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  const n = Math.round((b - a) / 86_400_000);
  return n >= 0 ? n : null;
}

/** «7 noches · 8 días» bajo las fechas del viaje. */
export function NightsBadge({ from, to }: { from: Date | null | undefined; to: Date | null | undefined }) {
  const n = nightsBetween(from, to);
  if (n === null) return null;
  return (
    <p className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 animate-in fade-in dark:bg-indigo-500/10 dark:text-indigo-300">
      <Moon className="h-3.5 w-3.5" />
      {n === 0 ? 'Mismo día' : `${n} ${n === 1 ? 'noche' : 'noches'} · ${n + 1} días`}
    </p>
  );
}

// ─── Mas detalles (plegable) ─────────────────────────────────────────────────

export function MoreDetails({
  title,
  hint,
  defaultOpen = false,
  children,
}: {
  title: string;
  hint?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-muted/30"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{title}</span>
          {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
        </span>
        <span className="rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Opcional</span>
        <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="space-y-4 border-t p-5 animate-in fade-in slide-in-from-top-1">{children}</div>}
    </Card>
  );
}

// ─── Resumen fijo con el boton principal ─────────────────────────────────────

export interface SaleSummaryProps {
  itemsCount: number;
  /** Dias del itinerario (0 = sin itinerario). */
  itineraryDays?: number;
  netCost: number;
  total: number;
  paymentType: 'CASH' | 'CREDIT';
  downPayment: number;
  numberOfPayments: number;
  frequency: 'QUINCENAL' | 'MENSUAL' | 'PERSONALIZADO';
  clientName?: string | null;
  /** Lo obligatorio que falta (vacio = se puede guardar). */
  missing: string[];
  actionLabel: string;
  onAction: () => void;
  saving: boolean;
  tour?: string;
  /** Contenido extra debajo del boton. */
  footer?: React.ReactNode;
  /**
   * desktop: tarjeta para la columna derecha (el padre la hace sticky).
   * mobile: barra pegada abajo; ponla como hijo directo de la columna larga.
   */
  mode: 'desktop' | 'mobile';
}

const FREQ: Record<SaleSummaryProps['frequency'], string> = {
  QUINCENAL: 'quincenales',
  MENSUAL: 'mensuales',
  PERSONALIZADO: 'en fechas pactadas',
};

/**
 * Resumen en vivo: total, costo, ganancia y como se cobra, con el boton de guardar
 * siempre a la vista. En escritorio va fijo a la derecha; en celular es una barra
 * abajo (encima del menu inferior).
 */
export function SaleSummary(props: SaleSummaryProps) {
  const {
    itemsCount,
    itineraryDays = 0,
    netCost,
    total,
    paymentType,
    downPayment,
    numberOfPayments,
    frequency,
    clientName,
    missing,
    actionLabel,
    onAction,
    saving,
    tour,
    footer,
    mode,
  } = props;
  const profit = total - netCost;
  const margin = netCost > 0 && total > 0 ? (profit / netCost) * 100 : null;
  const remaining = Math.max(0, total - (downPayment || 0));
  const ready = missing.length === 0;

  const button = (
    <Button onClick={onAction} disabled={saving} variant="gradient" size="lg" className="w-full">
      {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
      {saving ? 'Guardando…' : actionLabel}
    </Button>
  );

  if (mode === 'desktop')
    return (
      <div className="space-y-3">
        <Card data-tour={tour} className="overflow-hidden">
          <div className="bg-gradient-to-br from-primary/[0.08] via-card to-card px-5 pb-4 pt-5">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Total de la venta</p>
            <p className={cn('mt-1 text-3xl font-bold tabular-nums tracking-tight', total <= 0 && 'text-muted-foreground/50')}>{money(total)}</p>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {clientName ? clientName : 'Sin cliente'} · {itemsCount} {itemsCount === 1 ? 'servicio' : 'servicios'}
              {itineraryDays > 0 && ` · ${itineraryDays} ${itineraryDays === 1 ? 'día' : 'días'}`}
            </p>
          </div>

          <dl className="space-y-2 border-t px-5 py-4 text-sm">
            <Row label="Costo neto" value={netCost > 0 ? money(netCost) : '—'} />
            <Row
              label="Ganancia"
              value={netCost > 0 && total > 0 ? `${money(profit)}${margin !== null ? ` · ${margin.toFixed(1)}%` : ''}` : '—'}
              tone={netCost > 0 && total > 0 ? (profit >= 0 ? 'good' : 'bad') : undefined}
            />
            <div className="my-1 border-t" />
            {paymentType === 'CASH' ? (
              <Row label="Forma de pago" value="Contado" />
            ) : (
              <>
                <Row label="Anticipo" value={money(downPayment || 0)} />
                <Row label="Resto a crédito" value={money(remaining)} />
                <p className="text-xs text-muted-foreground">
                  {numberOfPayments} {numberOfPayments === 1 ? 'pago' : 'pagos'} {FREQ[frequency]}
                </p>
              </>
            )}
          </dl>

          <div className="space-y-3 border-t bg-muted/20 p-4">
            {!ready && (
              <div className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" />
                <span>
                  <b>Falta:</b> {missing.join(', ')}
                </span>
              </div>
            )}
            {button}
            {footer}
          </div>
        </Card>
        <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">
          Solo lo marcado con <span className="text-red-500">*</span> es obligatorio. Servicios, fechas y notas puedes completarlos después.
        </p>
      </div>
    );

  // Celular: barra pegada abajo, encima del menu inferior
  return (
    <div className="sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 lg:hidden">
      <div className="flex items-center gap-3 rounded-2xl border bg-card/95 p-3 shadow-xl shadow-slate-900/10 backdrop-blur">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Total</p>
          <p className="truncate text-lg font-bold tabular-nums leading-tight">{money(total)}</p>
          {!ready ? (
            <p className="truncate text-[11px] text-amber-700 dark:text-amber-300">Falta: {missing.join(', ')}</p>
          ) : netCost > 0 && total > 0 ? (
            <p className={cn('truncate text-[11px] font-medium', profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500')}>
              Ganancia {money(profit)}
            </p>
          ) : null}
        </div>
        <Button onClick={onAction} disabled={saving} variant="gradient" className="shrink-0">
          {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
          {actionLabel}
        </Button>
      </div>
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd
        className={cn('text-right font-semibold tabular-nums', tone === 'good' && 'text-emerald-600 dark:text-emerald-400', tone === 'bad' && 'text-red-500')}
      >
        {value}
      </dd>
    </div>
  );
}
