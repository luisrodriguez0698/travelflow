'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/page-header';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PhoneInput } from '@/components/ui/phone-input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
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
import { DatePicker } from '@/components/ui/date-picker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Switch } from '@/components/ui/switch';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Plus, Search, Pencil, Trash2, ShoppingCart, Loader2, Eye, Receipt, Users, UserCheck, Check, ChevronsUpDown, ChevronDown, DollarSign, X, Filter, Hotel, UserPlus, Plane, MapPin } from 'lucide-react';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { PeriodSelect, SortableHead, SortSelect, useListSort } from '@/components/list-controls';
import { SaleLinkMenu } from '@/components/sale-link-menu';
import { RowActions } from '@/components/row-actions';
import { MultiSelectFilter } from '@/components/multi-select-filter';
import { DateRange } from 'react-day-picker';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import type { BookingItemData } from '@/components/booking-items-form';
import dynamic from 'next/dynamic';

// Solo se usan al editar una venta o ver sus cobros: se descargan cuando se abren
const BookingItemsForm = dynamic(() => import('@/components/booking-items-form').then((m) => m.BookingItemsForm), {
  loading: () => <div className="h-40 w-full animate-pulse rounded-xl bg-muted/50" />,
});
const SaleCollectionsDialog = dynamic(() => import('@/components/sale-collections-dialog').then((m) => m.SaleCollectionsDialog));
import { CreatorHistoryButton } from '@/components/record-history';
import { format, startOfMonth, endOfMonth, subMonths, startOfYear } from 'date-fns';
import { es } from 'date-fns/locale';
import { useToast } from '@/hooks/use-toast';
import { useCan } from '@/hooks/use-can';
import { PageSkeleton } from '@/components/skeletons';
import { EmptyState } from '@/components/empty-state';
import { useLiveList } from '@/hooks/use-live-list';
import { EntityLink } from '@/components/entity-link';
import { checkRequired } from '@/lib/required-fields';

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

interface HotelOption { id: string; name: string; stars: number; diamonds: number; plan: string; roomType: string; }
interface Passenger { name: string; type: 'ADULT' | 'MINOR'; age: number | null; isHolder: boolean; }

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
  items?: { type: string; reservationNumber?: string | null; hotel?: { id: string; name: string } | null }[];
}

/** Numeros de reservacion de la venta (de sus servicios o el general). */
function reservationsOf(s: Sale): string[] {
  const all = [...(s.items || []).map((i) => i.reservationNumber), s.reservationNumber]
    .map((r) => (r ?? '').trim())
    .filter(Boolean);
  return [...new Set(all)];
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

interface FormData {
  clientId: string;
  destinationId: string;
  departureDate: Date | null;
  returnDate: Date | null;
  priceAdult: number;
  priceChild: number;
  numAdults: number;
  numChildren: number;
  pricePerNight: number;
  numNights: number;
  freeChildren: number;
  hasFreeChildren: boolean;
  totalPrice: number;
  paymentType: 'CASH' | 'CREDIT';
  downPayment: number;
  numberOfPayments: number;
  paymentFrequency: 'QUINCENAL' | 'MENSUAL';
  notes: string;
  supplierId: string;
  supplierDeadline: Date | null;
  hotelId: string;
  reservationNumber: string;
}

const initialFormData: FormData = {
  clientId: '',
  destinationId: '',
  departureDate: null,
  returnDate: null,
  priceAdult: 0,
  priceChild: 0,
  numAdults: 1,
  numChildren: 0,
  pricePerNight: 0,
  numNights: 0,
  freeChildren: 0,
  hasFreeChildren: false,
  totalPrice: 0,
  paymentType: 'CASH',
  downPayment: 0,
  numberOfPayments: 1,
  paymentFrequency: 'QUINCENAL',
  notes: '',
  supplierId: '',
  supplierDeadline: null,
  hotelId: '',
  reservationNumber: '',
};

export default function SalesPage() {
  const can = useCan();
  const { toast } = useToast();
  const [sales, setSales] = useState<Sale[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Main modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [deletingSale, setDeletingSale] = useState<Sale | null>(null);
  // Cobros de una venta en ventana (sin entrar al detalle)
  const [collectionsSale, setCollectionsSale] = useState<{ id: string; clientName?: string | null } | null>(null);
  const [formData, setFormData] = useState<FormData>(initialFormData);

  // Inline creation/edit modals
  const [showClientModal, setShowClientModal] = useState(false);
  const [showDestinationModal, setShowDestinationModal] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [editingDestinationId, setEditingDestinationId] = useState<string | null>(null);
  const [newClient, setNewClient] = useState({ fullName: '', phone: '', email: '' });
  const [newDestination, setNewDestination] = useState({ name: '', description: '', seasonId: '' });
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [newSupplier, setNewSupplier] = useState({ name: '', phone: '', email: '', serviceType: 'OTRO' });
  const [savingInline, setSavingInline] = useState(false);

  // Combobox open states
  const [clientComboOpen, setClientComboOpen] = useState(false);
  const [destinationComboOpen, setDestinationComboOpen] = useState(false);
  const [supplierComboOpen, setSupplierComboOpen] = useState(false);
  const [hotelComboOpen, setHotelComboOpen] = useState(false);
  const [pricingOpen, setPricingOpen] = useState(false);

  // Hotels, Passengers & Booking Items
  const [hotels, setHotels] = useState<HotelOption[]>([]);
  const [passengers, setPassengers] = useState<Passenger[]>([]);
  const [bookingItems, setBookingItems] = useState<BookingItemData[]>([]);
  const [newPassengerName, setNewPassengerName] = useState('');
  const [newPassengerType, setNewPassengerType] = useState<'ADULT' | 'MINOR'>('ADULT');
  const [newPassengerAge, setNewPassengerAge] = useState('');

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
      toast({ title: 'Error', description: 'No se pudieron cargar las ventas', variant: 'destructive' });
    }
  }, [dateRange, folioSearch, toast]);

  // Tiempo real: si otro usuario cambia algo, la lista se actualiza sola
  const live = useLiveList('sales', () => { fetchSales(); });

  const fetchCatalogs = useCallback(async () => {
    try {
      const [clientsRes, destRes, seasonsRes, suppRes] = await Promise.all([
        fetch('/api/clients?all=true'),
        fetch('/api/destinations'),
        fetch('/api/seasons'),
        fetch('/api/suppliers?all=true'),
      ]);
      if (clientsRes.ok) setClients(await clientsRes.json());
      if (destRes.ok) setDestinations(await destRes.json());
      if (seasonsRes.ok) setSeasons(await seasonsRes.json());
      if (suppRes.ok) setSuppliers(await suppRes.json());
    } catch {
      // catalogs fail silently
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      await Promise.all([fetchSales(), fetchCatalogs()]);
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

  // Fetch hotels when destination changes in the form
  useEffect(() => {
    if (formData.destinationId) {
      fetch(`/api/hotels?destinationId=${formData.destinationId}&all=true`)
        .then((r) => r.ok ? r.json() : [])
        .then(setHotels)
        .catch(() => setHotels([]));
    } else {
      setHotels([]);
    }
  }, [formData.destinationId]);

  const fetchData = async () => {
    setLoading(true);
    await Promise.all([fetchSales(), fetchCatalogs()]);
    setLoading(false);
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

  // Auto-calculate net cost and adjust total price if needed
  const calcNetCost = (d: FormData) => {
    const paidChildren = Math.max(0, d.numChildren - (d.hasFreeChildren ? d.freeChildren : 0));
    return (d.priceAdult * d.numAdults) + (d.priceChild * paidChildren) + (d.pricePerNight * d.numNights);
  };

  const recalcTotal = (data: Partial<FormData>) => {
    const d = { ...formData, ...data } as FormData;
    const nc = calcNetCost(d);
    const totalPrice = d.totalPrice < nc ? nc : d.totalPrice;
    return { ...d, totalPrice };
  };

  // Computed values
  const itemsCost = bookingItems.reduce((sum, item) => sum + (item.cost || 0), 0);
  const legacyNetCost = calcNetCost(formData);
  const netCost = bookingItems.length > 0 ? itemsCost : legacyNetCost;
  const profit = formData.totalPrice - netCost;
  const profitPercent = netCost > 0 ? ((profit / netCost) * 100) : 0;

  const openCreateModal = () => {
    setEditingSale(null);
    setFormData(initialFormData);
    setPassengers([]);
    setBookingItems([]);
    setIsModalOpen(true);
  };

  const openEditModal = (sale: Sale) => {
    setEditingSale(sale);
    setFormData({
      clientId: sale.clientId,
      destinationId: sale.destinationId || '',
      departureDate: sale.departureDate ? new Date(sale.departureDate) : null,
      returnDate: sale.returnDate ? new Date(sale.returnDate) : null,
      priceAdult: sale.priceAdult || 0,
      priceChild: sale.priceChild || 0,
      numAdults: sale.numAdults || 1,
      numChildren: sale.numChildren || 0,
      pricePerNight: sale.pricePerNight || 0,
      numNights: sale.numNights || 0,
      freeChildren: sale.freeChildren || 0,
      hasFreeChildren: (sale.freeChildren || 0) > 0,
      totalPrice: sale.totalPrice,
      paymentType: sale.paymentType as 'CASH' | 'CREDIT',
      downPayment: sale.downPayment,
      numberOfPayments: sale.numberOfPayments,
      notes: sale.notes || '',
      supplierId: sale.supplierId || '',
      supplierDeadline: sale.supplierDeadline ? new Date(sale.supplierDeadline) : null,
      hotelId: (sale as any).hotelId || '',
      paymentFrequency: ((sale as any).paymentFrequency as 'QUINCENAL' | 'MENSUAL') || 'QUINCENAL',
      reservationNumber: (sale as any).reservationNumber || '',
    });
    setPassengers((sale as any).passengers?.map((p: any) => ({
      name: p.name,
      type: p.type as 'ADULT' | 'MINOR',
      age: p.age,
      isHolder: p.isHolder,
    })) || []);
    setBookingItems(((sale as any).items || []).map((item: any) => ({
      id: item.id,
      type: item.type,
      description: item.description,
      cost: item.cost || 0,
      sortOrder: item.sortOrder || 0,
      hotelId: item.hotelId || undefined,
      serviceId: item.serviceId || undefined,
      roomType: item.roomType || undefined,
      numAdults: item.numAdults ?? undefined,
      numChildren: item.numChildren ?? undefined,
      freeChildren: item.freeChildren ?? undefined,
      pricePerNight: item.pricePerNight ?? undefined,
      numNights: item.numNights ?? undefined,
      plan: item.plan || undefined,
      airline: item.airline || undefined,
      flightNumber: item.flightNumber || undefined,
      origin: item.origin || undefined,
      flightDestination: item.flightDestination || undefined,
      departureTime: item.departureTime ? new Date(item.departureTime) : null,
      arrivalTime: item.arrivalTime ? new Date(item.arrivalTime) : null,
      flightClass: item.flightClass || undefined,
      direction: item.direction || undefined,
      tourName: item.tourName || undefined,
      tourDate: item.tourDate ? new Date(item.tourDate) : null,
      numPeople: item.numPeople ?? undefined,
      pricePerPerson: item.pricePerPerson ?? undefined,
    })));
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    if (!checkRequired()) return;
    if (!formData.clientId || !formData.destinationId) {
      toast({ title: 'Error', description: 'Selecciona un cliente y un destino', variant: 'destructive' });
      return;
    }
    if (formData.totalPrice <= 0) {
      toast({ title: 'Error', description: 'El precio total debe ser mayor a 0', variant: 'destructive' });
      return;
    }
    if (formData.paymentType === 'CREDIT' && formData.downPayment >= formData.totalPrice) {
      toast({ title: 'Error', description: 'El anticipo debe ser menor al precio total', variant: 'destructive' });
      return;
    }

    setSaving(true);
    try {
      const url = editingSale ? `/api/sales/${editingSale.id}` : '/api/sales';
      const method = editingSale ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: formData.clientId,
          destinationId: formData.destinationId,
          departureDate: formData.departureDate?.toISOString() || null,
          returnDate: formData.returnDate?.toISOString() || null,
          priceAdult: formData.priceAdult,
          priceChild: formData.priceChild,
          numAdults: formData.numAdults,
          numChildren: formData.numChildren,
          pricePerNight: formData.pricePerNight,
          numNights: formData.numNights,
          freeChildren: formData.hasFreeChildren ? formData.freeChildren : 0,
          totalPrice: formData.totalPrice,
          paymentType: formData.paymentType,
          downPayment: formData.downPayment,
          numberOfPayments: formData.numberOfPayments,
          notes: formData.notes || null,
          supplierId: formData.supplierId || null,
          supplierDeadline: formData.supplierDeadline ? formData.supplierDeadline.toISOString() : null,
          hotelId: formData.hotelId || null,
          reservationNumber: formData.reservationNumber || null,
          paymentFrequency: formData.paymentFrequency,
          passengers,
          items: bookingItems.map((item, idx) => ({
            ...item,
            sortOrder: idx,
            departureTime: item.departureTime?.toISOString() || null,
            arrivalTime: item.arrivalTime?.toISOString() || null,
            tourDate: item.tourDate instanceof Date ? item.tourDate.toISOString() : item.tourDate || null,
          })),
        }),
      });
      if (!res.ok) throw new Error('Error saving');
      toast({ title: 'Éxito', description: editingSale ? 'Venta actualizada' : 'Venta creada' });
      setIsModalOpen(false);
      fetchData();
    } catch {
      toast({ title: 'Error', description: 'No se pudo guardar la venta', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingSale) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/sales/${deletingSale.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Error deleting');
      toast({ title: 'Éxito', description: 'Venta eliminada' });
      setIsDeleteModalOpen(false);
      setDeletingSale(null);
      fetchData();
    } catch {
      toast({ title: 'Error', description: 'No se pudo eliminar la venta', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  // Inline client creation/edit
  const handleSaveClient = async () => {
    if (!checkRequired()) return;
    if (!newClient.fullName.trim()) {
      toast({ title: 'Error', description: 'El nombre es requerido', variant: 'destructive' });
      return;
    }
    setSavingInline(true);
    try {
      const isEdit = !!editingClientId;
      const url = isEdit ? `/api/clients/${editingClientId}` : '/api/clients';
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newClient),
      });
      if (res.ok) {
        if (isEdit) {
          setClients((prev) => prev.map((c) => c.id === editingClientId ? { ...c, ...newClient } : c));
          toast({ title: 'Cliente actualizado' });
        } else {
          const created = await res.json();
          setClients((prev) => [...prev, created]);
          setFormData((prev) => ({ ...prev, clientId: created.id }));
          toast({ title: 'Cliente creado' });
        }
        setShowClientModal(false);
        setEditingClientId(null);
        setNewClient({ fullName: '', phone: '', email: '' });
      } else {
        const data = await res.json();
        toast({ title: 'Error', description: data.error || 'Error al guardar cliente', variant: 'destructive' });
      }
    } catch {
      toast({ title: 'Error', description: 'Error de conexión', variant: 'destructive' });
    } finally {
      setSavingInline(false);
    }
  };

  const openEditClient = () => {
    const client = clients.find((c) => c.id === formData.clientId);
    if (!client) return;
    setEditingClientId(client.id);
    setNewClient({ fullName: client.fullName, phone: client.phone || '', email: client.email || '' });
    setShowClientModal(true);
  };

  // Inline destination creation/edit
  const handleSaveDestination = async () => {
    if (!checkRequired()) return;
    if (!newDestination.name.trim()) {
      toast({ title: 'Error', description: 'El nombre del destino es requerido', variant: 'destructive' });
      return;
    }
    setSavingInline(true);
    try {
      const isEdit = !!editingDestinationId;
      const url = isEdit ? `/api/destinations/${editingDestinationId}` : '/api/destinations';
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newDestination.name,
          description: newDestination.description,
          seasonId: newDestination.seasonId || null,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (isEdit) {
          setDestinations((prev) => prev.map((d) => d.id === editingDestinationId ? { ...d, ...data } : d));
          toast({ title: 'Destino actualizado' });
        } else {
          setDestinations((prev) => [...prev, data]);
          setFormData((prev) => ({ ...prev, destinationId: data.id }));
          toast({ title: 'Destino creado' });
        }
        setShowDestinationModal(false);
        setEditingDestinationId(null);
        setNewDestination({ name: '', description: '', seasonId: '' });
      } else {
        const errData = await res.json();
        toast({ title: 'Error', description: errData.error || 'Error al guardar destino', variant: 'destructive' });
      }
    } catch {
      toast({ title: 'Error', description: 'Error de conexión', variant: 'destructive' });
    } finally {
      setSavingInline(false);
    }
  };

  const openEditDestination = () => {
    const dest = destinations.find((d) => d.id === formData.destinationId);
    if (!dest) return;
    setEditingDestinationId(dest.id);
    setNewDestination({ name: dest.name, description: dest.description || '', seasonId: dest.season?.id || '' });
    setShowDestinationModal(true);
  };

  // Inline supplier creation/edit
  const handleSaveSupplier = async () => {
    if (!checkRequired()) return;
    if (!newSupplier.name.trim() || !newSupplier.phone.trim()) {
      toast({ title: 'Error', description: 'Nombre y teléfono son requeridos', variant: 'destructive' });
      return;
    }
    setSavingInline(true);
    try {
      const isEdit = !!editingSupplierId;
      const url = isEdit ? `/api/suppliers/${editingSupplierId}` : '/api/suppliers';
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSupplier),
      });
      if (res.ok) {
        if (isEdit) {
          setSuppliers((prev) => prev.map((s) => s.id === editingSupplierId ? { ...s, ...newSupplier } : s));
          toast({ title: 'Proveedor actualizado' });
        } else {
          const created = await res.json();
          setSuppliers((prev) => [...prev, created]);
          setFormData((prev) => ({ ...prev, supplierId: created.id }));
          toast({ title: 'Proveedor creado' });
        }
        setShowSupplierModal(false);
        setEditingSupplierId(null);
        setNewSupplier({ name: '', phone: '', email: '', serviceType: 'OTRO' });
      } else {
        const data = await res.json();
        toast({ title: 'Error', description: data.error || 'Error al guardar proveedor', variant: 'destructive' });
      }
    } catch {
      toast({ title: 'Error', description: 'Error de conexión', variant: 'destructive' });
    } finally {
      setSavingInline(false);
    }
  };

  const openEditSupplier = () => {
    const supplier = suppliers.find((s) => s.id === formData.supplierId);
    if (!supplier) return;
    setEditingSupplierId(supplier.id);
    setNewSupplier({ name: supplier.name, phone: supplier.phone || '', email: '', serviceType: supplier.serviceType || 'OTRO' });
    setShowSupplierModal(true);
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
                      {reservationsOf(sale).length > 0 && (
                        <span className="font-mono text-xs font-semibold">Res. {reservationsOf(sale).join(', ')}</span>
                      )}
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
                      const res = reservationsOf(sale);
                      if (!res.length) return <span className="text-sm text-muted-foreground">—</span>;
                      return (
                        <span className="whitespace-nowrap font-mono text-xs font-semibold" title={res.join(', ')}>
                          {res[0]}
                          {res.length > 1 && <span className="ml-1 font-sans font-normal text-muted-foreground">+{res.length - 1}</span>}
                        </span>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                    {sale.createdAt ? format(new Date(sale.createdAt), "d MMM yyyy", { locale: es }) : '—'}
                  </TableCell>
                  <TableCell className="font-medium">
                    {sale.clientId ? <EntityLink kind="client" id={sale.clientId}>{sale.client?.fullName}</EntityLink> : sale.client?.fullName}
                  </TableCell>
                  <TableCell>
                    {(() => {
                      const types = [...new Set((sale.items || []).map((i) => i.type))];
                      if (types.length === 0) return <span className="text-sm text-muted-foreground">—</span>;
                      return (
                        <div className="flex items-center gap-1">
                          {types.map((t) => (
                            <TooltipProvider key={t}>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="inline-flex items-center justify-center w-6 h-6 rounded bg-muted text-muted-foreground">
                                    {t === 'HOTEL' && <Hotel className="w-3.5 h-3.5" />}
                                    {t === 'FLIGHT' && <Plane className="w-3.5 h-3.5" />}
                                    {t === 'TOUR' && <MapPin className="w-3.5 h-3.5" />}
                                    {(t === 'TRANSFER' || t === 'OTHER') && <span className="text-[10px] font-medium">{t === 'TRANSFER' ? 'TX' : '+'}</span>}
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p>{t === 'HOTEL' ? 'Hotel' : t === 'FLIGHT' ? 'Vuelo' : t === 'TOUR' ? 'Tour' : t === 'TRANSFER' ? 'Traslado' : 'Otro'}</p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          ))}
                        </div>
                      );
                    })()}
                  </TableCell>
                  <TableCell>
                    {sale.departureDate ? formatDateStr(sale.departureDate) : '—'}
                  </TableCell>
                  <TableCell>
                    <Badge variant={sale.paymentType === 'CASH' ? 'default' : 'secondary'}>
                      {sale.paymentType === 'CASH' ? 'Contado' : 'Crédito'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-semibold text-green-600">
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

      {/* ===== CREATE/EDIT SALE MODAL ===== */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingSale ? 'Editar Venta' : 'Nueva Venta'}</DialogTitle>
            <DialogDescription>
              {editingSale ? 'Modifica los datos de la venta' : 'Registra una nueva venta'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Client + inline create/edit */}
            <div className="space-y-2">
              <Label>Cliente *</Label>
              <div className="flex gap-2">
                <Popover open={clientComboOpen} onOpenChange={setClientComboOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" aria-expanded={clientComboOpen} className="flex-1 justify-between font-normal">
                      {formData.clientId
                        ? clients.find((c) => c.id === formData.clientId)?.fullName || 'Selecciona un cliente'
                        : 'Selecciona un cliente'}
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Buscar cliente..." />
                      <CommandList>
                        <CommandEmpty>No se encontraron clientes.</CommandEmpty>
                        <CommandGroup>
                          {clients.map((c) => (
                            <CommandItem
                              key={c.id}
                              value={`${c.fullName} ${c.phone}`}
                              onSelect={() => {
                                setFormData((p) => ({ ...p, clientId: c.id }));
                                setClientComboOpen(false);
                              }}
                            >
                              <Check className={cn('mr-2 h-4 w-4', formData.clientId === c.id ? 'opacity-100' : 'opacity-0')} />
                              {c.fullName} - {c.phone}
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                <Button type="button" variant="outline" size="icon" onClick={openEditClient} disabled={!formData.clientId} title="Editar cliente">
                  <Pencil className="w-4 h-4" />
                </Button>
                <Button type="button" variant="outline" size="icon" onClick={() => { setEditingClientId(null); setNewClient({ fullName: '', phone: '', email: '' }); setShowClientModal(true); }} title="Nuevo cliente">
                  <Plus className="w-4 h-4" />
                </Button>
              </div>
            </div>

            {/* Destination + inline create/edit */}
            <div className="space-y-2">
              <Label>Destino *</Label>
              <div className="flex gap-2">
                <Popover open={destinationComboOpen} onOpenChange={setDestinationComboOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" aria-expanded={destinationComboOpen} className="flex-1 justify-between font-normal">
                      {formData.destinationId ? (
                        <span className="flex items-center gap-2">
                          {destinations.find((d) => d.id === formData.destinationId)?.name || 'Selecciona un destino'}
                          {destinations.find((d) => d.id === formData.destinationId)?.season && (
                            <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: destinations.find((d) => d.id === formData.destinationId)?.season?.color }} />
                          )}
                        </span>
                      ) : 'Selecciona un destino'}
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Buscar destino..." />
                      <CommandList>
                        <CommandEmpty>No se encontraron destinos.</CommandEmpty>
                        <CommandGroup>
                          {destinations.map((d) => (
                            <CommandItem
                              key={d.id}
                              value={d.name}
                              onSelect={() => {
                                setFormData((p) => ({ ...p, destinationId: d.id, hotelId: '' }));
                                setDestinationComboOpen(false);
                              }}
                            >
                              <Check className={cn('mr-2 h-4 w-4', formData.destinationId === d.id ? 'opacity-100' : 'opacity-0')} />
                              <span className="flex items-center gap-2">
                                {d.name}
                                {d.season && (
                                  <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: d.season.color }} />
                                )}
                              </span>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                <Button type="button" variant="outline" size="icon" onClick={openEditDestination} disabled={!formData.destinationId} title="Editar destino">
                  <Pencil className="w-4 h-4" />
                </Button>
                <Button type="button" variant="outline" size="icon" onClick={() => { setEditingDestinationId(null); setNewDestination({ name: '', description: '', seasonId: '' }); setShowDestinationModal(true); }} title="Nuevo destino">
                  <Plus className="w-4 h-4" />
                </Button>
              </div>
            </div>

            {/* Hotel (optional, loads when destination selected) */}
            {formData.destinationId && hotels.length > 0 && (
              <div className="space-y-2">
                <Label>Hotel (opcional)</Label>
                <Popover open={hotelComboOpen} onOpenChange={setHotelComboOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" aria-expanded={hotelComboOpen} className="w-full justify-between font-normal">
                      {formData.hotelId
                        ? hotels.find((h) => h.id === formData.hotelId)?.name || 'Selecciona hotel'
                        : 'Sin hotel'}
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Buscar hotel..." />
                      <CommandList>
                        <CommandEmpty>No se encontraron hoteles.</CommandEmpty>
                        <CommandGroup>
                          <CommandItem value="__none__" onSelect={() => { setFormData((p) => ({ ...p, hotelId: '' })); setHotelComboOpen(false); }}>
                            <Check className={cn('mr-2 h-4 w-4', !formData.hotelId ? 'opacity-100' : 'opacity-0')} />
                            Sin hotel
                          </CommandItem>
                          {hotels.map((h) => (
                            <CommandItem key={h.id} value={h.name} onSelect={() => { setFormData((p) => ({ ...p, hotelId: h.id })); setHotelComboOpen(false); }}>
                              <Check className={cn('mr-2 h-4 w-4', formData.hotelId === h.id ? 'opacity-100' : 'opacity-0')} />
                              <div className="flex flex-col">
                                <span>{h.name}</span>
                                <span className="text-xs text-muted-foreground">
                                  {h.stars > 0 && `${h.stars}★`}{h.diamonds > 0 && ` ${h.diamonds}◆`}{h.plan && ` · ${h.plan}`}
                                </span>
                              </div>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>
            )}

            {/* Dates */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Fecha de Salida</Label>
                <DatePicker
                  value={formData.departureDate || undefined}
                  maxDate={formData.returnDate || undefined}
                  onChange={(date) => setFormData((p) => ({
                    ...p,
                    departureDate: date || null,
                    returnDate: date && p.returnDate && date > p.returnDate ? null : p.returnDate,
                  }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Fecha de Regreso</Label>
                <DatePicker
                  value={formData.returnDate || undefined}
                  minDate={formData.departureDate || undefined}
                  disabled={!formData.departureDate}
                  placeholder={formData.departureDate ? undefined : 'Primero selecciona salida'}
                  onChange={(date) => setFormData((p) => ({ ...p, returnDate: date || null }))}
                />
              </div>
            </div>

            {/* ── Servicios (Items) ── */}
            <div className="border-t pt-4 mt-2">
              <h3 className="text-sm font-semibold text-foreground/80 mb-3 flex items-center gap-2">
                <Plane className="w-4 h-4" />
                Servicios del Paquete
              </h3>
              <BookingItemsForm
                items={bookingItems}
                onChange={(newItems) => {
                  setBookingItems(newItems);
                  // Auto-adjust totalPrice if needed
                  const newItemsCost = newItems.reduce((sum, item) => sum + (item.cost || 0), 0);
                  if (newItemsCost > 0 && formData.totalPrice < newItemsCost) {
                    setFormData((p) => ({ ...p, totalPrice: newItemsCost }));
                  }
                }}
                destinations={destinations}
                suppliers={suppliers}
              />
            </div>

            {/* Pricing Section - Collapsible (Direct costs - optional if items used) */}
            <Collapsible open={pricingOpen} onOpenChange={setPricingOpen}>
              <div className="rounded-lg border">
                <CollapsibleTrigger asChild>
                  <button type="button" className="flex w-full items-center justify-between p-3 hover:bg-muted/50 transition-colors rounded-lg">
                    <div className="flex items-center gap-2">
                      <DollarSign className="w-4 h-4 text-muted-foreground" />
                      <span className="text-sm font-semibold">
                        {bookingItems.length > 0 ? 'Costos Directos (opcional)' : 'Detalles de Costos'}
                      </span>
                      {legacyNetCost > 0 && !pricingOpen && (
                        <Badge variant="secondary" className="ml-2 font-mono">
                          ${legacyNetCost.toLocaleString('es-MX')}
                        </Badge>
                      )}
                    </div>
                    <ChevronDown className={cn('w-4 h-4 text-muted-foreground transition-transform', pricingOpen && 'rotate-180')} />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="space-y-4 p-3 pt-0 border-t">
                    {/* Precio por Noche / Noches */}
                    <div className="grid grid-cols-2 gap-4 pt-3">
                      <div className="space-y-2">
                        <Label>Precio por Noche ($)</Label>
                        <Input type="number" min={0} value={formData.pricePerNight || ''} onChange={(e) => { const v = parseFloat(e.target.value) || 0; setFormData((p) => recalcTotal({ ...p, pricePerNight: v })); }} placeholder="0 (opcional)" />
                      </div>
                      <div className="space-y-2">
                        <Label>Noches</Label>
                        <Input type="number" min={0} value={formData.numNights || ''} onChange={(e) => { const v = Math.max(0, parseInt(e.target.value) || 0); setFormData((p) => recalcTotal({ ...p, numNights: v })); }} placeholder="0" />
                      </div>
                    </div>

                    {/* Precio Adulto / Adultos */}
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Precio Adulto ($)</Label>
                        <Input type="number" min={0} value={formData.priceAdult || ''} onChange={(e) => { const v = parseFloat(e.target.value) || 0; setFormData((p) => recalcTotal({ ...p, priceAdult: v })); }} placeholder="0" />
                      </div>
                      <div className="space-y-2">
                        <Label>Adultos</Label>
                        <Input type="number" min={1} value={formData.numAdults} onChange={(e) => { const v = Math.max(1, parseInt(e.target.value) || 1); setFormData((p) => recalcTotal({ ...p, numAdults: v })); }} />
                      </div>
                    </div>

                    {/* Precio Niño / Niños */}
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Precio Niño ($)</Label>
                        <Input type="number" min={0} value={formData.priceChild || ''} onChange={(e) => { const v = parseFloat(e.target.value) || 0; setFormData((p) => recalcTotal({ ...p, priceChild: v })); }} placeholder="0" />
                      </div>
                      <div className="space-y-2">
                        <Label>Niños</Label>
                        <Input type="number" min={0} value={formData.numChildren} onChange={(e) => { const v = Math.max(0, parseInt(e.target.value) || 0); setFormData((p) => recalcTotal({ ...p, numChildren: v })); }} />
                      </div>
                    </div>

                    {/* Free Children Switch */}
                    {formData.numChildren > 0 && (
                      <div className="flex items-center justify-between rounded-lg border p-3 bg-muted/30">
                        <div className="space-y-0.5">
                          <Label className="text-sm font-medium">Niños Gratis</Label>
                          <p className="text-xs text-muted-foreground">Marcar si hay niños que no pagan</p>
                        </div>
                        <div className="flex items-center gap-3">
                          {formData.hasFreeChildren && (
                            <Input type="number" min={1} max={formData.numChildren} value={formData.freeChildren || 1} onChange={(e) => { const v = Math.min(formData.numChildren, Math.max(1, parseInt(e.target.value) || 1)); setFormData((p) => recalcTotal({ ...p, freeChildren: v })); }} className="w-20 h-8 text-center" />
                          )}
                          <Switch checked={formData.hasFreeChildren} onCheckedChange={(checked) => { setFormData((p) => recalcTotal({ ...p, hasFreeChildren: checked, freeChildren: checked ? Math.min(p.freeChildren || 1, p.numChildren) : 0 })); }} />
                        </div>
                      </div>
                    )}

                    {/* Net Cost Summary */}
                    {netCost > 0 && (
                      <div className="rounded-lg bg-muted/50 p-3 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium text-muted-foreground">Costo Neto</span>
                          <span className="font-semibold text-lg">${netCost.toLocaleString('es-MX')}</span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {formData.priceAdult > 0 && `${formData.numAdults} adulto${formData.numAdults !== 1 ? 's' : ''} × $${formData.priceAdult.toLocaleString('es-MX')}`}
                          {formData.priceChild > 0 && (() => {
                            const paidChildren = Math.max(0, formData.numChildren - (formData.hasFreeChildren ? formData.freeChildren : 0));
                            return paidChildren > 0 ? ` + ${paidChildren} niño${paidChildren !== 1 ? 's' : ''} × $${formData.priceChild.toLocaleString('es-MX')}` : '';
                          })()}
                          {formData.pricePerNight > 0 && formData.numNights > 0 && ` + ${formData.numNights} noche${formData.numNights !== 1 ? 's' : ''} × $${formData.pricePerNight.toLocaleString('es-MX')}`}
                          {formData.hasFreeChildren && formData.freeChildren > 0 && ` · ${formData.freeChildren} niño${formData.freeChildren !== 1 ? 's' : ''} gratis`}
                        </p>
                      </div>
                    )}
                  </div>
                </CollapsibleContent>
              </div>
            </Collapsible>

            {/* Sale Price + Profit */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Precio de Venta ($) *</Label>
                <Input
                  type="number"
                  value={formData.totalPrice || ''}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value) || 0;
                    setFormData((p) => ({ ...p, totalPrice: v }));
                  }}
                  onBlur={() => {
                    if (netCost > 0 && formData.totalPrice < netCost) {
                      setFormData((p) => ({ ...p, totalPrice: netCost }));
                    }
                  }}
                  className="text-lg font-semibold"
                  placeholder="0"
                  min={netCost || 0}
                />
                {netCost > 0 && formData.totalPrice < netCost && (
                  <p className="text-xs text-red-500">No puede ser menor al costo neto</p>
                )}
              </div>
              {netCost > 0 && formData.totalPrice > 0 && (
                <div className="space-y-2">
                  <Label>Ganancia</Label>
                  <div className={`flex items-center h-10 px-3 rounded-md border font-semibold text-lg ${profit >= 0 ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800' : 'bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800'}`}>
                    ${profit.toLocaleString('es-MX')}
                  </div>
                  <p className={`text-xs font-medium ${profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                    Margen: {profitPercent.toFixed(1)}%
                  </p>
                </div>
              )}
            </div>

            {/* Payment Type */}
            <div className="space-y-2">
              <Label>Tipo de Pago *</Label>
              <Select value={formData.paymentType} onValueChange={(v: 'CASH' | 'CREDIT') => setFormData((p) => ({ ...p, paymentType: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="CASH">Contado</SelectItem>
                  <SelectItem value="CREDIT">Crédito</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Credit Options */}
            {formData.paymentType === 'CREDIT' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Anticipo</Label>
                    <Input
                      type="number" min={0}
                      value={formData.downPayment || ''}
                      onChange={(e) => setFormData((p) => ({ ...p, downPayment: parseFloat(e.target.value) || 0 }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Número de Pagos</Label>
                    <Input
                      type="number" min={1} max={24}
                      value={formData.numberOfPayments}
                      onChange={(e) => setFormData((p) => ({ ...p, numberOfPayments: Math.min(24, Math.max(1, parseInt(e.target.value) || 1)) }))}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Frecuencia de Pagos</Label>
                  <Select value={formData.paymentFrequency} onValueChange={(v: 'QUINCENAL' | 'MENSUAL') => setFormData((p) => ({ ...p, paymentFrequency: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="QUINCENAL">Quincenal</SelectItem>
                      <SelectItem value="MENSUAL">Mensual</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {/* Reservation Number (solo ventas) */}
            <div className="space-y-2">
              <Label>Número de Reservación</Label>
              <Input
                value={formData.reservationNumber}
                onChange={(e) => setFormData((p) => ({ ...p, reservationNumber: e.target.value }))}
                placeholder="Ej: RES-2026-001"
              />
            </div>

            {/* Notes */}
            <div className="space-y-2">
              <Label>Notas</Label>
              <Textarea
                value={formData.notes}
                onChange={(e) => setFormData((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Notas adicionales..."
                rows={2}
              />
            </div>

            {/* Passengers */}
            <div className="border-t pt-4 mt-2">
              <h3 className="text-sm font-semibold text-foreground/80 mb-3 flex items-center gap-2">
                <UserPlus className="w-4 h-4" />
                Pasajeros
              </h3>
              <div className="space-y-3">
                {passengers.map((p, idx) => (
                  <div key={idx} className="flex items-center gap-2 bg-muted/30 rounded-lg px-3 py-2">
                    <span className="flex-1 text-sm font-medium">
                      {p.isHolder && <Badge variant="secondary" className="mr-2 text-xs">Titular</Badge>}
                      {p.name}
                    </span>
                    <Badge variant={p.type === 'ADULT' ? 'default' : 'outline'} className="text-xs">
                      {p.type === 'ADULT' ? 'Adulto' : `Menor${p.age ? ` (${p.age} años)` : ''}`}
                    </Badge>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-red-500" onClick={() => setPassengers((prev) => prev.filter((_, i) => i !== idx))}>
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <Input
                    value={newPassengerName}
                    onChange={(e) => setNewPassengerName(e.target.value)}
                    placeholder="Nombre del pasajero"
                    className="flex-1 min-w-[150px]"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (newPassengerName.trim()) {
                          setPassengers((prev) => [...prev, {
                            name: newPassengerName.trim(),
                            type: newPassengerType,
                            age: newPassengerType === 'MINOR' ? (parseInt(newPassengerAge) || null) : null,
                            isHolder: prev.length === 0,
                          }]);
                          setNewPassengerName('');
                          setNewPassengerAge('');
                        }
                      }
                    }}
                  />
                  <Select value={newPassengerType} onValueChange={(v: 'ADULT' | 'MINOR') => setNewPassengerType(v)}>
                    <SelectTrigger className="w-[110px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ADULT">Adulto</SelectItem>
                      <SelectItem value="MINOR">Menor</SelectItem>
                    </SelectContent>
                  </Select>
                  {newPassengerType === 'MINOR' && (
                    <Input
                      type="number"
                      min={0}
                      max={17}
                      value={newPassengerAge}
                      onChange={(e) => setNewPassengerAge(e.target.value)}
                      placeholder="Edad"
                      className="w-[70px]"
                    />
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (newPassengerName.trim()) {
                        setPassengers((prev) => [...prev, {
                          name: newPassengerName.trim(),
                          type: newPassengerType,
                          age: newPassengerType === 'MINOR' ? (parseInt(newPassengerAge) || null) : null,
                          isHolder: prev.length === 0,
                        }]);
                        setNewPassengerName('');
                        setNewPassengerAge('');
                      }
                    }}
                  >
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
                {passengers.length === 0 && (
                  <p className="text-xs text-muted-foreground">El primer pasajero será marcado como titular</p>
                )}
              </div>
            </div>

            {/* Supplier */}
            <div className="border-t pt-4 mt-2">
              <h3 className="text-sm font-semibold text-foreground/80 mb-3">Proveedor (opcional)</h3>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label>Proveedor</Label>
                  <div className="flex gap-2">
                    <Popover open={supplierComboOpen} onOpenChange={setSupplierComboOpen}>
                      <PopoverTrigger asChild>
                        <Button variant="outline" role="combobox" aria-expanded={supplierComboOpen} className="flex-1 justify-between font-normal">
                          {formData.supplierId
                            ? (() => { const s = suppliers.find((s) => s.id === formData.supplierId); return s ? `${s.name} (${s.serviceType})` : 'Selecciona proveedor'; })()
                            : 'Selecciona proveedor'}
                          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                        <Command>
                          <CommandInput placeholder="Buscar proveedor..." />
                          <CommandList>
                            <CommandEmpty>No se encontraron proveedores.</CommandEmpty>
                            <CommandGroup>
                              <CommandItem
                                value="__none__"
                                onSelect={() => {
                                  setFormData((p) => ({ ...p, supplierId: '' }));
                                  setSupplierComboOpen(false);
                                }}
                              >
                                <Check className={cn('mr-2 h-4 w-4', !formData.supplierId ? 'opacity-100' : 'opacity-0')} />
                                Sin proveedor
                              </CommandItem>
                              {suppliers.map((s) => (
                                <CommandItem
                                  key={s.id}
                                  value={`${s.name} ${s.serviceType}`}
                                  onSelect={() => {
                                    setFormData((p) => ({ ...p, supplierId: s.id }));
                                    setSupplierComboOpen(false);
                                  }}
                                >
                                  <Check className={cn('mr-2 h-4 w-4', formData.supplierId === s.id ? 'opacity-100' : 'opacity-0')} />
                                  {s.name} ({s.serviceType})
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                    <Button type="button" variant="outline" size="icon" onClick={openEditSupplier} disabled={!formData.supplierId} title="Editar proveedor">
                      <Pencil className="w-4 h-4" />
                    </Button>
                    <Button type="button" variant="outline" size="icon" onClick={() => { setEditingSupplierId(null); setNewSupplier({ name: '', phone: '', email: '', serviceType: 'OTRO' }); setShowSupplierModal(true); }} title="Nuevo proveedor">
                      <Plus className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Fecha Límite Proveedor</Label>
                  <DatePicker
                    value={formData.supplierDeadline || undefined}
                    onChange={(date) => setFormData((p) => ({ ...p, supplierDeadline: date || null }))}
                  />
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsModalOpen(false)} disabled={saving}>Cancelar</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {editingSale ? 'Guardar Cambios' : 'Crear Venta'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== INLINE CLIENT CREATE/EDIT MODAL ===== */}
      <Dialog open={showClientModal} onOpenChange={(open) => { setShowClientModal(open); if (!open) { setEditingClientId(null); setNewClient({ fullName: '', phone: '', email: '' }); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingClientId ? 'Editar Cliente' : 'Nuevo Cliente'}</DialogTitle>
            <DialogDescription>{editingClientId ? 'Modifica los datos del cliente' : 'Crea un cliente rápidamente'}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Nombre completo *</Label>
              <Input value={newClient.fullName} onChange={(e) => setNewClient((p) => ({ ...p, fullName: e.target.value }))} placeholder="Nombre completo" />
            </div>
            <div className="space-y-2">
              <Label>Teléfono</Label>
              <PhoneInput value={newClient.phone} onChange={(v) => setNewClient((p) => ({ ...p, phone: v }))} />
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input value={newClient.email} onChange={(e) => setNewClient((p) => ({ ...p, email: e.target.value }))} placeholder="Email (opcional)" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowClientModal(false)}>Cancelar</Button>
            <Button onClick={handleSaveClient} disabled={savingInline}>
              {savingInline && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {editingClientId ? 'Guardar Cambios' : 'Crear Cliente'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== INLINE DESTINATION CREATE/EDIT MODAL ===== */}
      <Dialog open={showDestinationModal} onOpenChange={(open) => { setShowDestinationModal(open); if (!open) { setEditingDestinationId(null); setNewDestination({ name: '', description: '', seasonId: '' }); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingDestinationId ? 'Editar Destino' : 'Nuevo Destino'}</DialogTitle>
            <DialogDescription>{editingDestinationId ? 'Modifica los datos del destino' : 'Crea un destino rápidamente'}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Nombre del Destino *</Label>
              <Input value={newDestination.name} onChange={(e) => setNewDestination((p) => ({ ...p, name: e.target.value }))} placeholder="Ej: Cancún - Riviera Maya" />
            </div>
            <div className="space-y-2">
              <Label>Descripción</Label>
              <Textarea value={newDestination.description} onChange={(e) => setNewDestination((p) => ({ ...p, description: e.target.value }))} placeholder="Descripción del destino..." rows={2} />
            </div>
            <div className="space-y-2">
              <Label>Temporada (opcional)</Label>
              <Select value={newDestination.seasonId || 'none'} onValueChange={(v) => setNewDestination((p) => ({ ...p, seasonId: v === 'none' ? '' : v }))}>
                <SelectTrigger><SelectValue placeholder="Sin temporada" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sin temporada</SelectItem>
                  {seasons.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDestinationModal(false)}>Cancelar</Button>
            <Button onClick={handleSaveDestination} disabled={savingInline}>
              {savingInline && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {editingDestinationId ? 'Guardar Cambios' : 'Crear Destino'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== INLINE SUPPLIER CREATE/EDIT MODAL ===== */}
      <Dialog open={showSupplierModal} onOpenChange={(open) => { setShowSupplierModal(open); if (!open) { setEditingSupplierId(null); setNewSupplier({ name: '', phone: '', email: '', serviceType: 'OTRO' }); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingSupplierId ? 'Editar Proveedor' : 'Nuevo Proveedor'}</DialogTitle>
            <DialogDescription>{editingSupplierId ? 'Modifica los datos del proveedor' : 'Crea un proveedor rápidamente'}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Nombre *</Label>
              <Input value={newSupplier.name} onChange={(e) => setNewSupplier((p) => ({ ...p, name: e.target.value }))} placeholder="Nombre del proveedor" />
            </div>
            <div className="space-y-2">
              <Label>Teléfono *</Label>
              <Input value={newSupplier.phone} onChange={(e) => setNewSupplier((p) => ({ ...p, phone: e.target.value }))} placeholder="Teléfono" />
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input value={newSupplier.email} onChange={(e) => setNewSupplier((p) => ({ ...p, email: e.target.value }))} placeholder="Email (opcional)" />
            </div>
            <div className="space-y-2">
              <Label>Tipo de Servicio</Label>
              <Select value={newSupplier.serviceType} onValueChange={(v) => setNewSupplier((p) => ({ ...p, serviceType: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="HOTEL">Hotel</SelectItem>
                  <SelectItem value="TRANSPORTE">Transporte</SelectItem>
                  <SelectItem value="TOUR">Tour</SelectItem>
                  <SelectItem value="SEGURO">Seguro</SelectItem>
                  <SelectItem value="OTRO">Otro</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowSupplierModal(false)}>Cancelar</Button>
            <Button onClick={handleSaveSupplier} disabled={savingInline}>
              {savingInline && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {editingSupplierId ? 'Guardar Cambios' : 'Crear Proveedor'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== DELETE MODAL ===== */}
      <Dialog open={isDeleteModalOpen} onOpenChange={setIsDeleteModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Eliminar venta?</DialogTitle>
            <DialogDescription>
              Esta acción no se puede deshacer. Se eliminará la venta de <strong>{deletingSale?.client?.fullName}</strong> y todos sus pagos asociados.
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

      <SaleCollectionsDialog sale={collectionsSale} onOpenChange={(o) => !o && setCollectionsSale(null)} onChanged={fetchSales} />
    </div>
  );
}
