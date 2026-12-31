'use client';

import { useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { beforeLabel, changedKeys } from '@/lib/dirty';
import { cn } from '@/lib/utils';

// Cambios sin guardar en un formulario: cada campo cambiado se marca en amarillo
// (borde + icono) y abajo se dice cuantos faltan por guardar. Solo al editar algo
// que ya existe: en un formulario nuevo todo es nuevo y no se marca.

export interface DirtyState<T> {
  /** Campos que cambiaron. */
  keys: (keyof T)[];
  count: number;
  any: boolean;
  /** El campo cambio. */
  is: (key: keyof T) => boolean;
  /** Texto del valor anterior ("antes: …"). */
  before: (key: keyof T) => string;
}

/** Compara el original (al abrir) con lo que hay ahora. original = null: formulario nuevo. */
export function useDirty<T extends object>(original: T | null | undefined, current: T, keys?: readonly (keyof T)[]): DirtyState<T> {
  const changed = useMemo(() => changedKeys(original, current, keys), [original, current, keys]);
  return useMemo(
    () => ({
      keys: changed,
      count: changed.length,
      any: changed.length > 0,
      is: (k) => changed.includes(k),
      before: (k) => beforeLabel(original?.[k]),
    }),
    [changed, original],
  );
}

/** Borde amarillo para el control cambiado (input, select, area de imagenes…). */
export const dirtyRing = (dirty: boolean | undefined) => (dirty ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-background dark:ring-amber-500' : '');

/**
 * Icono "sin guardar" junto a la etiqueta del campo. Al pasar el mouse (o tocarlo
 * en el celular) dice que valor tenia antes.
 */
export function UnsavedMark({ show, before, className }: { show: boolean | undefined; before?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  if (!show) return null;
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={(e) => {
              // Dentro de una <label>: que no mande el foco al campo
              e.preventDefault();
              e.stopPropagation();
              setOpen((o) => !o);
            }}
            aria-label={before !== undefined ? `Sin guardar. Antes: ${before}` : 'Sin guardar'}
            className={cn('inline-flex h-[18px] shrink-0 items-center gap-px rounded-[5px] bg-amber-400 px-1 text-amber-950 shadow-sm align-middle', className)}
          >
            <Save className="h-3 w-3" strokeWidth={2.5} />
            <span className="text-[11px] font-black leading-none">!</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[260px] text-xs">
          <p className="font-semibold">Cambiado, sin guardar</p>
          {before !== undefined && <p className="mt-0.5 text-muted-foreground">Antes: {before}</p>}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** "● 3 cambios sin guardar" para el pie de un dialogo o formulario. */
export function UnsavedCount({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
        className,
      )}
    >
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
      {count} cambio{count === 1 ? '' : 's'} sin guardar
    </span>
  );
}
