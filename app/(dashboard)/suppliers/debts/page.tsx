'use client';

import { Suspense, useState, useEffect, useCallback, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { DebtsTrafficLight, type DebtDeadline } from '@/components/debts-traffic-light';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { PaginationFooter } from '@/components/ui/pagination-footer';
import {
  ArrowLeft,
  Loader2,
  Truck,
  DollarSign,
  TrendingDown,
  TrendingUp,
  Eye,
  CreditCard,
  History,
  ChevronDown,
  ChevronUp,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { toast } from '@/lib/toast';
import { useCan } from '@/hooks/use-can';
import { PageSkeleton, RowsSkeleton } from '@/components/skeletons';
import { EmptyState } from '@/components/empty-state';
import { useCrumbLabel } from '@/components/nav-trail';
import { openSalePeek } from '@/components/sale-peek';
import { EntityLink } from '@/components/entity-link';
import { InfoHint } from '@/components/info-hint';
import { FxAmount, fxText, type FxValue } from '@/components/fx-amount';
import { checkRequired } from '@/lib/required-fields';
import { PaymentSplits } from '@/components/payment-splits';
import { PayoutSummary } from '@/components/payout-summary';
import { primaryShare, resolveSplits, splitsError, type ExtraSplitRow } from '@/lib/payment-splits';

// ─── Types ───────────────────────────────────────────────

interface SupplierSummary {
  id: string;
  name: string;
  phone: string;
  serviceType: string;
  totalDebt: number;
  totalPaid: number;
  totalRemaining: number;
  salesCount: number;
  overdueCount: number;
}

interface SupplierPayment {
  id: string;
  amount: number;
  date: string;
  notes: string | null;
  status: string;
  fxCurrency?: string | null;
  fxAmount?: number | null;
  fxRate?: number | null;
  bankAccount: {
    id: string;
    bankName: string;
    referenceName: string;
  };
}

interface SaleDebt {
  id: string;
  saleDate: string;
  departureDate: string | null;
  returnDate: string | null;
  netCost: number;
  totalPrice: number;
  totalPaid: number;
  remaining: number;
  supplierDeadline: string | null;
  trafficLight: 'gray' | 'green' | 'yellow' | 'red';
  status: string;
  client: { fullName: string; phone: string } | null;
  destination: { name: string; season?: { name: string; color: string } | null } | null;
  payments: SupplierPayment[];
}

interface SupplierDetail {
  supplier: { id: string; name: string; phone: string; serviceType: string };
  sales: SaleDebt[];
  summary: { totalDebt: number; totalPaid: number; totalRemaining: number };
}

interface BankAccount {
  id: string;
  bankName: string;
  referenceName: string;
  currentBalance: number;
  kind?: string;
}

// ─── Helpers ─────────────────────────────────────────────

const formatCurrency = (value: number) =>
  `$${value.toLocaleString('es-MX', { minimumFractionDigits: 0 })}`;

const SERVICE_COLORS: Record<string, string> = {
  HOTEL: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300',
  TRANSPORTE: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300',
  TOUR: 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-300',
  RESTAURANTE: 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-300',
  OTRO: 'bg-muted text-foreground',
};

const SERVICE_LABELS: Record<string, string> = {
  HOTEL: 'Hotel',
  TRANSPORTE: 'Transporte',
  TOUR: 'Tour',
  RESTAURANTE: 'Restaurante',
  OTRO: 'Otro',
};

const TRAFFIC_LIGHT_STYLES: Record<string, { bg: string; label: string }> = {
  green: { bg: 'bg-emerald-500', label: 'Al día' },
  yellow: { bg: 'bg-yellow-500', label: 'Por vencer' },
  red: { bg: 'bg-red-500', label: 'Vencido' },
  gray: { bg: 'bg-muted-foreground/60', label: 'Sin plazo' },
};

// ─── Component ───────────────────────────────────────────

export default function SupplierDebtsPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="list" />}>
      <SupplierDebtsContent />
    </Suspense>
  );
}

function SupplierDebtsContent() {
  const can = useCan();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // El proveedor abierto va en la URL (?proveedor=): "atras" y las migas regresan a el
  const supplierParam = searchParams.get('proveedor');
  // ?pagar=<venta>: viene del vistazo de la venta, abre el pago a ese proveedor
  const payParam = searchParams.get('pagar');
  const handledPay = useRef<string | null>(null);
  const prevSupplierParam = useRef<string | null>(null);
  // Level 1 state
  const [suppliers, setSuppliers] = useState<SupplierSummary[]>([]);
  const [totals, setTotals] = useState({ totalDebt: 0, totalPaid: 0, totalRemaining: 0 });
  const [deadlines, setDeadlines] = useState<DebtDeadline[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });

  // Level 2 state
  const [selectedSupplier, setSelectedSupplier] = useState<SupplierDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Payment modal state
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentBookingId, setPaymentBookingId] = useState<string | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentFx, setPaymentFx] = useState<FxValue | null>(null);
  const [paymentBankAccountId, setPaymentBankAccountId] = useState('');
  const [paymentExtras, setPaymentExtras] = useState<ExtraSplitRow[]>([]);
  // Paso 2: resumen antes de sacar el dinero
  const [paymentConfirming, setPaymentConfirming] = useState(false);
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentDate, setPaymentDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);

  // Cancel payment state
  const [cancelPaymentId, setCancelPaymentId] = useState<string | null>(null);

  // Expanded payment history
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(null);

  // ─── Fetchers ────────────────────────────────────────

  const fetchSuppliersSummary = useCallback(async (pageArg?: number) => {
    try {
      setLoading(true);
      const currentPage = pageArg ?? page;
      const res = await fetch(`/api/suppliers/debts?page=${currentPage}&limit=${limit}`);
      if (res.ok) {
        const data = await res.json();
        setSuppliers(data.data);
        setTotals(data.totals);
        setDeadlines(Array.isArray(data.deadlines) ? data.deadlines : []);
        if (data.pagination) setPagination(data.pagination);
      }
    } catch {
      toast.error('Error al cargar deudas de proveedores');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, limit]);

  const fetchSupplierDetail = useCallback(async (supplierId: string) => {
    try {
      setDetailLoading(true);
      const res = await fetch(`/api/suppliers/${supplierId}/debts`);
      if (res.ok) {
        const data = await res.json();
        setSelectedSupplier(data);
      }
    } catch {
      toast.error('Error al cargar detalle del proveedor');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const fetchBankAccounts = useCallback(async () => {
    try {
      const res = await fetch('/api/bank-accounts?all=true');
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : data.data || [];
        // Sin las cajas de efectivo de otras personas
        setBankAccounts(list.filter((a: { usable?: boolean }) => a.usable !== false));
      }
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    fetchSuppliersSummary();
    fetchBankAccounts();
  }, [fetchSuppliersSummary, fetchBankAccounts]);

  // ─── Actions ─────────────────────────────────────────

  const viewSupplierDebts = (supplierId: string) => {
    router.push(`${pathname}?proveedor=${encodeURIComponent(supplierId)}`, { scroll: true });
  };

  const backToList = () => {
    router.push(pathname);
  };

  // La URL manda: abrir o cerrar el detalle del proveedor
  useEffect(() => {
    setExpandedSaleId(null);
    const wasOpen = prevSupplierParam.current;
    prevSupplierParam.current = supplierParam;
    if (supplierParam) {
      fetchSupplierDetail(supplierParam);
    } else {
      setSelectedSupplier(null);
      // De regreso a la lista: totales al dia (pudo haber pagos)
      if (wasOpen) fetchSuppliersSummary();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplierParam]);

  // ?pagar=<venta>: con el detalle ya cargado, abre el pago de esa venta una sola vez
  useEffect(() => {
    if (!payParam || handledPay.current === payParam || !selectedSupplier || selectedSupplier.supplier.id !== supplierParam) return;
    handledPay.current = payParam;
    const sale = selectedSupplier.sales.find((s) => s.id === payParam);
    if (sale && sale.remaining > 0 && can('proveedores', 'payments')) openPaymentModal(sale);
    else if (sale) toast.info('Esta venta ya no tiene saldo pendiente con este proveedor');
    router.replace(`${pathname}?proveedor=${encodeURIComponent(supplierParam)}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payParam, selectedSupplier, supplierParam]);

  useCrumbLabel(selectedSupplier && selectedSupplier.supplier.id === supplierParam ? selectedSupplier.supplier.name : null);

  const handleLimitChange = (n: number) => {
    setLimit(n);
    setPage(1);
  };

  const openPaymentModal = (sale: SaleDebt) => {
    setPaymentBookingId(sale.id);
    setPaymentAmount('');
    setPaymentFx(null);
    setPaymentBankAccountId('');
    setPaymentExtras([]);
    setPaymentConfirming(false);
    setPaymentNotes('');
    setPaymentDate(format(new Date(), 'yyyy-MM-dd'));
    setIsPaymentModalOpen(true);
  };

  const handleRegisterPayment = async () => {
    if (!checkRequired()) return;
    if (!selectedSupplier || !paymentBookingId || !paymentBankAccountId) return;

    const amount = parseFloat(paymentAmount);
    if (isNaN(amount) || amount <= 0) {
      toast.error('Ingresa un monto válido mayor a 0');
      return;
    }

    const splits = paymentExtras.length ? resolveSplits(paymentBankAccountId, amount, paymentExtras) : null;
    if (splits) {
      const problem = splitsError(splits, Object.fromEntries(bankAccounts.map((b) => [b.id, b.currentBalance])));
      if (problem) {
        toast.error(problem);
        return;
      }
    }
    const selectedBank = bankAccounts.find((b) => b.id === paymentBankAccountId);
    if (!splits && selectedBank && amount > selectedBank.currentBalance) {
      toast.error(`Saldo insuficiente. La cuenta tiene ${formatCurrency(selectedBank.currentBalance)}`);
      return;
    }

    const sale = selectedSupplier.sales.find((s) => s.id === paymentBookingId);
    if (sale && amount > sale.remaining + 0.01) {
      toast.error(`El monto excede la deuda pendiente (${formatCurrency(sale.remaining)})`);
      return;
    }

    if (!paymentConfirming) {
      setPaymentConfirming(true);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/suppliers/${selectedSupplier.supplier.id}/debts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          splits
            ? { bookingId: paymentBookingId, splits, notes: paymentNotes || null, date: paymentDate }
            : {
                bookingId: paymentBookingId,
                bankAccountId: paymentBankAccountId,
                amount,
                fx: paymentFx && paymentFx.amount > 0 && paymentFx.rate > 0 ? paymentFx : null,
                notes: paymentNotes || null,
                date: paymentDate,
              }
        ),
      });

      if (res.ok) {
        toast.success(splits ? `Pago registrado desde ${splits.length} cuentas` : 'Pago registrado exitosamente');
        setIsPaymentModalOpen(false);
        fetchSupplierDetail(selectedSupplier.supplier.id);
        fetchBankAccounts();
      } else {
        const error = await res.json();
        toast.error(error.error || 'Error al registrar pago');
      }
    } catch {
      toast.error('Error al registrar pago');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelPayment = async () => {
    if (!selectedSupplier || !cancelPaymentId) return;

    setIsSubmitting(true);
    try {
      const res = await fetch(
        `/api/suppliers/${selectedSupplier.supplier.id}/debts?paymentId=${cancelPaymentId}`,
        { method: 'DELETE' }
      );

      if (res.ok) {
        toast.success('Pago cancelado exitosamente');
        setCancelPaymentId(null);
        fetchSupplierDetail(selectedSupplier.supplier.id);
        fetchBankAccounts();
      } else {
        const error = await res.json();
        toast.error(error.error || 'Error al cancelar pago');
      }
    } catch {
      toast.error('Error al cancelar pago');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ─── Loading ─────────────────────────────────────────

  if (loading && !selectedSupplier) {
    return (
      <PageSkeleton variant="list" />
    );
  }

  // ─── Level 2: Supplier Detail ────────────────────────

  if (selectedSupplier) {
    const { supplier, sales, summary } = selectedSupplier;
    const currentSale = sales.find((s) => s.id === paymentBookingId);
    const selectedBank = bankAccounts.find((b) => b.id === paymentBankAccountId);
    const parsedAmount = parseFloat(paymentAmount) || 0;
    // Pago combinado: la cuenta principal solo paga lo que falta
    const primaryAmount = paymentExtras.length ? primaryShare(parsedAmount, paymentExtras) : parsedAmount;
    const exceedsBalance = !!(selectedBank && parsedAmount > 0 && primaryAmount > selectedBank.currentBalance);
    const exceedsDebt = !!(currentSale && parsedAmount > 0 && parsedAmount > currentSale.remaining + 0.01);

    return (
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={backToList}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold">{supplier.name}</h1>
              <Badge variant="secondary" className={SERVICE_COLORS[supplier.serviceType] || SERVICE_COLORS.OTRO}>
                {SERVICE_LABELS[supplier.serviceType] || supplier.serviceType}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">{supplier.phone}</p>
          </div>
        </div>

        {detailLoading ? (
          <div className="flex items-center justify-center h-32">
            <RowsSkeleton rows={3} />
          </div>
        ) : (
          <>
            {/* Summary Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Card className="p-4 bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800">
                <div className="flex items-center gap-2 mb-1">
                  <DollarSign className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <p className="text-sm font-medium text-blue-600 dark:text-blue-400">Deuda Total</p>
<InfoHint title="Deuda Total"><p>Todo lo que cuestan los servicios de proveedores en tus ventas (el <b>costo</b>, no el precio al cliente).</p></InfoHint>
                </div>
                <p className="text-2xl font-bold text-blue-700 dark:text-blue-300">
                  {formatCurrency(summary.totalDebt)}
                </p>
              </Card>

              <Card className="p-4 bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800">
                <div className="flex items-center gap-2 mb-1">
                  <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400">Total Pagado</p>
<InfoHint title="Total Pagado"><p>Lo que ya les pagaste. Cada pago sale de una de tus cuentas en <b>Bancos</b>.</p></InfoHint>
                </div>
                <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">
                  {formatCurrency(summary.totalPaid)}
                </p>
              </Card>

              <Card className="p-4 bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800">
                <div className="flex items-center gap-2 mb-1">
                  <TrendingDown className="w-4 h-4 text-red-600 dark:text-red-400" />
                  <p className="text-sm font-medium text-red-600 dark:text-red-400">Pendiente</p>
<InfoHint title="Pendiente"><p>Lo que aún debes. Revisa la <b>fecha límite</b> de cada venta para no pagar tarde.</p></InfoHint>
                </div>
                <p className="text-2xl font-bold text-red-700 dark:text-red-300">
                  {formatCurrency(summary.totalRemaining)}
                </p>
              </Card>
            </div>

            {/* Sales Table */}
            <Card>
              {/* Mobile/tablet: stacked cards (no horizontal scroll) */}
              <div className="lg:hidden divide-y divide-border">
                {sales.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    No hay ventas con deuda para este proveedor
                  </div>
                ) : (
                  sales.map((sale) => {
                    const tl = TRAFFIC_LIGHT_STYLES[sale.trafficLight];
                    const isExpanded = expandedSaleId === sale.id;
                    return (
                      <div key={sale.id} className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <EntityLink kind="sale" id={sale.id} showIcon onClick={() => openSalePeek(sale.id)} className="font-mono text-xs text-blue-700 dark:text-blue-300">
                              {sale.id.slice(-8).toUpperCase()}
                            </EntityLink>
                            <p className="font-medium truncate">{sale.client?.fullName || '—'}</p>
                            <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                              {sale.destination?.season && (
                                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: sale.destination.season.color }} />
                              )}
                              {sale.destination?.name || '—'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className={`w-3 h-3 rounded-full ${tl.bg}`} />
                            {sale.supplierDeadline && (
                              <span className="text-xs text-muted-foreground">
                                {format(new Date(sale.supplierDeadline), 'd MMM yyyy', { locale: es })}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-sm">
                          <div>
                            <p className="text-xs text-muted-foreground">Costo Neto</p>
                            <p className="font-medium">{formatCurrency(sale.netCost)}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">Pagado</p>
                            <p className="text-emerald-600 dark:text-emerald-400">{formatCurrency(sale.totalPaid)}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">Pendiente</p>
                            <p className={`font-medium ${sale.remaining > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                              {formatCurrency(sale.remaining)}
                            </p>
                          </div>
                        </div>
                        <div className="flex justify-end gap-1 pt-1">
                          {sale.payments.length > 0 && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setExpandedSaleId(isExpanded ? null : sale.id)}
                            >
                              <History className="w-4 h-4" />
                              {isExpanded ? <ChevronUp className="w-3 h-3 ml-1" /> : <ChevronDown className="w-3 h-3 ml-1" />}
                            </Button>
                          )}
                          {sale.remaining > 0 && can('proveedores', 'payments') && (
                            <Button
                              size="sm"
                              variant="gradient"
                              onClick={() => openPaymentModal(sale)}
                            >
                              <CreditCard className="w-4 h-4 mr-1" />
                              Abonar
                            </Button>
                          )}
                          <Button variant="outline" size="sm" title="Ver venta" onClick={() => openSalePeek(sale.id)}>
                            <Eye className="w-4 h-4" />
                          </Button>
                        </div>

                        {isExpanded && sale.payments.length > 0 && (
                          <div className="pt-2 border-t">
                            <p className="text-xs font-semibold text-muted-foreground mb-2">
                              Historial de Pagos ({sale.payments.length})
                            </p>
                            <div className="space-y-2">
                              {sale.payments.map((payment) => (
                                <div key={payment.id} className="flex items-center justify-between bg-background rounded-lg px-3 py-2 border gap-2">
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="text-sm font-medium">{formatCurrency(payment.amount)}</span>
                                      <span className="text-xs text-muted-foreground">
                                        {format(new Date(payment.date), "d MMM yyyy", { locale: es })}
                                      </span>
                                    </div>
                                    <Badge variant="outline" className="text-xs">
                                      {payment.bankAccount.bankName} - {payment.bankAccount.referenceName}
                                    </Badge>
                                    {payment.notes && (
                                      <p className="text-xs text-muted-foreground italic">{payment.notes}</p>
                                    )}
                                  </div>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-red-600 hover:text-red-700 hover:bg-red-50 shrink-0"
                                    onClick={() => setCancelPaymentId(payment.id)}
                                  >
                                    <XCircle className="w-4 h-4" />
                                  </Button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Desktop/tablet-landscape: full table */}
              <div className="hidden lg:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Folio</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Destino</TableHead>
                    <TableHead className="text-right">Costo Neto</TableHead>
                    <TableHead className="text-right">Pagado</TableHead>
                    <TableHead className="text-right">Pendiente</TableHead>
                    <TableHead className="text-center">Fecha Límite</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sales.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                        No hay ventas con deuda para este proveedor
                      </TableCell>
                    </TableRow>
                  ) : (
                    sales.map((sale) => {
                      const tl = TRAFFIC_LIGHT_STYLES[sale.trafficLight];
                      const isExpanded = expandedSaleId === sale.id;

                      return (
                        <>
                          <TableRow key={sale.id}>
                            <TableCell className="font-mono text-xs">
                              <EntityLink kind="sale" id={sale.id} showIcon onClick={() => openSalePeek(sale.id)} className="text-blue-700 dark:text-blue-300">
                                {sale.id.slice(-8).toUpperCase()}
                              </EntityLink>
                            </TableCell>
                            <TableCell className="font-medium">
                              {sale.client?.fullName || '—'}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1.5">
                                {sale.destination?.season && (
                                  <span
                                    className="w-2 h-2 rounded-full flex-shrink-0"
                                    style={{ backgroundColor: sale.destination.season.color }}
                                  />
                                )}
                                {sale.destination?.name || '—'}
                              </div>
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              {formatCurrency(sale.netCost)}
                            </TableCell>
                            <TableCell className="text-right text-emerald-600 dark:text-emerald-400">
                              {formatCurrency(sale.totalPaid)}
                            </TableCell>
                            <TableCell className={`text-right font-medium ${sale.remaining > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                              {formatCurrency(sale.remaining)}
                            </TableCell>
                            <TableCell className="text-center">
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div className="flex items-center justify-center gap-2">
                                      <span className={`w-3 h-3 rounded-full ${tl.bg}`} />
                                      {sale.supplierDeadline && (
                                        <span className="text-xs text-muted-foreground">
                                          {format(new Date(sale.supplierDeadline), 'd MMM yyyy', { locale: es })}
                                        </span>
                                      )}
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p>{tl.label}</p>
                                    {sale.supplierDeadline && sale.trafficLight === 'red' && (
                                      <p className="text-xs text-red-300">
                                        Venció el {format(new Date(sale.supplierDeadline), "d 'de' MMMM yyyy", { locale: es })}
                                      </p>
                                    )}
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-1">
                                {sale.payments.length > 0 && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setExpandedSaleId(isExpanded ? null : sale.id)}
                                    title="Ver historial"
                                  >
                                    <History className="w-4 h-4" />
                                    {isExpanded ? (
                                      <ChevronUp className="w-3 h-3 ml-1" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3 ml-1" />
                                    )}
                                  </Button>
                                )}
                                {sale.remaining > 0 && can('proveedores', 'payments') && (
                                  <Button
                                    size="sm"
                                    variant="gradient"
                                    onClick={() => openPaymentModal(sale)}
                                  >
                                    <CreditCard className="w-4 h-4 mr-1" />
                                    Abonar
                                  </Button>
                                )}
                                <Button variant="outline" size="sm" title="Ver venta" onClick={() => openSalePeek(sale.id)}>
                                  <Eye className="w-4 h-4" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>

                          {/* Expanded payment history */}
                          {isExpanded && sale.payments.length > 0 && (
                            <TableRow key={`${sale.id}-history`} className="bg-muted/30">
                              <TableCell colSpan={8} className="p-0">
                                <div className="px-6 py-3">
                                  <p className="text-xs font-semibold text-muted-foreground mb-2">
                                    Historial de Pagos ({sale.payments.length})
                                  </p>
                                  <div className="space-y-2">
                                    {sale.payments.map((payment) => (
                                      <div
                                        key={payment.id}
                                        className="flex items-center justify-between bg-background rounded-lg px-4 py-2 border"
                                      >
                                        <div className="flex items-center gap-4">
                                          <span className="text-sm font-medium">
                                            {formatCurrency(payment.amount)}
                                            {fxText(payment) && <span className="ml-1.5 text-xs font-normal text-muted-foreground">({fxText(payment)})</span>}
                                          </span>
                                          <span className="text-xs text-muted-foreground">
                                            {format(new Date(payment.date), "d MMM yyyy", { locale: es })}
                                          </span>
                                          <Badge variant="outline" className="text-xs">
                                            {payment.bankAccount.bankName} - {payment.bankAccount.referenceName}
                                          </Badge>
                                          {payment.notes && (
                                            <span className="text-xs text-muted-foreground italic">
                                              {payment.notes}
                                            </span>
                                          )}
                                        </div>
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          className="text-red-600 hover:text-red-700 hover:bg-red-50"
                                          onClick={() => setCancelPaymentId(payment.id)}
                                        >
                                          <XCircle className="w-4 h-4" />
                                        </Button>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </>
                      );
                    })
                  )}
                </TableBody>
              </Table>
              </div>
            </Card>
          </>
        )}

        {/* Payment Modal */}
        <Dialog open={isPaymentModalOpen} onOpenChange={setIsPaymentModalOpen}>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>Registrar Pago a Proveedor</DialogTitle>
              <DialogDescription>
                {currentSale && (
                  <>
                    Folio: {currentSale.id.slice(-8).toUpperCase()} — {currentSale.client?.fullName || 'N/A'}
                    <br />
                    Deuda pendiente: <span className="font-semibold text-red-600">{formatCurrency(currentSale.remaining)}</span>
                  </>
                )}
              </DialogDescription>
            </DialogHeader>
            {paymentConfirming && selectedSupplier ? (
              <div className="py-4">
                <PayoutSummary
                  toLabel="Pago a proveedor"
                  toName={selectedSupplier.supplier.name}
                  lines={(paymentExtras.length
                    ? resolveSplits(paymentBankAccountId, parsedAmount, paymentExtras)
                    : [{ bankAccountId: paymentBankAccountId, amount: parsedAmount }]
                  ).map((l) => {
                    const b = bankAccounts.find((x) => x.id === l.bankAccountId);
                    return { account: b ? (b.kind === 'CASH' ? b.referenceName : `${b.bankName} - ${b.referenceName}`) : 'Cuenta', amount: l.amount, balance: b?.currentBalance, cash: b?.kind === 'CASH' };
                  })}
                  extra={[
                    currentSale ? `Venta ${currentSale.id.slice(-8).toUpperCase()} · ${currentSale.client?.fullName || 'Cliente'}` : '',
                    paymentDate ? `Fecha: ${format(parseISO(paymentDate), "d 'de' MMMM yyyy", { locale: es })}` : '',
                    currentSale && parsedAmount < currentSale.remaining - 0.01
                      ? `Después de este pago se le deberán ${formatCurrency(Math.round((currentSale.remaining - parsedAmount) * 100) / 100)}.`
                      : 'Con este pago queda liquidada esta venta.',
                  ]}
                />
              </div>
            ) : (
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label>Cuenta Bancaria *</Label>
                <Select value={paymentBankAccountId} onValueChange={setPaymentBankAccountId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecciona cuenta" />
                  </SelectTrigger>
                  <SelectContent>
                    {bankAccounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.kind === 'CASH' ? `💵 ${acc.referenceName}` : `${acc.bankName} - ${acc.referenceName}`} ({formatCurrency(acc.currentBalance)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedBank && (
                  <p className="text-xs text-muted-foreground">
                    Saldo disponible: <span className="font-medium">{formatCurrency(selectedBank.currentBalance)}</span>
                  </p>
                )}
                <PaymentSplits
                  accounts={bankAccounts.map((b) => ({ id: b.id, label: b.kind === 'CASH' ? `💵 ${b.referenceName}` : `${b.bankName} - ${b.referenceName}`, balance: b.currentBalance }))}
                  primaryId={paymentBankAccountId}
                  total={parsedAmount}
                  extras={paymentExtras}
                  onChange={setPaymentExtras}
                  disabled={paymentFx !== null}
                />
              </div>
              <div className="grid gap-2">
                <Label>Monto *</Label>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    placeholder="0.00"
                    readOnly={paymentFx !== null}
                    className={exceedsBalance || exceedsDebt ? 'border-red-500 focus-visible:ring-red-500' : paymentFx ? 'bg-muted' : ''}
                  />
                  {currentSale && currentSale.remaining > 0 && !paymentFx && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="whitespace-nowrap"
                      onClick={() => setPaymentAmount(String(currentSale.remaining))}
                    >
                      Pago completo
                    </Button>
                  )}
                </div>
                {exceedsBalance && (
                  <p className="text-xs text-red-600 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    Saldo insuficiente. La cuenta tiene {formatCurrency(selectedBank!.currentBalance)}
                    {!paymentExtras.length && !paymentFx && '. Puedes combinarla con otra cuenta.'}
                  </p>
                )}
                {exceedsDebt && !exceedsBalance && (
                  <p className="text-xs text-red-600 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    El monto excede la deuda pendiente ({formatCurrency(currentSale!.remaining)})
                  </p>
                )}
              </div>
              {paymentExtras.length === 0 && <FxAmount value={paymentFx} onChange={setPaymentFx} onPesos={setPaymentAmount} />}
              <div className="grid gap-2">
                <Label>Fecha</Label>
                <DatePicker
                  value={paymentDate ? parseISO(paymentDate) : null}
                  onChange={(d) => setPaymentDate(d ? format(d, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'))}
                />
              </div>
              <div className="grid gap-2">
                <Label>Notas (opcional)</Label>
                <Input
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="Ej: Pago parcial #2"
                />
              </div>
            </div>
            )}
            <DialogFooter>
              <Button variant="outline" disabled={isSubmitting} onClick={() => (paymentConfirming ? setPaymentConfirming(false) : setIsPaymentModalOpen(false))}>
                {paymentConfirming ? 'Volver' : 'Cancelar'}
              </Button>
              <Button
                onClick={handleRegisterPayment}
                disabled={isSubmitting || !paymentBankAccountId || !paymentAmount || !!exceedsBalance || !!exceedsDebt}
                variant="gradient"
              >
                {isSubmitting ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Registrando...</>
                ) : (
                  paymentConfirming ? 'Confirmar pago' : 'Continuar'
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Cancel Payment Confirmation */}
        <AlertDialog open={!!cancelPaymentId} onOpenChange={(open) => !open && setCancelPaymentId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Cancelar pago?</AlertDialogTitle>
              <AlertDialogDescription>
                Esta acción cancelará el pago y restaurará el saldo en la cuenta bancaria.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>No, mantener</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleCancelPayment}
                className="bg-red-600 hover:bg-red-700"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Cancelando...</>
                ) : (
                  'Sí, cancelar pago'
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }

  // ─── Level 1: Suppliers List ─────────────────────────

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-foreground">Deudas a Proveedores</h1>
        <p className="text-muted-foreground mt-1">
          Control de pagos pendientes a proveedores por venta
        </p>
      </div>

      {/* Summary Cards */}
      <div data-tour="page-summary" className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-4 bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800">
          <div className="flex items-center gap-2 mb-1">
            <DollarSign className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <p className="text-sm font-medium text-blue-600 dark:text-blue-400">Deuda Total</p>
<InfoHint title="Deuda Total"><p>Todo lo que cuestan los servicios de proveedores en tus ventas (el <b>costo</b>, no el precio al cliente).</p></InfoHint>
          </div>
          <p className="text-2xl font-bold text-blue-700 dark:text-blue-300">
            {formatCurrency(totals.totalDebt)}
          </p>
        </Card>

        <Card className="p-4 bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800">
          <div className="flex items-center gap-2 mb-1">
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400">Total Pagado</p>
<InfoHint title="Total Pagado"><p>Lo que ya les pagaste. Cada pago sale de una de tus cuentas en <b>Bancos</b>.</p></InfoHint>
          </div>
          <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">
            {formatCurrency(totals.totalPaid)}
          </p>
        </Card>

        <Card className="p-4 bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800">
          <div className="flex items-center gap-2 mb-1">
            <TrendingDown className="w-4 h-4 text-red-600 dark:text-red-400" />
            <p className="text-sm font-medium text-red-600 dark:text-red-400">Total Pendiente</p>
<InfoHint title="Total Pendiente"><p>Lo que aún debes. Revisa la <b>fecha límite</b> de cada venta para no pagar tarde.</p></InfoHint>
          </div>
          <p className="text-2xl font-bold text-red-700 dark:text-red-300">
            {formatCurrency(totals.totalRemaining)}
          </p>
        </Card>
      </div>

      {/* Semaforo: medidor de pagado vs debido y fechas limite cercanas */}
      {totals.totalDebt > 0 && <DebtsTrafficLight totals={totals} deadlines={deadlines} />}

      {/* Suppliers Table */}
      <Card>
        {/* Mobile/tablet: stacked cards (no horizontal scroll) */}
        <div className="lg:hidden divide-y divide-border">
          {suppliers.length === 0 ? (
            <EmptyState icon={Truck} title="Sin deudas pendientes 🎉" description="No le debes nada a ningún proveedor. Aquí aparecerá lo que falte pagar de cada venta." />
          ) : (
            suppliers.map((supplier) => (
              <div key={supplier.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{supplier.name}</p>
                    <Badge variant="secondary" className={SERVICE_COLORS[supplier.serviceType] || SERVICE_COLORS.OTRO}>
                      {SERVICE_LABELS[supplier.serviceType] || supplier.serviceType}
                    </Badge>
                  </div>
                  {supplier.overdueCount > 0 ? (
                    <Badge variant="destructive" className="text-xs shrink-0">
                      <AlertTriangle className="w-3 h-3 mr-1" />
                      {supplier.overdueCount} vencidas
                    </Badge>
                  ) : (
                    <span className="text-xs text-muted-foreground shrink-0">{supplier.salesCount} ventas</span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2 text-sm">
                  <div>
                    <p className="text-xs text-muted-foreground">Deuda Total</p>
                    <p className="font-medium">{formatCurrency(supplier.totalDebt)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Pagado</p>
                    <p className="text-emerald-600 dark:text-emerald-400">{formatCurrency(supplier.totalPaid)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Pendiente</p>
                    <p className={`font-medium ${supplier.totalRemaining > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {formatCurrency(supplier.totalRemaining)}
                    </p>
                  </div>
                </div>
                <Button variant="outline" size="sm" className="w-full" onClick={() => viewSupplierDebts(supplier.id)}>
                  <Eye className="w-4 h-4 mr-1" />
                  Ver Deudas
                </Button>
              </div>
            ))
          )}
        </div>

        {/* Desktop/tablet-landscape: full table */}
        <div data-tour="page-list" className="hidden lg:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Proveedor</TableHead>
              <TableHead>Tipo Servicio</TableHead>
              <TableHead className="text-center">Ventas</TableHead>
              <TableHead className="text-right">Deuda Total</TableHead>
              <TableHead className="text-right">Pagado</TableHead>
              <TableHead className="text-right">Pendiente</TableHead>
              <TableHead className="text-center">Vencidas</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {suppliers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8}><EmptyState icon={Truck} title="Sin deudas pendientes 🎉" description="No le debes nada a ningún proveedor. Aquí aparecerá lo que falte pagar de cada venta." /></TableCell>
              </TableRow>
            ) : (
              suppliers.map((supplier) => (
                <TableRow key={supplier.id}>
                  <TableCell className="font-medium">
                    <EntityLink kind="supplier" id={supplier.id} showIcon onClick={() => viewSupplierDebts(supplier.id)}>
                      {supplier.name}
                    </EntityLink>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className={SERVICE_COLORS[supplier.serviceType] || SERVICE_COLORS.OTRO}>
                      {SERVICE_LABELS[supplier.serviceType] || supplier.serviceType}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-center">{supplier.salesCount}</TableCell>
                  <TableCell className="text-right font-medium">
                    {formatCurrency(supplier.totalDebt)}
                  </TableCell>
                  <TableCell className="text-right text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(supplier.totalPaid)}
                  </TableCell>
                  <TableCell className={`text-right font-medium ${supplier.totalRemaining > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {formatCurrency(supplier.totalRemaining)}
                  </TableCell>
                  <TableCell className="text-center">
                    {supplier.overdueCount > 0 ? (
                      <Badge variant="destructive" className="text-xs">
                        <AlertTriangle className="w-3 h-3 mr-1" />
                        {supplier.overdueCount}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">0</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => viewSupplierDebts(supplier.id)}
                    >
                      <Eye className="w-4 h-4 mr-1" />
                      Ver Deudas
                    </Button>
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
    </div>
  );
}
