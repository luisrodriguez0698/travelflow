'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, ArrowRight, CreditCard, FileText } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { BILLING_MODE_LABELS, PAYMENT_METHOD_LABELS, STATUS_COLORS, STATUS_LABELS, formatBytes, formatMoney, type BillingMode, type SubscriptionStatus } from '@/lib/plans';
import { cn } from '@/lib/utils';

interface Summary {
  hasPlan: boolean;
  planName: string | null;
  status: string | null;
  billingMode: string | null;
  interval: string | null;
  price: number;
  currency: string;
  startedAt: string | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  warning: string | null;
  users: number;
  maxUsers: number | null;
  storageBytes: number;
  maxStorageBytes: number | null;
  payments: { id: string; amount: number; currency: string; paidAt: string; method: string; receiptUrl: string | null }[];
}

const fmt = (d: string | null) => (d ? format(new Date(d), "d 'de' MMMM yyyy", { locale: es }) : '—');

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium">{children}</p>
    </div>
  );
}

/** "Tu plan" en Configuracion: que plan tiene la agencia, cuanto paga, proximo pago y recibos. */
export function PlanSummaryCard() {
  const [data, setData] = useState<Summary | null>(null);

  useEffect(() => {
    fetch('/api/billing/summary', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then(setData)
      .catch(() => {});
  }, []);

  if (!data) return null;
  const free = !data.hasPlan || data.billingMode === 'NONE';
  const status = data.status as SubscriptionStatus | null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
          <CreditCard className="h-5 w-5 text-primary" />
          Tu plan de TravelFlow
          {status ? (
            <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_COLORS[status])}>{STATUS_LABELS[status] ?? status}</span>
          ) : (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">Todo incluido</span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.warning && (
          <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {data.warning}
          </p>
        )}

        <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Item label="Plan">{data.planName ?? 'Fundador (todo incluido)'}</Item>
          <Item label="Pagas">
            {free ? 'Sin costo' : `${formatMoney(data.price, data.currency)} / ${data.interval === 'YEARLY' ? 'año' : 'mes'}`}
          </Item>
          <Item label="Forma de pago">{free ? '—' : (BILLING_MODE_LABELS[data.billingMode as BillingMode]?.split(' (')[0] ?? '—')}</Item>
          {data.status === 'TRIAL' ? (
            <Item label="Prueba hasta">{fmt(data.trialEndsAt)}</Item>
          ) : (
            <Item label="Próximo pago">{free ? '—' : fmt(data.currentPeriodEnd)}</Item>
          )}
          <Item label="Con TravelFlow desde">{fmt(data.startedAt)}</Item>
          <Item label="Usuarios">
            {data.users}
            {data.maxUsers != null ? ` de ${data.maxUsers}` : ' (sin límite)'}
          </Item>
          <Item label="Espacio usado">
            {formatBytes(data.storageBytes)}
            {data.maxStorageBytes != null ? ` de ${formatBytes(data.maxStorageBytes)}` : ''}
          </Item>
        </div>

        {data.payments.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Últimos pagos</p>
            <ul className="divide-y rounded-lg border text-sm">
              {data.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    {fmt(p.paidAt)} · {PAYMENT_METHOD_LABELS[p.method as keyof typeof PAYMENT_METHOD_LABELS] ?? p.method}
                  </span>
                  <span className="flex items-center gap-3">
                    <b className="tabular-nums">{formatMoney(p.amount, p.currency)}</b>
                    <Link href={`/cuenta/recibo/${p.id}`} target="_blank" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                      <FileText className="h-3.5 w-3.5" /> Recibo
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <Button asChild variant="outline" size="sm">
          <Link href="/cuenta">
            Ver mi plan, pagos y recibos <ArrowRight className="ml-1.5 h-4 w-4" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
