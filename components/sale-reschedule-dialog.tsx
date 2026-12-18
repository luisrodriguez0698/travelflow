'use client';

import { useEffect, useRef, useState } from 'react';
import { CalendarClock, Loader2 } from 'lucide-react';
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
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/lib/toast';
import { IDEMPOTENCY_HEADER, newIdempotencyKey } from '@/lib/offline-save';
import { shiftDate, shiftDays } from '@/lib/sale-changes';
import { ChargeAccountSelect, ChargeMethodSelect, type ChargeAccount, type ChargeSupplier } from '@/components/sale-charges';

const num = (v: string) => {
  const n = parseFloat(v.replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const NONE = '__none__';
const fmt = (d: Date) => d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });

/** Cambio de fecha: nuevas fechas, recorrer servicios y (opcional) cobrar por el cambio. */
export function SaleRescheduleDialog({
  saleId,
  open,
  onOpenChange,
  departureDate,
  returnDate,
  accounts,
  suppliers,
  canCollect,
  onDone,
}: {
  saleId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  departureDate?: string | null;
  returnDate?: string | null;
  accounts: ChargeAccount[];
  suppliers: ChargeSupplier[];
  canCollect: boolean;
  onDone: () => void;
}) {
  const oldDeparture = departureDate ? new Date(departureDate) : null;
  const oldReturn = returnDate ? new Date(returnDate) : null;
  const [departure, setDeparture] = useState<Date | null>(null);
  const [ret, setRet] = useState<Date | null>(null);
  const [retTouched, setRetTouched] = useState(false);
  const [shiftItems, setShiftItems] = useState(true);
  const [reason, setReason] = useState('');
  const [withCharge, setWithCharge] = useState(false);
  const [charge, setCharge] = useState('');
  const [supplierCost, setSupplierCost] = useState('');
  const [supplierId, setSupplierId] = useState(NONE);
  const [collectNow, setCollectNow] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [method, setMethod] = useState('TRANSFER');
  const [saving, setSaving] = useState(false);
  // Una llave por cada vez que se abre: un reintento no recorre las fechas dos veces
  const saveKey = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    saveKey.current = null;
    setDeparture(null);
    setRet(null);
    setRetTouched(false);
    setShiftItems(true);
    setReason('');
    setWithCharge(false);
    setCharge('');
    setSupplierCost('');
    setSupplierId(NONE);
    setCollectNow(false);
    setAccountId('');
  }, [open]);

  const delta = departure ? shiftDays(oldDeparture, departure) : 0;
  // El regreso se recorre igual que la salida, salvo que lo cambien a mano
  const suggestedReturn = retTouched ? ret : departure && oldReturn ? shiftDate(oldReturn, delta) : null;
  const chargeN = withCharge ? num(charge) : 0;
  const returnBefore = Boolean(departure && suggestedReturn && suggestedReturn.getTime() < departure.getTime());
  const missing = !departure || reason.trim().length < 3 || returnBefore || (withCharge && chargeN <= 0) || (collectNow && chargeN > 0 && !accountId);

  const save = async () => {
    if (!departure) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/sales/${saleId}/reschedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [IDEMPOTENCY_HEADER]: (saveKey.current ??= newIdempotencyKey()) },
        body: JSON.stringify({
          departureDate: departure.toISOString(),
          ...(suggestedReturn ? { returnDate: suggestedReturn.toISOString() } : retTouched ? { returnDate: null } : {}),
          reason: reason.trim(),
          shiftItems,
          ...(chargeN > 0 && {
            charge: { amount: chargeN, supplierCost: num(supplierCost), supplierId: supplierId === NONE ? null : supplierId },
            ...(collectNow && accountId && { collect: { amount: chargeN, bankAccountId: accountId, paymentMethod: method } }),
          }),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo reprogramar');
      if (data.collectError) toast.error(`Fechas cambiadas, pero el cobro no se registró: ${data.collectError}. Cóbralo desde Cargos extra.`);
      else toast.success(chargeN > 0 ? (collectNow ? 'Venta reprogramada y cargo cobrado' : 'Venta reprogramada; el cargo quedó pendiente') : 'Venta reprogramada');
      onOpenChange(false);
      onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <ResponsiveDialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <ResponsiveDialogHeader className="text-left">
          <ResponsiveDialogTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-primary" /> Reprogramar viaje
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {oldDeparture ? `Fecha actual: ${fmt(oldDeparture)}${oldReturn ? ` – ${fmt(oldReturn)}` : ''}` : 'La venta no tiene fecha de salida.'}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Nueva salida</Label>
              <DatePicker value={departure} onChange={(d) => setDeparture(d ?? null)} placeholder="Elige la fecha" />
            </div>
            <div className="space-y-1">
              <Label>Nuevo regreso</Label>
              <DatePicker
                value={suggestedReturn}
                onChange={(d) => {
                  setRetTouched(true);
                  setRet(d ?? null);
                }}
                minDate={departure}
                disabled={!departure}
                placeholder="Opcional"
              />
            </div>
          </div>
          {departure && oldDeparture && delta !== 0 && (
            <p className="text-xs text-muted-foreground">
              Se mueve {Math.abs(delta)} día{Math.abs(delta) === 1 ? '' : 's'} {delta > 0 ? 'después' : 'antes'}.
            </p>
          )}
          {returnBefore && <p className="text-xs text-red-600">El regreso no puede ser antes de la salida</p>}

          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <Checkbox checked={shiftItems} onCheckedChange={(v) => setShiftItems(v === true)} className="mt-0.5" />
            <span>Recorrer también las fechas de vuelos, tours y límites de proveedor los mismos días</span>
          </label>

          <div className="space-y-1">
            <Label>Motivo</Label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} placeholder="Ej. El cliente pidió cambiar por trabajo" />
          </div>

          <section className="space-y-3 rounded-lg border p-3">
            <label className="flex cursor-pointer items-start gap-2 text-sm font-medium">
              <Checkbox checked={withCharge} onCheckedChange={(v) => setWithCharge(v === true)} className="mt-0.5" />
              <span>Cobrar por el cambio de fecha</span>
            </label>
            {withCharge && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Se le cobra al cliente</Label>
                    <Input inputMode="decimal" value={charge} onChange={(e) => setCharge(e.target.value)} placeholder="0.00" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Te cobra el proveedor</Label>
                    <Input inputMode="decimal" value={supplierCost} onChange={(e) => setSupplierCost(e.target.value)} placeholder="0.00 (opcional)" />
                  </div>
                </div>
                {num(supplierCost) > 0 && suppliers.length > 0 && (
                  <Select value={supplierId} onValueChange={setSupplierId}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Proveedor sin especificar</SelectItem>
                      {suppliers.map((s) => (
                        <SelectItem key={s.supplierId} value={s.supplierId}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <p className="text-xs text-muted-foreground">Queda como cargo extra, aparte del total y del plan de pagos.</p>
                {canCollect && chargeN > 0 && (
                  <>
                    <label className="flex cursor-pointer items-start gap-2 text-sm">
                      <Checkbox checked={collectNow} onCheckedChange={(v) => setCollectNow(v === true)} className="mt-0.5" />
                      <span>Ya me pagó: registrar el cobro ahora</span>
                    </label>
                    {collectNow && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <ChargeAccountSelect accounts={accounts} value={accountId} onChange={setAccountId} />
                        <ChargeMethodSelect value={method} onChange={setMethod} />
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        </div>

        <ResponsiveDialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Volver
          </Button>
          <Button onClick={save} disabled={saving || missing}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Reprogramar
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
