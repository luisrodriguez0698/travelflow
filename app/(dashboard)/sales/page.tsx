'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { ReservationCodes, reservationCodesOf } from '@/components/sales/reservation-codes';
import { PageHeader } from '@/components/page-header';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Plus, Search, Pencil, Trash2, ShoppingCart, Eye, Receipt, Users, UserCheck, X, Hotel } from 'lucide-react';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { PeriodSelect, SortableHead, SortSelect, useListSort } from '@/components/list-controls';
import { SaleLinkMenu } from '@/components/sale-link-menu';
import { SaleDeleteDialog } from '@/components/sale-delete-dialog';
import { RowActions } from '@/components/row-actions';
import { MultiSelectFilter } from '@/components/multi-select-filter';
import { DateRange } from 'react-day-picker';
import Link from 'next/link';
import dynamic from 'next/dynamic';

// Solo se usa al ver los cobros de una venta: se descarga cuando se abre
const SaleCollectionsDialog = dynamic(() => import('@/components/sale-collections-dialog').then((m) => m.SaleCollectionsDialog));
import { CreatorHistoryButton } from '@/components/record-history';
import { format, startOfMonth, endOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import { toast } from '@/lib/toast';
import { useCan } from '@/hooks/use-can';
import { PageSkeleton } from '@/components/skeletons';
import { EmptyState } from '@/components/empty-state';
import { useLiveList } from '@/hooks/use-live-list';
import { EntityLink } from '@/components/entity-link';
import { ServicesHover, type ServiceItem } from '@/components/sales/services-hover';

interface Client {
  id: string;
  fullName: string;
  phone: string | null;
  email?: string;
}

interface Season {
  id: string;
  name: string;
  color: string;
}

interface Destination {
  id: string;
  name: string;
  description: string;
  season?: Season | null;
}

interface Supplier {
  id: string;
  name: string;
  phone: string;
  serviceType: string;
}

interface Sale {
  id: string;
  clientId: string;
  destinationId?: string;
  totalPrice: number;
  netCost: number;
  paymentType: string;
  downPayment: number;
  numberOfPayments: number;
  saleDate: string;
  createdAt: string;
  status: string;
  notes?: string;
  departureDate?: string;
  returnDate?: string;
  priceAdult: number;
  priceChild: number;
  numAdults: number;
  numChildren: number;
  pricePerNight: number;
  numNights: number;
  freeChildren: number;
  supplierId?: string;
  supplierDeadline?: string;
  createdBy?: string;
  creatorName?: string;
  shareEnabled?: boolean;
  shareToken?: string | null;
  client: Client;
  destination?: Destination;
  supplier?: Supplier;
  reservationNumber?: string | null;
  hotel?: { id: string; name: string } | null;
  items?: (ServiceItem & { reservationNumber?: string | null; hotel?: { id: string; name: string } | null })[];
}

/** Hoteles de la venta (de sus servicios o el general). */
function hotelsOf(s: Sale): { id: string; name: string }[] {
  const map = new Map<string, string>();
  for (const i of s.items || []) if (i.hotel) map.set(i.hotel.id, i.hotel.name);
  if (s.hotel) map.set(s.hotel.id, s.hotel.name);
  return [...map.entries()].map(([id, name]) => ({ id, name }));
}

type SaleSortField = 'createdAt' | 'client' | 'departure' | 'paymentType' | 'total' | 'status' | 'agent';

const SALE_SORT_OPTIONS: { field: SaleSortField; label: string; ascLabel?: string; descLabel?: string }[] = [
  { field: 'createdAt', label: 'Fecha de creación', ascLabel: '(más antiguas)', descLabel: '(más recientes)' },
  { field: 'client', label: 'Cliente' },
  { field: 'departure', label: 'Salida', ascLabel: '(más próximas)', descLabel: '(más lejanas)' },
  { field: 'total', label: 'Total', ascLabel: '(menor a mayor)', descLabel: '(mayor a menor)' },
  { field: 'paymentType', label: 'Tipo' },
  { field: 'status', label: 'Estado' },
  { field: 'agent', label: 'Agente' },
];

export default function SalesPage() {
  const can = useCan();
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);

  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deletingSale, setDeletingSale] = useState<Sale | null>(null);
  // Cobros de una venta en ventana (sin entrar al detalle)
  const [collectionsSale, setCollectionsSale] = useState<{ id: string; clientName?: string | null } | null>(null);

  // Search and pagination
  const [folioSearch, setFolioSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Filter states
  const [dateRange, setDateRange] = useState<DateRange>({
    from: startOfMonth(new Date()),
    to: endOfMonth(new Date()),
  });
  // Clientes y hoteles: seleccion multiple, se aplican sobre la lista ya cargada
  const [filterClientIds, setFilterClientIds] = useState<string[]>([]);
  const [filterHotelIds, setFilterHotelIds] = useState<string[]>([]);
  const [filterAgentIds, setFilterAgentIds] = useState<string[]>([]);

  const fetchSales = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (dateRange.from) params.set('dateFrom', format(dateRange.from, 'yyyy-MM-dd'));
      if (dateRange.to) params.set('dateTo', format(dateRange.to, 'yyyy-MM-dd'));
      if (folioSearch.trim()) params.set('folio', folioSearch.trim());
      const res = await fetch(`/api/sales?${params.toString()}`);
      if (res.ok) setSales(await res.json());
    } catch {
      toast.error('No se pudieron cargar las ventas');
    }
  }, [dateRange, folioSearch]);

  // Tiempo real: si otro usuario cambia algo, la lista se actualiza sola
  const live = useLiveList('sales', () => { fetchSales(); });

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      await fetchSales();
      setLoading(false);
    };
    init();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    fetchSales();
    setCurrentPage(1);
  }, [dateRange]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setCurrentPage(1);
  }, [filterClientIds, filterHotelIds, filterAgentIds]);

  // Debounced folio search
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchSales();
      setCurrentPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [folioSearch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recarga despues de guardar o eliminar: la tabla se queda (sin esqueleto de toda la pantalla)
  const fetchData = async () => {
    await fetchSales();
  };

  // Opciones de los filtros: solo clientes y hoteles que aparecen en las ventas del periodo
  const clientOptions = (() => {
    const map = new Map<string, { id: string; label: string; keywords?: string; count: number }>();
    for (const s of sales) {
      if (!s.client) continue;
      const o = map.get(s.clientId) ?? { id: s.clientId, label: s.client.fullName, keywords: s.client.phone ?? '', count: 0 };
      o.count += 1;
      map.set(s.clientId, o);
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  })();
  const hotelOptions = (() => {
    const map = new Map<string, { id: string; label: string; count: number }>();
    for (const s of sales) {
      for (const h of hotelsOf(s)) {
        const o = map.get(h.id) ?? { id: h.id, label: h.name, count: 0 };
        o.count += 1;
        map.set(h.id, o);
      }
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  })();

  // Agente = a quien pertenece la venta ("none" = sin agente)
  const agentKey = (s: Sale) => s.createdBy || 'none';
  const agentOptions = (() => {
    const map = new Map<string, { id: string; label: string; count: number }>();
    for (const s of sales) {
      const id = agentKey(s);
      const o = map.get(id) ?? { id, label: s.creatorName || 'Sin agente', count: 0 };
      o.count += 1;
      map.set(id, o);
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  })();

  const filteredSales = sales.filter(
    (s) =>
      (filterClientIds.length === 0 || filterClientIds.includes(s.clientId)) &&
      (filterHotelIds.length === 0 || hotelsOf(s).some((h) => filterHotelIds.includes(h.id))) &&
      (filterAgentIds.length === 0 || filterAgentIds.includes(agentKey(s)))
  );

  // Orden de la lista (en el navegador: la lista ya viene completa del periodo)
  const { sorted: sortedSales, sort: saleSort, setSort: setSaleSort, toggle: toggleSaleSort } = useListSort<Sale, SaleSortField>(
    filteredSales,
    {
      createdAt: (s) => (s.createdAt ? new Date(s.createdAt) : null),
      client: (s) => s.client?.fullName,
      departure: (s) => (s.departureDate ? new Date(s.departureDate) : null),
      paymentType: (s) => (s.paymentType === 'CASH' ? 'Contado' : 'Crédito'),
      total: (s) => s.totalPrice,
      status: (s) => s.status,
      agent: (s) => s.creatorName,
    },
    { field: 'createdAt', dir: 'desc' }
  );
  const onSaleSort = (field: SaleSortField) => {
    toggleSaleSort(field);
    setCurrentPage(1);
  };

  const totalPages = Math.ceil(sortedSales.length / itemsPerPage);
  const paginatedSales = sortedSales.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const hasActiveFilters = filterClientIds.length > 0 || filterHotelIds.length > 0 || filterAgentIds.length > 0 || folioSearch.trim();

  const clearFilters = () => {
    setFilterClientIds([]);
    setFilterHotelIds([]);
    setFilterAgentIds([]);
    setFolioSearch('');
    setDateRange({ from: startOfMonth(new Date()), to: endOfMonth(new Date()) });
  };

  const formatDateStr = (date: string) => format(new Date(date), "d 'de' MMM, yyyy", { locale: es });

  const getStatusBadge = (status: string) => {
    const variants: Record<string, 'default' | 'secondary' | 'destructive'> = {
      ACTIVE: 'default', COMPLETED: 'secondary', CANCELLED: 'destructive',
    };
    const labels: Record<string, string> = {
      ACTIVE: 'Activa', COMPLETED: 'Completada', CANCELLED: 'Cancelada',
    };
    return <Badge variant={variants[status] || 'default'}>{labels[status] || status}</Badge>;
  };

  if (loading) {
    return (
      <PageSkeleton variant="list" />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title="Ventas"
        description="Tus ventas, abonos y lo que falta por cobrar"
        actions={
          can('ventas', 'create') && (
            <Button asChild data-tour="page-action" variant="gradient">
              <Link href="/sales/new">
                <Plus className="mr-1.5 h-4 w-4" />
                Nueva venta
              </Link>
            </Button>
          )
        }
      />

      {/* Filters */}
      <Card className="p-4">
        <div className="space-y-3">
          {/* Fechas: rango + periodo rapido */}
          <div className="flex flex-col sm:flex-row gap-3">
            <DateRangePicker value={dateRange} onChange={setDateRange} className="w-full sm:w-auto" />
            <PeriodSelect value={dateRange} onChange={setDateRange} />
          </div>
          {/* Folio + filtros: en computadora en una sola fila (buscador compacto); en iPad/celular, buscador a lo ancho */}
          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative w-full lg:w-56 lg:shrink-0">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
              <Input data-tour="page-filters"
                placeholder="Folio o reservación..."
                value={folioSearch}
                onChange={(e) => setFolioSearch(e.target.value)}
                className="pl-10 h-9"
              />
            </div>
          {/* Cliente, orden y limpiar */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
            {/* Clientes y hoteles (seleccion multiple) */}
            <MultiSelectFilter
              label="Cliente"
              icon={Users}
              options={clientOptions}
              value={filterClientIds}
              onChange={setFilterClientIds}
              placeholder="Buscar cliente…"
            />
            <MultiSelectFilter
              label="Hotel"
              icon={Hotel}
              options={hotelOptions}
              value={filterHotelIds}
              onChange={setFilterHotelIds}
              placeholder="Buscar hotel…"
              emptyText="No hay hoteles en estas ventas"
            />
            <MultiSelectFilter
              label="Agente"
              icon={UserCheck}
              options={agentOptions}
              value={filterAgentIds}
              onChange={setFilterAgentIds}
              placeholder="Buscar agente…"
            />
            <SortSelect
              options={SALE_SORT_OPTIONS}
              sort={saleSort}
              onChange={(v) => {
                setSaleSort(v);
                setCurrentPage(1);
              }}
            />
            {/* Clear filters */}
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters} className="text-muted-foreground">
                <X className="w-4 h-4 mr-1" />
                Limpiar filtros
              </Button>
            )}
          </div>
          </div>
        </div>
      </Card>

      {/* Table */}
      {sales.length > 0 ? (
        <Card>
          {sortedSales.length === 0 && (
            <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
              Ninguna venta coincide con los filtros.
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Limpiar filtros
              </Button>
            </div>
          )}
          {/* Mobile/tablet: stacked cards (no horizontal scroll) */}
          <div data-tour="page-list" className="lg:hidden divide-y divide-border">
            {paginatedSales.map((sale) => (
              <div key={sale.id} className={`p-4 space-y-3 ${live.isHighlighted(sale.id) ? 'live-highlight' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <EntityLink kind="sale" id={sale.id} showIcon className="font-mono text-xs text-blue-700 dark:text-blue-300">
                        {sale.id.slice(-8).toUpperCase()}
                      </EntityLink>
                      <ReservationCodes codes={reservationCodesOf(sale)} prefix="Res." />
                      <Badge variant={sale.paymentType === 'CASH' ? 'default' : 'secondary'}>
                        {sale.paymentType === 'CASH' ? 'Contado' : 'Crédito'}
                      </Badge>
                    </div>
                    <p className="font-medium truncate">
                      {sale.clientId ? <EntityLink kind="client" id={sale.clientId}>{sale.client?.fullName}</EntityLink> : sale.client?.fullName}
                    </p>
                  </div>
                  {getStatusBadge(sale.status)}
                </div>

                {/* Que incluye: al tocar abre el detalle de cada servicio */}
                {(sale.items?.length ?? 0) > 0 && <ServicesHover items={sale.items || []} summary />}

                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <span>Salida: {sale.departureDate ? formatDateStr(sale.departureDate) : '—'}</span>
                  <span>{sale.createdAt ? format(new Date(sale.createdAt), "d MMM yyyy", { locale: es }) : '—'}</span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-lg font-semibold text-green-600">
                    ${sale.totalPrice?.toLocaleString('es-MX')}
                  </span>
                  <CreatorHistoryButton entity="sales" entityId={sale.id} creatorName={sale.creatorName} size="sm" />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <SaleLinkMenu saleId={sale.id} active={!!sale.shareEnabled && !!sale.shareToken} onChanged={fetchSales} />
                  <Link href={`/sales/${sale.id}`}>
                    <Button size="sm" variant="outline"><Eye className="w-4 h-4 mr-1" />Ver</Button>
                  </Link>
                  <RowActions
                    actions={[
                      { label: 'Ver cobros', icon: Receipt, onSelect: () => setCollectionsSale({ id: sale.id, clientName: sale.client?.fullName }) },
                      { label: 'Editar', icon: Pencil, href: `/sales/${sale.id}/edit`, hidden: !can('ventas', 'edit') },
                      {
                        label: 'Eliminar',
                        icon: Trash2,
                        destructive: true,
                        separator: true,
                        hidden: !can('ventas', 'delete'),
                        onSelect: () => { setDeletingSale(sale); setIsDeleteModalOpen(true); },
                      },
                    ]}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Desktop/tablet-landscape: full table */}
          <div data-tour="page-list" className="hidden lg:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Folio</TableHead>
                <TableHead>Reservación</TableHead>
                <SortableHead label="Fecha Creación" field="createdAt" sort={saleSort} onSort={onSaleSort} />
                <SortableHead label="Cliente" field="client" sort={saleSort} onSort={onSaleSort} />
                <TableHead>Servicios</TableHead>
                <SortableHead label="Salida" field="departure" sort={saleSort} onSort={onSaleSort} />
                <SortableHead label="Tipo" field="paymentType" sort={saleSort} onSort={onSaleSort} />
                <SortableHead label="Total" field="total" sort={saleSort} onSort={onSaleSort} className="text-right" />
                <SortableHead label="Estado" field="status" sort={saleSort} onSort={onSaleSort} />
                <SortableHead label="Agente" field="agent" sort={saleSort} onSort={onSaleSort} className="text-center" />
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedSales.map((sale) => (
                <TableRow key={sale.id} className={live.isHighlighted(sale.id) ? 'live-highlight' : undefined}>
                  <TableCell>
                    <EntityLink kind="sale" id={sale.id} showIcon className="font-mono text-xs text-blue-700 dark:text-blue-300">
                      {sale.id.slice(-8).toUpperCase()}
                    </EntityLink>
                  </TableCell>
                  <TableCell>
                    {(() => {
                      const codes = reservationCodesOf(sale);
                      if (!codes.length) return <span className="text-sm text-muted-foreground">—</span>;
                      return <ReservationCodes codes={codes} className="max-w-[11rem] whitespace-nowrap" />;
                    })()}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                    {sale.createdAt ? format(new Date(sale.createdAt), "d MMM yyyy", { locale: es }) : '—'}
                  </TableCell>
                  <TableCell className="font-medium">
                    {sale.clientId ? <EntityLink kind="client" id={sale.clientId}>{sale.client?.fullName}</EntityLink> : sale.client?.fullName}
                  </TableCell>
                  <TableCell>
                    {/* Al pasar el mouse: el detalle de cada servicio */}
                    <ServicesHover items={sale.items || []} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {sale.departureDate ? formatDateStr(sale.departureDate) : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  <TableCell>
                    <Badge variant={sale.paymentType === 'CASH' ? 'default' : 'secondary'}>
                      {sale.paymentType === 'CASH' ? 'Contado' : 'Crédito'}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums text-green-600 dark:text-green-400">
                    ${sale.totalPrice?.toLocaleString('es-MX')}
                  </TableCell>
                  <TableCell>{getStatusBadge(sale.status)}</TableCell>
                  <TableCell className="text-center">
                    <CreatorHistoryButton entity="sales" entityId={sale.id} creatorName={sale.creatorName} />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <SaleLinkMenu saleId={sale.id} active={!!sale.shareEnabled && !!sale.shareToken} onChanged={fetchSales} />
                      <RowActions
                        actions={[
                          { label: 'Ver detalle', icon: Eye, href: `/sales/${sale.id}` },
                          { label: 'Ver cobros', icon: Receipt, onSelect: () => setCollectionsSale({ id: sale.id, clientName: sale.client?.fullName }) },
                          { label: 'Editar', icon: Pencil, href: `/sales/${sale.id}/edit`, hidden: !can('ventas', 'edit') },
                          {
                            label: 'Eliminar',
                            icon: Trash2,
                            destructive: true,
                            separator: true,
                            hidden: !can('ventas', 'delete'),
                            onSelect: () => { setDeletingSale(sale); setIsDeleteModalOpen(true); },
                          },
                        ]}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
          {totalPages > 1 && (
            <div className="flex justify-between items-center p-4 border-t">
              <p className="text-sm text-muted-foreground">
                Mostrando {(currentPage - 1) * itemsPerPage + 1} - {Math.min(currentPage * itemsPerPage, sales.length)} de {sales.length}
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={currentPage === 1} onClick={() => setCurrentPage((p) => p - 1)}>Anterior</Button>
                <Button size="sm" variant="outline" disabled={currentPage === totalPages} onClick={() => setCurrentPage((p) => p + 1)}>Siguiente</Button>
              </div>
            </div>
          )}
        </Card>
      ) : (
        <Card><EmptyState icon={ShoppingCart} title="Aún no hay ventas" description="Registra tu primera venta: elige al cliente, agrega los servicios y define la forma de pago." action={can('ventas', 'create') ? <Link href="/sales/new"><Button variant="gradient"><Plus className="w-4 h-4 mr-2" />Nueva venta</Button></Link> : undefined} /></Card>
      )}

      {/* ===== DELETE: muestra y anula el dinero ligado ===== */}
      <SaleDeleteDialog
        saleId={isDeleteModalOpen ? deletingSale?.id ?? null : null}
        clientName={deletingSale?.client?.fullName}
        onOpenChange={(o) => {
          setIsDeleteModalOpen(o);
          if (!o) setDeletingSale(null);
        }}
        onDeleted={fetchData}
      />

      <SaleCollectionsDialog sale={collectionsSale} onOpenChange={(o) => !o && setCollectionsSale(null)} onChanged={fetchSales} />
    </div>
  );
}
