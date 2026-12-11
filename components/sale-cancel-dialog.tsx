'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Ban, Loader2 } from 'lucide-react';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/lib/toast';
import { cancellationError, cancellationSummary } from '@/lib/sale-money';
import { cn } from '@/lib/utils';

interface Account {
  id: string;
  bankName: string;
  referenceName: string;
  currentBalance: number;
}

interface Context {
  paid: number;
  suppliers: { supplierId: string; name: string; paid: number }[];
  commissionPaid: boolean;
}

const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (v: string) => {
  const n = parseFloat(v.replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

function AccountSelect({ accounts, value, onChange, placeholder }: { accounts: Account[]; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {accounts.map((a) => (
          <SelectItem key={a.id} value={a.id}>
            {a.referenceName} · {a.bankName} ({money(a.currentBalance)})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Cancelar una venta paso a paso: cuanto se devuelve, cuanto regresan los proveedores y el resultado. */
export function SaleCancelDialog({
  saleId,
  open,
  onOpenChange,
  accounts,
  onCancelled,
}: {
  saleId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  accounts: Account[];
  onCancelled: () => void;
}) {
  const [ctx, setCtx] = useState<Context | null>(null);
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState('');
  const [refundAccountId, setRefundAccountId] = useState('');
  const [recoveries, setRecoveries] = useState<Record<string, string>>({});
  const [recoveryAccountId, setRecoveryAccountId] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCtx(null);
    setReason('');
    setRefund('');
    setRecoveries({});
    fetch(`/api/sales/${saleId}/cancel`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: Context) => setCtx(d))
      .catch(() => toast.error('No se pudo cargar la venta'));
  }, [open, saleId]);

  const refundN = num(refund);
  const recoveredN = Object.values(recoveries).reduce((s, v) => s + num(v), 0);
  const supplierPaid = ctx ? ctx.suppliers.reduce((s, r) => s + r.paid, 0) : 0;
  const input = { paid: ctx?.paid ?? 0, refund: refundN, supplierPaid, supplierRecovered: recoveredN };
  const err = ctx ? cancellationError(input) : null;
  const perSupplierErr = ctx?.suppliers.find((s) => num(recoveries[s.supplierId] || '') > s.paid + 0.01);
  const summary = cancellationSummary(input);
  const refundAccount = accounts.find((a) => a.id === refundAccountId);
  const missing =
    reason.trim().length < 3 ||
    (refundN > 0 && !refundAccountId) ||
    (recoveredN > 0 && !recoveryAccountId) ||
    (refundAccount && refundAccount.currentBalance < refundN);

  const submit = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/sales/${saleId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: reason.trim(),
          refund: refundN,
          refundAccountId: refundN > 0 ? refundAccountId : null,
          recoveries: Object.entries(recoveries).map(([supplierId, v]) => ({ supplierId, amount: num(v) })),
          recoveryAccountId: recoveredN > 0 ? recoveryAccountId : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo cancelar la venta');
      toast.success('Venta cancelada');
      onOpenChange(false);
      onCancelled();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <ResponsiveDialogHeader className="text-left">
          <ResponsiveDialogTitle className="flex items-center gap-2">
            <Ban className="h-5 w-5 text-red-500" /> Cancelar venta
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Registra cuánto le devuelves al cliente y cuánto te regresan los proveedores. Los movimientos se crean solos en tus cuentas.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        {!ctx ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <Label>Motivo</Label>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} placeholder="Ej. El cliente ya no puede viajar" />
            </div>

            <section className="space-y-2 rounded-lg border p-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-semibold">1. Devolución al cliente</h3>
                <span className="text-xs text-muted-foreground">Pagó {money(ctx.paid)}</span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Le devuelves</Label>
                  <Input inputMode="decimal" value={refund} onChange={(e) => setRefund(e.target.value)} placeholder="0.00" />
                  <div className="flex gap-1">
                    <button type="button" className="text-xs text-blue-600 hover:underline" onClick={() => setRefund(String(ctx.paid))}>
                      Todo
                    </button>
                    <span className="text-xs text-muted-foreground">·</span>
                    <button type="button" className="text-xs text-blue-600 hover:underline" onClick={() => setRefund('')}>
                      Nada
                    </button>
                  </div>
                </div>
                {refundN > 0 && (
                  <div className="space-y-1">
                    <Label className="text-xs">Sale de la cuenta</Label>
                    <AccountSelect accounts={accounts} value={refundAccountId} onChange={setRefundAccountId} placeholder="Elige la cuenta" />
                    {refundAccount && refundAccount.currentBalance < refundN && <p className="text-xs text-red-600">Saldo insuficiente en esa cuenta</p>}
                  </div>
                )}
              </div>
            </section>

            {ctx.suppliers.length > 0 && (
              <section className="space-y-2 rounded-lg border p-3">
                <h3 className="font-semibold">2. Lo que te regresan los proveedores</h3>
                {ctx.suppliers.map((s) => (
                  <div key={s.supplierId} className="grid items-end gap-2 sm:grid-cols-2">
                    <div className="text-sm">
                      <p className="font-medium">{s.name}</p>
                      <p className="text-xs text-muted-foreground">Le pagaste {money(s.paid)}</p>
                    </div>
                    <Input
                      inputMode="decimal"
                      value={recoveries[s.supplierId] ?? ''}
                      onChange={(e) => setRecoveries({ ...recoveries, [s.supplierId]: e.target.value })}
                      placeholder="0.00"
                    />
                  </div>
                ))}
                {recoveredN > 0 && (
                  <div className="space-y-1">
                    <Label className="text-xs">Entra a la cuenta</Label>
                    <AccountSelect accounts={accounts} value={recoveryAccountId} onChange={setRecoveryAccountId} placeholder="Elige la cuenta" />
                  </div>
                )}
              </section>
            )}

            <section className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
              <div className="flex justify-between">
                <span>Te quedas del cliente (penalización)</span>
                <span className="font-medium">{money(summary.retained)}</span>
              </div>
              {ctx.suppliers.length > 0 && (
                <div className="flex justify-between">
                  <span>Pierdes con proveedores</span>
                  <span className="font-medium">−{money(summary.supplierLoss)}</span>
                </div>
              )}
              <div className="flex justify-between border-t pt-1 font-semibold">
                <span>Resultado de la cancelación</span>
                <span className={cn(summary.result >= 0 ? 'text-emerald-600' : 'text-red-600')}>
                  {summary.result < 0 ? '−' : ''}
                  {money(Math.abs(summary.result))}
                </span>
              </div>
            </section>

            {ctx.commissionPaid && (
              <p className="flex gap-2 rounded-lg bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Ya se pagó comisión por esta venta. En Comisiones aparecerá como «A descontar» para que lo restes del siguiente pago.
              </p>
            )}

            {(err || perSupplierErr) && (
              <p className="text-sm text-red-600">{err || `${perSupplierErr?.name} no puede regresar más de lo que le pagaste`}</p>
            )}
          </div>
        )}

        <ResponsiveDialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Volver
          </Button>
          <Button variant="destructive" onClick={submit} disabled={!ctx || saving || !!err || !!perSupplierErr || !!missing}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Cancelar venta
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
