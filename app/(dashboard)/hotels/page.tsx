'use client';

import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
import { PackageImageUpload } from '@/components/package-image-upload';
import { Switch } from '@/components/ui/switch';
import {
  Plus, Search, Pencil, Trash2, Loader2, Hotel as HotelIcon,
  Star, Diamond, X, Globe, GlobeLock, ImageDown,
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
import { checkRequired } from '@/lib/required-fields';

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

const defaultForm = {
  name: '',
  destinationId: '',
  stars: 0,
  diamonds: 0,
  plan: '',
  roomType: '',
  checkIn: '',
  checkOut: '',
  checkInNote: '',
  checkOutNote: '',
  idRequirement: '',
  includes: [] as string[],
  notIncludes: [] as string[],
  images: [] as string[],
  webDescription: '',
  packagePrice: '' as string | number,
  packageCurrency: 'MXN',
  showInWeb: true,
};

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
  const [formData, setFormData] = useState({ ...defaultForm });
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [showWebConfirm, setShowWebConfirm] = useState(false);
  // Toggle rápido desde la lista
  const [toggleWebTarget, setToggleWebTarget] = useState<{ id: string; name: string; next: boolean } | null>(null);
  const [togglingWebId, setTogglingWebId] = useState<string | null>(null);
  const [cardImageHotel, setCardImageHotel] = useState<Hotel | null>(null);

  // Imágenes originales al abrir el modal (para detectar huérfanas al cancelar)
  const originalImagesRef = useRef<string[]>([]);

  // Dynamic list temp inputs
  const [newInclude, setNewInclude] = useState('');
  const [newNotInclude, setNewNotInclude] = useState('');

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
    setFormData({ ...defaultForm });
    originalImagesRef.current = [];
    setNewInclude('');
    setNewNotInclude('');
    setIsModalOpen(true);
  };

  const openEdit = (hotel: Hotel) => {
    setEditing(hotel);
    originalImagesRef.current = [...hotel.images];
    setFormData({
      name: hotel.name,
      destinationId: hotel.destinationId,
      stars: hotel.stars,
      diamonds: hotel.diamonds,
      plan: hotel.plan,
      roomType: hotel.roomType,
      checkIn: hotel.checkIn,
      checkOut: hotel.checkOut,
      checkInNote: hotel.checkInNote || '',
      checkOutNote: hotel.checkOutNote || '',
      idRequirement: hotel.idRequirement || '',
      includes: [...hotel.includes],
      notIncludes: [...hotel.notIncludes],
      images: [...hotel.images],
      webDescription: hotel.webDescription || '',
      packagePrice: hotel.packagePrice ?? '',
      packageCurrency: hotel.packageCurrency || 'MXN',
      showInWeb: hotel.showInWeb ?? true,
    });
    setNewInclude('');
    setNewNotInclude('');
    setIsModalOpen(true);
  };

  /** Cierra el modal limpiando imágenes huérfanas de Cloudflare */
  const handleCloseModal = async (currentImages: string[]) => {
    const orphaned = currentImages.filter(
      (img) => !originalImagesRef.current.includes(img)
    );

    setIsModalOpen(false);
    setFormData({ ...defaultForm });

    if (orphaned.length === 0) return;

    // Eliminar huérfanas en background sin bloquear el UI
    toast.info(`Limpiando ${orphaned.length} imagen(es) no guardada(s)...`);
    await Promise.allSettled(
      orphaned.map((url) =>
        fetch('/api/upload/delete', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        })
      )
    );
    toast.success('Imágenes eliminadas de Cloudflare');
  };

  const addInclude = () => {
    const val = newInclude.trim();
    if (!val) return;
    setFormData({ ...formData, includes: [...formData.includes, val] });
    setNewInclude('');
  };

  const removeInclude = (index: number) => {
    setFormData({ ...formData, includes: formData.includes.filter((_, i) => i !== index) });
  };

  const addNotInclude = () => {
    const val = newNotInclude.trim();
    if (!val) return;
    setFormData({ ...formData, notIncludes: [...formData.notIncludes, val] });
    setNewNotInclude('');
  };

  const removeNotInclude = (index: number) => {
    setFormData({ ...formData, notIncludes: formData.notIncludes.filter((_, i) => i !== index) });
  };

  const handleSave = async () => {
    if (!checkRequired()) return;
    if (!formData.name.trim()) {
      toast.error('El nombre es requerido');
      return;
    }
    if (!formData.destinationId) {
      toast.error('El destino es requerido');
      return;
    }
    setSaving(true);
    try {
      const url = editing ? `/api/hotels/${editing.id}` : '/api/hotels';
      const method = editing ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name.trim(),
          destinationId: formData.destinationId,
          stars: formData.stars,
          diamonds: formData.diamonds,
          plan: formData.plan.trim(),
          roomType: formData.roomType.trim(),
          checkIn: formData.checkIn.trim(),
          checkOut: formData.checkOut.trim(),
          checkInNote: formData.checkInNote.trim() || null,
          checkOutNote: formData.checkOutNote.trim() || null,
          idRequirement: formData.idRequirement.trim() || null,
          includes: formData.includes,
          notIncludes: formData.notIncludes,
          images: formData.images,
          webDescription: formData.webDescription || null,
          packagePrice: formData.packagePrice !== '' ? Number(formData.packagePrice) : null,
          packageCurrency: formData.packageCurrency,
          showInWeb: formData.showInWeb,
        }),
      });
      if (res.ok) {
        toast.success(editing ? 'Hotel actualizado' : 'Hotel creado');
        setIsModalOpen(false);
        fetchData();
      } else {
        const data = await res.json();
        toast.error(data.error || 'Error al guardar');
      }
    } catch {
      toast.error('Error de conexión');
    } finally {
      setSaving(false);
    }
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

      {/* Create/Edit Modal */}
      <Dialog open={isModalOpen} onOpenChange={(open) => { if (!open) handleCloseModal(formData.images); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar Hotel' : 'Nuevo Hotel'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-5">
            {/* Basic Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Nombre del Hotel *</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Ej: Grand Oasis Cancún"
                />
              </div>
              <div>
                <Label>Destino *</Label>
                <Select
                  value={formData.destinationId || 'none'}
                  onValueChange={(v) => setFormData({ ...formData, destinationId: v === 'none' ? '' : v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccionar destino" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" disabled>Seleccionar destino</SelectItem>
                    {destinations.map((d) => (
                      <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Stars & Diamonds */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Estrellas</Label>
                <Select
                  value={String(formData.stars)}
                  onValueChange={(v) => setFormData({ ...formData, stars: parseInt(v) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[0, 1, 2, 3, 4, 5].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n === 0 ? 'Sin estrellas' : `${n} estrella${n > 1 ? 's' : ''}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Diamantes</Label>
                <Select
                  value={String(formData.diamonds)}
                  onValueChange={(v) => setFormData({ ...formData, diamonds: parseInt(v) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[0, 1, 2, 3, 4, 5].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n === 0 ? 'Sin diamantes' : `${n} diamante${n > 1 ? 's' : ''}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Plan & Room Type */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Plan</Label>
                <Input
                  value={formData.plan}
                  onChange={(e) => setFormData({ ...formData, plan: e.target.value })}
                  placeholder="Ej: Todo Incluido"
                />
              </div>
              <div>
                <Label>Tipo de Habitación</Label>
                <Input
                  value={formData.roomType}
                  onChange={(e) => setFormData({ ...formData, roomType: e.target.value })}
                  placeholder="Ej: Suite Junior"
                />
              </div>
            </div>

            {/* Check-in / Check-out */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Check-In</Label>
                <Input
                  value={formData.checkIn}
                  onChange={(e) => setFormData({ ...formData, checkIn: e.target.value })}
                  placeholder="Ej: 16:00 HRS"
                />
              </div>
              <div>
                <Label>Check-Out</Label>
                <Input
                  value={formData.checkOut}
                  onChange={(e) => setFormData({ ...formData, checkOut: e.target.value })}
                  placeholder="Ej: 13:00 HRS"
                />
              </div>
            </div>

            {/* Check-in / Check-out Notes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Nota de Check-In</Label>
                <Textarea
                  value={formData.checkInNote}
                  onChange={(e) => setFormData({ ...formData, checkInNote: e.target.value })}
                  placeholder="Ej: Puede llegar desde la 1pm"
                  rows={2}
                />
              </div>
              <div>
                <Label>Nota de Check-Out</Label>
                <Textarea
                  value={formData.checkOutNote}
                  onChange={(e) => setFormData({ ...formData, checkOutNote: e.target.value })}
                  placeholder="Ej: Salida antes de las 12pm"
                  rows={2}
                />
              </div>
            </div>

            {/* ID Requirement */}
            <div>
              <Label>Requisito de Identificación</Label>
              <Textarea
                value={formData.idRequirement}
                onChange={(e) => setFormData({ ...formData, idRequirement: e.target.value })}
                placeholder="Ej: INE, PASAPORTE O LICENCIA DE CONDUCIR VIGENTE"
                rows={2}
              />
            </div>

            {/* Web Description */}
            <div>
              <Label>Descripción Web</Label>
              <Textarea
                value={formData.webDescription}
                onChange={(e) => setFormData({ ...formData, webDescription: e.target.value })}
                placeholder="Descripción que se mostrará en la landing page o cotización web..."
                rows={3}
              />
            </div>

            {/* Package Price */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Precio del Paquete</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formData.packagePrice}
                  onChange={(e) => setFormData({ ...formData, packagePrice: e.target.value })}
                  placeholder="Ej: 15000"
                />
              </div>
              <div>
                <Label>Moneda</Label>
                <Select
                  value={formData.packageCurrency}
                  onValueChange={(v) => setFormData({ ...formData, packageCurrency: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MXN">MXN — Peso Mexicano</SelectItem>
                    <SelectItem value="USD">USD — Dólar Americano</SelectItem>
                    <SelectItem value="EUR">EUR — Euro</SelectItem>
                    <SelectItem value="CAD">CAD — Dólar Canadiense</SelectItem>
                    <SelectItem value="GBP">GBP — Libra Esterlina</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* ── Visibilidad Web ─────────────────────────────────────────── */}
            <div className="border-t pt-4">
              <div className="flex items-center justify-between rounded-xl border border-dashed border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20 px-4 py-3">
                <div className="flex items-center gap-3">
                  {formData.showInWeb
                    ? <Globe className="w-4 h-4 text-blue-500 flex-shrink-0" />
                    : <GlobeLock className="w-4 h-4 text-muted-foreground flex-shrink-0" />}
                  <div>
                    <p className="text-sm font-semibold leading-tight">
                      {formData.showInWeb ? 'Visible en la web' : 'Oculto en la web'}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {formData.showInWeb
                        ? 'Aparece en el buscador y sección de destinos de la landing'
                        : 'No aparece en la landing ni en el cotizador web'}
                    </p>
                  </div>
                </div>
                {!webOn ? <LockChip feature="web" /> : <Switch
                  checked={formData.showInWeb}
                  onCheckedChange={(checked) => {
                    if (!checked) {
                      setShowWebConfirm(true);
                    } else {
                      setFormData({ ...formData, showInWeb: true });
                    }
                  }}
                />}
              </div>
            </div>

            {/* Includes - Dynamic List */}
            <div>
              <Label>Incluye</Label>
              <div className="space-y-2 mt-1">
                {formData.includes.map((item, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <span className="flex-1 text-sm bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 px-3 py-1.5 rounded-md">
                      {item}
                    </span>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-red-500" onClick={() => removeInclude(index)}>
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
                <div className="flex gap-2">
                  <Input
                    value={newInclude}
                    onChange={(e) => setNewInclude(e.target.value)}
                    placeholder="Ej: Desayuno buffet"
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addInclude())}
                    className="flex-1"
                  />
                  <Button type="button" variant="outline" size="sm" onClick={addInclude}>
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </div>

            {/* Not Includes - Dynamic List */}
            <div>
              <Label>No Incluye</Label>
              <div className="space-y-2 mt-1">
                {formData.notIncludes.map((item, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <span className="flex-1 text-sm bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 px-3 py-1.5 rounded-md">
                      {item}
                    </span>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-red-500" onClick={() => removeNotInclude(index)}>
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
                <div className="flex gap-2">
                  <Input
                    value={newNotInclude}
                    onChange={(e) => setNewNotInclude(e.target.value)}
                    placeholder="Ej: Propinas"
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addNotInclude())}
                    className="flex-1"
                  />
                  <Button type="button" variant="outline" size="sm" onClick={addNotInclude}>
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </div>

            {/* Images */}
            <div>
              <Label>Imágenes (máx. 6)</Label>
              <div className="mt-1">
                <PackageImageUpload
                  images={formData.images}
                  folder="hotels"
                  onImagesChange={(imgs) =>
                    setFormData({ ...formData, images: imgs.slice(0, 6) })
                  }
                />
                {formData.images.length >= 6 && (
                  <p className="text-sm text-amber-600 mt-1">Máximo de 6 imágenes alcanzado</p>
                )}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => handleCloseModal(formData.images)}>Cancelar</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {editing ? 'Guardar Cambios' : 'Crear Hotel'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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

      {/* Confirm ocultar en web */}
      <Dialog open={showWebConfirm} onOpenChange={setShowWebConfirm}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <GlobeLock className="w-5 h-5 text-amber-500" />
              Ocultar de la web
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Este hotel dejará de aparecer en el buscador de destinos y en la sección de destinos de la landing page.
            <br /><br />
            <span className="font-medium text-foreground">¿Deseas continuar?</span>
          </p>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setShowWebConfirm(false)}>Cancelar</Button>
            <Button
              variant="default"
              className="bg-amber-500 hover:bg-amber-600 text-white"
              onClick={() => { setFormData({ ...formData, showInWeb: false }); setShowWebConfirm(false); }}
            >
              Sí, ocultar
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
