'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowRight, CheckCircle2, ChevronDown, CreditCard, History, Loader2, Truck, XCircle } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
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
import { cn } from '@/lib/utils';
import { EntityLink } from '@/components/entity-link';
import { FxAmount, fxText, type FxValue } from '@/components/fx-amount';
import { checkRequired } from '@/lib/required-fields';
import { PaymentSplits } from '@/components/payment-splits';
import { PayoutSummary } from '@/components/payout-summary';
import { primaryShare, resolveSplits, splitsError, type ExtraSplitRow } from '@/lib/payment-splits';

// Pestaña "Proveedores" de la venta: cuanto se le debe a cada proveedor por esta
// venta, sus pagos y el boton Pagar, sin ir a Deudas.

interface SupplierPaymentRow {
  id: string;
  amount: number;
  date: string;
  notes: string | null;
  account: string | null;
  fxCurrency?: string | null;
  fxAmount?: number | null;
  fxRate?: number | null;
}

export interface SaleSupplierRow {
  supplierId: string;
  name: string;
  debt: number;
  paid: number;
  pending: number;
  payments: SupplierPaymentRow[];
}

interface SuppliersData {
  deadline: string | null;
  suppliers: SaleSupplierRow[];
  can: { pay: boolean; debts: boolean };
}

interface BankAccount {
  id: string;
  bankName: string;
  referenceName: string;
  currentBalance: number;
  kind?: string;
}

const accountLabel = (a: BankAccount) => (a.kind === 'CASH' ? `💵 ${a.referenceName}` : `${a.referenceName} - ${a.bankName}`);

const money = (n: number) => `$${n.toLocaleString('es-MX', { maximumFractionDigits: 2 })}`;
const fmt = (d: string) => format(new Date(d), "d MMM yyyy", { locale: es });

/** Lo que falta pagar a proveedores (para la insignia de la pestaña). */
export function useSaleSuppliers(saleId: string, refreshKey: unknown) {
  const [data, setData] = useState<SuppliersData | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(() => {
    setError(false);
    fetch(`/api/sales/${saleId}/suppliers`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: SuppliersData) => setData(d))
      .catch(() => setError(true));
  }, [saleId]);
  useEffect(() => {
    load();
  }, [load, refreshKey]);
  return { data, error, reload: load };
}

export function SaleSuppliers({
  saleId,
  data,
  error,
  accounts,
  onChanged,
}: {
  saleId: string;
  data: SuppliersData | null;
  error: boolean;
  accounts: BankAccount[];
  /** Tras pagar o anular: recargar la venta (flujo, saldos) y esta lista */
  onChanged: () => void;
}) {
  const [paying, setPaying] = useState<SaleSupplierRow | null>(null);
  const [amount, setAmount] = useState('');
  const [fx, setFx] = useState<FxValue | null>(null);
  const [accountId, setAccountId] = useState('');
  const [extras, setExtras] = useState<ExtraSplitRow[]>([]);
  // Paso 2: resumen antes de sacar el dinero
  const [confirming, setConfirming] = useState(false);
  const [date, setDate] = useState<Date>(new Date());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [voiding, setVoiding] = useState<{ supplierId: string; payment: SupplierPaymentRow } | null>(null);

  if (error) {
    return (
      <Card className="p-6 text-center text-sm text-muted-foreground">
        No se pudieron cargar los proveedores de esta venta.
      </Card>
    );
  }
  if (!data) {
    return (
      <Card className="flex justify-center p-10">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </Card>
    );
  }
  if (data.suppliers.length === 0) {
    return (
      <Card className="p-8 text-center">
        <Truck className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
        <p className="font-medium">Esta venta no tiene proveedores con costo</p>
        <p className="mt-1 text-sm text-muted-foreground">Asigna el proveedor y el costo neto en cada servicio al editar la venta.</p>
      </Card>
    );
  }

  const startPay = (s: SaleSupplierRow) => {
    setPaying(s);
    setAmount(String(Math.round(s.pending * 100) / 100));
    setFx(null);
    setAccountId('');
    setExtras([]);
    setConfirming(false);
    setDate(new Date());
    setNotes('');
  };

  const account = accounts.find((a) => a.id === accountId);
  const parsed = parseFloat(amount) || 0;
  const overDebt = !!paying && parsed > paying.pending + 0.01;
  // Pago combinado: la cuenta principal solo paga lo que falta
  const primaryAmount = extras.length ? primaryShare(parsed, extras) : parsed;
  const overBalance = !!account && primaryAmount > account.currentBalance;

  const pay = async () => {
    if (!checkRequired()) return;
    if (!paying) return;
    if (parsed <= 0) return toast.error('Ingresa un monto mayor a 0');
    if (!accountId) return toast.error('Elige la cuenta de donde sale el dinero');
    if (overDebt) return toast.error(`A ${paying.name} solo se le deben ${money(paying.pending)} por esta venta`);
    if (overBalance) return toast.error(`Saldo insuficiente. La cuenta tiene ${money(account!.currentBalance)}`);
    const splits = extras.length ? resolveSplits(accountId, parsed, extras) : null;
    if (splits) {
      const problem = splitsError(splits, Object.fromEntries(accounts.map((a) => [a.id, a.currentBalance])));
      if (problem) return toast.error(problem);
    }
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setSaving(true);
    try {
      const at = new Date(date);
      at.setHours(12, 0, 0, 0);
      const res = await fetch(`/api/suppliers/${paying.supplierId}/debts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          splits
            ? { bookingId: saleId, splits, notes: notes.trim() || null, date: at.toISOString() }
            : { bookingId: saleId, bankAccountId: accountId, amount: parsed, fx: fx && fx.amount > 0 && fx.rate > 0 ? fx : null, notes: notes.trim() || null, date: at.toISOString() }
        ),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo registrar el pago');
      toast.success(splits ? `Pago a ${paying.name} registrado desde ${splits.length} cuentas` : `Pago a ${paying.name} registrado`);
      setPaying(null);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo registrar el pago');
    } finally {
      setSaving(false);
    }
  };

  const voidPayment = async () => {
    if (!voiding) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/suppliers/${voiding.supplierId}/debts?paymentId=${encodeURIComponent(voiding.payment.id)}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo anular el pago');
      toast.success('Pago anulado; el dinero regresó a la cuenta');
      setVoiding(null);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo anular el pago');
    } finally {
      setSaving(false);
    }
  };

  const totalPending = data.suppliers.reduce((s, x) => s + x.pending, 0);
  const overdue = !!data.deadline && totalPending > 0.01 && new Date(data.deadline).getTime() < Date.now();

  return (
    <div className="space-y-4">
      {data.deadline && totalPending > 0.01 && (
        <p
          className={cn(
            'rounded-lg border px-4 py-2 text-sm',
            overdue ? 'border-red-500/30 bg-red-500/5 text-red-700 dark:text-red-300' : 'bg-muted/40 text-muted-foreground'
          )}
        >
          {overdue ? 'Venció' : 'Fecha límite para pagar a proveedores'}: <span className="font-medium">{fmt(data.deadline)}</span>
        </p>
      )}

      {data.suppliers.map((s) => {
        const pct = s.debt > 0 ? Math.min(100, Math.round((s.paid / s.debt) * 100)) : 100;
        const done = s.pending <= 0.01;
        const expanded = open === s.supplierId;
        return (
          <Card key={s.supplierId} className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 p-4 sm:px-6">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500/15 text-orange-600">
                <Truck className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">
                  {data.can.debts ? <EntityLink kind="supplier" id={s.supplierId}>{s.name}</EntityLink> : s.name}
                </p>
                <div className="mt-1.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-muted">
                  <div className={cn('h-full rounded-full', done ? 'bg-emerald-500' : 'bg-orange-500')} style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Pagado {money(s.paid)} de {money(s.debt)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {done ? (
                  <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-600">
                    <CheckCircle2 className="h-4 w-4" /> Pagado
                  </span>
                ) : (
                  <>
                    <span className="text-sm font-semibold text-red-600 dark:text-red-400">Debes {money(s.pending)}</span>
                    {data.can.pay && (
                      <Button size="sm" variant="gradient" onClick={() => startPay(s)}>
                        <CreditCard className="mr-1.5 h-4 w-4" /> Pagar
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-4 py-2 sm:px-6">
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : s.supplierId)}
                disabled={s.payments.length === 0}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground disabled:cursor-default disabled:hover:text-muted-foreground"
              >
                <History className="h-3.5 w-3.5" />
                {s.payments.length === 0 ? 'Sin pagos todavía' : `${s.payments.length} pago${s.payments.length === 1 ? '' : 's'}`}
                {s.payments.length > 0 && <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', expanded && 'rotate-180')} />}
              </button>
              {data.can.debts && (
                <Link href={`/suppliers/debts?proveedor=${s.supplierId}`} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                  Todo lo que le debo a {s.name} <ArrowRight className="h-3 w-3" />
                </Link>
              )}
            </div>

            {expanded && s.payments.length > 0 && (
              <ul className="divide-y border-t">
                {s.payments.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-6">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {money(p.amount)} <span className="font-normal text-muted-foreground">· {fmt(p.date)}</span>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {fxText(p) ? `${fxText(p)} · ` : ''}
                        {p.account}
                        {p.notes ? ` · ${p.notes}` : ''}
                      </p>
                    </div>
                    {data.can.pay && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/30"
                        title="Anular pago"
                        onClick={() => setVoiding({ supplierId: s.supplierId, payment: p })}
                      >
                        <XCircle className="h-4 w-4" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })}

      {/* Pagar a proveedor */}
      <Dialog open={!!paying} onOpenChange={(o) => !o && !saving && setPaying(null)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Pagar a {paying?.name}</DialogTitle>
            <DialogDescription>Por esta venta se le deben {paying ? money(paying.pending) : ''}.</DialogDescription>
          </DialogHeader>
          {confirming && paying ? (
            <div className="py-2">
              <PayoutSummary
                toLabel="Pago a proveedor"
                toName={paying.name}
                lines={(extras.length ? resolveSplits(accountId, parsed, extras) : [{ bankAccountId: accountId, amount: parsed }]).map((l) => {
                  const a = accounts.find((x) => x.id === l.bankAccountId);
                  return { account: a ? accountLabel(a).replace('💵 ', '') : 'Cuenta', amount: l.amount, balance: a?.currentBalance, cash: a?.kind === 'CASH' };
                })}
                extra={[
                  `Fecha: ${format(date, "d 'de' MMMM yyyy", { locale: es })}`,
                  fx ? `Pagado en ${fxText({ fxCurrency: fx.currency, fxAmount: fx.amount, fxRate: fx.rate })}` : '',
                  parsed < paying.pending - 0.01 ? `Después de este pago se le deberán ${money(Math.round((paying.pending - parsed) * 100) / 100)}.` : 'Con este pago queda liquidado.',
                ]}
              />
            </div>
          ) : (
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Cuenta de donde sale *</Label>
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger>
                  <SelectValue placeholder="Elige la cuenta" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {accountLabel(a)} ({money(a.currentBalance)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {overBalance && (
                <p className="text-xs text-red-600">
                  Saldo insuficiente. La cuenta tiene {money(account!.currentBalance)}.{!extras.length && !fx && ' Puedes combinarla con otra cuenta.'}
                </p>
              )}
              <PaymentSplits
                accounts={accounts.map((a) => ({ id: a.id, label: accountLabel(a), balance: a.currentBalance }))}
                primaryId={accountId}
                total={parsed}
                extras={extras}
                onChange={setExtras}
                disabled={fx !== null}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Monto *</Label>
                <Input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} readOnly={fx !== null} className={fx ? 'bg-muted' : undefined} />
                {overDebt && <p className="text-xs text-red-600">Máximo {paying ? money(paying.pending) : ''}.</p>}
              </div>
              <div className="space-y-2">
                <Label>Fecha del pago *</Label>
                <DatePicker value={date} onChange={(d) => d && setDate(d)} maxDate={new Date()} />
              </div>
            </div>
            {extras.length === 0 && <FxAmount value={fx} onChange={setFx} onPesos={setAmount} />}
            <div className="space-y-2">
              <Label>Notas (opcional)</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Referencia de la transferencia, etc." rows={2} />
            </div>
          </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => (confirming ? setConfirming(false) : setPaying(null))} disabled={saving}>
              {confirming ? 'Volver' : 'Cancelar'}
            </Button>
            <Button variant="gradient" onClick={pay} disabled={saving || !accountId || parsed <= 0 || overDebt || overBalance}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {confirming ? 'Confirmar pago' : 'Continuar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Anular pago */}
      <AlertDialog open={!!voiding} onOpenChange={(o) => !o && !saving && setVoiding(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Anular este pago?</AlertDialogTitle>
            <AlertDialogDescription>
              El pago de {voiding ? money(voiding.payment.amount) : ''} se anula y el dinero regresa a la cuenta de donde salió.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>No, mantener</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                voidPayment();
              }}
              disabled={saving}
              className="bg-red-600 hover:bg-red-700"
            >
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Sí, anular
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
