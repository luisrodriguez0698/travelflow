'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from '@/components/ui/tooltip';
import { Switch } from '@/components/ui/switch';
import {
  Plus, Search, Pencil, Trash2, Loader2, Hotel as HotelIcon,
  Star, Diamond, Globe, GlobeLock, ImageDown,
} from 'lucide-react';
import { HotelCardImageModal } from './HotelCardImageModal';
import { PaginationFooter } from '@/components/ui/pagination-footer';
import { CreatorHistoryButton } from '@/components/record-history';
import { toast } from '@/lib/toast';
import { useCan } from '@/hooks/use-can';
import { usePlan } from '@/hooks/use-plan';
import { LockChip } from '@/components/billing/upgrade-notice';
import { useInitialQuery } from '@/hooks/use-initial-query';
import { CreatorFilter, type CreatorOption } from '@/components/creator-filter';
import { SortableHead, SortSelect, type SortState } from '@/components/list-controls';
import { PageSkeleton } from '@/components/skeletons';
import { EmptyState } from '@/components/empty-state';
import { HotelFormDialog } from '@/components/catalog/hotel-form-dialog';

interface Destination {
  id: string;
  name: string;
}

interface Hotel {
  id: string;
  name: string;
  destinationId: string;
  destination: { id: string; name: string };
  stars: number;
  diamonds: number;
  plan: string;
  roomType: string;
  checkIn: string;
  checkOut: string;
  checkInNote: string | null;
  checkOutNote: string | null;
  idRequirement: string | null;
  includes: string[];
  notIncludes: string[];
  images: string[];
  webDescription: string | null;
  packagePrice: number | null;
  packageCurrency: string | null;
  showInWeb: boolean;
  creatorName?: string | null;
}

type HotelSortField = 'name' | 'destination' | 'stars' | 'plan' | 'roomType' | 'web' | 'createdBy' | 'createdAt';

const HOTEL_SORT_OPTIONS: { field: HotelSortField; label: string; ascLabel?: string; descLabel?: string }[] = [
  { field: 'createdAt', label: 'Fecha de alta', ascLabel: '(más antiguos)', descLabel: '(más recientes)' },
  { field: 'name', label: 'Hotel' },
  { field: 'destination', label: 'Destino' },
  { field: 'stars', label: 'Clasificación', ascLabel: '(menos estrellas)', descLabel: '(más estrellas)' },
  { field: 'plan', label: 'Plan' },
  { field: 'roomType', label: 'Habitación' },
  { field: 'web', label: 'En web', ascLabel: '(ocultos primero)', descLabel: '(visibles primero)' },
  { field: 'createdBy', label: 'Creado por' },
];

export default function HotelsPage() {
  const can = useCan();
  // Mostrar en la web: solo con "Página web" en el plan
  const webOn = usePlan().hasFeature('web');
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  useInitialQuery(setSearch);
  const [filterDest, setFilterDest] = useState('');
  const [page, setPage] = useState(1);
  // Filtro "Creado por" y orden (los aplica el servidor, con la paginacion)
  const [creatorFilter, setCreatorFilter] = useState<string[]>([]);
  const [creatorOptions, setCreatorOptions] = useState<CreatorOption[]>([]);
  useEffect(() => {
    fetch('/api/hotels?creators=true')
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setCreatorOptions(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, []);
  const [sort, setSort] = useState<SortState<HotelSortField>>({ field: 'createdAt', dir: 'desc' });
  const onSort = (field: HotelSortField) => {
    setSort((s) => (s.field === field ? { field, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { field, dir: 'asc' }));
    setPage(1);
  };
  const [limit, setLimit] = useState(20);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<Hotel | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  // Toggle rápido desde la lista
  const [toggleWebTarget, setToggleWebTarget] = useState<{ id: string; name: string; next: boolean } | null>(null);
  const [togglingWebId, setTogglingWebId] = useState<string | null>(null);
  const [cardImageHotel, setCardImageHotel] = useState<Hotel | null>(null);

  const fetchData = async (pageArg?: number) => {
    try {
      const currentPage = pageArg ?? page;
      const params = new URLSearchParams();
      if (filterDest) params.set('destinationId', filterDest);
      if (search) params.set('search', search);
      params.set('page', String(currentPage));
      params.set('limit', String(limit));
      params.set('sort', sort.field);
      params.set('dir', sort.dir);
      if (creatorFilter.length) params.set('createdBy', creatorFilter.join(','));

      const [hotelsRes, destRes] = await Promise.all([
        fetch(`/api/hotels?${params.toString()}`),
        fetch('/api/destinations'),
      ]);
      if (hotelsRes.ok) {
        const json = await hotelsRes.json();
        setHotels(json.data || json);
        if (json.pagination) setPagination(json.pagination);
      }
      if (destRes.ok) setDestinations(await destRes.json());
    } catch (error) {
      console.error('Error:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(page); }, [filterDest, page, limit, creatorFilter, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounce search, then jump back to page 1
  useEffect(() => {
    const t = setTimeout(() => {
      if (page !== 1) setPage(1);
      else fetchData(1);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const handleFilterDestChange = (v: string) => {
    setFilterDest(v === 'all' ? '' : v);
    setPage(1);
  };

  const handleLimitChange = (n: number) => {
    setLimit(n);
    setPage(1);
  };

  const filtered = hotels.filter((h) => {
    if (!search) return true;
    const s = search.toLowerCase();
    return (
      h.name.toLowerCase().includes(s) ||
      h.plan.toLowerCase().includes(s) ||
      h.destination?.name.toLowerCase().includes(s)
    );
  });

  const openCreate = () => {
    setEditing(null);
    setIsModalOpen(true);
  };

  const openEdit = (hotel: Hotel) => {
    setEditing(hotel);
    setIsModalOpen(true);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      const res = await fetch(`/api/hotels/${deleteId}`, { method: 'DELETE' });
      if (res.ok) {
        toast.success('Hotel eliminado');
        fetchData();
      } else {
        const data = await res.json();
        toast.error(data.error || 'Error al eliminar');
      }
    } catch {
      toast.error('Error de conexión');
    } finally {
      setDeleteId(null);
    }
  };

  const handleToggleWeb = async () => {
    if (!toggleWebTarget) return;
    setTogglingWebId(toggleWebTarget.id);
    try {
      const res = await fetch(`/api/hotels/${toggleWebTarget.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ showInWeb: toggleWebTarget.next }),
      });
      if (res.ok) {
        toast.success(toggleWebTarget.next ? 'Hotel visible en la web' : 'Hotel ocultado de la web');
        fetchData();
      } else {
        const data = await res.json();
        toast.error(data.error || 'Error al actualizar');
      }
    } catch {
      toast.error('Error de conexión');
    } finally {
      setTogglingWebId(null);
      setToggleWebTarget(null);
    }
  };

  const renderStars = (count: number) =>
    Array.from({ length: count }, (_, i) => (
      <Star key={i} className="w-3.5 h-3.5 fill-yellow-400 text-yellow-400" />
    ));

  const renderDiamonds = (count: number) =>
    Array.from({ length: count }, (_, i) => (
      <Diamond key={i} className="w-3.5 h-3.5 fill-blue-400 text-blue-400" />
    ));

  if (loading) {
    return (
      <PageSkeleton variant="list" />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold">Hoteles</h1>
          <p className="text-muted-foreground mt-1">Gestiona los hoteles por destino</p>
        </div>
        {can('destinos', 'create') && (<Button data-tour="page-action" onClick={openCreate} variant="gradient">
          <Plus className="w-4 h-4 mr-2" />
          Nuevo Hotel
        </Button>)}
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
          <Input data-tour="page-filters"
            placeholder="Buscar hotel..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>
        <div className="mt-3 flex flex-col sm:flex-row sm:flex-wrap gap-3">
          <Select value={filterDest || 'all'} onValueChange={handleFilterDestChange}>
            <SelectTrigger className="w-full sm:w-[220px]">
              <SelectValue placeholder="Todos los destinos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los destinos</SelectItem>
              {destinations.map((d) => (
                <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <CreatorFilter options={creatorOptions} value={creatorFilter} onChange={(v) => { setCreatorFilter(v); setPage(1); }} />
          <SortSelect options={HOTEL_SORT_OPTIONS} sort={sort} onChange={(v) => { setSort(v); setPage(1); }} />
        </div>
      </Card>

      {/* Table */}
      <Card>
        {/* Mobile/tablet: stacked cards (no horizontal scroll) */}
        <div data-tour="page-list" className="lg:hidden divide-y divide-border">
          {filtered.length === 0 ? (
            <EmptyState icon={HotelIcon} title={search ? 'Sin resultados' : 'Aún no hay hoteles'} description={search ? `No hay hoteles que coincidan con "${search}".` : 'Captura cada hotel una vez y elígelo al vender, con su plan, habitaciones y fotos.'} action={search ? <Button variant="outline" onClick={() => setSearch('')}>Limpiar búsqueda</Button> : can('destinos', 'create') ? <Button variant="gradient" onClick={openCreate}><Plus className="w-4 h-4 mr-2" />Nuevo hotel</Button> : undefined} />
          ) : (
            filtered.map((hotel) => (
              <div key={hotel.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <HotelIcon className="w-4 h-4 text-blue-500 shrink-0" />
                      <span className="font-medium truncate">{hotel.name}</span>
                    </div>
                    <Badge variant="outline" className="mt-1">{hotel.destination?.name}</Badge>
                  </div>
                  <CreatorHistoryButton entity="hotels" entityId={hotel.id} creatorName={hotel.creatorName} size="sm" />
                </div>
                <div className="flex items-center gap-3 text-sm text-muted-foreground flex-wrap">
                  {(hotel.stars > 0 || hotel.diamonds > 0) && (
                    <div className="flex items-center gap-0.5">
                      {hotel.stars > 0 ? renderStars(hotel.stars) : renderDiamonds(hotel.diamonds)}
                    </div>
                  )}
                  <span>{hotel.plan || '—'}</span>
                  <span>{hotel.roomType || '—'}</span>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <div className="flex items-center gap-2">
                    {webOn ? (
                      <>
                        <Switch
                          checked={hotel.showInWeb ?? true}
                          disabled={togglingWebId === hotel.id}
                          onCheckedChange={(next) => setToggleWebTarget({ id: hotel.id, name: hotel.name, next })}
                        />
                        <span className="text-xs text-muted-foreground">
                          {hotel.showInWeb ? 'Visible en la web' : 'Oculto de la web'}
                        </span>
                      </>
                    ) : (
                      <>
                        <LockChip feature="web" />
                        <span className="text-xs text-muted-foreground">Página web</span>
                      </>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon" onClick={() => setCardImageHotel(hotel)}>
                      <ImageDown className="w-4 h-4" />
                    </Button>
                    {can('destinos', 'edit') && (<Button variant="ghost" size="icon" onClick={() => openEdit(hotel)}>
                      <Pencil className="w-4 h-4" />
                    </Button>)}
                    {can('destinos', 'delete') && (<Button variant="ghost" size="icon" onClick={() => setDeleteId(hotel.id)} className="text-red-500 hover:text-red-600">
                      <Trash2 className="w-4 h-4" />
                    </Button>)}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop/tablet-landscape: full table */}
        <div data-tour="page-list" className="hidden lg:block">
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHead label="Hotel" field="name" sort={sort} onSort={onSort} />
              <SortableHead label="Destino" field="destination" sort={sort} onSort={onSort} />
              <SortableHead label="Clasificación" field="stars" sort={sort} onSort={onSort} />
              <SortableHead label="Plan" field="plan" sort={sort} onSort={onSort} />
              <SortableHead label="Habitación" field="roomType" sort={sort} onSort={onSort} />
              <SortableHead label="Web" field="web" sort={sort} onSort={onSort} className="text-center" />
              <SortableHead label="Creado por" field="createdBy" sort={sort} onSort={onSort} className="text-center" />
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8}><EmptyState icon={HotelIcon} title={search ? 'Sin resultados' : 'Aún no hay hoteles'} description={search ? `No hay hoteles que coincidan con "${search}".` : 'Captura cada hotel una vez y elígelo al vender, con su plan, habitaciones y fotos.'} action={search ? <Button variant="outline" onClick={() => setSearch('')}>Limpiar búsqueda</Button> : can('destinos', 'create') ? <Button variant="gradient" onClick={openCreate}><Plus className="w-4 h-4 mr-2" />Nuevo hotel</Button> : undefined} /></TableCell>
              </TableRow>
            ) : (
              filtered.map((hotel) => (
                <TableRow key={hotel.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <HotelIcon className="w-4 h-4 text-blue-500" />
                      <span className="font-medium">{hotel.name}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{hotel.destination?.name}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      {hotel.stars > 0 && (
                        <div className="flex items-center gap-0.5">{renderStars(hotel.stars)}</div>
                      )}
                      {hotel.diamonds > 0 && (
                        <div className="flex items-center gap-0.5">{renderDiamonds(hotel.diamonds)}</div>
                      )}
                      {hotel.stars === 0 && hotel.diamonds === 0 && (
                        <span className="text-muted-foreground text-sm">—</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">{hotel.plan || '—'}</TableCell>
                  <TableCell className="text-sm">{hotel.roomType || '—'}</TableCell>
                  <TableCell className="text-center">
                    {!webOn ? (
                      <LockChip feature="web" />
                    ) : (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span>
                            <Switch
                              checked={hotel.showInWeb ?? true}
                              disabled={togglingWebId === hotel.id}
                              onCheckedChange={(next) =>
                                setToggleWebTarget({ id: hotel.id, name: hotel.name, next })
                              }
                            />
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>
                          {hotel.showInWeb ? 'Visible en la web' : 'Oculto de la web'}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    )}
                  </TableCell>
                  <TableCell className="text-center">
                    <CreatorHistoryButton entity="hotels" entityId={hotel.id} creatorName={hotel.creatorName} />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button variant="ghost" size="icon" onClick={() => setCardImageHotel(hotel)}>
                              <ImageDown className="w-4 h-4" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent><p>Descargar imagen del card</p></TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                      {can('destinos', 'edit') && (<Button variant="ghost" size="icon" onClick={() => openEdit(hotel)}>
                        <Pencil className="w-4 h-4" />
                      </Button>)}
                      {can('destinos', 'delete') && (<Button variant="ghost" size="icon" onClick={() => setDeleteId(hotel.id)} className="text-red-500 hover:text-red-600">
                        <Trash2 className="w-4 h-4" />
                      </Button>)}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        </div>

        <PaginationFooter
          page={page}
          limit={limit}
          total={pagination.total}
          totalPages={pagination.totalPages}
          onPageChange={setPage}
          onLimitChange={handleLimitChange}
        />
      </Card>

      {/* Create/Edit Modal (mismo formulario que en ventas y cotizaciones) */}
      <HotelFormDialog open={isModalOpen} onOpenChange={setIsModalOpen} destinations={destinations} editing={editing} onSaved={() => fetchData()} />

      {/* Confirm toggle web desde la lista */}
      <Dialog open={!!toggleWebTarget} onOpenChange={(open) => { if (!open) setToggleWebTarget(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {toggleWebTarget?.next
                ? <Globe className="w-5 h-5 text-blue-500" />
                : <GlobeLock className="w-5 h-5 text-amber-500" />}
              {toggleWebTarget?.next ? 'Mostrar en la web' : 'Ocultar de la web'}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">{toggleWebTarget?.name}</span>
            {toggleWebTarget?.next
              ? ' volverá a aparecer en el buscador y sección de destinos de la landing.'
              : ' dejará de aparecer en el buscador y sección de destinos de la landing.'}
            <br /><br />
            <span className="font-medium text-foreground">¿Deseas continuar?</span>
          </p>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setToggleWebTarget(null)}>Cancelar</Button>
            <Button
              className={toggleWebTarget?.next
                ? 'bg-blue-500 hover:bg-blue-600 text-white'
                : 'bg-amber-500 hover:bg-amber-600 text-white'}
              onClick={handleToggleWeb}
              disabled={!!togglingWebId}
            >
              {togglingWebId ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              {toggleWebTarget?.next ? 'Sí, mostrar' : 'Sí, ocultar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Eliminar Hotel</DialogTitle>
          </DialogHeader>
          <p className="text-muted-foreground">
            ¿Estás seguro de que deseas eliminar este hotel? Esta acción no se puede deshacer.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={handleDelete}>Eliminar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <HotelCardImageModal
        hotel={cardImageHotel}
        open={!!cardImageHotel}
        onClose={() => setCardImageHotel(null)}
      />
    </div>
  );
}
