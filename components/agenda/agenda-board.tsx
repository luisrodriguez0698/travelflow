'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight, ExternalLink, Loader2, MessageCircle, Plus, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { PageHeader } from '@/components/page-header';
import { AgendaEventDialog } from '@/components/agenda/event-dialog';
import { cn } from '@/lib/utils';
import { AGENDA_LAYERS, DEFAULT_LAYERS, LAYER_KEYS, birthdayMessage, type AgendaEventDTO, type AgendaItem, type AgendaLayer } from '@/lib/agenda';

const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const LAYERS_KEY = 'niix:agenda:layers';
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k: string) => new Date(`${k}T12:00:00`);
const longDay = (k: string) => {
  const s = fromKey(k).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  return s[0].toUpperCase() + s.slice(1);
};
const hour = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });

/** Dias (YYYY-MM-DD) que ocupa un elemento (los de varios dias se repiten en cada uno). */
function daysOf(it: AgendaItem): string[] {
  const first = it.allDay ? it.start : dayKey(new Date(it.start));
  const last = it.end ? (it.allDay ? it.end : dayKey(new Date(it.end))) : first;
  if (last <= first) return [first];
  const out: string[] = [];
  for (let d = fromKey(first); dayKey(d) <= last && out.length < 62; d.setDate(d.getDate() + 1)) out.push(dayKey(d));
  return out;
}

function waLink(phone: string, text: string) {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 10) digits = `52${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function AgendaBoard() {
  const router = useRouter();
  const params = useSearchParams();
  const today = dayKey(new Date());
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [layers, setLayers] = useState<AgendaLayer[]>(DEFAULT_LAYERS);
  const [data, setData] = useState<{ items: AgendaItem[]; isAdmin: boolean; agency: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<'month' | 'list'>('month');
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ event: AgendaEventDTO | null; day: string | null } | null>(null);

  // Capas elegidas (por equipo) y vista lista en celular
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null');
      if (Array.isArray(saved)) setLayers(saved.filter((l) => (LAYER_KEYS as string[]).includes(l)));
    } catch {
      /* sin guardar */
    }
    if (window.matchMedia('(max-width: 640px)').matches) setView('list');
  }, []);
  const toggleLayer = (l: AgendaLayer) =>
    setLayers((prev) => {
      const next = prev.includes(l) ? prev.filter((x) => x !== l) : [...prev, l];
      try {
        localStorage.setItem(LAYERS_KEY, JSON.stringify(next));
      } catch {
        /* modo privado */
      }
      return next;
    });

  // Cuadricula: de domingo a sabado, 6 semanas
  const grid = useMemo(() => {
    const start = new Date(month);
    start.setDate(1 - start.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return dayKey(d);
    });
  }, [month]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/agenda?from=${grid[0]}&to=${grid[41]}&layers=${layers.join(',')}`);
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [grid, layers]);
  useEffect(() => {
    void load();
  }, [load]);

  // Abrir un evento desde una notificacion (?evento=ID)
  const eventParam = params.get('evento');
  useEffect(() => {
    if (!eventParam) return;
    fetch(`/api/agenda/events/${encodeURIComponent(eventParam)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.event && setEditor({ event: d.event, day: null }))
      .catch(() => {});
    router.replace('/agenda', { scroll: false });
  }, [eventParam, router]);

  const byDay = useMemo(() => {
    const map = new Map<string, AgendaItem[]>();
    for (const it of data?.items ?? []) for (const d of daysOf(it)) map.set(d, [...(map.get(d) ?? []), it]);
    return map;
  }, [data]);

  const monthLabel = month.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  const inMonth = (k: string) => fromKey(k).getMonth() === month.getMonth();
  const listDays = grid.filter((k) => inMonth(k) && (byDay.get(k)?.length ?? 0) > 0 && (k >= today || month.getMonth() !== new Date().getMonth()));

  const openItem = (it: AgendaItem) => {
    if (it.event) setEditor({ event: it.event, day: null });
    else setOpenDay(daysOf(it)[0]);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Agenda"
        description="Reuniones, cumpleaños, feriados y fechas importantes de tu agencia"
        actions={
          <Button onClick={() => setEditor({ event: null, day: null })}>
            <Plus className="mr-1.5 h-4 w-4" /> Nuevo
          </Button>
        }
      />

      {/* Barra: mes, vista y capas */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-2.5 shadow-sm">
        <Button variant="outline" size="icon" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))} aria-label="Mes anterior">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="icon" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))} aria-label="Mes siguiente">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <h2 className="min-w-[9rem] px-1 text-lg font-semibold capitalize">{monthLabel}</h2>
        <Button variant="ghost" size="sm" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>
          Hoy
        </Button>
        {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        <div className="ml-auto flex rounded-lg border p-0.5 text-sm">
          {(['month', 'list'] as const).map((v) => (
            <button key={v} type="button" onClick={() => setView(v)} className={cn('rounded-md px-3 py-1', view === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {v === 'month' ? 'Mes' : 'Lista'}
            </button>
          ))}
        </div>
        <div className="flex w-full flex-wrap gap-1.5 border-t pt-2">
          {LAYER_KEYS.map((l) => {
            const on = layers.includes(l);
            return (
              <button
                key={l}
                type="button"
                onClick={() => toggleLayer(l)}
                aria-pressed={on}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors',
                  on ? 'border-foreground/15 bg-muted font-medium text-foreground' : 'text-muted-foreground opacity-60 hover:opacity-100'
                )}
              >
                <span className={cn('h-2 w-2 rounded-full', on ? AGENDA_LAYERS[l].dot : 'bg-muted-foreground/40')} />
                {AGENDA_LAYERS[l].label}
              </button>
            );
          })}
        </div>
      </div>

      {view === 'month' ? (
        <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
          <div className="grid grid-cols-7 border-b bg-muted/40 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-2">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {grid.map((k) => {
              const items = byDay.get(k) ?? [];
              const isToday = k === today;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setOpenDay(k)}
                  className={cn(
                    'group min-h-[6.5rem] border-b border-r p-1.5 text-left align-top transition-colors hover:bg-muted/40 [&:nth-child(7n)]:border-r-0',
                    !inMonth(k) && 'bg-muted/20 text-muted-foreground/60'
                  )}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span className={cn('flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold', isToday && 'bg-primary text-primary-foreground')}>
                      {fromKey(k).getDate()}
                    </span>
                    <Plus className="h-3.5 w-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                  <div className="space-y-0.5">
                    {items.slice(0, 3).map((it) => (
                      <div key={it.id} className="flex items-center gap-1 truncate rounded px-1 py-0.5 text-[11px] leading-tight hover:bg-background">
                        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', AGENDA_LAYERS[it.layer].dot)} />
                        <span className="truncate">
                          {!it.allDay && <span className="text-muted-foreground">{hour(it.start)} </span>}
                          {it.emoji} {it.title}
                        </span>
                      </div>
                    ))}
                    {items.length > 3 && <p className="px-1 text-[11px] font-medium text-primary">+{items.length - 3} más</p>}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {listDays.length === 0 && <p className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">Nada en la agenda este mes con las capas elegidas.</p>}
          {listDays.map((k) => (
            <section key={k} className="rounded-2xl border bg-card p-3 shadow-sm">
              <h3 className={cn('mb-2 text-sm font-semibold', k === today && 'text-primary')}>{k === today ? `Hoy · ${longDay(k)}` : longDay(k)}</h3>
              <ItemList items={byDay.get(k) ?? []} agency={data?.agency ?? ''} onOpen={openItem} />
            </section>
          ))}
        </div>
      )}

      {/* Detalle del dia */}
      <Dialog open={!!openDay} onOpenChange={(v) => !v && setOpenDay(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{openDay ? longDay(openDay) : ''}</DialogTitle>
            <DialogDescription>{(byDay.get(openDay ?? '')?.length ?? 0) === 0 ? 'Nada agendado este día.' : 'Lo que hay este día.'}</DialogDescription>
          </DialogHeader>
          {openDay && <ItemList items={byDay.get(openDay) ?? []} agency={data?.agency ?? ''} onOpen={(it) => (it.event ? (setOpenDay(null), openItem(it)) : undefined)} />}
          <Button
            variant="outline"
            onClick={() => {
              const d = openDay;
              setOpenDay(null);
              setEditor({ event: null, day: d });
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" /> Agregar este día
          </Button>
        </DialogContent>
      </Dialog>

      {editor && (
        <AgendaEventDialog
          open={!!editor}
          onOpenChange={(v) => !v && setEditor(null)}
          event={editor.event}
          day={editor.day}
          isAdmin={!!data?.isAdmin}
          agency={data?.agency ?? ''}
          onSaved={load}
        />
      )}
    </div>
  );
}

/** Lista de elementos de un dia, con acciones rapidas (entrar, felicitar, abrir). */
export function ItemList({ items, agency, onOpen }: { items: AgendaItem[]; agency: string; onOpen: (it: AgendaItem) => void }) {
  return (
    <ul className="divide-y">
      {items.map((it) => {
        const birthday = it.id.startsWith('cb:') || it.id.startsWith('ub:') || it.id.startsWith('sb:');
        return (
          <li key={it.id} className="flex items-center gap-3 py-2">
            <span className={cn('h-8 w-1 shrink-0 rounded-full', AGENDA_LAYERS[it.layer].dot)} />
            <button type="button" onClick={() => onOpen(it)} className="min-w-0 flex-1 text-left" disabled={!it.event}>
              <p className="truncate text-sm font-medium">
                {it.emoji} {it.title}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {it.allDay ? 'Todo el día' : `${hour(it.start)}${it.end ? ` – ${hour(it.end)}` : ''}`}
                {it.detail ? ` · ${it.detail}` : ''}
              </p>
            </button>
            <div className="flex shrink-0 gap-1">
              {it.meetingUrl && /^https:\/\//i.test(it.meetingUrl) && (
                <Button asChild size="sm" variant="outline" className="h-8">
                  <a href={it.meetingUrl} target="_blank" rel="noopener noreferrer">
                    <Video className="mr-1 h-3.5 w-3.5" /> Entrar
                  </a>
                </Button>
              )}
              {birthday && it.phone && (
                <Button asChild size="sm" className="h-8 bg-emerald-600 text-white hover:bg-emerald-700">
                  <a href={waLink(it.phone, birthdayMessage(it.title.replace(/^Cumple\s+/, '').replace(/\s*\(.*\)$/, ''), agency))} target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="mr-1 h-3.5 w-3.5" /> Felicitar
                  </a>
                </Button>
              )}
              {it.href && (
                <Button asChild size="icon" variant="ghost" className="h-8 w-8">
                  <Link href={it.href} aria-label="Abrir">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
