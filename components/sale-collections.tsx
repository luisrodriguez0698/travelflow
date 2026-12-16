'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleDollarSign, FileCheck2, Landmark, Loader2, Lock, Pencil, Receipt, Send, Truck, Undo2, UserRound } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PaymentMethodSelect } from '@/components/payment-method-select';
import { DEFAULT_PAYMENT_METHOD, paymentMethodLabel } from '@/lib/payment-methods';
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
import { useToast } from '@/hooks/use-toast';
import { useCan } from '@/hooks/use-can';
import { MoneySummary } from '@/components/money-summary';
import { RowActions } from '@/components/row-actions';
import { PaymentReceiptDialog, type ReceiptSale, type ReceiptTarget } from '@/components/payment-receipt-dialog';
import { SupplierAllocation, allocationError, useSupplierDebts, type AllocationValue } from '@/components/supplier-allocation';

interface Collection {
  id: string;
  kind: 'anticipo' | 'contado' | 'abono';
  amount: number;
  date: string;
  description: string;
  note: string;
  paymentMethod: string | null;
  agent: string | null;
  account: { id: string; name: string; bank: string; last4: string | null };
  suppliers: { transactionId: string; supplierId: string; name: string; amount: number }[];
}

interface Account {
  id: string;
  referenceName: string;
  bankName: string;
  kind?: string;
  mine?: boolean;
}

const KIND_LABEL = { anticipo: 'Anticipo', contado: 'Pago de contado', abono: 'Abono' } as const;
const money = (n: number) => `$${n.toLocaleString('es-MX', { maximumFractionDigits: 2 })}`;
const fmtDate = (d: string) => new Date(d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
/** Mediodia del dia elegido: evita que cambie de dia por la zona horaria. */
const middayOf = (d: Date) => {
  const at = new Date(d);
  at.setHours(12, 0, 0, 0);
  return at;
};

/**
 * Cobros registrados de la venta. Cada uno se puede corregir (cuenta y/o
 * reparto a proveedores) o anular junto con sus pagos a proveedores, en un paso.
 */
export function SaleCollections({
  saleId,
  clientName,
  accounts,
  refreshKey,
  onChanged,
  showEmpty = false,
  receiptSale,
  openReceiptId,
  onReceiptOpened,
}: {
  saleId: string;
  clientName?: string | null;
  accounts: Account[];
  /** Cambia cuando la venta se recarga (p. ej. tras un abono) */
  refreshKey?: unknown;
  onChanged: () => void;
  /** Mostrar "cargando" / "sin cobros" en vez de ocultarse (ventana desde la lista de ventas) */
  showEmpty?: boolean;
  /** Datos de la venta para generar comprobantes para el cliente (sin esto no se ofrecen) */
  receiptSale?: ReceiptSale;
  /** Abre el comprobante de este cobro en cuanto aparezca en la lista (recien registrado) */
  openReceiptId?: string | null;
  onReceiptOpened?: () => void;
}) {
  const [receipt, setReceipt] = useState<ReceiptTarget | null>(null);
  const receiptRetries = useRef(0);
  const can = useCan();
  const { toast } = useToast();
  const [items, setItems] = useState<Collection[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState<Collection | null>(null);
  const [voiding, setVoiding] = useState<Collection | null>(null);
  // Cambiar monto (abono registrado con una cantidad equivocada)
  const [amending, setAmending] = useState<Collection | null>(null);
  const [newAmount, setNewAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [allocations, setAllocations] = useState<AllocationValue[]>([]);
  const [date, setDate] = useState<Date>(new Date());
  const [note, setNote] = useState('');
  const [method, setMethod] = useState<string>(DEFAULT_PAYMENT_METHOD);
  const [saving, setSaving] = useState(false);
  const rawDebts = useSupplierDebts(saleId, !!editing);

  const load = useCallback(() => {
    fetch(`/api/sales/${saleId}/collections`)
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setItems(Array.isArray(d) ? d : []))
      .catch(() => setItems([]))
      .finally(() => setLoaded(true));
  }, [saleId]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  // "Enviar comprobante" desde el aviso del abono: se abre cuando el cobro ya esta cargado
  useEffect(() => {
    if (!openReceiptId || !receiptSale) return;
    const found = items.find((c) => c.id === openReceiptId);
    if (found) {
      receiptRetries.current = 0;
      setReceipt({ type: 'single', collection: found });
      onReceiptOpened?.();
    } else if (loaded && receiptRetries.current < 2) {
      receiptRetries.current += 1;
      load(); // la lista aun no lo trae: se vuelve a pedir (maximo 2 veces)
    } else if (loaded) {
      receiptRetries.current = 0;
      onReceiptOpened?.();
      toast({ title: 'No se encontró el cobro', description: 'Abre su comprobante desde la lista de cobros.', variant: 'destructive' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openReceiptId, items]);

  // Lo que se le debe a cada proveedor contando de vuelta lo que salio de este cobro
  const debts = useMemo(() => {
    if (!editing) return rawDebts;
    const list = rawDebts.map((d) => ({
      ...d,
      pending: d.pending + editing.suppliers.filter((s) => s.supplierId === d.supplierId).reduce((t, s) => t + s.amount, 0),
    }));
    for (const s of editing.suppliers) {
      if (!list.some((d) => d.supplierId === s.supplierId)) list.push({ supplierId: s.supplierId, name: s.name, pending: s.amount });
    }
    return list;
  }, [rawDebts, editing]);

  const openEdit = (c: Collection) => {
    setEditing(c);
    setAccountId(c.account.id);
    setDate(new Date(c.date));
    setNote(c.note || '');
    setMethod(c.paymentMethod || DEFAULT_PAYMENT_METHOD);
    const merged = new Map<string, number>();
    for (const s of c.suppliers) merged.set(s.supplierId, (merged.get(s.supplierId) ?? 0) + s.amount);
    setAllocations([...merged.entries()].map(([supplierId, amount]) => ({ supplierId, amount })));
  };

  const openAmend = (c: Collection) => {
    setAmending(c);
    setNewAmount(String(c.amount));
  };

  const submitAmount = async (c: Collection) => {
    const value = Math.round(Number(newAmount) * 100) / 100;
    const toSuppliers = c.suppliers.reduce((t, sp) => t + sp.amount, 0);
    if (!Number.isFinite(value) || value <= 0) {
      toast({ title: 'Monto', description: 'Escribe un monto mayor a $0', variant: 'destructive' });
      return;
    }
    if (value < toSuppliers - 0.01) {
      toast({ title: 'Monto', description: `De este abono se pagaron ${money(toSuppliers)} a proveedores: no puede ser menor.`, variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/sales/${saleId}/collections/${c.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'amount', amount: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast({ title: 'Monto actualizado', description: data.message });
      setAmending(null);
      load();
      onChanged();
    } catch (err) {
      toast({ title: 'Error', description: (err as Error).message || 'No se pudo cambiar el monto', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const submit = async (action: 'correct' | 'void', c: Collection) => {
    if (action === 'correct') {
      const issue = allocationError(allocations, debts, c.amount);
      if (issue) {
        toast({ title: 'Pago a proveedores', description: issue, variant: 'destructive' });
        return;
      }
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/sales/${saleId}/collections/${c.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action === 'void'
            ? { action }
            : {
                action,
                bankAccountId: accountId,
                supplierAllocations: allocations,
                // Solo si se eligio otro dia
                date: date.toDateString() !== new Date(c.date).toDateString() ? middayOf(date).toISOString() : undefined,
                note,
                // Los cobros anteriores no tenian forma de pago: solo se guarda si se elige otra
                paymentMethod: c.paymentMethod || method !== DEFAULT_PAYMENT_METHOD ? method : undefined,
              }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast({ title: action === 'void' ? 'Cobro anulado' : 'Cobro corregido', description: data.message });
      setEditing(null);
      setVoiding(null);
      load();
      onChanged();
    } catch (err) {
      toast({ title: 'Error', description: (err as Error).message || 'No se pudo aplicar', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (!items.length) {
    if (!showEmpty) return null;
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
        {loaded ? (
          <>
            <Receipt className="h-8 w-8 opacity-40" />
            Aún no hay cobros registrados en esta venta.
          </>
        ) : (
          <Loader2 className="h-5 w-5 animate-spin" />
        )}
      </div>
    );
  }
  const totalCollected = items.reduce((sum, c) => sum + c.amount, 0);
  const canFix = can('ventas', 'payments');
  const targetName = (() => {
    const a = accounts.find((x) => x.id === accountId);
    return a ? `${a.referenceName} · ${a.bankName}` : editing?.account.name || '';
  })();

  return (
    <Card className="p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h2 className="font-semibold flex items-center gap-2">
          <Receipt className="w-4 h-4 text-primary" />
          Cobros registrados
        </h2>
        {receiptSale && items.length > 0 && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => setReceipt({ type: 'summary' })}>
            <Send className="mr-1.5 h-3.5 w-3.5" />
            Resumen para el cliente
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground mb-1">
        Quién registró cada cobro, a qué cuenta entró y su referencia. ¿Algo quedó mal? Corrígelo aquí en un solo paso.
      </p>
      <p className="mb-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Lock className="h-3 w-3" />
        Uso interno: no aparece en el recibo del cliente.
      </p>
      {/* Computadora: tabla */}
      <div className="hidden md:block -mx-4 sm:-mx-6">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4 sm:pl-6">Fecha</TableHead>
              <TableHead>Concepto</TableHead>
              <TableHead className="text-right">Monto</TableHead>
              <TableHead>Agente</TableHead>
              <TableHead>Cuenta</TableHead>
              <TableHead>Forma de pago</TableHead>
              <TableHead>Referencia</TableHead>
              {(canFix || receiptSale) && <TableHead className="pr-4 text-right sm:pr-6">Acciones</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="pl-4 whitespace-nowrap sm:pl-6">{fmtDate(c.date)}</TableCell>
                <TableCell>
                  <Badge variant="outline">{KIND_LABEL[c.kind]}</Badge>
                  {c.suppliers.length > 0 && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-orange-600 dark:text-orange-400">
                      <Truck className="h-3 w-3" />
                      {c.suppliers.map((sp) => `${sp.name} ${money(sp.amount)}`).join(' · ')}
                    </p>
                  )}
                </TableCell>
                <TableCell className="text-right font-semibold whitespace-nowrap">{money(c.amount)}</TableCell>
                <TableCell className="whitespace-nowrap">{c.agent ?? '—'}</TableCell>
                <TableCell>
                  <span className="whitespace-nowrap">
                    {c.account.bank} · {c.account.name}
                  </span>
                  {c.account.last4 && <span className="ml-1 text-muted-foreground">··{c.account.last4}</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap">{paymentMethodLabel(c.paymentMethod) ?? '—'}</TableCell>
                <TableCell className="max-w-[220px] break-words text-sm">{c.note || '—'}</TableCell>
                {(canFix || receiptSale) && (
                  <TableCell className="pr-4 text-right sm:pr-6">
                    <div className="flex items-center justify-end gap-1">
                      {receiptSale && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-muted-foreground hover:text-primary"
                          title="Comprobante para el cliente"
                          aria-label="Comprobante para el cliente"
                          onClick={() => setReceipt({ type: 'single', collection: c })}
                        >
                          <FileCheck2 className="h-4 w-4" />
                        </Button>
                      )}
                      <RowActions
                        actions={[
                          { label: 'Comprobante', icon: FileCheck2, hidden: !receiptSale, onSelect: () => setReceipt({ type: 'single', collection: c }) },
                          { label: 'Corregir', icon: Pencil, hidden: !canFix, separator: true, onSelect: () => openEdit(c) },
                          { label: 'Cambiar monto', icon: CircleDollarSign, hidden: !canFix || c.kind !== 'abono', onSelect: () => openAmend(c) },
                          { label: 'Anular', icon: Undo2, hidden: !canFix, destructive: true, separator: true, onSelect: () => setVoiding(c) },
                        ]}
                      />
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Celular: tarjetas */}
      <div className="divide-y md:hidden">
        {items.map((c) => (
          <div key={c.id} className="py-3 space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline">{KIND_LABEL[c.kind]}</Badge>
              <span className="font-semibold">{money(c.amount)}</span>
              <span className="text-xs text-muted-foreground">{fmtDate(c.date)}</span>
            </div>
            <p className="text-sm text-muted-foreground flex items-center gap-1.5">
              <Landmark className="w-3.5 h-3.5" />
              {c.account.bank} · {c.account.name}
              {c.account.last4 && ` ··${c.account.last4}`}
            </p>
            <p className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
              <UserRound className="w-3.5 h-3.5" />
              {c.agent ?? '—'} · {paymentMethodLabel(c.paymentMethod) ?? 'Forma de pago —'}
              {c.note && ` · Ref. ${c.note}`}
            </p>
            {c.suppliers.length > 0 && (
              <p className="text-xs text-orange-600 dark:text-orange-400 flex items-center gap-1.5 flex-wrap">
                <Truck className="w-3.5 h-3.5" />
                {c.suppliers.map((sp) => `${sp.name} ${money(sp.amount)}`).join(' · ')}
              </p>
            )}
            {receiptSale && (
              <Button size="sm" variant="outline" className="mt-1" onClick={() => setReceipt({ type: 'single', collection: c })}>
                <FileCheck2 className="w-3.5 h-3.5 mr-1.5" />
                Comprobante
              </Button>
            )}
            {canFix && (
              <div className="flex gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={() => openEdit(c)}>
                  <Pencil className="w-3.5 h-3.5 mr-1.5" />
                  Corregir
                </Button>
                {c.kind === 'abono' && (
                  <Button size="sm" variant="outline" onClick={() => openAmend(c)}>
                    <CircleDollarSign className="w-3.5 h-3.5 mr-1.5" />
                    Monto
                  </Button>
                )}
                <Button size="sm" variant="outline" className="text-red-600 hover:text-red-700" onClick={() => setVoiding(c)}>
                  <Undo2 className="w-3.5 h-3.5 mr-1.5" />
                  Anular
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="mt-3 flex justify-end border-t pt-3 text-sm">
        <span className="text-muted-foreground">
          Total cobrado: <b className="text-foreground tabular-nums">{money(totalCollected)}</b>
        </span>
      </div>

      {/* Corregir: cuenta y reparto a proveedores en un paso */}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Corregir {editing ? KIND_LABEL[editing.kind].toLowerCase() : ''}</DialogTitle>
            <DialogDescription>
              Cambia la cuenta, la fecha, la referencia y/o a qué proveedores se pagó. El monto y la venta no cambian; los saldos y deudas se ajustan solos.
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>Cuenta donde entró el dinero</Label>
                <Select
                  value={accountId}
                  onValueChange={(v) => {
                    setAccountId(v);
                    // Pasarlo a una caja de efectivo implica que se pago en efectivo
                    if (accounts.find((a) => a.id === v)?.kind === 'CASH') setMethod('CASH');
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {!accounts.some((a) => a.id === editing.account.id) && (
                      <SelectItem value={editing.account.id}>
                        {editing.account.name} · {editing.account.bank}
                      </SelectItem>
                    )}
                    {accounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.kind === 'CASH' ? `💵 ${a.referenceName}${a.mine ? ' (mía)' : ''}` : `${a.referenceName} · ${a.bankName}`}
                        {a.id === editing.account.id ? ' (actual)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Forma de pago</Label>
                  <PaymentMethodSelect value={method} onChange={setMethod} />
                </div>
                <div className="space-y-2">
                  <Label>Fecha en que entró el dinero</Label>
                  <DatePicker
                    value={date}
                    onChange={(d) => d && setDate(d)}
                    maxDate={new Date()}
                    fromYear={new Date().getFullYear() - 2}
                    toYear={new Date().getFullYear()}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label>Referencia del banco / notas</Label>
                  <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Ej. 0119498527" />
                </div>
              </div>
              <SupplierAllocation amount={editing.amount} debts={debts} value={allocations} onChange={setAllocations} />
              <div className="border-t pt-3">
                <p className="text-xs font-medium text-muted-foreground mb-2">Así quedará</p>
                <MoneySummary
                  concept={KIND_LABEL[editing.kind]}
                  clientName={clientName}
                  amount={editing.amount}
                  accountName={targetName}
                  allocations={allocations.map((a) => ({
                    name: debts.find((d) => d.supplierId === a.supplierId)?.name || 'Proveedor',
                    amount: a.amount,
                  }))}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => editing && submit('correct', editing)} disabled={saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Guardar corrección
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cambiar monto: ajusta el abono, el saldo de la cuenta y el plan en un paso */}
      <Dialog open={!!amending} onOpenChange={(open) => !open && !saving && setAmending(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cambiar monto del abono</DialogTitle>
            <DialogDescription>
              Para cuando se registró una cantidad equivocada. Se conservan la fecha, la cuenta, la referencia y el comprobante.
            </DialogDescription>
          </DialogHeader>
          {amending && (() => {
            const value = Math.round(Number(newAmount) * 100) / 100;
            const diff = Number.isFinite(value) ? Math.round((value - amending.amount) * 100) / 100 : 0;
            return (
              <div className="space-y-4 py-2">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-lg border bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">Registrado</p>
                    <p className="font-semibold tabular-nums">{money(amending.amount)}</p>
                    <p className="text-[11px] text-muted-foreground">{fmtDate(amending.date)} · {amending.account.name}</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="new-amount">Monto correcto</Label>
                    <Input
                      id="new-amount"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={newAmount}
                      onChange={(e) => setNewAmount(e.target.value)}
                      autoFocus
                    />
                  </div>
                </div>
                {Math.abs(diff) >= 0.01 && value > 0 && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs leading-relaxed text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">
                    <p className="font-semibold">Al guardar:</p>
                    {diff > 0 ? (
                      <>
                        <p>• Entran {money(diff)} más a {amending.account.name}.</p>
                        <p>• Esos {money(diff)} se aplican a las cuotas pendientes, en orden.</p>
                      </>
                    ) : (
                      <>
                        <p>• Se quitan {money(-diff)} del saldo de {amending.account.name}.</p>
                        <p>• Se quitan {money(-diff)} del plan, empezando por el último pago abonado (puede volver a quedar pendiente).</p>
                      </>
                    )}
                    <p>• El cambio queda registrado en el historial de la venta.</p>
                  </div>
                )}
                {amending.suppliers.length > 0 && (
                  <p className="text-xs text-orange-600 dark:text-orange-400">
                    De este abono se pagaron {money(amending.suppliers.reduce((t, sp) => t + sp.amount, 0))} a proveedores: el monto no puede ser menor.
                  </p>
                )}
              </div>
            );
          })()}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAmending(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => amending && submitAmount(amending)} disabled={saving || !amending || Math.abs(Number(newAmount) - amending.amount) < 0.01}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Guardar monto
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Anular: cobro + pagos a proveedores que salieron de el */}
      <AlertDialog open={!!voiding} onOpenChange={(open) => !open && setVoiding(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Anular este cobro?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                {voiding && (
                  <>
                    <p>
                      Se cancela el {KIND_LABEL[voiding.kind].toLowerCase()} de <b>{money(voiding.amount)}</b> en {voiding.account.name}
                      {voiding.suppliers.length > 0 && <> y sus {voiding.suppliers.length} pago(s) a proveedor (la deuda vuelve a quedar pendiente)</>}.
                    </p>
                    <p>
                      {voiding.kind === 'abono'
                        ? 'El abono se quita del plan de pagos del cliente.'
                        : 'La venta volverá a mostrar el aviso de "sin banco" para registrarlo de nuevo con los datos correctos.'}
                    </p>
                    <p className="text-muted-foreground">
                      {voiding.kind === 'abono'
                        ? 'Si solo la cantidad estaba mal, mejor usa "Cambiar monto". Si fue la cuenta, la fecha o el proveedor, usa Corregir.'
                        : 'Usa esto si el monto estaba mal: anúlalo, ajusta el anticipo en Editar venta y vuelve a registrarlo. Si solo fue la cuenta o el proveedor, mejor usa Corregir.'}
                    </p>
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>No, mantener</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (voiding) submit('void', voiding);
              }}
              disabled={saving}
              className="bg-red-600 hover:bg-red-700"
            >
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Sí, anular
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Comprobante (por cobro) o resumen de pagos para enviar al cliente */}
      {receiptSale && <PaymentReceiptDialog sale={receiptSale} collections={items} target={receipt} onClose={() => setReceipt(null)} onSaleChanged={onChanged} />}
    </Card>
  );
}
