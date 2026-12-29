'use client';

import { fetchOnline, IDEMPOTENCY_HEADER, isOfflineError, newIdempotencyKey, useSaveWhenOnline } from '@/lib/offline-save';
import { PendingSaveBanner } from '@/components/pending-save-banner';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { LeadLinkBanner } from '@/components/lead-link-banner';
import { useFormDraft } from '@/lib/use-form-draft';
import { DraftStatus, AiPrefillButton } from '@/components/form-draft';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PhoneInput } from '@/components/ui/phone-input';
import { Label } from '@/components/ui/label';
import { checkRequired } from '@/lib/required-fields';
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
import { DatePicker } from '@/components/ui/date-picker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import {
  Plus, Pencil, Loader2, ArrowLeft, Check, ChevronsUpDown,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { BookingItemsForm, BookingItemData } from '@/components/booking-items-form';
import { FormHint } from '@/components/form-hints';
import { toast } from '@/lib/toast';
import { firstItemDateProblem, toDate } from '@/lib/item-dates';
import { TemplateActions, applyTemplate, type AppliedTemplate } from '@/components/template-actions';
import { PageSkeleton } from '@/components/skeletons';
import { AgentSelect } from '@/components/agent-select';
import { PaymentPlanEditor } from '@/components/payment-plan-editor';
import { InitialPaymentAccount } from '@/components/initial-payment-account';
import { DEFAULT_PAYMENT_METHOD } from '@/lib/payment-methods';
import { MoneySummary } from '@/components/money-summary';
import { SupplierAllocation, allocationError, type AllocationValue } from '@/components/supplier-allocation';
import { planError } from '@/lib/payment-plan';
import { saleTotalFromItems } from '@/lib/booking-pricing';
import { CommissionCostNote } from '@/components/commission-cost-note';
import { FormStep, MoreDetails, NightsBadge, OptionalTag, PaymentTypePicker, SaleSummary } from '@/components/sales/sale-form-parts';
import { ItineraryEditor } from '@/components/itinerary/itinerary-editor';
import { isItineraryEmpty, sanitizeItinerary, totalDays, type Itinerary } from '@/lib/itinerary';

interface Client { id: string; fullName: string; phone: string | null; email?: string; }
interface Season { id: string; name: string; color: string; }
interface Destination { id: string; name: string; description: string; season?: Season | null; }
interface Supplier { id: string; name: string; phone: string; serviceType: string; }
interface FormData {
  clientId: string;
  departureDate: Date | null;
  returnDate: Date | null;
  totalPrice: number;
  paymentType: 'CASH' | 'CREDIT';
  downPayment: number;
  numberOfPayments: number;
  paymentFrequency: 'QUINCENAL' | 'MENSUAL' | 'PERSONALIZADO';
  paymentStartDate: Date | null;
  notes: string;
}

const initialFormData: FormData = {
  clientId: '', departureDate: null, returnDate: null,
  totalPrice: 0, paymentType: 'CASH', downPayment: 0, numberOfPayments: 1,
  paymentFrequency: 'QUINCENAL', paymentStartDate: null, notes: '',
};

export default function NewSalePage() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  // Agente al que pertenece (por defecto quien la crea)
  const [sellerId, setSellerId] = useState<string | null>(null);
  // Prospecto del que sale (?lead=<id>&client=<id> desde Prospectos)
  const [leadId, setLeadId] = useState<string | null>(null);
  // Montos del plan editados a mano (null = reparto sugerido)
  const [paymentAmounts, setPaymentAmounts] = useState<number[] | null>(null);
  // Plan personalizado: fecha pactada de cada pago
  const [paymentDates, setPaymentDates] = useState<Date[] | null>(null);
  // Cuenta donde entra el anticipo / pago de contado (obligatoria si hay dinero)
  const [bankAccountId, setBankAccountId] = useState('');
  const [initialNote, setInitialNote] = useState('');
  const [initialMethod, setInitialMethod] = useState<string>(DEFAULT_PAYMENT_METHOD);
  const [bankAccountName, setBankAccountName] = useState('');
  // Resumen de a donde va el dinero, antes de crear la venta
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [supplierAllocations, setSupplierAllocations] = useState<AllocationValue[]>([]);
  const [loading, setLoading] = useState(true);
  const [clients, setClients] = useState<Client[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [bookingItems, setBookingItems] = useState<BookingItemData[]>([]);
  const [formData, setFormData] = useState<FormData>(initialFormData);
  // Itinerario dia por dia (opcional)
  const [itinerary, setItinerary] = useState<Itinerary | null>(null);
  // Borrador automatico (se recupera si sales, recargas o cierras la pestaña)
  const [draftScope, setDraftScope] = useState<string | null>(null);
  const [fromChat, setFromChat] = useState(false);
  const [fromTemplate, setFromTemplate] = useState(false);

  const [clientComboOpen, setClientComboOpen] = useState(false);

  const [showClientModal, setShowClientModal] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [newClient, setNewClient] = useState({ fullName: '', phone: '', email: '' });
  const [savingInline, setSavingInline] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch('/api/clients?all=true').then(r => r.ok ? r.json() : []),
      fetch('/api/destinations').then(r => r.ok ? r.json() : []),
      fetch('/api/seasons').then(r => r.ok ? r.json() : []),
      fetch('/api/suppliers?all=true').then(r => r.ok ? r.json() : []),
    ]).then(([c, d, s, sup]) => {
      setClients(c);
      setDestinations(d);
      setSeasons(s);
      setSuppliers(sup);
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const netCost = bookingItems.reduce((sum, item) => sum + (item.cost || 0), 0);
  // Destino del viaje (el de la primera habitacion): titulo del dia de llegada al armar el itinerario
  const tripDestinationName = destinations.find((d) => d.id === bookingItems.find((i) => i.type === 'HOTEL' && i.destinationId)?.destinationId)?.name ?? null;
  // Con precio de venta por servicio, el total es la suma de los servicios
  const servicesTotal = saleTotalFromItems(bookingItems);
  // Lo que se le debera a cada proveedor (costo de sus servicios) para repartir el anticipo
  const formSupplierDebts = Object.values(
    bookingItems.reduce<Record<string, { supplierId: string; name: string; pending: number }>>((acc, item) => {
      const supplierId = (item as { supplierId?: string }).supplierId;
      if (!supplierId || !(item.cost > 0)) return acc;
      const name = suppliers.find((s) => s.id === supplierId)?.name || 'Proveedor';
      acc[supplierId] = { supplierId, name, pending: (acc[supplierId]?.pending || 0) + item.cost };
      return acc;
    }, {})
  );
  useEffect(() => {
    if (servicesTotal !== null) setFormData((p) => (p.totalPrice === servicesTotal ? p : { ...p, totalPrice: servicesTotal }));
  }, [servicesTotal]);

  const handleApplyTemplate = ({ items, totalPrice, notes, itinerary: templateItinerary }: AppliedTemplate) => {
    const cost = items.reduce((sum, item) => sum + (item.cost || 0), 0);
    setBookingItems(items);
    if (templateItinerary) setItinerary(templateItinerary);
    setFormData(p => ({ ...p, totalPrice: Math.max(totalPrice, cost), notes: notes || p.notes }));
  };

  // /sales/new?template=<id> o /quotations/new?template=<id>
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const lead = q.get('lead');
    const client = q.get('client');
    const conversation = q.get('conversation');
    // Un borrador por contexto: por chat, por prospecto o el formulario "suelto"
    const ctx = [conversation && /^[\w-]{5,40}$/.test(conversation) ? `chat:${conversation}` : null, lead ? `lead:${lead}` : null]
      .find(Boolean) || 'new';
    setDraftScope(`sale:${ctx}`);
    setFromChat(!!conversation);
    setFromTemplate(!!q.get('template'));
    if (lead) setLeadId(lead);
    if (client) setFormData((p) => ({ ...p, clientId: client }));
  }, []);

  useEffect(() => {
    const templateId = new URLSearchParams(window.location.search).get('template');
    if (!templateId) return;
    fetch(`/api/templates/${encodeURIComponent(templateId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(t => { if (t) handleApplyTemplate(applyTemplate(t)); })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const draftValue = useMemo(() => ({ formData, bookingItems, itinerary, sellerId, paymentAmounts, paymentDates, bankAccountId, bankAccountName, initialNote, initialMethod, supplierAllocations }), [formData, bookingItems, itinerary, sellerId, paymentAmounts, paymentDates, bankAccountId, bankAccountName, initialNote, initialMethod, supplierAllocations]);
  const draft = useFormDraft({
    scope: draftScope,
    value: draftValue,
    allowRestore: !fromTemplate,
    isEmpty: (d) => d.bookingItems.length === 0 && !d.formData.totalPrice && !d.formData.notes.trim() && !d.formData.departureDate && isItineraryEmpty(d.itinerary),
    restore: (d) => {
      setFormData({ ...initialFormData, ...d.formData });
      setBookingItems(Array.isArray(d.bookingItems) ? d.bookingItems : []);
      setItinerary(sanitizeItinerary(d.itinerary));
      setSellerId(d.sellerId ?? null);
      setPaymentAmounts(d.paymentAmounts ?? null);
      setPaymentDates(d.paymentDates ?? null);
      if (d.bankAccountId !== undefined) setBankAccountId(d.bankAccountId);
      if (d.bankAccountName !== undefined) setBankAccountName(d.bankAccountName);
      if (d.initialNote !== undefined) setInitialNote(d.initialNote);
      if (d.initialMethod !== undefined) setInitialMethod(d.initialMethod);
      if (d.supplierAllocations !== undefined) setSupplierAllocations(d.supplierAllocations);
    },
  });
  const profit = formData.totalPrice - netCost;
  const profitPercent = netCost > 0 ? ((profit / netCost) * 100) : 0;

  // Una llave por formulario: si el guardado se reintenta, el servidor no lo duplica
  const idemKey = useRef<string | null>(null);
  // Sin internet al guardar: se guarda solo al volver la conexion (ya estaba confirmada)
  const saveLater = useSaveWhenOnline(() => handleSave(true));
  const handleSave = async (confirmed = false) => {
    if (!checkRequired()) return;
    // Cada servicio dentro de las fechas del viaje (habitaciones: entrada y salida obligatorias)
    const dateProblem = firstItemDateProblem(bookingItems, { start: toDate(formData.departureDate), end: toDate(formData.returnDate) });
    if (dateProblem) {
      toast.error(dateProblem, { description: 'Corrige el servicio marcado en rojo antes de guardar.' });
      return;
    }
    if (!formData.clientId) {
      toast.error('Selecciona un cliente');
      return;
    }
    if (formData.totalPrice <= 0) {
      toast.error('El precio total debe ser mayor a 0');
      return;
    }
    if (formData.paymentType === 'CREDIT' && formData.downPayment >= formData.totalPrice) {
      toast.error('El anticipo debe ser menor al precio total');
      return;
    }
    const initialAmount = formData.paymentType === 'CASH' ? formData.totalPrice : formData.downPayment || 0;
    if (initialAmount > 0 && !bankAccountId) {
      toast.error('Falta la cuenta bancaria', { description: `Selecciona la cuenta donde entra ${formData.paymentType === 'CASH' ? 'el pago de contado' : 'el anticipo'}` });
      return;
    }
    const allocIssue = allocationError(supplierAllocations, formSupplierDebts, initialAmount);
    if (allocIssue) {
      toast.error('Pago a proveedores', { description: allocIssue });
      return;
    }
    if (formData.paymentType === 'CREDIT' && paymentAmounts) {
      const planIssue = planError(paymentAmounts, formData.totalPrice - (formData.downPayment || 0));
      if (planIssue) {
        toast.error('Plan de pagos', { description: planIssue });
        return;
      }
    }
    if (initialAmount > 0 && !confirmed) {
      setConfirmOpen(true);
      return;
    }
    setSaving(true);
    try {
      const res = await fetchOnline('/api/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [IDEMPOTENCY_HEADER]: (idemKey.current ??= newIdempotencyKey()) },
        body: JSON.stringify({
          clientId: formData.clientId,
          sellerId,
          leadId,
          paymentAmounts: formData.paymentType === 'CREDIT' ? paymentAmounts : null,
          paymentDates:
            formData.paymentType === 'CREDIT' && formData.paymentFrequency === 'PERSONALIZADO' && paymentDates
              ? paymentDates.map((d) => d.toISOString())
              : null,
          bankAccountId: bankAccountId || null,
          supplierAllocations: bankAccountId ? supplierAllocations : [],
          initialPaymentNote: bankAccountId ? initialNote : null,
          initialPaymentMethod: bankAccountId ? initialMethod : null,
          departureDate: formData.departureDate?.toISOString() || null,
          returnDate: formData.returnDate?.toISOString() || null,
          totalPrice: formData.totalPrice,
          paymentType: formData.paymentType,
          downPayment: formData.downPayment,
          numberOfPayments: formData.numberOfPayments,
          notes: formData.notes || null,
          itinerary,
          paymentFrequency: formData.paymentFrequency,
          paymentStartDate: formData.paymentStartDate?.toISOString() || null,
          items: bookingItems.map((item, idx) => ({
            ...item,
            sortOrder: idx,
            departureTime: item.departureTime?.toISOString() || null,
            arrivalTime: item.arrivalTime?.toISOString() || null,
            tourDate: item.tourDate instanceof Date ? item.tourDate.toISOString() : item.tourDate || null,
            supplierDeadline: item.supplierDeadline instanceof Date ? item.supplierDeadline.toISOString() : item.supplierDeadline || null,
          })),
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '');
      const created = await res.json();
      if (created.warning) {
        // Se guardo, pero falto algo: se avisa y se abre la venta para completarlo
        toast.error('Venta guardada con un pendiente', { description: created.warning });
      } else {
        toast.success('Venta creada exitosamente');
      }
      draft.discard();
      const conv = new URLSearchParams(window.location.search).get('conversation');
      router.push(conv ? `/sales/${created.id}?enviar=1&conversation=${encodeURIComponent(conv)}` : `/sales/${created.id}`);
    } catch (err) {
      if (isOfflineError(err)) {
        saveLater.queue();
        toast.warning('Sin conexión', { description: 'Tu trabajo está a salvo. Se guardará solo al volver el internet.' });
        return;
      }
      toast.error((err as Error).message || 'No se pudo crear la venta');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClient = async () => {
    if (!checkRequired()) return;
    if (!newClient.fullName.trim()) {
      toast.error('El nombre es requerido');
      return;
    }
    setSavingInline(true);
    try {
      const isEdit = !!editingClientId;
      const url = isEdit ? `/api/clients/${editingClientId}` : '/api/clients';
      const res = await fetch(url, { method: isEdit ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(newClient) });
      if (res.ok) {
        if (isEdit) {
          setClients(prev => prev.map(c => c.id === editingClientId ? { ...c, ...newClient } : c));
          toast.success('Cliente actualizado');
        } else {
          const created = await res.json();
          setClients(prev => [...prev, created]);
          setFormData(prev => ({ ...prev, clientId: created.id }));
          toast.success('Cliente creado');
        }
        setShowClientModal(false);
        setEditingClientId(null);
        setNewClient({ fullName: '', phone: '', email: '' });
      } else {
        const data = await res.json();
        toast.error(data.error || 'Error al guardar cliente');
      }
    } catch { toast.error('Error de conexión'); }
    finally { setSavingInline(false); }
  };

  if (loading) {
    return (
      <PageSkeleton variant="form" />
    );
  }

  const selectedClient = clients.find((c) => c.id === formData.clientId);
  const initialAmount = formData.paymentType === 'CASH' ? formData.totalPrice : formData.downPayment || 0;
  // Solo lo obligatorio: cliente, precio y la cuenta si entra dinero hoy
  const missing = [
    !formData.clientId && 'cliente',
    formData.totalPrice <= 0 && 'precio de venta',
    formData.paymentType === 'CREDIT' && formData.totalPrice > 0 && formData.downPayment >= formData.totalPrice && 'anticipo menor al total',
    initialAmount > 0 && !bankAccountId && 'cuenta donde entra el dinero',
  ].filter(Boolean) as string[];
  const step1Done = !!formData.clientId;
  const step3Done = formData.totalPrice > 0 && !missing.some((m) => m !== 'cliente');

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 pb-8">
      {leadId && <LeadLinkBanner leadId={leadId} kind="sale" />}
      <PendingSaveBanner queued={saveLater.queued} what="venta" onCancel={saveLater.cancel} />
      {/* Encabezado */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/sales">
            <Button variant="ghost" size="icon" aria-label="Volver a ventas"><ArrowLeft className="w-5 h-5" /></Button>
          </Link>
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Nueva venta</h1>
            <p className="text-xs text-muted-foreground">Cliente, servicios y cobro. Solo lo marcado con <span className="text-red-500">*</span> es obligatorio.</p>
            <DraftStatus savedAt={draft.savedAt} />
          </div>
        </div>
        <div data-tour="form-actions" className="flex flex-wrap items-center justify-end gap-2">
          {fromChat && <AiPrefillButton />}
          <TemplateActions variant="menu" items={bookingItems} totalPrice={formData.totalPrice} notes={formData.notes} itinerary={itinerary} onApply={handleApplyTemplate} />
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          {/* ① Cliente y viaje */}
          <FormStep n={1} title="Cliente y viaje" description="¿Para quién es y cuándo viaja?" done={step1Done} tour="form-client">
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">Cliente * <FormHint k="client" /></Label>
              <div className="flex gap-2">
                <Popover open={clientComboOpen} onOpenChange={setClientComboOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" data-empty={!formData.clientId} className="h-11 flex-1 justify-between font-normal">
                      {selectedClient ? (
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
                            {selectedClient.fullName.trim().charAt(0).toUpperCase()}
                          </span>
                          <span className="truncate">{selectedClient.fullName}</span>
                          {selectedClient.phone && <span className="hidden truncate text-xs text-muted-foreground sm:inline">· {selectedClient.phone}</span>}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Busca o elige un cliente</span>
                      )}
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Buscar por nombre o teléfono…" />
                      <CommandList>
                        <CommandEmpty>No se encontraron clientes.</CommandEmpty>
                        <CommandGroup>
                          {clients.map(c => (
                            <CommandItem key={c.id} value={`${c.fullName} ${c.phone}`} onSelect={() => { setFormData(p => ({ ...p, clientId: c.id })); setClientComboOpen(false); }}>
                              <Check className={cn('mr-2 h-4 w-4', formData.clientId === c.id ? 'opacity-100' : 'opacity-0')} />
                              <span className="truncate">{c.fullName}</span>
                              {c.phone && <span className="ml-auto pl-2 text-xs text-muted-foreground">{c.phone}</span>}
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                <Button type="button" variant="outline" size="icon" className="h-11 w-11" title="Editar cliente" aria-label="Editar cliente" disabled={!formData.clientId}
                  onClick={() => { const c = clients.find(c => c.id === formData.clientId); if (c) { setEditingClientId(c.id); setNewClient({ fullName: c.fullName, phone: c.phone || '', email: c.email || '' }); setShowClientModal(true); } }}>
                  <Pencil className="w-4 h-4" />
                </Button>
                <Button type="button" variant="outline" className="h-11 gap-1.5" title="Nuevo cliente"
                  onClick={() => { setEditingClientId(null); setNewClient({ fullName: '', phone: '', email: '' }); setShowClientModal(true); }}>
                  <Plus className="w-4 h-4" /> <span className="hidden sm:inline">Nuevo</span>
                </Button>
              </div>
            </div>

            <AgentSelect module="ventas" value={sellerId} onChange={setSellerId} />

            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">Fecha de salida <OptionalTag /> <FormHint k="dates" /></Label>
                  <DatePicker
                    value={formData.departureDate || undefined}
                    maxDate={formData.returnDate || undefined}
                    onChange={(date) => setFormData(p => ({
                      ...p,
                      departureDate: date || null,
                      returnDate: date && p.returnDate && date > p.returnDate ? null : p.returnDate,
                    }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">Fecha de regreso <OptionalTag /></Label>
                  <DatePicker
                    value={formData.returnDate || undefined}
                    minDate={formData.departureDate || undefined}
                    disabled={!formData.departureDate}
                    placeholder={formData.departureDate ? undefined : 'Primero elige la salida'}
                    onChange={(date) => setFormData(p => ({ ...p, returnDate: date || null }))}
                  />
                </div>
              </div>
              <NightsBadge from={formData.departureDate} to={formData.returnDate} />
            </div>
          </FormStep>

          {/* ② Servicios */}
          <FormStep
            n={2}
            title="Servicios del paquete"
            description="Hospedaje, vuelos, tours y transporte. Si los agregas, el precio se calcula solo."
            optional
            done={bookingItems.length > 0}
            tour="form-services"
            aside={<FormHint k="services" side="bottom" />}
          >
            <BookingItemsForm
              items={bookingItems}
              tripStart={toDate(formData.departureDate)}
              tripEnd={toDate(formData.returnDate)}
              onChange={(newItems) => {
                setBookingItems(newItems);
                const cost = newItems.reduce((s, i) => s + (i.cost || 0), 0);
                if (saleTotalFromItems(newItems) === null && cost > 0 && formData.totalPrice < cost) setFormData(p => ({ ...p, totalPrice: cost }));
              }}
              destinations={destinations}
              suppliers={suppliers}
              isSale={true}
            />
          </FormStep>

          {/* ③ Cobro */}
          <FormStep n={3} title="Precio y cobro" description="Cuánto paga el cliente y cómo." done={step3Done} tour="form-pricing">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">Precio de venta * <FormHint k="price" /></Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg font-semibold text-muted-foreground">$</span>
                  <Input
                    type="number"
                    inputMode="decimal"
                    value={formData.totalPrice || ''}
                    onChange={(e) => setFormData(p => ({ ...p, totalPrice: parseFloat(e.target.value) || 0 }))}
                    onBlur={() => { if (servicesTotal === null && netCost > 0 && formData.totalPrice < netCost) setFormData(p => ({ ...p, totalPrice: netCost })); }}
                    readOnly={servicesTotal !== null}
                    className={cn('h-12 pl-7 text-xl font-semibold tabular-nums', servicesTotal !== null && 'cursor-not-allowed bg-muted/60')}
                    placeholder="0"
                    min={netCost || 0}
                  />
                </div>
                {servicesTotal !== null ? (
                  <p className="text-xs text-muted-foreground">Es la suma de los servicios. Para cambiarlo, edita el precio de cada servicio.</p>
                ) : (
                  netCost > 0 && formData.totalPrice < netCost && <p className="text-xs text-red-500">No puede ser menor al costo neto</p>
                )}
              </div>
              {netCost > 0 && formData.totalPrice > 0 && (
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">Ganancia <FormHint k="profit" /></Label>
                  <div className={cn('flex h-12 items-center justify-between rounded-md border px-3', profit >= 0 ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400' : 'border-red-200 bg-red-50 text-red-600 dark:border-red-800 dark:bg-red-950/20 dark:text-red-400')}>
                    <span className="text-xl font-semibold tabular-nums">${profit.toLocaleString('es-MX')}</span>
                    <span className="text-xs font-medium">{profitPercent.toFixed(1)}%</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Costo neto ${netCost.toLocaleString('es-MX')}</p>
                </div>
              )}
            </div>
            <CommissionCostNote totalPrice={formData.totalPrice} netCost={netCost} />

            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">Tipo de pago * <FormHint k="paymentType" /></Label>
              <PaymentTypePicker value={formData.paymentType} onChange={(v) => setFormData(p => ({ ...p, paymentType: v }))} />
            </div>

            {formData.paymentType === 'CREDIT' && (
              <div className="space-y-4 rounded-xl border border-dashed bg-muted/20 p-4 animate-in fade-in slide-in-from-top-1">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2"><Label className="flex items-center gap-1.5">Anticipo <FormHint k="downPayment" /></Label><Input type="number" inputMode="decimal" min={0} value={formData.downPayment || ''} placeholder="0" onChange={(e) => setFormData(p => ({ ...p, downPayment: parseFloat(e.target.value) || 0 }))} /></div>
                  <div className="space-y-2"><Label className="flex items-center gap-1.5">Número de pagos <FormHint k="numberOfPayments" /></Label><Input type="number" inputMode="numeric" min={1} max={24} value={formData.numberOfPayments} onChange={(e) => setFormData(p => ({ ...p, numberOfPayments: Math.min(24, Math.max(1, parseInt(e.target.value) || 1)) }))} /></div>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1.5">Frecuencia <FormHint k="frequency" /></Label>
                    <Select value={formData.paymentFrequency} onValueChange={(v: 'QUINCENAL' | 'MENSUAL' | 'PERSONALIZADO') => setFormData(p => ({ ...p, paymentFrequency: v }))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="QUINCENAL">Quincenal</SelectItem><SelectItem value="MENSUAL">Mensual</SelectItem><SelectItem value="PERSONALIZADO">Personalizado (fechas libres)</SelectItem></SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1.5">Primer pago <FormHint k="firstPayment" /></Label>
                    <DatePicker
                      value={formData.paymentStartDate || undefined}
                      onChange={(date) => setFormData(p => ({ ...p, paymentStartDate: date || null }))}
                    />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  {formData.paymentFrequency === 'QUINCENAL'
                    ? 'Desde qué fecha inicia el plan quincenal (15 o fin de mes).'
                    : formData.paymentFrequency === 'PERSONALIZADO'
                      ? 'Solo sirve para sugerir fechas; abajo eliges la fecha pactada de cada pago.'
                      : 'El mes a partir del cual inicia el plan mensual.'}
                </p>
                {formData.totalPrice > 0 && formData.numberOfPayments > 0 && (
                  <PaymentPlanEditor
                    remaining={formData.totalPrice - (formData.downPayment || 0)}
                    count={formData.numberOfPayments}
                    frequency={formData.paymentFrequency}
                    startDate={formData.paymentStartDate}
                    amounts={paymentAmounts}
                    onChange={setPaymentAmounts}
                    dates={paymentDates}
                    onDatesChange={setPaymentDates}
                    onCountChange={(n) => setFormData((p) => ({ ...p, numberOfPayments: n }))}
                    onFrequencyChange={(v) => setFormData((p) => ({ ...p, paymentFrequency: v }))}
                  />
                )}
              </div>
            )}

            {/* Cuenta donde entra el anticipo o el pago de contado */}
            <InitialPaymentAccount
              amount={initialAmount}
              cash={formData.paymentType === 'CASH'}
              value={bankAccountId}
              onChange={setBankAccountId}
              onAccountName={setBankAccountName}
              note={initialNote}
              onNoteChange={setInitialNote}
              method={initialMethod}
              onMethodChange={setInitialMethod}
            />
            {bankAccountId && (
              <SupplierAllocation
                amount={initialAmount}
                debts={formSupplierDebts}
                value={supplierAllocations}
                onChange={setSupplierAllocations}
              />
            )}
          </FormStep>

          {/* ④ Itinerario */}
          <FormStep
            n={4}
            title="Itinerario"
            description="Día por día, qué incluye y qué no. Lo verá tu cliente en su link y en el PDF del itinerario."
            optional
            done={!isItineraryEmpty(itinerary)}
            tour="form-itinerary"
          >
            <ItineraryEditor
              value={itinerary}
              onChange={setItinerary}
              departureDate={formData.departureDate}
              returnDate={formData.returnDate}
              services={bookingItems}
              destination={tripDestinationName}
            />
          </FormStep>

          <MoreDetails title="Notas" hint="Algo que el equipo deba saber de esta venta" defaultOpen={!!formData.notes}>
            <Textarea value={formData.notes} onChange={(e) => setFormData(p => ({ ...p, notes: e.target.value }))} placeholder="Ej.: prefiere habitación en piso alto, viaja con mascota…" rows={3} />
          </MoreDetails>

          {/* Celular: total y boton siempre a la mano */}
            <SaleSummary
              mode="mobile"
              itemsCount={bookingItems.length}
              itineraryDays={totalDays(itinerary)}
              netCost={netCost}
              total={formData.totalPrice}
              paymentType={formData.paymentType}
              downPayment={formData.downPayment}
              numberOfPayments={formData.numberOfPayments}
              frequency={formData.paymentFrequency}
              clientName={selectedClient?.fullName}
              missing={missing}
              actionLabel="Crear venta"
              onAction={() => handleSave()}
              saving={saving}
            />
        </div>

        <div className="hidden lg:sticky lg:top-20 lg:block">
          <SaleSummary
            mode="desktop"
            itemsCount={bookingItems.length}
            itineraryDays={totalDays(itinerary)}
            netCost={netCost}
            total={formData.totalPrice}
            paymentType={formData.paymentType}
            downPayment={formData.downPayment}
            numberOfPayments={formData.numberOfPayments}
            frequency={formData.paymentFrequency}
            clientName={selectedClient?.fullName}
            missing={missing}
            actionLabel="Crear venta"
            onAction={() => handleSave()}
            saving={saving}
          />
        </div>
      </div>

      {/* ── Inline Client Modal ── */}
      <Dialog open={showClientModal} onOpenChange={(open) => { setShowClientModal(open); if (!open) { setEditingClientId(null); setNewClient({ fullName: '', phone: '', email: '' }); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingClientId ? 'Editar cliente' : 'Nuevo cliente'}</DialogTitle>
            <DialogDescription>{editingClientId ? 'Modifica los datos del cliente' : 'Créalo rápido sin salir de la venta'}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2"><Label>Nombre completo *</Label><Input value={newClient.fullName} onChange={(e) => setNewClient(p => ({ ...p, fullName: e.target.value }))} placeholder="Nombre completo" /></div>
            <div className="space-y-2"><Label>Teléfono</Label><PhoneInput value={newClient.phone} onChange={(v) => setNewClient(p => ({ ...p, phone: v }))} /></div>
            <div className="space-y-2"><Label>Correo <OptionalTag /></Label><Input value={newClient.email} onChange={(e) => setNewClient(p => ({ ...p, email: e.target.value }))} placeholder="Email (opcional)" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowClientModal(false)}>Cancelar</Button>
            <Button onClick={handleSaveClient} disabled={savingInline}>{savingInline && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}{editingClientId ? 'Guardar cambios' : 'Crear cliente'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Confirmacion: a donde va el dinero */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirma antes de crear la venta</DialogTitle>
            <DialogDescription>Revisa a dónde va el dinero. Después solo se corrige desde Bancos.</DialogDescription>
          </DialogHeader>
          <MoneySummary
            concept={formData.paymentType === 'CASH' ? 'Pago de contado' : 'Anticipo'}
            clientName={clients.find((c) => c.id === formData.clientId)?.fullName}
            amount={formData.paymentType === 'CASH' ? formData.totalPrice : formData.downPayment || 0}
            accountName={bankAccountName || 'Cuenta seleccionada'}
            allocations={supplierAllocations.map((a) => ({
              name: formSupplierDebts.find((d) => d.supplierId === a.supplierId)?.name || 'Proveedor',
              amount: a.amount,
            }))}
            extra={
              formData.paymentType === 'CREDIT'
                ? [`Resto a crédito: $${(formData.totalPrice - (formData.downPayment || 0)).toLocaleString('es-MX')} en ${formData.numberOfPayments} pago(s) ${formData.paymentFrequency === 'MENSUAL' ? 'mensuales' : formData.paymentFrequency === 'PERSONALIZADO' ? 'en las fechas pactadas' : 'quincenales'}.`]
                : undefined
            }
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={saving}>Revisar</Button>
            <Button
              onClick={() => {
                setConfirmOpen(false);
                handleSave(true);
              }}
              disabled={saving}
            >
              Confirmar y crear venta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
