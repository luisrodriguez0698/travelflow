'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, Cake, Eye, Loader2, Lock, Mail, MapPin, Phone, Sparkles } from 'lucide-react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { ENTITY, type EntityKind } from '@/lib/entity-identity';
import { cn } from '@/lib/utils';

// Nombre o folio con "identidad" (icono y color de su tipo) y, al pasar el
// mouse, una tarjeta con lo importante. En celular es un link normal.

type Preview = Record<string, unknown> & { error?: string };

const cache = new Map<string, { at: number; promise: Promise<Preview> }>();
const TTL = 60_000;

function loadPreview(kind: EntityKind, id: string): Promise<Preview> {
  const key = `${kind}:${id}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.promise;
  const url = kind === 'sale' ? `/api/sales/${encodeURIComponent(id)}/peek` : `/api/peek/${kind}/${encodeURIComponent(id)}`;
  const promise = fetch(url, { cache: 'no-store' })
    .then(async (r) => {
      const body = (await r.json().catch(() => ({}))) as Preview;
      if (r.status === 403) return { error: 'forbidden' };
      if (!r.ok) return { error: (body.error as string) || 'error' };
      return body;
    })
    .catch(() => ({ error: 'error' }));
  cache.set(key, { at: Date.now(), promise });
  return promise;
}

const money = (n: unknown) => `$${Math.round(Number(n) || 0).toLocaleString('es-MX')}`;
const day = (d: unknown) =>
  d ? new Date(String(d)).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';

/** Insignia de tipo (icono de color). */
export function EntityIcon({ kind, className }: { kind: EntityKind; className?: string }) {
  const e = ENTITY[kind];
  return (
    <span className={cn('inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md', e.chip, className)} aria-hidden>
      <e.icon className="h-3 w-3" />
    </span>
  );
}

export function EntityLink({
  kind,
  id,
  children,
  className,
  showIcon = false,
  href,
  onClick,
  preview = true,
}: {
  kind: EntityKind;
  id: string;
  children: React.ReactNode;
  className?: string;
  /** Icono de color antes del texto */
  showIcon?: boolean;
  /** Otro destino (por defecto, el detalle) */
  href?: string;
  /** En vez de navegar (p. ej. abrir el vistazo rapido) */
  onClick?: () => void;
  preview?: boolean;
}) {
  const e = ENTITY[kind];
  const target = href ?? e.href(id);
  const inner = (
    <>
      {showIcon && <EntityIcon kind={kind} />}
      <span className="truncate">{children}</span>
    </>
  );
  const cls = cn('inline-flex max-w-full items-center gap-1.5 hover:underline underline-offset-2', className);
  const trigger = onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, 'text-left')}>
      {inner}
    </button>
  ) : (
    <Link href={target} className={cls}>
      {inner}
    </Link>
  );

  if (!preview || kind === 'lead') return trigger;
  return (
    <HoverCard openDelay={350} closeDelay={80}>
      <HoverCardTrigger asChild>{trigger}</HoverCardTrigger>
      <HoverCardContent align="start" className={cn('w-72 border-t-4 p-0', e.accent)}>
        <PreviewBody kind={kind} id={id} />
      </HoverCardContent>
    </HoverCard>
  );
}

function PreviewBody({ kind, id }: { kind: EntityKind; id: string }) {
  const [data, setData] = useState<Preview | null>(null);
  useEffect(() => {
    let alive = true;
    loadPreview(kind, id).then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [kind, id]);
  const e = ENTITY[kind];

  const header = (title: React.ReactNode, sub?: React.ReactNode) => (
    <div className="flex items-start gap-2.5 border-b p-3">
      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', e.chip)}>
        <e.icon className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{e.label}</p>
        <p className="truncate text-sm font-semibold">{title}</p>
        {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
      </div>
    </div>
  );

  if (!data) {
    return (
      <div className="flex justify-center p-5">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (data.error) {
    return (
      <p className="flex items-center gap-2 p-4 text-xs text-muted-foreground">
        <Lock className="h-3.5 w-3.5" /> {data.error === 'forbidden' ? 'No tienes acceso a este apartado.' : 'No se pudo cargar la vista previa.'}
      </p>
    );
  }

  const row = (icon: React.ReactNode, text: React.ReactNode) => (
    <p className="flex items-center gap-2 text-xs text-muted-foreground">
      {icon}
      <span className="truncate">{text}</span>
    </p>
  );

  if (kind === 'sale') {
    const client = data.client as { name?: string } | null;
    const total = Number(data.total) || 0;
    const paid = Number(data.paid) || 0;
    const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
    const suppliers = (data.suppliers as { pending: number }[] | undefined) ?? [];
    const owed = suppliers.reduce((s, x) => s + x.pending, 0);
    return (
      <>
        {header(client?.name ?? 'Sin cliente', `Folio ${String(data.folio)}`)}
        <div className="space-y-2 p-3">
          {Boolean(data.destination) && row(<MapPin className="h-3.5 w-3.5" />, String(data.destination))}
          {Boolean(data.departureDate) && row(<CalendarDays className="h-3.5 w-3.5" />, `${day(data.departureDate)}${data.returnDate ? ` – ${day(data.returnDate)}` : ''}`)}
          <div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-emerald-500' : 'bg-blue-500')} style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1 flex justify-between text-xs">
              <span className="text-muted-foreground">Total {money(total)}</span>
              <span className="font-semibold">{Number(data.balance) > 0.01 ? `Saldo ${money(data.balance)}` : 'Liquidada ✓'}</span>
            </p>
          </div>
          {owed > 0.01 && <p className="text-xs font-medium text-orange-600 dark:text-orange-400">Debes a proveedores {money(owed)}</p>}
        </div>
      </>
    );
  }

  if (kind === 'client') {
    const sales = data.sales as { count: number; total: number; balance: number; nextTrip: { date: string; destination: string | null } | null } | null;
    return (
      <>
        {header(String(data.name))}
        <div className="space-y-1.5 p-3">
          {Boolean(data.phone) && row(<Phone className="h-3.5 w-3.5" />, String(data.phone))}
          {Boolean(data.email) && row(<Mail className="h-3.5 w-3.5" />, String(data.email))}
          {Boolean(data.birthDate) && row(<Cake className="h-3.5 w-3.5" />, new Date(String(data.birthDate)).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' }))}
          {sales && (
            <div className="mt-2 grid grid-cols-2 gap-2 border-t pt-2 text-xs">
              <div>
                <p className="text-muted-foreground">Ventas</p>
                <p className="font-semibold">
                  {sales.count} · {money(sales.total)}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Por cobrar</p>
                <p className={cn('font-semibold', sales.balance > 0.01 && 'text-orange-600 dark:text-orange-400')}>{money(sales.balance)}</p>
              </div>
              {sales.nextTrip && (
                <p className="col-span-2 flex items-center gap-1.5 text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-sky-500" />
                  Próximo viaje: {sales.nextTrip.destination ?? 'viaje'} · {day(sales.nextTrip.date)}
                </p>
              )}
            </div>
          )}
        </div>
      </>
    );
  }

  if (kind === 'supplier') {
    const pending = Number(data.pending) || 0;
    return (
      <>
        {header(String(data.name), String(data.serviceType ?? '').toLowerCase())}
        <div className="space-y-1.5 p-3">
          {Boolean(data.phone) && row(<Phone className="h-3.5 w-3.5" />, String(data.phone))}
          <p className={cn('mt-1 text-sm font-semibold', pending > 0.01 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400')}>
            {pending > 0.01 ? `Le debes ${money(pending)}` : 'No le debes nada ✓'}
          </p>
          {pending > 0.01 && (
            <p className="text-xs text-muted-foreground">
              En {String(data.salesWithDebt)} venta{Number(data.salesWithDebt) === 1 ? '' : 's'}
            </p>
          )}
        </div>
      </>
    );
  }

  // Cotizacion
  const expired = data.expirationDate ? new Date(String(data.expirationDate)).getTime() < Date.now() : false;
  return (
    <>
      {header(String(data.client ?? 'Sin cliente'), `Folio ${String(data.folio)}`)}
      <div className="space-y-1.5 p-3">
        {Boolean(data.destination) && row(<MapPin className="h-3.5 w-3.5" />, String(data.destination))}
        <p className="text-sm font-semibold">{money(data.total)}</p>
        {Boolean(data.expirationDate) && (
          <p className={cn('text-xs', expired ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')}>
            {expired ? 'Venció' : 'Vigente hasta'} el {day(data.expirationDate)}
          </p>
        )}
        {Boolean(data.acceptedAt) ? (
          <p className="text-xs font-semibold text-emerald-600">¡Quiere apartar! 🎉</p>
        ) : Number(data.views) > 0 ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Eye className="h-3.5 w-3.5" /> El cliente la abrió {String(data.views)} {Number(data.views) === 1 ? 'vez' : 'veces'}
          </p>
        ) : null}
      </div>
    </>
  );
}
