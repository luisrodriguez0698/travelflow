'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, FileText, Loader2, Lock, MessageCircleReply, Minus, Plus, Send, ShoppingBag, Sparkles, TrendingUp, Zap } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/page-header';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { usePlan } from '@/hooks/use-plan';
import { cn } from '@/lib/utils';
import { CAMPAIGN_STATUS, MAX_PACKS_PER_PURCHASE, type CampaignStats, type CampaignStatus } from '@/lib/campaigns-shared';
import type { CampaignQuota } from '@/lib/campaigns';

export interface CampaignRow {
  id: string;
  name: string;
  status: CampaignStatus;
  pauseReason: string | null;
  scheduledAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  stats: CampaignStats;
  sales: { count: number; amount: number };
  automatic?: boolean;
}

const TONE: Record<string, string> = {
  slate: 'bg-muted text-muted-foreground',
  sky: 'bg-sky-500/15 text-sky-700 dark:text-sky-400',
  violet: 'bg-violet-500/15 text-violet-700 dark:text-violet-400',
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
};

export function StatusPill({ status }: { status: CampaignStatus }) {
  const s = CAMPAIGN_STATUS[status] ?? CAMPAIGN_STATUS.DRAFT;
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', TONE[s.tone])}>
      {status === 'SENDING' && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {s.label}
    </span>
  );
}

export const fmt = (n: number) => n.toLocaleString('es-MX');
export const money = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
export const when = (iso: string) => new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function QuotaCard({ quota, canBuy }: { quota: CampaignQuota; canBuy?: boolean }) {
  if (quota.limit == null) {
    return (
      <div className="rounded-2xl border bg-card p-4 shadow-sm">
        <p className="text-xs text-muted-foreground">Contactos de campañas este mes</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{fmt(quota.used)}</p>
        <p className="text-xs text-muted-foreground">Sin límite en tu plan</p>
      </div>
    );
  }
  const busy = quota.used + quota.reserved;
  const usedPct = Math.min(100, pct(quota.used, quota.limit));
  const reservedPct = Math.min(100 - usedPct, pct(quota.reserved, quota.limit));
  return (
    <div className="rounded-2xl border bg-card p-4 shadow-sm">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs text-muted-foreground">Contactos de campañas este mes</p>
        <p className="text-xs text-muted-foreground">
          Se renueva el {new Date(quota.resetsAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'long' })}
        </p>
      </div>
      <p className="mt-1 text-2xl font-semibold tabular-nums">
        {fmt(busy)} <span className="text-base font-normal text-muted-foreground">de {fmt(quota.limit)}</span>
      </p>
      <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-violet-500 transition-all" style={{ width: `${usedPct}%` }} />
        <div className="h-full bg-violet-300 transition-all dark:bg-violet-800" style={{ width: `${reservedPct}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {fmt(quota.used)} enviados{quota.reserved ? ` · ${fmt(quota.reserved)} apartados por campañas en curso` : ''} · te quedan <b className="text-foreground">{fmt(quota.remaining ?? 0)}</b>
        {quota.extra > 0 && <> · incluye +{fmt(quota.extra)} extra</>}
      </p>
      {quota.pack && <BuyPack pack={quota.pack} canBuy={!!canBuy} low={(quota.remaining ?? 0) < quota.limit * 0.2} />}
    </div>
  );
}

/** Comprar contactos extra para este mes (pago unico con tarjeta en Stripe). */
function BuyPack({ pack, canBuy, low }: { pack: NonNullable<CampaignQuota['pack']>; canBuy: boolean; low: boolean }) {
  const [open, setOpen] = useState(false);
  const [packs, setPacks] = useState(1);
  const [busy, setBusy] = useState(false);
  const money = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: pack.currency, maximumFractionDigits: 2 });

  const buy = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/campaigns/packs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ packs }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.url) throw new Error(d.error ?? 'No se pudo abrir el pago');
      window.location.href = d.url;
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <>
      <div className={cn('mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl p-2.5 text-xs', low ? 'bg-violet-500/10' : 'bg-muted/50')}>
        <span className="text-muted-foreground">
          ¿Necesitas más? <b className="text-foreground">+{fmt(pack.size)}</b> contactos por {money(pack.price)}, solo este mes.
        </span>
        {canBuy ? (
          <Button size="sm" variant={low ? 'default' : 'outline'} className="h-7 text-xs" onClick={() => setOpen(true)}>
            <ShoppingBag className="mr-1 h-3.5 w-3.5" /> Comprar
          </Button>
        ) : (
          <span className="text-muted-foreground">Pídeselo a quien administra la agencia.</span>
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Contactos extra de campañas</DialogTitle>
            <DialogDescription>Se suman a tu plan solo este mes. Pagas con tarjeta y quedan listos en segundos.</DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-center gap-3 py-2">
            <Button variant="outline" size="icon" onClick={() => setPacks((p) => Math.max(1, p - 1))} disabled={packs <= 1} aria-label="Menos">
              <Minus className="h-4 w-4" />
            </Button>
            <div className="min-w-[8rem] text-center">
              <p className="text-2xl font-semibold tabular-nums">+{fmt(packs * pack.size)}</p>
              <p className="text-xs text-muted-foreground">contactos</p>
            </div>
            <Button variant="outline" size="icon" onClick={() => setPacks((p) => Math.min(MAX_PACKS_PER_PURCHASE, p + 1))} disabled={packs >= MAX_PACKS_PER_PURCHASE} aria-label="Más">
              <Plus className="h-4 w-4" />
            </Button>
          </div>
          <p className="text-center text-sm">
            Total: <b>{money(packs * pack.price)}</b>
          </p>
          <p className="text-center text-[11px] text-muted-foreground">Esto es lo que te cobra NIIX por el permiso de envío. Meta te sigue cobrando cada mensaje a tu tarjeta.</p>
          <Button className="w-full" onClick={buy} disabled={busy}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ShoppingBag className="mr-1.5 h-4 w-4" />} Pagar con tarjeta
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function CampaignsLocked() {
  return (
    <div className="space-y-4">
      <PageHeader title="Campañas de WhatsApp" description="Promociones a tus clientes y prospectos con plantillas aprobadas por Meta" />
      <div className="mx-auto max-w-lg rounded-2xl border bg-card p-8 text-center shadow-sm">
        <Lock className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
        <h2 className="text-lg font-semibold">No viene en tu plan</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Manda tus promociones por WhatsApp a cientos de clientes a la vez, ve quién las leyó y contesta desde tu Bandeja.
        </p>
        <Button asChild className="mt-4">
          <Link href="/mejorar?modulo=campanas">
            <Sparkles className="mr-1.5 h-4 w-4" /> Mejorar mi plan
          </Link>
        </Button>
      </div>
    </div>
  );
}

export function CampaignsBoard() {
  const { lockedBy } = usePlan();
  const [data, setData] = useState<{ campaigns: CampaignRow[]; quota: CampaignQuota; canCreate: boolean; canBuy: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/campaigns');
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setData(d);
      setError(null);
    } else setError(d.error ?? 'No se pudieron cargar las campañas');
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // En vivo: cada tanda, entregado, leido o respuesta actualiza la lista
  useRealtimeEvent<{ entity: string }>('data-changed', (e) => {
    if (e.entity === 'campaigns') void load();
  });
  // De regreso de pagar el paquete extra: los contactos llegan en segundos (por el aviso de Stripe)
  const router = useRouter();
  const paid = useSearchParams().get('paquete') === 'ok';
  useEffect(() => {
    if (!paid) return;
    toast.success('¡Pago recibido! Tus contactos extra aparecen en unos segundos.');
    router.replace('/campanas', { scroll: false });
  }, [paid, router]);

  if (lockedBy('campanas') !== undefined) return <CampaignsLocked />;
  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader title="Campañas de WhatsApp" />
        <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">{error}</div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Campañas de WhatsApp"
        description="Promociones a tus clientes y prospectos con plantillas aprobadas por Meta"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/campanas/automaticas">
                <Zap className="mr-1.5 h-4 w-4" /> Automáticas
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/campanas/plantillas">
                <FileText className="mr-1.5 h-4 w-4" /> Plantillas
              </Link>
            </Button>
            {data.canCreate && (
              <Button asChild>
                <Link href="/campanas/nueva">
                  <Plus className="mr-1.5 h-4 w-4" /> Nueva campaña
                </Link>
              </Button>
            )}
          </div>
        }
      />
      <QuotaCard quota={data.quota} canBuy={data.canBuy} />

      {data.campaigns.length === 0 ? (
        <div className="rounded-2xl border border-dashed bg-card p-10 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-violet-500/10">
            <Send className="h-6 w-6 text-violet-600" />
          </div>
          <h2 className="font-semibold">Tu primera campaña</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Elige una plantilla aprobada por Meta, filtra a quién mandarla (clientes que viajaron a Cancún, prospectos en cotización, cumpleañeros del mes…) y sale sola en tandas.
          </p>
          {data.canCreate && (
            <Button asChild className="mt-4">
              <Link href="/campanas/nueva">
                <Plus className="mr-1.5 h-4 w-4" /> Crear campaña
              </Link>
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-3">
          {data.campaigns.map((c) => {
            const done = c.stats.sent + c.stats.failed;
            return (
              <Link key={c.id} href={`/campanas/${c.id}`} className="group rounded-2xl border bg-card p-4 shadow-sm transition hover:border-violet-400/60 hover:shadow-md">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="min-w-0 flex-1 truncate font-medium group-hover:text-violet-700 dark:group-hover:text-violet-400">{c.name}</h3>
                  {c.automatic && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-violet-500/10 px-2 py-0.5 text-[11px] text-violet-700 dark:text-violet-300">
                      <Zap className="h-3 w-3" /> Automática
                    </span>
                  )}
                  <StatusPill status={c.status} />
                </div>
                <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                  {c.status === 'SCHEDULED' && c.scheduledAt ? (
                    <>
                      <CalendarClock className="h-3.5 w-3.5" /> Sale el {when(c.scheduledAt)}
                    </>
                  ) : c.status === 'PAUSED' && c.pauseReason ? (
                    <span className="text-amber-700 dark:text-amber-400">{c.pauseReason}</span>
                  ) : (
                    <>Creada el {when(c.createdAt)}</>
                  )}
                </p>
                {(c.status === 'SENDING' || c.status === 'PAUSED') && (
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: `${pct(done, c.stats.total)}%` }} />
                  </div>
                )}
                <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
                  <Metric label="Personas" value={fmt(c.stats.total)} />
                  <Metric label="Entregados" value={fmt(c.stats.delivered)} sub={`${pct(c.stats.delivered, c.stats.sent)}%`} />
                  <Metric label="Leídos" value={fmt(c.stats.read)} sub={`${pct(c.stats.read, c.stats.delivered)}%`} />
                  <Metric label="Respondieron" value={fmt(c.stats.replied)} sub={`${pct(c.stats.replied, c.stats.delivered)}%`} icon={<MessageCircleReply className="h-3.5 w-3.5 text-emerald-600" />} />
                  <Metric label="Fallidos" value={fmt(c.stats.failed)} warn={c.stats.failed > 0} />
                  <Metric label="Ventas" value={fmt(c.sales.count)} sub={c.sales.amount > 0 ? money(c.sales.amount) : undefined} icon={<TrendingUp className="h-3.5 w-3.5 text-emerald-600" />} />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, sub, icon, warn }: { label: string; value: string; sub?: string; icon?: React.ReactNode; warn?: boolean }) {
  return (
    <div className="rounded-xl bg-muted/50 px-3 py-2">
      <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className={cn('font-semibold tabular-nums', warn && 'text-red-600 dark:text-red-400')}>
        {value} {sub && <span className="text-xs font-normal text-muted-foreground">{sub}</span>}
      </p>
    </div>
  );
}
