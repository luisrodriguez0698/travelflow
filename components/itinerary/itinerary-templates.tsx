'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, LayoutTemplate, Loader2, MapPin, Save, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { dayRanges, isItineraryEmpty, rangeLabel, sanitizeItinerary, totalDays, type Itinerary } from '@/lib/itinerary';
import type { PackageTemplateSummary } from '@/lib/package-template';

// Itinerarios guardados: viven en Plantillas (con o sin servicios). Desde cualquier
// editor de itinerario se puede tomar uno guardado o guardar el actual para reutilizarlo.

type WithItinerary = PackageTemplateSummary & { it: Itinerary };

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Elegir un itinerario guardado en Plantillas: solo se copia el itinerario (no servicios ni precio). */
export function UseItineraryTemplateDialog({
  open,
  onOpenChange,
  hasCurrent,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hasCurrent: boolean;
  onApply: (it: Itinerary) => void;
}) {
  const [list, setList] = useState<WithItinerary[] | null>(null);
  const [search, setSearch] = useState('');
  const [dest, setDest] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setDest(null);
    setSelectedId(null);
    let alive = true;
    fetch('/api/templates')
      .then((r) => (r.ok ? (r.json() as Promise<PackageTemplateSummary[]>) : Promise.reject()))
      .then((rows) => {
        if (!alive) return;
        setList(rows.map((t) => ({ ...t, it: sanitizeItinerary(t.itinerary) })).filter((t): t is WithItinerary => !!t.it && !isItineraryEmpty(t.it)));
      })
      .catch(() => alive && (setList([]), toast.error('No se pudieron cargar las plantillas')));
    return () => {
      alive = false;
    };
  }, [open]);

  const destinations = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of list ?? []) for (const d of t.destinations ?? []) map.set(d.id, d.name);
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [list]);

  const visible = useMemo(() => {
    const q = norm(search.trim());
    return (list ?? []).filter((t) => {
      if (dest && !(t.destinations ?? []).some((d) => d.id === dest)) return false;
      if (!q) return true;
      const haystack = norm([t.name, t.description, t.it.title, ...(t.destinations ?? []).map((d) => d.name), ...t.it.days.map((d) => d.title)].join(' '));
      return haystack.includes(q);
    });
  }, [list, search, dest]);

  const selected = visible.find((t) => t.id === selectedId) ?? null;

  const apply = () => {
    if (!selected) return;
    if (hasCurrent && !window.confirm('Se reemplazará el itinerario actual. ¿Continuar?')) return;
    // Copia independiente: lo que se edite aqui no cambia la plantilla
    onApply(sanitizeItinerary(JSON.parse(JSON.stringify(selected.it))) ?? selected.it);
    onOpenChange(false);
    toast.success('Itinerario cargado', { description: 'Ajústalo a este viaje si hace falta.' });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-blue-500 text-white">
              <LayoutTemplate className="h-4 w-4" />
            </span>
            Usar un itinerario guardado
          </DialogTitle>
          <DialogDescription>Tus plantillas con itinerario. Solo se copia el itinerario: los servicios y el precio no cambian.</DialogDescription>
        </DialogHeader>

        {list === null ? (
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-8 text-center">
            <LayoutTemplate className="h-8 w-8 text-muted-foreground/60" />
            <p className="font-medium">Aún no tienes itinerarios guardados</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Arma o pega un itinerario y usa <b>Guardar como plantilla</b>. La próxima vez lo eliges aquí en un clic.
            </p>
          </div>
        ) : (
          <>
            {/* Buscador y destinos */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre, destino o día…" className="h-10 pl-10" />
              </div>
              {destinations.length > 0 && (
                <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <Chip active={!dest} onClick={() => setDest(null)}>
                    Todos
                  </Chip>
                  {destinations.map((d) => (
                    <Chip key={d.id} active={dest === d.id} onClick={() => setDest(dest === d.id ? null : d.id)}>
                      <MapPin className="h-3 w-3" /> {d.name}
                    </Chip>
                  ))}
                </div>
              )}
            </div>

            <div className="grid gap-3 md:grid-cols-[minmax(0,300px)_1fr]">
              {/* Lista (en celular se oculta al ver la vista previa) */}
              <ul className={cn('max-h-[50vh] space-y-1.5 overflow-y-auto pr-1 md:h-[420px] md:max-h-none', selected && 'hidden md:block')}>
                {visible.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">Sin resultados</li>}
                {visible.map((t) => {
                  const days = totalDays(t.it);
                  return (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(t.id)}
                        className={cn(
                          'w-full rounded-xl border p-3 text-left transition-colors',
                          selectedId === t.id ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'bg-card hover:bg-muted/50',
                        )}
                      >
                        <p className="truncate text-sm font-semibold">{t.name}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                          <span className="rounded-full bg-blue-500/10 px-1.5 py-0.5 font-medium text-blue-700 dark:text-blue-300">
                            {days} {days === 1 ? 'día' : 'días'}
                          </span>
                          {t.items.length === 0 && (
                            <span className="rounded-full bg-violet-500/10 px-1.5 py-0.5 font-medium text-violet-700 dark:text-violet-300">
                              Solo itinerario
                            </span>
                          )}
                          {t.destinations?.slice(0, 2).map((d) => (
                            <span key={d.id} className="inline-flex items-center gap-0.5">
                              <MapPin className="h-3 w-3" />
                              {d.name}
                            </span>
                          ))}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {/* Vista previa */}
              <div className={cn('max-h-[55vh] overflow-y-auto rounded-xl border bg-muted/30 p-3 md:h-[420px] md:max-h-none', !selected && 'hidden md:block')}>
                {!selected ? (
                  <div className="flex h-full flex-col items-center justify-center text-center text-sm text-muted-foreground">
                    <LayoutTemplate className="mb-2 h-8 w-8 opacity-40" />
                    Elige uno para ver sus días.
                  </div>
                ) : (
                  <Preview t={selected} onBack={() => setSelectedId(null)} />
                )}
              </div>
            </div>
          </>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Link
            href="/templates"
            className="text-center text-xs text-muted-foreground underline-offset-2 hover:underline sm:text-left"
            onClick={() => onOpenChange(false)}
          >
            Administrar plantillas
          </Link>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="button" variant="gradient" onClick={apply} disabled={!selected}>
              <Check className="mr-2 h-4 w-4" />
              Usar este itinerario
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
        active ? 'border-transparent bg-foreground text-background' : 'bg-card text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

function Preview({ t, onBack }: { t: WithItinerary; onBack: () => void }) {
  const ranges = dayRanges(t.it.days);
  return (
    <div className="space-y-3">
      <button type="button" onClick={onBack} className="flex items-center gap-1 text-xs font-medium text-muted-foreground md:hidden">
        <ArrowLeft className="h-3.5 w-3.5" /> Ver la lista
      </button>
      <div>
        <p className="font-bold">{t.it.title || t.name}</p>
        {t.description && <p className="text-xs text-muted-foreground">{t.description}</p>}
      </div>
      <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
        <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-blue-700 dark:text-blue-300">{totalDays(t.it)} días</span>
        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">{t.it.includes.length} incluye</span>
        <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-rose-700 dark:text-rose-300">{t.it.excludes.length} no incluye</span>
        {t.it.policies && <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-violet-700 dark:text-violet-300">Políticas</span>}
      </div>
      <ol className="space-y-2">
        {t.it.days.map((d, i) => (
          <li key={i} className="rounded-lg bg-background p-2.5 shadow-sm">
            <p className="text-sm font-semibold">
              <span className="mr-1.5 rounded-md bg-gradient-to-br from-blue-600 to-cyan-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {rangeLabel(ranges[i]).toUpperCase()}
              </span>
              {d.title || 'Sin título'}
            </p>
            {d.description && <p className="mt-1 line-clamp-3 whitespace-pre-line text-xs text-muted-foreground">{d.description}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Guardar el itinerario actual como plantilla ("solo itinerario") para reutilizarlo. */
export function SaveItineraryTemplateDialog({
  open,
  onOpenChange,
  itinerary,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itinerary: Itinerary | null;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(itinerary?.title?.trim() ?? '');
    setDescription('');
  }, [open, itinerary?.title]);

  const save = async () => {
    if (!itinerary || isItineraryEmpty(itinerary)) return;
    if (!name.trim()) {
      toast.error('Ponle un nombre para encontrarlo después');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), description: description.trim() || null, totalPrice: 0, notes: null, items: [], itinerary }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast.success('Itinerario guardado en Plantillas', { description: 'Úsalo en otra venta o cotización con «Usar plantilla».' });
      onOpenChange(false);
    } catch (error) {
      toast.error((error as Error).message || 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Save className="h-5 w-5 text-violet-500" />
            Guardar itinerario como plantilla
          </DialogTitle>
          <DialogDescription>
            Queda en <b>Plantillas</b> como «Solo itinerario» ({totalDays(itinerary)} días). No guarda servicios ni precios de esta venta.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="it-tpl-name">Nombre</Label>
            <Input id="it-tpl-name" value={name} onChange={(e) => setName(e.target.value.slice(0, 120))} placeholder="Ej.: Brasil Esencial 8 días" autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="it-tpl-desc">Descripción (opcional)</Label>
            <Input
              id="it-tpl-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value.slice(0, 300))}
              placeholder="Ej.: Río, Iguazú y Buenos Aires"
            />
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" variant="gradient" onClick={() => void save()} disabled={saving || !name.trim()}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Guardar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
