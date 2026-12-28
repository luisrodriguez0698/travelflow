'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

// Numeros de reservacion de una venta (uno por habitacion/vuelo/tour, o el general).
// Se ve el primero y "+N"; al tocarlo se abre la lista completa para leerla y copiar
// cada codigo (funciona igual con mouse que en el celular, a diferencia de un tooltip).

export interface ReservationCode {
  /** De que es: nombre del hotel, "Vuelo", "Tour"… */
  label?: string;
  value: string;
}

const ITEM_LABEL: Record<string, string> = { HOTEL: 'Hotel', FLIGHT: 'Vuelo', TOUR: 'Tour', TRANSFER: 'Traslado', INSURANCE: 'Seguro' };

/** Codigos de la venta sin repetir: primero los de cada servicio, al final el general. */
export function reservationCodesOf(sale: {
  reservationNumber?: string | null;
  items?:
    | {
        type: string;
        reservationNumber?: string | null;
        hotel?: { name: string } | null;
        airline?: string | null;
        flightNumber?: string | null;
        tourName?: string | null;
      }[]
    | null;
}): ReservationCode[] {
  const out: ReservationCode[] = [];
  const seen = new Set<string>();
  const push = (value: string | null | undefined, label: string) => {
    const v = (value ?? '').trim();
    if (!v || seen.has(v)) return;
    seen.add(v);
    out.push({ value: v, label });
  };
  for (const i of sale.items ?? []) {
    const label =
      i.type === 'HOTEL'
        ? i.hotel?.name || 'Hotel'
        : i.type === 'FLIGHT'
          ? ['Vuelo', i.airline, i.flightNumber].filter(Boolean).join(' ')
          : i.type === 'TOUR'
            ? i.tourName || 'Tour'
            : ITEM_LABEL[i.type] || 'Servicio';
    push(i.reservationNumber, label);
  }
  push(sale.reservationNumber, 'Reservación general');
  return out;
}

export function ReservationCodes({ codes, prefix, className }: { codes: ReservationCode[]; prefix?: string; className?: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!codes.length) return null;
  const [first, ...rest] = codes;

  const copy = async (text: string, key: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(null), 1500);
      toast.success(message);
    } catch {
      toast.error('No se pudo copiar');
    }
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          // Dentro de filas que abren la venta: tocar los codigos no debe navegar
          onClick={(e) => e.stopPropagation()}
          className={cn(
            'group -mx-1.5 inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            className,
          )}
          title={codes.length > 1 ? 'Ver y copiar las reservaciones' : 'Copiar reservación'}
          aria-label={codes.length > 1 ? `${codes.length} reservaciones: ${codes.map((c) => c.value).join(', ')}` : `Reservación ${first.value}`}
        >
          {prefix && <span className="font-sans font-normal text-muted-foreground">{prefix}</span>}
          <span className="truncate">{first.value}</span>
          {rest.length > 0 && (
            <span className="shrink-0 rounded-full bg-blue-500/10 px-1.5 font-sans text-[10px] font-bold text-blue-700 dark:text-blue-300">+{rest.length}</span>
          )}
          <Copy className="h-3 w-3 shrink-0 text-muted-foreground opacity-50 transition-opacity group-hover:opacity-100" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {codes.length === 1 ? 'Reservación' : `${codes.length} reservaciones`}
          </p>
          {codes.length > 1 && (
            <button
              type="button"
              onClick={() => copy(codes.map((c) => (c.label ? `${c.label}: ${c.value}` : c.value)).join('\n'), '__all', 'Reservaciones copiadas')}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-primary hover:bg-primary/10"
            >
              {copied === '__all' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              Copiar todas
            </button>
          )}
        </div>
        <ul className="max-h-72 overflow-y-auto p-1">
          {codes.map((c) => (
            <li key={c.value}>
              <button
                type="button"
                onClick={() => copy(c.value, c.value, `Copiado: ${c.value}`)}
                className="group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted"
              >
                <span className="min-w-0 flex-1">
                  {c.label && <span className="block truncate text-[11px] text-muted-foreground">{c.label}</span>}
                  <span className="block break-all font-mono text-sm font-semibold">{c.value}</span>
                </span>
                {copied === c.value ? (
                  <Check className="h-4 w-4 shrink-0 text-emerald-500" />
                ) : (
                  <Copy className="h-4 w-4 shrink-0 text-muted-foreground opacity-60 group-hover:opacity-100" />
                )}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
