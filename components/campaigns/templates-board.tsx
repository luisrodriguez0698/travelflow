'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Clock, Loader2, Plus, RefreshCw, Sparkles, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/page-header';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { usePlan } from '@/hooks/use-plan';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import type { TemplateShape } from '@/lib/campaigns-shared';
import { CampaignsLocked, when } from './campaigns-board';

interface Row {
  id: string;
  connectionId: string;
  connection: string;
  name: string;
  language: string;
  category: string;
  status: string;
  rejectedReason: string | null;
  fromNiix: boolean;
  shape: TemplateShape;
  syncedAt: string;
}

const CATEGORY: Record<string, string> = { MARKETING: 'Promoción', UTILITY: 'Aviso', AUTHENTICATION: 'Código' };
const STATUS: Record<string, { label: string; cls: string }> = {
  APPROVED: { label: 'Aprobada', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' },
  PENDING: { label: 'En revisión', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400' },
  IN_APPEAL: { label: 'En apelación', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400' },
  REJECTED: { label: 'Rechazada', cls: 'bg-red-500/15 text-red-700 dark:text-red-400' },
  PAUSED: { label: 'Pausada por Meta', cls: 'bg-red-500/15 text-red-700 dark:text-red-400' },
  DISABLED: { label: 'Desactivada', cls: 'bg-muted text-muted-foreground' },
};
type Filter = 'all' | 'APPROVED' | 'PENDING' | 'REJECTED';

export function TemplatesBoard() {
  const { lockedBy } = usePlan();
  const [data, setData] = useState<{ connections: { id: string; label: string }[]; templates: Row[]; canCreate: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/campaigns/templates');
    const d = await res.json().catch(() => ({}));
    if (res.ok) setData(d);
    else setError(d.error ?? 'No se pudieron cargar las plantillas');
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // En vivo: Meta aprobo o rechazo una plantilla
  useRealtimeEvent<{ entity: string }>('data-changed', (e) => {
    if (e.entity === 'campaigns') void load();
  });

  const syncAll = async () => {
    if (!data) return;
    setSyncing(true);
    try {
      let total = 0;
      for (const c of data.connections) {
        const res = await fetch('/api/campaigns/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sync', connectionId: c.id }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error ?? 'No se pudieron traer las plantillas');
        total += d.count ?? 0;
      }
      toast.success(`${total} plantilla${total === 1 ? '' : 's'} al día con Meta`);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  const rows = useMemo(() => {
    const all = data?.templates ?? [];
    if (filter === 'all') return all;
    if (filter === 'PENDING') return all.filter((t) => t.status === 'PENDING' || t.status === 'IN_APPEAL');
    if (filter === 'REJECTED') return all.filter((t) => ['REJECTED', 'PAUSED', 'DISABLED'].includes(t.status));
    return all.filter((t) => t.status === filter);
  }, [data, filter]);

  if (lockedBy('campanas') !== undefined) return <CampaignsLocked />;
  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader title="Plantillas de WhatsApp" />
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
  const count = (f: Filter) =>
    f === 'all'
      ? data.templates.length
      : f === 'PENDING'
        ? data.templates.filter((t) => t.status === 'PENDING' || t.status === 'IN_APPEAL').length
        : f === 'REJECTED'
          ? data.templates.filter((t) => ['REJECTED', 'PAUSED', 'DISABLED'].includes(t.status)).length
          : data.templates.filter((t) => t.status === f).length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Plantillas de WhatsApp"
        description="Los mensajes aprobados por Meta que usan tus campañas"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" asChild>
              <Link href="/campanas">
                <ArrowLeft className="mr-1.5 h-4 w-4" /> Campañas
              </Link>
            </Button>
            <Button variant="outline" onClick={syncAll} disabled={syncing || data.connections.length === 0}>
              <RefreshCw className={cn('mr-1.5 h-4 w-4', syncing && 'animate-spin')} /> Sincronizar
            </Button>
            {data.canCreate && (
              <Button asChild>
                <Link href="/campanas/plantillas/nueva">
                  <Plus className="mr-1.5 h-4 w-4" /> Nueva plantilla
                </Link>
              </Button>
            )}
          </div>
        }
      />

      <div className="flex gap-1 overflow-x-auto">
        {(
          [
            ['all', 'Todas'],
            ['APPROVED', 'Aprobadas'],
            ['PENDING', 'En revisión'],
            ['REJECTED', 'Rechazadas'],
          ] as [Filter, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={cn('shrink-0 rounded-full px-3 py-1 text-xs transition', filter === k ? 'bg-violet-500/15 font-medium text-violet-700 dark:text-violet-300' : 'hover:bg-muted')}
          >
            {label} <span className="tabular-nums text-muted-foreground">{count(k)}</span>
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed bg-card p-10 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-violet-500/10">
            <Sparkles className="h-6 w-6 text-violet-600" />
          </div>
          <h2 className="font-semibold">{data.templates.length ? 'Nada por aquí' : 'Crea tu primera plantilla'}</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Cuéntale a Pilo qué quieres anunciar y te propone el mensaje. Meta lo revisa y te avisamos cuando esté aprobado.</p>
          {data.canCreate && (
            <Button asChild className="mt-4">
              <Link href="/campanas/plantillas/nueva">
                <Plus className="mr-1.5 h-4 w-4" /> Nueva plantilla
              </Link>
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((t) => {
            const st = STATUS[t.status] ?? { label: t.status, cls: 'bg-muted text-muted-foreground' };
            return (
              <div key={t.id} className="flex flex-col rounded-2xl border bg-card p-4 shadow-sm">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{t.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {CATEGORY[t.category] ?? t.category} · {t.connection} · {t.language}
                    </p>
                  </div>
                  <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', st.cls)}>
                    {t.status === 'PENDING' && <Clock className="h-3 w-3" />}
                    {t.status === 'REJECTED' && <XCircle className="h-3 w-3" />}
                    {st.label}
                  </span>
                </div>
                <p className="mt-2 line-clamp-4 flex-1 whitespace-pre-wrap text-sm text-muted-foreground">{t.shape.body}</p>
                {t.status === 'REJECTED' && t.rejectedReason && <p className="mt-2 rounded-lg bg-red-500/10 p-2 text-xs text-red-700 dark:text-red-400">Motivo: {t.rejectedReason}</p>}
                {t.status === 'APPROVED' && !t.shape.supported && <p className="mt-2 text-xs text-amber-600">{t.shape.unsupportedReason}</p>}
                <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>{t.fromNiix ? 'Creada en NIIX' : 'Desde Meta'} · {when(t.syncedAt)}</span>
                  {t.status === 'APPROVED' && t.shape.supported && data.canCreate && (
                    <Button size="sm" variant="outline" className="h-7 text-xs" asChild>
                      <Link href={`/campanas/nueva?plantilla=${t.id}`}>Usar</Link>
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
