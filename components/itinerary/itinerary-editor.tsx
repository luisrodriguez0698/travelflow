'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Library,
  ListChecks,
  MapPinned,
  Plus,
  Save,
  ScrollText,
  Sparkles,
  Trash2,
  WandSparkles,
  X,
} from 'lucide-react';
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ItineraryLibraryDialog } from './itinerary-templates';
import { ServiceAgendaList } from './service-agenda-list';
import { buildItineraryFromServices, eventsForRange, serviceAgenda, type AgendaEvent, type AgendaItem } from '@/lib/service-agenda';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  dayDate,
  dayRanges,
  daySpan,
  emptyItinerary,
  isItineraryEmpty,
  LIMITS,
  parseItineraryText,
  rangeLabel,
  rangeNumber,
  totalDays,
  type DayRange,
  type Itinerary,
  type ItineraryDay,
} from '@/lib/itinerary';

// Editor del itinerario (venta nueva, editar venta, pestaña Itinerario y plantillas).
// Tres apartados: Dia por dia · Incluye / No incluye · Politicas. "Pegar itinerario"
// convierte el texto de un PDF, Word o WhatsApp en dias, listo para revisar.

type Section = 'days' | 'lists' | 'policies';

interface ConfirmRequest {
  title: string;
  description: string;
  action: string;
  /** Rojo para borrar; normal para reemplazar. */
  destructive?: boolean;
  onConfirm: () => void;
}

/** Confirmacion con el dialogo de la app (nunca la del navegador). */
function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  return (
    <AlertDialog open={!!request} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{request?.title}</AlertDialogTitle>
          <AlertDialogDescription>{request?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className={cn(request?.destructive && 'bg-destructive text-destructive-foreground hover:bg-destructive/90')}
            onClick={() => {
              const r = request;
              onClose();
              r?.onConfirm();
            }}
          >
            {request?.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Textarea que crece con el texto (sin barra de scroll interna). */
function AutoTextarea({ className, value, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    // Si cambia el ancho (girar el celular, abrir el dialogo) el texto se reacomoda
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        fit();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [value]);
  return (
    <textarea
      ref={ref}
      value={value}
      rows={2}
      className={cn(
        'w-full resize-none rounded-xl border border-input bg-background px-3 py-2 text-sm leading-relaxed ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
      {...props}
    />
  );
}

export function ItineraryEditor({
  value,
  onChange,
  departureDate,
  hasAgencyPolicies,
  compact = false,
  withTemplates = true,
  services,
  returnDate,
  destination,
}: {
  value: Itinerary | null;
  onChange: (next: Itinerary | null) => void;
  departureDate?: string | Date | null;
  /** Servicios con fechas: muestran la agenda de cada dia y permiten "Armar desde los servicios". */
  services?: AgendaItem[];
  returnDate?: string | Date | null;
  destination?: string | null;
  /** La agencia ya tiene politicas generales (Configuración): el campo puede ir vacio. */
  hasAgencyPolicies?: boolean;
  /** Sin la tarjeta de estado vacio grande (p. ej. dentro de un dialogo). */
  compact?: boolean;
  /** Botones de la biblioteca de itinerarios guardados (no dentro de la propia biblioteca). */
  withTemplates?: boolean;
}) {
  const it = value ?? emptyItinerary();
  const ranges = dayRanges(it.days);
  const [section, setSection] = useState<Section>('days');
  const [pasteOpen, setPasteOpen] = useState(false);
  // Biblioteca de itinerarios: para elegir uno, o para guardar el actual (saveDraft)
  const [library, setLibrary] = useState<{ open: boolean; save: boolean }>({ open: false, save: false });
  const openLibrary = (save = false) => setLibrary({ open: true, save });
  const libraryDialog = withTemplates && (
    <ItineraryLibraryDialog
      open={library.open}
      onOpenChange={(open) => setLibrary((l) => ({ ...l, open }))}
      onApply={(next) => onChange(next)}
      hasCurrent={!isItineraryEmpty(value)}
      saveDraft={library.save ? value : null}
    />
  );
  const [focusDay, setFocusDay] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  // Agenda en vivo con las fechas de los servicios
  const agenda = useMemo(() => (services && departureDate ? serviceAgenda(services, departureDate) : []), [services, departureDate]);
  const build = useMemo(
    () =>
      services && departureDate && agenda.length > 0
        ? buildItineraryFromServices(value, { items: services, departure: departureDate, returnDate, destination })
        : null,
    [services, departureDate, returnDate, destination, agenda.length, value],
  );
  const pending = build ? build.added + build.filled : 0;
  const applyBuild = () => {
    if (!build || pending === 0) return;
    onChange(build.itinerary);
    setSection('days');
    const parts = [
      build.added ? `${build.added} día${build.added === 1 ? '' : 's'} nuevo${build.added === 1 ? '' : 's'}` : '',
      build.filled ? `${build.filled} vacío${build.filled === 1 ? '' : 's'} completado${build.filled === 1 ? '' : 's'}` : '',
    ]
      .filter(Boolean)
      .join(' y ');
    toast.success('Itinerario armado', { description: `${parts}. Lo que ya habías escrito no se tocó; revísalo y ajústalo.` });
  };

  const set = (patch: Partial<Itinerary>) => onChange({ ...it, ...patch });
  const setDay = (i: number, patch: Partial<ItineraryDay>) => set({ days: it.days.map((d, j) => (j === i ? { ...d, ...patch } : d)) });
  const addDay = () => {
    if (it.days.length >= LIMITS.days) return;
    set({ days: [...it.days, { title: '', description: '' }] });
    setFocusDay(it.days.length);
    setSection('days');
  };
  const moveDay = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= it.days.length) return;
    const days = [...it.days];
    [days[i], days[j]] = [days[j], days[i]];
    set({ days });
  };
  const duplicateDay = (i: number) => {
    if (it.days.length >= LIMITS.days) return;
    const days = [...it.days];
    days.splice(i + 1, 0, { ...it.days[i] });
    set({ days });
  };
  const removeDay = (i: number) => {
    const d = it.days[i];
    const remove = () => set({ days: it.days.filter((_, j) => j !== i) });
    if (!(d.title || d.description || d.note)) return remove();
    setConfirm({
      title: `Quitar el ${rangeLabel(ranges[i]).toLowerCase()}`,
      description: `Se borra «${d.title || 'sin título'}» con su texto y su nota. Los días siguientes se recorren. Los servicios no cambian.`,
      action: 'Quitar día',
      destructive: true,
      onConfirm: remove,
    });
  };

  const empty = isItineraryEmpty(value);

  if (empty && !compact) {
    return (
      <>
        <div className="relative overflow-hidden rounded-2xl border border-dashed border-blue-300/60 bg-gradient-to-br from-blue-500/[0.06] via-transparent to-cyan-500/[0.08] p-6 text-center dark:border-blue-500/30">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-lg shadow-blue-500/30">
            <MapPinned className="h-6 w-6" />
          </div>
          <p className="mt-3 font-semibold">Arma el itinerario del viaje</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Día por día, qué incluye y qué no. Sale en el PDF del itinerario y en el link de tu cliente.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {pending > 0 && (
              <Button type="button" variant="gradient" onClick={applyBuild}>
                <WandSparkles className="mr-2 h-4 w-4" />
                Armar desde los servicios
              </Button>
            )}
            <Button type="button" variant={pending > 0 ? 'outline' : 'gradient'} onClick={() => setPasteOpen(true)}>
              <ClipboardPaste className="mr-2 h-4 w-4" />
              Pegar itinerario
            </Button>
            {withTemplates && (
              <Button type="button" variant="outline" onClick={() => openLibrary()}>
                <Library className="mr-2 h-4 w-4" />
                Usar uno guardado
              </Button>
            )}
            <Button type="button" variant="outline" onClick={addDay}>
              <Plus className="mr-2 h-4 w-4" />
              Escribirlo día por día
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">¿Ya lo tienes en un PDF o Word? Cópialo y pégalo: lo acomodamos por días.</p>
        </div>
        <PasteItineraryDialog open={pasteOpen} onOpenChange={setPasteOpen} hasCurrent={false} onApply={(next) => onChange(next)} />
        {libraryDialog}
      </>
    );
  }

  const tabs: { id: Section; label: string; short?: string; icon: typeof MapPinned; count?: number }[] = [
    { id: 'days', label: 'Día por día', short: 'Días', icon: MapPinned, count: it.days.length },
    { id: 'lists', label: 'Incluye', icon: ListChecks, count: it.includes.length + it.excludes.length },
    { id: 'policies', label: 'Políticas', icon: ScrollText },
  ];

  return (
    <div className="space-y-4">
      {/* Nombre del paquete + acciones */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          value={it.title ?? ''}
          onChange={(e) => set({ title: e.target.value.slice(0, LIMITS.title) })}
          placeholder="Nombre del paquete (opcional). Ej.: Brasil Esencial"
          className="h-11 flex-1 rounded-xl text-base font-semibold"
          aria-label="Nombre del paquete"
        />
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="h-11 flex-1 rounded-xl sm:flex-none" onClick={() => setPasteOpen(true)}>
            <ClipboardPaste className="mr-2 h-4 w-4" />
            Pegar itinerario
          </Button>
          {/* Biblioteca de itinerarios guardados */}
          {withTemplates && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" className="h-11 flex-1 rounded-xl sm:flex-none">
                  <Library className="mr-2 h-4 w-4" />
                  Guardados
                  <ChevronDown className="ml-1.5 h-3.5 w-3.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem className="cursor-pointer" onSelect={() => openLibrary()}>
                  <Library className="mr-2 h-4 w-4" />
                  Usar un itinerario guardado
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer" disabled={empty} onSelect={() => openLibrary(true)}>
                  <Save className="mr-2 h-4 w-4" />
                  Guardar este itinerario
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            type="button"
            variant="ghost"
            className="h-11 rounded-xl text-muted-foreground hover:text-destructive"
            title="Vaciar itinerario"
            aria-label="Vaciar itinerario"
            onClick={() =>
              setConfirm({
                title: 'Vaciar itinerario',
                description: 'Se borran todos los días, lo que incluye y no incluye, y las políticas de este itinerario. Los servicios y el precio no cambian.',
                action: 'Vaciar',
                destructive: true,
                onConfirm: () => onChange(null),
              })
            }
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Apartados */}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSection(t.id)}
            className={cn(
              'flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-all sm:text-sm',
              section === t.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <t.icon className="hidden h-4 w-4 sm:block" />
            <span className="whitespace-nowrap sm:hidden">{t.short ?? t.label}</span>
            <span className="hidden whitespace-nowrap sm:inline">{t.label}</span>
            {!!t.count && (
              <span className={cn('rounded-full px-1.5 text-[10px] font-bold', section === t.id ? 'bg-primary text-primary-foreground' : 'bg-background')}>
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {section === 'days' && (
        <div className="space-y-3">
          {pending > 0 && (
            <div className="flex flex-col gap-2 rounded-2xl border border-sky-500/20 bg-sky-500/[0.06] p-3 sm:flex-row sm:items-center">
              <p className="flex-1 text-sm text-muted-foreground">
                <span className="font-semibold text-foreground">
                  {build!.added > 0 ? `Faltan ${build!.added} día${build!.added === 1 ? '' : 's'} hasta el regreso.` : 'Hay días vacíos.'}
                </span>{' '}
                Los armamos con las fechas de tus servicios sin tocar lo que ya escribiste.
              </p>
              <Button type="button" variant="outline" size="sm" className="shrink-0 rounded-xl" onClick={applyBuild}>
                <WandSparkles className="mr-2 h-4 w-4" />
                Armar desde los servicios
              </Button>
            </div>
          )}
          <ol className="relative space-y-3">
            {it.days.length > 1 && (
              <span
                aria-hidden
                className="absolute bottom-6 left-[19px] top-6 w-0.5 rounded-full bg-gradient-to-b from-blue-500/50 via-cyan-400/30 to-transparent"
              />
            )}
            {it.days.map((day, i) => (
              <DayCard
                key={i}
                index={i}
                total={it.days.length}
                range={ranges[i]}
                day={day}
                date={dayDate(departureDate ?? null, ranges[i].from - 1)}
                endDate={ranges[i].to > ranges[i].from ? dayDate(departureDate ?? null, ranges[i].to - 1) : null}
                agenda={eventsForRange(agenda, ranges[i].from, ranges[i].to)}
                autoFocus={focusDay === i}
                onChange={(patch) => setDay(i, patch)}
                onMove={(dir) => moveDay(i, dir)}
                onDuplicate={() => duplicateDay(i)}
                onRemove={() => removeDay(i)}
              />
            ))}
          </ol>
          <button
            type="button"
            onClick={addDay}
            disabled={it.days.length >= LIMITS.days}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border py-3 text-sm font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Agregar día {totalDays(it) + 1}
          </button>
        </div>
      )}

      {section === 'lists' && (
        <div className="grid gap-4 md:grid-cols-2">
          <ListEditor
            title="Incluye"
            tone="include"
            items={it.includes}
            onChange={(includes) => set({ includes })}
            placeholder="Ej.: Vuelo redondo con maleta documentada"
          />
          <ListEditor title="No incluye" tone="exclude" items={it.excludes} onChange={(excludes) => set({ excludes })} placeholder="Ej.: Seguro de viaje" />
        </div>
      )}

      {section === 'policies' && (
        <div className="space-y-2">
          <AutoTextarea
            value={it.policies ?? ''}
            onChange={(e) => set({ policies: e.target.value.slice(0, LIMITS.policies) })}
            placeholder={
              'POLÍTICAS DE RESERVACIÓN\nEl paquete debe estar liquidado 60 días antes de la salida.\n\nPOLÍTICAS AÉREAS\nPresentarse 4 horas antes en vuelo internacional.'
            }
            className="min-h-[180px] font-normal"
          />
          <p className="text-xs text-muted-foreground">
            Escribe los títulos en MAYÚSCULAS y se verán como secciones.{' '}
            {hasAgencyPolicies === undefined
              ? 'Pon aquí solo las condiciones de este paquete; las políticas generales de tu agencia se muestran aparte.'
              : hasAgencyPolicies
                ? 'Si lo dejas vacío, se usan las políticas generales de tu agencia (Configuración).'
                : 'Tip: en Configuración puedes guardar políticas generales para todas tus ventas.'}
          </p>
        </div>
      )}

      <PasteItineraryDialog open={pasteOpen} onOpenChange={setPasteOpen} hasCurrent={!empty} onApply={(next) => onChange(next)} />
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
      {libraryDialog}
    </div>
  );
}

function DayCard({
  index,
  total,
  range,
  day,
  date,
  endDate,
  agenda,
  autoFocus,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
}: {
  index: number;
  total: number;
  range: DayRange;
  day: ItineraryDay;
  date: Date | null;
  endDate: Date | null;
  agenda: AgendaEvent[];
  autoFocus: boolean;
  onChange: (patch: Partial<ItineraryDay>) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const [noteOpen, setNoteOpen] = useState(!!day.note);
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) titleRef.current?.focus();
  }, [autoFocus]);
  useEffect(() => {
    if (day.note) setNoteOpen(true);
  }, [day.note]);
  const last = index === total - 1 && total > 1;
  const multi = range.to > range.from;
  const span = daySpan(day);
  const iconBtn =
    'flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30';

  return (
    <li className="relative flex gap-3">
      <span
        className={cn(
          'relative z-10 mt-1 flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-2xl text-white shadow-md',
          last ? 'bg-gradient-to-br from-emerald-500 to-teal-500 shadow-emerald-500/30' : 'bg-gradient-to-br from-blue-600 to-cyan-500 shadow-blue-500/30',
        )}
      >
        <span className="text-[8px] font-semibold uppercase leading-none tracking-wider opacity-80">{multi ? 'Días' : 'Día'}</span>
        <span className={cn('font-extrabold leading-none', multi ? 'text-[11px]' : 'text-base')}>{rangeNumber(range)}</span>
      </span>
      <div className="group min-w-0 flex-1 rounded-2xl border bg-card p-3 shadow-sm transition-shadow focus-within:shadow-md focus-within:ring-1 focus-within:ring-primary/30 sm:p-4">
        <div>
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              {date && (
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {endDate
                    ? `${format(date, 'EEE d', { locale: es })} – ${format(endDate, "EEE d 'de' MMM", { locale: es })}`.replace(/\./g, '')
                    : format(date, "EEEE d 'de' MMM", { locale: es }).replace(/\./g, '')}
                </p>
              )}
              {/* Cuantos dias abarca: "Días 4 al 6 · Playa libre" */}
              <Select value={String(span)} onValueChange={(v) => onChange({ span: Number(v) > 1 ? Number(v) : undefined })}>
                <SelectTrigger
                  title="¿Cuántos días abarca?"
                  aria-label={`Cuántos días abarca el ${rangeLabel(range).toLowerCase()}`}
                  className={cn(
                    'h-7 w-auto gap-1.5 rounded-full px-2.5 py-0 text-xs font-semibold focus:ring-offset-0 [&>svg]:h-3.5 [&>svg]:w-3.5',
                    multi ? 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300' : 'bg-muted/70 text-muted-foreground hover:text-foreground',
                  )}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: Math.max(10, span) }, (_, k) => k + 1).map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n === 1 ? '1 día' : `${n} días`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <input
              ref={titleRef}
              value={day.title}
              onChange={(e) => onChange({ title: e.target.value.slice(0, LIMITS.dayTitle) })}
              placeholder={index === 0 ? 'Ej.: México – Río de Janeiro' : 'Título del día'}
              className="w-full bg-transparent text-base font-semibold outline-none placeholder:font-normal placeholder:text-muted-foreground/70"
              aria-label={`Título del ${rangeLabel(range).toLowerCase()}`}
            />
          </div>
        </div>
        <ServiceAgendaList events={agenda} firstDay={range.from} className="mt-2" />
        <AutoTextarea
          value={day.description}
          onChange={(e) => onChange({ description: e.target.value.slice(0, LIMITS.description) })}
          placeholder="¿Qué se hace este día? Traslados, tours, comidas, alojamiento…"
          className="mt-2 border-transparent bg-muted/40 focus-visible:bg-background"
        />
        {noteOpen ? (
          <div className="mt-2 rounded-xl border border-amber-300/50 bg-amber-50/70 p-2 dark:border-amber-500/30 dark:bg-amber-500/10">
            <div className="mb-1 flex items-center justify-between px-1">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" /> Nota importante
              </span>
              <button
                type="button"
                onClick={() => {
                  onChange({ note: '' });
                  setNoteOpen(false);
                }}
                className="rounded p-0.5 text-amber-700/70 hover:text-amber-900 dark:text-amber-300/70"
                aria-label="Quitar nota"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <AutoTextarea
              value={day.note ?? ''}
              onChange={(e) => onChange({ note: e.target.value.slice(0, LIMITS.note) })}
              placeholder="Ej.: Sujeto a condiciones climáticas."
              className="border-transparent bg-white/70 dark:bg-black/20"
            />
          </div>
        ) : null}
        <div className="mt-2 flex items-center gap-2">
          {!noteOpen && (
            <button
              type="button"
              onClick={() => setNoteOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-muted-foreground hover:bg-amber-500/10 hover:text-amber-700 dark:hover:text-amber-300"
            >
              <Plus className="h-3.5 w-3.5" /> Nota importante
            </button>
          )}
          <div className="ml-auto flex shrink-0 items-center opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
            <button type="button" className={iconBtn} onClick={() => onMove(-1)} disabled={index === 0} title="Subir" aria-label="Subir día">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button type="button" className={iconBtn} onClick={() => onMove(1)} disabled={index === total - 1} title="Bajar" aria-label="Bajar día">
              <ArrowDown className="h-4 w-4" />
            </button>
            <button type="button" className={cn(iconBtn, 'hidden sm:flex')} onClick={onDuplicate} title="Duplicar" aria-label="Duplicar día">
              <Copy className="h-4 w-4" />
            </button>
            <button type="button" className={cn(iconBtn, 'hover:text-destructive')} onClick={onRemove} title="Quitar" aria-label="Quitar día">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </li>
  );
}

function ListEditor({
  title,
  tone,
  items,
  onChange,
  placeholder,
}: {
  title: string;
  tone: 'include' | 'exclude';
  items: string[];
  onChange: (items: string[]) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState('');
  const include = tone === 'include';
  const Icon = include ? Check : X;

  const add = (text: string) => {
    // Pegar varias lineas = varios puntos
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*[•●▪·*\-–✓✔]\s*/, '').trim())
      .filter(Boolean);
    if (!lines.length) return;
    onChange([...items, ...lines.map((l) => l.slice(0, LIMITS.item))].slice(0, LIMITS.items));
    setDraft('');
  };

  return (
    <div className="rounded-2xl border bg-card p-4">
      <p
        className={cn(
          'flex items-center gap-2 text-sm font-bold uppercase tracking-wider',
          include ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400',
        )}
      >
        <span className={cn('flex h-6 w-6 items-center justify-center rounded-lg', include ? 'bg-emerald-500/15' : 'bg-rose-500/15')}>
          <Icon className="h-3.5 w-3.5" strokeWidth={3} />
        </span>
        {title}
        <span className="ml-auto text-xs font-medium normal-case tracking-normal text-muted-foreground">{items.length || ''}</span>
      </p>
      <ul className="mt-3 space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="group flex items-start gap-2 rounded-lg px-1 hover:bg-muted/50">
            <Icon className={cn('mt-2.5 h-4 w-4 shrink-0', include ? 'text-emerald-500' : 'text-rose-400')} strokeWidth={2.5} />
            {/* Crece con el texto: los puntos largos se leen completos */}
            <AutoTextarea
              rows={1}
              value={item}
              onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value.replace(/\s*\n+\s*/g, ' ').slice(0, LIMITS.item) : x)))}
              onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
              onBlur={(e) => !e.target.value.trim() && onChange(items.filter((_, j) => j !== i))}
              className="min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 py-2 focus-visible:ring-0 focus-visible:ring-offset-0"
              aria-label={`${title} ${i + 1}`}
            />
            <button
              type="button"
              onClick={() => onChange(items.filter((_, j) => j !== i))}
              className="mt-1.5 rounded p-1 text-muted-foreground opacity-100 hover:text-destructive sm:opacity-0 sm:group-hover:opacity-100"
              aria-label="Quitar"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(draft);
            }
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            if (text.includes('\n')) {
              e.preventDefault();
              add(text);
            }
          }}
          placeholder={placeholder}
          className="h-9 rounded-lg text-sm"
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-9 shrink-0"
          onClick={() => add(draft)}
          disabled={!draft.trim()}
          aria-label={`Agregar a ${title}`}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

/** "Pegar itinerario": texto libre -> dias, incluye, no incluye y politicas (con vista previa). */
export function PasteItineraryDialog({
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
  const [text, setText] = useState('');
  const [confirmReplace, setConfirmReplace] = useState(false);
  useEffect(() => {
    if (!open) setText('');
  }, [open]);
  const parsed = useMemo(() => (text.trim() ? parseItineraryText(text) : null), [text]);
  const it = parsed?.itinerary;
  const previewRanges = dayRanges(it?.days ?? []);

  const apply = () => {
    if (!it) return;
    if (hasCurrent) return setConfirmReplace(true);
    onApply(it);
    onOpenChange(false);
  };
  const replace: ConfirmRequest | null =
    confirmReplace && it
      ? {
          title: 'Reemplazar el itinerario actual',
          description: 'Se cambiará el itinerario que tienes ahora por el que pegaste. Los servicios y el precio se quedan igual.',
          action: 'Reemplazar',
          onConfirm: () => {
            onApply(it);
            onOpenChange(false);
          },
        }
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white">
              <Sparkles className="h-4 w-4" />
            </span>
            Pegar itinerario
          </DialogTitle>
          <DialogDescription>
            Pega el texto de tu PDF, Word o WhatsApp. Lo separamos en días, qué incluye, qué no y políticas. Revísalo antes de usarlo.
          </DialogDescription>
        </DialogHeader>

        <details className="group -mt-1 rounded-xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none font-medium text-foreground/80 marker:text-muted-foreground">¿Qué formatos entiende?</summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            <li>• Días: «Día 1», «DÍA 01.», «Primer día», «1er día», «D1»</li>
            <li>• Varios días juntos: «Días 2 al 4», «Día 2 y 3»</li>
            <li>• Por fecha: «Lunes 12 de marzo: …» o lista «1. 2. 3.»</li>
            <li>• Texto de WhatsApp con emojis y *negritas*</li>
            <li>• «Incluye» / «No incluye», en lista o en un renglón</li>
            <li>• Políticas, notas («Nota importante:», «*») y hoteles</li>
          </ul>
          <p className="mt-2">Si faltan días los agregamos como libres, y quitamos los precios: lo que paga tu cliente sale de la venta.</p>
        </details>

        <div className="grid gap-4 md:grid-cols-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoFocus
            placeholder={
              'DÍA 01. MÉXICO - RÍO DE JANEIRO\nCita en el aeropuerto…\n\nDÍA 02. RÍO DE JANEIRO\nLlegada…\n\nINCLUYE\n• Vuelo redondo…\n\nNO INCLUYE\n• Seguro de viaje…'
            }
            className="h-64 w-full resize-none rounded-xl border border-input bg-background p-3 font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-[420px]"
          />

          <div className="h-64 overflow-y-auto rounded-xl border bg-muted/30 p-3 md:h-[420px]">
            {!it ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-sm text-muted-foreground">
                <ClipboardPaste className="mb-2 h-8 w-8 opacity-40" />
                Aquí verás cómo queda.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-blue-700 dark:text-blue-300">{totalDays(it)} días</span>
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">{it.includes.length} incluye</span>
                  <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-rose-700 dark:text-rose-300">{it.excludes.length} no incluye</span>
                  {it.policies && <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-violet-700 dark:text-violet-300">Políticas</span>}
                </div>
                {parsed?.warnings.map((w) => (
                  <p key={w} className="flex gap-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="h-4 w-4 shrink-0" /> {w}
                  </p>
                ))}
                {it.title && <p className="font-bold">{it.title}</p>}
                <ol className="space-y-2">
                  {it.days.map((d, i) => (
                    <li key={i} className="rounded-lg bg-background p-2.5 shadow-sm">
                      <p className="text-sm font-semibold">
                        <span className="mr-1.5 rounded-md bg-gradient-to-br from-blue-600 to-cyan-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {rangeLabel(previewRanges[i]).toUpperCase()}
                        </span>
                        {d.title || 'Sin título'}
                      </p>
                      {d.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{d.description}</p>}
                      {d.note && <p className="mt-1 line-clamp-1 text-xs text-amber-700 dark:text-amber-300">⚠ {d.note}</p>}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" variant="gradient" onClick={apply} disabled={!it || isItineraryEmpty(it)}>
            <Check className="mr-2 h-4 w-4" />
            Usar este itinerario
          </Button>
        </div>
      </DialogContent>
      <ConfirmDialog request={replace} onClose={() => setConfirmReplace(false)} />
    </Dialog>
  );
}
