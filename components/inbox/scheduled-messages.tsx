'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, Clock, Loader2, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { SERVICE_WINDOW_MS } from '@/lib/inbox-shared';
import { presets } from './snooze-menu';
import { DateTimeInput } from '@/components/ui/date-time-input';

export interface ScheduledItem {
  id: string;
  text: string;
  sendAt: string;
  status: string;
  error: string | null;
  createdById: string;
  createdByName: string | null;
}

const when = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 86_400_000);
  const time = d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `hoy ${time}`;
  if (d.toDateString() === tomorrow.toDateString()) return `mañana ${time}`;
  return `${d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`;
};
const pad = (n: number) => String(n).padStart(2, '0');
const localInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Programados de un chat, al dia en tiempo real. */
export function useScheduled(conversationId: string) {
  const [items, setItems] = useState<ScheduledItem[]>([]);
  const reload = useCallback(async () => {
    const res = await fetch(`/api/inbox/conversations/${conversationId}/scheduled`, { cache: 'no-store' }).catch(() => null);
    if (res?.ok) setItems((await res.json()).scheduled ?? []);
  }, [conversationId]);
  useEffect(() => {
    setItems([]);
    void reload();
  }, [reload]);
  useRealtimeEvent<{ conversationId?: string }>('inbox:update', (d) => {
    if (!d?.conversationId || d.conversationId === conversationId) void reload();
  });
  return { items, setItems, reload };
}

/** Franja arriba de la caja: lo que esta por salir (y lo que no salio). */
export function ScheduledStrip({ conversationId, items, setItems, me, canManageAll }: { conversationId: string; items: ScheduledItem[]; setItems: (v: ScheduledItem[]) => void; me: string; canManageAll: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  if (items.length === 0) return null;
  const act = async (s: ScheduledItem, action: 'cancel' | 'send') => {
    setBusy(s.id);
    const before = items;
    // Cancelar se ve al instante
    if (action === 'cancel') setItems(items.filter((x) => x.id !== s.id));
    try {
      const res = await fetch(`/api/inbox/conversations/${conversationId}/scheduled/${s.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const d = await res.json().catch(() => ({}));
      if (d.scheduled) setItems(d.scheduled);
      if (!res.ok) {
        if (!d.scheduled) setItems(before);
        return toast.error(d.error || 'No se pudo');
      }
      toast.success(action === 'send' ? 'Enviado' : 'Programado cancelado');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="mx-3 mt-2 space-y-1">
      {items.map((s) => {
        const failed = s.status === 'FAILED';
        const mine = s.createdById === me || canManageAll;
        return (
          <div key={s.id} className={cn('flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs', failed ? 'bg-red-500/10 text-red-800 dark:text-red-200' : 'bg-sky-500/10 text-sky-900 dark:text-sky-100')}>
            {failed ? <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> : <Clock className="h-3.5 w-3.5 shrink-0" />}
            <div className="min-w-0 flex-1">
              <p className="truncate">
                <b className="font-semibold">{failed ? 'No se envió' : `Sale ${when(s.sendAt)}`}</b>
                {s.createdById !== me && s.createdByName ? ` · ${s.createdByName.split(' ')[0]}` : ''} · {s.text}
              </p>
              {failed && s.error && <p className="truncate opacity-80">{s.error}</p>}
            </div>
            {busy === s.id ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              mine && (
                <>
                  {s.status === 'PENDING' && (
                    <button type="button" onClick={() => act(s, 'send')} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium hover:bg-background/60" title="Enviarlo ya">
                      <Send className="h-3 w-3" /> Ya
                    </button>
                  )}
                  <button type="button" onClick={() => act(s, 'cancel')} className="rounded p-0.5 hover:bg-background/60" aria-label={failed ? 'Quitar' : 'Cancelar programado'}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </>
              )
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Boton del reloj junto a "Enviar": elige cuando sale el texto escrito.
 * Solo horas dentro de las 24 h de Meta (despues no deja escribir libre).
 */
export function ScheduleButton({
  conversationId,
  text,
  lastInboundAt,
  disabled,
  blockedReason,
  onScheduled,
}: {
  conversationId: string;
  text: string;
  lastInboundAt: string | null;
  disabled: boolean;
  /** Por que no se puede ahora (archivo adjunto, precios por confirmar...) */
  blockedReason?: string | null;
  onScheduled: (items: ScheduledItem[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  const windowEnd = lastInboundAt ? new Date(Date.parse(lastInboundAt) + SERVICE_WINDOW_MS) : null;
  const windowOpen = !!windowEnd && windowEnd.getTime() > Date.now();
  const options = open ? presets().map((p) => ({ ...p, ok: !!windowEnd && p.date <= windowEnd })) : [];

  const schedule = async (date: Date) => {
    if (blockedReason) return toast.error(blockedReason);
    if (!text.trim()) return toast.error('Escribe primero el mensaje');
    setBusy(true);
    try {
      const res = await fetch(`/api/inbox/conversations/${conversationId}/scheduled`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.trim(), sendAt: date.toISOString() }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(d.error || 'No se pudo programar');
      toast.success(`Programado para ${when(date.toISOString())}`);
      setOpen(false);
      setCustom('');
      onScheduled(d.scheduled ?? []);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-8 w-8 text-muted-foreground hover:text-sky-600"
          aria-label="Programar mensaje"
          title={windowOpen ? 'Programar: que salga más tarde' : 'Para programar, el cliente debe haber escrito en las últimas 24 h'}
          disabled={disabled || !windowOpen}
        >
          <CalendarClock className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-2">
        <p className="px-2 pb-1 pt-0.5 text-xs font-semibold">Enviar más tarde</p>
        {!text.trim() && <p className="px-2 pb-1 text-xs text-muted-foreground">Escribe el mensaje y luego elige cuándo sale.</p>}
        {blockedReason && <p className="px-2 pb-1 text-xs text-amber-700 dark:text-amber-400">{blockedReason}</p>}
        <div className="space-y-0.5">
          {options.map((o) => (
            <button
              key={o.label}
              type="button"
              disabled={!o.ok || busy || !text.trim() || !!blockedReason}
              onClick={() => schedule(o.date)}
              className="flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
            >
              {o.label}
              <span className="ml-auto text-[11px] text-muted-foreground">{o.ok ? o.hint : 'fuera de 24 h'}</span>
            </button>
          ))}
        </div>
        <div className="mt-1 flex gap-1.5 border-t px-1 pt-2">
          <DateTimeInput
            value={custom}
            min={localInput(new Date(Date.now() + 2 * 60_000))}
            max={windowEnd ? localInput(windowEnd) : undefined}
            onChange={setCustom}
            className="min-w-0 flex-1 [&_button]:h-8 [&_button]:px-2.5 [&_button]:text-xs"
          />
          <Button type="button" size="sm" className="h-8" disabled={!custom || busy || !text.trim() || !!blockedReason} onClick={() => schedule(new Date(custom))}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Programar'}
          </Button>
        </div>
        {windowEnd && (
          <p className="px-2 pt-1.5 text-[11px] text-muted-foreground">
            Meta deja escribirle hasta {windowEnd.toLocaleString('es-MX', { weekday: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Si vuelve a escribir, se amplía.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
