'use client';

import { useEffect, useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

function ago(at: number): string {
  const s = Math.round((Date.now() - at) / 1000);
  if (s < 10) return 'ahora';
  if (s < 60) return `hace ${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  return new Date(at).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** "Borrador guardado · ahora" junto al titulo del formulario. */
export function DraftStatus({ savedAt }: { savedAt: number | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!savedAt) return;
    const t = setInterval(() => tick((n) => n + 1), 15000);
    return () => clearInterval(t);
  }, [savedAt]);
  if (!savedAt) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground animate-in fade-in" title="Se guarda solo en este navegador mientras escribes">
      <Check className="h-3 w-3 text-emerald-500" />
      Borrador guardado · {ago(savedAt)}
    </span>
  );
}

/** Boton de prellenado con IA (aun no disponible). */
export function AiPrefillButton() {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* span: un boton deshabilitado no dispara el tooltip */}
          <span tabIndex={0} className="inline-flex w-full sm:w-auto">
            <button
              type="button"
              disabled
              className="inline-flex h-10 w-full cursor-not-allowed items-center justify-center gap-2 rounded-md border border-dashed border-violet-300 bg-violet-50/60 px-3 text-sm font-medium text-violet-500 opacity-80 dark:border-violet-800 dark:bg-violet-950/30 sm:w-auto"
            >
              <Sparkles className="h-4 w-4" />
              Prellenar con IA
              <span className="rounded-full bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">Próximamente</span>
            </button>
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-60 text-xs">
          Pronto la IA leerá los mensajes del chat (destino, fechas, personas) y llenará el formulario por ti para que solo lo revises.
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
