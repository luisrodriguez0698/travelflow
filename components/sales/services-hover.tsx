'use client';

import { Bus, Hotel, MapPin, Package, Plane, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { describeService, join, plural, servicesSummary, type ServiceItem } from '@/lib/service-describe';

export type { ServiceItem };
import { cn } from '@/lib/utils';

// Columna "Servicios" de la tabla de ventas: los iconos de lo que incluye y, al
// pasar el mouse, una tarjeta con el detalle de cada servicio (hotel, fechas,
// vuelo, tour, traslado, proveedor y reservacion).

const TYPE: Record<string, { label: string; icon: LucideIcon; tone: string }> = {
  HOTEL: { label: 'Hotel', icon: Hotel, tone: 'bg-sky-500/10 text-sky-600 dark:text-sky-400' },
  FLIGHT: { label: 'Vuelo', icon: Plane, tone: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400' },
  TOUR: { label: 'Tour', icon: MapPin, tone: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  TRANSFER: { label: 'Traslado', icon: Bus, tone: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
  OTHER: { label: 'Otro', icon: Package, tone: 'bg-muted text-muted-foreground' },
};
const typeOf = (t: string) => TYPE[t] ?? TYPE.OTHER;

/** Lista con el detalle de cada servicio (dentro de la tarjeta flotante). */
function ServicesList({ items }: { items: ServiceItem[] }) {
  return (
    <>
      <p className="border-b border-border/60 px-3 py-2 text-xs font-semibold text-muted-foreground">{plural(items.length, 'servicio', 'servicios')}</p>
      <ul className="max-h-80 divide-y divide-border/60 overflow-y-auto">
        {items.map((item, i) => {
          const { icon: Icon, tone, label } = typeOf(item.type);
          const { title, lines } = describeService(item);
          return (
            <li key={i} className="flex gap-2.5 px-3 py-2.5">
              <span className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', tone)} title={label}>
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold leading-tight">{title}</p>
                {lines.map((l) => (
                  <p key={l} className="truncate text-xs text-muted-foreground">
                    {l}
                  </p>
                ))}
                {(item.supplier?.name || item.reservationNumber) && (
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground/80">
                    {join([item.supplier?.name, item.reservationNumber && `Reserva ${item.reservationNumber}`])}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** En pantallas tactiles no hay "pasar el mouse": la tarjeta se abre al tocar. */
function useCanHover() {
  const [canHover, setCanHover] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const update = () => setCanHover(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return canHover;
}

/**
 * Iconos de los servicios; con el mouse encima (o al tocar en el celular) muestra
 * el detalle. `summary`: agrega el resumen en texto junto a los iconos.
 */
export function ServicesHover({ items, summary = false }: { items: ServiceItem[]; summary?: boolean }) {
  const canHover = useCanHover();
  if (!items.length) return <span className="text-sm text-muted-foreground">—</span>;
  // Iconos: uno por tipo, con cuantos hay
  const counts = items.reduce<Record<string, number>>((acc, i) => ({ ...acc, [i.type]: (acc[i.type] ?? 0) + 1 }), {});

  const trigger = (
    <button
      type="button"
      className="flex min-w-0 items-center gap-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
      aria-label="Ver servicios"
    >
      {Object.entries(counts).map(([t, n]) => {
        const { icon: Icon, tone } = typeOf(t);
        return (
          <span key={t} className={cn('relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded', tone)}>
            <Icon className="h-3.5 w-3.5" />
            {n > 1 && (
              <span className="absolute -right-1 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-foreground px-0.5 text-[9px] font-bold text-background">
                {n}
              </span>
            )}
          </span>
        );
      })}
      {summary && <span className="ml-1 truncate text-sm text-muted-foreground">{servicesSummary(items)}</span>}
    </button>
  );

  if (!canHover) {
    return (
      <Popover>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent align="start" collisionPadding={12} className="w-[min(20rem,calc(100vw-24px))] p-0">
          <ServicesList items={items} />
        </PopoverContent>
      </Popover>
    );
  }
  return (
    <HoverCard openDelay={150} closeDelay={80}>
      <HoverCardTrigger asChild>{trigger}</HoverCardTrigger>
      <HoverCardContent align="start" className="w-80 p-0">
        <ServicesList items={items} />
      </HoverCardContent>
    </HoverCard>
  );
}
