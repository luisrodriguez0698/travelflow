'use client';

import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getWhatsAppMode, isDesktop, niixAvailable, setNiixAvailable, setWhatsAppMode, type WhatsAppMode } from '@/lib/whatsapp-open';

const OPTIONS: { value: WhatsAppMode; title: string; description: string; badge?: string }[] = [
  {
    value: 'niix',
    title: 'Desde NIIX',
    badge: 'Recomendado',
    description: 'Abre el chat del cliente aquí mismo con el mensaje listo. Sale de tu número y queda guardado en la Bandeja.',
  },
  { value: 'web', title: 'WhatsApp Web', description: 'Los emojis y acentos llegan bien.' },
  { value: 'app', title: 'App de WhatsApp', description: 'En Windows algunos emojis pueden llegar como «�».' },
];

// En el celular sin Bandeja siempre se abre la app (no hay nada que elegir).
export function WhatsAppModeToggle() {
  const [mode, setMode] = useState<WhatsAppMode | null>(null);
  const [niix, setNiix] = useState(false);
  const [desktop, setDesktop] = useState(true);

  useEffect(() => {
    setDesktop(isDesktop());
    setNiix(niixAvailable());
    setMode(getWhatsAppMode());
    // Confirmar con el servidor (por si se conecto o desconecto un numero)
    fetch('/api/inbox/me')
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then((d: { available?: boolean }) => {
        setNiixAvailable(!!d.available);
        setNiix(!!d.available);
        setMode(getWhatsAppMode());
      })
      .catch(() => undefined);
  }, []);

  const options = OPTIONS.filter((o) => (o.value === 'niix' ? niix : o.value === 'web' ? desktop : true));
  if (!mode || options.length < 2) return null;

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
          <p className="font-medium">Enviar los mensajes de WhatsApp con</p>
          <div role="radiogroup" className={cn('mt-3 grid gap-2', options.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
            {options.map((o) => (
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
                <p className="flex items-center gap-1.5 text-sm font-semibold">
                  {o.title}
                  {o.badge && <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">{o.badge}</span>}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{o.description}</p>
              </button>
            ))}
          </div>
          {mode === 'niix' && (
            <p className="mt-2 text-xs text-muted-foreground">
              Si el cliente no te ha escrito en las últimas 24 h, Meta no deja escribirle desde aquí: en ese caso se abre {desktop ? 'WhatsApp Web' : 'la app de WhatsApp'}.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
