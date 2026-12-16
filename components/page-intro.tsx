'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, PlayCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PlaneMascot } from '@/components/plane-mascot';
import { pageHelpFor } from '@/lib/page-help';
import { trackHelp } from '@/lib/help-track';
import { HelpVote } from '@/components/help-feedback';
import { PiloAsk } from '@/components/pilo-ask';

// Globo de Pilo "¿Qué ves aquí?" la primera vez que alguien entra a una pantalla.
// Al cerrarlo queda contraido en una pestañita para volver a abrirlo (o desde Pilo).
// Los textos con <b> vienen fijos de lib/page-help.ts (codigo, nunca datos de usuarios),
// por eso es seguro pintarlos como HTML.

const SHOW_EVENT = 'tf:show-page-help';
export const showPageHelp = () => window.dispatchEvent(new Event(SHOW_EVENT));

const store = {
  get: (k: string) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      /* modo privado */
    }
  },
};

export function PageIntro() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const found = pathname ? pageHelpFor(pathname) : null;
  const seenKey = userId && found ? `tf-page-help:${userId}:${found.key}` : null;
  // hidden: aun no se decide (o espera el recorrido); chip: contraido; open: completo
  const [mode, setMode] = useState<'hidden' | 'chip' | 'open'>('hidden');
  const setOpen = (v: boolean) => setMode(v ? 'open' : 'chip');
  // Para el listener (se registra una sola vez)
  const foundKey = useRef<string | null>(null);
  foundKey.current = found?.key ?? null;

  useEffect(() => {
    setMode('hidden');
    if (!seenKey || !userId) return;
    if (store.get(seenKey)) return setMode('chip');
    // A quien es nuevo, el recorrido general corre primero en el Inicio
    if (!store.get(`tf-tour-general-seen:${userId}`)) return setMode('chip');
    const t = setTimeout(() => {
      setOpen(true);
      if (found) trackHelp('intro_shown', found.key);
    }, 600);
    return () => clearTimeout(t);
  }, [seenKey, userId]);

  useEffect(() => {
    const onShow = () => {
      setMode('open');
      if (foundKey.current) trackHelp('intro_shown', foundKey.current);
    };
    window.addEventListener(SHOW_EVENT, onShow);
    return () => window.removeEventListener(SHOW_EVENT, onShow);
  }, []);

  if (!found) return null;
  const { help } = found;

  const close = () => {
    if (seenKey) store.set(seenKey, '1');
    setOpen(false);
  };
  const dismiss = () => {
    trackHelp('intro_dismissed', found.key);
    close();
  };
  const startTour = () => {
    trackHelp('intro_tour', found.key);
    close();
    if (help.tour) setTimeout(() => window.dispatchEvent(new CustomEvent('tf:start-tour', { detail: help.tour })), 200);
  };

  if (mode === 'chip') {
    return (
      <div className="mb-3 flex">
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            trackHelp('intro_shown', found.key);
          }}
          className="group inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 py-1 pl-1.5 pr-3 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-foreground"
          title="Ver la explicación de esta pantalla"
        >
          <PlaneMascot size={18} mood="idle" />
          <span className="font-semibold text-primary">¿Qué ves aquí?</span>
          <span className="truncate">{help.title}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-y-0.5" />
        </button>
      </div>
    );
  }

  return (
    <AnimatePresence>
      {mode === 'open' && (
        <motion.div
          initial={{ opacity: 0, y: -8, height: 0 }}
          animate={{ opacity: 1, y: 0, height: 'auto' }}
          exit={{ opacity: 0, y: -8, height: 0 }}
          transition={{ duration: 0.25 }}
          className="mb-4 overflow-hidden"
          role="note"
          aria-label={`Qué ves aquí: ${help.title}`}
        >
          <div className="relative flex gap-3 rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 via-sky-500/5 to-transparent p-4 pr-10">
            <div className="hidden shrink-0 sm:block">
              <PlaneMascot size={44} mood="wave" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-primary">¿Qué ves aquí?</p>
              <p className="mt-0.5 font-semibold">{help.title}</p>
              <p className="mt-0.5 text-sm text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground" dangerouslySetInnerHTML={{ __html: help.intro }} />
              {help.points.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {help.points.map((p) => (
                    <li key={p} className="flex gap-2 text-sm text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                      <span dangerouslySetInnerHTML={{ __html: p }} />
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button size="sm" variant="gradient" onClick={dismiss}>
                  ¡Entendido!
                </Button>
                {help.tour && (
                  <Button size="sm" variant="outline" onClick={startTour}>
                    <PlayCircle className="mr-1.5 h-4 w-4" /> Guía paso a paso
                  </Button>
                )}
                <HelpVote helpKey={`Pantalla: ${help.title}`} className="ml-auto" />
              </div>
              <PiloAsk path={found.key} placeholder={`¿cómo uso ${help.title}?`} />
            </div>
            <button type="button" onClick={dismiss} aria-label="Cerrar" className="absolute right-3 top-3 text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
