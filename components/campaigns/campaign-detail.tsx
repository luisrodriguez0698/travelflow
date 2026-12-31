'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, Ban, Loader2, MessageCircle, Pause, Play, TrendingUp, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/page-header';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { SALES_WINDOW_DAYS, type CampaignStats, type CampaignStatus, type TemplateShape } from '@/lib/campaigns-shared';
import { StatusPill, fmt, money, pct, when } from './campaigns-board';

interface Detail {
  campaign: {
    id: string;
    name: string;
    status: CampaignStatus;
    pauseReason: string | null;
    scheduledAt: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    createdAt: string;
    createdBy: string | null;
    connection: string;
    template: { name: string; category: string; shape: TemplateShape | null } | null;
    headerImage: string | null;
    preview: string;
    stats: CampaignStats & { optedOut: number };
    costMxn: number | null;
    sales: { count: number; amount: number };
  };
  recipients: {
    id: string;
    name: string;
    phone: string;
    status: string;
    error: string | null;
    sentAt: string | null;
    repliedAt: string | null;
    optedOut: boolean;
    sold: boolean;
    clientId: string | null;
    leadId: string | null;
    chatId: string | null;
  }[];
  total: number;
  page: number;
  canEdit: boolean;
}

type Filter = 'all' | 'replied' | 'sold' | 'read' | 'failed' | 'pending' | 'optedOut';
const R_STATUS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'En fila', cls: 'text-muted-foreground' },
  SENDING: { label: 'Enviando', cls: 'text-violet-600' },
  SENT: { label: 'Enviado', cls: 'text-muted-foreground' },
  DELIVERED: { label: 'Entregado', cls: 'text-sky-600' },
  READ: { label: 'Leído', cls: 'text-emerald-600' },
  FAILED: { label: 'Falló', cls: 'text-red-600' },
};

export function CampaignDetail({ id }: { id: string }) {
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/campaigns/${encodeURIComponent(id)}?f=${filter}&page=${page}`);
    const d = await res.json().catch(() => ({}));
    if (res.ok) setData(d);
    else setError(d.error ?? 'No se pudo abrir la campaña');
  }, [id, filter, page]);
  useEffect(() => {
    void load();
  }, [load]);
  useRealtimeEvent<{ entity: string }>('data-changed', (e) => {
    if (e.entity === 'campaigns') void load();
  });

  const act = async (action: 'pause' | 'resume' | 'cancel') => {
    if (action === 'cancel' && !confirm('¿Cancelar la campaña? A quien todavía no le llega ya no se le enviará.')) return;
    setBusy(action);
    // Optimista: el boton responde al instante
    setData((d) => d && { ...d, campaign: { ...d.campaign, status: action === 'pause' ? 'PAUSED' : action === 'resume' ? 'SENDING' : 'CANCELLED', pauseReason: action === 'pause' ? 'La pausaste tú.' : null } });
    try {
      const res = await fetch(`/api/campaigns/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? 'No se pudo');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      void load();
    }
  };

  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader title="Campaña" />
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

  const c = data.campaign;
  const s = c.stats;
  const progress = pct(s.sent + s.failed, s.total);
  const live = c.status === 'SENDING' || c.status === 'SCHEDULED' || c.status === 'PAUSED';
  const steps = [
    { label: 'Personas', value: s.total, of: s.total, color: 'bg-slate-400' },
    { label: 'Enviados', value: s.sent, of: s.total, color: 'bg-violet-400' },
    { label: 'Entregados', value: s.delivered, of: s.total, color: 'bg-violet-500' },
    { label: 'Leídos', value: s.read, of: s.total, color: 'bg-violet-600' },
    { label: 'Respondieron', value: s.replied, of: s.total, color: 'bg-emerald-500' },
  ];
  const filters: { key: Filter; label: string; n?: number }[] = [
    { key: 'all', label: 'Todos', n: s.total },
    { key: 'replied', label: 'Respondieron', n: s.replied },
    { key: 'sold', label: 'Compraron', n: c.sales.count },
    { key: 'read', label: 'Leyeron', n: s.read },
    { key: 'failed', label: 'Fallidos', n: s.failed },
    { key: 'pending', label: 'En fila', n: s.pending },
    { key: 'optedOut', label: 'Bajas', n: s.optedOut },
  ];
  const pages = Math.max(1, Math.ceil(data.total / 50));

  return (
    <div className="space-y-4">
      <PageHeader
        title={c.name}
        badge={<StatusPill status={c.status} />}
        description={`${c.connection} · ${c.template?.name ?? 'plantilla'}${c.createdBy ? ` · por ${c.createdBy}` : ''}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" asChild>
              <Link href="/campanas">
                <ArrowLeft className="mr-1.5 h-4 w-4" /> Campañas
              </Link>
            </Button>
            {data.canEdit && (c.status === 'SENDING' || c.status === 'SCHEDULED') && (
              <Button variant="outline" onClick={() => act('pause')} disabled={!!busy}>
                <Pause className="mr-1.5 h-4 w-4" /> Pausar
              </Button>
            )}
            {data.canEdit && c.status === 'PAUSED' && (
              <Button onClick={() => act('resume')} disabled={!!busy}>
                <Play className="mr-1.5 h-4 w-4" /> Reanudar
              </Button>
            )}
            {data.canEdit && live && (
              <Button variant="ghost" className="text-red-600 hover:text-red-700" onClick={() => act('cancel')} disabled={!!busy}>
                <XCircle className="mr-1.5 h-4 w-4" /> Cancelar
              </Button>
            )}
          </div>
        }
      />

      {c.status === 'PAUSED' && c.pauseReason && (
        <div className="flex gap-2 rounded-2xl border border-amber-300/60 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {c.pauseReason}
        </div>
      )}
      {c.status === 'SCHEDULED' && c.scheduledAt && (
        <div className="rounded-2xl border bg-sky-500/10 p-3 text-sm text-sky-800 dark:text-sky-300">Sale el {when(c.scheduledAt)}. Puedes pausarla o cancelarla antes.</div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <div className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
            {live && (
              <div className="mb-4">
                <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                  <span>{c.status === 'SENDING' ? 'Enviando en tandas…' : 'Avance'}</span>
                  <span className="tabular-nums">
                    {fmt(s.sent + s.failed)} de {fmt(s.total)} · {progress}%
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className={cn('h-full rounded-full bg-violet-500 transition-all duration-700', c.status === 'SENDING' && 'animate-pulse')} style={{ width: `${progress}%` }} />
                </div>
              </div>
            )}
            <div className="space-y-2.5">
              {steps.map((st) => (
                <div key={st.label} className="grid grid-cols-[96px_1fr_88px] items-center gap-3 text-sm">
                  <span className="text-muted-foreground">{st.label}</span>
                  <div className="h-6 overflow-hidden rounded-md bg-muted/60">
                    <div className={cn('h-full rounded-md transition-all duration-700', st.color)} style={{ width: `${pct(st.value, st.of)}%` }} />
                  </div>
                  <span className="text-right tabular-nums">
                    <b>{fmt(st.value)}</b> <span className="text-xs text-muted-foreground">{pct(st.value, st.of)}%</span>
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {s.failed > 0 && <span className="text-red-600">{fmt(s.failed)} fallaron</span>}
              {s.optedOut > 0 && <span>{fmt(s.optedOut)} pidieron baja</span>}
              {c.costMxn != null && <span>Costo aprox. en Meta: ${fmt(c.costMxn)} MXN</span>}
              {c.finishedAt && <span>Terminó el {when(c.finishedAt)}</span>}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border bg-card p-4 shadow-sm">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <TrendingUp className="h-3.5 w-3.5 text-emerald-600" /> Ventas de la campaña
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{fmt(c.sales.count)}</p>
              <p className="text-[11px] text-muted-foreground">De quienes la recibieron, en los {SALES_WINDOW_DAYS} días siguientes</p>
            </div>
            <div className="rounded-2xl border bg-card p-4 shadow-sm">
              <p className="text-xs text-muted-foreground">Vendido</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{money(c.sales.amount)}</p>
              <p className="text-[11px] text-muted-foreground">Total de esas ventas</p>
            </div>
            <div className="rounded-2xl border bg-card p-4 shadow-sm">
              <p className="text-xs text-muted-foreground">Retorno</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{c.costMxn ? `${fmt(Math.round(c.sales.amount / c.costMxn))}x` : '—'}</p>
              <p className="text-[11px] text-muted-foreground">{c.costMxn ? `Vendido vs. ≈ ${money(c.costMxn)} que cobra Meta` : 'Sin costo de promoción registrado'}</p>
            </div>
          </div>

          <div className="rounded-2xl border bg-card shadow-sm">
            <div className="flex gap-1 overflow-x-auto border-b p-2">
              {filters.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => {
                    setFilter(f.key);
                    setPage(1);
                  }}
                  className={cn('shrink-0 rounded-full px-3 py-1 text-xs transition', filter === f.key ? 'bg-violet-500/15 font-medium text-violet-700 dark:text-violet-300' : 'hover:bg-muted')}
                >
                  {f.label} {f.n != null && <span className="tabular-nums text-muted-foreground">{fmt(f.n)}</span>}
                </button>
              ))}
            </div>
            {data.recipients.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">Nadie por aquí todavía.</p>
            ) : (
              <ul className="divide-y">
                {data.recipients.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {r.clientId ? (
                          <Link href={`/clients/${r.clientId}`} className="hover:underline">
                            {r.name}
                          </Link>
                        ) : (
                          r.name
                        )}
                        {r.leadId && !r.clientId && <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">prospecto</span>}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        +{r.phone}
                        {r.error && <span className="text-red-600"> · {r.error}</span>}
                      </p>
                    </div>
                    {r.optedOut && (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Ban className="h-3.5 w-3.5" /> Baja
                      </span>
                    )}
                    {r.sold && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Compró</span>}
                    {r.repliedAt && !r.optedOut && !r.sold && <span className="text-xs font-medium text-emerald-600">Respondió</span>}
                    <span className={cn('w-20 text-right text-xs', R_STATUS[r.status]?.cls)}>{R_STATUS[r.status]?.label ?? r.status}</span>
                    {r.chatId ? (
                      <Button variant="ghost" size="icon" className="h-8 w-8" asChild title="Abrir chat">
                        <Link href={`/bandeja?c=${r.chatId}`}>
                          <MessageCircle className="h-4 w-4" />
                        </Link>
                      </Button>
                    ) : (
                      <span className="w-8" />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {pages > 1 && (
              <div className="flex items-center justify-between border-t p-2 text-xs text-muted-foreground">
                <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Anterior
                </Button>
                <span>
                  Página {page} de {pages}
                </span>
                <Button variant="ghost" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                  Siguiente
                </Button>
              </div>
            )}
          </div>
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-2xl border bg-[#e5ddd5] p-4 dark:bg-[#0b141a]">
            <div className="max-w-[280px] rounded-xl rounded-tl-none bg-white p-2 text-sm shadow-sm dark:bg-[#202c33]">
              {c.headerImage && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.headerImage} alt="" className="mb-2 aspect-video w-full rounded-lg object-cover" />
              )}
              {c.template?.shape?.header.text && <p className="mb-1 font-semibold">{c.template.shape.header.text}</p>}
              <p className="whitespace-pre-wrap break-words">{c.preview}</p>
              {c.template?.shape?.footer && <p className="mt-1 text-[11px] text-muted-foreground">{c.template.shape.footer}</p>}
              {c.template?.shape?.buttons.map((b, i) => (
                <div key={i} className="mt-1 border-t pt-1 text-center text-sm text-sky-600">
                  {b.text}
                </div>
              ))}
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Las respuestas llegan a tu Bandeja como cualquier chat.</p>
        </aside>
      </div>
    </div>
  );
}
