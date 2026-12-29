'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { playConvertAnimation } from '@/components/convert-celebration';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { HistoryButton } from '@/components/record-history';
import { QuoteLinkButton } from '@/components/quote-link-dialog';
import { SendToChatButton, useSendIntent } from '@/components/inbox/send-to-chat';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Loader2,
  Download,
  User,
  MapPin,
  CreditCard,
  Truck,
  ShoppingCart,
  CalendarClock,
  Clock,
  AlertTriangle,
  Hotel,
  Plane,
  ListOrdered,
  MapPinned,
  Package,
  Pencil,
} from 'lucide-react';
import Link from 'next/link';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { toast } from '@/lib/toast';
// El PDF (jsPDF) se descarga hasta que se usa
const generateQuotationPdf: typeof import('@/lib/generate-quotation-pdf').generateQuotationPdf = (...args) =>
  import('@/lib/generate-quotation-pdf').then((m) => m.generateQuotationPdf(...args));
import { useCan } from '@/hooks/use-can';
import { ItemPriceBlock, ItemPriceCells, ItemPriceHeads } from '@/components/item-price';
import { PageSkeleton } from '@/components/skeletons';
import { InitialPaymentAccount } from '@/components/initial-payment-account';
import { frequencyLabel } from '@/lib/payment-plan';
import { DEFAULT_PAYMENT_METHOD } from '@/lib/payment-methods';
import { SupplierAllocation, useSupplierDebts, type AllocationValue } from '@/components/supplier-allocation';
import { BackButton, useCrumbLabel } from '@/components/nav-trail';
import { EntityIcon } from '@/components/entity-link';
import { QuoteAcceptanceCard, type QuoteAcceptanceInfo } from '@/components/quote-acceptance-card';
import { ItineraryView } from '@/components/itinerary/itinerary-view';
import { PresentQuoteButton } from '@/components/presentation/present-quote';
import { isItineraryEmpty, sanitizeItinerary } from '@/lib/itinerary';
import { serviceAgenda, type AgendaItem } from '@/lib/service-agenda';

interface PaymentPlan {
  id: string;
  paymentNumber: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  status: string;
  paidDate?: string;
  notes?: string;
}

interface BookingItem {
  id: string;
  type: string;
  description?: string;
  cost: number;
  sortOrder: number;
  hotelId?: string;
  hotel?: {
    id: string;
    name: string;
    stars?: number;
    diamonds?: number;
    plan?: string;
    checkIn?: string;
    checkOut?: string;
    checkInNote?: string;
    checkOutNote?: string;
    idRequirement?: string;
    includes?: string[];
    notIncludes?: string[];
    images?: string[];
  };
  roomType?: string;
  numAdults?: number;
  numChildren?: number;
  freeChildren?: number;
  pricePerNight?: number;
  numNights?: number;
  checkIn?: string | null;
  checkOut?: string | null;
  serviceDate?: string | null;
  returnServiceDate?: string | null;
  plan?: string;
  airline?: string;
  flightNumber?: string;
  origin?: string;
  flightDestination?: string;
  departureTime?: string;
  arrivalTime?: string;
  flightClass?: string;
  direction?: string;
  tourName?: string;
  tourDate?: string;
  numPeople?: number;
  pricePerPerson?: number;
  transportType?: string;
  isInternational?: boolean;
  returnDepartureTime?: string;
  returnArrivalTime?: string;
  returnFlightNumber?: string;
}

interface Quotation extends QuoteAcceptanceInfo {
  id: string;
  totalPrice: number;
  priceDisplay?: string;
  netCost: number;
  paymentType: string;
  downPayment: number;
  numberOfPayments: number;
  saleDate: string;
  status: string;
  notes?: string;
  expirationDate?: string;
  itinerary?: unknown;
  client: {
    id: string;
    fullName: string;
    phone: string;
    email?: string;
  };
  departureDate?: string;
  returnDate?: string;
  numAdults?: number;
  numChildren?: number;
  destination?: {
    id: string;
    name: string;
    season?: {
      id: string;
      name: string;
      color: string;
    };
  };
  payments: PaymentPlan[];
  tenant?: {
    name: string;
    phone?: string;
    email?: string;
    address?: string;
    logo?: string;
    policies?: string | null;
  };
  supplierId?: string;
  supplierDeadline?: string;
  supplier?: {
    id: string;
    name: string;
    phone: string;
    email?: string;
    serviceType: string;
  };
  items?: BookingItem[];
  creatorName?: string;
  paymentFrequency?: string;
}

export default function QuotationDetailPage() {
  const can = useCan();
  const params = useParams();
  const router = useRouter();
  const sendIntent = useSendIntent();
  const id = params.id as string;
  const [quotation, setQuotation] = useState<Quotation | null>(null);
  const [loading, setLoading] = useState(true);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  useCrumbLabel(quotation ? `Cotización ${quotation.id.slice(-8).toUpperCase()}` : null);
  const [converting, setConverting] = useState(false);
  const [convertBankAccountId, setConvertBankAccountId] = useState('');
  const [convertNote, setConvertNote] = useState('');
  const [convertMethod, setConvertMethod] = useState<string>(DEFAULT_PAYMENT_METHOD);
  const [showConvertDialog, setShowConvertDialog] = useState(false);
  const [convertAllocations, setConvertAllocations] = useState<AllocationValue[]>([]);
  const convertDebts = useSupplierDebts(id, showConvertDialog);

  useEffect(() => {
    fetchQuotation();
  }, [id]);

  const fetchQuotation = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/quotations/${id}`);
      if (res.ok) {
        const data = await res.json();
        setQuotation(data);
      } else {
        toast.error('No se pudo cargar la cotización');
      }
    } catch {
      toast.error('Error al cargar los datos');
    } finally {
      setLoading(false);
    }
  };

  const isCash = quotation?.paymentType === 'CASH';

  const handleDownloadReceipt = async () => {
    if (!quotation) return;
    setGeneratingPdf(true);
    try {
      await generateQuotationPdf(quotation);
      toast.success('PDF descargado', { description: 'Cotización descargada correctamente' });
    } catch {
      toast.error('No se pudo generar el PDF');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleConvertToSale = async () => {
    setConverting(true);
    try {
      const res = await fetch(`/api/quotations/${id}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bankAccountId: convertBankAccountId || null, supplierAllocations: convertBankAccountId ? convertAllocations : [], initialPaymentNote: convertBankAccountId ? convertNote : null, initialPaymentMethod: convertBankAccountId ? convertMethod : null }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '');
      // La cotizacion gira y se vuelve pase de abordar; despues se abre la venta
      await playConvertAnimation({
        clientName: quotation?.client?.fullName,
        folio: id.slice(-8).toUpperCase(),
        total: quotation?.totalPrice,
      });
      toast.success('Convertida a venta', { description: 'La cotización se ha convertido a venta exitosamente' });
      router.push(`/sales/${id}`);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo convertir la cotización');
    } finally {
      setConverting(false);
      setShowConvertDialog(false);
    }
  };

  const formatDate = (date: string) => {
    return format(new Date(date), "d 'de' MMM, yyyy", { locale: es });
  };

  const getExpirationBadge = () => {
    if (!quotation?.expirationDate) return null;
    const exp = new Date(quotation.expirationDate);
    const now = new Date();
    const diffDays = Math.ceil((exp.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) {
      return (
        <Badge className="bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border-red-200 dark:border-red-800">
          <AlertTriangle className="w-3 h-3 mr-1" />
          Vencida
        </Badge>
      );
    }
    if (diffDays <= 3) {
      return (
        <Badge className="bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400 border-orange-200 dark:border-orange-800">
          <Clock className="w-3 h-3 mr-1" />
          Vence en {diffDays} día{diffDays !== 1 ? 's' : ''}
        </Badge>
      );
    }
    return (
      <Badge className="bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 border-green-200 dark:border-green-800">
        <Clock className="w-3 h-3 mr-1" />
        Vigente hasta {formatDate(quotation.expirationDate)}
      </Badge>
    );
  };

  if (loading) {
    return (
      <PageSkeleton variant="detail" />
    );
  }

  if (!quotation) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">Cotización no encontrada</p>
        <Link href="/quotations">
          <Button className="mt-4">Volver a Cotizaciones</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center space-x-4">
          <BackButton fallback="/quotations" fallbackLabel="Cotizaciones" />
          <div>
            <div className="flex items-center gap-3">
              <h1 className="flex items-center gap-2 text-3xl font-bold"><EntityIcon kind="quote" className="h-8 w-8 rounded-lg [&>svg]:h-4 [&>svg]:w-4" /> Detalle de Cotización</h1>
              {getExpirationBadge()}
            </div>
            <div className="flex items-center gap-3 mt-1">
              <p className="text-muted-foreground">
                Folio: {quotation.id.slice(-8).toUpperCase()}
              </p>
              {quotation.creatorName && (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-gradient-to-br from-amber-500 to-orange-500 text-white text-[10px] font-semibold">
                    {quotation.creatorName.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)}
                  </span>
                  Agente: {quotation.creatorName}
                </span>
              )}
              <HistoryButton entity="quotations" entityId={quotation.id} title={`Folio ${quotation.id.slice(-8).toUpperCase()}`} />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={handleDownloadReceipt}
            disabled={generatingPdf}
            className="bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600"
          >
            {generatingPdf ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <Download className="w-4 h-4 mr-2" />
            )}
            Descargar Cotización PDF
          </Button>
          <SendToChatButton
            kind="quote"
            docId={quotation.id}
            clientId={quotation.client.id}
            buildPdf={() => generateQuotationPdf(quotation, { download: false })}
            autoOpen={sendIntent.open}
            conversationId={sendIntent.conversation}
          />
          {/* Presentacion a pantalla completa (encima de la pagina) para mostrarla frente al cliente */}
          <PresentQuoteButton quoteId={quotation.id} />
          <QuoteLinkButton quoteId={quotation.id} />
          {can('cotizaciones', 'edit') && can('ventas', 'create') && (<Button
            onClick={() => setShowConvertDialog(true)}
            variant="outline"
            className="border-green-300 text-green-700 hover:bg-green-50 dark:border-green-700 dark:text-green-400 dark:hover:bg-green-950/30"
          >
            <ShoppingCart className="w-4 h-4 mr-2" />
            Convertir a Venta
          </Button>)}
        </div>
      </div>

      {/* Constancia: el cliente acepto (y firmo) desde su link */}
      <QuoteAcceptanceCard info={quotation} />

      {/* Client & Trip Info */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6">
          <div className="flex items-center gap-2 mb-4">
            <User className="w-5 h-5 text-amber-500" />
            <h3 className="text-lg font-semibold">Cliente</h3>
          </div>
          <div className="space-y-3">
            <div>
              <p className="text-sm text-muted-foreground">Nombre</p>
              <p className="font-medium">{quotation.client?.fullName}</p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-sm text-muted-foreground">Teléfono</p>
                <p className="font-medium">{quotation.client?.phone}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Email</p>
                <p className="font-medium">{quotation.client?.email || '-'}</p>
              </div>
            </div>
          </div>
        </Card>

        <Card className="p-6">
          <div className="flex items-center gap-2 mb-4">
            <MapPin className="w-5 h-5 text-green-500" />
            <h3 className="text-lg font-semibold">Viaje</h3>
          </div>
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <p className="font-medium">{quotation.destination?.name}</p>
              {quotation.destination?.season && (
                <span
                  className="inline-block w-3 h-3 rounded-full"
                  style={{ backgroundColor: quotation.destination.season.color }}
                  title={quotation.destination.season.name}
                />
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-sm text-muted-foreground">Salida</p>
                <p className="font-medium">{quotation.departureDate ? formatDate(quotation.departureDate) : '—'}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Regreso</p>
                <p className="font-medium">{quotation.returnDate ? formatDate(quotation.returnDate) : '—'}</p>
              </div>
            </div>
            {quotation.expirationDate && (
              <div>
                <p className="text-sm text-muted-foreground">Fecha de Expiración</p>
                <p className="font-medium flex items-center gap-1">
                  <CalendarClock className="w-4 h-4" />
                  {formatDate(quotation.expirationDate)}
                </p>
              </div>
            )}
            {quotation.destination?.season && (
              <div>
                <p className="text-sm text-muted-foreground">Temporada</p>
                <p className="font-medium">{quotation.destination.season.name}</p>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Supplier Info */}
      {quotation.supplier && (
        <Card className="p-6">
          <div className="flex items-center gap-2 mb-4">
            <Truck className="w-5 h-5 text-orange-500" />
            <h3 className="text-lg font-semibold">Proveedor</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Nombre</p>
              <p className="font-medium">{quotation.supplier.name}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Tipo de Servicio</p>
              <Badge variant="secondary">{quotation.supplier.serviceType}</Badge>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Teléfono</p>
              <p className="font-medium">{quotation.supplier.phone}</p>
            </div>
            {quotation.supplierDeadline && (
              <div>
                <p className="text-sm text-muted-foreground">Fecha Limite</p>
                <p className="font-medium flex items-center gap-1">
                  <CalendarClock className="w-4 h-4" />
                  {formatDate(quotation.supplierDeadline)}
                </p>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Booking Items / Services */}
      {quotation.items && quotation.items.length > 0 && (() => {
        const hotelItems = quotation.items!.filter(i => i.type === 'HOTEL');
        const flightItems = quotation.items!.filter(i => i.type === 'FLIGHT');
        const tourItems = quotation.items!.filter(i => i.type === 'TOUR');
        const transferItems = quotation.items!.filter(i => i.type === 'TRANSFER');
        const otherItems = quotation.items!.filter(i => !['HOTEL', 'FLIGHT', 'TOUR', 'TRANSFER'].includes(i.type));
        const totalItemsCost = quotation.items!.reduce((sum, i) => sum + (i.cost || 0), 0);
        const planLabels: Record<string, string> = { AI: 'All Inclusive', EP: 'Solo Hospedaje', MAP: 'Media Pensión', AP: 'Pensión Completa', BB: 'Bed & Breakfast' };
        const formatTime = (d?: string) => d ? format(new Date(d), "HH:mm") : '';
        const formatItemDate = (d?: string) => d ? format(new Date(d), "d MMM yyyy", { locale: es }) : '';

        return (
          <Card className="p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Package className="w-5 h-5 text-indigo-500" />
                <h3 className="text-lg font-semibold">Servicios del Paquete</h3>
              </div>
              <Badge variant="secondary">{quotation.items!.length} servicio{quotation.items!.length !== 1 ? 's' : ''}</Badge>
            </div>

            <div className="space-y-4">
              {/* Hotel Items */}
              {hotelItems.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <Hotel className="w-4 h-4 text-blue-500" />
                    <h4 className="font-medium text-blue-700 dark:text-blue-400">Hospedaje</h4>
                  </div>
                  {/* Mobile/tablet: stacked cards */}
                  <div className="lg:hidden space-y-2">
                    {hotelItems.map((item) => (
                      <div key={item.id} className="p-3 rounded-lg border bg-blue-50/50 dark:bg-blue-950/20 space-y-1.5">
                        <div className="flex justify-between items-start gap-2">
                          <p className="font-medium">{item.hotel?.name || item.description || '-'}</p>
                          <ItemPriceBlock item={item} />
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                          <span>{item.roomType || '-'}</span>
                          <span>{item.plan ? (planLabels[item.plan] || item.plan) : '-'}</span>
                          <span>{item.numAdults || 0}A {(item.numChildren || 0) > 0 ? `+ ${item.numChildren}N` : ''}</span>
                          {item.checkIn && item.checkOut && <span>{formatItemDate(item.checkIn)} → {formatItemDate(item.checkOut)}</span>}
                          <span>{item.numNights || '-'} noches</span>
                          <span>${(item.pricePerNight || 0).toLocaleString('es-MX')}/noche</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  {/* Desktop/tablet-landscape: full table */}
                  <div className="hidden lg:block rounded-lg border overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-blue-50 dark:bg-blue-950/30">
                          <TableHead>Hotel</TableHead>
                          <TableHead>Tipo Hab.</TableHead>
                          <TableHead>Plan</TableHead>
                          <TableHead>Fechas</TableHead>
                          <TableHead className="text-center">Ocupación</TableHead>
                          <TableHead className="text-center">Noches</TableHead>
                          <TableHead className="text-right">$/Noche</TableHead>
                          <ItemPriceHeads />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {hotelItems.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell className="font-medium">{item.hotel?.name || item.description || '-'}</TableCell>
                            <TableCell>{item.roomType || '-'}</TableCell>
                            <TableCell>{item.plan ? (planLabels[item.plan] || item.plan) : '-'}</TableCell>
                            <TableCell className="whitespace-nowrap">
                              {item.checkIn && item.checkOut ? `${formatItemDate(item.checkIn)} → ${formatItemDate(item.checkOut)}` : '-'}
                            </TableCell>
                            <TableCell className="text-center">
                              {item.numAdults || 0}A {(item.numChildren || 0) > 0 ? `+ ${item.numChildren}N` : ''}
                            </TableCell>
                            <TableCell className="text-center">{item.numNights || '-'}</TableCell>
                            <TableCell className="text-right">${(item.pricePerNight || 0).toLocaleString('es-MX')}</TableCell>
                            <ItemPriceCells item={item} />
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}

              {/* Flight Items */}
              {flightItems.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <Plane className="w-4 h-4 text-cyan-500" />
                    <h4 className="font-medium text-cyan-700 dark:text-cyan-400">Vuelos</h4>
                  </div>
                  {/* Mobile/tablet: stacked cards */}
                  <div className="lg:hidden space-y-2">
                    {flightItems.map((item) => (
                      <div key={item.id} className="p-3 rounded-lg border bg-cyan-50/50 dark:bg-cyan-950/20 space-y-1.5">
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex items-center gap-2">
                            <Badge variant={item.direction === 'IDA' ? 'default' : 'secondary'}>
                              {item.direction === 'IDA' ? 'Ida' : 'Regreso'}
                            </Badge>
                            <p className="font-medium">{item.airline || '-'}</p>
                          </div>
                          <ItemPriceBlock item={item} />
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                          <span>{item.origin} → {item.flightDestination}</span>
                          <span>{item.flightNumber || '-'}</span>
                          <span>
                            {item.serviceDate ? `${formatItemDate(item.serviceDate)} · ` : ''}{item.departureTime ? formatTime(item.departureTime) : '-'}
                            {item.arrivalTime ? ` - ${formatTime(item.arrivalTime)}` : ''}
                          </span>
                          <span>{item.flightClass || '-'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  {/* Desktop/tablet-landscape: full table */}
                  <div className="hidden lg:block rounded-lg border overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-cyan-50 dark:bg-cyan-950/30">
                          <TableHead>Dirección</TableHead>
                          <TableHead>Aerolínea</TableHead>
                          <TableHead>Vuelo</TableHead>
                          <TableHead>Ruta</TableHead>
                          <TableHead>Horario</TableHead>
                          <TableHead>Clase</TableHead>
                          <ItemPriceHeads />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {flightItems.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell>
                              <Badge variant={item.direction === 'IDA' ? 'default' : 'secondary'}>
                                {item.direction === 'IDA' ? 'Ida' : 'Regreso'}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-medium">{item.airline || '-'}</TableCell>
                            <TableCell>{item.flightNumber || '-'}</TableCell>
                            <TableCell>{item.origin} → {item.flightDestination}</TableCell>
                            <TableCell>
                              {item.serviceDate ? `${formatItemDate(item.serviceDate)} · ` : ''}{item.departureTime ? formatTime(item.departureTime) : '-'}
                              {item.arrivalTime ? ` - ${formatTime(item.arrivalTime)}` : ''}
                            </TableCell>
                            <TableCell>{item.flightClass || '-'}</TableCell>
                            <ItemPriceCells item={item} />
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}

              {/* Tour Items */}
              {tourItems.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <MapPinned className="w-4 h-4 text-amber-500" />
                    <h4 className="font-medium text-amber-700 dark:text-amber-400">Tours</h4>
                  </div>
                  {/* Mobile/tablet: stacked cards */}
                  <div className="lg:hidden space-y-2">
                    {tourItems.map((item) => (
                      <div key={item.id} className="p-3 rounded-lg border bg-amber-50/50 dark:bg-amber-950/20 space-y-1.5">
                        <div className="flex justify-between items-start gap-2">
                          <p className="font-medium">{item.tourName || item.description || '-'}</p>
                          <ItemPriceBlock item={item} />
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                          <span>{item.tourDate ? formatItemDate(item.tourDate) : '-'}</span>
                          <span>{item.numPeople || '-'} personas</span>
                          <span>${(item.pricePerPerson || 0).toLocaleString('es-MX')}/persona</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  {/* Desktop/tablet-landscape: full table */}
                  <div className="hidden lg:block rounded-lg border overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-amber-50 dark:bg-amber-950/30">
                          <TableHead>Tour</TableHead>
                          <TableHead>Fecha</TableHead>
                          <TableHead className="text-center">Personas</TableHead>
                          <TableHead className="text-right">$/Persona</TableHead>
                          <ItemPriceHeads />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {tourItems.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell className="font-medium">{item.tourName || item.description || '-'}</TableCell>
                            <TableCell>{item.tourDate ? formatItemDate(item.tourDate) : '-'}</TableCell>
                            <TableCell className="text-center">{item.numPeople || '-'}</TableCell>
                            <TableCell className="text-right">${(item.pricePerPerson || 0).toLocaleString('es-MX')}</TableCell>
                            <ItemPriceCells item={item} />
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}

              {/* Transfer Items */}
              {transferItems.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <Truck className="w-4 h-4 text-green-500" />
                    <h4 className="font-medium text-green-700 dark:text-green-400">Transporte Terrestre</h4>
                  </div>
                  {/* Mobile/tablet: stacked cards */}
                  <div className="lg:hidden space-y-2">
                    {transferItems.map((item) => {
                      const isRoundTrip = item.direction === 'IDA_Y_VUELTA';
                      const dirLabel = isRoundTrip ? 'Ida y Vuelta' : item.direction === 'IDA' ? 'Ida' : 'Regreso';
                      const dep = [item.serviceDate ? formatItemDate(item.serviceDate) : '', item.departureTime ? formatTime(item.departureTime) : ''].filter(Boolean).join(' · ');
                      const arr = item.arrivalTime ? formatTime(item.arrivalTime) : '';
                      let timeStr = dep + (arr ? ` - ${arr}` : '');
                      if (isRoundTrip) {
                        const retDep = item.returnDepartureTime ? formatTime(item.returnDepartureTime) : '';
                        const retArr = item.returnArrivalTime ? formatTime(item.returnArrivalTime) : '';
                        if (retDep || retArr) timeStr += (timeStr ? '\nReg: ' : 'Reg: ') + retDep + (retArr ? ` - ${retArr}` : '');
                      }
                      return (
                        <div key={item.id} className="p-3 rounded-lg border bg-green-50/50 dark:bg-green-950/20 space-y-1.5">
                          <div className="flex justify-between items-start gap-2">
                            <p className="font-medium">{item.transportType || '-'} · {dirLabel}</p>
                            <ItemPriceBlock item={item} />
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                            <span>{item.origin || '?'} → {item.flightDestination || '?'}</span>
                            <span className="whitespace-pre-line">{timeStr || '-'}</span>
                            <span>{item.numPeople || '-'} pasajeros</span>
                            <span>{item.isInternational ? 'Internacional' : 'Nacional'}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {/* Desktop/tablet-landscape: full table */}
                  <div className="hidden lg:block rounded-lg border overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-green-50 dark:bg-green-950/30">
                          <TableHead>Unidad</TableHead>
                          <TableHead>Dirección</TableHead>
                          <TableHead>Ruta</TableHead>
                          <TableHead>Horario</TableHead>
                          <TableHead className="text-center">Pasajeros</TableHead>
                          <TableHead>Modalidad</TableHead>
                          <ItemPriceHeads />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {transferItems.map((item) => {
                          const isRoundTrip = item.direction === 'IDA_Y_VUELTA';
                          const dirLabel = isRoundTrip ? 'Ida y Vuelta' : item.direction === 'IDA' ? 'Ida' : 'Regreso';
                          const dep = [item.serviceDate ? formatItemDate(item.serviceDate) : '', item.departureTime ? formatTime(item.departureTime) : ''].filter(Boolean).join(' · ');
                          const arr = item.arrivalTime ? formatTime(item.arrivalTime) : '';
                          let timeStr = dep + (arr ? ` - ${arr}` : '');
                          if (isRoundTrip) {
                            const retDep = item.returnDepartureTime ? formatTime(item.returnDepartureTime) : '';
                            const retArr = item.returnArrivalTime ? formatTime(item.returnArrivalTime) : '';
                            if (retDep || retArr) timeStr += (timeStr ? '\nReg: ' : 'Reg: ') + retDep + (retArr ? ` - ${retArr}` : '');
                          }
                          return (
                            <TableRow key={item.id}>
                              <TableCell className="font-medium">{item.transportType || '-'}</TableCell>
                              <TableCell>{dirLabel}</TableCell>
                              <TableCell>{item.origin || '?'} → {item.flightDestination || '?'}</TableCell>
                              <TableCell className="whitespace-pre-line">{timeStr || '-'}</TableCell>
                              <TableCell className="text-center">{item.numPeople || '-'}</TableCell>
                              <TableCell>{item.isInternational ? 'Internacional' : 'Nacional'}</TableCell>
                              <ItemPriceCells item={item} />
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}

              {/* Other Items */}
              {otherItems.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <Package className="w-4 h-4 text-muted-foreground" />
                    <h4 className="font-medium text-foreground/80">Otros</h4>
                  </div>
                  {/* Mobile/tablet: stacked cards */}
                  <div className="lg:hidden space-y-2">
                    {otherItems.map((item) => (
                      <div key={item.id} className="p-3 rounded-lg border bg-muted/40 flex justify-between items-start gap-2">
                        <p className="font-medium">{item.description || '-'}</p>
                        <ItemPriceBlock item={item} />
                      </div>
                    ))}
                  </div>
                  {/* Desktop/tablet-landscape: full table */}
                  <div className="hidden lg:block rounded-lg border overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/50">
                          <TableHead>Descripción</TableHead>
                          <ItemPriceHeads />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {otherItems.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell className="font-medium">{item.description || '-'}</TableCell>
                            <ItemPriceCells item={item} />
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}

              {/* Total */}
              <div className="flex justify-end pt-2 border-t">
                <div className="text-right">
                  <p className="text-sm text-muted-foreground">Costo Neto Total de Servicios</p>
                  <p className="text-xl font-bold">${totalItemsCost.toLocaleString('es-MX')}</p>
                </div>
              </div>
            </div>
          </Card>
        );
      })()}

      {/* Como ve el precio el cliente (si no es solo el total) */}
      {quotation.priceDisplay === 'ITEMS' || quotation.priceDisplay === 'BOTH' ? (
        <p className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-300">
          <ListOrdered className="h-4 w-4 shrink-0" />
          {quotation.priceDisplay === 'ITEMS'
            ? 'Tu cliente ve el precio de cada servicio, sin el total (link, presentación y PDF).'
            : 'Tu cliente ve el precio de cada servicio y el total (link, presentación y PDF).'}
        </p>
      ) : null}

      {/* Financial Summary */}
      {isCash ? (
        <Card className="p-6 bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-amber-600 dark:text-amber-400 font-medium">Total del Viaje</p>
              <p className="text-3xl font-bold text-amber-700 dark:text-amber-300 mt-1">
                ${quotation.totalPrice?.toLocaleString('es-MX')}
              </p>
            </div>
            <Badge className="bg-amber-600 text-white text-sm px-3 py-1">
              Pago de Contado
            </Badge>
          </div>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            <Card className="p-6 bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-800">
              <p className="text-sm text-green-600 dark:text-green-400 font-medium">Total del Viaje</p>
              <p className="text-3xl font-bold text-green-700 dark:text-green-300 mt-1">
                ${quotation.totalPrice?.toLocaleString('es-MX')}
              </p>
            </Card>
            {quotation.downPayment > 0 && (
              <Card className="p-6 bg-purple-50 dark:bg-purple-950/20 border-purple-200 dark:border-purple-800">
                <p className="text-sm text-purple-600 dark:text-purple-400 font-medium">Anticipo</p>
                <p className="text-3xl font-bold text-purple-700 dark:text-purple-300 mt-1">
                  ${quotation.downPayment?.toLocaleString('es-MX')}
                </p>
              </Card>
            )}
            <Card className="p-6 bg-orange-50 dark:bg-orange-950/20 border-orange-200 dark:border-orange-800">
              <p className="text-sm text-orange-600 dark:text-orange-400 font-medium">{quotation.numberOfPayments} Pagos de</p>
              <p className="text-3xl font-bold text-orange-700 dark:text-orange-300 mt-1">
                ${quotation.numberOfPayments > 0
                  ? Math.floor((quotation.totalPrice - (quotation.downPayment || 0)) / quotation.numberOfPayments).toLocaleString('es-MX')
                  : 0}
              </p>
            </Card>
          </div>

          {/* Payment Plan Table - Read Only */}
          <Card>
            <div className="p-6 border-b">
              <div className="flex items-center gap-2 flex-wrap">
                <CreditCard className="w-5 h-5 text-amber-500" />
                <h3 className="text-lg font-semibold">Plan de Pagos Propuesto</h3>
                <Badge variant="secondary" className="ml-2">Vista previa</Badge>
                {quotation.paymentFrequency && (
                  <Badge variant="outline" className="text-xs">
                    {frequencyLabel(quotation.paymentFrequency)}
                  </Badge>
                )}
              </div>
            </div>

            {/* Mobile/tablet: stacked cards */}
            <div className="lg:hidden divide-y">
              {quotation.payments?.map((payment) => (
                <div key={payment.id} className="p-4 flex justify-between items-center gap-2">
                  <span className="text-sm text-muted-foreground">
                    #{payment.paymentNumber} · {formatDate(payment.dueDate)}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">${payment.amount.toLocaleString('es-MX')}</span>
                    <Badge variant="secondary">Pendiente</Badge>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop/tablet-landscape: full table */}
            <div className="hidden lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">#</TableHead>
                  <TableHead>Fecha de Vencimiento</TableHead>
                  <TableHead className="text-right">Monto</TableHead>
                  <TableHead>Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {quotation.payments?.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell className="font-medium">{payment.paymentNumber}</TableCell>
                    <TableCell>{formatDate(payment.dueDate)}</TableCell>
                    <TableCell className="text-right">
                      ${payment.amount.toLocaleString('es-MX')}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">Pendiente</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
          </Card>
        </>
      )}

      {/* Itinerario (sale en el link del cliente y en la presentacion) */}
      {(() => {
        const itinerary = sanitizeItinerary(quotation.itinerary);
        if (!itinerary || isItineraryEmpty(itinerary)) return null;
        return (
          <Card className="p-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold">Itinerario</h3>
              {can('cotizaciones', 'edit') && (
                <Link href={`/quotations/${quotation.id}/edit`}>
                  <Button variant="ghost" size="sm" className="gap-1.5">
                    <Pencil className="h-3.5 w-3.5" /> Editar
                  </Button>
                </Link>
              )}
            </div>
            <ItineraryView
              itinerary={itinerary}
              departureDate={quotation.departureDate}
              returnDate={quotation.returnDate}
              agenda={serviceAgenda((quotation.items ?? []) as AgendaItem[], quotation.departureDate)}
            />
          </Card>
        );
      })()}

      {/* Notes */}
      {quotation.notes && (
        <Card className="p-6">
          <h3 className="text-lg font-semibold mb-2">Notas</h3>
          <p className="text-muted-foreground">{quotation.notes}</p>
        </Card>
      )}

      {/* Convert to Sale Dialog */}
      <Dialog open={showConvertDialog} onOpenChange={setShowConvertDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Convertir a Venta</DialogTitle>
            <DialogDescription>
              Esta cotización se convertirá en una venta real. El plan de pagos se regenerará con fechas a partir de hoy.
              Esta acción no se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg p-3 space-y-1">
              <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                Cliente: {quotation.client?.fullName}
              </p>
              <p className="text-sm text-amber-700 dark:text-amber-400">
                Destino: {quotation.destination?.name || '-'}
              </p>
              <p className="text-sm text-amber-700 dark:text-amber-400">
                Total: ${quotation.totalPrice?.toLocaleString('es-MX')}
              </p>
            </div>
            <div className="mt-4">
              <InitialPaymentAccount
                amount={quotation.paymentType === 'CASH' ? quotation.totalPrice : quotation.downPayment || 0}
                cash={quotation.paymentType === 'CASH'}
                value={convertBankAccountId}
                onChange={setConvertBankAccountId}
                note={convertNote}
                onNoteChange={setConvertNote}
                method={convertMethod}
                onMethodChange={setConvertMethod}
              />
              {convertBankAccountId && (
                <div className="mt-3">
                  <SupplierAllocation
                    amount={quotation.paymentType === 'CASH' ? quotation.totalPrice : quotation.downPayment || 0}
                    debts={convertDebts}
                    value={convertAllocations}
                    onChange={setConvertAllocations}
                  />
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowConvertDialog(false)}
              disabled={converting}
            >
              Cancelar
            </Button>
            <Button
              onClick={handleConvertToSale}
              disabled={converting}
              className="bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600"
            >
              {converting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              <ShoppingCart className="w-4 h-4 mr-2" />
              Confirmar Conversión
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
