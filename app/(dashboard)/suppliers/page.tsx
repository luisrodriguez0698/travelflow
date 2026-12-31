'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { CreatorHistoryButton } from '@/components/record-history';
import { Plus, Truck, Edit, Trash2, ChevronLeft, ChevronRight, Search, Loader2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useCan } from '@/hooks/use-can';
import { useInitialQuery } from '@/hooks/use-initial-query';
import { CreatorFilter, type CreatorOption } from '@/components/creator-filter';
import { SortableHead, SortSelect, type SortState } from '@/components/list-controls';
import { PageSkeleton } from '@/components/skeletons';
import { EmptyState } from '@/components/empty-state';
import { LogoField } from '@/components/logo-field';
import { resolvePendingLogo } from '@/lib/logo-upload';
import { SupplierLogo } from '@/components/supplier-logo';
import { checkRequired } from '@/lib/required-fields';
import { DayInput } from '@/components/ui/day-input';
import { UnsavedCount, UnsavedMark, dirtyRing, useDirty } from '@/components/ui/unsaved';
import { useUnsavedGuard } from '@/hooks/use-unsaved-guard';
import { useLiveList } from '@/hooks/use-live-list';
import { refreshingClass, useLoadState } from '@/hooks/use-load-state';
import { changedKeys } from '@/lib/dirty';

interface Supplier {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  serviceType: string;
  logo: string | null;
  creatorName?: string | null;
  contactName?: string | null;
  contactBirthDate?: string | null;
  anniversaryDate?: string | null;
}

const SERVICE_TYPES = [
  { value: 'HOTEL', label: 'Hotel' },
  { value: 'TRANSPORTE', label: 'Transporte' },
  { value: 'TOUR', label: 'Tour' },
  { value: 'RESTAURANTE', label: 'Restaurante' },
  { value: 'OTRO', label: 'Otro' },
];

const SERVICE_COLORS: Record<string, string> = {
  HOTEL: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300',
  TRANSPORTE: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300',
  TOUR: 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-300',
  RESTAURANTE: 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-300',
  OTRO: 'bg-muted text-foreground',
};

const ITEMS_PER_PAGE = 10;

type SupplierSortField = 'name' | 'phone' | 'email' | 'serviceType' | 'createdBy' | 'createdAt';

const SUPPLIER_SORT_OPTIONS: { field: SupplierSortField; label: string; ascLabel?: string; descLabel?: string }[] = [
  { field: 'createdAt', label: 'Fecha de alta', ascLabel: '(más antiguos)', descLabel: '(más recientes)' },
  { field: 'name', label: 'Nombre' },
  { field: 'phone', label: 'Teléfono', ascLabel: '(ascendente)', descLabel: '(descendente)' },
  { field: 'email', label: 'Email' },
  { field: 'serviceType', label: 'Tipo de servicio' },
  { field: 'createdBy', label: 'Creado por' },
];

const EMPTY_SUPPLIER_FORM = { name: '', phone: '', email: '', serviceType: 'OTRO', logo: '', contactName: '', contactBirthDate: '', anniversaryDate: '' };

export default function SuppliersPage() {
  const can = useCan();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  // Solo la primera carga muestra el esqueleto; ordenar, buscar o paginar deja la tabla y la atenua
  const { loading, refreshing, startLoad, endLoad } = useLoadState();
  const [searchTerm, setSearchTerm] = useState('');
  // El input no es controlado: al llegar con ?q= se vuelve a montar con el texto
  const [searchKey, setSearchKey] = useState(0);
  useInitialQuery((q) => {
    setSearchTerm(q);
    setSearchKey((k) => k + 1);
  });
  const [currentPage, setCurrentPage] = useState(1);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formData, setFormData] = useState({ ...EMPTY_SUPPLIER_FORM });
  // Como estaba guardado (al editar): lo cambiado se marca en amarillo hasta guardar
  const [editOriginal, setEditOriginal] = useState<typeof formData | null>(null);
  const d = useDirty(isEditModalOpen ? editOriginal : null, formData);
  const pendingChanges = isEditModalOpen
    ? d.count
    : isCreateModalOpen
      ? changedKeys({ ...EMPTY_SUPPLIER_FORM }, formData).length
      : 0;
  const { guard, dialog: unsavedDialog } = useUnsavedGuard(pendingChanges > 0 && !isSubmitting);
  const mark = (k: keyof typeof formData, before?: string) => <UnsavedMark show={d.is(k)} before={before ?? d.before(k)} />;

  const [totalPages, setTotalPages] = useState(1);
  const [totalSuppliers, setTotalSuppliers] = useState(0);

  // Filtros (tipo de servicio, "Creado por") y orden: los aplica el servidor
  const [typeFilter, setTypeFilter] = useState('');
  const [creatorFilter, setCreatorFilter] = useState<string[]>([]);
  const [creatorOptions, setCreatorOptions] = useState<CreatorOption[]>([]);
  const [sort, setSort] = useState<SortState<SupplierSortField>>({ field: 'createdAt', dir: 'desc' });
  useEffect(() => {
    fetch('/api/suppliers?creators=true')
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setCreatorOptions(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, []);
  const onSort = (field: SupplierSortField) => {
    setSort((s) => (s.field === field ? { field, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { field, dir: 'asc' }));
    setCurrentPage(1);
  };

  const fetchSuppliers = useCallback(async (page: number, search: string) => {
    try {
      startLoad();
      const params = new URLSearchParams({
        page: String(page),
        limit: String(ITEMS_PER_PAGE),
        sort: sort.field,
        dir: sort.dir,
        ...(search ? { search } : {}),
        ...(typeFilter ? { serviceType: typeFilter } : {}),
        ...(creatorFilter.length ? { createdBy: creatorFilter.join(',') } : {}),
      });
      const res = await fetch(`/api/suppliers?${params}`);
      if (res.ok) {
        const result = await res.json();
        setSuppliers(result.data);
        setTotalPages(result.pagination.totalPages);
        setTotalSuppliers(result.pagination.total);
      }
    } catch (error) {
      toast.error('Error al cargar proveedores');
    } finally {
      endLoad();
    }
  }, [typeFilter, creatorFilter, sort, startLoad, endLoad]);

  useEffect(() => {
    fetchSuppliers(currentPage, searchTerm);
  }, [fetchSuppliers, currentPage, searchTerm]);

  // Lista viva: cambios de otros se recargan solos y la fila cambiada (tambien la tuya) se ilumina
  const live = useLiveList('suppliers', () => fetchSuppliers(currentPage, searchTerm));

  const [searchTimeout, setSearchTimeout] = useState<NodeJS.Timeout | null>(null);
  const handleSearchChange = (value: string) => {
    if (searchTimeout) clearTimeout(searchTimeout);
    const timeout = setTimeout(() => {
      setSearchTerm(value);
      setCurrentPage(1);
    }, 300);
    setSearchTimeout(timeout);
  };

  const resetForm = () => {
    setFormData({ ...EMPTY_SUPPLIER_FORM });
  };

  const openCreateModal = () => {
    resetForm();
    setIsCreateModalOpen(true);
  };

  const openEditModal = (supplier: Supplier) => {
    setSelectedSupplier(supplier);
    const loaded = {
      name: supplier.name,
      phone: supplier.phone,
      email: supplier.email || '',
      serviceType: supplier.serviceType,
      logo: supplier.logo || '',
      contactName: supplier.contactName || '',
      contactBirthDate: supplier.contactBirthDate ? supplier.contactBirthDate.slice(0, 10) : '',
      anniversaryDate: supplier.anniversaryDate ? supplier.anniversaryDate.slice(0, 10) : '',
    };
    setFormData(loaded);
    setEditOriginal(loaded);
    setIsEditModalOpen(true);
  };

  const openDeleteDialog = (supplier: Supplier) => {
    setSelectedSupplier(supplier);
    setIsDeleteDialogOpen(true);
  };

  const handleCreate = async () => {
    if (!checkRequired()) return;
    if (!formData.name || !formData.phone) {
      toast.error('Nombre y teléfono son requeridos');
      return;
    }
    setIsSubmitting(true);
    try {
      // El logo nuevo solo tenia vista previa: se sube hasta ahora
      const logo = await resolvePendingLogo(formData.logo);
      if (logo !== formData.logo) setFormData((prev) => ({ ...prev, logo }));
      const res = await fetch('/api/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...formData, logo }),
      });
      if (res.ok) {
        toast.success('Proveedor creado exitosamente');
        setIsCreateModalOpen(false);
        fetchSuppliers(currentPage, searchTerm);
      } else {
        const error = await res.json();
        toast.error(error.error || 'Error al crear proveedor');
      }
    } catch (error) {
      toast.error(error instanceof Error && /logo|imagen|formato|subida/i.test(error.message) ? error.message : 'Error al crear proveedor');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEdit = async () => {
    if (!checkRequired()) return;
    if (!selectedSupplier || !formData.name || !formData.phone) {
      toast.error('Nombre y teléfono son requeridos');
      return;
    }
    setIsSubmitting(true);
    try {
      const logo = await resolvePendingLogo(formData.logo);
      if (logo !== formData.logo) setFormData((prev) => ({ ...prev, logo }));
      const res = await fetch(`/api/suppliers/${selectedSupplier.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...formData, logo }),
      });
      if (res.ok) {
        toast.success('Proveedor actualizado exitosamente');
        setIsEditModalOpen(false);
        fetchSuppliers(currentPage, searchTerm);
      } else {
        const error = await res.json();
        toast.error(error.error || 'Error al actualizar proveedor');
      }
    } catch (error) {
      toast.error(error instanceof Error && /logo|imagen|formato|subida/i.test(error.message) ? error.message : 'Error al actualizar proveedor');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedSupplier) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/suppliers/${selectedSupplier.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        toast.success('Proveedor eliminado exitosamente');
        setIsDeleteDialogOpen(false);
        fetchSuppliers(currentPage, searchTerm);
      } else {
        const error = await res.json();
        toast.error(error.error || 'Error al eliminar proveedor');
      }
    } catch (error) {
      toast.error('Error al eliminar proveedor');
    } finally {
      setIsSubmitting(false);
    }
  };

  const getServiceLabel = (type: string) => {
    return SERVICE_TYPES.find(s => s.value === type)?.label || type;
  };

  const formFields = (
    <div className="grid gap-4 py-4">
      <div className="grid gap-2">
        <Label htmlFor="name" className="flex items-center gap-1.5">Nombre del Proveedor *{mark('name')}</Label>
        <Input
          id="name"
          className={dirtyRing(d.is('name'))}
          value={formData.name}
          onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
          placeholder="Ej: Hotel Riviera Maya"
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="grid gap-2">
          <Label htmlFor="phone" className="flex items-center gap-1.5">Teléfono *{mark('phone')}</Label>
          <Input
            id="phone"
            className={dirtyRing(d.is('phone'))}
            value={formData.phone}
            onChange={(e) => setFormData(prev => ({ ...prev, phone: e.target.value }))}
            placeholder="Ej: 9981234567"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="email" className="flex items-center gap-1.5">Email{mark('email')}</Label>
          <Input
            id="email"
            className={dirtyRing(d.is('email'))}
            type="email"
            value={formData.email}
            onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
            placeholder="contacto@proveedor.com"
          />
        </div>
      </div>
      <div className="grid gap-2">
        <Label className="flex items-center gap-1.5">Tipo de Servicio{mark('serviceType', getServiceLabel(editOriginal?.serviceType ?? ''))}</Label>
        <Select
          value={formData.serviceType}
          onValueChange={(value) => setFormData(prev => ({ ...prev, serviceType: value }))}
        >
          <SelectTrigger className={dirtyRing(d.is('serviceType'))}>
            <SelectValue placeholder="Selecciona tipo" />
          </SelectTrigger>
          <SelectContent>
            {SERVICE_TYPES.map(type => (
              <SelectItem key={type.value} value={type.value}>
                {type.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-2">
        <Label className="flex items-center gap-1.5">Logo{mark('logo', editOriginal?.logo ? 'otro logo' : 'sin logo')}</Label>
        <LogoField
          value={formData.logo}
          onChange={(logo) => setFormData((prev) => ({ ...prev, logo }))}
          busy={isSubmitting}
          hint="Se muestra en las invitaciones a eventos. PNG con fondo transparente se ve mejor."
        />
      </div>
      {/* Para la Agenda: felicitar al contacto y recordar el aniversario */}
      <div className="space-y-3 rounded-xl border p-3">
        <p className="text-xs text-muted-foreground">Fechas para tu Agenda (opcional)</p>
        <div className="grid gap-2">
          <Label htmlFor="contactName" className="flex items-center gap-1.5">Nombre del contacto{mark('contactName')}</Label>
          <Input
            id="contactName"
            className={dirtyRing(d.is('contactName'))}
            value={formData.contactName}
            maxLength={120}
            onChange={(e) => setFormData((prev) => ({ ...prev, contactName: e.target.value }))}
            placeholder="Con quién tratas"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-2">
            <Label htmlFor="contactBirthDate" className="flex items-center gap-1.5">🎂 Cumpleaños{mark('contactBirthDate')}</Label>
            <DayInput
              className={dirtyRing(d.is('contactBirthDate'))}
              id="contactBirthDate"
              compact
              clearable
              fromYear={1930} toYear={new Date().getFullYear()}
              value={formData.contactBirthDate}
              onChange={(v) => setFormData((prev) => ({ ...prev, contactBirthDate: v }))}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="anniversaryDate" className="flex items-center gap-1.5">🤝 Aniversario{mark('anniversaryDate')}</Label>
            <DayInput
              className={dirtyRing(d.is('anniversaryDate'))}
              id="anniversaryDate"
              compact
              clearable
              fromYear={1950}
              toYear={new Date().getFullYear()}
              value={formData.anniversaryDate}
              onChange={(v) => setFormData((prev) => ({ ...prev, anniversaryDate: v }))}
            />
          </div>
        </div>
      </div>
    </div>
  );

  if (loading) {
    return (
      <PageSkeleton variant="list" />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Proveedores</h1>
          <p className="text-muted-foreground mt-1">Gestiona tus proveedores de servicios</p>
        </div>
        {can('proveedores', 'create') && (<Button data-tour="page-action"
          onClick={openCreateModal}
          variant="gradient"
        >
          <Plus className="w-4 h-4 mr-2" />
          Nuevo Proveedor
        </Button>)}
      </div>

      <Card className="p-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
          <Input data-tour="page-filters"
            key={searchKey}
            type="search"
            autoComplete="off"
            placeholder="Buscar por nombre, email, teléfono o tipo..."
            defaultValue={searchTerm}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="pl-10"
          />
        </div>
        <div className="mt-3 flex flex-col sm:flex-row sm:flex-wrap gap-3">
          <Select value={typeFilter || 'all'} onValueChange={(v) => { setTypeFilter(v === 'all' ? '' : v); setCurrentPage(1); }}>
            <SelectTrigger className="w-full sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los tipos</SelectItem>
              {SERVICE_TYPES.map((t) => (
                <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <CreatorFilter options={creatorOptions} value={creatorFilter} onChange={(v) => { setCreatorFilter(v); setCurrentPage(1); }} />
          <SortSelect options={SUPPLIER_SORT_OPTIONS} sort={sort} onChange={(v) => { setSort(v); setCurrentPage(1); }} />
        </div>
      </Card>

      <Card className={refreshingClass(refreshing)}>
        {/* Mobile/tablet: stacked cards (no horizontal scroll) */}
        <div data-tour="page-list" className="lg:hidden divide-y divide-border">
          {suppliers.length > 0 ? (
            suppliers.map((supplier) => (
              <div key={supplier.id} className={`p-4 space-y-2 ${live.isHighlighted(supplier.id) ? 'live-highlight' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <SupplierLogo name={supplier.name} logo={supplier.logo} />
                    <div className="min-w-0">
                      <p className="font-medium truncate">{supplier.name}</p>
                      <p className="text-sm text-muted-foreground">{supplier.phone}</p>
                    </div>
                  </div>
                  <CreatorHistoryButton entity="suppliers" entityId={supplier.id} creatorName={supplier.creatorName} size="sm" />
                </div>
                <div className="flex items-center justify-between">
                  <Badge variant="secondary" className={SERVICE_COLORS[supplier.serviceType] || SERVICE_COLORS.OTRO}>
                    {getServiceLabel(supplier.serviceType)}
                  </Badge>
                  <div className="flex gap-2">
                    {can('proveedores', 'edit') && (<Button variant="outline" size="sm" onClick={() => openEditModal(supplier)}>
                      <Edit className="w-4 h-4" />
                    </Button>)}
                    {can('proveedores', 'delete') && (<Button
                      variant="outline"
                      size="sm"
                      className="text-red-600 hover:text-red-700 hover:bg-red-50"
                      onClick={() => openDeleteDialog(supplier)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>)}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <EmptyState icon={Truck} title={searchTerm ? 'Sin resultados' : 'Aún no hay proveedores'} description={searchTerm ? `No hay proveedores que coincidan con "${searchTerm}".` : 'Registra hoteles, aerolíneas y transportistas para controlar lo que les debes por cada venta.'} action={searchTerm ? <Button variant="outline" onClick={() => setSearchTerm('')}>Limpiar búsqueda</Button> : can('proveedores', 'create') ? <Button variant="gradient" onClick={openCreateModal}><Plus className="w-4 h-4 mr-2" />Nuevo proveedor</Button> : undefined} />
          )}
        </div>

        {/* Desktop/tablet-landscape: full table */}
        <div data-tour="page-list" className="hidden lg:block">
          <Table>
            <TableHeader>
              <TableRow>
                <SortableHead label="Nombre" field="name" sort={sort} onSort={onSort} />
                <SortableHead label="Teléfono" field="phone" sort={sort} onSort={onSort} />
                <SortableHead label="Email" field="email" sort={sort} onSort={onSort} />
                <SortableHead label="Tipo de Servicio" field="serviceType" sort={sort} onSort={onSort} />
                <SortableHead label="Creado por" field="createdBy" sort={sort} onSort={onSort} className="text-center" />
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {suppliers.length > 0 ? (
                suppliers.map((supplier) => (
                  <TableRow key={supplier.id} className={live.isHighlighted(supplier.id) ? 'live-highlight' : undefined}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-3">
                        <SupplierLogo name={supplier.name} logo={supplier.logo} />
                        {supplier.name}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">{supplier.phone}</TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{supplier.email || '—'}</TableCell>
                    <TableCell>
                      <Badge variant="secondary" className={SERVICE_COLORS[supplier.serviceType] || SERVICE_COLORS.OTRO}>
                        {getServiceLabel(supplier.serviceType)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-center">
                      <CreatorHistoryButton entity="suppliers" entityId={supplier.id} creatorName={supplier.creatorName} />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        {can('proveedores', 'edit') && (<Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditModal(supplier)}
                        >
                          <Edit className="w-4 h-4" />
                        </Button>)}
                        {can('proveedores', 'delete') && (<Button
                          variant="outline"
                          size="sm"
                          className="text-red-600 hover:text-red-700 hover:bg-red-50"
                          onClick={() => openDeleteDialog(supplier)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>)}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={6}><EmptyState icon={Truck} title={searchTerm ? 'Sin resultados' : 'Aún no hay proveedores'} description={searchTerm ? `No hay proveedores que coincidan con "${searchTerm}".` : 'Registra hoteles, aerolíneas y transportistas para controlar lo que les debes por cada venta.'} action={searchTerm ? <Button variant="outline" onClick={() => setSearchTerm('')}>Limpiar búsqueda</Button> : can('proveedores', 'create') ? <Button variant="gradient" onClick={openCreateModal}><Plus className="w-4 h-4 mr-2" />Nuevo proveedor</Button> : undefined} /></TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-4 border-t">
            <p className="text-sm text-muted-foreground">
              Mostrando {((currentPage - 1) * ITEMS_PER_PAGE) + 1} a{' '}
              {Math.min(currentPage * ITEMS_PER_PAGE, totalSuppliers)} de{' '}
              {totalSuppliers} proveedores
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter(page => {
                    if (totalPages <= 5) return true;
                    if (page === 1 || page === totalPages) return true;
                    if (Math.abs(page - currentPage) <= 1) return true;
                    return false;
                  })
                  .map((page, idx, arr) => (
                    <span key={page}>
                      {idx > 0 && arr[idx - 1] !== page - 1 && (
                        <span className="px-2 text-muted-foreground">...</span>
                      )}
                      <Button
                        variant={currentPage === page ? 'default' : 'outline'}
                        size="sm"
                        onClick={() => setCurrentPage(page)}
                        className="w-8"
                      >
                        {page}
                      </Button>
                    </span>
                  ))}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Create Modal */}
      {unsavedDialog}
      <Dialog open={isCreateModalOpen} onOpenChange={(o) => (o ? setIsCreateModalOpen(true) : guard(() => setIsCreateModalOpen(false)))}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Nuevo Proveedor</DialogTitle>
            <DialogDescription>
              Ingresa los datos del nuevo proveedor. Los campos marcados con * son obligatorios.
            </DialogDescription>
          </DialogHeader>
          {formFields}
          <DialogFooter>
            <Button variant="outline" onClick={() => guard(() => setIsCreateModalOpen(false))}>
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={isSubmitting}>
              {isSubmitting ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Guardando...</>
              ) : (
                'Crear Proveedor'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Modal */}
      <Dialog open={isEditModalOpen} onOpenChange={(o) => (o ? setIsEditModalOpen(true) : guard(() => setIsEditModalOpen(false)))}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Editar Proveedor</DialogTitle>
            <DialogDescription>
              Modifica los datos del proveedor. Los campos marcados con * son obligatorios.
            </DialogDescription>
          </DialogHeader>
          {formFields}
          <DialogFooter className="items-center">
            <UnsavedCount count={d.count} className="mr-auto" />
            <Button variant="outline" onClick={() => guard(() => setIsEditModalOpen(false))}>
              Cancelar
            </Button>
            <Button onClick={handleEdit} disabled={isSubmitting}>
              {isSubmitting ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Guardando...</>
              ) : (
                'Guardar Cambios'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar proveedor?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta accion no se puede deshacer. Se eliminara permanentemente a{' '}
              <span className="font-semibold">{selectedSupplier?.name}</span> y todos sus datos asociados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-red-600 hover:bg-red-700"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Eliminando...</>
              ) : (
                'Eliminar'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
