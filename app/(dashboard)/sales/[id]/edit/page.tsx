'use client';

import { fetchOnline, isOfflineError, useSaveWhenOnline } from '@/lib/offline-save';
import { PendingSaveBanner } from '@/components/pending-save-banner';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useFormDraft } from '@/lib/use-form-draft';
import { DraftStatus } from '@/components/form-draft';
import { UnsavedCount, UnsavedMark, dirtyRing, useDirty } from '@/components/ui/unsaved';
import { useUnsavedGuard } from '@/hooks/use-unsaved-guard';
import { diffById, sameValue } from '@/lib/dirty';
import { ITEM_DIFF_IGNORE } from '@/components/booking-items-form';
import { useRouter, useParams } from 'next/navigation';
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
import { PageSkeleton } from '@/components/skeletons';
import { AgentSelect } from '@/components/agent-select';
import { PaymentPlanEditor } from '@/components/payment-plan-editor';
import { planChangeError, planError, planStartFromFirstDue } from '@/lib/payment-plan';
import { saleTotalFromItems } from '@/lib/booking-pricing';
import { EditingPresence } from '@/components/editing-presence';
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

export default function EditSalePage() {
  const router = useRouter();
  const params = useParams();
  const saleId = params.id as string;
  const [saving, setSaving] = useState(false);
  // Agente al que pertenece (por defecto quien la crea)
  const [sellerId, setSellerId] = useState<string | null>(null);
  // Montos del plan editados a mano (null = reparto sugerido)
  const [paymentAmounts, setPaymentAmounts] = useState<number[] | null>(null);
  // Plan personalizado: fecha pactada de cada pago
  const [paymentDates, setPaymentDates] = useState<Date[] | null>(null);
  // Como estaba el plan al abrir: si ya hay abonos, se avisa antes de rehacerlo
  const [original, setOriginal] = useState<{
    paymentType: string; numberOfPayments: number; downPayment: number; totalPrice: number; paid: number; firstDue: Date | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [clients, setClients] = useState<Client[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [bookingItems, setBookingItems] = useState<BookingItemData[]>([]);
  // Itinerario dia por dia (opcional)
  const [itinerary, setItinerary] = useState<Itinerary | null>(null);
  const [formData, setFormData] = useState<FormData>(initialFormData);

  const [clientComboOpen, setClientComboOpen] = useState(false);

  const [showClientModal, setShowClientModal] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [newClient, setNewClient] = useState({ fullName: '', phone: '', email: '' });
  const [savingInline, setSavingInline] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch(`/api/sales/${saleId}`).then(r => r.ok ? r.json() : null),
      fetch('/api/clients?all=true').then(r => r.ok ? r.json() : []),
      fetch('/api/destinations').then(r => r.ok ? r.json() : []),
      fetch('/api/seasons').then(r => r.ok ? r.json() : []),
      fetch('/api/suppliers?all=true').then(r => r.ok ? r.json() : []),
    ]).then(([sale, c, d, s, sup]) => {
      setClients(c);
      setDestinations(d);
      setSeasons(s);
      setSuppliers(sup);
      if (sale) {
        setSellerId(sale.createdBy ?? null);
        // Montos guardados del plan (si cuadran con el saldo, se muestran como personalizados)
        // Fechas guardadas: punto de partida si el plan es (o se vuelve) personalizado
        setPaymentDates(
          [...(sale.payments || [])]
            .sort((a: { paymentNumber: number }, b: { paymentNumber: number }) => a.paymentNumber - b.paymentNumber)
            .map((p: { dueDate: string }) => new Date(p.dueDate))
        );
        const savedAmounts = [...(sale.payments || [])]
          .sort((a: { paymentNumber: number }, b: { paymentNumber: number }) => a.paymentNumber - b.paymentNumber)
          .map((p: { amount: number }) => p.amount);
        const sortedPlans = [...(sale.payments || [])].sort(
          (a: { paymentNumber: number }, b: { paymentNumber: number }) => a.paymentNumber - b.paymentNumber
        );
        setOriginal({
          paymentType: sale.paymentType || 'CASH',
          numberOfPayments: sale.numberOfPayments || 1,
          downPayment: sale.downPayment || 0,
          totalPrice: sale.totalPrice || 0,
          paid: Math.round(sortedPlans.reduce((s: number, p: { paidAmount?: number }) => s + (p.paidAmount || 0), 0) * 100) / 100,
          firstDue: sortedPlans.length ? new Date(sortedPlans[0].dueDate) : null,
        });
        setPaymentAmounts(
          savedAmounts.length === sale.numberOfPayments && !planError(savedAmounts, sale.totalPrice - (sale.downPayment || 0))
            ? savedAmounts
            : null
        );
        setFormData({
          clientId: sale.clientId || '',
          departureDate: sale.departureDate ? new Date(sale.departureDate) : null,
          returnDate: sale.returnDate ? new Date(sale.returnDate) : null,
          totalPrice: sale.totalPrice || 0,
          paymentType: sale.paymentType || 'CASH',
          downPayment: sale.downPayment || 0,
          numberOfPayments: sale.numberOfPayments || 1,
          paymentFrequency: sale.paymentFrequency || 'QUINCENAL',
          paymentStartDate: null,
          notes: sale.notes || '',
        });
        setItinerary(sanitizeItinerary(sale.itinerary));
        if (Array.isArray(sale.items) && sale.items.length > 0) {
          setBookingItems(sale.items.map((item: any) => ({
            ...item,
            departureTime: item.departureTime ? new Date(item.departureTime) : null,
            arrivalTime: item.arrivalTime ? new Date(item.arrivalTime) : null,
            returnDepartureTime: item.returnDepartureTime ? new Date(item.returnDepartureTime) : null,
            returnArrivalTime: item.returnArrivalTime ? new Date(item.returnArrivalTime) : null,
            tourDate: item.tourDate ? new Date(item.tourDate) : null,
            supplierDeadline: item.supplierDeadline ? new Date(item.supplierDeadline) : null,
            passengers: item.passengers || [],
          })));
        }
      }
    }).catch(() => {
      toast.error('No se pudo cargar la venta');
    }).finally(() => setLoading(false));
  }, [saleId]); // eslint-disable-line react-hooks/exhaustive-deps

  const netCost = bookingItems.reduce((sum, item) => sum + (item.cost || 0), 0);
  // Destino del viaje (el de la primera habitacion): titulo del dia de llegada al armar el itinerario
  const tripDestinationName = destinations.find((d) => d.id === bookingItems.find((i) => i.type === 'HOTEL' && i.destinationId)?.destinationId)?.name ?? null;
  // Con precio de venta por servicio, el total es la suma de los servicios
  const servicesTotal = saleTotalFromItems(bookingItems);
  useEffect(() => {
    if (servicesTotal !== null) setFormData((p) => (p.totalPrice === servicesTotal ? p : { ...p, totalPrice: servicesTotal }));
  }, [servicesTotal]);
  const profit = formData.totalPrice - netCost;
  // ¿Se rehace el plan? (mismo criterio que la API) y lo ya abonado al plan
  const paidSoFar = original?.paid ?? 0;
  const planRebuilds = !!original && (
    original.paymentType !== formData.paymentType ||
    original.numberOfPayments !== formData.numberOfPayments ||
    original.downPayment !== (formData.downPayment || 0) ||
    original.totalPrice !== formData.totalPrice
  );
  const planChangeIssue = planRebuilds
    ? planChangeError({ paid: paidSoFar, paymentType: formData.paymentType, financed: formData.totalPrice - (formData.downPayment || 0) })
    : null;
  // Sin fecha de inicio elegida, el plan nuevo sigue el calendario actual (igual que la API)
  const planAnchor = original?.firstDue ? planStartFromFirstDue(original.firstDue, formData.paymentFrequency) : null;
  const profitPercent = netCost > 0 ? ((profit / netCost) * 100) : 0;

  // Borrador de la edicion: si se cae el internet o se cierra la pestaña, los cambios no se pierden
  const editValue = useMemo(() => ({ formData, bookingItems, itinerary, sellerId, paymentAmounts, paymentDates }), [formData, bookingItems, itinerary, sellerId, paymentAmounts, paymentDates]);
  const editBaseline = useRef<string | null>(null);
  if (!loading && editBaseline.current === null) editBaseline.current = JSON.stringify(editValue);
  // Cambios sin guardar: se marcan en amarillo hasta que se guardan (o se regresan al valor original)
  const saved = useMemo<typeof editValue | null>(
    () => (editBaseline.current ? JSON.parse(editBaseline.current) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loading]
  );
  const d = useDirty(saved?.formData ?? null, formData);
  const itemsDiff = useMemo(() => diffById(saved?.bookingItems ?? null, bookingItems, ITEM_DIFF_IGNORE), [saved, bookingItems]);
  const extraChanges = saved
    ? [
        !sameValue(saved.itinerary, itinerary),
        !sameValue(saved.sellerId, sellerId),
        !sameValue(saved.paymentAmounts, paymentAmounts) || !sameValue(saved.paymentDates, paymentDates),
      ].filter(Boolean).length
    : 0;
  const unsavedCount = d.count + itemsDiff.count + extraChanges;
  const { dialog: unsavedDialog } = useUnsavedGuard(unsavedCount > 0 && !saving);
  const mark = (k: keyof FormData, before?: string) => <UnsavedMark show={d.is(k)} before={before ?? d.before(k)} />;
  const PAYMENT_LABEL: Record<string, string> = { CASH: 'Contado', CREDIT: 'Crédito' };
  const FREQUENCY_LABEL: Record<string, string> = { QUINCENAL: 'Quincenal', MENSUAL: 'Mensual', PERSONALIZADO: 'Personalizado' };

  const draft = useFormDraft({
    scope: loading ? null : `sale-edit:${saleId}`,
    value: editValue,
    isEmpty: (d) => JSON.stringify(d) === editBaseline.current,
    restore: (d) => {
      setFormData({ ...initialFormData, ...d.formData });
      setBookingItems(Array.isArray(d.bookingItems) ? d.bookingItems : []);
      if (d.itinerary !== undefined) setItinerary(sanitizeItinerary(d.itinerary));
      setSellerId(d.sellerId ?? null);
      setPaymentAmounts(d.paymentAmounts ?? null);
      setPaymentDates(d.paymentDates ?? null);
    },
  });

  // Sin internet al guardar: se guarda solo al volver la conexion
  const saveLater = useSaveWhenOnline(() => handleSave());
  const handleSave = async () => {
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
    if (planChangeIssue) {
      toast.error('Plan de pagos', { description: planChangeIssue });
      return;
    }
    if (formData.paymentType === 'CREDIT' && paymentAmounts) {
      const planIssue = planError(paymentAmounts, formData.totalPrice - (formData.downPayment || 0));
      if (planIssue) {
        toast.error('Plan de pagos', { description: planIssue });
        return;
      }
    }
    setSaving(true);
    try {
      const res = await fetchOnline(`/api/sales/${saleId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: formData.clientId,
          sellerId,
          paymentAmounts: formData.paymentType === 'CREDIT' ? paymentAmounts : null,
          paymentDates:
            formData.paymentType === 'CREDIT' && formData.paymentFrequency === 'PERSONALIZADO' && paymentDates
              ? paymentDates.map((d) => d.toISOString())
              : null,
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
            departureTime: item.departureTime instanceof Date ? item.departureTime.toISOString() : item.departureTime || null,
            arrivalTime: item.arrivalTime instanceof Date ? item.arrivalTime.toISOString() : item.arrivalTime || null,
            returnDepartureTime: item.returnDepartureTime instanceof Date ? item.returnDepartureTime.toISOString() : item.returnDepartureTime || null,
            returnArrivalTime: item.returnArrivalTime instanceof Date ? item.returnArrivalTime.toISOString() : item.returnArrivalTime || null,
            tourDate: item.tourDate instanceof Date ? item.tourDate.toISOString() : item.tourDate || null,
            supplierDeadline: item.supplierDeadline instanceof Date ? item.supplierDeadline.toISOString() : item.supplierDeadline || null,
          })),
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '');
      toast.success('Venta actualizada exitosamente');
      draft.discard();
      router.push('/sales');
    } catch (err) {
      if (isOfflineError(err)) {
        saveLater.queue();
        toast.warning('Sin conexión', { description: 'Tu trabajo está a salvo. Se guardará solo al volver el internet.' });
        return;
      }
      toast.error((err as Error).message || 'No se pudo actualizar la venta');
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
  const missing = [
    !formData.clientId && 'cliente',
    formData.totalPrice <= 0 && 'precio de venta',
    formData.paymentType === 'CREDIT' && formData.totalPrice > 0 && formData.downPayment >= formData.totalPrice && 'anticipo menor al total',
    planChangeIssue && 'revisar el plan de pagos',
  ].filter(Boolean) as string[];
  const step3Done = formData.totalPrice > 0 && !missing.some((m) => m !== 'cliente');
  const summaryProps = {
    itemsCount: bookingItems.length,
    itineraryDays: totalDays(itinerary),
    netCost,
    total: formData.totalPrice,
    paymentType: formData.paymentType,
    downPayment: formData.downPayment,
    numberOfPayments: formData.numberOfPayments,
    frequency: formData.paymentFrequency,
    clientName: selectedClient?.fullName,
    missing,
    actionLabel: 'Guardar cambios',
    onAction: () => handleSave(),
    saving,
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 pb-8">
      <PendingSaveBanner queued={saveLater.queued} what="venta" onCancel={saveLater.cancel} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/sales">
            <Button variant="ghost" size="icon" aria-label="Volver a ventas"><ArrowLeft className="w-5 h-5" /></Button>
          </Link>
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Editar venta</h1>
            <p className="text-xs text-muted-foreground">Cambia lo que necesites. Solo lo marcado con <span className="text-red-500">*</span> es obligatorio.</p>
            <DraftStatus savedAt={draft.savedAt} />
          </div>
        </div>
        <UnsavedCount count={unsavedCount} />
      </div>
      {unsavedDialog}

      {/* Tiempo real: avisa si alguien mas edita este registro */}
      <EditingPresence resource={`sales:${saleId}`} noun="esta venta" />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          {/* ① Cliente y viaje */}
          <FormStep n={1} title="Cliente y viaje" description="¿Para quién es y cuándo viaja?" done={!!formData.clientId}>
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">Cliente * <FormHint k="client" />{mark('clientId', clients.find((c) => c.id === saved?.formData.clientId)?.fullName)}</Label>
              <div className="flex gap-2">
                <Popover open={clientComboOpen} onOpenChange={setClientComboOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" data-empty={!formData.clientId} className={cn('h-11 flex-1 justify-between font-normal', dirtyRing(d.is('clientId')))}>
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

            <AgentSelect module="ventas" value={sellerId} onChange={setSellerId} autoSelectMe={false} />

            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">Fecha de salida <OptionalTag /> <FormHint k="dates" />{mark('departureDate')}</Label>
                  <DatePicker
                    className={dirtyRing(d.is('departureDate'))}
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
                  <Label className="flex items-center gap-1.5">Fecha de regreso <OptionalTag />{mark('returnDate')}</Label>
                  <DatePicker
                    className={dirtyRing(d.is('returnDate'))}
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
              originalItems={saved?.bookingItems ?? null}
            />
          </FormStep>

          {/* ③ Cobro */}
          <FormStep n={3} title="Precio y cobro" description="Cuánto paga el cliente y cómo." done={step3Done}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">Precio de venta * <FormHint k="price" />{mark('totalPrice')}</Label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg font-semibold text-muted-foreground">$</span>
                  <Input
                    type="number"
                    inputMode="decimal"
                    value={formData.totalPrice || ''}
                    onChange={(e) => setFormData(p => ({ ...p, totalPrice: parseFloat(e.target.value) || 0 }))}
                    onBlur={() => { if (servicesTotal === null && netCost > 0 && formData.totalPrice < netCost) setFormData(p => ({ ...p, totalPrice: netCost })); }}
                    readOnly={servicesTotal !== null}
                    className={cn('h-12 pl-7 text-xl font-semibold tabular-nums', servicesTotal !== null && 'cursor-not-allowed bg-muted/60', dirtyRing(d.is('totalPrice')))}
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
              <Label className="flex items-center gap-1.5">Tipo de pago * <FormHint k="paymentType" />{mark('paymentType', PAYMENT_LABEL[saved?.formData.paymentType ?? ''])}</Label>
              <PaymentTypePicker value={formData.paymentType} onChange={(v) => setFormData(p => ({ ...p, paymentType: v }))} />
            </div>

            {/* Ya hay abonos: el plan nuevo los reacomoda (o no se puede guardar) */}
            {planRebuilds && paidSoFar > 0 && (
              <div className={cn(
                'rounded-lg border p-3 text-xs leading-relaxed',
                planChangeIssue
                  ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
                  : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'
              )}>
                {planChangeIssue ?? (
                  <>
                    <p className="font-semibold">Esta venta ya tiene ${paidSoFar.toLocaleString('es-MX')} abonados al plan.</p>
                    <p>Al guardar, el plan se rehace y ese dinero se acomoda en orden desde el pago #1: no se pierde ningún abono ni cambia lo registrado en Cobros.</p>
                  </>
                )}
              </div>
            )}

            {formData.paymentType === 'CREDIT' && (
              <div className="space-y-4 rounded-xl border border-dashed bg-muted/20 p-4 animate-in fade-in slide-in-from-top-1">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2"><Label className="flex items-center gap-1.5">Anticipo <FormHint k="downPayment" />{mark('downPayment')}</Label><Input className={dirtyRing(d.is('downPayment'))} type="number" inputMode="decimal" min={0} value={formData.downPayment || ''} placeholder="0" onChange={(e) => setFormData(p => ({ ...p, downPayment: parseFloat(e.target.value) || 0 }))} /></div>
                  <div className="space-y-2"><Label className="flex items-center gap-1.5">Número de pagos <FormHint k="numberOfPayments" />{mark('numberOfPayments')}</Label><Input className={dirtyRing(d.is('numberOfPayments'))} type="number" inputMode="numeric" min={1} max={24} value={formData.numberOfPayments} onChange={(e) => setFormData(p => ({ ...p, numberOfPayments: Math.min(24, Math.max(1, parseInt(e.target.value) || 1)) }))} /></div>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1.5">Frecuencia <FormHint k="frequency" />{mark('paymentFrequency', FREQUENCY_LABEL[saved?.formData.paymentFrequency ?? ''])}</Label>
                    <Select value={formData.paymentFrequency} onValueChange={(v: 'QUINCENAL' | 'MENSUAL' | 'PERSONALIZADO') => setFormData(p => ({ ...p, paymentFrequency: v }))}>
                      <SelectTrigger className={dirtyRing(d.is('paymentFrequency'))}><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="QUINCENAL">Quincenal</SelectItem><SelectItem value="MENSUAL">Mensual</SelectItem><SelectItem value="PERSONALIZADO">Personalizado (fechas libres)</SelectItem></SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="flex items-center gap-1.5">Primer pago <FormHint k="firstPayment" />{mark('paymentStartDate')}</Label>
                    <DatePicker
                      className={dirtyRing(d.is('paymentStartDate'))}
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
                    startDate={formData.paymentStartDate ?? planAnchor}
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
          </FormStep>

          {/* ④ Itinerario */}
          <FormStep
            n={4}
            title="Itinerario"
            description="Día por día, qué incluye y qué no. Lo verá tu cliente en su link y en el PDF del itinerario."
            optional
            done={!isItineraryEmpty(itinerary)}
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
            {d.is('notes') && <p className="mb-2 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">Notas modificadas{mark('notes')}</p>}
            <Textarea className={dirtyRing(d.is('notes'))} value={formData.notes} onChange={(e) => setFormData(p => ({ ...p, notes: e.target.value }))} placeholder="Ej.: prefiere habitación en piso alto, viaja con mascota…" rows={3} />
          </MoreDetails>

          {/* Celular: total y boton siempre a la mano */}
          <SaleSummary mode="mobile" {...summaryProps} />
        </div>

        <div className="hidden lg:sticky lg:top-20 lg:block">
          <SaleSummary mode="desktop" {...summaryProps} />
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
    </div>
  );
}
