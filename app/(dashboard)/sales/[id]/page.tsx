'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { IDEMPOTENCY_HEADER, newIdempotencyKey } from '@/lib/offline-save';
import { useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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
  FileText,
  Plus,
  Loader2,
  Download,
  Calendar,
  User,
  MapPin,
  CreditCard,
  Truck,
  CalendarClock,
  Check,
  Hotel,
  Plane,
  MapPinned,
  Package,
  TrendingUp,
  Info,
  Pencil,
  MessageCircle,
  UserPlus,
  Wallet,
  LayoutGrid,
  FolderOpen,
  History as HistoryIcon,
  ArrowRight,
  Link2,
  Ban,
  MoreHorizontal,
} from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ReservationCodes } from '@/components/sales/reservation-codes';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import Link from 'next/link';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { toast } from '@/lib/toast';
import { toast as notify } from '@/lib/toast';
import dynamic from 'next/dynamic';

// Lo pesado que no se ve al abrir la venta se descarga cuando se usa:
// el PDF del recibo (al tocar el boton), el pasaporte animado, cobros, historial y cancelar
const generateReceiptPdf: typeof import('@/lib/generate-receipt-pdf').generateReceiptPdf = (...args) =>
  import('@/lib/generate-receipt-pdf').then((m) => m.generateReceiptPdf(...args));
const LazyBlock = () => <div className="h-40 w-full animate-pulse rounded-xl bg-muted/50" />;
const SalePassport = dynamic(() => import('@/components/sale-passport').then((m) => m.SalePassport), { loading: LazyBlock });
const SaleCollections = dynamic(() => import('@/components/sale-collections').then((m) => m.SaleCollections), { loading: LazyBlock });
const RecordHistoryPanel = dynamic(() => import('@/components/record-history').then((m) => m.RecordHistoryPanel), { loading: LazyBlock });
const SaleCancelDialog = dynamic(() => import('@/components/sale-cancel-dialog').then((m) => m.SaleCancelDialog));
const SaleRescheduleDialog = dynamic(() => import('@/components/sale-reschedule-dialog').then((m) => m.SaleRescheduleDialog));
import { coverPlan, planStanding, previewAbono, type CoveredRow, type ReceivedPayment } from '@/lib/payment-allocation';
import { InitialPaymentBanner, type InitialPaymentInfo } from '@/components/initial-payment-banner';
import { MoneySummary } from '@/components/money-summary';
import { SaleProgressBar } from '@/components/sale-progress-bar';
import { celebratePayment } from '@/components/payment-celebration';
import { ClientLinkButton } from '@/components/client-link-dialog';
import { SendToChatButton, useSendIntent } from '@/components/inbox/send-to-chat';
import { SupplierAllocation, allocationError, useSupplierDebts, type AllocationValue } from '@/components/supplier-allocation';
import { DatePicker } from '@/components/ui/date-picker';
import { PaymentMethodSelect } from '@/components/payment-method-select';
import { DEFAULT_PAYMENT_METHOD, paymentMethodLabel } from '@/lib/payment-methods';
import { frequencyLabel } from '@/lib/payment-plan';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SaleSuppliers, useSaleSuppliers } from '@/components/sale-suppliers';
import { SaleCharges } from '@/components/sale-charges';
import { whatsappUrl } from '@/lib/message-templates';
import { cn } from '@/lib/utils';
import { useCan } from '@/hooks/use-can';
import { QuoteAcceptanceCard, type QuoteAcceptanceInfo } from '@/components/quote-acceptance-card';
import { ItemPriceBlock, ItemPriceCells, ItemPriceHeads } from '@/components/item-price';
import { PageSkeleton } from '@/components/skeletons';
import { BackButton, useCrumbLabel } from '@/components/nav-trail';
import { InfoHint } from '@/components/info-hint';
import { checkRequired } from '@/lib/required-fields';
import { CreateCashBoxButton } from '@/components/cash-box-button';
import { SaleItineraryTab } from '@/components/itinerary/sale-itinerary-tab';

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

interface BankAccount {
  id: string;
  bankName: string;
  referenceName: string;
  currentBalance: number;
  kind?: string;
  mine?: boolean;
  usable?: boolean;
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
  reservationNumber?: string;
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

interface Sale extends QuoteAcceptanceInfo {
  id: string;
  clientId?: string;
  leadId?: string | null;
  initialPayment?: InitialPaymentInfo;
  /** Dinero real del expediente: cobrado al cliente, pagado a proveedores y lo que queda */
  cashFlow?: { clientPaid: number; supplierPaid: number; available: number };
  totalPrice: number;
  netCost: number;
  paymentType: string;
  downPayment: number;
  numberOfPayments: number;
  saleDate: string;
  status: string;
  notes?: string;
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
  /** Mostrar al cliente el pago sugerido (link, estado de cuenta y resumen) */
  shareSuggestPayment?: boolean;
  /** Cobros reales (anticipo/abonos) para explicar que abono cubrio cada cuota */
  received?: ReceivedPayment[];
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
  /** Itinerario dia por dia (lib/itinerary.ts) */
  itinerary?: unknown;
  passengers?: { name: string; type: string; isHolder?: boolean }[];
  reservationNumber?: string;
  creatorName?: string;
  paymentFrequency?: string;
}

// Pestañas de la venta: todo lo de la venta en un solo lugar
const SALE_TABS = ['resumen', 'cobros', 'proveedores', 'itinerario', 'documentos', 'historial'] as const;
type SaleTab = (typeof SALE_TABS)[number];
const isSaleTab = (v: string): v is SaleTab => (SALE_TABS as readonly string[]).includes(v);

export default function SaleDetailPage() {
  const can = useCan();
  const params = useParams();
  const sendIntent = useSendIntent();
  const id = params.id as string;
  const [sale, setSale] = useState<Sale | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  // Bank accounts
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [selectedBankAccountId, setSelectedBankAccountId] = useState('');

  // Modal for payment
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  // Llave del abono en curso: doble clic o reintento no lo registran dos veces
  const paymentKey = useRef<string | null>(null);
  useEffect(() => {
    if (!isPaymentModalOpen) paymentKey.current = null;
  }, [isPaymentModalOpen]);
  /** Cobro recien registrado cuyo comprobante se pidio abrir ("Enviar comprobante") */
  const [receiptRequest, setReceiptRequest] = useState<string | null>(null);
  const [selectedPayment, setSelectedPayment] = useState<PaymentPlan | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  // Parte del abono que se paga en ese momento a proveedores
  const [paymentAllocations, setPaymentAllocations] = useState<AllocationValue[]>([]);
  // Segundo paso del modal: resumen antes de registrar
  const [paymentConfirming, setPaymentConfirming] = useState(false);
  const supplierDebts = useSupplierDebts(id, isPaymentModalOpen);
  const [paymentNotes, setPaymentNotes] = useState('');
  // Dia en que realmente entro el dinero (por defecto hoy)
  const [paymentDate, setPaymentDate] = useState<Date>(new Date());
  const [paymentMethod, setPaymentMethod] = useState<string>(DEFAULT_PAYMENT_METHOD);
  const [editingDeadline, setEditingDeadline] = useState(false);
  const [deadlineValue, setDeadlineValue] = useState<Date | undefined>(undefined);
  const [savingDeadline, setSavingDeadline] = useState(false);

  useCrumbLabel(sale ? `Venta ${sale.id.slice(-8).toUpperCase()}` : null);

  // Pestaña activa en el #hash: se puede compartir o abrir directo (#cobros, #proveedores...)
  const [tab, setTab] = useState<SaleTab>('resumen');
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1);
      const t = h === 'pagos' || h === 'abonar' ? 'cobros' : h;
      if (isSaleTab(t)) setTab(t);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);
  const changeTab = (value: string) => {
    if (!isSaleTab(value)) return;
    setTab(value);
    // Conserva el estado del router de Next; solo cambia el #
    window.history.replaceState(window.history.state, '', `#${value}`);
  };

  // Desde el vistazo rapido ("Registrar abono"): baja al plan de pagos ya cargado
  const saleLoaded = !!sale;
  useEffect(() => {
    if (!saleLoaded || window.location.hash !== '#pagos') return;
    const t = setTimeout(() => document.getElementById('pagos')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    return () => clearTimeout(t);
  }, [saleLoaded]);

  // #abonar (desde el dashboard, el vistazo rapido o la Torre de control): abre directo
  // el mismo "Registrar abono" del plan. Luego el # pasa a #cobros para que recargar no lo reabra.
  const openAbonoRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!saleLoaded) return;
    const fromHash = () => {
      if (window.location.hash !== '#abonar') return;
      window.history.replaceState(window.history.state, '', '#cobros');
      openAbonoRef.current();
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, [saleLoaded]);

  const loadAccounts = useCallback(() => {
    fetch('/api/bank-accounts?all=true')
      .then((r) => r.json())
      .then((d) => setBankAccounts(Array.isArray(d) ? d.filter((a: BankAccount) => a.usable !== false) : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchSale();
    loadAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Proveedores de la venta (pestaña e insignia): se recargan con la venta
  const suppliersState = useSaleSuppliers(id, sale);

  const fetchSale = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/sales/${id}/payments`);
      if (res.ok) {
        const data = await res.json();
        setSale(data);
      } else {
        toast.error('No se pudo cargar la venta');
      }
    } catch (error) {
      toast.error('Error al cargar los datos');
    } finally {
      setLoading(false);
    }
  };

  const isCash = sale?.paymentType === 'CASH';
  const totalPaid = isCash
    ? (sale?.totalPrice || 0)
    : (sale?.payments?.reduce((sum, p) => sum + (p.paidAmount || 0), 0) || 0) + (sale?.downPayment || 0);
  const remaining = (sale?.totalPrice || 0) - totalPaid;
  const progress = sale?.totalPrice ? Math.round((totalPaid / sale.totalPrice) * 100) : 0;

  const openPaymentModal = (payment: PaymentPlan) => {
    setSelectedPayment(payment);
    const pendingAmount = payment.amount - (payment.paidAmount || 0);
    setPaymentAmount(pendingAmount.toString());
    setPaymentNotes('');
    setPaymentDate(new Date());
    setPaymentMethod(DEFAULT_PAYMENT_METHOD);
    setSelectedBankAccountId('');
    setPaymentAllocations([]);
    setPaymentConfirming(false);
    setIsPaymentModalOpen(true);
  };

  /**
   * Unica entrada a "Registrar abono" en toda la venta: siempre parte de la cuota
   * mas antigua con saldo (el servidor reparte el resto). Sin permiso o sin saldo
   * solo muestra el plan.
   */
  const openAbono = () => {
    setTab('cobros');
    const next = sale?.payments?.find((p) => p.amount - (p.paidAmount || 0) > 0.01);
    if (next && can('ventas', 'payments') && sale?.status !== 'CANCELLED') {
      openPaymentModal(next);
    } else {
      setTimeout(() => document.getElementById('pagos')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    }
  };
  openAbonoRef.current = openAbono;

  /** Hoy: la hora actual. Otro dia: a mediodia (evita que cambie de dia por zona horaria). */
  const paidAtValue = (d: Date) => {
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return now;
    const at = new Date(d);
    at.setHours(12, 0, 0, 0);
    return at;
  };

  const handleRegisterPayment = async () => {
    if (!checkRequired()) return;
    if (!selectedPayment) return;

    const amount = parseFloat(paymentAmount);
    if (isNaN(amount) || amount <= 0) {
      toast.error('Ingresa un monto válido');
      return;
    }

    if (!selectedBankAccountId) {
      toast.error('Selecciona una cuenta bancaria');
      return;
    }

    const allocIssue = allocationError(paymentAllocations, supplierDebts, amount);
    if (allocIssue) {
      toast.error('Pago a proveedores', { description: allocIssue });
      return;
    }

    // Validar que no exceda el saldo total pendiente
    if (amount > remaining) {
      toast.error(`El monto máximo es el saldo total pendiente: $${remaining.toLocaleString('es-MX')}`);
      return;
    }

    if (!paymentConfirming) {
      setPaymentConfirming(true);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/sales/${id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [IDEMPOTENCY_HEADER]: (paymentKey.current ??= newIdempotencyKey()) },
        body: JSON.stringify({
          paymentId: selectedPayment.id,
          amount,
          notes: paymentNotes,
          bankAccountId: selectedBankAccountId,
          paidAt: paidAtValue(paymentDate).toISOString(),
          paymentMethod,
          supplierAllocations: paymentAllocations,
        }),
      });

      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '');

      const data = await res.json();

      // Confeti en cada abono; si liquida la venta, sello de "¡PAGADO!"
      celebratePayment(amount >= remaining - 0.01);
      const collectionId: string | undefined = data.collectionId;
      notify.success(data.message || 'Abono registrado correctamente', {
        description: collectionId ? '¿Se lo mandas al cliente?' : undefined,
        duration: 12000,
        action: collectionId
          ? { label: 'Enviar comprobante', onClick: () => {
                setTab('cobros');
                setReceiptRequest(collectionId);
              },
            }
          : undefined,
      });

      setIsPaymentModalOpen(false);
      fetchSale();
    } catch (error) {
      toast.error((error as Error).message || 'No se pudo registrar el abono');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadReceipt = async () => {
    if (!sale) return;
    setGeneratingPdf(true);
    try {
      await generateReceiptPdf(sale, { paymentPlan: true });
      toast.success('PDF descargado correctamente');
    } catch (error) {
      toast.error('No se pudo generar el PDF');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleSaveDeadline = async () => {
    setSavingDeadline(true);
    try {
      const res = await fetch(`/api/sales/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ supplierDeadline: deadlineValue ? deadlineValue.toISOString() : null }),
      });
      if (res.ok) {
        toast.success('Fecha limite actualizada');
        setEditingDeadline(false);
        fetchSale();
      }
    } catch {
      toast.error('No se pudo actualizar');
    } finally {
      setSavingDeadline(false);
    }
  };

  const formatDate = (date: string) => {
    return format(new Date(date), "d 'de' MMM, yyyy", { locale: es });
  };

  const getStatusBadge = (status: string) => {
    const variants: Record<string, 'default' | 'secondary' | 'destructive'> = {
      PAID: 'default',
      PENDING: 'secondary',
      OVERDUE: 'destructive',
    };
    const labels: Record<string, string> = {
      PAID: 'Pagado',
      PENDING: 'Pendiente',
      OVERDUE: 'Vencido',
    };
    return <Badge variant={variants[status] || 'secondary'}>{labels[status] || status}</Badge>;
  };

  if (loading && !sale) {
    return (
      <PageSkeleton variant="detail" />
    );
  }

  if (!sale) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">Venta no encontrada</p>
        <Link href="/sales">
          <Button className="mt-4">Volver a Ventas</Button>
        </Link>
      </div>
    );
  }

  const folio = sale.id.slice(-8).toUpperCase();
  const settled = isCash || remaining <= 0.01;
  const now = Date.now();
  const overduePayments = isCash
    ? 0
    : (sale.payments ?? []).filter((p) => p.amount - (p.paidAmount || 0) > 0.01 && new Date(p.dueDate).getTime() < now).length;
  const supplierRows = suppliersState.data?.suppliers ?? [];
  const supplierPending = supplierRows.reduce((sum, r) => sum + r.pending, 0);
  const statusPill =
    sale.status === 'CANCELLED'
      ? { label: 'Cancelada', cls: 'bg-red-500/15 text-red-700 dark:text-red-300' }
      : settled
        ? { label: 'Liquidada', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' }
        : { label: 'Por cobrar', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' };
  const clientWa = sale.client?.phone ? whatsappUrl(sale.client.phone, `Hola ${sale.client.fullName.split(/\s+/)[0]}, `) : null;
  const reservations = [
    ...(sale.reservationNumber ? [{ label: 'Reservación general', value: sale.reservationNumber }] : []),
    ...(sale.items ?? [])
      .filter((i) => i.reservationNumber)
      .map((i) => ({
        label: i.type === 'HOTEL' ? i.hotel?.name || 'Hotel' : i.type === 'FLIGHT' ? `Vuelo ${i.airline ?? ''} ${i.flightNumber ?? ''}`.trim() : i.tourName || i.description || 'Servicio',
        value: i.reservationNumber!,
      })),
  ];
  const money = (n: number) => `$${n.toLocaleString('es-MX')}`;

  // Plan de pagos explicado con los cobros reales (solo lectura, no cambia lo guardado)
  const covered = new Map<number, CoveredRow>(
    isCash ? [] : coverPlan(sale.payments ?? [], sale.received ?? []).map((c) => [c.paymentNumber, c])
  );
  const standing = isCash || !(sale.payments ?? []).length ? null : planStanding(sale.payments ?? []);
  const firstPendingPayment = (sale.payments ?? []).find((p) => p.amount - (p.paidAmount || 0) > 0.01);
  // Un solo boton "Registrar abono": montos sugeridos y vista previa del reparto
  const planPending = Math.round((sale.payments ?? []).reduce((s, p) => s + Math.max(0, p.amount - (p.paidAmount || 0)), 0) * 100) / 100;
  const abonoPreview = previewAbono(sale.payments ?? [], parseFloat(paymentAmount) || 0);
  const quickAmounts = [
    standing?.next && { label: 'Siguiente cuota', amount: standing.next.pending },
    standing?.status === 'behind' && { label: 'Ponerse al corriente', amount: Math.abs(standing.diff) },
    planPending > 0 && { label: 'Liquidar todo', amount: planPending },
  ]
    .filter((q): q is { label: string; amount: number } => !!q && q.amount > 0)
    .filter((q, i, all) => all.findIndex((o) => Math.abs(o.amount - q.amount) < 0.01) === i);
  // El anticipo va fuera de las cuotas; se muestra como fila "A" para que el plan sume lo mismo que los cobros
  const downPaymentRow =
    !isCash && (sale.downPayment || 0) > 0
      ? { amount: sale.downPayment, date: sale.received?.find((r) => r.kind === 'anticipo')?.date ?? sale.saleDate }
      : null;
  const shortDate = (d: string) => format(new Date(d), 'd MMM yyyy', { locale: es });
  const coverBadge = (c: CoveredRow | undefined, fallback: string) => {
    if (!c) return getStatusBadge(fallback);
    if (c.state === 'paid') {
      return (
        <div className="flex flex-col items-start gap-0.5">
          <Badge>Pagado</Badge>
          {c.paidLate && <span className="text-[11px] text-amber-600 dark:text-amber-400">con atraso</span>}
          {c.paidEarly && <span className="text-[11px] text-emerald-600 dark:text-emerald-400">adelantado</span>}
        </div>
      );
    }
    if (c.state === 'overdue') return <Badge variant="destructive">Vencido</Badge>;
    if (c.state === 'partial') {
      return <Badge variant="outline" className="border-blue-500/50 text-blue-600 dark:text-blue-300">Parcial</Badge>;
    }
    return <Badge variant="secondary">Pendiente</Badge>;
  };
  const coverPieces = (c: CoveredRow | undefined) =>
    c && c.pieces.length ? (
      <div className="space-y-0.5 text-xs text-muted-foreground">
        {c.pieces.map((piece, i) => (
          <div key={i} className="whitespace-nowrap">
            {shortDate(piece.date)} · <span className="font-medium text-foreground">{money(piece.amount)}</span>
          </div>
        ))}
      </div>
    ) : (
      <span className="text-xs text-muted-foreground">—</span>
    );

  return (
    <div className="space-y-5">
      {/* Encabezado: de quien es la venta, a donde y en que va. El folio ya esta en la ruta de arriba. */}
      <div data-tour="sale-header" className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="flex min-w-0 items-start gap-3 xl:min-w-[24rem] xl:flex-1">
          <BackButton fallback="/sales" fallbackLabel="Ventas" className="mt-1 shrink-0" />
          <div className="min-w-0">
            <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold', statusPill.cls)}>{statusPill.label}</span>
            {/* Nombre completo en hasta 2 renglones (en celular no se corta) */}
            <h1 className="mt-1 line-clamp-2 break-words text-2xl font-bold leading-tight sm:text-3xl">{sale.client?.fullName || 'Venta'}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {sale.destination?.name && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" /> {sale.destination.name}
                </span>
              )}
              {sale.departureDate && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" /> {formatDate(sale.departureDate)}
                  {sale.returnDate ? ` – ${formatDate(sale.returnDate)}` : ''}
                </span>
              )}
              {sale.creatorName && (
                <span className="inline-flex items-center gap-1.5" title={`Vendió: ${sale.creatorName}`}>
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-cyan-500 text-[10px] font-semibold text-white">
                    {sale.creatorName.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)}
                  </span>
                  <span className="hidden sm:inline">{sale.creatorName}</span>
                </span>
              )}
              {/* Codigos de reservacion: el primero a la vista, todos al tocarlo (y se copian) */}
              <ReservationCodes codes={reservations} prefix="Res." className="text-foreground" />
            </p>
          </div>
        </div>

        {/* Acciones: en celular una sola fila (icono arriba, texto corto abajo); lo poco usado va en "Más" */}
        <div className="flex gap-2 sm:flex-wrap xl:justify-end">
          <SendToChatButton
            kind="sale"
            docId={sale.id}
            clientId={sale.client.id}
            buildPdf={() => generateReceiptPdf(sale, { download: false })}
            autoOpen={sendIntent.open}
            conversationId={sendIntent.conversation}
            shortLabel="WhatsApp"
            className={HEADER_ACTION}
          />
          <ClientLinkButton saleId={sale.id} shortLabel="Link" className={HEADER_ACTION} />
          {can('ventas', 'edit') && (
            <Button asChild variant="outline" className={cn(HEADER_ACTION, 'hidden sm:inline-flex')}>
              <Link href={`/sales/${sale.id}/edit`}>
                <Pencil className="mr-2 h-4 w-4" />
                Editar
              </Link>
            </Button>
          )}
          <Button onClick={handleDownloadReceipt} disabled={generatingPdf} variant="gradient" className={HEADER_ACTION}>
            {generatingPdf ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            <span className="sm:hidden">Estado</span>
            <span className="hidden sm:inline">Estado de cuenta</span>
          </Button>
          {can('ventas', 'edit') && (
            // modal={false}: el menu abre dialogos (reprogramar/cancelar) sin dejar la pagina bloqueada
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className={cn(HEADER_ACTION, 'sm:px-3')} aria-label="Más acciones" title="Más acciones">
                  <MoreHorizontal className="mr-2 h-4 w-4" />
                  <span className="sm:hidden">Más</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem asChild className="cursor-pointer sm:hidden">
                  <Link href={`/sales/${sale.id}/edit`}>
                    <Pencil className="mr-2 h-4 w-4" /> Editar venta
                  </Link>
                </DropdownMenuItem>
                {sale.status !== 'CANCELLED' ? (
                  <>
                    <DropdownMenuItem className="cursor-pointer" onSelect={() => setRescheduleOpen(true)}>
                      <CalendarClock className="mr-2 h-4 w-4" /> Reprogramar viaje
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="cursor-pointer text-red-600 focus:bg-red-500/10 focus:text-red-700 dark:text-red-400"
                      onSelect={() => setCancelOpen(true)}
                    >
                      <Ban className="mr-2 h-4 w-4" /> Cancelar venta
                    </DropdownMenuItem>
                  </>
                ) : (
                  <DropdownMenuItem disabled className="hidden text-xs sm:flex">
                    Venta cancelada
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* Venia de una cotizacion que el cliente acepto/firmo */}
      <QuoteAcceptanceCard info={sale} />

      <SaleCancelDialog saleId={sale.id} open={cancelOpen} onOpenChange={setCancelOpen} accounts={bankAccounts} onCancelled={fetchSale} />
      {rescheduleOpen && (
        <SaleRescheduleDialog
          saleId={sale.id}
          open={rescheduleOpen}
          onOpenChange={setRescheduleOpen}
          departureDate={sale.departureDate}
          returnDate={sale.returnDate}
          accounts={bankAccounts}
          suppliers={supplierRows.map((r) => ({ supplierId: r.supplierId, name: r.name }))}
          canCollect={can('ventas', 'payments')}
          onDone={() => {
            fetchSale();
            loadAccounts();
          }}
        />
      )}

      {/* Relacionado: todo lo de esta venta a un clic */}
      <div
        data-tour="sale-related"
        className="-mx-3 flex items-center gap-2 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&>*]:shrink-0 [&>*]:whitespace-nowrap"
      >
        <span className="mr-1 hidden items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:flex">
          Relacionado
          <InfoHint title="Relacionado" side="bottom" align="start">
            <p>Atajos a todo lo que tiene que ver con esta venta: su <b>cliente</b>, el <b>prospecto</b> de donde salió y su <b>WhatsApp</b>.</p>
            <p>
              <b>Saldo</b>: lo que el cliente aún te debe (en rojo si hay pagos vencidos). <b>Proveedores</b>: lo que tú todavía les debes por esta
              venta.
            </p>
          </InfoHint>
        </span>
        {sale.client?.id && can('clientes') && (
          <RelatedChip href={`/clients/${sale.client.id}`} icon={User}>
            Cliente
          </RelatedChip>
        )}
        {sale.leadId && can('prospectos') && (
          <RelatedChip href={`/leads?id=${sale.leadId}`} icon={UserPlus}>
            Prospecto
          </RelatedChip>
        )}
        {clientWa && (
          <a
            href={clientWa}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium hover:bg-emerald-500/10 hover:text-emerald-700"
          >
            <MessageCircle className="h-3.5 w-3.5 text-emerald-600" /> WhatsApp
          </a>
        )}
        <button
          type="button"
          onClick={() => changeTab('cobros')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium hover:bg-muted',
            overduePayments > 0 && 'border-red-500/40 text-red-700 dark:text-red-300'
          )}
        >
          <Wallet className="h-3.5 w-3.5" />
          {settled ? 'Liquidada' : overduePayments > 0 ? `Saldo ${money(remaining)} · ${overduePayments} vencido${overduePayments === 1 ? '' : 's'}` : `Saldo ${money(remaining)}`}
        </button>
        {supplierRows.length > 0 && (
          <button
            type="button"
            onClick={() => changeTab('proveedores')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium hover:bg-muted',
              supplierPending > 0.01 && 'border-orange-500/40 text-orange-700 dark:text-orange-300'
            )}
          >
            <Truck className="h-3.5 w-3.5" />
            {supplierPending > 0.01 ? `Proveedores: debes ${money(supplierPending)}` : 'Proveedores pagados'}
          </button>
        )}
      </div>

      <Tabs value={tab} onValueChange={changeTab}>
        <div data-tour="sale-tabs" className="-mx-3 flex items-center gap-2 overflow-x-auto px-3 sm:mx-0 sm:px-0">
          <TabsList className="h-auto w-max gap-1 p-1">
            <TabsTrigger value="resumen" className="gap-1.5">
              <LayoutGrid className="h-4 w-4" /> Resumen
            </TabsTrigger>
            <TabsTrigger value="cobros" className="gap-1.5">
              <Wallet className="h-4 w-4" /> Cobros
              {overduePayments > 0 && <span className="ml-0.5 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{overduePayments}</span>}
            </TabsTrigger>
            <TabsTrigger value="proveedores" className="gap-1.5">
              <Truck className="h-4 w-4" /> Proveedores
              {supplierPending > 0.01 && <span className="ml-0.5 h-2 w-2 rounded-full bg-orange-500" aria-label="Con saldo pendiente" />}
            </TabsTrigger>
            <TabsTrigger value="itinerario" className="gap-1.5">
              <MapPinned className="h-4 w-4" /> Itinerario
              {!!(sale.itinerary as { days?: unknown[] } | null)?.days?.length && <span className="ml-0.5 h-2 w-2 rounded-full bg-cyan-500" aria-label="Con itinerario" />}
            </TabsTrigger>
            <TabsTrigger value="documentos" className="gap-1.5">
              <FolderOpen className="h-4 w-4" /> Documentos
            </TabsTrigger>
            <TabsTrigger value="historial" className="gap-1.5">
              <HistoryIcon className="h-4 w-4" /> Historial
            </TabsTrigger>
          </TabsList>
          <InfoHint title="Pestañas de la venta" side="bottom" align="end">
            <p>
              <b>Resumen</b>: el viaje y cómo va el dinero. <b>Cobros</b>: plan de pagos del cliente y <b>Registrar abono</b> (el número rojo son pagos
              vencidos).
            </p>
            <p>
              <b>Proveedores</b>: cuánto le debes a cada uno y <b>Pagar</b> ahí mismo (el punto naranja = aún les debes).
            </p>
            <p>
              <b>Itinerario</b>: el día por día del viaje, qué incluye y qué no (sale en el link del cliente y en su propio PDF).
            </p>
            <p>
              <b>Documentos</b>: PDF, link para el cliente y reservaciones. <b>Historial</b>: quién cambió qué y cuándo.
            </p>
          </InfoHint>
        </div>

        {/* ── Resumen ── */}
        <TabsContent value="resumen" className="mt-4 space-y-6">
          {/* Como va el dinero, de un vistazo */}
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="p-5">
              <div className="flex items-baseline justify-between">
                <p className="flex items-center gap-2 font-semibold">
                  <Wallet className="h-4 w-4 text-blue-500" /> Cobro al cliente
                  <InfoHint title="Cobro al cliente">
                    <p>Lo que el cliente te ha pagado de esta venta contra el total.</p>
                    <p>
                      <b>Saldo</b> es lo que falta. Cada abono que registras en <b>Cobros</b> entra a tu cuenta de banco y genera su recibo.
                    </p>
                  </InfoHint>
                </p>
                <p className="text-sm text-muted-foreground">Total {money(sale.totalPrice || 0)}</p>
              </div>
              <div className="mt-3">
                <SaleProgressBar progress={isCash ? 100 : progress} />
              </div>
              <div className="mt-2 flex justify-between text-sm">
                <span className="text-emerald-600 dark:text-emerald-400">Cobrado {money(Math.min(totalPaid, sale.totalPrice || 0))}</span>
                <span className="font-semibold">{settled ? 'Liquidada ✓' : `Saldo ${money(remaining)}`}</span>
              </div>
              {!settled && (
                <button type="button" onClick={() => (can('ventas', 'payments') ? openAbono() : changeTab('cobros'))} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                  {can('ventas', 'payments') ? 'Registrar abono' : 'Ver plan de pagos'} <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </Card>
            <Card className="p-5">
              <div className="flex items-baseline justify-between">
                <p className="flex items-center gap-2 font-semibold">
                  <Truck className="h-4 w-4 text-orange-500" /> Pagos a proveedores
                  <InfoHint title="Pagos a proveedores">
                    <p>Lo que tú le debes a cada proveedor (hotel, aerolínea, mayorista) por esta venta y cuánto ya les pagaste.</p>
                    <p>
                      <b>Ganancia</b> = precio de venta − costo de proveedores. Paga desde la pestaña <b>Proveedores</b> o desde{' '}
                      <b>Proveedores › Lo que debo</b>: es lo mismo.
                    </p>
                  </InfoHint>
                </p>
                {sale.netCost > 0 && <p className="text-sm text-muted-foreground">Ganancia {money(sale.totalPrice - sale.netCost)}</p>}
              </div>
              {supplierRows.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">Sin proveedores con costo en esta venta.</p>
              ) : (
                <ul className="mt-3 space-y-1.5 text-sm">
                  {supplierRows.slice(0, 3).map((r) => (
                    <li key={r.supplierId} className="flex justify-between gap-2">
                      <span className="truncate">{r.name}</span>
                      <span className={r.pending > 0.01 ? 'font-medium text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}>
                        {r.pending > 0.01 ? `Debes ${money(r.pending)}` : 'Pagado ✓'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {supplierRows.length > 0 && (
                <button type="button" onClick={() => changeTab('proveedores')} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                  {supplierPending > 0.01 ? 'Pagar a proveedores' : 'Ver pagos'} <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </Card>
          </div>

          {/* Client & Trip Info */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-6">
              <div className="flex items-center gap-2 mb-4">
                <User className="w-5 h-5 text-blue-500" />
                <h3 className="text-lg font-semibold">Cliente</h3>
              </div>
              <div className="space-y-3">
                <div>
                  <p className="text-sm text-muted-foreground">Nombre</p>
                  <p className="font-medium">{sale.client?.fullName}</p>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-muted-foreground">Teléfono</p>
                    <p className="font-medium">{sale.client?.phone}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Email</p>
                    <p className="font-medium">{sale.client?.email || '-'}</p>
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
                  <p className="font-medium">{sale.destination?.name}</p>
                  {sale.destination?.season && (
                    <span
                      className="inline-block w-3 h-3 rounded-full"
                      style={{ backgroundColor: sale.destination.season.color }}
                      title={sale.destination.season.name}
                    />
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-sm text-muted-foreground">Salida</p>
                    <p className="font-medium">{sale.departureDate ? formatDate(sale.departureDate) : '—'}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Regreso</p>
                    <p className="font-medium">{sale.returnDate ? formatDate(sale.returnDate) : '—'}</p>
                  </div>
                </div>
                {sale.destination?.season && (
                  <div>
                    <p className="text-sm text-muted-foreground">Temporada</p>
                    <p className="font-medium">{sale.destination.season.name}</p>
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Booking Items / Services */}
          {sale.items && sale.items.length > 0 && (() => {
            const hotelItems = sale.items!.filter(i => i.type === 'HOTEL');
            const flightItems = sale.items!.filter(i => i.type === 'FLIGHT');
            const tourItems = sale.items!.filter(i => i.type === 'TOUR');
            const otherItems = sale.items!.filter(i => !['HOTEL', 'FLIGHT', 'TOUR'].includes(i.type));
            const totalItemsCost = sale.items!.reduce((sum, i) => sum + (i.cost || 0), 0);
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
                  <Badge variant="secondary">{sale.items!.length} servicio{sale.items!.length !== 1 ? 's' : ''}</Badge>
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
                            {item.reservationNumber && (
                              <span className="inline-block font-mono text-xs bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-2 py-0.5 rounded">
                                {item.reservationNumber}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                      {/* Desktop/tablet-landscape: full table */}
                      <div className="hidden lg:block rounded-lg border overflow-hidden">
                        <Table>
                          <TableHeader>
                            <TableRow className="bg-blue-50 dark:bg-blue-950/30">
                              <TableHead>Hotel</TableHead>
                              <TableHead># Reservación</TableHead>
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
                                <TableCell>
                                  {item.reservationNumber
                                    ? <span className="font-mono text-xs bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-2 py-0.5 rounded">{item.reservationNumber}</span>
                                    : <span className="text-muted-foreground text-xs">—</span>}
                                </TableCell>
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

          {/* Pasaporte: cada etapa de la venta como un sello */}
          <SalePassport
            saleId={sale.id}
            saleDate={sale.saleDate}
            creatorName={sale.creatorName}
            destination={sale.destination?.name ?? null}
            departureDate={sale.departureDate ?? null}
            settled={!isCash ? remaining <= 0.01 : true}
            refreshKey={sale}
          />

          {/* Notes */}
          {sale.notes && (
            <Card className="p-6">
              <h3 className="text-lg font-semibold mb-2">Notas</h3>
              <p className="text-muted-foreground">{sale.notes}</p>
            </Card>
          )}

        </TabsContent>

        {/* ── Cobros del cliente ── */}
        <TabsContent value="cobros" className="mt-4 space-y-6">
          {/* Anticipo / pago de contado: en que banco entro */}
          <InitialPaymentBanner saleId={sale.id} cash={isCash} info={sale.initialPayment} onRegistered={fetchSale} />

          {/* Financial Summary */}
          {isCash ? (
            <Card className="p-6 bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-emerald-600 dark:text-emerald-400 font-medium">Total del Viaje</p>
                  <p className="text-3xl font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                    ${sale.totalPrice?.toLocaleString('es-MX')}
                  </p>
                </div>
                <Badge className="bg-emerald-600 text-white text-sm px-3 py-1">
                  <Check className="w-4 h-4 mr-1" />
                  Pagado de Contado
                </Badge>
              </div>
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Card className="p-6 bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-800">
                  <p className="text-sm text-green-600 dark:text-green-400 font-medium">Total del Viaje</p>
                  <p className="text-3xl font-bold text-green-700 dark:text-green-300 mt-1">
                    ${sale.totalPrice?.toLocaleString('es-MX')}
                  </p>
                </Card>
                {sale.downPayment > 0 && (
                  <Card className="p-6 bg-purple-50 dark:bg-purple-950/20 border-purple-200 dark:border-purple-800">
                    <p className="text-sm text-purple-600 dark:text-purple-400 font-medium">Anticipo</p>
                    <p className="text-3xl font-bold text-purple-700 dark:text-purple-300 mt-1">
                      ${sale.downPayment?.toLocaleString('es-MX')}
                    </p>
                  </Card>
                )}
                <Card className="p-6 bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800">
                  <p className="text-sm text-blue-600 dark:text-blue-400 font-medium">Total Abonado</p>
                  <p className="text-3xl font-bold text-blue-700 dark:text-blue-300 mt-1">
                    ${totalPaid.toLocaleString('es-MX')}
                  </p>
                </Card>
                <Card className="p-6 bg-orange-50 dark:bg-orange-950/20 border-orange-200 dark:border-orange-800">
                  <p className="text-sm text-orange-600 dark:text-orange-400 font-medium">Saldo Pendiente</p>
                  <p className="text-3xl font-bold text-orange-700 dark:text-orange-300 mt-1">
                    ${remaining.toLocaleString('es-MX')}
                  </p>
                </Card>
              </div>

              {/* Progress Bar */}
              <Card className="p-6">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-sm font-medium">Progreso de pago</span>
                  <span className="text-sm font-medium">{progress}%</span>
                </div>
                <SaleProgressBar progress={progress} />
              </Card>

              {/* Payment Plan Table */}
              <Card id="pagos" className="scroll-mt-20">
                <div className="p-6 border-b">
                  <div className="flex items-center gap-2 flex-wrap">
                    <CreditCard className="w-5 h-5 text-purple-500" />
                    <h3 className="text-lg font-semibold">Plan de Pagos</h3>
                    {sale.paymentFrequency && (
                      <Badge variant="outline" className="ml-1 text-xs">
                        {frequencyLabel(sale.paymentFrequency)}
                      </Badge>
                    )}
                    {firstPendingPayment && can('ventas', 'payments') && (
                      <Button size="sm" className="ml-auto" onClick={openAbono}>
                        <Plus className="w-4 h-4 mr-1" />
                        Registrar abono
                      </Button>
                    )}
                  </div>
                  {standing && (
                    <div
                      className={cn(
                        'mt-3 rounded-lg border px-3 py-2 text-sm',
                        standing.status === 'behind' && 'border-red-500/40 bg-red-500/5 text-red-700 dark:text-red-300',
                        standing.status === 'ahead' && 'border-emerald-500/40 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300',
                        (standing.status === 'on-track' || standing.status === 'settled') && 'border-blue-500/30 bg-blue-500/5 text-blue-700 dark:text-blue-300'
                      )}
                    >
                      {standing.status === 'settled' && <b>Plan liquidado.</b>}
                      {standing.status === 'behind' && (
                        <>
                          <b>Atrasado {money(Math.abs(standing.diff))}.</b> A hoy el plan pedía {money(standing.expected)} y el cliente ha
                          abonado {money(standing.paid)}
                          {standing.overdueCount > 0 && ` (${standing.overdueCount} cuota${standing.overdueCount === 1 ? '' : 's'} vencida${standing.overdueCount === 1 ? '' : 's'})`}.
                        </>
                      )}
                      {standing.status === 'ahead' && (
                        <>
                          <b>Adelantado {money(standing.diff)}.</b> A hoy el plan pedía {money(standing.expected)} y el cliente ha abonado{' '}
                          {money(standing.paid)}.
                        </>
                      )}
                      {standing.status === 'on-track' && <b>Al corriente.</b>}
                      {standing.next && standing.status !== 'settled' && (
                        <span className="text-muted-foreground">
                          {' '}Siguiente: pago #{standing.next.paymentNumber}, faltan {money(standing.next.pending)} (vence{' '}
                          {shortDate(standing.next.dueDate)}).
                        </span>
                      )}
                      <AbonosHelp cuota={sale.payments?.[0]?.amount ?? 0} money={money} />
                    </div>
                  )}
                </div>

                {/* Mobile/tablet: stacked cards */}
                <div className="lg:hidden divide-y">
                  {downPaymentRow && (
                    <div className="p-4 space-y-2 bg-purple-500/5">
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-sm text-muted-foreground">Anticipo · {formatDate(downPaymentRow.date)}</span>
                        <Badge>Pagado</Badge>
                      </div>
                      <div className="flex justify-between items-baseline">
                        <span className="text-sm text-muted-foreground">Monto</span>
                        <span className="font-semibold">{money(downPaymentRow.amount)}</span>
                      </div>
                    </div>
                  )}
                  {sale.payments?.map((payment) => {
                    const pending = Math.max(0, payment.amount - (payment.paidAmount || 0));
                    return (
                      <div key={payment.id} className="p-4 space-y-2">
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-sm text-muted-foreground">
                            #{payment.paymentNumber} · {formatDate(payment.dueDate)}
                          </span>
                          {coverBadge(covered.get(payment.paymentNumber), payment.status)}
                        </div>
                        <div className="flex justify-between items-baseline">
                          <span className="text-sm text-muted-foreground">Monto</span>
                          <span className="font-semibold">${payment.amount.toLocaleString('es-MX')}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                          <span className="text-blue-600 font-medium">
                            Abonado: ${(payment.paidAmount || 0).toLocaleString('es-MX')}
                          </span>
                          <span className="text-orange-600 font-medium">
                            Pendiente: ${pending.toLocaleString('es-MX')}
                          </span>
                        </div>
                        {(covered.get(payment.paymentNumber)?.pieces.length ?? 0) > 0 && (
                          <div className="flex justify-between gap-2 text-sm">
                            <span className="text-muted-foreground">Cubierto con</span>
                            {coverPieces(covered.get(payment.paymentNumber))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div className="p-4 flex justify-between text-sm font-semibold">
                    <span>Total abonado {money(totalPaid)}</span>
                    <span className="text-orange-600">Pendiente {money(Math.max(0, remaining))}</span>
                  </div>
                </div>

                {/* Desktop/tablet-landscape: full table */}
                <div className="hidden lg:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-16">#</TableHead>
                      <TableHead>Fecha de Vencimiento</TableHead>
                      <TableHead className="text-right">Monto</TableHead>
                      <TableHead className="text-right">Abonado</TableHead>
                      <TableHead className="text-right">Pendiente</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Cubierto con</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {downPaymentRow && (
                      <TableRow className="bg-purple-500/5">
                        <TableCell className="font-medium text-purple-600 dark:text-purple-300">A</TableCell>
                        <TableCell>Anticipo</TableCell>
                        <TableCell className="text-right">{money(downPaymentRow.amount)}</TableCell>
                        <TableCell className="text-right text-blue-600 font-medium">{money(downPaymentRow.amount)}</TableCell>
                        <TableCell className="text-right text-orange-600 font-medium">$0</TableCell>
                        <TableCell><Badge>Pagado</Badge></TableCell>
                        <TableCell>
                          <div className="text-xs text-muted-foreground whitespace-nowrap">
                            {shortDate(downPaymentRow.date)} · <span className="font-medium text-foreground">{money(downPaymentRow.amount)}</span>
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                    {sale.payments?.map((payment) => {
                      const pending = Math.max(0, payment.amount - (payment.paidAmount || 0));
                      return (
                        <TableRow key={payment.id}>
                          <TableCell className="font-medium">{payment.paymentNumber}</TableCell>
                          <TableCell>{formatDate(payment.dueDate)}</TableCell>
                          <TableCell className="text-right">
                            ${payment.amount.toLocaleString('es-MX')}
                          </TableCell>
                          <TableCell className="text-right text-blue-600 font-medium">
                            ${(payment.paidAmount || 0).toLocaleString('es-MX')}
                          </TableCell>
                          <TableCell className="text-right text-orange-600 font-medium">
                            ${pending.toLocaleString('es-MX')}
                          </TableCell>
                          <TableCell>{coverBadge(covered.get(payment.paymentNumber), payment.status)}</TableCell>
                          <TableCell>{coverPieces(covered.get(payment.paymentNumber))}</TableCell>
                        </TableRow>
                      );
                    })}
                    <TableRow className="border-t-2 font-semibold hover:bg-transparent">
                      <TableCell />
                      <TableCell>Total</TableCell>
                      <TableCell className="text-right">{money(sale.totalPrice)}</TableCell>
                      <TableCell className="text-right text-blue-600">{money(totalPaid)}</TableCell>
                      <TableCell className="text-right text-orange-600">{money(Math.max(0, remaining))}</TableCell>
                      <TableCell colSpan={2} className="text-xs font-normal text-muted-foreground">
                        {downPaymentRow ? 'Anticipo + abonos a las cuotas' : 'Abonos a las cuotas'}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
                </div>
              </Card>
            </>
          )}

          {/* Cobros registrados: corregir cuenta/proveedor o anular en un paso */}
          <SaleCollections saleId={sale.id} clientName={sale.client?.fullName} accounts={bankAccounts} refreshKey={sale} onChanged={fetchSale} receiptSale={sale} openReceiptId={receiptRequest} onReceiptOpened={() => setReceiptRequest(null)} />

          {/* Cargos extra: cambio de fecha, nombre, mejoras o penalizaciones (aparte del plan) */}
          <SaleCharges
            saleId={sale.id}
            accounts={bankAccounts}
            suppliers={supplierRows.map((r) => ({ supplierId: r.supplierId, name: r.name }))}
            canEdit={can('ventas', 'edit')}
            canCollect={can('ventas', 'payments')}
            refreshKey={sale}
            onChanged={loadAccounts}
          />

        </TabsContent>

        {/* ── Proveedores: deuda, pagos y "Pagar" sin ir a Deudas ── */}
        <TabsContent value="proveedores" className="mt-4 space-y-6">
          <SaleSuppliers
            saleId={sale.id}
            data={suppliersState.data}
            error={suppliersState.error}
            accounts={bankAccounts}
            onChanged={() => {
              fetchSale();
              loadAccounts();
            }}
          />
          {/* Supplier Info */}
          {sale.supplier && (
            <Card className="p-6">
              <div className="flex items-center gap-2 mb-4">
                <Truck className="w-5 h-5 text-orange-500" />
                <h3 className="text-lg font-semibold">Proveedor</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Nombre</p>
                  <p className="font-medium">{sale.supplier.name}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Tipo de Servicio</p>
                  <Badge variant="secondary">{sale.supplier.serviceType}</Badge>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Teléfono</p>
                  <p className="font-medium">{sale.supplier.phone}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Fecha Limite</p>
                  {editingDeadline ? (
                    <div className="flex items-center gap-2">
                      <DatePicker
                        value={deadlineValue}
                        onChange={(date) => setDeadlineValue(date)}
                      />
                      <Button size="sm" variant="ghost" onClick={handleSaveDeadline} disabled={savingDeadline}>
                        {savingDeadline ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4 text-green-600" />}
                      </Button>
                    </div>
                  ) : (
                    <p
                      className="font-medium cursor-pointer hover:text-blue-600 flex items-center gap-1"
                      onClick={() => {
                        setDeadlineValue(sale.supplierDeadline ? new Date(sale.supplierDeadline) : undefined);
                        setEditingDeadline(true);
                      }}
                    >
                      <CalendarClock className="w-4 h-4" />
                      {sale.supplierDeadline ? formatDate(sale.supplierDeadline) : 'Sin fecha - click para agregar'}
                    </p>
                  )}
                </div>
              </div>
            </Card>
          )}

          {/* Profit Summary */}
          {sale.netCost > 0 && (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <Card className="p-4 bg-muted/50 border-border">
                <p className="text-sm text-muted-foreground font-medium">Costo Neto</p>
                <p className="text-2xl font-bold text-foreground/80 mt-1">
                  ${sale.netCost?.toLocaleString('es-MX')}
                </p>
              </Card>
              <Card className="p-4 bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800">
                <p className="text-sm text-emerald-600 dark:text-emerald-400 font-medium">Ganancia</p>
                <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                  ${(sale.totalPrice - sale.netCost).toLocaleString('es-MX')}
                </p>
              </Card>
              <Card className="p-4 bg-cyan-50 dark:bg-cyan-950/20 border-cyan-200 dark:border-cyan-800">
                <p className="text-sm text-cyan-600 dark:text-cyan-400 font-medium">Margen</p>
                <p className="text-2xl font-bold text-cyan-700 dark:text-cyan-300 mt-1">
                  {sale.netCost > 0 ? ((sale.totalPrice - sale.netCost) / sale.netCost * 100).toFixed(1) : 0}%
                </p>
              </Card>
            </div>
          )}

          {/* Flujo disponible del expediente (interno) */}
          {sale.cashFlow && <CashFlowCard total={sale.totalPrice || 0} flow={sale.cashFlow} />}

        </TabsContent>

        {/* ── Itinerario: dia por dia, incluye / no incluye y politicas ── */}
        <TabsContent value="itinerario" className="mt-4">
          <SaleItineraryTab
            sale={sale}
            canEdit={can('ventas', 'edit') && sale.status !== 'CANCELLED'}
            onSaved={(itinerary) => setSale((prev) => (prev ? { ...prev, itinerary } : prev))}
          />
        </TabsContent>

        {/* ── Documentos ── */}
        <TabsContent value="documentos" className="mt-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="flex flex-col p-5">
              <p className="flex items-center gap-2 font-semibold">
                <FileText className="h-4 w-4 text-blue-500" /> Estado de cuenta
              </p>
              <p className="mt-1 flex-1 text-sm text-muted-foreground">PDF con el viaje, los servicios, el plan de pagos y lo abonado. Listo para mandarlo al cliente.</p>
              <Button onClick={handleDownloadReceipt} disabled={generatingPdf} variant="gradient" className="mt-4 w-fit">
                {generatingPdf ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                Descargar PDF
              </Button>
            </Card>
            <Card className="flex flex-col p-5">
              <p className="flex items-center gap-2 font-semibold">
                <Link2 className="h-4 w-4 text-violet-500" /> Link del viaje para el cliente
              </p>
              <p className="mt-1 flex-1 text-sm text-muted-foreground">Su viaje y sus pagos siempre actualizados, protegido con PIN. Te avisamos cuando lo abre.</p>
              <div className="mt-4">
                <ClientLinkButton saleId={sale.id} />
              </div>
            </Card>
            <Card className="flex flex-col p-5 md:col-span-2 sm:flex-row sm:items-center sm:gap-4">
              <div className="flex-1">
                <p className="flex items-center gap-2 font-semibold">
                  <MapPinned className="h-4 w-4 text-cyan-500" /> Itinerario
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {(sale.itinerary as { days?: unknown[] } | null)?.days?.length
                    ? 'El día por día del viaje en un PDF aparte, listo para mandarlo.'
                    : 'Agrega el día por día del viaje: sale en el link del cliente y en su propio PDF.'}
                </p>
              </div>
              <Button variant="outline" className="mt-4 w-fit sm:mt-0" onClick={() => changeTab('itinerario')}>
                <MapPinned className="mr-2 h-4 w-4" />
                {(sale.itinerary as { days?: unknown[] } | null)?.days?.length ? 'Ver itinerario' : 'Agregar itinerario'}
              </Button>
            </Card>
            <Card className="p-5 md:col-span-2">
              <p className="flex items-center gap-2 font-semibold">
                <Hotel className="h-4 w-4 text-indigo-500" /> Números de reservación
              </p>
              {reservations.length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">Aún no hay números de reservación. Se capturan al editar la venta, en cada servicio.</p>
              ) : (
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {reservations.map((r, i) => (
                    <li key={`${r.value}-${i}`} className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2">
                      <span className="truncate text-sm">{r.label}</span>
                      <button
                        type="button"
                        title="Copiar"
                        onClick={() => navigator.clipboard?.writeText(r.value).then(() => toast.success('Copiado', { description: r.value }))}
                        className="shrink-0 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-xs text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
                      >
                        {r.value}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </TabsContent>

        {/* ── Historial: quien hizo que ── */}
        <TabsContent value="historial" className="mt-4">
          <Card className="p-5 sm:p-6">
            <p className="mb-4 flex items-center gap-2 font-semibold">
              <HistoryIcon className="h-4 w-4 text-blue-500" /> Quién creó y modificó esta venta
            </p>
            <RecordHistoryPanel entity="sales" entityId={sale.id} />
          </Card>
        </TabsContent>
      </Tabs>

      {/* Payment Modal */}
      <Dialog open={isPaymentModalOpen} onOpenChange={setIsPaymentModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registrar Abono</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-1">
                {standing?.next && (
                  <p>
                    Siguiente cuota: #{standing.next.paymentNumber} · faltan {money(standing.next.pending)} (vence{' '}
                    {shortDate(standing.next.dueDate)})
                  </p>
                )}
                <p className="text-orange-600 font-medium">
                  Saldo total pendiente: ${remaining.toLocaleString('es-MX')}
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>

          {paymentConfirming ? (
            <div className="py-4">
              <MoneySummary
                concept="Abono"
                clientName={sale.client?.fullName}
                amount={parseFloat(paymentAmount) || 0}
                accountName={(() => {
                  const acc = bankAccounts.find((a) => a.id === selectedBankAccountId);
                  return acc ? (acc.kind === 'CASH' ? acc.referenceName : `${acc.referenceName} · ${acc.bankName}`) : 'Cuenta seleccionada';
                })()}
                allocations={paymentAllocations.map((a) => ({
                  name: supplierDebts.find((d) => d.supplierId === a.supplierId)?.name || 'Proveedor',
                  amount: a.amount,
                }))}
                extra={[
                  `Fecha del abono: ${format(paymentDate, "d 'de' MMMM yyyy", { locale: es })} · ${paymentMethodLabel(paymentMethod)}`,
                  `Cubre: ${abonoPreview.rows
                    .map((r) => `#${r.paymentNumber} ${money(r.take)}${r.completes ? ' (completa)' : ` (faltarán ${money(r.leftAfter)})`}`)
                    .join(', ')}`,
                ]}
              />
            </div>
          ) : (
          <div className="space-y-4 py-4">
            <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
              <p className="text-sm text-blue-700 dark:text-blue-300">
                Registra lo que el cliente pagó, sea la cuota exacta, menos o más. El sistema lo aplica a la cuota más antigua
                y, si sobra, a las siguientes.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Cuenta Bancaria *</Label>
              <Select
                value={selectedBankAccountId}
                onValueChange={(v) => {
                  setSelectedBankAccountId(v);
                  // Una caja de efectivo implica que el cliente pago en efectivo
                  if (bankAccounts.find((a) => a.id === v)?.kind === 'CASH') setPaymentMethod('CASH');
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona cuenta destino" />
                </SelectTrigger>
                <SelectContent>
                  {bankAccounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.kind === 'CASH' ? `💵 ${acc.referenceName}${acc.mine ? ' (mía)' : ''}` : `${acc.referenceName} - ${acc.bankName}`} (${acc.currentBalance.toLocaleString('es-MX')})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {bankAccounts.length === 0 && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  No hay cuentas disponibles. Si te pagaron en efectivo, elige Efectivo abajo y crea tu caja; para banco, pide que den de alta o te compartan una cuenta.
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label>Forma de pago *</Label>
              <PaymentMethodSelect
                value={paymentMethod}
                onChange={(m) => {
                  setPaymentMethod(m);
                  // Efectivo: entra a la caja de quien cobra
                  const mine = bankAccounts.find((a) => a.kind === 'CASH' && a.mine);
                  if (m === 'CASH' && mine) setSelectedBankAccountId(mine.id);
                }}
              />
              {paymentMethod === 'CASH' && !bankAccounts.some((a) => a.kind === 'CASH' && a.mine) && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2 text-xs text-muted-foreground">
                  <span className="flex-1 min-w-[180px]">¿Lo traes tú en efectivo? Crea tu caja para que quede a tu nombre.</span>
                  <CreateCashBoxButton
                    onCreated={(newId) => {
                      loadAccounts();
                      setSelectedBankAccountId(newId);
                    }}
                  />
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label>Fecha en que se recibió *</Label>
              <DatePicker
                value={paymentDate}
                onChange={(d) => d && setPaymentDate(d)}
                maxDate={new Date()}
                fromYear={new Date().getFullYear() - 2}
                toYear={new Date().getFullYear()}
              />
              <p className="text-xs text-muted-foreground">Si el cliente depositó otro día, elige esa fecha.</p>
            </div>
            <div className="space-y-2">
              <Label>Monto del Abono *</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                max={remaining}
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.target.value)}
                placeholder="Ingresa el monto"
              />
              <div className="flex flex-wrap gap-1.5">
                {quickAmounts.map((q) => (
                  <Button
                    key={q.label}
                    type="button"
                    size="sm"
                    variant={Math.abs((parseFloat(paymentAmount) || 0) - q.amount) < 0.01 ? 'default' : 'outline'}
                    className="h-7 text-xs"
                    onClick={() => setPaymentAmount(String(q.amount))}
                  >
                    {q.label} · {money(q.amount)}
                  </Button>
                ))}
              </div>
              {abonoPreview.rows.length > 0 && (
                <div className="rounded-md border bg-muted/40 p-2 text-xs space-y-0.5">
                  <p className="font-medium">Este abono cubre:</p>
                  {abonoPreview.rows.map((r) => (
                    <p key={r.paymentNumber} className="flex justify-between gap-2">
                      <span>
                        Pago #{r.paymentNumber}{' '}
                        {r.completes ? (
                          <span className="text-emerald-600 dark:text-emerald-400">queda pagado</span>
                        ) : (
                          <span className="text-amber-600 dark:text-amber-400">le faltarán {money(r.leftAfter)}</span>
                        )}
                      </span>
                      <span className="font-medium">{money(r.take)}</span>
                    </p>
                  ))}
                </div>
              )}
              {abonoPreview.excess > 0 && (
                <p className="text-xs text-red-600">
                  Supera el saldo por {money(abonoPreview.excess)}. El máximo es {money(planPending)} (liquida la venta).
                </p>
              )}
            </div>
            <SupplierAllocation
              amount={parseFloat(paymentAmount) || 0}
              debts={supplierDebts}
              value={paymentAllocations}
              onChange={setPaymentAllocations}
            />
            <div className="space-y-2">
              <Label>Notas (opcional)</Label>
              <Textarea
                value={paymentNotes}
                onChange={(e) => setPaymentNotes(e.target.value)}
                placeholder="Referencia del banco, etc."
                rows={2}
              />
            </div>
          </div>

          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => (paymentConfirming ? setPaymentConfirming(false) : setIsPaymentModalOpen(false))}
              disabled={saving}
            >
              {paymentConfirming ? 'Volver' : 'Cancelar'}
            </Button>
            <Button onClick={handleRegisterPayment} disabled={saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {paymentConfirming ? 'Confirmar abono' : 'Continuar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * "¿Cómo funcionan los abonos?": explicacion plegable con ejemplos hechos con la
 * cuota real de la venta, para que nadie se confunda cuando el cliente paga de
 * mas o de menos.
 */
function AbonosHelp({ cuota, money }: { cuota: number; money: (n: number) => string }) {
  const c = cuota > 0 ? cuota : 1000;
  const more = Math.max(c + 50, Math.round((c * 1.25) / 50) * 50);
  const less = Math.min(c - 50, Math.round((c * 0.8) / 100) * 100);
  return (
    <details className="group mt-2 rounded-md text-xs text-foreground/80">
      <summary className="cursor-pointer select-none font-medium text-primary hover:underline">
        ¿Cómo funcionan los abonos?
      </summary>
      <div className="mt-2 space-y-1.5 rounded-md border bg-background/60 p-3 text-muted-foreground">
        <p>
          <b className="text-foreground">El plan no cambia:</b> cada cuota conserva su monto ({money(c)}). Lo que cambia es cuánto
          lleva abonado.
        </p>
        <p>
          <b className="text-foreground">Cada abono llena primero la cuota más antigua</b> que tenga saldo; si sobra, pasa a la siguiente.
        </p>
        <p>
          <b className="text-foreground">Si paga más:</b> con {money(more)} se completa la cuota y los {money(more - c)} restantes
          adelantan la siguiente.
        </p>
        <p>
          <b className="text-foreground">Si paga menos:</b> con {money(less)} la cuota queda <i>Parcial</i> (o <i>Vencido</i> si ya pasó
          su fecha) y le faltan {money(c - less)}, que se completan con el siguiente abono.
        </p>
        <p>
          <b className="text-foreground">&quot;Cubierto con&quot;</b> muestra qué pagos (fecha y monto) cubrieron cada cuota.{' '}
          <i>Adelantado</i> = se completó antes de su fecha; <i>con atraso</i> = después.
        </p>
        <p>
          <b className="text-foreground">Este aviso</b> compara lo que el plan pedía a hoy contra lo abonado. Nunca se puede abonar más
          que el saldo total.
        </p>
      </div>
    </details>
  );
}

/** Botones del encabezado: en celular reparten la fila (icono arriba, texto abajo); en PC normales. */
const HEADER_ACTION =
  'h-auto min-w-0 flex-1 basis-0 flex-col gap-1 px-1 py-2 text-[11px] leading-none sm:h-10 sm:flex-none sm:basis-auto sm:flex-row sm:gap-0 sm:px-4 sm:text-sm [&>svg]:mr-0 sm:[&>svg]:mr-2';

function RelatedChip({ href, icon: Icon, children }: { href: string; icon: typeof User; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium hover:bg-muted">
      <Icon className="h-3.5 w-3.5" /> {children}
    </Link>
  );
}

/**
 * Flujo del expediente: lo que el cliente ya pago (y entro a tus cuentas) menos
 * lo que ya se pago a mayoristas por esta venta. No es la cartera: es el dinero
 * de esta venta que tienes disponible hoy.
 */
function CashFlowCard({ total, flow }: { total: number; flow: { clientPaid: number; supplierPaid: number; available: number } }) {
  const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const cols = [
    { label: 'Venta total', value: total, hint: 'Precio de venta del expediente.', className: '' },
    {
      label: 'Pagos cliente',
      value: flow.clientPaid,
      hint: 'Anticipo y abonos que ya entraron a tus cuentas (sin los anulados).',
      className: 'text-blue-600 dark:text-blue-400',
    },
    {
      label: 'Pagos mayoristas',
      value: flow.supplierPaid,
      hint: 'Lo que ya pagaste a proveedores por esta venta (desde un cobro o desde Deudas).',
      className: 'text-orange-600 dark:text-orange-400',
    },
    {
      label: 'Disponible',
      value: flow.available,
      hint: 'Pagos del cliente menos pagos a mayoristas: el dinero de esta venta que tienes hoy.',
      className: flow.available < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400',
    },
  ];
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b px-4 py-3 sm:px-6">
        <TrendingUp className="h-4 w-4 text-primary" />
        <h2 className="font-semibold">Flujo disponible</h2>
        <span className="text-xs text-muted-foreground">· Uso interno</span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 md:divide-x">
        {cols.map((c) => (
          <div key={c.label} className="border-b p-4 sm:px-6 md:border-b-0">
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <p className="flex w-fit cursor-help items-center gap-1 text-xs font-medium text-muted-foreground">
                    {c.label}
                    <Info className="h-3.5 w-3.5 text-primary/70" />
                  </p>
                </TooltipTrigger>
                <TooltipContent className="max-w-[240px]">{c.hint}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <p className={`mt-1 text-xl font-bold tabular-nums sm:text-2xl ${c.className}`}>{money(c.value)}</p>
          </div>
        ))}
      </div>
      {flow.available < 0 && (
        <p className="border-t bg-red-500/5 px-4 py-2 text-xs text-red-600 dark:text-red-400 sm:px-6">
          Has pagado a mayoristas más de lo que te ha pagado el cliente en esta venta.
        </p>
      )}
    </Card>
  );
}
