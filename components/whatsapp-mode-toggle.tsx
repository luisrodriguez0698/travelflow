'use client';

import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getWhatsAppMode, isDesktop, setWhatsAppMode, type WhatsAppMode } from '@/lib/whatsapp-open';

const OPTIONS: { value: WhatsAppMode; title: string; description: string }[] = [
  { value: 'web', title: 'WhatsApp Web', description: 'Recomendado. Los emojis y acentos llegan bien.' },
  { value: 'app', title: 'App de WhatsApp', description: 'En Windows algunos emojis pueden llegar como «�».' },
];

// Solo en computadora: en el celular siempre se abre la app.
export function WhatsAppModeToggle() {
  const [mode, setMode] = useState<WhatsAppMode | null>(null);

  useEffect(() => {
    if (isDesktop()) setMode(getWhatsAppMode());
  }, []);

  if (!mode) return null;

  const choose = (m: WhatsAppMode) => {
    setWhatsAppMode(m);
    setMode(m);
  };

  return (
    <div className="rounded-xl border p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600">
          <MessageCircle className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium">Abrir WhatsApp en esta computadora con</p>
          <div role="radiogroup" className="mt-3 grid gap-2 sm:grid-cols-2">
            {OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={mode === o.value}
                onClick={() => choose(o.value)}
                className={cn(
                  'rounded-lg border p-3 text-left transition-colors',
                  mode === o.value ? 'border-emerald-500 bg-emerald-500/10' : 'hover:bg-muted/60'
                )}
              >
                <p className="text-sm font-semibold">{o.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{o.description}</p>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
