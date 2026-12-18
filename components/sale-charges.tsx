'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleDollarSign, Loader2, Plus, X } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { PAYMENT_METHODS } from '@/lib/payment-methods';
import { IDEMPOTENCY_HEADER, newIdempotencyKey } from '@/lib/offline-save';
import { CHARGE_KINDS, chargesSummary, type ChargeKind } from '@/lib/sale-changes';
import type { ChargeView } from '@/lib/sale-charges';

export interface ChargeAccount {
  id: string;
  bankName: string;
  referenceName: string;
  currentBalance: number;
  usable?: boolean;
}

export interface ChargeSupplier {
  supplierId: string;
  name: string;
}

const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (v: string) => {
  const n = parseFloat(v.replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const NONE = '__none__';

export function ChargeAccountSelect({ accounts, value, onChange }: { accounts: ChargeAccount[]; value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger>
        <SelectValue placeholder="¿A qué cuenta entra?" />
      </SelectTrigger>
      <SelectContent>
        {accounts
          .filter((a) => a.usable !== false)
          .map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {a.referenceName} · {a.bankName}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}

export function ChargeMethodSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PAYMENT_METHODS.map((m) => (
          <SelectItem key={m.value} value={m.value}>
            {m.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const STATUS: Record<string, { label: string; className: string }> = {
  PENDING: { label: 'Pendiente', className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  PAID: { label: 'Cobrado', className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  WAIVED: { label: 'Quitado', className: 'bg-muted text-muted-foreground line-through' },
};

/**
 * Cargos extra de la venta (cambio de fecha, de nombre, mejora, penalizacion…):
 * van aparte del total y del plan de pagos y se cobran por separado.
 */
export function SaleCharges({
  saleId,
  accounts,
  suppliers,
  canEdit,
  canCollect,
  refreshKey,
  onChanged,
}: {
  saleId: string;
  accounts: ChargeAccount[];
  suppliers: ChargeSupplier[];
  canEdit: boolean;
  canCollect: boolean;
  /** Cambia cuando la venta se recarga (p. ej. despues de reprogramar) */
  refreshKey?: unknown;
  onChanged: () => void;
}) {
  const [charges, setCharges] = useState<ChargeView[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [collecting, setCollecting] = useState<ChargeView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch(`/api/sales/${saleId}/charges`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { charges: ChargeView[] }) => setCharges(d.charges))
      .catch(() => setCharges([]));
  }, [saleId]);

  useEffect(load, [load, refreshKey]);
  useRealtimeEvent<{ entity: string; id?: string }>('data-changed', (e) => {
    if ((e.entity === 'sales' && (!e.id || e.id === saleId)) || e.entity === 'bank-accounts') load();
  });

  const waive = async (c: ChargeView) => {
    setBusy(c.id);
    try {
      const res = await fetch(`/api/sales/${saleId}/charges/${c.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo quitar el cargo');
      toast.success('Cargo quitado');
      load();
      onChanged();
    } finally {
      setBusy(null);
    }
  };

  if (charges === null) return null;
  // Sin cargos y sin permiso para agregarlos: no se muestra nada
  if (!charges.length && !canEdit) return null;
  const sum = chargesSummary(charges);

  return (
    <Card className="space-y-3 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold">
            <CircleDollarSign className="h-5 w-5 text-primary" /> Cargos extra
          </h3>
          <p className="text-sm text-muted-foreground">Cambio de fecha, de nombre, mejoras o penalizaciones. Aparte del total de la venta.</p>
        </div>
        {canEdit && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus className="mr-1 h-4 w-4" /> Agregar cargo
          </Button>
        )}
      </div>

      {charges.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin cargos extra.</p>
      ) : (
        <>
          <ul className="divide-y rounded-lg border">
            {charges.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {c.kindLabel}
                    <Badge variant="secondary" className={cn('font-normal', STATUS[c.status]?.className)}>
                      {STATUS[c.status]?.label ?? c.status}
                    </Badge>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{c.description}</p>
                  {c.supplierCost > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Costo proveedor: {money(c.supplierCost)}
                      {c.supplierName ? ` (${c.supplierName})` : ''}
                    </p>
                  )}
                  {c.payments.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Cobrado: {c.payments.map((p) => `${money(p.amount)} en ${p.account}`).join(' · ')}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-right tabular-nums">
                    <p className="font-semibold">{money(c.amount)}</p>
                    {c.status === 'PENDING' && c.paidAmount > 0 && <p className="text-xs text-amber-600">Falta {money(c.pending)}</p>}
                  </div>
                  {canCollect && c.status === 'PENDING' && (
                    <Button size="sm" onClick={() => setCollecting(c)}>
                      Cobrar
                    </Button>
                  )}
                  {canEdit && c.status === 'PENDING' && c.paidAmount <= 0 && (
                    <Button size="icon" variant="ghost" onClick={() => waive(c)} disabled={busy === c.id} aria-label="Quitar cargo" title="Quitar cargo (ya no se cobra)">
                      {busy === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 text-sm">
            <span>
              Cobrado: <b className="tabular-nums text-emerald-600">{money(sum.collected)}</b>
            </span>
            <span>
              Pendiente: <b className={cn('tabular-nums', sum.pending > 0 && 'text-amber-600')}>{money(sum.pending)}</b>
            </span>
            {sum.supplierCost > 0 && (
              <span>
                Utilidad de cargos: <b className="tabular-nums">{money(sum.total - sum.supplierCost)}</b>
              </span>
            )}
          </div>
        </>
      )}

      <AddChargeDialog
        open={adding}
        saleId={saleId}
        suppliers={suppliers}
        onOpenChange={setAdding}
        onSaved={() => {
          load();
          onChanged();
        }}
      />
      <CollectChargeDialog
        charge={collecting}
        saleId={saleId}
        accounts={accounts}
        onOpenChange={(o) => !o && setCollecting(null)}
        onSaved={() => {
          load();
          onChanged();
        }}
      />
    </Card>
  );
}

function AddChargeDialog({
  open,
  saleId,
  suppliers,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  saleId: string;
  suppliers: ChargeSupplier[];
  onOpenChange: (o: boolean) => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<ChargeKind>('NAME_CHANGE');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [supplierCost, setSupplierCost] = useState('');
  const [supplierId, setSupplierId] = useState(NONE);
  const [saving, setSaving] = useState(false);
  // Una llave por cada vez que se abre: doble clic o reintento no crean el cargo dos veces
  const saveKey = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    saveKey.current = null;
    setKind('NAME_CHANGE');
    setDescription('');
    setAmount('');
    setSupplierCost('');
    setSupplierId(NONE);
  }, [open]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/sales/${saleId}/charges`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [IDEMPOTENCY_HEADER]: (saveKey.current ??= newIdempotencyKey()) },
        body: JSON.stringify({
          kind,
          description: description.trim(),
          amount: num(amount),
          supplierCost: num(supplierCost),
          supplierId: supplierId === NONE ? null : supplierId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo agregar el cargo');
      toast.success('Cargo agregado: queda pendiente por cobrar');
      onOpenChange(false);
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <ResponsiveDialogContent className="sm:max-w-md">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Agregar cargo extra</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>Queda pendiente por cobrar, aparte del plan de pagos de la venta.</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Tipo</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as ChargeKind)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(CHARGE_KINDS) as ChargeKind[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {CHARGE_KINDS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Detalle</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder="Ej. Cambio de nombre del acompañante" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Se le cobra al cliente</Label>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
            </div>
            <div className="space-y-1">
              <Label>Te cobra el proveedor</Label>
              <Input inputMode="decimal" value={supplierCost} onChange={(e) => setSupplierCost(e.target.value)} placeholder="0.00 (opcional)" />
            </div>
          </div>
          {num(supplierCost) > 0 && suppliers.length > 0 && (
            <div className="space-y-1">
              <Label>Proveedor</Label>
              <Select value={supplierId} onValueChange={setSupplierId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sin especificar</SelectItem>
                  {suppliers.map((s) => (
                    <SelectItem key={s.supplierId} value={s.supplierId}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <ResponsiveDialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Volver
          </Button>
          <Button onClick={save} disabled={saving || num(amount) <= 0}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Agregar cargo
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function CollectChargeDialog({
  charge,
  saleId,
  accounts,
  onOpenChange,
  onSaved,
}: {
  charge: ChargeView | null;
  saleId: string;
  accounts: ChargeAccount[];
  onOpenChange: (o: boolean) => void;
  onSaved: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [method, setMethod] = useState('TRANSFER');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const saveKey = useRef<string | null>(null);

  useEffect(() => {
    if (!charge) return;
    saveKey.current = null;
    setAmount(String(charge.pending));
    setNote('');
  }, [charge]);

  const n = num(amount);
  const tooMuch = charge ? n > charge.pending + 0.005 : false;

  const save = async () => {
    if (!charge) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/sales/${saleId}/charges/${charge.id}/collect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [IDEMPOTENCY_HEADER]: (saveKey.current ??= newIdempotencyKey()) },
        body: JSON.stringify({ amount: n, bankAccountId: accountId, paymentMethod: method, note: note.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo registrar el cobro');
      toast.success('Cobro registrado');
      onOpenChange(false);
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveDialog open={Boolean(charge)} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <ResponsiveDialogContent className="sm:max-w-md">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Cobrar: {charge?.kindLabel}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>Pendiente: {charge ? money(charge.pending) : ''}</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Monto</Label>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              {tooMuch && <p className="text-xs text-red-600">Más de lo pendiente</p>}
            </div>
            <div className="space-y-1">
              <Label>Forma de pago</Label>
              <ChargeMethodSelect value={method} onChange={setMethod} />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Cuenta</Label>
            <ChargeAccountSelect accounts={accounts} value={accountId} onChange={setAccountId} />
          </div>
          <div className="space-y-1">
            <Label>Referencia (opcional)</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
          </div>
        </div>
        <ResponsiveDialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Volver
          </Button>
          <Button onClick={save} disabled={saving || n <= 0 || tooMuch || !accountId}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Registrar cobro
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
