'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Loader2, Presentation } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { QuoteData } from '@/lib/client-portal';
import { toast } from '@/lib/toast';
import { useBackToClose } from '@/hooks/use-back-to-close';

// La presentacion solo se descarga cuando alguien la abre
const QuotePresentation = dynamic(() => import('./quote-presentation').then((m) => m.QuotePresentation), { ssr: false });

/**
 * Presentacion de una cotizacion encima de la pagina (no es otra pagina): al cerrarla
 * se queda donde estaba. El boton "atras" del navegador/celular tambien la cierra.
 */
export function QuotePresentationOverlay({ quoteId, onClose }: { quoteId: string; onClose: () => void }) {
  const [data, setData] = useState<QuoteData | null>(null);
  // "Atras" cierra la presentacion; la X regresa esa entrada del historial (sin ciclos)
  const close = useBackToClose(true, onClose);

  useEffect(() => {
    let alive = true;
    fetch(`/api/quotations/${encodeURIComponent(quoteId)}/presentation`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || 'No se pudo cargar la presentación');
        return body as QuoteData;
      })
      .then((d) => alive && setData(d))
      .catch((e: Error) => {
        if (!alive) return;
        toast.error(e.message);
        close();
      });
    return () => {
      alive = false;
    };
  }, [quoteId, close]);

  if (!data) {
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/90 text-white" role="status" aria-label="Preparando la presentación">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-sky-300" />
          <p className="text-sm text-white/70">Preparando la presentación…</p>
          <button type="button" onClick={close} className="mt-2 text-xs text-white/50 underline-offset-2 hover:underline">
            Cancelar
          </button>
        </div>
      </div>
    );
  }
  return <QuotePresentation data={data} mode="agent" onClose={close} />;
}

/** Boton "Presentar" (detalle de la cotizacion). */
export function PresentQuoteButton({ quoteId, className }: { quoteId: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className={
          className ?? 'gap-2 border-indigo-300 text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:text-indigo-300 dark:hover:bg-indigo-950/30'
        }
      >
        <Presentation className="h-4 w-4" />
        Presentar
      </Button>
      {open && <QuotePresentationOverlay quoteId={quoteId} onClose={() => setOpen(false)} />}
    </>
  );
}
