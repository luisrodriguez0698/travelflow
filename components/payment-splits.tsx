'use client';

import { Plus, Split, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MAX_PAYMENT_SPLITS, primaryShare, type ExtraSplitRow } from '@/lib/payment-splits';
import { cn } from '@/lib/utils';

export interface SplitAccount {
  id: string;
  label: string;
  balance: number;
}

const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Debajo de la cuenta principal: "Combinar con otra cuenta". La principal paga
 * lo que falte del total; aqui se agregan las demas con su monto.
 */
export function PaymentSplits({
  accounts,
  primaryId,
  total,
  extras,
  onChange,
  disabled,
}: {
  accounts: SplitAccount[];
  primaryId: string;
  total: number;
  extras: ExtraSplitRow[];
  onChange: (rows: ExtraSplitRow[]) => void;
  /** p. ej. pago en otra moneda: sale de una sola cuenta */
  disabled?: boolean;
}) {
  if (disabled) return null;
  const used = new Set([primaryId, ...extras.map((r) => r.accountId)]);
  const primary = accounts.find((a) => a.id === primaryId);
  const share = primaryShare(total, extras);
  const canAdd = !!primaryId && total > 0 && extras.length < MAX_PAYMENT_SPLITS - 1 && accounts.some((a) => !used.has(a.id));

  const update = (i: number, patch: Partial<ExtraSplitRow>) => onChange(extras.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-2">
      {extras.length > 0 && (
        <div className="space-y-2 rounded-lg border bg-muted/30 p-2.5">
          <p className="flex items-center gap-1.5 text-xs font-medium">
            <Split className="h-3.5 w-3.5 text-primary" /> Pago combinado · total {money(total)}
          </p>
          <div className={cn('flex items-center justify-between gap-2 rounded-md bg-background px-2.5 py-1.5 text-sm', share <= 0 && 'text-red-600')}>
            <span className="truncate">{primary?.label ?? 'Cuenta principal'}</span>
            <span className="font-semibold tabular-nums">{money(share)}</span>
          </div>
          {extras.map((r, i) => {
            const acc = accounts.find((a) => a.id === r.accountId);
            const amt = parseFloat(r.amount) || 0;
            return (
              <div key={i} className="space-y-1">
                <div className="flex items-center gap-2">
                  <Select value={r.accountId || undefined} onValueChange={(v) => update(i, { accountId: v })}>
                    <SelectTrigger className="h-9 flex-1">
                      <SelectValue placeholder="Otra cuenta" />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts
                        .filter((a) => a.id === r.accountId || !used.has(a.id))
                        .map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.label} ({money(a.balance)})
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={r.amount}
                    onChange={(e) => update(i, { amount: e.target.value })}
                    placeholder="0.00"
                    className="h-9 w-28"
                  />
                  <Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0" onClick={() => onChange(extras.filter((_, j) => j !== i))} aria-label="Quitar cuenta">
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                {acc && amt > acc.balance + 0.009 && <p className="text-xs text-red-600">{acc.label} solo tiene {money(acc.balance)}.</p>}
              </div>
            );
          })}
          {share <= 0 && <p className="text-xs text-red-600">Las otras cuentas ya cubren todo el total: baja sus montos o quita una.</p>}
        </div>
      )}
      {canAdd && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 px-2 text-xs text-primary"
          onClick={() => {
            // Propone repartir: lo que le quepa a la principal y el resto a la nueva
            const room = primary ? Math.max(0, Math.round((share - Math.min(share, primary.balance)) * 100) / 100) : 0;
            onChange([...extras, { accountId: '', amount: room > 0 ? String(room) : '' }]);
          }}
        >
          <Plus className="mr-1 h-3.5 w-3.5" /> Combinar con otra cuenta
        </Button>
      )}
    </div>
  );
}
