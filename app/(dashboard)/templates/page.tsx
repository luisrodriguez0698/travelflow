'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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
import { LayoutTemplate, Plus, Search, Pencil, Trash2, ShoppingCart, FileText, MapPin, CalendarDays, ArrowUpDown } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MultiSelectFilter } from '@/components/multi-select-filter';
import { sanitizeItinerary, totalDays } from '@/lib/itinerary';
import { cn } from '@/lib/utils';
import { toast } from '@/lib/toast';
import { PermissionGate } from '@/components/permission-gate';
import { TemplateItemsSummary, templateNetCost } from '@/components/template-actions';
import type { PackageTemplateSummary } from '@/lib/package-template';
import { CreatorHistoryButton } from '@/components/record-history';
import { RowsSkeleton } from '@/components/skeletons';
import { EmptyState } from '@/components/empty-state';

type Content = 'all' | 'itinerary' | 'itinerary-only' | 'flight' | 'tour';
type Sort = 'recent' | 'name' | 'price-asc' | 'price-desc';
const CONTENT: { value: Content; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'itinerary', label: 'Con itinerario' },
  { value: 'itinerary-only', label: 'Solo itinerario' },
  { value: 'flight', label: 'Con vuelo' },
  { value: 'tour', label: 'Con tours' },
];

const itineraryDays = (t: PackageTemplateSummary) => totalDays(sanitizeItinerary(t.itinerary));
/** Guardada desde un editor de itinerario: sin servicios ni precio. */
const isItineraryOnly = (t: PackageTemplateSummary) => t.items.length === 0 && itineraryDays(t) > 0;
const hasType = (t: PackageTemplateSummary, type: string) => t.items.some((i) => i.type === type);

const formatCurrency = (n: number) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<PackageTemplateSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PackageTemplateSummary | null>(null);
  const [destFilter, setDestFilter] = useState<string[]>([]);
  const [content, setContent] = useState<Content>('all');
  const [sort, setSort] = useState<Sort>('recent');

  // Destinos disponibles (de los hoteles de cada plantilla), con cuantas hay de cada uno
  const destOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string; count: number }>();
    for (const t of templates)
      for (const d of t.destinations ?? []) {
        const cur = map.get(d.id) ?? { id: d.id, label: d.name, count: 0 };
        cur.count++;
        map.set(d.id, cur);
      }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, 'es'));
  }, [templates]);

  // Filtros y orden en el momento (sin volver a cargar)
  const visible = useMemo(() => {
    const list = templates.filter((t) => {
      if (destFilter.length && !(t.destinations ?? []).some((d) => destFilter.includes(d.id))) return false;
      if (content === 'itinerary') return itineraryDays(t) > 0;
      if (content === 'itinerary-only') return isItineraryOnly(t);
      if (content === 'flight') return hasType(t, 'FLIGHT');
      if (content === 'tour') return hasType(t, 'TOUR');
      return true;
    });
    const by: Record<Sort, (a: PackageTemplateSummary, b: PackageTemplateSummary) => number> = {
      recent: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      name: (a, b) => a.name.localeCompare(b.name, 'es'),
      'price-asc': (a, b) => a.totalPrice - b.totalPrice,
      'price-desc': (a, b) => b.totalPrice - a.totalPrice,
    };
    return [...list].sort(by[sort]);
  }, [templates, destFilter, content, sort]);
  const filtering = destFilter.length > 0 || content !== 'all';

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const params = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await fetch(`/api/templates${params}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setTemplates(data);
    } catch (err: any) {
      toast.error(err.message || 'Error al cargar plantillas');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(fetchTemplates, 300);
    return () => clearTimeout(timer);
  }, [fetchTemplates]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await fetch(`/api/templates/${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success('Plantilla eliminada');
      setDeleteTarget(null);
      fetchTemplates();
    } catch (err: any) {
      toast.error(err.message || 'Error al eliminar');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Plantillas</h1>
          <p className="text-muted-foreground">
            Paquetes armados para crear ventas y cotizaciones sin capturar todo de nuevo
          </p>
        </div>
        <Link href="/templates/new">
          <Button data-tour="page-action" variant="gradient">
            <Plus className="w-4 h-4 mr-2" />
            Nueva plantilla
          </Button>
        </Link>
      </div>

      <div data-tour="page-filters" className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input placeholder="Buscar plantilla..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 pl-10" />
          </div>
          {destOptions.length > 0 && (
            <MultiSelectFilter options={destOptions} value={destFilter} onChange={setDestFilter} label="Destino" icon={MapPin} placeholder="Buscar destino…" />
          )}
          <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
            <SelectTrigger className="h-9 w-full sm:w-52">
              <div className="flex min-w-0 items-center gap-2">
                <ArrowUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">
                  <SelectValue />
                </span>
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="recent">Más recientes</SelectItem>
              <SelectItem value="name">Nombre (A → Z)</SelectItem>
              <SelectItem value="price-asc">Precio: menor a mayor</SelectItem>
              <SelectItem value="price-desc">Precio: mayor a menor</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {/* Categorias rapidas: en celular se deslizan a lo ancho */}
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {CONTENT.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => setContent(c.value)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                content === c.value ? 'border-transparent bg-foreground text-background' : 'bg-card text-muted-foreground hover:text-foreground'
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <RowsSkeleton rows={3} />
        </div>
      ) : visible.length === 0 ? (
        <Card>
          <EmptyState
            icon={LayoutTemplate}
            title={search || filtering ? 'Sin resultados' : 'Aún no hay plantillas'}
            description={
              search || filtering
                ? search
                  ? `No hay plantillas que coincidan con "${search}".`
                  : 'Ninguna plantilla coincide con los filtros.'
                : 'Guarda tus paquetes más vendidos y cotiza en segundos. Crea una aquí o usa «Guardar como plantilla» al capturar una venta o cotización.'
            }
            action={
              search || filtering ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearch('');
                    setDestFilter([]);
                    setContent('all');
                  }}
                >
                  Limpiar filtros
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div data-tour="page-list" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visible.map((t) => {
            const net = templateNetCost(t.items);
            const profit = t.totalPrice - net;
            return (
              <Card key={t.id} className="p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold leading-tight">{t.name}</p>
                    {t.description && <p className="text-sm text-muted-foreground line-clamp-2 mt-0.5">{t.description}</p>}
                  </div>
                  <div className="flex items-center shrink-0">
                    <CreatorHistoryButton entity="templates" entityId={t.id} title={t.name} />
                    <Link href={`/templates/${t.id}`}>
                      <Button variant="ghost" size="icon" title="Editar"><Pencil className="w-4 h-4" /></Button>
                    </Link>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Eliminar"
                      onClick={() => setDeleteTarget(t)}
                      className="text-red-500 hover:text-red-700"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>

                {((t.destinations?.length ?? 0) > 0 || itineraryDays(t) > 0) && (
                  <div className="flex flex-wrap gap-1.5">
                    {t.destinations?.map((d) => (
                      <span key={d.id} className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                        <MapPin className="h-3 w-3" /> {d.name}
                      </span>
                    ))}
                    {itineraryDays(t) > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-950/40 dark:text-violet-300">
                        <CalendarDays className="h-3 w-3" /> Itinerario · {itineraryDays(t)} {itineraryDays(t) === 1 ? 'día' : 'días'}
                      </span>
                    )}
                  </div>
                )}

                {isItineraryOnly(t) ? (
                  <p className="rounded-lg bg-violet-50/70 p-2.5 text-xs text-violet-800 dark:bg-violet-950/30 dark:text-violet-200">
                    <b>Solo itinerario</b>: sin servicios ni precio. Úsalo desde cualquier itinerario con «Usar plantilla», o crea una venta y agrega los servicios.
                  </p>
                ) : (
                <>
                <TemplateItemsSummary items={t.items} />

                <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/50 p-2.5 text-center">
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Neto</p>
                    <p className="text-sm font-semibold">{formatCurrency(net)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Precio</p>
                    <p className="text-sm font-semibold">{formatCurrency(t.totalPrice)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Ganancia</p>
                    <p className={`text-sm font-semibold ${profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                      {formatCurrency(profit)}
                    </p>
                  </div>
                </div>
                </>
                )}

                <div className="flex flex-wrap gap-2 mt-auto">
                  <PermissionGate module="ventas">
                    <Link href={`/sales/new?template=${t.id}`} className="flex-1">
                      <Button variant="outline" size="sm" className="w-full gap-1.5">
                        <ShoppingCart className="w-3.5 h-3.5" />Crear venta
                      </Button>
                    </Link>
                  </PermissionGate>
                  <PermissionGate module="cotizaciones">
                    <Link href={`/quotations/new?template=${t.id}`} className="flex-1">
                      <Button variant="outline" size="sm" className="w-full gap-1.5">
                        <FileText className="w-3.5 h-3.5" />Crear cotización
                      </Button>
                    </Link>
                  </PermissionGate>
                </div>

                {t.creatorName && (
                  <p className="text-[11px] text-muted-foreground">Creada por {t.creatorName}</p>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar plantilla</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Eliminar <strong>{deleteTarget?.name}</strong>? Las ventas y cotizaciones creadas con ella no se modifican.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">Eliminar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
