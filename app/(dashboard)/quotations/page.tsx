'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/page-header';
import { playConvertAnimation } from '@/components/convert-celebration';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Plus, Search, Pencil, Trash2, FileText, Loader2, Eye, Check, ChevronsUpDown, ShoppingCart, X, Presentation, Link2 } from 'lucide-react';
import { RowActions, type RowAction } from '@/components/row-actions';
import { QuoteLinkDialog } from '@/components/quote-link-dialog';
import { QuotePresentationOverlay } from '@/components/presentation/present-quote';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { PeriodSelect, SortableHead, SortSelect, useListSort } from '@/components/list-controls';
import { DateRange } from 'react-day-picker';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CreatorHistoryButton } from '@/components/record-history';
import { format, isPast, differenceInDays, startOfMonth, endOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import { toast } from '@/lib/toast';
import { useCan } from '@/hooks/use-can';
import { InitialPaymentAccount } from '@/components/initial-payment-account';
import { DEFAULT_PAYMENT_METHOD } from '@/lib/payment-methods';
import { SupplierAllocation, useSupplierDebts, type AllocationValue } from '@/components/supplier-allocation';
import { PageSkeleton } from '@/components/skeletons';
import { EmptyState } from '@/components/empty-state';
import { useLiveList } from '@/hooks/use-live-list';
import { EntityLink } from '@/components/entity-link';

interface Client { id: string; fullName: string; phone: string | null; email?: string; }
interface Season { id: string; name: string; color: string; }
interface Destination { id: string; name: string; description: string; season?: Season | null; }
interface Supplier { id: string; name: string; phone: string; serviceType: string; }

interface Quotation {
  id: string;
  clientId: string;
  destinationId?: string;
  totalPrice: number;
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
  expirationDate?: string;
  creatorName?: string;
  client: Client;
  destination?: Destination;
  supplier?: Supplier;
}

type QuoteSortField = 'createdAt' | 'client' | 'destination' | 'departure' | 'paymentType' | 'total' | 'expiration' | 'agent';

const QUOTE_SORT_OPTIONS: { field: QuoteSortField; label: string; ascLabel?: string; descLabel?: string }[] = [
  { field: 'createdAt', label: 'Fecha de creación', ascLabel: '(más antiguas)', descLabel: '(más recientes)' },
  { field: 'client', label: 'Cliente' },
  { field: 'destination', label: 'Destino' },
  { field: 'departure', label: 'Salida', ascLabel: '(más próximas)', descLabel: '(más lejanas)' },
  { field: 'expiration', label: 'Expiración', ascLabel: '(vencen antes)', descLabel: '(vencen después)' },
  { field: 'total', label: 'Total', ascLabel: '(menor a mayor)', descLabel: '(mayor a menor)' },
  { field: 'paymentType', label: 'Tipo' },
  { field: 'agent', label: 'Agente' },
];

/** Dinero que entra al convertir: anticipo (credito) o total (contado) */
const initialOf = (q: { paymentType: string; totalPrice: number; downPayment: number }) =>
  q.paymentType === 'CASH' ? q.totalPrice : q.downPayment || 0;

type CatalogKind = 'clients' | 'destinations' | 'suppliers';
const CATALOG_URL: Record<CatalogKind, string> = {
  clients: '/api/clients?all=true',
  destinations: '/api/destinations',
  suppliers: '/api/suppliers?all=true',
};

export default function QuotationsPage() {
  const can = useCan();
  const router = useRouter();
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isConvertModalOpen, setIsConvertModalOpen] = useState(false);
  const [deletingQuotation, setDeletingQuotation] = useState<Quotation | null>(null);
  // Presentacion (pantalla completa encima de la lista) y link del cliente desde el menu de cada fila
  const [presentingId, setPresentingId] = useState<string | null>(null);
  const [linkQuoteId, setLinkQuoteId] = useState<string | null>(null);
  const rowActions = (q: Quotation, withView: boolean): RowAction[] => [
    { label: 'Ver detalle', icon: Eye, href: `/quotations/${q.id}`, hidden: !withView },
    { label: 'Presentar', icon: Presentation, onSelect: () => setPresentingId(q.id) },
    { label: 'Link para el cliente', icon: Link2, onSelect: () => setLinkQuoteId(q.id) },
    { label: 'Editar', icon: Pencil, href: `/quotations/${q.id}/edit`, hidden: !can('cotizaciones', 'edit'), separator: true },
    {
      label: 'Convertir a venta',
      icon: ShoppingCart,
      hidden: !(can('cotizaciones', 'edit') && can('ventas', 'create')),
      onSelect: () => {
        setConvertingQuotation(q);
        setIsConvertModalOpen(true);
      },
    },
    {
      label: 'Eliminar',
      icon: Trash2,
      destructive: true,
      separator: true,
      hidden: !can('cotizaciones', 'delete'),
      onSelect: () => {
        setDeletingQuotation(q);
        setIsDeleteModalOpen(true);
      },
    },
  ];
  const [convertingQuotation, setConvertingQuotation] = useState<Quotation | null>(null);
  const [convertBankAccountId, setConvertBankAccountId] = useState('');
  const [convertNote, setConvertNote] = useState('');
  const [convertMethod, setConvertMethod] = useState<string>(DEFAULT_PAYMENT_METHOD);
  const convertDebts = useSupplierDebts(convertingQuotation?.id, isConvertModalOpen);
  const [convertAllocations, setConvertAllocations] = useState<AllocationValue[]>([]);

  const [folioSearch, setFolioSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Filter states
  const [dateRange, setDateRange] = useState<DateRange>({
    from: startOfMonth(new Date()),
    to: endOfMonth(new Date()),
  });
  const [filterClientId, setFilterClientId] = useState('');
  const [filterDestinationId, setFilterDestinationId] = useState('');
  const [filterSupplierId, setFilterSupplierId] = useState('');
  const [filterClientOpen, setFilterClientOpen] = useState(false);
  const [filterDestinationOpen, setFilterDestinationOpen] = useState(false);
  const [filterSupplierOpen, setFilterSupplierOpen] = useState(false);

  const fetchQuotations = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (dateRange.from) params.set('dateFrom', format(dateRange.from, 'yyyy-MM-dd'));
      if (dateRange.to) params.set('dateTo', format(dateRange.to, 'yyyy-MM-dd'));
      if (filterClientId) params.set('clientId', filterClientId);
      if (filterDestinationId) params.set('destinationId', filterDestinationId);
      if (filterSupplierId) params.set('supplierId', filterSupplierId);
      if (folioSearch.trim()) params.set('folio', folioSearch.trim());
      const res = await fetch(`/api/quotations?${params.toString()}`);
      if (res.ok) setQuotations(await res.json());
    } catch {
      toast.error('No se pudieron cargar las cotizaciones');
    }
  }, [dateRange, filterClientId, filterDestinationId, filterSupplierId, folioSearch]);

  // Tiempo real: si otro usuario cambia algo, la lista se actualiza sola
  const live = useLiveList('quotations', () => { fetchQuotations(); });

  // Catalogos de los filtros (cliente, destino, proveedor): cada uno se descarga la
  // primera vez que se abre su filtro (o al pasar el mouse por el boton), no al entrar.
  const catalogsRequested = useRef(new Set<CatalogKind>());
  const [catalogsLoading, setCatalogsLoading] = useState<Partial<Record<CatalogKind, boolean>>>({});
  const loadCatalog = useCallback(async (kind: CatalogKind) => {
    if (catalogsRequested.current.has(kind)) return;
    catalogsRequested.current.add(kind);
    setCatalogsLoading((p) => ({ ...p, [kind]: true }));
    try {
      const res = await fetch(CATALOG_URL[kind]);
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (kind === 'clients') setClients(data);
      else if (kind === 'destinations') setDestinations(data);
      else setSuppliers(data);
    } catch {
      catalogsRequested.current.delete(kind); // se reintenta al volver a abrir el filtro
    } finally {
      setCatalogsLoading((p) => ({ ...p, [kind]: false }));
    }
  }, []);
  const catalogProps = (kind: CatalogKind) => ({ onPointerEnter: () => loadCatalog(kind), onFocus: () => loadCatalog(kind) });

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      await fetchQuotations();
      setLoading(false);
    };
    init();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    fetchQuotations();
    setCurrentPage(1);
  }, [dateRange, filterClientId, filterDestinationId, filterSupplierId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchQuotations();
      setCurrentPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [folioSearch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recarga despues de guardar o eliminar: la tabla se queda (sin esqueleto de toda la pantalla)
  const fetchData = async () => {
    catalogsRequested.current.clear(); // puede haber clientes nuevos: los filtros se vuelven a pedir al abrirlos
    await fetchQuotations();
  };

  // Orden de la lista (en el navegador: la lista ya viene completa del periodo)
  const { sorted: sortedQuotations, sort: quoteSort, setSort: setQuoteSort, toggle: toggleQuoteSort } = useListSort<Quotation, QuoteSortField>(
    quotations,
    {
      createdAt: (q) => (q.createdAt ? new Date(q.createdAt) : null),
      client: (q) => q.client?.fullName,
      destination: (q) => q.destination?.name,
      departure: (q) => (q.departureDate ? new Date(q.departureDate) : null),
      paymentType: (q) => (q.paymentType === 'CASH' ? 'Contado' : 'Crédito'),
      total: (q) => q.totalPrice,
      expiration: (q) => (q.expirationDate ? new Date(q.expirationDate) : null),
      agent: (q) => q.creatorName,
    },
    { field: 'createdAt', dir: 'desc' }
  );
  const onQuoteSort = (field: QuoteSortField) => {
    toggleQuoteSort(field);
    setCurrentPage(1);
  };

  const totalPages = Math.ceil(sortedQuotations.length / itemsPerPage);
  const paginatedQuotations = sortedQuotations.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const hasActiveFilters = filterClientId || filterDestinationId || filterSupplierId || folioSearch.trim();

  const clearFilters = () => {
    setFilterClientId('');
    setFilterDestinationId('');
    setFilterSupplierId('');
    setFolioSearch('');
    setDateRange({ from: startOfMonth(new Date()), to: endOfMonth(new Date()) });
  };

  const handleDelete = async () => {
    if (!deletingQuotation) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/quotations/${deletingQuotation.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Error deleting');
      toast.success('Cotización eliminada');
      setIsDeleteModalOpen(false);
      setDeletingQuotation(null);
      fetchData();
    } catch {
      toast.error('No se pudo eliminar la cotización');
    } finally {
      setSaving(false);
    }
  };

  const handleConvert = async () => {
    if (!convertingQuotation) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/quotations/${convertingQuotation.id}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bankAccountId: convertBankAccountId || null, supplierAllocations: convertBankAccountId ? convertAllocations : [], initialPaymentNote: convertBankAccountId ? convertNote : null, initialPaymentMethod: convertBankAccountId ? convertMethod : null }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '');
      setIsConvertModalOpen(false);
      // La cotizacion gira y se vuelve pase de abordar; despues se abre la venta
      await playConvertAnimation({
        clientName: convertingQuotation.client?.fullName,
        folio: convertingQuotation.id.slice(-8).toUpperCase(),
        total: convertingQuotation.totalPrice,
      });
      toast.success('Cotización convertida a venta');
      router.push(`/sales/${convertingQuotation.id}`);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo convertir la cotización');
    } finally {
      setSaving(false);
    }
  };

  const formatDateStr = (date: string) => format(new Date(date), "d 'de' MMM, yyyy", { locale: es });

  const getExpirationBadge = (expirationDate?: string) => {
    if (!expirationDate) return <span className="text-sm text-muted-foreground">Sin fecha</span>;
    const expDate = new Date(expirationDate);
    const expired = isPast(expDate);
    const daysLeft = differenceInDays(expDate, new Date());

    if (expired) return <Badge variant="destructive">Vencida</Badge>;
    if (daysLeft <= 3) return <Badge className="bg-orange-500 hover:bg-orange-600">{formatDateStr(expirationDate)}</Badge>;
    return <Badge className="bg-green-600 hover:bg-green-700">{formatDateStr(expirationDate)}</Badge>;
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
        title="Cotizaciones"
        description="Tus cotizaciones y borradores"
        actions={
          can('cotizaciones', 'create') && (
            <Button asChild data-tour="page-action" className="bg-gradient-to-r from-amber-500 to-orange-500 text-white hover:from-amber-600 hover:to-orange-600">
              <Link href="/quotations/new">
                <Plus className="mr-1.5 h-4 w-4" />
                Nueva cotización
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
            <Input data-tour="page-filters" placeholder="Buscar folio..." value={folioSearch} onChange={(e) => setFolioSearch(e.target.value)} className="pl-10 h-9" />
          </div>
          {/* Cliente, destino, proveedor, orden y limpiar */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
            <Popover open={filterClientOpen} onOpenChange={(o) => { if (o) loadCatalog('clients'); setFilterClientOpen(o); }}>
              <PopoverTrigger asChild>
                <Button {...catalogProps('clients')} variant="outline" size="sm" className={cn('justify-between gap-2 w-full sm:w-auto sm:min-w-[160px] h-9', filterClientId && 'border-blue-500 bg-blue-50 dark:bg-blue-950/20')}>
                  <span className="truncate max-w-[120px]">{filterClientId ? clients.find((c) => c.id === filterClientId)?.fullName || 'Cliente' : 'Cliente'}</span>
                  {filterClientId ? <X className="h-3 w-3 shrink-0 opacity-50 hover:opacity-100" onClick={(e) => { e.stopPropagation(); setFilterClientId(''); }} /> : <ChevronsUpDown className="h-3 w-3 shrink-0 opacity-50" />}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[250px] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Buscar cliente..." />
                  <CommandList>
                    <CommandEmpty>{catalogsLoading.clients ? 'Cargando…' : 'No se encontraron clientes.'}</CommandEmpty>
                    <CommandGroup>
                      {clients.map((c) => (
                        <CommandItem key={c.id} value={`${c.fullName} ${c.phone}`} onSelect={() => { setFilterClientId(c.id); setFilterClientOpen(false); }}>
                          <Check className={cn('mr-2 h-4 w-4', filterClientId === c.id ? 'opacity-100' : 'opacity-0')} />
                          {c.fullName}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            <Popover open={filterDestinationOpen} onOpenChange={(o) => { if (o) loadCatalog('destinations'); setFilterDestinationOpen(o); }}>
              <PopoverTrigger asChild>
                <Button {...catalogProps('destinations')} variant="outline" size="sm" className={cn('justify-between gap-2 w-full sm:w-auto sm:min-w-[160px] h-9', filterDestinationId && 'border-blue-500 bg-blue-50 dark:bg-blue-950/20')}>
                  <span className="truncate max-w-[120px]">{filterDestinationId ? destinations.find((d) => d.id === filterDestinationId)?.name || 'Destino' : 'Destino'}</span>
                  {filterDestinationId ? <X className="h-3 w-3 shrink-0 opacity-50 hover:opacity-100" onClick={(e) => { e.stopPropagation(); setFilterDestinationId(''); }} /> : <ChevronsUpDown className="h-3 w-3 shrink-0 opacity-50" />}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[250px] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Buscar destino..." />
                  <CommandList>
                    <CommandEmpty>{catalogsLoading.destinations ? 'Cargando…' : 'No se encontraron destinos.'}</CommandEmpty>
                    <CommandGroup>
                      {destinations.map((d) => (
                        <CommandItem key={d.id} value={d.name} onSelect={() => { setFilterDestinationId(d.id); setFilterDestinationOpen(false); }}>
                          <Check className={cn('mr-2 h-4 w-4', filterDestinationId === d.id ? 'opacity-100' : 'opacity-0')} />
                          {d.name}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            <Popover open={filterSupplierOpen} onOpenChange={(o) => { if (o) loadCatalog('suppliers'); setFilterSupplierOpen(o); }}>
              <PopoverTrigger asChild>
                <Button {...catalogProps('suppliers')} variant="outline" size="sm" className={cn('justify-between gap-2 w-full sm:w-auto sm:min-w-[160px] h-9', filterSupplierId && 'border-blue-500 bg-blue-50 dark:bg-blue-950/20')}>
                  <span className="truncate max-w-[120px]">{filterSupplierId ? suppliers.find((s) => s.id === filterSupplierId)?.name || 'Proveedor' : 'Proveedor'}</span>
                  {filterSupplierId ? <X className="h-3 w-3 shrink-0 opacity-50 hover:opacity-100" onClick={(e) => { e.stopPropagation(); setFilterSupplierId(''); }} /> : <ChevronsUpDown className="h-3 w-3 shrink-0 opacity-50" />}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[250px] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Buscar proveedor..." />
                  <CommandList>
                    <CommandEmpty>{catalogsLoading.suppliers ? 'Cargando…' : 'No se encontraron proveedores.'}</CommandEmpty>
                    <CommandGroup>
                      {suppliers.map((s) => (
                        <CommandItem key={s.id} value={`${s.name} ${s.serviceType}`} onSelect={() => { setFilterSupplierId(s.id); setFilterSupplierOpen(false); }}>
                          <Check className={cn('mr-2 h-4 w-4', filterSupplierId === s.id ? 'opacity-100' : 'opacity-0')} />
                          {s.name}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            <SortSelect
              options={QUOTE_SORT_OPTIONS}
              sort={quoteSort}
              onChange={(v) => {
                setQuoteSort(v);
                setCurrentPage(1);
              }}
            />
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
      {quotations.length > 0 ? (
        <Card>
          {/* Mobile/tablet: stacked cards (no horizontal scroll) */}
          <div data-tour="page-list" className="lg:hidden divide-y divide-border">
            {paginatedQuotations.map((q) => (
              <div key={q.id} className={`p-4 space-y-3 ${live.isHighlighted(q.id) ? 'live-highlight' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <EntityLink kind="quote" id={q.id} showIcon className="font-mono text-xs text-violet-700 dark:text-violet-300">
                        {q.id.slice(-8).toUpperCase()}
                      </EntityLink>
                      <Badge variant={q.paymentType === 'CASH' ? 'default' : 'secondary'}>
                        {q.paymentType === 'CASH' ? 'Contado' : 'Crédito'}
                      </Badge>
                    </div>
                    <p className="font-medium truncate">
                      {q.clientId ? <EntityLink kind="client" id={q.clientId}>{q.client?.fullName}</EntityLink> : q.client?.fullName}
                    </p>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      {q.destination?.name || '—'}
                      {q.destination?.season && (
                        <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: q.destination.season.color }} title={q.destination.season.name} />
                      )}
                    </div>
                  </div>
                  {getExpirationBadge(q.expirationDate)}
                </div>

                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <span>Salida: {q.departureDate ? formatDateStr(q.departureDate) : '—'}</span>
                  <span>{q.createdAt ? format(new Date(q.createdAt), "d MMM yyyy", { locale: es }) : '—'}</span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-lg font-semibold text-green-600">
                    ${q.totalPrice?.toLocaleString('es-MX')}
                  </span>
                  <CreatorHistoryButton entity="quotations" entityId={q.id} creatorName={q.creatorName} size="sm" />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button size="sm" variant="outline" className="gap-1.5 text-indigo-600 dark:text-indigo-300" onClick={() => setPresentingId(q.id)}>
                    <Presentation className="w-4 h-4" />Presentar
                  </Button>
                  <Link href={`/quotations/${q.id}`}>
                    <Button size="sm" variant="outline"><Eye className="w-4 h-4 mr-1" />Ver</Button>
                  </Link>
                  <RowActions actions={rowActions(q, false)} />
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
                <SortableHead label="Fecha Creación" field="createdAt" sort={quoteSort} onSort={onQuoteSort} />
                <SortableHead label="Cliente" field="client" sort={quoteSort} onSort={onQuoteSort} />
                <SortableHead label="Destino" field="destination" sort={quoteSort} onSort={onQuoteSort} />
                <SortableHead label="Salida" field="departure" sort={quoteSort} onSort={onQuoteSort} />
                <SortableHead label="Tipo" field="paymentType" sort={quoteSort} onSort={onQuoteSort} />
                <SortableHead label="Total" field="total" sort={quoteSort} onSort={onQuoteSort} className="text-right" />
                <SortableHead label="Expiración" field="expiration" sort={quoteSort} onSort={onQuoteSort} />
                <SortableHead label="Agente" field="agent" sort={quoteSort} onSort={onQuoteSort} className="text-center" />
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedQuotations.map((q) => (
                <TableRow key={q.id} className={live.isHighlighted(q.id) ? 'live-highlight' : undefined}>
                  <TableCell>
                    <EntityLink kind="quote" id={q.id} showIcon className="font-mono text-xs text-violet-700 dark:text-violet-300">
                      {q.id.slice(-8).toUpperCase()}
                    </EntityLink>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                    {q.createdAt ? format(new Date(q.createdAt), "d MMM yyyy", { locale: es }) : '—'}
                  </TableCell>
                  <TableCell className="font-medium">
                    {q.clientId ? <EntityLink kind="client" id={q.clientId}>{q.client?.fullName}</EntityLink> : q.client?.fullName}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      {q.destination?.name || '—'}
                      {q.destination?.season && (
                        <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: q.destination.season.color }} title={q.destination.season.name} />
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{q.departureDate ? formatDateStr(q.departureDate) : <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell>
                    <Badge variant={q.paymentType === 'CASH' ? 'default' : 'secondary'}>
                      {q.paymentType === 'CASH' ? 'Contado' : 'Crédito'}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums text-green-600 dark:text-green-400">
                    ${q.totalPrice?.toLocaleString('es-MX')}
                  </TableCell>
                  <TableCell>{getExpirationBadge(q.expirationDate)}</TableCell>
                  <TableCell className="text-center">
                    <CreatorHistoryButton entity="quotations" entityId={q.id} creatorName={q.creatorName} />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <Button size="sm" variant="outline" title="Presentar al cliente" className="text-indigo-600 dark:text-indigo-300" onClick={() => setPresentingId(q.id)}>
                        <Presentation className="w-4 h-4" />
                      </Button>
                      <RowActions actions={rowActions(q, true)} />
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
                Mostrando {(currentPage - 1) * itemsPerPage + 1} - {Math.min(currentPage * itemsPerPage, quotations.length)} de {quotations.length}
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={currentPage === 1} onClick={() => setCurrentPage((p) => p - 1)}>Anterior</Button>
                <Button size="sm" variant="outline" disabled={currentPage === totalPages} onClick={() => setCurrentPage((p) => p + 1)}>Siguiente</Button>
              </div>
            </div>
          )}
        </Card>
      ) : (
        <Card><EmptyState icon={FileText} title="Aún no hay cotizaciones" description="Arma una propuesta para tu cliente, descárgala en PDF y conviértela en venta cuando acepte." action={can('cotizaciones', 'create') ? <Link href="/quotations/new"><Button variant="gradient"><Plus className="w-4 h-4 mr-2" />Nueva cotización</Button></Link> : undefined} /></Card>
      )}

      {/* ===== DELETE MODAL ===== */}
      <Dialog open={isDeleteModalOpen} onOpenChange={setIsDeleteModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Eliminar cotización?</DialogTitle>
            <DialogDescription>
              Esta acción no se puede deshacer. Se eliminará la cotización de <strong>{deletingQuotation?.client?.fullName}</strong>.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDeleteModalOpen(false)} disabled={saving}>Cancelar</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Eliminar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== CONVERT TO SALE MODAL ===== */}
      <Dialog open={isConvertModalOpen} onOpenChange={(open) => { setIsConvertModalOpen(open); if (!open) { setConvertBankAccountId(''); setConvertAllocations([]); setConvertNote(''); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Convertir a venta?</DialogTitle>
            <DialogDescription>
              Se convertirá la cotización de <strong>{convertingQuotation?.client?.fullName}</strong> en una venta.
              {convertingQuotation?.paymentType === 'CREDIT' && ' El plan de pagos se generará con fechas a partir de hoy.'}
            </DialogDescription>
          </DialogHeader>
          {convertingQuotation && (
            <div className="py-2">
              <InitialPaymentAccount
                amount={initialOf(convertingQuotation)}
                cash={convertingQuotation.paymentType === 'CASH'}
                value={convertBankAccountId}
                onChange={setConvertBankAccountId}
                note={convertNote}
                onNoteChange={setConvertNote}
                method={convertMethod}
                onMethodChange={setConvertMethod}
              />
              {convertBankAccountId && (
                <div className="mt-3">
                  <SupplierAllocation amount={initialOf(convertingQuotation)} debts={convertDebts} value={convertAllocations} onChange={setConvertAllocations} />
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsConvertModalOpen(false)} disabled={saving}>Cancelar</Button>
            <Button
              onClick={handleConvert}
              disabled={saving || (convertingQuotation !== null && initialOf(convertingQuotation) > 0 && !convertBankAccountId)}
              className="bg-green-600 hover:bg-green-700"
            >
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Convertir a Venta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {presentingId && <QuotePresentationOverlay quoteId={presentingId} onClose={() => setPresentingId(null)} />}
      {linkQuoteId && <QuoteLinkDialog quoteId={linkQuoteId} open onOpenChange={(open) => !open && setLinkQuoteId(null)} />}
    </div>
  );
}
