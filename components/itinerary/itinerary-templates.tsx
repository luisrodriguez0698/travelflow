'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, Check, Copy, Library, Loader2, MapPin, MoreHorizontal, Pencil, Plus, Save, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectField, type SelectOption } from '@/components/ui/select-field';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { dayRanges, emptyItinerary, isItineraryEmpty, rangeLabel, sanitizeItinerary, totalDays, type Itinerary } from '@/lib/itinerary';
import type { ItineraryTemplateSummary as Saved } from '@/lib/itinerary-template';
import { ItineraryEditor } from './itinerary-editor';

// Biblioteca de itinerarios de la agencia, toda en un mismo lugar: ver, buscar, crear,
// editar, duplicar, eliminar y usar. Separada de las plantillas de paquete (que llevan
// servicios y precio). Se abre desde cualquier editor de itinerario.

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Copia independiente: editar en la venta no toca la biblioteca (ni al reves). */
const clone = (it: Itinerary): Itinerary => sanitizeItinerary(JSON.parse(JSON.stringify(it))) ?? emptyItinerary();
const withFirstDay = (it?: Itinerary | null): Itinerary =>
  it && !isItineraryEmpty(it) ? clone(it) : { ...emptyItinerary(), days: [{ title: '', description: '' }] };
const daysLabel = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;
const blankForm = () => ({ name: '', description: '', destinationId: '', itinerary: withFirstDay() });

// Se conservan entre aperturas: el dialogo abre al instante y se actualiza en segundo plano
let listCache: Saved[] | null = null;
let destCache: SelectOption[] | null = null;

interface Form {
  name: string;
  description: string;
  destinationId: string;
  itinerary: Itinerary;
}
type View = { mode: 'browse' } | { mode: 'edit'; id: string | null };
type Confirm = { kind: 'delete'; t: Saved } | { kind: 'replace'; t: Saved } | { kind: 'discard'; then: () => void } | null;

export function ItineraryLibraryDialog({
  open,
  onOpenChange,
  onApply,
  hasCurrent = false,
  saveDraft,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Con esto aparece «Usar este itinerario». */
  onApply?: (it: Itinerary) => void;
  /** Ya hay un itinerario: se pide confirmar antes de reemplazarlo. */
  hasCurrent?: boolean;
  /** Abre directo en «Nuevo itinerario» con esto ya lleno (Guardar en la biblioteca). */
  saveDraft?: Itinerary | null;
}) {
  const [list, setList] = useState<Saved[] | null>(listCache);
  const [search, setSearch] = useState('');
  const [dest, setDest] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<View>({ mode: 'browse' });
  const [form, setForm] = useState<Form | null>(null);
  const initialForm = useRef('');
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [destOptions, setDestOptions] = useState<SelectOption[] | null>(destCache);

  const updateList = (fn: (prev: Saved[]) => Saved[]) =>
    setList((prev) => {
      const next = fn(prev ?? []);
      listCache = next;
      return next;
    });

  const startEdit = (id: string | null, f: Form) => {
    setForm(f);
    initialForm.current = JSON.stringify(f);
    setView({ mode: 'edit', id });
    if (!destCache)
      fetch('/api/destinations')
        .then((r) => (r.ok ? r.json() : []))
        .then((rows: { id: string; name: string }[]) => {
          destCache = (Array.isArray(rows) ? rows : []).map((d) => ({ value: d.id, label: d.name }));
          setDestOptions(destCache);
        })
        .catch(() => setDestOptions([]));
  };

  // Al abrir: refresca la lista y, si viene un borrador, entra directo a guardarlo
  useEffect(() => {
    if (!open) return;
    setSearch('');
    setDest('');
    setConfirm(null);
    if (saveDraft && !isItineraryEmpty(saveDraft)) {
      startEdit(null, { name: saveDraft.title?.trim() ?? '', description: '', destinationId: '', itinerary: clone(saveDraft) });
    } else {
      setView({ mode: 'browse' });
      setForm(null);
    }
    let alive = true;
    fetch('/api/itinerary-templates')
      .then((r) => (r.ok ? (r.json() as Promise<Saved[]>) : Promise.reject()))
      .then((rows) => alive && updateList(() => rows))
      .catch(() => {
        if (!alive) return;
        if (!listCache) setList([]);
        toast.error('No se pudieron cargar los itinerarios');
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const dirty = view.mode === 'edit' && !!form && JSON.stringify(form) !== initialForm.current;
  const guard = (then: () => void) => (dirty ? setConfirm({ kind: 'discard', then }) : then());
  const requestClose = (o: boolean) => {
    if (o) return onOpenChange(true);
    if (saving) return;
    guard(() => onOpenChange(false));
  };
  const backToBrowse = () =>
    guard(() => {
      // Abierto solo para guardar: cancelar cierra
      if (saveDraft && view.mode === 'edit' && view.id === null) return onOpenChange(false);
      setView({ mode: 'browse' });
      setForm(null);
    });

  const destFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of list ?? []) if (t.destination) map.set(t.destination.id, t.destination.name);
    return [
      { value: '', label: 'Todos los destinos' },
      ...[...map].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'es')),
    ];
  }, [list]);

  const visible = useMemo(() => {
    const q = norm(search.trim());
    return (list ?? []).filter((t) => {
      if (dest && t.destinationId !== dest) return false;
      if (!q) return true;
      return norm([t.name, t.description, t.destination?.name, t.itinerary.title, ...t.itinerary.days.map((d) => d.title)].join(' ')).includes(q);
    });
  }, [list, search, dest]);

  const selected = visible.find((t) => t.id === selectedId) ?? null;

  const apply = (t: Saved, confirmed = false) => {
    if (!onApply) return;
    if (hasCurrent && !confirmed) return setConfirm({ kind: 'replace', t });
    onApply(clone(t.itinerary));
    onOpenChange(false);
    toast.success('Itinerario cargado', { description: 'Ajústalo a este viaje si hace falta.' });
  };

  const save = async () => {
    if (!form || view.mode !== 'edit') return;
    if (!form.name.trim()) return toast.error('Ponle un nombre para encontrarlo después');
    if (isItineraryEmpty(form.itinerary)) return toast.error('Agrega al menos un día');
    setSaving(true);
    try {
      const res = await fetch(view.id ? `/api/itinerary-templates/${view.id}` : '/api/itinerary-templates', {
        method: view.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          description: form.description.trim() || null,
          destinationId: form.destinationId || null,
          itinerary: form.itinerary,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      const row = data as Saved;
      updateList((prev) => [row, ...prev.filter((t) => t.id !== row.id)]);
      toast.success(view.id ? 'Itinerario actualizado' : 'Itinerario guardado', {
        description: view.id ? undefined : 'Ya está en tu biblioteca de itinerarios.',
      });
      // Al terminar se ve como quedo
      setSearch('');
      setDest('');
      setSelectedId(row.id);
      setForm(null);
      setView({ mode: 'browse' });
    } catch (error) {
      toast.error((error as Error).message || 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  const duplicate = async (t: Saved) => {
    try {
      const res = await fetch('/api/itinerary-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `${t.name} (copia)`.slice(0, 120), description: t.description, destinationId: t.destinationId, itinerary: t.itinerary }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      updateList((prev) => [data as Saved, ...prev]);
      setSelectedId((data as Saved).id);
      toast.success('Itinerario duplicado');
    } catch (error) {
      toast.error((error as Error).message || 'No se pudo duplicar');
    }
  };

  const remove = async (t: Saved) => {
    const before = list ?? [];
    // Optimista: desaparece al instante y vuelve si falla
    updateList((prev) => prev.filter((x) => x.id !== t.id));
    if (selectedId === t.id) setSelectedId(null);
    try {
      const res = await fetch(`/api/itinerary-templates/${t.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error);
      toast.success('Itinerario eliminado');
    } catch (error) {
      updateList(() => before);
      toast.error((error as Error).message || 'No se pudo eliminar');
    }
  };

  const editing = view.mode === 'edit' && form;

  return (
    <>
      <Dialog open={open} onOpenChange={requestClose}>
        <DialogContent className="sm:max-w-5xl md:flex md:max-h-[88vh] md:flex-col md:gap-0 md:overflow-hidden md:p-0">
          {editing ? (
            <>
              <DialogHeader className="md:px-6 md:pb-4 md:pr-12 md:pt-6">
                <DialogTitle className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={backToBrowse}
                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-muted text-muted-foreground transition-colors hover:text-foreground"
                    aria-label="Volver"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  {view.id ? 'Editar itinerario' : 'Nuevo itinerario'}
                </DialogTitle>
                <DialogDescription>
                  Queda en la biblioteca de tu agencia. Lo que cambies aquí no modifica las ventas ni cotizaciones que ya lo usaron.
                </DialogDescription>
              </DialogHeader>

              <div className="mt-4 space-y-5 md:mt-0 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain md:px-6 md:pb-8 md:pt-1">
                <div className="grid gap-3 rounded-2xl border bg-muted/20 p-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="itl-name">
                      Nombre <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="itl-name"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value.slice(0, 120) })}
                      placeholder="Ej.: Brasil Esencial 8 días"
                      autoFocus={!form.name}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Destino</Label>
                    <SelectField
                      value={form.destinationId}
                      onChange={(v) => setForm({ ...form, destinationId: v })}
                      options={[{ value: '', label: 'Sin destino' }, ...(destOptions ?? [])]}
                      placeholder={destOptions ? 'Elige un destino' : 'Cargando…'}
                      searchable
                      searchPlaceholder="Buscar destino…"
                      disabled={!destOptions}
                      aria-label="Destino"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="itl-desc">Descripción (opcional)</Label>
                    <Input
                      id="itl-desc"
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value.slice(0, 300) })}
                      placeholder="Ej.: Río, Iguazú y Buenos Aires con traslados"
                    />
                  </div>
                </div>
                <ItineraryEditor
                  value={form.itinerary}
                  onChange={(it) => setForm({ ...form, itinerary: it ?? withFirstDay() })}
                  compact
                  withTemplates={false}
                />
              </div>

              <div className="sticky bottom-0 -mx-4 -mb-6 mt-6 flex flex-col-reverse gap-2 border-t bg-card/95 px-4 pb-6 pt-3 backdrop-blur sm:flex-row sm:items-center sm:justify-end md:static md:m-0 md:rounded-b-lg md:bg-card md:px-6 md:py-4">
                <span className="hidden text-xs text-muted-foreground sm:mr-auto sm:block">{daysLabel(totalDays(form.itinerary))}</span>
                <Button type="button" variant="outline" onClick={backToBrowse} disabled={saving}>
                  Cancelar
                </Button>
                <Button type="button" variant="gradient" onClick={() => void save()} disabled={saving || !form.name.trim() || isItineraryEmpty(form.itinerary)}>
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  {view.id ? 'Guardar cambios' : 'Guardar itinerario'}
                </Button>
              </div>
            </>
          ) : (
            <>
              <DialogHeader className="md:px-6 md:pb-4 md:pr-12 md:pt-6">
                <DialogTitle className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-blue-500 text-white">
                    <Library className="h-4 w-4" />
                  </span>
                  Itinerarios guardados
                </DialogTitle>
                <DialogDescription>
                  La biblioteca de tu agencia.{' '}
                  {onApply ? 'Al usar uno solo se copia el itinerario: los servicios y el precio no cambian.' : 'Úsalos en cualquier venta o cotización.'}
                </DialogDescription>
              </DialogHeader>

              <div className="mt-4 space-y-3 md:mt-0 md:flex md:min-h-0 md:flex-1 md:flex-col md:px-6 md:pb-6">
                {/* Buscador, destino y nuevo */}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre, destino o día…" className="h-10 pl-10" />
                  </div>
                  <div className="flex gap-2">
                    {destFilterOptions.length > 2 && (
                      <SelectField
                        value={dest}
                        onChange={setDest}
                        options={destFilterOptions}
                        className="h-10 flex-1 sm:w-48"
                        aria-label="Filtrar por destino"
                      />
                    )}
                    <Button type="button" variant="gradient" className="h-10 shrink-0" onClick={() => startEdit(null, blankForm())}>
                      <Plus className="mr-1.5 h-4 w-4" />
                      Nuevo
                    </Button>
                  </div>
                </div>

                {list === null ? (
                  <div className="flex h-72 items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  </div>
                ) : list.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed bg-gradient-to-br from-violet-500/[0.05] via-transparent to-blue-500/[0.06] p-10 text-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 to-blue-500 text-white shadow-lg shadow-violet-500/25">
                      <Library className="h-6 w-6" />
                    </span>
                    <p className="mt-1 font-semibold">Tu biblioteca de itinerarios está vacía</p>
                    <p className="max-w-sm text-sm text-muted-foreground">
                      Guarda aquí los itinerarios que vendes seguido y úsalos en cualquier venta o cotización en un clic.
                    </p>
                    <Button type="button" variant="outline" className="mt-2" onClick={() => startEdit(null, blankForm())}>
                      <Plus className="mr-1.5 h-4 w-4" />
                      Crear el primero
                    </Button>
                  </div>
                ) : (
                  <div className="grid gap-3 md:min-h-0 md:flex-1 md:grid-cols-[minmax(0,320px)_1fr]">
                    {/* Lista (en celular se oculta al ver uno) */}
                    <ul className={cn('space-y-1.5 md:h-[min(460px,60vh)] md:overflow-y-auto md:pr-1', selected && 'hidden md:block')}>
                      {visible.length === 0 && (
                        <li className="flex flex-col items-center gap-2 p-8 text-center text-sm text-muted-foreground">
                          <Search className="h-6 w-6 opacity-40" />
                          Sin resultados
                        </li>
                      )}
                      {visible.map((t) => (
                        <li key={t.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedId(t.id)}
                            className={cn(
                              'w-full rounded-xl border p-3 text-left transition-all',
                              selectedId === t.id
                                ? 'border-primary/60 bg-primary/5 ring-1 ring-primary/60'
                                : 'bg-card hover:border-foreground/20 hover:bg-muted/40',
                            )}
                          >
                            <p className="truncate text-sm font-semibold">{t.name}</p>
                            {t.description && <p className="truncate text-xs text-muted-foreground">{t.description}</p>}
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="rounded-full bg-blue-500/10 px-1.5 py-0.5 font-medium text-blue-700 dark:text-blue-300">
                                {daysLabel(totalDays(t.itinerary))}
                              </span>
                              {t.destination && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-500/10 px-1.5 py-0.5 font-medium text-sky-700 dark:text-sky-300">
                                  <MapPin className="h-3 w-3" />
                                  {t.destination.name}
                                </span>
                              )}
                              <span className="ml-auto text-muted-foreground">
                                {formatDistanceToNow(new Date(t.updatedAt), { locale: es, addSuffix: true })}
                              </span>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>

                    {/* Vista previa */}
                    <div className={cn('rounded-2xl border bg-muted/20 md:h-[min(460px,60vh)] md:overflow-y-auto', !selected && 'hidden md:block')}>
                      {!selected ? (
                        <div className="flex h-full flex-col items-center justify-center p-8 text-center text-sm text-muted-foreground">
                          <Library className="mb-2 h-8 w-8 opacity-40" />
                          Elige un itinerario para verlo.
                        </div>
                      ) : (
                        <Preview
                          t={selected}
                          onBack={() => setSelectedId(null)}
                          onUse={onApply ? () => apply(selected) : undefined}
                          onEdit={() =>
                            startEdit(selected.id, {
                              name: selected.name,
                              description: selected.description ?? '',
                              destinationId: selected.destinationId ?? '',
                              itinerary: clone(selected.itinerary),
                            })
                          }
                          onDuplicate={() => void duplicate(selected)}
                          onDelete={() => setConfirm({ kind: 'delete', t: selected })}
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.kind === 'delete' ? 'Eliminar itinerario' : confirm?.kind === 'replace' ? 'Reemplazar el itinerario actual' : 'Descartar cambios'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === 'delete' ? (
                <>
                  ¿Eliminar <b>{confirm.t.name}</b> de la biblioteca? Las ventas y cotizaciones que ya lo usaron no cambian.
                </>
              ) : confirm?.kind === 'replace' ? (
                <>
                  Se cambiará el itinerario que tienes ahora por <b>{confirm.t.name}</b>. Los servicios y el precio se quedan igual.
                </>
              ) : (
                'Tienes cambios sin guardar. Si sales ahora se pierden.'
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{confirm?.kind === 'discard' ? 'Seguir editando' : 'Cancelar'}</AlertDialogCancel>
            <AlertDialogAction
              className={cn(confirm?.kind !== 'replace' && 'bg-destructive text-destructive-foreground hover:bg-destructive/90')}
              onClick={() => {
                const c = confirm;
                setConfirm(null);
                if (!c) return;
                if (c.kind === 'delete') void remove(c.t);
                else if (c.kind === 'replace') apply(c.t, true);
                else c.then();
              }}
            >
              {confirm?.kind === 'delete' ? 'Eliminar' : confirm?.kind === 'replace' ? 'Reemplazar' : 'Descartar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function Preview({
  t,
  onBack,
  onUse,
  onEdit,
  onDuplicate,
  onDelete,
}: {
  t: Saved;
  onBack: () => void;
  onUse?: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const it = t.itinerary;
  const ranges = dayRanges(it.days);
  return (
    <div>
      {/* Encabezado con acciones (fijo al hacer scroll) */}
      <div className="sticky top-0 z-10 space-y-3 border-b bg-card/95 p-4 backdrop-blur">
        <button type="button" onClick={onBack} className="flex items-center gap-1 text-xs font-medium text-muted-foreground md:hidden">
          <ArrowLeft className="h-3.5 w-3.5" /> Ver la lista
        </button>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold leading-tight">{t.name}</p>
            {t.description && <p className="mt-0.5 text-sm text-muted-foreground">{t.description}</p>}
          </div>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label="Más acciones">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem className="cursor-pointer" onSelect={onEdit}>
                <Pencil className="mr-2 h-4 w-4" /> Editar
              </DropdownMenuItem>
              <DropdownMenuItem className="cursor-pointer" onSelect={onDuplicate}>
                <Copy className="mr-2 h-4 w-4" /> Duplicar
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="cursor-pointer text-destructive focus:text-destructive" onSelect={onDelete}>
                <Trash2 className="mr-2 h-4 w-4" /> Eliminar
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
          <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-blue-700 dark:text-blue-300">{daysLabel(totalDays(it))}</span>
          {t.destination && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-500/15 px-2 py-0.5 text-sky-700 dark:text-sky-300">
              <MapPin className="h-3 w-3" /> {t.destination.name}
            </span>
          )}
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">{it.includes.length} incluye</span>
          <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-rose-700 dark:text-rose-300">{it.excludes.length} no incluye</span>
          {it.policies && <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-violet-700 dark:text-violet-300">Políticas</span>}
        </div>
        <div className="flex gap-2">
          {onUse && (
            <Button type="button" variant="gradient" className="flex-1 sm:flex-none" onClick={onUse}>
              <Check className="mr-2 h-4 w-4" />
              Usar este itinerario
            </Button>
          )}
          <Button type="button" variant="outline" className={cn(!onUse && 'flex-1 sm:flex-none')} onClick={onEdit}>
            <Pencil className="mr-2 h-4 w-4" />
            Editar
          </Button>
        </div>
      </div>

      <div className="space-y-4 p-4">
        {it.title && it.title !== t.name && <p className="text-sm font-semibold text-muted-foreground">{it.title}</p>}
        <ol className="relative space-y-2 border-l-2 border-blue-500/20 pl-4">
          {it.days.map((d, i) => (
            <li key={i} className="relative">
              <span className="absolute -left-[23px] top-3 h-3 w-3 rounded-full border-2 border-background bg-gradient-to-br from-blue-600 to-cyan-500" />
              <div className="rounded-xl bg-background p-3 shadow-sm">
                <p className="text-[10px] font-bold uppercase tracking-wide text-blue-600 dark:text-blue-400">{rangeLabel(ranges[i])}</p>
                <p className="text-sm font-semibold">{d.title || 'Sin título'}</p>
                {d.description && <p className="mt-1 line-clamp-4 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">{d.description}</p>}
                {d.note && <p className="mt-1 line-clamp-2 text-xs text-amber-700 dark:text-amber-300">⚠ {d.note}</p>}
              </div>
            </li>
          ))}
        </ol>
        {(it.includes.length > 0 || it.excludes.length > 0) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {it.includes.length > 0 && (
              <div className="rounded-xl bg-background p-3 shadow-sm">
                <p className="mb-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">Incluye</p>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {it.includes.map((x, i) => (
                    <li key={i} className="flex gap-1.5">
                      <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-500" />
                      {x}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {it.excludes.length > 0 && (
              <div className="rounded-xl bg-background p-3 shadow-sm">
                <p className="mb-1.5 text-xs font-bold text-rose-700 dark:text-rose-300">No incluye</p>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {it.excludes.map((x, i) => (
                    <li key={i}>• {x}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {t.creatorName && <p className="text-[11px] text-muted-foreground">Creado por {t.creatorName}</p>}
      </div>
    </div>
  );
}
