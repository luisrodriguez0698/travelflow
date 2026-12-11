'use client';

import { useEffect, useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

// Pago en otra moneda: se captura en dolares (o euros) con el tipo de cambio del dia
// y el sistema guarda los pesos que salieron de verdad (asi el margen no miente).

export const FX_CURRENCIES = ['USD', 'EUR'] as const;
export type FxCurrency = (typeof FX_CURRENCIES)[number];
export interface FxValue {
  currency: FxCurrency;
  amount: number;
  rate: number;
}

const RATE_KEY = (c: FxCurrency) => `tf-fx-rate:${c}`;

type Official = Partial<Record<FxCurrency, { rate: number; date: string }>>;
let officialPromise: Promise<Official> | null = null;
/** Tipo de cambio de Banxico (una sola peticion por pagina). */
function loadOfficial(): Promise<Official> {
  officialPromise ??= fetch('/api/fx-rate')
    .then((r) => (r.ok ? r.json() : { rates: {} }))
    .then((d) => (d.rates ?? {}) as Official)
    .catch(() => ({}));
  return officialPromise;
}
const shortDate = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
};
const SYMBOL: Record<FxCurrency, string> = { USD: 'US$', EUR: '€' };

export const fxText = (fx: { fxCurrency?: string | null; fxAmount?: number | null; fxRate?: number | null }) =>
  fx.fxCurrency && fx.fxAmount && fx.fxRate
    ? `${SYMBOL[fx.fxCurrency as FxCurrency] ?? fx.fxCurrency}${fx.fxAmount.toLocaleString('es-MX', { maximumFractionDigits: 2 })} × ${fx.fxRate.toLocaleString('es-MX', { maximumFractionDigits: 4 })}`
    : null;

/**
 * Interruptor "Lo pagué en dólares". Cuando esta prendido, calcula los pesos
 * (monto x tipo de cambio) y se los pasa a onPesos.
 */
export function FxAmount({ value, onChange, onPesos }: { value: FxValue | null; onChange: (v: FxValue | null) => void; onPesos: (pesos: string) => void }) {
  const [amount, setAmount] = useState(value ? String(value.amount) : '');
  const [rate, setRate] = useState(value ? String(value.rate) : '');
  const [currency, setCurrency] = useState<FxCurrency>(value?.currency ?? 'USD');
  const [official, setOfficial] = useState<Official>({});
  const on = value !== null;

  // Tipo de cambio de Banxico del dia
  useEffect(() => {
    if (!on) return;
    let alive = true;
    loadOfficial().then((o) => alive && setOfficial(o));
    return () => {
      alive = false;
    };
  }, [on]);

  // Sin dato capturado: el de Banxico o, si no hay, el ultimo que usaste
  useEffect(() => {
    if (!on || rate) return;
    const o = official[currency];
    if (o) {
      setRate(String(o.rate));
      return;
    }
    try {
      const saved = window.localStorage.getItem(RATE_KEY(currency));
      if (saved) setRate(saved);
    } catch {
      /* modo privado */
    }
  }, [on, currency, rate, official]);
  const bx = official[currency];

  useEffect(() => {
    if (!on) return;
    const a = parseFloat(amount);
    const r = parseFloat(rate);
    if (a > 0 && r > 0) {
      onChange({ currency, amount: a, rate: r });
      onPesos(String(Math.round(a * r * 100) / 100));
      try {
        window.localStorage.setItem(RATE_KEY(currency), String(r));
      } catch {
        /* modo privado */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, rate, currency, on]);

  const toggle = (v: boolean) => {
    if (v) onChange({ currency, amount: parseFloat(amount) || 0, rate: parseFloat(rate) || 0 });
    else onChange(null);
  };

  return (
    <div className="space-y-2 rounded-xl border border-dashed p-3">
      <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
        <Switch checked={on} onCheckedChange={toggle} />
        <ArrowRightLeft className="h-4 w-4 text-muted-foreground" />
        Lo pagué en otra moneda
      </label>
      {on && (
        <div className="grid grid-cols-[5.5rem_1fr_1fr] gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Moneda</Label>
            <Select
              value={currency}
              onValueChange={(v) => {
                setCurrency(v as FxCurrency);
                setRate('');
              }}
            >
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FX_CURRENCIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Monto en {currency}</Label>
            <Input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-9" placeholder="0.00" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Tipo de cambio</Label>
            <Input type="number" min="0" step="0.0001" value={rate} onChange={(e) => setRate(e.target.value)} className="h-9" placeholder="17.50" />
          </div>
          {bx && (
            <p className="col-span-3 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              Banxico del {shortDate(bx.date)}: <b>${bx.rate.toLocaleString('es-MX', { maximumFractionDigits: 4 })}</b>
              {parseFloat(rate) !== bx.rate && (
                <button type="button" className="font-medium text-blue-600 hover:underline" onClick={() => setRate(String(bx.rate))}>
                  Usar este
                </button>
              )}
              <span>· Si tu banco te cobró otro, escríbelo.</span>
            </p>
          )}
          <p className="col-span-3 text-xs text-muted-foreground">
            El monto en pesos se calcula solo. Si el tipo de cambio subió y ya no alcanza el costo de la venta, primero ajusta el costo neto de la venta.
          </p>
        </div>
      )}
    </div>
  );
}
