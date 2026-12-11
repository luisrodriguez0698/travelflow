'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CreditCard,
  ExternalLink,
  Hotel,
  Loader2,
  MapPin,
  MessageCircle,
  ShoppingCart,
  Truck,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { whatsappUrl } from '@/lib/message-templates';
import { InfoHint } from '@/components/info-hint';

// Vistazo rapido de una venta en un panel lateral: se ve lo importante y se
// actua sin salir de la pantalla donde se estaba (Deudas, calendario...).
// Se abre desde cualquier lugar con openSalePeek(id).

const OPEN_EVENT = 'tf:open-sale-peek';

export function openSalePeek(saleId: string) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: saleId }));
}

interface PeekData {
  id: string;
  folio: string;
  status: string;
  saleDate: string;
  departureDate: string | null;
  returnDate: string | null;
  reservationNumber: string | null;
  adults: number;
  children: number;
  client: { id: string; name: string; phone: string | null } | null;
  destination: string | null;
  hotel: string | null;
  agent: string | null;
  leadId: string | null;
  total: number;
  paid: number;
  balance: number;
  nextPayment: { dueDate: string; amount: number } | null;
  overdue: number;
  suppliers: { supplierId: string; name: string; debt: number; paid: number; pending: number }[];
  can: { openSale: boolean; clientPayments: boolean; supplierPayments: boolean; suppliers: boolean; clients: boolean; leads: boolean };
}

const money = (n: number) => `$${Math.round(n).toLocaleString('es-MX')}`;
const date = (d: string) => new Date(d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const STATUS: Record<string, { label: string; cls: string }> = {
  ACTIVE: { label: 'Activa', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  COMPLETED: { label: 'Pagada', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  CANCELLED: { label: 'Cancelada', cls: 'bg-red-500/15 text-red-700 dark:text-red-300' },
};

export function SalePeekHost() {
  const [saleId, setSaleId] = useState<string | null>(null);
  const [data, setData] = useState<PeekData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id === 'string' && id) setSaleId(id);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  // Al cambiar de pagina (p. ej. "Abrir venta completa") se cierra
  useEffect(() => {
    setSaleId(null);
  }, [pathname]);

  const load = useCallback(async (id: string) => {
    setData(null);
    setError(null);
    try {
      const res = await fetch(`/api/sales/${id}/peek`, { cache: 'no-store' });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || 'No se pudo cargar la venta');
      setData(body as PeekData);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar la venta');
    }
  }, []);

  useEffect(() => {
    if (saleId) load(saleId);
  }, [saleId, load]);

  const close = () => setSaleId(null);
  const status = data ? STATUS[data.status] ?? { label: data.status, cls: 'bg-muted text-foreground' } : null;
  const pct = data && data.total > 0 ? Math.min(100, Math.round((data.paid / data.total) * 100)) : 0;
  const wa = data?.client?.phone ? whatsappUrl(data.client.phone, `Hola ${data.client.name.split(/\s+/)[0]}, `) : null;
  const supplierPending = data?.suppliers.reduce((s, x) => s + x.pending, 0) ?? 0;

  return (
    <Sheet open={!!saleId} onOpenChange={(o) => !o && close()}>
      <SheetContent
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
        // Un link interno (venta completa, pagar, cliente...) cierra el panel aunque sea la misma pagina
        onClickCapture={(e) => {
          const a = (e.target as Element).closest('a[href^="/"]');
          if (a) close();
        }}
      >
        {!data ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <SheetHeader className="sr-only">
              <SheetTitle>Venta</SheetTitle>
              <SheetDescription>{error ? 'Error' : 'Cargando'}</SheetDescription>
            </SheetHeader>
            {error ? (
              <>
                <AlertTriangle className="h-6 w-6 text-amber-500" />
                <p className="text-sm text-muted-foreground">{error}</p>
                <Button size="sm" variant="outline" onClick={() => saleId && load(saleId)}>
                  Reintentar
                </Button>
              </>
            ) : (
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            )}
          </div>
        ) : (
          <>
            {/* Encabezado */}
            <div className="border-b bg-gradient-to-br from-blue-500/10 via-transparent to-transparent p-5 pr-12">
              <SheetHeader className="space-y-1 text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-500/15 text-blue-600">
                    <ShoppingCart className="h-4 w-4" />
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">Venta {data.folio}</span>
                  {status && <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', status.cls)}>{status.label}</span>}
                </div>
                <SheetTitle className="text-xl">{data.client?.name ?? 'Sin cliente'}</SheetTitle>
                <SheetDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {data.destination && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> {data.destination}
                    </span>
                  )}
                  {data.agent && <span>Agente: {data.agent}</span>}
                </SheetDescription>
              </SheetHeader>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {/* Viaje */}
              <section className="grid grid-cols-2 gap-3 text-sm">
                <Info icon={CalendarDays} label="Viaje">
                  {data.departureDate ? `${date(data.departureDate)}${data.returnDate ? ` – ${date(data.returnDate)}` : ''}` : 'Sin fecha'}
                </Info>
                <Info icon={Users} label="Pasajeros">
                  {data.adults} adulto{data.adults === 1 ? '' : 's'}
                  {data.children > 0 && ` · ${data.children} menor${data.children === 1 ? '' : 'es'}`}
                </Info>
                {data.hotel && (
                  <Info icon={Hotel} label="Hotel">
                    {data.hotel}
                  </Info>
                )}
                {data.reservationNumber && (
                  <Info icon={CreditCard} label="Reservación">
                    {data.reservationNumber}
                  </Info>
                )}
              </section>

              {/* Cobro al cliente */}
              <section className="rounded-xl border p-4">
                <div className="flex items-baseline justify-between">
                  <p className="flex items-center gap-1.5 text-sm font-semibold">
                    Cobro al cliente
                    <InfoHint title="Cobro al cliente">
                      <p>Lo que el cliente ya te pagó de esta venta y lo que falta (<b>saldo</b>).</p>
                    </InfoHint>
                  </p>
                  <p className="text-xs text-muted-foreground">Total {money(data.total)}</p>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                  <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-emerald-500' : 'bg-blue-500')} style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-2 flex justify-between text-sm">
                  <span className="text-emerald-600 dark:text-emerald-400">Pagado {money(data.paid)}</span>
                  <span className={cn('font-semibold', data.balance > 0 ? 'text-foreground' : 'text-emerald-600 dark:text-emerald-400')}>
                    {data.balance > 0 ? `Saldo ${money(data.balance)}` : 'Liquidada ✓'}
                  </span>
                </div>
                {data.nextPayment && data.balance > 0 && (
                  <p className={cn('mt-2 text-xs', data.overdue > 0 ? 'font-medium text-red-600 dark:text-red-400' : 'text-muted-foreground')}>
                    {data.overdue > 0
                      ? `${data.overdue} pago${data.overdue === 1 ? '' : 's'} vencido${data.overdue === 1 ? '' : 's'} · siguiente ${money(data.nextPayment.amount)} (${date(data.nextPayment.dueDate)})`
                      : `Siguiente pago: ${money(data.nextPayment.amount)} el ${date(data.nextPayment.dueDate)}`}
                  </p>
                )}
                {data.can.clientPayments && data.can.openSale && data.balance > 0 && (
                  <Link href={`/sales/${data.id}#abonar`} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                    Registrar abono <ArrowRight className="h-3 w-3" />
                  </Link>
                )}
              </section>

              {/* Proveedores */}
              {data.suppliers.length > 0 && (
                <section className="rounded-xl border p-4">
                  <div className="flex items-baseline justify-between">
                    <p className="flex items-center gap-1.5 text-sm font-semibold">
                      <Truck className="h-4 w-4 text-orange-500" /> Proveedores
                      <InfoHint title="Proveedores de esta venta">
                        <p>Lo que <b>tú</b> le debes a cada proveedor por esta venta. Con <b>Pagar</b> vas directo a registrar el pago.</p>
                      </InfoHint>
                    </p>
                    <p className="text-xs text-muted-foreground">{supplierPending > 0 ? `Por pagar ${money(supplierPending)}` : 'Todo pagado ✓'}</p>
                  </div>
                  <ul className="mt-3 space-y-2">
                    {data.suppliers.map((s) => (
                      <li key={s.supplierId} className="flex items-center gap-3 rounded-lg bg-muted/40 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{s.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {money(s.paid)} de {money(s.debt)}
                          </p>
                        </div>
                        {s.pending > 0 ? (
                          data.can.supplierPayments ? (
                            <Button asChild size="sm" variant="gradient" className="h-8 shrink-0">
                              <Link href={`/suppliers/debts?proveedor=${s.supplierId}&pagar=${data.id}`}>
                                <CreditCard className="mr-1 h-3.5 w-3.5" /> Pagar {money(s.pending)}
                              </Link>
                            </Button>
                          ) : (
                            <Badge variant="outline" className="shrink-0 text-red-600">
                              Debe {money(s.pending)}
                            </Badge>
                          )
                        ) : (
                          <Badge variant="outline" className="shrink-0 text-emerald-600">
                            Pagado
                          </Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Relacionado */}
              <section>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Relacionado</p>
                <div className="flex flex-wrap gap-2">
                  {data.client && data.can.clients && (
                    <RelatedChip href={`/clients/${data.client.id}`} icon={User}>
                      Cliente
                    </RelatedChip>
                  )}
                  {data.leadId && data.can.leads && (
                    <RelatedChip href={`/leads?id=${data.leadId}`} icon={UserPlus}>
                      Prospecto
                    </RelatedChip>
                  )}
                  {wa && (
                    <a
                      href={wa}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium hover:bg-emerald-500/10 hover:text-emerald-700"
                    >
                      <MessageCircle className="h-3.5 w-3.5 text-emerald-600" /> WhatsApp
                    </a>
                  )}
                </div>
              </section>
            </div>

            {data.can.openSale && (
              <div className="border-t p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                <Button asChild variant="outline" className="w-full">
                  <Link href={`/sales/${data.id}`}>
                    <ExternalLink className="mr-2 h-4 w-4" /> Abrir venta completa
                  </Link>
                </Button>
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Info({ icon: Icon, label, children }: { icon: typeof User; label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" /> {label}
      </p>
      <p className="mt-0.5 truncate font-medium">{children}</p>
    </div>
  );
}

function RelatedChip({ href, icon: Icon, children }: { href: string; icon: typeof User; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium hover:bg-muted">
      <Icon className="h-3.5 w-3.5" /> {children}
    </Link>
  );
}
