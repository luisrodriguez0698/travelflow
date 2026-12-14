'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, CalendarClock, Eye, EyeOff, FileText, HandHeart, Plane, UserRound } from 'lucide-react';
import { cn } from '@/lib/utils';

// Ficha del cliente dentro del chat: con quien hablas, cuanto te ha comprado,
// cuanto debe, cuando paga y si ya abrio su cotizacion. Sin cambiar de pantalla.

interface CardData {
  client: { id: string; fullName: string; email: string | null; since: string; birthday: { date: string; inDays: number } | null } | null;
  can?: { sales: boolean; quotes: boolean; client: boolean };
  totals?: { trips: number; spent: number; balance: number; overdue: boolean };
  nextPayment?: { amount: number; dueDate: string; saleId: string; destination: string | null } | null;
  trips?: { id: string; destination: string | null; departureDate: string | null; returnDate: string | null; total: number; balance: number; overdue: boolean }[];
  quotes?: { id: string; destination: string | null; total: number; views: number; lastViewedAt: string | null; acceptedAt: string | null; expired: boolean }[];
}

/** Lo dispara el chat al crear/ligar el cliente (cotizar o vender): la ficha se recarga. */
export const CLIENT_LINKED_EVENT = 'tf-inbox-client-linked';

const money = (n: number) => `$${n.toLocaleString('es-MX', { maximumFractionDigits: 0 })}`;
const day = (d: string) => format(new Date(d), 'd MMM', { locale: es });
const ago = (d: string) => formatDistanceToNowStrict(new Date(d), { locale: es, addSuffix: true });

export function ClientCard({ conversationId }: { conversationId: string }) {
  const [data, setData] = useState<CardData | null>(null);

  const load = useCallback(() => {
    fetch(`/api/inbox/conversations/${conversationId}/client-card`)
      .then((r) => (r.ok ? r.json() : { client: null }))
      .then(setData)
      .catch(() => setData({ client: null }));
  }, [conversationId]);

  useEffect(() => {
    setData(null);
    load();
    const onLinked = (e: Event) => (e as CustomEvent<string>).detail === conversationId && load();
    // Al volver a la pestaña (p. ej. despues de registrar un abono) se actualiza
    const onVisible = () => document.visibilityState === 'visible' && load();
    window.addEventListener(CLIENT_LINKED_EVENT, onLinked);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(CLIENT_LINKED_EVENT, onLinked);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [conversationId, load]);

  if (!data) {
    return (
      <div className="space-y-2 rounded-2xl border bg-card p-3 shadow-sm">
        <div className="h-4 w-24 animate-pulse rounded bg-muted" />
        <div className="grid grid-cols-3 gap-1.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-11 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      </div>
    );
  }

  if (!data.client) {
    return (
      <div className="rounded-2xl border border-dashed bg-card/60 p-3 text-center">
        <UserRound className="mx-auto h-5 w-5 text-muted-foreground/60" />
        <p className="mt-1 text-xs font-medium">Aún no es cliente</p>
        <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">Al cotizarle o venderle aquí verás sus viajes, saldo y pagos.</p>
      </div>
    );
  }

  const { client, totals, nextPayment, trips = [], quotes = [], can } = data;
  const bday = client.birthday;
  const nextDue = nextPayment ? new Date(nextPayment.dueDate).getTime() : null;
  const late = nextDue != null && nextDue < Date.now();

  return (
    <div className="space-y-3 rounded-2xl border bg-card p-3 shadow-sm">
      {/* Encabezado */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Cliente</p>
          {can?.client ? (
            <Link href={`/clients/${client.id}`} className="block truncate text-sm font-semibold hover:text-primary hover:underline">
              {client.fullName}
            </Link>
          ) : (
            <p className="truncate text-sm font-semibold">{client.fullName}</p>
          )}
          <p className="text-[11px] text-muted-foreground">Desde {format(new Date(client.since), 'MMM yyyy', { locale: es })}</p>
        </div>
        {bday && bday.inDays <= 30 && (
          <span
            title={format(new Date(bday.date), "d 'de' MMMM", { locale: es })}
            className="shrink-0 rounded-full bg-pink-500/10 px-2 py-0.5 text-[11px] font-medium text-pink-600 dark:text-pink-300"
          >
            🎂 {bday.inDays === 0 ? '¡Hoy!' : bday.inDays === 1 ? 'Mañana' : `En ${bday.inDays} días`}
          </span>
        )}
      </div>

      {/* Numeros */}
      {can?.sales && totals && (
        <div className="grid grid-cols-3 gap-1.5 text-center">
          <Stat label={totals.trips === 1 ? 'Viaje' : 'Viajes'} value={String(totals.trips)} />
          <Stat label="Compró" value={money(totals.spent)} />
          <Stat label="Debe" value={money(totals.balance)} tone={totals.balance <= 0 ? 'good' : totals.overdue ? 'bad' : 'warn'} />
        </div>
      )}

      {/* Proximo pago */}
      {nextPayment && (
        <Link
          href={`/sales/${nextPayment.saleId}#cobros`}
          className={cn(
            'flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs transition hover:brightness-95',
            late ? 'bg-red-500/10 text-red-700 dark:text-red-300' : 'bg-amber-500/10 text-amber-800 dark:text-amber-200'
          )}
        >
          {late ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <CalendarClock className="h-4 w-4 shrink-0" />}
          <span className="min-w-0">
            <b className="tabular-nums">{money(nextPayment.amount)}</b> {late ? 'vencido' : 'vence'} el {day(nextPayment.dueDate)}
            {nextPayment.destination && <span className="block truncate opacity-80">{nextPayment.destination}</span>}
          </span>
        </Link>
      )}

      {/* Viajes */}
      {trips.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Viajes</p>
          {trips.map((t) => (
            <Link key={t.id} href={`/sales/${t.id}`} className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs transition hover:bg-muted/60">
              <Plane className="h-3.5 w-3.5 shrink-0 text-sky-500" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{t.destination ?? 'Viaje'}</span>
                <span className="block text-[11px] text-muted-foreground">
                  {t.departureDate ? `${day(t.departureDate)}${t.returnDate ? ` – ${day(t.returnDate)}` : ''}` : 'Sin fecha'}
                </span>
              </span>
              <span className={cn('shrink-0 text-[11px] font-semibold tabular-nums', t.balance <= 0 ? 'text-emerald-600' : t.overdue ? 'text-red-600' : 'text-muted-foreground')}>
                {t.balance <= 0 ? 'Pagado' : money(t.balance)}
              </span>
            </Link>
          ))}
        </div>
      )}

      {/* Cotizaciones: si ya la abrio */}
      {quotes.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Cotizaciones</p>
          {quotes.map((q) => (
            <Link key={q.id} href={`/quotations/${q.id}`} className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs transition hover:bg-muted/60">
              <FileText className="h-3.5 w-3.5 shrink-0 text-violet-500" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {q.destination ?? 'Cotización'} · {money(q.total)}
                </span>
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  {q.acceptedAt ? (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-600">
                      <HandHeart className="h-3 w-3" /> Quiere apartar
                    </span>
                  ) : q.views > 0 ? (
                    <>
                      <Eye className="h-3 w-3" /> La abrió {q.views === 1 ? '1 vez' : `${q.views} veces`}
                      {q.lastViewedAt && ` · ${ago(q.lastViewedAt)}`}
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3 w-3" /> No la ha abierto
                    </>
                  )}
                  {q.expired && !q.acceptedAt && <span className="text-amber-600">· vencida</span>}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <div className="rounded-lg bg-muted/50 px-1 py-1.5">
      <p
        className={cn(
          'truncate text-sm font-bold tabular-nums',
          tone === 'good' && 'text-emerald-600',
          tone === 'warn' && 'text-amber-600',
          tone === 'bad' && 'text-red-600'
        )}
      >
        {value}
      </p>
      <p className="text-[10px] text-muted-foreground">{label}</p>
    </div>
  );
}
