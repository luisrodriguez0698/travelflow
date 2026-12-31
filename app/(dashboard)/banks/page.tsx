'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import dynamic from 'next/dynamic';
// Flujo animado (gsap): se descarga aparte, las cuentas aparecen primero
const MoneyFlow = dynamic(() => import('@/components/banks/money-flow').then((m) => m.MoneyFlow), {
  ssr: false,
  loading: () => <div className="h-64 w-full animate-pulse rounded-xl bg-muted/50" />,
});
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
import {
  Landmark,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  ArrowUpCircle,
  ArrowDownCircle,
  ArrowRightLeft,
  Eye,
  ArrowLeft,
  TrendingUp,
  TrendingDown,
  Wallet,
  Search,
  X,
  MapPin,
  User,
  Truck,
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { DateRange } from 'react-day-picker';
import { format, startOfMonth, endOfMonth, subMonths, startOfYear } from 'date-fns';
import { es } from 'date-fns/locale';
import Link from 'next/link';
import { toast } from '@/lib/toast';
import { useCan } from '@/hooks/use-can';
import { useDialogGuard } from '@/hooks/use-dialog-guard';
import { refreshingClass, useLoadState } from '@/hooks/use-load-state';
import { PayoutSummary } from '@/components/payout-summary';
import { Switch } from '@/components/ui/switch';
import { UsersRound, Banknote, CreditCard as CreditCardIcon, Copy as CopyIcon, ArrowLeftRight as MoveIcon } from 'lucide-react';
import { toast as sonnerToast } from '@/lib/toast';
import { PageSkeleton, RowsSkeleton } from '@/components/skeletons';
import { EmptyState } from '@/components/empty-state';
import { EXPENSE_CATEGORIES, categoryInfo, type ExpenseCategory } from '@/lib/bank-categories';
import { checkRequired } from '@/lib/required-fields';

// Egresos que vienen de otro apartado (no llevan categoria propia)
const AUTO_EXPENSE_REFS = ['Gasto fijo', 'Comisiones y sueldos', 'Pago a proveedor desde cobro'];
const isManualExpense = (tx: { type: string; reference?: string | null; description: string }) =>
  tx.type === 'EXPENSE' && !AUTO_EXPENSE_REFS.includes(tx.reference ?? '') && !tx.description.startsWith('Pago a proveedor') && !tx.description.startsWith('Ajuste de cierre');

const MEXICAN_BANKS = [
  'BBVA', 'Banorte', 'Santander', 'HSBC', 'Scotiabank', 'Citibanamex',
  'Banco Azteca', 'BanCoppel', 'Inbursa', 'Banco del Bienestar',
  'Nu', 'Hey Banco', 'Mercado Pago', 'Spin by OXXO', 'Stori', 'Albo', 'Otro',
];

const ACCOUNT_TYPES = [
  { value: 'DEBITO', label: 'Débito' },
  { value: 'CREDITO', label: 'Crédito' },
  { value: 'AHORRO', label: 'Ahorro' },
];

interface BankAccount {
  id: string;
  bankName: string;
  accountNumber: string;
  cardNumber?: string | null;
  clabe?: string | null;
  accountType: string;
  referenceName: string;
  initialBalance: number;
  currentBalance: number;
  createdAt: string;
  creatorName?: string | null;
  isActive: boolean;
  deletedAt?: string | null;
  /** Visible para todos (aunque tengan "solo lo suyo") */
  shared?: boolean;
  /** Se muestra en el link del cliente para depositar */
  showToClients?: boolean;
  /** El usuario puede editarla/archivarla (es suya o ve todo) */
  canManage?: boolean;
  /** CASH = caja de efectivo (de una persona o de la oficina) */
  kind?: string;
  ownerUserId?: string | null;
}

interface BankTransaction {
  id: string;
  type: string;
  status: string;
  amount: number;
  description: string;
  reference?: string;
  category?: string | null;
  date: string;
  bookingId?: string;
  destinationAccountId?: string;
  booking?: {
    id: string;
    totalPrice: number;
    netCost: number;
    paymentType: string;
    status: string;
    departureDate?: string;
    returnDate?: string;
    type: string;
    client?: { fullName: string; phone: string; email?: string };
    destination?: { name: string; season?: { name: string; color: string } };
    supplier?: { name: string; serviceType: string; phone: string };
  };
}

const datePresets = [
  { label: 'Este mes', getRange: () => ({ from: startOfMonth(new Date()), to: endOfMonth(new Date()) }) },
  { label: 'Mes pasado', getRange: () => ({ from: startOfMonth(subMonths(new Date(), 1)), to: endOfMonth(subMonths(new Date(), 1)) }) },
  { label: 'Últimos 3 meses', getRange: () => ({ from: startOfMonth(subMonths(new Date(), 2)), to: endOfMonth(new Date()) }) },
  { label: 'Este año', getRange: () => ({ from: startOfYear(new Date()), to: endOfMonth(new Date()) }) },
];

interface AccountFormData {
  bankName: string;
  accountNumber: string;
  cardNumber: string;
  clabe: string;
  accountType: string;
  referenceName: string;
  initialBalance: string;
  shared: boolean;
  showToClients: boolean;
}

const initialAccountForm: AccountFormData = {
  bankName: '',
  accountNumber: '',
  cardNumber: '',
  clabe: '',
  accountType: 'DEBITO',
  referenceName: '',
  initialBalance: '0',
  shared: false,
  showToClients: false,
};

export default function BanksPage() {
  const can = useCan();
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  // Solo la primera carga muestra el esqueleto; al guardar se actualiza sin parpadear
  const { loading, startLoad, endLoad } = useLoadState();
  const [saving, setSaving] = useState(false);

  // Archived accounts
  const [archivedAccounts, setArchivedAccounts] = useState<BankAccount[]>([]);
  const [showArchived, setShowArchived] = useState(false);

  // View state
  const [selectedAccount, setSelectedAccount] = useState<BankAccount | null>(null);
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  const [txLoading, setTxLoading] = useState(false);
  const [txPage, setTxPage] = useState(1);
  const [txTotal, setTxTotal] = useState(0);
  const [txFilter, setTxFilter] = useState('ALL');

  // Account modals
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null);
  const [accountForm, setAccountForm] = useState<AccountFormData>(initialAccountForm);
  const [deleteAccount, setDeleteAccount] = useState<BankAccount | null>(null);
  const [deleteTransferAccountId, setDeleteTransferAccountId] = useState('');

  // Transaction modals
  const [txModalType, setTxModalType] = useState<'INCOME' | 'EXPENSE' | 'TRANSFER' | null>(null);
  const [txAmount, setTxAmount] = useState('');
  const [txDescription, setTxDescription] = useState('');
  const [txReference, setTxReference] = useState('');
  const [txCategory, setTxCategory] = useState<ExpenseCategory>('OTRO');
  const [savingCategory, setSavingCategory] = useState(false);
  const [txDestAccountId, setTxDestAccountId] = useState('');
  const [confirmTx, setConfirmTx] = useState(false);

  // Cancel transaction
  const [cancellingTx, setCancellingTx] = useState<BankTransaction | null>(null);
  // Corregir la cuenta de un movimiento registrado en la cuenta equivocada
  const [movingTx, setMovingTx] = useState<BankTransaction | null>(null);
  const [moveTargetId, setMoveTargetId] = useState('');

  // Detail modal
  const [selectedTx, setSelectedTx] = useState<BankTransaction | null>(null);

  // Monthly summary
  const [monthlySummary, setMonthlySummary] = useState({ income: 0, expense: 0 });

  // Date range filter for transactions
  const [txDateRange, setTxDateRange] = useState<DateRange>({
    from: startOfMonth(new Date()),
    to: endOfMonth(new Date()),
  });
  const [txSearch, setTxSearch] = useState('');

  // Cerrar una ventana con cambios sin guardar pregunta antes de descartar
  const accountGuard = useDialogGuard(isAccountModalOpen, accountForm, { busy: saving });
  const txValues = useMemo(() => ({ txAmount, txDescription, txReference, txCategory, txDestAccountId }), [txAmount, txDescription, txReference, txCategory, txDestAccountId]);
  const txGuard = useDialogGuard(txModalType !== null, txValues, { busy: saving });

  useEffect(() => {
    fetchAccounts();
    fetchArchivedAccounts();
  }, []);

  const fetchAccounts = async () => {
    startLoad();
    try {
      const res = await fetch('/api/bank-accounts?all=true');
      if (res.ok) {
        const data = await res.json();
        setAccounts(data);
      }
    } catch {
      toast.error('No se pudieron cargar las cuentas');
    } finally {
      endLoad();
    }
  };

  const fetchArchivedAccounts = async () => {
    try {
      const res = await fetch('/api/bank-accounts?all=true&status=archived');
      if (res.ok) {
        const data = await res.json();
        setArchivedAccounts(data);
      }
    } catch {
      // Silently ignore, this is a secondary list
    }
  };

  const fetchTransactions = async (accountId: string, page = 1, filter = 'ALL', dateRange?: DateRange, search?: string) => {
    setTxLoading(true);
    try {
      const params = new URLSearchParams({ page: page.toString(), limit: '15' });
      if (filter !== 'ALL') params.set('type', filter);
      const dr = dateRange || txDateRange;
      if (dr.from) params.set('dateFrom', format(dr.from, 'yyyy-MM-dd'));
      if (dr.to) params.set('dateTo', format(dr.to, 'yyyy-MM-dd'));
      const s = search !== undefined ? search : txSearch;
      if (s.trim()) params.set('search', s.trim());

      const res = await fetch(`/api/bank-accounts/${accountId}/transactions?${params}`);
      if (res.ok) {
        const data = await res.json();
        setTransactions(data.data);
        setTxTotal(data.pagination.total);
        if (data.account) {
          setSelectedAccount(data.account);
        }
        if (data.monthlySummary) {
          setMonthlySummary(data.monthlySummary);
        }
      }
    } catch {
      toast.error('No se pudieron cargar los movimientos');
    } finally {
      setTxLoading(false);
    }
  };

  const viewAccount = (account: BankAccount) => {
    // Otra cuenta: se limpian los movimientos para no mostrar los de la anterior
    if (account.id !== selectedAccount?.id) setTransactions([]);
    setSelectedAccount(account);
    setTxPage(1);
    setTxFilter('ALL');
    setTxSearch('');
    const defaultRange = { from: startOfMonth(new Date()), to: endOfMonth(new Date()) };
    setTxDateRange(defaultRange);
    fetchTransactions(account.id, 1, 'ALL', defaultRange, '');
  };

  const backToAccounts = () => {
    setSelectedAccount(null);
    setTransactions([]);
    fetchAccounts();
    fetchArchivedAccounts();
  };

  // Account CRUD
  const openCreateAccount = () => {
    setEditingAccount(null);
    setAccountForm(initialAccountForm);
    setIsAccountModalOpen(true);
  };

  const openEditAccount = (account: BankAccount) => {
    setEditingAccount(account);
    setAccountForm({
      bankName: account.bankName,
      accountNumber: account.accountNumber,
      cardNumber: account.cardNumber || '',
      clabe: account.clabe || '',
      accountType: account.accountType,
      referenceName: account.referenceName,
      initialBalance: account.initialBalance.toString(),
      shared: !!account.shared,
      showToClients: !!account.showToClients,
    });
    setIsAccountModalOpen(true);
  };

  const handleSaveAccount = async () => {
    if (!checkRequired()) return;
    const cardDigits = accountForm.cardNumber.replace(/\D/g, '');
    const clabeDigits = accountForm.clabe.replace(/\D/g, '');
    if (cardDigits && (cardDigits.length < 15 || cardDigits.length > 19)) {
      toast.error('El número de tarjeta debe tener entre 15 y 19 dígitos');
      return;
    }
    if (clabeDigits && clabeDigits.length !== 18) {
      toast.error('La CLABE debe tener 18 dígitos');
      return;
    }
    if (!accountForm.bankName || !accountForm.accountNumber || !accountForm.referenceName) {
      toast.error('Completa los campos requeridos');
      return;
    }

    setSaving(true);
    try {
      const url = editingAccount ? `/api/bank-accounts/${editingAccount.id}` : '/api/bank-accounts';
      const method = editingAccount ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...accountForm,
          initialBalance: parseFloat(accountForm.initialBalance) || 0,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Error');
      }

      toast.success(editingAccount ? 'Cuenta actualizada' : 'Cuenta creada');
      setIsAccountModalOpen(false);
      fetchAccounts();
    } catch (error: any) {
      toast.error(error.message || 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  const openDeleteAccount = (account: BankAccount) => {
    setDeleteAccount(account);
    const otherActiveAccounts = accounts.filter((a) => a.id !== account.id);
    // If there's nowhere to transfer to, default straight to settling with an adjustment
    setDeleteTransferAccountId(otherActiveAccounts.length === 0 ? 'ADJUST' : '');
  };

  const handleDeleteAccount = async () => {
    if (!deleteAccount) return;

    const hasBalance = deleteAccount.currentBalance > 0;
    if (hasBalance && !deleteTransferAccountId) {
      toast.error('Elige transferir el saldo o saldarlo con un ajuste');
      return;
    }

    const isAdjust = deleteTransferAccountId === 'ADJUST';

    setSaving(true);
    try {
      const body: any = {};
      if (isAdjust) {
        body.adjustToZero = true;
      } else if (deleteTransferAccountId) {
        body.transferToAccountId = deleteTransferAccountId;
      }

      const res = await fetch(`/api/bank-accounts/${deleteAccount.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Error');
      }
      const balanceLabel = `$${deleteAccount.currentBalance.toLocaleString('es-MX')}`;
      toast.success('Cuenta archivada', { description: !hasBalance
          ? 'La cuenta fue archivada correctamente'
          : isAdjust
          ? `Saldo de ${balanceLabel} saldado con ajuste y cuenta archivada`
          : `Saldo de ${balanceLabel} transferido y cuenta archivada` });
      setDeleteAccount(null);
      setDeleteTransferAccountId('');
      if (selectedAccount?.id === deleteAccount.id) setSelectedAccount(null);
      fetchAccounts();
      fetchArchivedAccounts();
    } catch (error: any) {
      toast.error(error.message || 'No se pudo archivar');
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreAccount = async (account: BankAccount) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/bank-accounts/${account.id}`, { method: 'PATCH' });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Error');
      }
      toast.success('Cuenta restaurada', { description: `${account.referenceName} vuelve a estar activa` });
      fetchAccounts();
      fetchArchivedAccounts();
    } catch (error: any) {
      toast.error(error.message || 'No se pudo restaurar');
    } finally {
      setSaving(false);
    }
  };

  // Transaction creation
  const openTxModal = (type: 'INCOME' | 'EXPENSE' | 'TRANSFER') => {
    setTxModalType(type);
    setTxAmount('');
    setTxDescription('');
    setTxReference('');
    setTxCategory('OTRO');
    setTxDestAccountId('');
    setConfirmTx(false);
  };

  // Cambiar la categoria de un egreso ya registrado
  const changeCategory = async (tx: BankTransaction, category: ExpenseCategory) => {
    if (!selectedAccount) return;
    setSavingCategory(true);
    try {
      const res = await fetch(`/api/bank-accounts/${selectedAccount.id}/transactions/category`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId: tx.id, category }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo cambiar');
      setSelectedTx({ ...tx, category });
      setTransactions((list) => list.map((t) => (t.id === tx.id ? { ...t, category } : t)));
      toast.success('Categoría actualizada', { description: categoryInfo(category).label });
    } catch (error: any) {
      toast.error(error.message || 'No se pudo cambiar');
    } finally {
      setSavingCategory(false);
    }
  };

  const handleCreateTransaction = async () => {
    if (!checkRequired()) return;
    if (!selectedAccount || !txModalType) return;

    const amount = parseFloat(txAmount);
    if (!amount || amount <= 0 || !txDescription) {
      toast.error('Completa monto y descripción');
      return;
    }

    if (txModalType === 'TRANSFER' && !txDestAccountId) {
      toast.error('Selecciona cuenta destino');
      return;
    }

    if (txModalType !== 'INCOME' && amount > selectedAccount.currentBalance + 0.009) {
      toast.error('Saldo insuficiente', { description: `${selectedAccount.referenceName} tiene ${formatCurrency(selectedAccount.currentBalance)}` });
      return;
    }

    if (!confirmTx) {
      setConfirmTx(true);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/bank-accounts/${selectedAccount.id}/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: txModalType,
          amount,
          description: txDescription,
          reference: txReference || null,
          category: txModalType === 'EXPENSE' ? txCategory : null,
          destinationAccountId: txDestAccountId || null,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Error');
      }

      const typeLabels = { INCOME: 'Ingreso', EXPENSE: 'Egreso', TRANSFER: 'Transferencia' };
      toast.success(`${typeLabels[txModalType]} registrado correctamente`);
      setTxModalType(null);
      fetchTransactions(selectedAccount.id, txPage, txFilter);
      fetchAccounts();
    } catch (error: any) {
      toast.error(error.message || 'No se pudo registrar');
      setConfirmTx(false);
    } finally {
      setSaving(false);
    }
  };

  const handleMoveTransaction = async () => {
    if (!checkRequired()) return;
    if (!movingTx || !selectedAccount || !moveTargetId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/bank-accounts/${selectedAccount.id}/transactions/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId: movingTx.id, targetAccountId: moveTargetId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Error');
      const target = accounts.find((a) => a.id === moveTargetId);
      toast.success('Movimiento corregido', { description: `Se pasó a ${target?.referenceName || 'la otra cuenta'} y los saldos se ajustaron.` });
      setMovingTx(null);
      fetchTransactions(selectedAccount.id, txPage, txFilter);
      fetchAccounts();
    } catch (error: any) {
      toast.error(error.message || 'No se pudo mover');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelTransaction = async () => {
    if (!cancellingTx || !selectedAccount) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/bank-accounts/${selectedAccount.id}/transactions`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId: cancellingTx.id }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Error');
      }
      toast.success('Movimiento cancelado correctamente');
      setCancellingTx(null);
      fetchTransactions(selectedAccount.id, txPage, txFilter);
      fetchAccounts();
    } catch (error: any) {
      toast.error(error.message || 'No se pudo cancelar');
    } finally {
      setSaving(false);
    }
  };

  const formatDate = (date: string) => format(new Date(date), "d MMM yyyy", { locale: es });
  const formatCurrency = (n: number) => `$${n.toLocaleString('es-MX')}`;

  const totalBalance = accounts.reduce((sum, a) => sum + a.currentBalance, 0);

  const getTxTypeBadge = (type: string, status?: string) => {
    if (status === 'CANCELLED') return <Badge className="bg-muted text-muted-foreground line-through">Cancelado</Badge>;
    if (type === 'INCOME') return <Badge className="bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300">Ingreso</Badge>;
    if (type === 'EXPENSE') return <Badge className="bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300">Egreso</Badge>;
    return <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300">Transferencia</Badge>;
  };

  const getAccountTypeBadge = (type: string) => {
    const labels: Record<string, string> = { DEBITO: 'Débito', CREDITO: 'Crédito', AHORRO: 'Ahorro' };
    return <Badge variant="secondary">{labels[type] || type}</Badge>;
  };

  if (loading) {
    return (
      <PageSkeleton variant="list" />
    );
  }

  // Transaction detail view
  if (selectedAccount) {
    const txTotalPages = Math.ceil(txTotal / 15);
    const otherAccounts = accounts.filter((a) => a.id !== selectedAccount.id);

    return (
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={backToAccounts}>
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <h1 className="text-3xl font-bold">{selectedAccount.referenceName}</h1>
              <p className="text-muted-foreground">
                {selectedAccount.bankName} - {selectedAccount.accountNumber}
              </p>
              <AccountExtras card={selectedAccount.cardNumber} clabe={selectedAccount.clabe} />
            </div>
          </div>
          <div className="text-right">
            <p className="text-sm text-muted-foreground">Saldo Actual</p>
            <p className="text-3xl font-bold text-green-600">{formatCurrency(selectedAccount.currentBalance)}</p>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="p-4 bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-800">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-green-600" />
              <p className="text-sm text-green-600 font-medium">Ingresos del mes</p>
            </div>
            <p className="text-2xl font-bold text-green-700 dark:text-green-300 mt-1">
              {formatCurrency(monthlySummary.income)}
            </p>
          </Card>
          <Card className="p-4 bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800">
            <div className="flex items-center gap-2">
              <TrendingDown className="w-5 h-5 text-red-600" />
              <p className="text-sm text-red-600 font-medium">Egresos del mes</p>
            </div>
            <p className="text-2xl font-bold text-red-700 dark:text-red-300 mt-1">
              {formatCurrency(monthlySummary.expense)}
            </p>
          </Card>
          <Card className="p-4 bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800">
            <div className="flex items-center gap-2">
              <Wallet className="w-5 h-5 text-blue-600" />
              <p className="text-sm text-blue-600 font-medium">Balance del mes</p>
            </div>
            <p className="text-2xl font-bold text-blue-700 dark:text-blue-300 mt-1">
              {formatCurrency(monthlySummary.income - monthlySummary.expense)}
            </p>
          </Card>
        </div>

        {/* Action Buttons */}
        {selectedAccount.isActive === false ? (
          <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 p-3">
            <Archive className="w-4 h-4 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              Cuenta archivada: solo lectura. Restáurala desde la lista de cuentas archivadas para volver a registrar movimientos.
            </p>
          </div>
        ) : (
          <div className="flex gap-2 flex-wrap">
            {can('bancos', 'create') && (<Button onClick={() => openTxModal('INCOME')} className="bg-green-600 hover:bg-green-700">
              <ArrowDownCircle className="w-4 h-4 mr-2" />
              Nuevo Ingreso
            </Button>)}
            {can('bancos', 'create') && (<Button onClick={() => openTxModal('EXPENSE')} variant="destructive">
              <ArrowUpCircle className="w-4 h-4 mr-2" />
              Nuevo Egreso
            </Button>)}
            {otherAccounts.length > 0 && (
              <Button onClick={() => openTxModal('TRANSFER')} variant="outline">
                <ArrowRightLeft className="w-4 h-4 mr-2" />
                Transferir
              </Button>
            )}
          </div>
        )}

        {/* Filters */}
        <Card className="p-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <DateRangePicker value={txDateRange} onChange={(range) => {
                setTxDateRange(range);
                setTxPage(1);
                fetchTransactions(selectedAccount.id, 1, txFilter, range);
              }} />
              <div className="flex flex-wrap gap-2">
                {datePresets.map((preset) => (
                  <Button key={preset.label} variant="outline" size="sm" onClick={() => {
                    const range = preset.getRange();
                    setTxDateRange(range);
                    setTxPage(1);
                    fetchTransactions(selectedAccount.id, 1, txFilter, range);
                  }}>
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-56">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
                <Input
                  placeholder="Buscar descripción..."
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setTxPage(1);
                      fetchTransactions(selectedAccount.id, 1, txFilter, txDateRange, txSearch);
                    }
                  }}
                  className="pl-10 h-9"
                />
              </div>
              <Button variant="outline" size="sm" onClick={() => {
                setTxPage(1);
                fetchTransactions(selectedAccount.id, 1, txFilter, txDateRange, txSearch);
              }}>
                Buscar
              </Button>
              <Select
                value={txFilter}
                onValueChange={(v) => {
                  setTxFilter(v);
                  setTxPage(1);
                  fetchTransactions(selectedAccount.id, 1, v);
                }}
              >
                <SelectTrigger className="w-48 h-9">
                  <SelectValue placeholder="Filtrar por tipo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Todos</SelectItem>
                  <SelectItem value="INCOME">Ingresos</SelectItem>
                  <SelectItem value="EXPENSE">Egresos</SelectItem>
                  <SelectItem value="TRANSFER">Transferencias</SelectItem>
                </SelectContent>
              </Select>
              {txSearch.trim() && (
                <Button variant="ghost" size="sm" onClick={() => {
                  setTxSearch('');
                  setTxPage(1);
                  fetchTransactions(selectedAccount.id, 1, txFilter, txDateRange, '');
                }} className="text-muted-foreground">
                  <X className="w-4 h-4 mr-1" />
                  Limpiar búsqueda
                </Button>
              )}
            </div>
          </div>
        </Card>

        {/* Transactions Table */}
        <Card className={refreshingClass(txLoading && transactions.length > 0)}>
          {txLoading && transactions.length === 0 ? (
            <div className="flex justify-center py-8">
              <RowsSkeleton rows={3} />
            </div>
          ) : transactions.length > 0 ? (
            <>
              {/* Mobile/tablet: stacked cards (no horizontal scroll) */}
              <div className="lg:hidden divide-y divide-border">
                {transactions.map((tx) => {
                  const isCancelled = tx.status === 'CANCELLED';
                  return (
                    <div key={tx.id} className={`p-4 space-y-2 ${isCancelled ? 'opacity-50' : ''}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className={`font-medium truncate ${isCancelled ? 'line-through' : ''}`}>{tx.description}</p>
                          {isManualExpense(tx) && (
                            <p className="text-xs text-muted-foreground">{categoryInfo(tx.category).emoji} {categoryInfo(tx.category).label}</p>
                          )}
                          {tx.booking?.client && (
                            <p className="text-xs text-muted-foreground">Cliente: {tx.booking.client.fullName}</p>
                          )}
                        </div>
                        {getTxTypeBadge(tx.type, tx.status)}
                      </div>
                      <div className="flex items-center justify-between text-sm text-muted-foreground">
                        <span>{formatDate(tx.date)}</span>
                        <span>{tx.reference || '-'}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className={`text-lg font-semibold ${isCancelled ? 'text-muted-foreground line-through' : tx.type === 'INCOME' ? 'text-green-600' : 'text-red-600'}`}>
                          {tx.type === 'INCOME' ? '+' : '-'}{formatCurrency(tx.amount)}
                        </span>
                        <div className="flex gap-1">
                          {tx.bookingId && (
                            <Button size="sm" variant="outline" onClick={() => setSelectedTx(tx)}>
                              <Eye className="w-4 h-4" />
                            </Button>
                          )}
                          {!isCancelled && (tx.type === 'INCOME' || tx.type === 'EXPENSE') && selectedAccount.isActive !== false && selectedAccount.canManage !== false && can('bancos', 'edit') && (
                            <Button size="sm" variant="outline" title="Mover a otra cuenta" onClick={() => { setMovingTx(tx); setMoveTargetId(''); }}>
                              <MoveIcon className="w-4 h-4" />
                            </Button>
                          )}
                          {!isCancelled && selectedAccount.isActive !== false && selectedAccount.canManage !== false && can('bancos', 'delete') && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-red-600 hover:text-red-700"
                              onClick={() => setCancellingTx(tx)}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop/tablet-landscape: full table */}
              <div className="hidden lg:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Descripción</TableHead>
                    <TableHead>Referencia</TableHead>
                    <TableHead className="text-right">Monto</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transactions.map((tx) => {
                    const isCancelled = tx.status === 'CANCELLED';
                    return (
                      <TableRow key={tx.id} className={isCancelled ? 'opacity-50' : ''}>
                        <TableCell className="whitespace-nowrap">{formatDate(tx.date)}</TableCell>
                        <TableCell>{getTxTypeBadge(tx.type, tx.status)}</TableCell>
                        <TableCell>
                          <div>
                            <p className={isCancelled ? 'line-through' : ''}>{tx.description}</p>
                            {isManualExpense(tx) && (
                              <p className="text-xs text-muted-foreground">{categoryInfo(tx.category).emoji} {categoryInfo(tx.category).label}</p>
                            )}
                            {tx.booking?.client && (
                              <p className="text-xs text-muted-foreground">Cliente: {tx.booking.client.fullName}</p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{tx.reference || '-'}</TableCell>
                        <TableCell className={`whitespace-nowrap text-right font-semibold tabular-nums ${isCancelled ? 'text-muted-foreground line-through' : tx.type === 'INCOME' ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                          {tx.type === 'INCOME' ? '+' : '-'}{formatCurrency(tx.amount)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            {tx.bookingId && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setSelectedTx(tx)}
                                title="Ver detalle"
                              >
                                <Eye className="w-4 h-4" />
                              </Button>
                            )}
                            {!isCancelled && (tx.type === 'INCOME' || tx.type === 'EXPENSE') && selectedAccount.isActive !== false && selectedAccount.canManage !== false && can('bancos', 'edit') && (
                              <Button size="sm" variant="outline" title="Mover a otra cuenta" onClick={() => { setMovingTx(tx); setMoveTargetId(''); }}>
                                <MoveIcon className="w-4 h-4" />
                              </Button>
                            )}
                            {!isCancelled && selectedAccount.isActive !== false && selectedAccount.canManage !== false && can('bancos', 'delete') && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-red-600 hover:text-red-700"
                                onClick={() => setCancellingTx(tx)}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              </div>
              {txTotalPages > 1 && (
                <div className="flex justify-between items-center p-4 border-t">
                  <p className="text-sm text-muted-foreground">{txTotal} movimientos</p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={txPage === 1} onClick={() => { setTxPage(txPage - 1); fetchTransactions(selectedAccount.id, txPage - 1, txFilter); }}>
                      Anterior
                    </Button>
                    <Button size="sm" variant="outline" disabled={txPage === txTotalPages} onClick={() => { setTxPage(txPage + 1); fetchTransactions(selectedAccount.id, txPage + 1, txFilter); }}>
                      Siguiente
                    </Button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <EmptyState
              icon={Landmark}
              title="Sin movimientos"
              description="Aquí aparecerán los abonos de clientes, pagos a proveedores, gastos y transferencias de esta cuenta."
            />
          )}
        </Card>

        {/* Transaction Modal */}
        <Dialog open={txModalType !== null} onOpenChange={(open) => { if (!open) txGuard.guard(() => setTxModalType(null)); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {txModalType === 'INCOME' && 'Nuevo Ingreso'}
                {txModalType === 'EXPENSE' && 'Nuevo Egreso'}
                {txModalType === 'TRANSFER' && 'Nueva Transferencia'}
              </DialogTitle>
              <DialogDescription>
                Cuenta: {selectedAccount.referenceName} - Saldo: {formatCurrency(selectedAccount.currentBalance)}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Monto *</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={txAmount}
                  onChange={(e) => { setTxAmount(e.target.value); setConfirmTx(false); }}
                  placeholder="0.00"
                  className={txModalType !== 'INCOME' && (parseFloat(txAmount) || 0) > selectedAccount.currentBalance + 0.009 ? 'border-red-500 focus-visible:ring-red-500' : undefined}
                />
                {txModalType !== 'INCOME' && (parseFloat(txAmount) || 0) > selectedAccount.currentBalance + 0.009 && (
                  <p className="text-xs text-red-600">Saldo insuficiente: {selectedAccount.referenceName} tiene {formatCurrency(selectedAccount.currentBalance)}.</p>
                )}
              </div>

              {txModalType === 'EXPENSE' && (
                <div className="space-y-2">
                  <Label>Categoría</Label>
                  <Select value={txCategory} onValueChange={(v) => setTxCategory(v as ExpenseCategory)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[]).map((k) => (
                        <SelectItem key={k} value={k}>
                          {EXPENSE_CATEGORIES[k].emoji} {EXPENSE_CATEGORIES[k].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {EXPENSE_CATEGORIES[txCategory].isExpense
                      ? 'Se resta en la utilidad neta del mes (Dashboard).'
                      : 'No es gasto del negocio: no se resta en la utilidad neta.'}
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <Label>Descripción *</Label>
                <Textarea
                  value={txDescription}
                  onChange={(e) => { setTxDescription(e.target.value); setConfirmTx(false); }}
                  placeholder={
                    txModalType === 'EXPENSE'
                      ? 'Ej: Renta de oficina, Compra de insumos...'
                      : txModalType === 'TRANSFER'
                      ? 'Ej: Transferencia para gastos...'
                      : 'Ej: Depósito, Abono de cliente...'
                  }
                  rows={2}
                />
              </div>

              <div className="space-y-2">
                <Label>Referencia (opcional)</Label>
                <Input
                  value={txReference}
                  onChange={(e) => setTxReference(e.target.value)}
                  placeholder="No. de referencia, folio, etc."
                />
              </div>

              {txModalType === 'TRANSFER' && (
                <div className="space-y-2">
                  <Label>Cuenta Destino *</Label>
                  <Select value={txDestAccountId} onValueChange={(v) => { setTxDestAccountId(v); setConfirmTx(false); }}>
                    <SelectTrigger>
                      <SelectValue placeholder="Selecciona cuenta destino" />
                    </SelectTrigger>
                    <SelectContent>
                      {otherAccounts.map((acc) => (
                        <SelectItem key={acc.id} value={acc.id}>
                          {acc.referenceName} - {acc.bankName} ({formatCurrency(acc.currentBalance)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {confirmTx && txModalType !== 'INCOME' && (
                <PayoutSummary
                  toKind={txModalType === 'TRANSFER' ? 'account' : 'supplier'}
                  toLabel={txModalType === 'TRANSFER' ? 'Pasa a la cuenta' : `Egreso · ${EXPENSE_CATEGORIES[txCategory].label}`}
                  toName={
                    txModalType === 'TRANSFER'
                      ? (() => {
                          const d = accounts.find((a) => a.id === txDestAccountId);
                          return d ? `${d.referenceName} · ${d.bankName}` : 'Cuenta destino';
                        })()
                      : txDescription
                  }
                  lines={[{ account: `${selectedAccount.referenceName} · ${selectedAccount.bankName}`, amount: parseFloat(txAmount) || 0, balance: selectedAccount.currentBalance, cash: selectedAccount.kind === 'CASH' }]}
                  extra={[txReference ? `Referencia: ${txReference}` : '']}
                />
              )}
              {confirmTx && txModalType === 'INCOME' && (
                <div className="bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800 rounded-lg p-3">
                  <p className="text-sm text-yellow-700 dark:text-yellow-300 font-medium">
                    ¿Confirmar {txModalType === 'INCOME' ? 'ingreso' : txModalType === 'EXPENSE' ? 'egreso' : 'transferencia'} de {formatCurrency(parseFloat(txAmount) || 0)}?
                  </p>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => (confirmTx ? setConfirmTx(false) : txGuard.guard(() => setTxModalType(null)))} disabled={saving}>
                {confirmTx ? 'Volver' : 'Cancelar'}
              </Button>
              <Button onClick={handleCreateTransaction} disabled={saving}>
                {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                {confirmTx ? 'Confirmar' : 'Continuar'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {txGuard.dialog}

        {/* Mover movimiento a la cuenta correcta */}
        <Dialog open={movingTx !== null} onOpenChange={(open) => { if (!open) setMovingTx(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Mover a otra cuenta</DialogTitle>
              <DialogDescription>
                Para corregir un movimiento registrado en la cuenta equivocada. La venta, sus abonos y la deuda del proveedor no cambian: solo la cuenta.
              </DialogDescription>
            </DialogHeader>
            {movingTx && (
              <div className="space-y-4 py-2">
                <div className="rounded-lg bg-muted/50 p-3 text-sm">
                  <p className="font-medium">{movingTx.description}</p>
                  <p className="text-muted-foreground">
                    {movingTx.type === 'INCOME' ? 'Ingreso' : 'Egreso'} de <b>{formatCurrency(movingTx.amount)}</b> · {formatDate(movingTx.date)}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label>Cuenta correcta *</Label>
                  <Select value={moveTargetId} onValueChange={setMoveTargetId}>
                    <SelectTrigger><SelectValue placeholder="Selecciona la cuenta" /></SelectTrigger>
                    <SelectContent>
                      {accounts
                        .filter((a) => a.id !== selectedAccount?.id && a.isActive !== false)
                        .map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.referenceName} · {a.bankName} ({formatCurrency(a.currentBalance)})
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {movingTx.type === 'INCOME'
                      ? `Se restan ${formatCurrency(movingTx.amount)} de ${selectedAccount?.referenceName} y se suman a la cuenta elegida.`
                      : `Se devuelven ${formatCurrency(movingTx.amount)} a ${selectedAccount?.referenceName} y se descuentan de la cuenta elegida.`}
                  </p>
                </div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setMovingTx(null)} disabled={saving}>Cancelar</Button>
              <Button onClick={handleMoveTransaction} disabled={saving || !moveTargetId}>
                {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Mover movimiento
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Cancel Transaction Confirmation */}
        <AlertDialog open={cancellingTx !== null} onOpenChange={(open) => { if (!open) setCancellingTx(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>¿Cancelar movimiento?</AlertDialogTitle>
              <AlertDialogDescription>
                {cancellingTx && (
                  <>
                    Se cancelará el movimiento de <strong>{formatCurrency(cancellingTx.amount)}</strong> ({cancellingTx.description}).
                    <br /><br />
                    {cancellingTx.type === 'INCOME' && 'El monto se restará del saldo de la cuenta.'}
                    {cancellingTx.type === 'EXPENSE' && 'El monto se devolverá al saldo de la cuenta.'}
                    {cancellingTx.type === 'TRANSFER' && 'El monto se devolverá a esta cuenta y se restará de la cuenta destino.'}
                    {cancellingTx.bookingId && (
                      <>
                        <br /><br />
                        <strong>Este movimiento está vinculado a una venta.</strong>{' '}
                        {cancellingTx.type === 'INCOME'
                          ? 'Si es un abono, también se revierte en el plan de pagos. Si es el anticipo, la venta vuelve a mostrar "anticipo sin banco".'
                          : 'Si es un pago a proveedor, la deuda con el proveedor vuelve a quedar pendiente.'}
                        <br /><br />
                        ¿Solo se registró en la cuenta equivocada? Mejor usa <strong>Mover a otra cuenta</strong>.
                      </>
                    )}
                    <br /><br />
                    El movimiento quedará visible como cancelado pero no afectará los saldos.
                  </>
                )}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={saving}>No, mantener</AlertDialogCancel>
              <AlertDialogAction onClick={handleCancelTransaction} disabled={saving} className="bg-red-600 hover:bg-red-700">
                {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Sí, cancelar movimiento
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Transaction Detail Modal */}
        <Dialog open={selectedTx !== null} onOpenChange={(open) => { if (!open) setSelectedTx(null); }}>
          <DialogContent className="sm:max-w-[500px]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                Detalle de Movimiento
                {selectedTx && (
                  <span className="font-mono text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                    {selectedTx.id.slice(-8).toUpperCase()}
                  </span>
                )}
              </DialogTitle>
              <DialogDescription>
                Información del movimiento y venta vinculada
              </DialogDescription>
            </DialogHeader>
            {selectedTx && (
              <div className="space-y-4 py-2">
                {/* Transaction info */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-muted-foreground">Fecha</p>
                    <p className="text-sm font-medium">{formatDate(selectedTx.date)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Tipo</p>
                    <div>{getTxTypeBadge(selectedTx.type, selectedTx.status)}</div>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Monto</p>
                    <p className={`text-lg font-bold ${selectedTx.type === 'INCOME' ? 'text-green-600' : 'text-red-600'}`}>
                      {selectedTx.type === 'INCOME' ? '+' : '-'}{formatCurrency(selectedTx.amount)}
                    </p>
                  </div>
                  {selectedTx.reference && (
                    <div>
                      <p className="text-xs text-muted-foreground">Referencia</p>
                      <p className="text-sm font-medium">{selectedTx.reference}</p>
                    </div>
                  )}
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Descripción</p>
                  <p className="text-sm">{selectedTx.description}</p>
                </div>
                {isManualExpense(selectedTx) && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">Categoría</p>
                    {can('bancos', 'edit') && selectedTx.status !== 'CANCELLED' ? (
                      <Select
                        value={(selectedTx.category as ExpenseCategory) || 'OTRO'}
                        onValueChange={(v) => changeCategory(selectedTx, v as ExpenseCategory)}
                        disabled={savingCategory}
                      >
                        <SelectTrigger className="h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[]).map((k) => (
                            <SelectItem key={k} value={k}>
                              {EXPENSE_CATEGORIES[k].emoji} {EXPENSE_CATEGORIES[k].label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <p className="text-sm">{categoryInfo(selectedTx.category).emoji} {categoryInfo(selectedTx.category).label}</p>
                    )}
                  </div>
                )}

                {/* Booking info */}
                {selectedTx.booking && (
                  <>
                    <div className="border-t pt-3">
                      <div className="flex items-center gap-2 mb-3">
                        <Badge variant="outline" className="text-xs">
                          {selectedTx.booking.type === 'SALE' ? 'Venta' : 'Cotización'}
                        </Badge>
                        <span className="font-mono text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                          {selectedTx.booking.id.slice(-8).toUpperCase()}
                        </span>
                      </div>

                      <div className="space-y-3">
                        {/* Client */}
                        {selectedTx.booking.client && (
                          <div className="flex items-start gap-2">
                            <User className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                            <div>
                              <p className="text-sm font-medium">{selectedTx.booking.client.fullName}</p>
                              <p className="text-xs text-muted-foreground">{selectedTx.booking.client.phone}</p>
                            </div>
                          </div>
                        )}

                        {/* Destination */}
                        {selectedTx.booking.destination && (
                          <div className="flex items-start gap-2">
                            <MapPin className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-medium">{selectedTx.booking.destination.name}</p>
                              {selectedTx.booking.destination.season && (
                                <span
                                  className="inline-block w-2 h-2 rounded-full"
                                  style={{ backgroundColor: selectedTx.booking.destination.season.color }}
                                  title={selectedTx.booking.destination.season.name}
                                />
                              )}
                            </div>
                          </div>
                        )}

                        {/* Supplier */}
                        {selectedTx.booking.supplier && (
                          <div className="flex items-start gap-2">
                            <Truck className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                            <div>
                              <p className="text-sm font-medium">{selectedTx.booking.supplier.name}</p>
                              <p className="text-xs text-muted-foreground">{selectedTx.booking.supplier.serviceType}</p>
                            </div>
                          </div>
                        )}

                        {/* Travel dates */}
                        {(selectedTx.booking.departureDate || selectedTx.booking.returnDate) && (
                          <div className="flex gap-4 text-sm">
                            {selectedTx.booking.departureDate && (
                              <div>
                                <p className="text-xs text-muted-foreground">Salida</p>
                                <p className="font-medium">{formatDate(selectedTx.booking.departureDate)}</p>
                              </div>
                            )}
                            {selectedTx.booking.returnDate && (
                              <div>
                                <p className="text-xs text-muted-foreground">Regreso</p>
                                <p className="font-medium">{formatDate(selectedTx.booking.returnDate)}</p>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Total */}
                        <div className="flex gap-4 text-sm">
                          <div>
                            <p className="text-xs text-muted-foreground">Total del Viaje</p>
                            <p className="font-bold text-green-600">{formatCurrency(selectedTx.booking.totalPrice)}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">Estado</p>
                            <Badge variant={selectedTx.booking.status === 'COMPLETED' ? 'default' : selectedTx.booking.status === 'CANCELLED' ? 'destructive' : 'secondary'}>
                              {selectedTx.booking.status === 'ACTIVE' ? 'Activa' : selectedTx.booking.status === 'COMPLETED' ? 'Completada' : 'Cancelada'}
                            </Badge>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Link to sale detail */}
                    <div className="border-t pt-3">
                      <Link href={selectedTx.booking.type === 'SALE' ? `/sales/${selectedTx.booking.id}` : `/quotations/${selectedTx.booking.id}`}>
                        <Button variant="outline" size="sm" className="w-full">
                          <Eye className="w-4 h-4 mr-2" />
                          Ver detalle de {selectedTx.booking.type === 'SALE' ? 'venta' : 'cotización'}
                        </Button>
                      </Link>
                    </div>
                  </>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // Accounts list view
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold">Bancos</h1>
          <p className="text-muted-foreground mt-1">Gestiona tus cuentas bancarias y movimientos</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/efectivo">
              <Banknote className="w-4 h-4 mr-2" />
              Efectivo del equipo
            </Link>
          </Button>
          {can('bancos', 'create') && (<Button data-tour="page-action"
            onClick={openCreateAccount}
            variant="gradient"
          >
            <Plus className="w-4 h-4 mr-2" />
            Nueva Cuenta
          </Button>)}
        </div>
      </div>

      {/* Total Balance Card */}
      <Card data-tour="page-summary" className="p-6 bg-gradient-to-r from-blue-50 to-cyan-50 dark:from-blue-950/20 dark:to-cyan-950/20 border-blue-200 dark:border-blue-800">
        <div className="flex items-center gap-3">
          <Wallet className="w-8 h-8 text-blue-600" />
          <div>
            <p className="text-sm text-blue-600 dark:text-blue-400 font-medium">Saldo Total</p>
            <p className="text-4xl font-bold text-blue-700 dark:text-blue-300">
              {formatCurrency(totalBalance)}
            </p>
            <p className="text-sm text-muted-foreground mt-1">{accounts.length} cuenta{accounts.length !== 1 ? 's' : ''}</p>
          </div>
        </div>
      </Card>

      {/* Flujo de dinero del mes: entradas -> cuentas -> salidas */}
      {accounts.length > 0 && <MoneyFlow />}

      {/* Accounts Grid */}
      {accounts.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {accounts.map((account) => (
            <Card key={account.id} className="p-6 hover:shadow-lg transition-shadow">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h3 className="font-semibold text-lg">{account.referenceName}</h3>
                  <p className="text-sm text-muted-foreground">{account.bankName}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {account.kind === 'CASH' ? (
                    <Badge variant="outline" className="gap-1 text-[11px] border-emerald-500/40 text-emerald-700 dark:text-emerald-300">
                      <Banknote className="w-3 h-3" />{account.ownerUserId ? 'Caja personal' : 'Caja oficina'}
                    </Badge>
                  ) : getAccountTypeBadge(account.accountType)}
                  {account.shared && account.kind !== 'CASH' && (
                    <Badge variant="outline" className="gap-1 text-[11px] border-primary/30 text-primary">
                      <UsersRound className="w-3 h-3" />Compartida
                    </Badge>
                  )}
                  {account.showToClients && (
                    <Badge variant="outline" className="text-[11px] border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
                      Visible a clientes
                    </Badge>
                  )}
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-1">
                {account.accountNumber}
              </p>
              <AccountExtras card={account.cardNumber} clabe={account.clabe} />
              <p className="text-2xl font-bold text-green-600 mb-3">
                {formatCurrency(account.currentBalance)}
              </p>
              {account.creatorName && (
                <div className="flex items-center gap-2 mb-3 text-sm text-muted-foreground">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-gradient-to-br from-blue-500 to-cyan-500 text-white text-[10px] font-semibold cursor-default">
                          {account.creatorName.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2)}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent><p>{account.creatorName}</p></TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <span className="truncate">{account.creatorName}</span>
                </div>
              )}
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="flex-1" onClick={() => viewAccount(account)}>
                  <Eye className="w-4 h-4 mr-1" />
                  Movimientos
                </Button>
                {can('bancos', 'edit') && account.canManage !== false && (<Button size="sm" variant="outline" onClick={() => openEditAccount(account)}>
                  <Pencil className="w-4 h-4" />
                </Button>)}
                {can('bancos', 'delete') && account.canManage !== false && (<Button
                  size="sm"
                  variant="outline"
                  className="text-red-600 hover:text-red-700"
                  onClick={() => openDeleteAccount(account)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>)}
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={Landmark}
            title="Aún no hay cuentas"
            description="Agrega tus cuentas de banco, tarjetas o caja. Cada abono y pago se registra en la cuenta donde entra o sale el dinero."
            action={
              can('bancos', 'create') ? (
                <Button variant="gradient" onClick={openCreateAccount}>
                  <Plus className="w-4 h-4 mr-2" />
                  Nueva cuenta
                </Button>
              ) : undefined
            }
          />
        </Card>
      )}

      {/* Archived Accounts */}
      {archivedAccounts.length > 0 && (
        <Card className="p-4">
          <button
            className="flex items-center gap-2 w-full text-left"
            onClick={() => setShowArchived((v) => !v)}
          >
            {showArchived ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            <Archive className="w-4 h-4 text-muted-foreground" />
            <span className="font-medium text-foreground/80">
              Cuentas archivadas ({archivedAccounts.length})
            </span>
          </button>
          {showArchived && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
              {archivedAccounts.map((account) => (
                <Card key={account.id} className="p-6 bg-muted/30 opacity-80">
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <h3 className="font-semibold text-lg">{account.referenceName}</h3>
                      <p className="text-sm text-muted-foreground">{account.bankName}</p>
                    </div>
                    <Badge variant="secondary">Archivada</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground mb-1">{account.accountNumber}</p>
                  <p className="text-2xl font-bold text-muted-foreground mb-3">
                    {formatCurrency(account.currentBalance)}
                  </p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => viewAccount(account)}>
                      <Eye className="w-4 h-4 mr-1" />
                      Ver bitácora
                    </Button>
                    {can('bancos', 'edit') && account.canManage !== false && (<Button size="sm" variant="outline" onClick={() => handleRestoreAccount(account)} disabled={saving}>
                      <ArchiveRestore className="w-4 h-4" />
                    </Button>)}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Account Create/Edit Modal */}
      <Dialog open={isAccountModalOpen} onOpenChange={accountGuard.wrap(setIsAccountModalOpen)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingAccount ? 'Editar Cuenta' : 'Nueva Cuenta Bancaria'}</DialogTitle>
            <DialogDescription>
              {editingAccount ? 'Modifica los datos de la cuenta' : 'Agrega una nueva cuenta bancaria'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Nombre de Referencia *</Label>
              <Input
                value={accountForm.referenceName}
                onChange={(e) => setAccountForm({ ...accountForm, referenceName: e.target.value })}
                placeholder="Ej: Cuenta principal, Ahorro viajes..."
              />
            </div>

            <div className="space-y-2">
              <Label>Banco *</Label>
              <Select
                value={accountForm.bankName}
                onValueChange={(v) => setAccountForm({ ...accountForm, bankName: v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona banco" />
                </SelectTrigger>
                <SelectContent>
                  {MEXICAN_BANKS.map((bank) => (
                    <SelectItem key={bank} value={bank}>{bank}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Número de Cuenta *</Label>
                <Input
                  value={accountForm.accountNumber}
                  onChange={(e) => setAccountForm({ ...accountForm, accountNumber: e.target.value })}
                  placeholder="Número de cuenta"
                />
              </div>
              <div className="space-y-2">
                <Label>Tipo de Cuenta *</Label>
                <Select
                  value={accountForm.accountType}
                  onValueChange={(v) => setAccountForm({ ...accountForm, accountType: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACCOUNT_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Número de Tarjeta</Label>
                <Input
                  inputMode="numeric"
                  autoComplete="off"
                  value={accountForm.cardNumber}
                  onChange={(e) => setAccountForm({ ...accountForm, cardNumber: e.target.value.replace(/[^\d ]/g, '').slice(0, 23) })}
                  placeholder="16 dígitos (opcional)"
                />
              </div>
              <div className="space-y-2">
                <Label>CLABE</Label>
                <Input
                  inputMode="numeric"
                  autoComplete="off"
                  value={accountForm.clabe}
                  onChange={(e) => setAccountForm({ ...accountForm, clabe: e.target.value.replace(/[^\d ]/g, '').slice(0, 22) })}
                  placeholder="18 dígitos (opcional)"
                />
              </div>
            </div>

            {!editingAccount && (
              <div className="space-y-2">
                <Label>Saldo Inicial</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={accountForm.initialBalance}
                  onChange={(e) => setAccountForm({ ...accountForm, initialBalance: e.target.value })}
                  placeholder="0.00"
                />
              </div>
            )}

            <div className="flex items-start justify-between gap-3 rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium flex items-center gap-1.5"><UsersRound className="w-4 h-4 text-primary" />Cuenta compartida</p>
                <p className="text-xs text-muted-foreground">
                  La ven y la usan para cobros todos los usuarios, incluso los que solo ven sus propios registros.
                  Si está apagada, solo la ve quien la creó (y quien ve todo, como el Admin).
                </p>
              </div>
              <Switch checked={accountForm.shared} onCheckedChange={(v) => setAccountForm({ ...accountForm, shared: v })} />
            </div>

            <div className="flex items-start justify-between gap-3 rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">Mostrar a clientes para depósitos</p>
                <p className="text-xs text-muted-foreground">
                  Aparece en el link de pagos de tus clientes (banco, titular, CLABE y tarjeta) para que sepan a dónde depositar.
                </p>
              </div>
              <Switch checked={accountForm.showToClients} onCheckedChange={(v) => setAccountForm({ ...accountForm, showToClients: v })} />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => accountGuard.guard(() => setIsAccountModalOpen(false))} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={handleSaveAccount} disabled={saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {editingAccount ? 'Guardar Cambios' : 'Crear Cuenta'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {accountGuard.dialog}

      {/* Archive Account Dialog */}
      <Dialog open={deleteAccount !== null} onOpenChange={(open) => { if (!open) { setDeleteAccount(null); setDeleteTransferAccountId(''); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Archivar cuenta</DialogTitle>
            <DialogDescription>
              La cuenta y todo su historial de movimientos se conservarán en "Cuentas archivadas" (bitácora de solo lectura), pero dejará de aparecer en listas y selectores activos.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="rounded-lg border p-3 bg-muted/40">
              <p className="text-sm font-medium">{deleteAccount?.referenceName}</p>
              <p className="text-xs text-muted-foreground">{deleteAccount?.bankName} · {deleteAccount?.accountType}</p>
              <p className={`text-sm font-semibold mt-1 ${(deleteAccount?.currentBalance ?? 0) > 0 ? 'text-green-600' : 'text-muted-foreground'}`}>
                Saldo actual: ${(deleteAccount?.currentBalance ?? 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
              </p>
            </div>

            {(deleteAccount?.currentBalance ?? 0) > 0 ? (
              (() => {
                const otherActiveAccounts = accounts.filter((a) => a.id !== deleteAccount?.id);
                return (
                  <div className="space-y-2">
                    <div className="flex items-start gap-2 rounded-lg border border-yellow-200 bg-yellow-50 dark:border-yellow-800 dark:bg-yellow-900/20 p-3">
                      <span className="text-yellow-600 dark:text-yellow-400 mt-0.5 text-sm">⚠️</span>
                      <p className="text-sm text-yellow-700 dark:text-yellow-300">
                        {otherActiveAccounts.length > 0
                          ? 'Esta cuenta tiene saldo. Transfiérelo a otra cuenta o sáldalo con un ajuste antes de archivarla.'
                          : 'Esta cuenta tiene saldo y es la única cuenta activa. Se registrará un ajuste automático para saldarla a $0 al archivarla.'}
                      </p>
                    </div>
                    <Label>Resolver saldo pendiente <span className="text-red-500">*</span></Label>
                    <Select value={deleteTransferAccountId} onValueChange={setDeleteTransferAccountId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecciona una opción..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ADJUST">— Saldar con ajuste (sin transferir) —</SelectItem>
                        {otherActiveAccounts.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            Transferir a: {a.referenceName} — {a.bankName} (${a.currentBalance.toLocaleString('es-MX')})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })()
            ) : (
              <p className="text-sm text-muted-foreground">
                El saldo es cero, la cuenta se archivará directamente.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => { setDeleteAccount(null); setDeleteTransferAccountId(''); }} disabled={saving}>
              Cancelar
            </Button>
            <Button
              onClick={handleDeleteAccount}
              disabled={saving || ((deleteAccount?.currentBalance ?? 0) > 0 && !deleteTransferAccountId)}
              variant="destructive"
            >
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Archivar cuenta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** "4152313812345678" -> "4152 3138 1234 5678" */
const groupDigits = (v: string, size: number) => v.replace(/\D/g, '').replace(new RegExp(`(\\d{${size}})(?=\\d)`, 'g'), '$1 ');

/** Tarjeta y CLABE con boton para copiar (para compartirlas con clientes) */
function AccountExtras({ card, clabe }: { card?: string | null; clabe?: string | null }) {
  if (!card && !clabe) return null;
  const copy = (label: string, value: string) => {
    navigator.clipboard?.writeText(value.replace(/\D/g, '')).then(
      () => sonnerToast.success(`${label} copiada`),
      () => sonnerToast.error('No se pudo copiar')
    );
  };
  return (
    <div className="space-y-0.5 mb-2 text-xs text-muted-foreground">
      {card && (
        <button type="button" onClick={() => copy('Tarjeta', card)} className="flex items-center gap-1.5 hover:text-foreground" title="Copiar tarjeta">
          <CreditCardIcon className="w-3.5 h-3.5" />
          <span className="font-mono">{groupDigits(card, 4)}</span>
          <CopyIcon className="w-3 h-3 opacity-60" />
        </button>
      )}
      {clabe && (
        <button type="button" onClick={() => copy('CLABE', clabe)} className="flex items-center gap-1.5 hover:text-foreground" title="Copiar CLABE">
          <span className="font-semibold">CLABE</span>
          <span className="font-mono">{groupDigits(clabe, 3)}</span>
          <CopyIcon className="w-3 h-3 opacity-60" />
        </button>
      )}
    </div>
  );
}
