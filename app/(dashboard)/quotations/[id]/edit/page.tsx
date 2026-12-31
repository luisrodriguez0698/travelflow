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
import { Card } from '@/components/ui/card';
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
  Plus, Pencil, Loader2, Save, ArrowLeft, Check, ChevronsUpDown, FileText,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { BookingItemsForm, BookingItemData } from '@/components/booking-items-form';
import { FormHint } from '@/components/form-hints';
import { toast } from '@/lib/toast';
import { firstItemDateProblem, toDate } from '@/lib/item-dates';
import { allItemsPriced, normalizePriceDisplay, type PriceDisplay } from '@/lib/price-breakdown';
import { PriceDisplayPicker } from '@/components/quotations/price-display-picker';
import { PageSkeleton } from '@/components/skeletons';
import { AgentSelect } from '@/components/agent-select';
import { PaymentPlanEditor } from '@/components/payment-plan-editor';
import { planError } from '@/lib/payment-plan';
import { saleTotalFromItems } from '@/lib/booking-pricing';
import { ItineraryEditor } from '@/components/itinerary/itinerary-editor';
import { sanitizeItinerary, type Itinerary } from '@/lib/itinerary';
import { EditingPresence } from '@/components/editing-presence';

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
  expirationDate: Date | null;
  priceDisplay: PriceDisplay;
}

const initialFormData: FormData = {
  clientId: '', departureDate: null, returnDate: null,
  totalPrice: 0, paymentType: 'CASH', downPayment: 0, numberOfPayments: 1,
  paymentFrequency: 'QUINCENAL', paymentStartDate: null, notes: '', expirationDate: null, priceDisplay: 'TOTAL',
};

export default function EditQuotationPage() {
  const router = useRouter();
  const params = useParams();
  const quotationId = params.id as string;
  const [saving, setSaving] = useState(false);
  // Agente al que pertenece (por defecto quien la crea)
  const [sellerId, setSellerId] = useState<string | null>(null);
  // Montos del plan editados a mano (null = reparto sugerido)
  const [paymentAmounts, setPaymentAmounts] = useState<number[] | null>(null);
  // Plan personalizado: fecha pactada de cada pago
  const [paymentDates, setPaymentDates] = useState<Date[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [clients, setClients] = useState<Client[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [bookingItems, setBookingItems] = useState<BookingItemData[]>([]);
  const [itinerary, setItinerary] = useState<Itinerary | null>(null);
  const [formData, setFormData] = useState<FormData>(initialFormData);

  const [clientComboOpen, setClientComboOpen] = useState(false);

  const [showClientModal, setShowClientModal] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [newClient, setNewClient] = useState({ fullName: '', phone: '', email: '' });
  const [savingInline, setSavingInline] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch(`/api/quotations/${quotationId}`).then(r => r.ok ? r.json() : null),
      fetch('/api/clients?all=true').then(r => r.ok ? r.json() : []),
      fetch('/api/destinations').then(r => r.ok ? r.json() : []),
      fetch('/api/seasons').then(r => r.ok ? r.json() : []),
      fetch('/api/suppliers?all=true').then(r => r.ok ? r.json() : []),
    ]).then(([quotation, c, d, s, sup]) => {
      setClients(c);
      setDestinations(d);
      setSeasons(s);
      setSuppliers(sup);
      if (quotation) {
        setSellerId(quotation.createdBy ?? null);
        // Montos guardados del plan (si cuadran con el saldo, se muestran como personalizados)
        // Fechas guardadas: punto de partida si el plan es (o se vuelve) personalizado
        setPaymentDates(
          [...(quotation.payments || [])]
            .sort((a: { paymentNumber: number }, b: { paymentNumber: number }) => a.paymentNumber - b.paymentNumber)
            .map((p: { dueDate: string }) => new Date(p.dueDate))
        );
        const savedAmounts = [...(quotation.payments || [])]
          .sort((a: { paymentNumber: number }, b: { paymentNumber: number }) => a.paymentNumber - b.paymentNumber)
          .map((p: { amount: number }) => p.amount);
        setPaymentAmounts(
          savedAmounts.length === quotation.numberOfPayments && !planError(savedAmounts, quotation.totalPrice - (quotation.downPayment || 0))
            ? savedAmounts
            : null
        );
        setFormData({
          clientId: quotation.clientId || '',
          departureDate: quotation.departureDate ? new Date(quotation.departureDate) : null,
          returnDate: quotation.returnDate ? new Date(quotation.returnDate) : null,
          totalPrice: quotation.totalPrice || 0,
          paymentType: quotation.paymentType || 'CASH',
          downPayment: quotation.downPayment || 0,
          numberOfPayments: quotation.numberOfPayments || 1,
          paymentFrequency: quotation.paymentFrequency || 'QUINCENAL',
          paymentStartDate: null,
          notes: quotation.notes || '',
          expirationDate: quotation.expirationDate ? new Date(quotation.expirationDate) : null,
          priceDisplay: normalizePriceDisplay(quotation.priceDisplay),
        });
        setItinerary(sanitizeItinerary(quotation.itinerary));
        if (Array.isArray(quotation.items) && quotation.items.length > 0) {
          setBookingItems(quotation.items.map((item: any) => ({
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
      toast.error('No se pudo cargar la cotizacion');
    }).finally(() => setLoading(false));
  }, [quotationId]); // eslint-disable-line react-hooks/exhaustive-deps

  const netCost = bookingItems.reduce((sum, item) => sum + (item.cost || 0), 0);
  // Destino del viaje (el de la primera habitacion): titulo del dia de llegada al armar el itinerario
  const tripDestinationName = destinations.find((d) => d.id === bookingItems.find((i) => i.type === 'HOTEL' && i.destinationId)?.destinationId)?.name ?? null;
  // Con precio de venta por servicio, el total es la suma de los servicios
  const servicesTotal = saleTotalFromItems(bookingItems);
  useEffect(() => {
    if (servicesTotal !== null) setFormData((p) => (p.totalPrice === servicesTotal ? p : { ...p, totalPrice: servicesTotal }));
  }, [servicesTotal]);
  const profit = formData.totalPrice - netCost;
  const profitPercent = netCost > 0 ? ((profit / netCost) * 100) : 0;

  // Borrador de la edicion: si se cae el internet o se cierra la pestaña, los cambios no se pierden
  const editValue = useMemo(() => ({ formData, bookingItems, itinerary, sellerId, paymentAmounts, paymentDates }), [formData, bookingItems, itinerary, sellerId, paymentAmounts, paymentDates]);
  const editBaseline = useRef<string | null>(null);
  if (!loading && editBaseline.current === null) editBaseline.current = JSON.stringify(editValue);
  const draft = useFormDraft({
    scope: loading ? null : `quotation-edit:${quotationId}`,
    value: editValue,
    isEmpty: (d) => JSON.stringify(d) === editBaseline.current,
    restore: (d) => {
      setFormData({ ...initialFormData, ...d.formData });
      setBookingItems(Array.isArray(d.bookingItems) ? d.bookingItems : []);
      setItinerary(sanitizeItinerary(d.itinerary));
      setSellerId(d.sellerId ?? null);
      setPaymentAmounts(d.paymentAmounts ?? null);
      setPaymentDates(d.paymentDates ?? null);
    },
  });

  // Cambios sin guardar: se marcan en amarillo hasta que se guardan (o se regresan al valor original)
  const original = useMemo<typeof editValue | null>(
    () => (editBaseline.current ? JSON.parse(editBaseline.current) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loading]
  );
  const d = useDirty(original?.formData ?? null, formData);
  const itemsDiff = useMemo(() => diffById(original?.bookingItems ?? null, bookingItems, ITEM_DIFF_IGNORE), [original, bookingItems]);
  const extraChanges = original
    ? [
        !sameValue(original.itinerary, itinerary),
        !sameValue(original.sellerId, sellerId),
        !sameValue(original.paymentAmounts, paymentAmounts) || !sameValue(original.paymentDates, paymentDates),
      ].filter(Boolean).length
    : 0;
  const unsavedCount = d.count + itemsDiff.count + extraChanges;
  const { dialog: unsavedDialog } = useUnsavedGuard(unsavedCount > 0 && !saving);
  const mark = (k: keyof FormData, before?: string) => <UnsavedMark show={d.is(k)} before={before ?? d.before(k)} />;
  const PAYMENT_LABEL: Record<string, string> = { CASH: 'Contado', CREDIT: 'Crédito' };
  const FREQUENCY_LABEL: Record<string, string> = { QUINCENAL: 'Quincenal', MENSUAL: 'Mensual', PERSONALIZADO: 'Personalizado' };
  const DISPLAY_LABEL: Record<string, string> = { TOTAL: 'Solo el total', ITEMS: 'Precio por servicio', BOTH: 'Por servicio y total' };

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
    if (formData.priceDisplay !== 'TOTAL' && !allItemsPriced(bookingItems)) {
      toast.error('Falta el precio de algún servicio', { description: 'Ponle precio de venta a todos los servicios o elige "Solo total".' });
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
      const res = await fetchOnline(`/api/quotations/${quotationId}`, {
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
          expirationDate: formData.expirationDate ? formData.expirationDate.toISOString() : null,
          priceDisplay: formData.priceDisplay,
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
      toast.success('Cotizacion actualizada exitosamente');
      draft.discard();
      router.push('/quotations');
    } catch (err) {
      if (isOfflineError(err)) {
        saveLater.queue();
        toast.warning('Sin conexión', { description: 'Tu trabajo está a salvo. Se guardará solo al volver el internet.' });
        return;
      }
      toast.error((err as Error).message || 'No se pudo actualizar la cotizacion');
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
    } catch { toast.error('Error de conexion'); }
    finally { setSavingInline(false); }
  };

  if (loading) {
    return (
      <PageSkeleton variant="form" />
    );
  }

  return (
    <div className="space-y-4 pb-8">
      <PendingSaveBanner queued={saveLater.queued} what="cotización" onCancel={saveLater.cancel} />
      {/* Page header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/quotations">
            <Button variant="ghost" size="icon"><ArrowLeft className="w-5 h-5" /></Button>
          </Link>
          <div>
            <h1 className="text-xl font-bold">Editar Cotizacion</h1>
            <p className="text-xs text-muted-foreground">Modifica la informacion y los servicios del paquete</p>
            <DraftStatus savedAt={draft.savedAt} />
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
          <UnsavedCount count={unsavedCount} />
          <Button onClick={handleSave} disabled={saving} className="bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600">
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
            Guardar Cambios
          </Button>
        </div>
      </div>
      {unsavedDialog}

      {/* Tiempo real: avisa si alguien mas edita este registro */}

      <EditingPresence resource={`quotations:${quotationId}`} noun="esta cotización" />


      {/* Two-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_440px] gap-6 items-start">

        {/* ── LEFT COLUMN ── */}
        <div className="space-y-5">

          {/* Card 1: Client, Dates */}
          <Card className="p-5 space-y-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Cliente y Fechas</p>

            {/* Client */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">Cliente * <FormHint k="client" />{mark('clientId', clients.find((c) => c.id === original?.formData.clientId)?.fullName)}</Label>
              <div className="flex gap-2">
                <Popover open={clientComboOpen} onOpenChange={setClientComboOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" role="combobox" data-empty={!formData.clientId} className={cn('flex-1 justify-between font-normal', dirtyRing(d.is('clientId')))}>
                      {formData.clientId ? clients.find(c => c.id === formData.clientId)?.fullName || 'Selecciona un cliente' : 'Selecciona un cliente'}
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Buscar cliente..." />
                      <CommandList>
                        <CommandEmpty>No se encontraron clientes.</CommandEmpty>
                        <CommandGroup>
                          {clients.map(c => (
                            <CommandItem key={c.id} value={`${c.fullName} ${c.phone}`} onSelect={() => { setFormData(p => ({ ...p, clientId: c.id })); setClientComboOpen(false); }}>
                              <Check className={cn('mr-2 h-4 w-4', formData.clientId === c.id ? 'opacity-100' : 'opacity-0')} />
                              {c.fullName} — {c.phone}
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                <Button type="button" variant="outline" size="icon" title="Editar cliente" disabled={!formData.clientId}
                  onClick={() => { const c = clients.find(c => c.id === formData.clientId); if (c) { setEditingClientId(c.id); setNewClient({ fullName: c.fullName, phone: c.phone || '', email: c.email || '' }); setShowClientModal(true); } }}>
                  <Pencil className="w-4 h-4" />
                </Button>
                <Button type="button" variant="outline" size="icon" title="Nuevo cliente"
                  onClick={() => { setEditingClientId(null); setNewClient({ fullName: '', phone: '', email: '' }); setShowClientModal(true); }}>
                  <Plus className="w-4 h-4" />
                </Button>
              </div>
            </div>

            <AgentSelect module="cotizaciones" value={sellerId} onChange={setSellerId} autoSelectMe={false} />

            {/* Dates */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">Fecha de Salida <FormHint k="dates" />{mark('departureDate')}</Label>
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
                <Label className="flex items-center gap-1.5">Fecha de Regreso{mark('returnDate')}</Label>
                <DatePicker
                  className={dirtyRing(d.is('returnDate'))}
                  value={formData.returnDate || undefined}
                  minDate={formData.departureDate || undefined}
                  disabled={!formData.departureDate}
                  placeholder={formData.departureDate ? undefined : 'Primero selecciona salida'}
                  onChange={(date) => setFormData(p => ({ ...p, returnDate: date || null }))}
                />
              </div>
            </div>
          </Card>

          {/* Card 2: Pricing */}
          <Card className="p-5 space-y-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Precios y Pagos</p>

            {/* Sale Price + Profit */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">Precio Cotizado ($) * <FormHint k="price" />{mark('totalPrice')}</Label>
                <Input
                  type="number"
                  value={formData.totalPrice || ''}
                  onChange={(e) => setFormData(p => ({ ...p, totalPrice: parseFloat(e.target.value) || 0 }))}
                  onBlur={() => { if (servicesTotal === null && netCost > 0 && formData.totalPrice < netCost) setFormData(p => ({ ...p, totalPrice: netCost })); }}
                  readOnly={servicesTotal !== null}
                  className={cn('text-lg font-semibold', servicesTotal !== null && 'bg-muted/60 cursor-not-allowed', dirtyRing(d.is('totalPrice')))}
                  placeholder="0"
                  min={netCost || 0}
                />
                {servicesTotal !== null ? (
                  <p className="text-xs text-muted-foreground">Suma del precio de venta de cada servicio (edítalo en cada servicio)</p>
                ) : (
                  netCost > 0 && formData.totalPrice < netCost && <p className="text-xs text-red-500">No puede ser menor al costo neto</p>
                )}
              </div>
              {netCost > 0 && formData.totalPrice > 0 && (
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">Ganancia <FormHint k="profit" /></Label>
                  <div className={`flex items-center h-10 px-3 rounded-md border font-semibold text-lg ${profit >= 0 ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800' : 'bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800'}`}>
                    ${profit.toLocaleString('es-MX')}
                  </div>
                  <p className={`text-xs font-medium ${profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>Margen: {profitPercent.toFixed(1)}%</p>
                </div>
              )}
            </div>

            {/* Como ve el precio el cliente (link, presentacion y PDF) */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">¿Cómo ve el precio tu cliente?{mark('priceDisplay', DISPLAY_LABEL[original?.formData.priceDisplay ?? ''])}</Label>
              <PriceDisplayPicker
                value={formData.priceDisplay}
                onChange={(v) => setFormData(p => ({ ...p, priceDisplay: v }))}
                itemsReady={allItemsPriced(bookingItems)}
              />
            </div>

            {/* Payment Type */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">Tipo de Pago * <FormHint k="paymentType" />{mark('paymentType', PAYMENT_LABEL[original?.formData.paymentType ?? ''])}</Label>
              <Select value={formData.paymentType} onValueChange={(v: 'CASH' | 'CREDIT') => setFormData(p => ({ ...p, paymentType: v }))}>
                <SelectTrigger className={dirtyRing(d.is('paymentType'))}><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="CASH">Contado</SelectItem><SelectItem value="CREDIT">Credito</SelectItem></SelectContent>
              </Select>
            </div>

            {/* Credit options */}
            {formData.paymentType === 'CREDIT' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2"><Label className="flex items-center gap-1.5">Anticipo <FormHint k="downPayment" />{mark('downPayment')}</Label><Input className={dirtyRing(d.is('downPayment'))} type="number" min={0} value={formData.downPayment || ''} onChange={(e) => setFormData(p => ({ ...p, downPayment: parseFloat(e.target.value) || 0 }))} /></div>
                  <div className="space-y-2"><Label className="flex items-center gap-1.5">Numero de Pagos <FormHint k="numberOfPayments" />{mark('numberOfPayments')}</Label><Input className={dirtyRing(d.is('numberOfPayments'))} type="number" min={1} max={24} value={formData.numberOfPayments} onChange={(e) => setFormData(p => ({ ...p, numberOfPayments: Math.min(24, Math.max(1, parseInt(e.target.value) || 1)) }))} /></div>
                </div>
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">Frecuencia de Pagos <FormHint k="frequency" />{mark('paymentFrequency', FREQUENCY_LABEL[original?.formData.paymentFrequency ?? ''])}</Label>
                  <Select value={formData.paymentFrequency} onValueChange={(v: 'QUINCENAL' | 'MENSUAL' | 'PERSONALIZADO') => setFormData(p => ({ ...p, paymentFrequency: v }))}>
                    <SelectTrigger className={dirtyRing(d.is('paymentFrequency'))}><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="QUINCENAL">Quincenal</SelectItem><SelectItem value="MENSUAL">Mensual</SelectItem><SelectItem value="PERSONALIZADO">Personalizado (fechas libres)</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">Fecha de primer pago <FormHint k="firstPayment" />{mark('paymentStartDate')}</Label>
                  <DatePicker
                    className={dirtyRing(d.is('paymentStartDate'))}
                    value={formData.paymentStartDate || undefined}
                    onChange={(date) => setFormData(p => ({ ...p, paymentStartDate: date || null }))}
                  />
                  <p className="text-xs text-muted-foreground">
                    {formData.paymentFrequency === 'QUINCENAL'
                      ? 'Selecciona desde qué fecha inicia el plan quincenal (15 o fin de mes)'
                      : formData.paymentFrequency === 'PERSONALIZADO'
                        ? 'Solo sirve para sugerir fechas; en el plan de abajo eliges la fecha pactada de cada pago'
                        : 'Selecciona el mes a partir del cual inicia el plan mensual'}
                  </p>
                </div>
                {/* Plan de pagos (montos editables; sugerido por defecto) */}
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
          </Card>

          {/* Card 3: Notes, Expiration */}
          <Card className="p-5 space-y-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Detalles Adicionales</p>

            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">Notas{mark('notes')}</Label>
              <Textarea className={dirtyRing(d.is('notes'))} value={formData.notes} onChange={(e) => setFormData(p => ({ ...p, notes: e.target.value }))} placeholder="Notas adicionales..." rows={2} />
            </div>

            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">Fecha de Expiracion <FormHint k="expiration" />{mark('expirationDate')}</Label>
              <DatePicker className={dirtyRing(d.is('expirationDate'))} value={formData.expirationDate || undefined} onChange={(date) => setFormData(p => ({ ...p, expirationDate: date || null }))} />
              <p className="text-xs text-muted-foreground">Fecha hasta la cual esta cotizacion es valida</p>
            </div>
          </Card>
          {/* Card 4: Itinerario (opcional; sale en el link del cliente y en la presentacion) */}
          <Card data-tour="form-itinerary" className="p-5 space-y-3">
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Itinerario <span className="normal-case font-normal">(opcional)</span></p>
              <p className="text-xs text-muted-foreground mt-0.5">Lo que hará el cliente cada día. Se ve en su link y en la presentación.</p>
            </div>
            <ItineraryEditor
              value={itinerary}
              onChange={setItinerary}
              departureDate={formData.departureDate}
              returnDate={formData.returnDate}
              services={bookingItems}
              destination={tripDestinationName}
            />
          </Card>
        </div>

        {/* ── RIGHT COLUMN: Services ── */}
        <div className="lg:sticky lg:top-20">
          <Card className="overflow-hidden border-2 border-amber-100 dark:border-amber-900/50">
            <div className="p-4 border-b bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/30">
              <div className="flex items-center gap-2 mb-1">
                <FileText className="w-5 h-5 text-amber-500" />
                <h2 className="font-semibold text-sm">Servicios del Paquete</h2>
                <FormHint k="services" side="bottom" />
              </div>
              <p className="text-[11px] text-muted-foreground">Agrega hospedaje, vuelos, tours y otros servicios</p>
              {(netCost > 0 || formData.totalPrice > 0) && (
                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
                  {netCost > 0 && (
                    <div>
                      <p className="flex items-center gap-1 text-[10px] text-muted-foreground uppercase tracking-wide font-medium">Costo neto <FormHint k="netCost" /></p>
                      <p className="font-semibold text-sm">${netCost.toLocaleString('es-MX')}</p>
                    </div>
                  )}
                  {formData.totalPrice > 0 && (
                    <div>
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium">Precio cotizado</p>
                      <p className="font-semibold text-sm text-emerald-600 dark:text-emerald-400">${formData.totalPrice.toLocaleString('es-MX')}</p>
                    </div>
                  )}
                  {netCost > 0 && formData.totalPrice > 0 && (
                    <div className="col-span-2 border-t pt-1.5 mt-0.5">
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium">Ganancia</p>
                      <p className={`font-semibold text-sm ${profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                        ${profit.toLocaleString('es-MX')} ({profitPercent.toFixed(1)}%)
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="p-4 lg:max-h-[calc(100vh-400px)] lg:overflow-y-auto">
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
                isSale={false}
                originalItems={original?.bookingItems ?? null}
              />
            </div>
          </Card>
        </div>
      </div>

      {/* ── Inline Client Modal ── */}
      <Dialog open={showClientModal} onOpenChange={(open) => { setShowClientModal(open); if (!open) { setEditingClientId(null); setNewClient({ fullName: '', phone: '', email: '' }); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingClientId ? 'Editar Cliente' : 'Nuevo Cliente'}</DialogTitle>
            <DialogDescription>{editingClientId ? 'Modifica los datos del cliente' : 'Crea un cliente rapidamente'}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2"><Label>Nombre completo *</Label><Input value={newClient.fullName} onChange={(e) => setNewClient(p => ({ ...p, fullName: e.target.value }))} placeholder="Nombre completo" /></div>
            <div className="space-y-2"><Label>Telefono</Label><PhoneInput value={newClient.phone} onChange={(v) => setNewClient(p => ({ ...p, phone: v }))} /></div>
            <div className="space-y-2"><Label>Email</Label><Input value={newClient.email} onChange={(e) => setNewClient(p => ({ ...p, email: e.target.value }))} placeholder="Email (opcional)" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowClientModal(false)}>Cancelar</Button>
            <Button onClick={handleSaveClient} disabled={savingInline}>{savingInline && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}{editingClientId ? 'Guardar Cambios' : 'Crear Cliente'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
