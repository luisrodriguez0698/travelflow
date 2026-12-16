'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Banknote, Landmark } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { FormHint } from '@/components/form-hints';
import { Input } from '@/components/ui/input';
import { PaymentMethodSelect } from '@/components/payment-method-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CreateCashBoxButton } from '@/components/cash-box-button';
import { useCan } from '@/hooks/use-can';

interface Account {
  id: string;
  referenceName: string;
  bankName: string;
  currentBalance: number;
  kind?: string;
  mine?: boolean;
  usable?: boolean;
}

const isCash = (a?: Account) => a?.kind === 'CASH';

/**
 * Cuenta donde entra el anticipo (o el pago de contado). Es obligatoria. Si el
 * cliente paga en efectivo se elige sola la caja de efectivo de quien cobra
 * (y si aun no tiene, la puede crear aqui mismo).
 */
export function InitialPaymentAccount({
  amount,
  cash,
  value,
  onChange,
  onAccountName,
  note,
  onNoteChange,
  method,
  onMethodChange,
}: {
  amount: number;
  cash: boolean;
  value: string;
  onChange: (id: string) => void;
  /** Nombre legible de la cuenta elegida (para el resumen antes de guardar) */
  onAccountName?: (name: string) => void;
  /** Referencia del banco / notas del pago (opcional): se muestra si se pasa onNoteChange */
  note?: string;
  onNoteChange?: (note: string) => void;
  /** Forma de pago: se muestra si se pasa onMethodChange */
  method?: string;
  onMethodChange?: (method: string) => void;
}) {
  const can = useCan();
  const [accounts, setAccounts] = useState<Account[] | null>(null);

  const load = useCallback(async () => {
    const data = await fetch('/api/bank-accounts?all=true')
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
    const list = (Array.isArray(data) ? data : []).filter((a: Account) => a.usable !== false);
    setAccounts(list);
    return list as Account[];
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const myBox = accounts?.find((a) => isCash(a) && a.mine);

  // Efectivo → su caja. Solo cuando cambia la forma de pago (no pisa una eleccion a mano)
  const lastMethod = useRef(method);
  useEffect(() => {
    if (method === lastMethod.current) return;
    lastMethod.current = method;
    if (method === 'CASH' && myBox && value !== myBox.id) onChange(myBox.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, myBox]);

  useEffect(() => {
    const acc = accounts?.find((a) => a.id === value);
    if (onAccountName) onAccountName(acc ? (isCash(acc) ? acc.referenceName : `${acc.referenceName} · ${acc.bankName}`) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, value]);

  const pick = (id: string) => {
    onChange(id);
    // Elegir una caja de efectivo implica que el cliente pago en efectivo
    const acc = accounts?.find((a) => a.id === id);
    if (isCash(acc) && onMethodChange && method !== 'CASH') {
      lastMethod.current = 'CASH';
      onMethodChange('CASH');
    }
  };

  const created = async (id: string) => {
    await load();
    pick(id);
    if (onMethodChange && method !== 'CASH') {
      lastMethod.current = 'CASH';
      onMethodChange('CASH');
    }
  };

  if (amount <= 0) return null;
  const what = cash ? 'el pago de contado' : 'el anticipo';

  if (accounts && accounts.length === 0) {
    return (
      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm flex gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
        <div className="space-y-1.5">
          <p className="font-medium">No hay cuentas para recibir el dinero</p>
          <p className="text-xs text-muted-foreground">
            Para recibir {what} de ${amount.toLocaleString('es-MX')} elige dónde entra el dinero. Si te pagaron en efectivo, crea tu caja:
            queda a tu nombre hasta que la entregues al banco o a la oficina.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <CreateCashBoxButton onCreated={created} />
            {can('bancos', 'create') ? (
              <Link href="/banks" target="_blank" className="text-xs font-medium text-primary underline">
                Crear cuenta de banco
              </Link>
            ) : (
              <span className="text-xs">Para banco, pide a un administrador que registre o te comparta una cuenta.</span>
            )}
          </div>
        </div>
      </div>
    );
  }

  const banks = (accounts ?? []).filter((a) => !isCash(a));
  const boxes = (accounts ?? []).filter(isCash).sort((a, b) => Number(!!b.mine) - Number(!!a.mine));
  const selected = accounts?.find((a) => a.id === value);

  return (
    <div className="space-y-2">
      <Label className="flex items-center gap-1.5">
        <Landmark className="w-4 h-4 text-primary" />
        Cuenta donde entra {what} (${amount.toLocaleString('es-MX')}) *
        <FormHint k="account" />
      </Label>
      <Select value={value || undefined} onValueChange={pick}>
        <SelectTrigger className={!value ? 'border-amber-500/50' : undefined}>
          <SelectValue placeholder={accounts ? 'Selecciona la cuenta' : 'Cargando cuentas…'} />
        </SelectTrigger>
        <SelectContent>
          {banks.map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {a.referenceName} · {a.bankName}
            </SelectItem>
          ))}
          {boxes.map((a) => (
            <SelectItem key={a.id} value={a.id}>
              💵 {a.referenceName}
              {a.mine ? ' (mía)' : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {method === 'CASH' && accounts && !myBox && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2 text-xs text-muted-foreground">
          <Banknote className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="flex-1 min-w-[180px]">¿Te pagaron en efectivo y lo traes tú? Crea tu caja para que quede a tu nombre.</span>
          <CreateCashBoxButton onCreated={created} />
        </div>
      )}
      {isCash(selected) && selected?.mine && (
        <p className="text-xs text-muted-foreground">
          El efectivo queda en tu caja. Cuando lo deposites o lo entregues en la oficina, regístralo en{' '}
          <Link href="/efectivo" target="_blank" className="text-primary underline">
            Efectivo
          </Link>
          .
        </p>
      )}
      {(onMethodChange || onNoteChange) && (
        <div className="grid gap-2 sm:grid-cols-[180px_1fr]">
          {onMethodChange && <PaymentMethodSelect value={method ?? ''} onChange={onMethodChange} />}
          {onNoteChange && (
            <Input
              value={note ?? ''}
              onChange={(e) => onNoteChange(e.target.value)}
              maxLength={200}
              placeholder="Referencia del banco / notas (opcional)"
            />
          )}
        </div>
      )}
    </div>
  );
}
