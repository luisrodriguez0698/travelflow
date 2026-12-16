'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Check, ExternalLink, ImagePlus, Loader2, Plus, RefreshCw, Rocket, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { PageHeader } from '@/components/page-header';
import { usePlan } from '@/hooks/use-plan';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import {
  COOLDOWN_DAYS,
  MAX_AUDIENCE,
  PARAM_SOURCES,
  SEND_HOURS,
  defaultParams,
  estimateCostMxn,
  fillTemplate,
  inSendHours,
  type AudienceFilter,
  type AudienceSummary,
  type CampaignParam,
  type ParamSource,
  type TemplateShape,
} from '@/lib/campaigns-shared';
import type { CampaignQuota } from '@/lib/campaigns';
import { CampaignsLocked, QuotaCard, fmt } from './campaigns-board';

interface Setup {
  agency: string;
  connections: { id: string; label: string; isDefault: boolean; personal: boolean; quality: string; dailyLimit: number | null }[];
  templates: { id: string; connectionId: string; name: string; language: string; category: string; status: string; rejectedReason: string | null; shape: TemplateShape; syncedAt: string; defaults: { params?: CampaignParam[]; headerImage?: string } | null }[];
  tags: { id: string; name: string; color: string }[];
  stages: { key: string; label: string }[];
  quota: CampaignQuota;
  canBuy: boolean;
}

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const CATEGORY: Record<string, string> = { MARKETING: 'Promoción', UTILITY: 'Aviso', AUTHENTICATION: 'Código' };
const QUALITY: Record<string, { label: string; cls: string }> = {
  GREEN: { label: 'Calidad alta', cls: 'text-emerald-600' },
  YELLOW: { label: 'Calidad media', cls: 'text-amber-600' },
  RED: { label: 'Calidad baja', cls: 'text-red-600' },
};
const META_BILLING = 'https://business.facebook.com/billing_hub/payment_settings';

/** Valores de muestra para la vista previa */
function sample(p: CampaignParam | undefined, agency: string) {
  if (!p) return '…';
  return p.source === 'firstName' ? 'María' : p.source === 'fullName' ? 'María López' : p.source === 'destination' ? 'Cancún' : p.source === 'agency' ? agency : p.text || '…';
}

function Section({ n, title, children, done }: { n: number; title: string; children: React.ReactNode; done?: boolean }) {
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
      <h2 className="mb-3 flex items-center gap-2 font-semibold">
        <span className={cn('flex h-6 w-6 items-center justify-center rounded-full text-xs', done ? 'bg-emerald-500 text-white' : 'bg-violet-500/15 text-violet-700 dark:text-violet-300')}>
          {done ? <Check className="h-3.5 w-3.5" /> : n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn('rounded-full border px-3 py-1 text-xs transition', on ? 'border-violet-500 bg-violet-500/10 text-violet-700 dark:text-violet-300' : 'hover:bg-muted')}
    >
      {children}
    </button>
  );
}

export function CampaignWizard() {
  const router = useRouter();
  const { lockedBy } = usePlan();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const [name, setName] = useState('');
  const [connectionId, setConnectionId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [params, setParams] = useState<CampaignParam[]>([]);
  const [headerImage, setHeaderImage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [audience, setAudience] = useState<AudienceFilter>({ clients: true, leads: true, cooldown: true });
  const [summary, setSummary] = useState<AudienceSummary | null>(null);
  const [counting, setCounting] = useState(false);
  const [mode, setMode] = useState<'now' | 'later'>('now');
  const [at, setAt] = useState('');
  const [paid, setPaid] = useState(false);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadSetup = async () => {
    const res = await fetch('/api/campaigns/setup');
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setLoadError(d.error ?? 'No se pudo preparar la campaña');
    setSetup(d);
    setConnectionId((cur) => cur || d.connections.find((c: Setup['connections'][number]) => c.isDefault)?.id || d.connections[0]?.id || '');
  };
  useEffect(() => {
    void loadSetup();
  }, []);
  // En vivo: Meta aprobo una plantilla o llegaron contactos extra
  useRealtimeEvent<{ entity: string }>('data-changed', (e) => {
    if (e.entity === 'campaigns') void loadSetup();
  });

  const templates = useMemo(() => (setup?.templates ?? []).filter((t) => t.connectionId === connectionId), [setup, connectionId]);
  const tpl = templates.find((t) => t.id === templateId) ?? null;
  const conn = setup?.connections.find((c) => c.id === connectionId) ?? null;

  // Al elegir plantilla: lo que se guardo al crearla, o por el nombre de cada variable
  const pickTemplate = (id: string, list = templates) => {
    setTemplateId(id);
    const t = list.find((x) => x.id === id);
    setParams(t ? defaultParams(t.shape, t.defaults?.params) : []);
    setHeaderImage(t?.shape.header.format === 'IMAGE' ? (t.defaults?.headerImage ?? null) : null);
    if (t) setName((cur) => cur || t.name.replace(/_[a-z0-9]{6}$/, '').replace(/_/g, ' '));
  };

  // Desde el aviso "Plantilla aprobada" (?plantilla=ID): ya elegida
  const preset = useSearchParams().get('plantilla');
  const presetDone = useRef(false);
  useEffect(() => {
    if (!preset || presetDone.current || !setup) return;
    const t = setup.templates.find((x) => x.id === preset);
    if (!t) return;
    presetDone.current = true;
    setConnectionId(t.connectionId);
    pickTemplate(t.id, setup.templates);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, setup]);

  const sync = async () => {
    if (!connectionId) return;
    setSyncing(true);
    try {
      const res = await fetch('/api/campaigns/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sync', connectionId }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? 'No se pudieron traer las plantillas');
      toast.success(`${d.count} plantilla${d.count === 1 ? '' : 's'} de Meta`);
      await loadSetup();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  // Conteo en vivo de a quien le llega (espera a que termines de mover filtros)
  const audienceKey = JSON.stringify(audience);
  useEffect(() => {
    if (!setup) return;
    setCounting(true);
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/campaigns/setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'audience', audience }),
          signal: ctrl.signal,
        });
        const d = await res.json().catch(() => ({}));
        if (res.ok) setSummary(d.summary);
      } catch {
        /* cancelado */
      } finally {
        if (!ctrl.signal.aborted) setCounting(false);
      }
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceKey, !!setup]);

  const upload = async (file: File) => {
    if (!/^image\/(jpeg|png)$/.test(file.type)) return toast.error('WhatsApp solo acepta imágenes JPG o PNG.');
    if (file.size > 5 * 1024 * 1024) return toast.error('La imagen debe pesar menos de 5 MB.');
    setUploading(true);
    try {
      const res = await fetch('/api/upload/presigned', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: file.name, contentType: file.type, size: file.size, folder: 'general' }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? 'No se pudo subir');
      const put = await fetch(d.uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } });
      if (!put.ok) throw new Error('No se pudo subir la imagen');
      setHeaderImage(d.publicUrl);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const set = (patch: Partial<AudienceFilter>) => setAudience((a) => ({ ...a, ...patch }));
  const clientOnly = !!(audience.tripFrom || audience.tripTo || audience.noTripMonths || audience.birthdayMonth);

  if (lockedBy('campanas') !== undefined) return <CampaignsLocked />;
  if (loadError) {
    return (
      <div className="space-y-4">
        <PageHeader title="Nueva campaña" />
        <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">{loadError}</div>
      </div>
    );
  }
  if (!setup) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (setup.connections.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader title="Nueva campaña" />
        <div className="mx-auto max-w-lg rounded-2xl border bg-card p-8 text-center shadow-sm">
          <h2 className="font-semibold">Primero conecta tu WhatsApp</h2>
          <p className="mt-1 text-sm text-muted-foreground">Las campañas salen por el WhatsApp oficial de tu agencia (API de Meta).</p>
          <Button asChild className="mt-4">
            <Link href="/bandeja/conexiones">Conectar WhatsApp</Link>
          </Button>
        </div>
      </div>
    );
  }

  const shape = tpl?.shape ?? null;
  const step1 = !!(tpl && shape?.supported && tpl.status === 'APPROVED' && params.every((p) => p.source !== 'text' || p.text?.trim()) && (shape.header.format !== 'IMAGE' || headerImage));
  const total = summary?.total ?? 0;
  const overQuota = setup.quota.remaining != null && total > setup.quota.remaining;
  const step2 = total > 0 && total <= MAX_AUDIENCE && !overQuota;
  const scheduledAt = mode === 'later' && at ? new Date(at) : null;
  const step3 = mode === 'now' || (!!scheduledAt && scheduledAt.getTime() > Date.now());
  const cost = tpl ? estimateCostMxn(total, tpl.category) : null;
  const ready = step1 && step2 && step3 && paid && !!name.trim() && conn?.quality !== 'RED';

  const launch = async () => {
    if (!ready || !tpl) return;
    setSending(true);
    try {
      const res = await fetch('/api/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), connectionId, templateId: tpl.id, params, headerImage, audience, scheduledAt: scheduledAt?.toISOString() ?? null, paymentConfirmed: true }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? 'No se pudo lanzar');
      toast.success(mode === 'now' ? 'Campaña en camino 🚀' : 'Campaña programada');
      router.push(`/campanas/${d.id}`);
    } catch (e) {
      toast.error((e as Error).message);
      setSending(false);
    }
  };

  return (
    <div className="space-y-4 pb-28">
      <PageHeader
        title="Nueva campaña"
        description="Una plantilla aprobada por Meta, a quién mandarla y cuándo"
        actions={
          <Button variant="ghost" asChild>
            <Link href="/campanas">
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Campañas
            </Link>
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {/* 1. Mensaje */}
          <Section n={1} title="Mensaje" done={step1}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="text-xs text-muted-foreground">Nombre de la campaña (solo lo ves tú)</span>
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Promo Cancún diciembre" />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-xs text-muted-foreground">Sale desde</span>
                <select
                  value={connectionId}
                  onChange={(e) => {
                    setConnectionId(e.target.value);
                    setTemplateId('');
                    setParams([]);
                  }}
                  className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                >
                  {setup.connections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                      {c.personal ? ' (personal)' : ''}
                    </option>
                  ))}
                </select>
                {conn && (
                  <span className="flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
                    {QUALITY[conn.quality] && <span className={QUALITY[conn.quality].cls}>● {QUALITY[conn.quality].label}</span>}
                    {conn.dailyLimit != null && <span>Hasta {fmt(conn.dailyLimit)} personas al día</span>}
                  </span>
                )}
              </label>
            </div>
            {conn?.quality === 'RED' && (
              <p className="mt-3 flex gap-2 rounded-xl bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-400">
                <AlertTriangle className="h-4 w-4 shrink-0" /> Meta bajó la calidad de este número a rojo. Espera unos días antes de mandar campañas para no perderlo.
              </p>
            )}

            <div className="mt-4 flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Plantilla</span>
              <span className="flex gap-1">
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/campanas/plantillas/nueva">
                    <Plus className="mr-1 h-3.5 w-3.5" /> Crear
                  </Link>
                </Button>
                <Button variant="ghost" size="sm" onClick={sync} disabled={syncing}>
                  <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', syncing && 'animate-spin')} /> Sincronizar
                </Button>
              </span>
            </div>
            {templates.length === 0 ? (
              <div className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
                Aún no hay plantillas de este número.{' '}
                <Link href="/campanas/plantillas/nueva" className="text-violet-600 underline">
                  Crea una con ayuda de Pilo
                </Link>{' '}
                o, si ya las tienes en Meta, toca <b>Sincronizar</b>.
              </div>
            ) : (
              <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {templates.map((t) => {
                  const usable = t.status === 'APPROVED' && t.shape.supported;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={!usable}
                      onClick={() => pickTemplate(t.id)}
                      className={cn(
                        'rounded-xl border p-3 text-left text-sm transition',
                        templateId === t.id ? 'border-violet-500 bg-violet-500/5 ring-1 ring-violet-500' : usable ? 'hover:border-violet-300' : 'cursor-not-allowed opacity-60'
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
                        <span className="text-[10px] uppercase text-muted-foreground">{t.language}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{t.shape.body}</p>
                      <p className="mt-1 text-[11px]">
                        <span className="text-muted-foreground">{CATEGORY[t.category] ?? t.category}</span>
                        {' · '}
                        {t.status === 'APPROVED' ? (
                          t.shape.supported ? <span className="text-emerald-600">Aprobada</span> : <span className="text-amber-600">{t.shape.unsupportedReason}</span>
                        ) : t.status === 'REJECTED' ? (
                          <span className="text-red-600">Rechazada{t.rejectedReason ? `: ${t.rejectedReason}` : ''}</span>
                        ) : (
                          <span className="text-amber-600">En revisión</span>
                        )}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            {shape && shape.variables.length > 0 && (
              <div className="mt-4 space-y-2">
                <p className="text-xs text-muted-foreground">¿Qué va en cada espacio?</p>
                {shape.variables.map((v, i) => (
                  <div key={v} className="flex flex-wrap items-center gap-2">
                    <span className="w-14 shrink-0 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs">{`{{${v}}}`}</span>
                    <select
                      value={params[i]?.source ?? 'text'}
                      onChange={(e) => setParams((p) => p.map((x, j) => (j === i ? { ...x, source: e.target.value as ParamSource } : x)))}
                      className="h-9 rounded-md border bg-background px-2 text-sm"
                    >
                      {(Object.keys(PARAM_SOURCES) as ParamSource[]).map((k) => (
                        <option key={k} value={k}>
                          {PARAM_SOURCES[k]}
                        </option>
                      ))}
                    </select>
                    {params[i]?.source === 'text' && (
                      <Input
                        className="h-9 min-w-0 flex-1"
                        value={params[i]?.text ?? ''}
                        maxLength={200}
                        placeholder="Ej. 20% de descuento"
                        onChange={(e) => setParams((p) => p.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            {shape?.header.format === 'IMAGE' && (
              <div className="mt-4">
                <p className="mb-1 text-xs text-muted-foreground">Imagen de arriba (JPG o PNG, máx. 5 MB)</p>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
                {headerImage ? (
                  <div className="relative inline-block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={headerImage} alt="" className="h-28 rounded-xl object-cover" />
                    <button type="button" onClick={() => setHeaderImage(null)} className="absolute -right-2 -top-2 rounded-full bg-background p-1 shadow" aria-label="Quitar imagen">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                    {uploading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-1.5 h-4 w-4" />} Subir imagen
                  </Button>
                )}
              </div>
            )}
          </Section>

          {/* 2. A quien */}
          <Section n={2} title="A quién" done={step2}>
            <div className="flex flex-wrap gap-2">
              <Chip on={audience.clients} onClick={() => set({ clients: !audience.clients })}>
                Clientes
              </Chip>
              <Chip on={audience.leads && !clientOnly} onClick={() => set({ leads: !audience.leads })}>
                Prospectos
              </Chip>
            </div>
            {clientOnly && audience.leads && <p className="mt-1.5 text-[11px] text-muted-foreground">Los filtros de viajes y cumpleaños son solo de clientes.</p>}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="text-xs text-muted-foreground">Destino (viajó o le interesa)</span>
                <Input value={audience.destination ?? ''} maxLength={80} placeholder="Cancún" onChange={(e) => set({ destination: e.target.value || undefined })} />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-xs text-muted-foreground">Cumpleaños en</span>
                <select
                  value={audience.birthdayMonth ?? ''}
                  onChange={(e) => set({ birthdayMonth: e.target.value ? Number(e.target.value) : undefined })}
                  className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="">Cualquier mes</option>
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              {audience.clients && (
                <>
                  <label className="space-y-1 text-sm">
                    <span className="text-xs text-muted-foreground">Viajaron entre</span>
                    <div className="flex items-center gap-1.5">
                      <Input type="date" value={audience.tripFrom ?? ''} onChange={(e) => set({ tripFrom: e.target.value || undefined })} />
                      <span className="text-xs text-muted-foreground">y</span>
                      <Input type="date" value={audience.tripTo ?? ''} onChange={(e) => set({ tripTo: e.target.value || undefined })} />
                    </div>
                  </label>
                  <label className="space-y-1 text-sm">
                    <span className="text-xs text-muted-foreground">No han viajado en</span>
                    <select
                      value={audience.noTripMonths ?? ''}
                      onChange={(e) => set({ noTripMonths: e.target.value ? Number(e.target.value) : undefined })}
                      className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                    >
                      <option value="">Sin filtro</option>
                      {[3, 6, 12, 24].map((m) => (
                        <option key={m} value={m}>
                          {m < 12 ? `${m} meses` : `${m / 12} año${m > 12 ? 's' : ''}`}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </div>

            {audience.leads && !clientOnly && setup.stages.length > 0 && (
              <div className="mt-4">
                <p className="mb-1.5 text-xs text-muted-foreground">Prospectos en la etapa (ninguna = todas)</p>
                <div className="flex flex-wrap gap-2">
                  {setup.stages.map((s) => {
                    const on = audience.stages?.includes(s.key) ?? false;
                    return (
                      <Chip key={s.key} on={on} onClick={() => set({ stages: on ? audience.stages?.filter((x) => x !== s.key) : [...(audience.stages ?? []), s.key] })}>
                        {s.label}
                      </Chip>
                    );
                  })}
                </div>
              </div>
            )}

            {setup.tags.length > 0 && (
              <div className="mt-4">
                <p className="mb-1.5 text-xs text-muted-foreground">Con etiqueta de la Bandeja</p>
                <div className="flex flex-wrap gap-2">
                  {setup.tags.map((t) => {
                    const on = audience.tagIds?.includes(t.id) ?? false;
                    return (
                      <Chip key={t.id} on={on} onClick={() => set({ tagIds: on ? audience.tagIds?.filter((x) => x !== t.id) : [...(audience.tagIds ?? []), t.id] })}>
                        <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: t.color }} />
                        {t.name}
                      </Chip>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="mt-4 flex items-center gap-2 text-sm">
              <Checkbox checked={audience.cooldown} onCheckedChange={(v) => set({ cooldown: v === true })} />
              No mandar a quien recibió otra campaña en los últimos {COOLDOWN_DAYS} días
            </label>

            <div className="mt-4 rounded-xl bg-muted/50 p-3">
              <p className="flex items-center gap-2 text-sm">
                <Users className="h-4 w-4 text-violet-600" />
                {counting && !summary ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <b className={cn('text-lg tabular-nums transition-opacity', counting && 'opacity-50')}>{fmt(total)}</b> personas
                    {summary && (summary.fromClients > 0 || summary.fromLeads > 0) && (
                      <span className="text-xs text-muted-foreground">
                        ({fmt(summary.fromClients)} clientes · {fmt(summary.fromLeads)} prospectos)
                      </span>
                    )}
                  </>
                )}
              </p>
              {summary && (
                <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
                  {summary.excluded.noOptIn > 0 && (
                    <li>
                      {fmt(summary.excluded.noOptIn)} sin permiso de promociones (marca “Acepta promociones por WhatsApp” en su ficha)
                    </li>
                  )}
                  {summary.excluded.optedOut > 0 && <li>{fmt(summary.excluded.optedOut)} pidieron BAJA</li>}
                  {summary.excluded.recent > 0 && <li>{fmt(summary.excluded.recent)} recibieron otra campaña hace poco</li>}
                  {summary.excluded.noPhone > 0 && <li>{fmt(summary.excluded.noPhone)} sin celular válido</li>}
                  {summary.excluded.duplicates > 0 && <li>{fmt(summary.excluded.duplicates)} repetidos (mismo número)</li>}
                </ul>
              )}
              {total > MAX_AUDIENCE && <p className="mt-1.5 text-xs text-red-600">Máximo {fmt(MAX_AUDIENCE)} por campaña: agrega filtros.</p>}
              {overQuota && (
                <p className="mt-1.5 text-xs text-red-600">
                  Tu plan te deja {fmt(setup.quota.remaining ?? 0)} contactos más este mes.{setup.quota.pack ? ' Compra un paquete extra en el recuadro de contactos.' : ''}
                </p>
              )}
            </div>
          </Section>

          {/* 3. Cuando */}
          <Section n={3} title="Cuándo" done={step3}>
            <div className="flex flex-wrap gap-2">
              <Chip on={mode === 'now'} onClick={() => setMode('now')}>
                Ahora
              </Chip>
              <Chip on={mode === 'later'} onClick={() => setMode('later')}>
                Programar
              </Chip>
            </div>
            {mode === 'later' && <Input type="datetime-local" className="mt-3 max-w-xs" value={at} onChange={(e) => setAt(e.target.value)} />}
            <p className="mt-2 text-xs text-muted-foreground">
              Sale en tandas de {SEND_HOURS.from} am a {SEND_HOURS.to - 12} pm (hora del centro de México), sin pasarse del límite diario de tu número.
              {mode === 'now' && !inSendHours(new Date()) && ' Ahora está fuera de horario: empieza a las 9 am.'}
            </p>
          </Section>
        </div>

        {/* Vista previa y confirmacion */}
        <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-2xl border bg-[#e5ddd5] p-4 dark:bg-[#0b141a]">
            <div className="max-w-[280px] rounded-xl rounded-tl-none bg-white p-2 text-sm shadow-sm dark:bg-[#202c33]">
              {shape?.header.format === 'IMAGE' &&
                (headerImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={headerImage} alt="" className="mb-2 aspect-video w-full rounded-lg object-cover" />
                ) : (
                  <div className="mb-2 flex aspect-video items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground">Imagen</div>
                ))}
              {shape?.header.text && <p className="mb-1 font-semibold">{shape.header.text}</p>}
              <p className="whitespace-pre-wrap break-words">
                {shape ? fillTemplate(shape.body, shape.variables, shape.variables.map((_, i) => sample(params[i], setup.agency))) : <span className="text-muted-foreground">Elige una plantilla para ver cómo se verá.</span>}
              </p>
              {shape?.footer && <p className="mt-1 text-[11px] text-muted-foreground">{shape.footer}</p>}
              {shape?.buttons.map((b, i) => (
                <div key={i} className="mt-1 border-t pt-1 text-center text-sm text-sky-600">
                  {b.text}
                </div>
              ))}
            </div>
          </div>

          <QuotaCard quota={setup.quota} canBuy={setup.canBuy} />

          <div className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
            <div className="text-sm">
              <p className="text-xs text-muted-foreground">Costo aproximado que te cobra Meta</p>
              <p className="text-xl font-semibold tabular-nums">{cost != null ? `$${fmt(cost)} MXN` : tpl ? 'Menor (aviso)' : '—'}</p>
              <p className="text-[11px] text-muted-foreground">≈ $0.73 MXN por mensaje de promoción entregado. Lo cobra Meta a la tarjeta de tu agencia, no NIIX.</p>
            </div>
            <label className="flex items-start gap-2 text-xs">
              <Checkbox className="mt-0.5" checked={paid} onCheckedChange={(v) => setPaid(v === true)} />
              <span>
                Ya tengo mi forma de pago en Meta.{' '}
                <a href={META_BILLING} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-violet-600 underline">
                  Revisar <ExternalLink className="h-3 w-3" />
                </a>
              </span>
            </label>
            <Button className="w-full" size="lg" disabled={!ready || sending} onClick={launch}>
              {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Rocket className="mr-1.5 h-4 w-4" />}
              {mode === 'now' ? `Enviar a ${fmt(total)}` : 'Programar campaña'}
            </Button>
            {!ready && (
              <p className="text-center text-[11px] text-muted-foreground">
                {!step1 ? 'Completa el mensaje' : !step2 ? 'Elige a quién mandarla' : !step3 ? 'Elige una fecha futura' : !name.trim() ? 'Ponle nombre' : !paid ? 'Confirma tu forma de pago en Meta' : ''}
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
