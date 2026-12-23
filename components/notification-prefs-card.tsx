'use client';

import { useEffect, useRef, useState } from 'react';
import { BellRing, Check, Loader2, Moon } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { DEFAULT_NOTIFY_PREFS, INBOX_MODES, NOTIFY_TOPICS, type InboxMode, type NotifyPrefs, type NotifyTopic } from '@/lib/notify-prefs';
import { TimeInput } from '@/components/ui/time-input';

const GROUPS = Array.from(new Set(Object.values(NOTIFY_TOPICS).map((t) => t.group)));

/**
 * Que avisos le llegan a este usuario al celular/PC. Aplica en todos sus equipos
 * (a diferencia del sonido o el permiso, que son por dispositivo). Se guarda solo.
 */
export function NotificationPrefsCard() {
  const [prefs, setPrefs] = useState<NotifyPrefs | null>(null);
  const [hasInbox, setHasInbox] = useState(false);
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastSaved = useRef<NotifyPrefs | null>(null);

  useEffect(() => {
    fetch('/api/profile/notifications')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { prefs: NotifyPrefs; hasInbox: boolean }) => {
        setPrefs(d.prefs);
        lastSaved.current = d.prefs;
        setHasInbox(d.hasInbox);
      })
      .catch(() => setPrefs(DEFAULT_NOTIFY_PREFS));
  }, []);

  // Guardado automatico (los horarios esperan a que termine de escribir)
  const change = (next: NotifyPrefs, wait = 300) => {
    setPrefs(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setState('saving');
      try {
        const res = await fetch('/api/profile/notifications', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(next),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudo guardar');
        lastSaved.current = next;
        setState('saved');
        setTimeout(() => setState('idle'), 1500);
      } catch (err) {
        toast.error((err as Error).message);
        if (lastSaved.current) setPrefs(lastSaved.current);
        setState('idle');
      }
    }, wait);
  };

  if (!prefs) {
    return (
      <div className="flex items-center gap-2 rounded-lg border p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Cargando tus avisos…
      </div>
    );
  }

  const setTopic = (k: NotifyTopic, v: boolean) => change({ ...prefs, topics: { ...prefs.topics, [k]: v } });
  const topics = (Object.keys(NOTIFY_TOPICS) as NotifyTopic[]).filter((k) => hasInbox || k !== 'mentions');

  return (
    <div className="rounded-lg border p-4">
      <div className="flex items-start gap-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-950/40">
          <BellRing className="h-5 w-5 text-sky-600 dark:text-sky-400" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium">Qué me avisa</p>
            <span className={cn('flex items-center gap-1 text-xs text-muted-foreground transition-opacity', state === 'idle' && 'opacity-0')}>
              {state === 'saving' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3 text-emerald-500" />}
              {state === 'saving' ? 'Guardando' : 'Guardado'}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            Elige qué te llega al celular o PC. Aplica en todos tus equipos. La campana de NIIX siempre guarda todo.
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-4">
        {hasInbox && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Mensajes de clientes (WhatsApp, Facebook, Instagram)</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {(Object.keys(INBOX_MODES) as InboxMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => change({ ...prefs, inbox: m })}
                  className={cn(
                    'rounded-lg border p-3 text-left transition-colors',
                    prefs.inbox === m ? 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500' : 'hover:bg-muted/50'
                  )}
                >
                  <span className="block text-sm font-medium">{INBOX_MODES[m].label}</span>
                  <span className="block text-xs text-muted-foreground">{INBOX_MODES[m].hint}</span>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">Si un cliente manda varios mensajes seguidos te llega uno solo con el resumen, no uno por mensaje.</p>
          </div>
        )}

        {GROUPS.map((g) => {
          const items = topics.filter((k) => NOTIFY_TOPICS[k].group === g);
          if (!items.length) return null;
          return (
            <div key={g} className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g}</p>
              <div className="divide-y rounded-lg border">
                {items.map((k) => (
                  <label key={k} className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-sm">
                    {NOTIFY_TOPICS[k].label}
                    <Switch checked={prefs.topics[k]} onCheckedChange={(v) => setTopic(k, v)} aria-label={NOTIFY_TOPICS[k].label} />
                  </label>
                ))}
              </div>
            </div>
          );
        })}

        <div className="space-y-2 rounded-lg border p-3">
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm font-medium">
              <Moon className="h-4 w-4 text-indigo-500" /> No molestar
            </span>
            <Switch checked={prefs.quiet.on} onCheckedChange={(on) => change({ ...prefs, quiet: { ...prefs.quiet, on } })} aria-label="No molestar" />
          </label>
          {prefs.quiet.on && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">De</span>
              <TimeInput
                className="w-36"
                step={15}
                value={prefs.quiet.from}
                onChange={(v) => v && change({ ...prefs, quiet: { ...prefs.quiet, from: v } }, 800)}
                aria-label="Desde"
              />
              <span className="text-muted-foreground">a</span>
              <TimeInput
                className="w-36"
                step={15}
                value={prefs.quiet.to}
                onChange={(v) => v && change({ ...prefs, quiet: { ...prefs.quiet, to: v } }, 800)}
                aria-label="Hasta"
              />
              <span className="text-xs text-muted-foreground">(hora de México). En ese horario no suena nada.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
