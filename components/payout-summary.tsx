import { ArrowDown, Banknote, Landmark, Truck, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';

const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface PayoutLine {
  /** Nombre de la cuenta de donde sale */
  account: string;
  amount: number;
  /** Saldo antes de pagar (para mostrar con cuanto queda) */
  balance?: number;
  cash?: boolean;
}

/**
 * Resumen antes de sacar dinero (pago a proveedor, entrega de efectivo): de
 * que cuenta(s) sale, cuanto, con cuanto quedan y a donde va. Evita
 * equivocarse de cuenta o de monto.
 */
export function PayoutSummary({
  lines,
  toLabel,
  toName,
  toKind = 'supplier',
  extra,
}: {
  lines: PayoutLine[];
  /** "Pago a proveedor", "Se entrega a" */
  toLabel: string;
  toName: string;
  toKind?: 'supplier' | 'account';
  extra?: string[];
}) {
  const total = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const ToIcon = toKind === 'supplier' ? Truck : Landmark;

  return (
    <div className="space-y-2 text-sm">
      <div className="space-y-1.5 rounded-lg border p-3">
        <p className="text-xs text-muted-foreground">{lines.length > 1 ? `Sale de ${lines.length} cuentas` : 'Sale de la cuenta'}</p>
        {lines.map((l) => {
          const after = l.balance !== undefined ? Math.round((l.balance - l.amount) * 100) / 100 : null;
          return (
            <div key={l.account} className="flex items-center gap-3">
              {l.cash ? <Banknote className="h-4 w-4 shrink-0 text-emerald-600" /> : <Wallet className="h-4 w-4 shrink-0 text-muted-foreground" />}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{l.account}</p>
                {after !== null && (
                  <p className={cn('text-xs', after < 0 ? 'text-red-600' : 'text-muted-foreground')}>
                    Queda con {money(after)}
                  </p>
                )}
              </div>
              <p className="font-semibold tabular-nums text-orange-600 dark:text-orange-400">-{money(l.amount)}</p>
            </div>
          );
        })}
      </div>
      <ArrowDown className="mx-auto h-4 w-4 text-muted-foreground" />
      <div className="flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
        <ToIcon className="h-4 w-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">{toLabel}</p>
          <p className="truncate font-medium">{toName}</p>
        </div>
        <p className="text-base font-bold tabular-nums">{money(total)}</p>
      </div>
      {extra?.filter(Boolean).map((line) => (
        <p key={line} className="text-xs text-muted-foreground">
          {line}
        </p>
      ))}
    </div>
  );
}
