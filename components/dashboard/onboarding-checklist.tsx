'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import confetti from 'canvas-confetti';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, ChevronDown, Rocket, X } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { OnboardingStep } from '@/lib/onboarding';

// "Configura tu agencia" (solo administradores). Se palomea solo; se puede
// ocultar y, al completar todo, festeja una vez y desaparece.

const HIDDEN_KEY = 'tf-onboarding-hidden';
const DONE_KEY = 'tf-onboarding-celebrated';
const COLLAPSED_KEY = 'tf-onboarding-collapsed';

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

function Ring({ pct }: { pct: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 52 52" className="h-14 w-14 -rotate-90" aria-hidden>
      <circle cx="26" cy="26" r={r} className="fill-none stroke-muted" strokeWidth="5" />
      <motion.circle
        cx="26"
        cy="26"
        r={r}
        className="fill-none stroke-primary"
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={c}
        initial={{ strokeDashoffset: c }}
        animate={{ strokeDashoffset: c * (1 - pct) }}
        transition={{ duration: 1, ease: 'easeOut', delay: 0.2 }}
      />
    </svg>
  );
}

interface Texts {
  title: string;
  doneTitle: string;
  doneText: string;
}

const AGENCY_TEXTS: Texts = {
  title: 'Configura tu agencia',
  doneTitle: '¡Tu agencia está lista!',
  doneText: 'Completaste todos los pasos. Ahora a vender ✈️',
};

/**
 * storageId separa lo que se recuerda en el navegador (oculto, contraido, festejado):
 * la agencia usa su id; "Tu primera venta" usa `sale:<usuario>`.
 */
export function OnboardingChecklist({
  steps,
  tenantId,
  storageId = tenantId,
  texts = AGENCY_TEXTS,
}: {
  steps: OnboardingStep[];
  tenantId: string;
  storageId?: string;
  texts?: Texts;
}) {
  // null = aun no se lee el navegador (evita parpadeo al hidratar)
  const [state, setState] = useState<'hidden' | 'open' | 'collapsed' | 'celebrate' | null>(null);
  const done = steps.filter((s) => s.done).length;
  const allDone = done === steps.length;
  const key = (k: string) => `${k}:${storageId}`;

  useEffect(() => {
    if (store.get(key(HIDDEN_KEY)) === '1') return setState('hidden');
    if (allDone) {
      if (store.get(key(DONE_KEY)) === '1') return setState('hidden');
      store.set(key(DONE_KEY), '1');
      setState('celebrate');
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        confetti({ particleCount: 140, spread: 90, origin: { y: 0.3 } });
      }
      return;
    }
    setState(store.get(key(COLLAPSED_KEY)) === '1' ? 'collapsed' : 'open');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDone, storageId]);

  if (state === null || state === 'hidden') return null;

  const hide = () => {
    store.set(key(HIDDEN_KEY), '1');
    setState('hidden');
  };
  const toggle = () => {
    const next = state === 'collapsed' ? 'open' : 'collapsed';
    store.set(key(COLLAPSED_KEY), next === 'collapsed' ? '1' : '0');
    setState(next);
  };

  if (state === 'celebrate') {
    return (
      <Card className="flex items-center gap-4 border-emerald-500/30 bg-gradient-to-r from-emerald-500/10 to-transparent p-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-500 text-2xl">🎉</span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{texts.doneTitle}</p>
          <p className="text-sm text-muted-foreground">{texts.doneText}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={hide}>
          Cerrar
        </Button>
      </Card>
    );
  }

  const next = steps.find((s) => !s.done);
  return (
    <Card className="overflow-hidden" data-tour="dash-onboarding">
      <div className="flex items-center gap-4 bg-gradient-to-r from-primary/10 via-transparent to-transparent p-4">
        <div className="relative shrink-0">
          <Ring pct={done / steps.length} />
          <span className="absolute inset-0 flex items-center justify-center text-xs font-bold tabular-nums">
            {done}/{steps.length}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 font-semibold">
            <Rocket className="h-4 w-4 text-primary" /> {texts.title}
          </p>
          <p className="truncate text-sm text-muted-foreground">{next ? `Sigue: ${next.title}` : 'Todo listo'}</p>
        </div>
        <Button size="icon" variant="ghost" onClick={toggle} aria-label={state === 'collapsed' ? 'Mostrar pasos' : 'Ocultar pasos'}>
          <ChevronDown className={cn('h-4 w-4 transition-transform', state === 'open' && 'rotate-180')} />
        </Button>
        <Button size="icon" variant="ghost" onClick={hide} aria-label="No volver a mostrar" title="No volver a mostrar">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <AnimatePresence initial={false}>
        {state === 'open' && (
          <motion.ul
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="grid gap-2 overflow-hidden px-4 pb-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            {steps.map((s, i) => (
              <motion.li
                key={s.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.05 * i }}
                className={cn('flex gap-3 rounded-xl border p-3', s.done ? 'bg-muted/40' : s.id === next?.id && 'border-primary/40 bg-primary/5')}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold',
                    s.done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-muted-foreground/30 text-muted-foreground'
                  )}
                >
                  {s.done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn('text-sm font-medium', s.done && 'text-muted-foreground line-through')}>{s.title}</p>
                  {!s.done && (
                    <>
                      <p className="mt-0.5 text-xs text-muted-foreground">{s.description}</p>
                      <Link href={s.href} className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                        {s.cta} <ArrowRight className="h-3 w-3" />
                      </Link>
                    </>
                  )}
                </div>
              </motion.li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </Card>
  );
}
