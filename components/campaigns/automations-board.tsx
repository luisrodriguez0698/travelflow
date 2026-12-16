'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Cake, CalendarRange, ImagePlus, Loader2, Pencil, PlaneLanding, Plus, Trash2, TrendingUp, Users, X, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { PageHeader } from '@/components/page-header';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { usePlan } from '@/hooks/use-plan';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { PARAM_SOURCES, SEND_HOURS, defaultParams, fillTemplate, type AudienceSummary, type CampaignParam, type ParamSource, type TemplateShape } from '@/lib/campaigns-shared';
import { AUTOMATION_KINDS, hourLabel, shiftDay, type AutomationDTO, type AutomationKind } from '@/lib/automations-shared';
import type { CampaignQuota } from '@/lib/campaigns';
import { CampaignsLocked, QuotaCard, fmt, money } from './campaigns-board';

interface Tpl {
  id: string;
  connectionId: string;
  name: string;
  category: string;
  status: string;
  shape: TemplateShape;
  defaults: { params?: CampaignParam[]; headerImage?: string } | null;
}
interface Data {
  automations: AutomationDTO[];
  agency: string;
  connections: { id: string; label: string; isDefault: boolean }[];
  templates: Tpl[];
  seasons: { id: string; name: string; color: string; nextDeparture: string | null }[];
  quota: CampaignQuota;
  canEdit: boolean;
}

const ICON: Record<AutomationKind, typeof Cake> = { BIRTHDAY: Cake, POST_TRIP: PlaneLanding, SEASON: CalendarRange };
const TONE: Record<AutomationKind, string> = {
  BIRTHDAY: 'bg-pink-500/15 text-pink-600 dark:text-pink-400',
  POST_TRIP: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
  SEASON: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
};
const longDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const todayMx = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

function describe(a: Pick<AutomationDTO, 'kind' | 'sendHour' | 'config'>, seasons: Data['seasons']): string {
  const at = hourLabel(a.sendHour);
  if (a.kind === 'BIRTHDAY') return `Cada día a las ${at}, a quien cumple años`;
  if (a.kind === 'POST_TRIP') return `${a.config.daysAfter} días después de su regreso, a las ${at}`;
  const season = seasons.find((s) => s.id === a.config.seasonId)?.name ?? 'temporada';
  const day = typeof a.config.sendDay === 'string' ? shortDay(a.config.sendDay) : '';
  return `Preventa ${season} · ${day}${a.config.yearly ? ' (cada año)' : ''}, ${at}`;
}

export function AutomationsBoard() {
  const { lockedBy } = usePlan();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ kind: AutomationKind; current: AutomationDTO | null } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/campaigns/automations');
    const d = await res.json().catch(() => ({}));
    if (res.ok) setData(d);
    else setError(d.error ?? 'No se pudieron cargar las automáticas');
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useRealtimeEvent<{ entity: string }>('data-changed', (e) => {
    if (e.entity === 'campaigns') void load();
  });

  const toggle = async (a: AutomationDTO, enabled: boolean) => {
    // Optimista: el switch responde al instante
    setData((d) => d && { ...d, automations: d.automations.map((x) => (x.id === a.id ? { ...x, enabled } : x)) });
    const res = await fetch(`/api/campaigns/automations/${a.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) toast.error(d.error ?? 'No se pudo cambiar');
    else toast.success(enabled ? 'Activada ⚡' : 'En pausa');
    void load();
  };

  const remove = async (a: AutomationDTO) => {
    if (!confirm(`¿Borrar "${a.name}"? Sus envíos anteriores se quedan en Campañas.`)) return;
    setData((d) => d && { ...d, automations: d.automations.filter((x) => x.id !== a.id) });
    const res = await fetch(`/api/campaigns/automations/${a.id}`, { method: 'DELETE' });
    if (!res.ok) toast.error('No se pudo borrar');
    void load();
  };

  if (lockedBy('campanas') !== undefined) return <CampaignsLocked />;
  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader title="Campañas automáticas" />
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
        title="Campañas automáticas"
        description="Salen solas cada día: cumpleaños, después del viaje y preventas de temporada"
        actions={
          <Button variant="ghost" asChild>
            <Link href="/campanas">
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Campañas
            </Link>
          </Button>
        }
      />

      {data.canEdit && (
        <div className="grid gap-3 sm:grid-cols-3">
          {(Object.keys(AUTOMATION_KINDS) as AutomationKind[]).map((k) => {
            const Icon = ICON[k];
            return (
              <button
                key={k}
                type="button"
                onClick={() => setEditing({ kind: k, current: null })}
                className="group rounded-2xl border border-dashed bg-card p-4 text-left transition hover:border-violet-400 hover:shadow-md"
              >
                <div className="flex items-center gap-2">
                  <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', TONE[k])}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="font-medium">{AUTOMATION_KINDS[k].label}</span>
                  <Plus className="ml-auto h-4 w-4 text-muted-foreground group-hover:text-violet-600" />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">{AUTOMATION_KINDS[k].hint}</p>
              </button>
            );
          })}
        </div>
      )}

      {data.automations.length === 0 ? (
        <div className="rounded-2xl border bg-card p-10 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-violet-500/10">
            <Zap className="h-6 w-6 text-violet-600" />
          </div>
          <h2 className="font-semibold">Pon tus campañas en piloto automático</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Elige una de arriba, su plantilla aprobada y la hora. Cada día NIIX arma la lista y la envía sola, con los mismos límites y protecciones de tus campañas.
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {data.automations.map((a) => {
            const Icon = ICON[a.kind];
            return (
              <div key={a.id} className={cn('rounded-2xl border bg-card p-4 shadow-sm transition', !a.enabled && 'opacity-75')}>
                <div className="flex flex-wrap items-center gap-3">
                  <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', TONE[a.kind])}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{a.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {describe(a, data.seasons)} · {a.templateName ?? 'plantilla'}
                    </p>
                  </div>
                  {data.canEdit && (
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditing({ kind: a.kind, current: a })} aria-label="Editar">
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-red-600" onClick={() => remove(a)} aria-label="Borrar">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                      <Switch checked={a.enabled} onCheckedChange={(v) => toggle(a, v)} aria-label="Activar" />
                    </div>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {a.enabled ? (
                    a.nextRun ? (
                      <span className="text-violet-700 dark:text-violet-300">Próximo envío: {longDay(a.nextRun)}</span>
                    ) : (
                      <span>Ya no tiene próximos envíos</span>
                    )
                  ) : (
                    <span>En pausa</span>
                  )}
                  {a.lastResult && <span>Último: {a.lastResult}</span>}
                </div>
                {a.totals.runs > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
                    <Stat label="Envíos (90 días)" value={fmt(a.totals.runs)} />
                    <Stat label="Personas" value={fmt(a.totals.sent)} />
                    <Stat label="Leyeron" value={fmt(a.totals.read)} />
                    <Stat label="Respondieron" value={fmt(a.totals.replied)} />
                    <Stat label="Ventas" value={fmt(a.totals.sales)} sub={a.totals.amount ? money(a.totals.amount) : undefined} icon />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <QuotaCard quota={data.quota} />
      <p className="text-xs text-muted-foreground">
        Cada envío aparece en <Link href="/campanas" className="underline">Campañas</Link> con su embudo y ventas. Usa los mismos contactos del mes: si se acaban, la automática te avisa.
      </p>

      {editing && <AutomationEditor data={data} kind={editing.kind} current={editing.current} onClose={() => setEditing(null)} onSaved={load} />}
    </div>
  );
}

function Stat({ label, value, sub, icon }: { label: string; value: string; sub?: string; icon?: boolean }) {
  return (
    <div className="rounded-xl bg-muted/50 px-3 py-2">
      <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
        {icon && <TrendingUp className="h-3 w-3 text-emerald-600" />}
        {label}
      </p>
      <p className="font-semibold tabular-nums">
        {value} {sub && <span className="text-xs font-normal text-muted-foreground">{sub}</span>}
      </p>
    </div>
  );
}

function sample(p: CampaignParam | undefined, agency: string) {
  if (!p) return '…';
  return p.source === 'firstName' ? 'María' : p.source === 'fullName' ? 'María López' : p.source === 'destination' ? 'Cancún' : p.source === 'agency' ? agency : p.text || '…';
}

function AutomationEditor({ data, kind, current, onClose, onSaved }: { data: Data; kind: AutomationKind; current: AutomationDTO | null; onClose: () => void; onSaved: () => void }) {
  const firstSeason = data.seasons[0];
  const suggestedDay = (s?: Data['seasons'][number]) => {
    // ~75 dias antes de su proxima salida; si no hay, en un mes
    const base = s?.nextDeparture ? s.nextDeparture.slice(0, 10) : shiftDay(todayMx(), 105);
    const d = shiftDay(base, -75);
    return d > todayMx() ? d : shiftDay(todayMx(), 1);
  };
  const [name, setName] = useState(current?.name ?? (kind === 'POST_TRIP' ? 'Seguimiento después del viaje' : kind === 'SEASON' ? `Preventa ${firstSeason?.name ?? ''}`.trim() : 'Felicitación de cumpleaños'));
  const [connectionId, setConnectionId] = useState(current?.connectionId ?? data.connections.find((c) => c.isDefault)?.id ?? data.connections[0]?.id ?? '');
  const [templateId, setTemplateId] = useState(current?.templateId ?? '');
  const [params, setParams] = useState<CampaignParam[]>(current?.params ?? []);
  const [headerImage, setHeaderImage] = useState<string | null>(current?.headerImage ?? null);
  const [sendHour, setSendHour] = useState(current?.sendHour ?? 10);
  const [daysAfter, setDaysAfter] = useState(Number(current?.config.daysAfter ?? 30));
  const [seasonId, setSeasonId] = useState(String(current?.config.seasonId ?? firstSeason?.id ?? ''));
  const [sendDay, setSendDay] = useState(String(current?.config.sendDay ?? suggestedDay(firstSeason)));
  const [yearly, setYearly] = useState(current ? !!current.config.yearly : true);
  const [includeLeads, setIncludeLeads] = useState(current ? !!current.config.includeLeads : true);
  const [enabled, setEnabled] = useState(current?.enabled ?? true);
  const [preview, setPreview] = useState<{ day: string | null; summary: AudienceSummary } | null>(null);
  const [counting, setCounting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const templates = useMemo(() => data.templates.filter((t) => t.connectionId === connectionId), [data.templates, connectionId]);
  const tpl = templates.find((t) => t.id === templateId) ?? null;
  const shape = tpl?.shape ?? null;
  const config = useMemo(
    () => (kind === 'POST_TRIP' ? { daysAfter } : kind === 'SEASON' ? { seasonId, sendDay, yearly, includeLeads } : {}),
    [kind, daysAfter, seasonId, sendDay, yearly, includeLeads]
  );

  const pick = (id: string) => {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    setParams(t ? defaultParams(t.shape, t.defaults?.params) : []);
    setHeaderImage(t?.shape.header.format === 'IMAGE' ? (t.defaults?.headerImage ?? null) : null);
  };

  // A cuantos les tocaria la proxima vez (en vivo)
  const key = JSON.stringify(config);
  useEffect(() => {
    if (kind === 'SEASON' && !seasonId) return;
    setCounting(true);
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/campaigns/automations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'preview', kind, config }), signal: ctrl.signal });
        const d = await res.json().catch(() => ({}));
        if (res.ok) setPreview(d);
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
  }, [key, kind]);

  const upload = async (file: File) => {
    if (!/^image\/(jpeg|png)$/.test(file.type)) return toast.error('WhatsApp solo acepta imágenes JPG o PNG.');
    if (file.size > 5 * 1024 * 1024) return toast.error('La imagen debe pesar menos de 5 MB.');
    setUploading(true);
    try {
      const res = await fetch('/api/upload/presigned', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fileName: file.name, contentType: file.type, size: file.size, folder: 'general' }) });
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

  const save = async () => {
    setSaving(true);
    try {
      const body = { kind, name: name.trim(), enabled, connectionId, templateId, params, headerImage, sendHour, config };
      const res = await fetch(current ? `/api/campaigns/automations/${current.id}` : '/api/campaigns/automations', {
        method: current ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? 'No se pudo guardar');
      toast.success(enabled ? 'Lista: saldrá sola ⚡' : 'Guardada en pausa');
      onSaved();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const Icon = ICON[kind];
  const missingText = params.some((p) => p.source === 'text' && !p.text?.trim());
  const ready = !!name.trim() && !!tpl && shape?.supported && !missingText && (shape.header.format !== 'IMAGE' || !!headerImage) && (kind !== 'SEASON' || !!seasonId) && (!enabled || tpl.status === 'APPROVED');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg', TONE[kind])}>
              <Icon className="h-4 w-4" />
            </span>
            {AUTOMATION_KINDS[kind].label}
          </DialogTitle>
          <DialogDescription>{AUTOMATION_KINDS[kind].suggestion}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="text-xs text-muted-foreground">Nombre</span>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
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
                {data.connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Cuando */}
          <div className="rounded-xl bg-muted/40 p-3">
            {kind === 'POST_TRIP' && (
              <div className="mb-3">
                <p className="mb-1.5 text-xs text-muted-foreground">¿Cuántos días después de su regreso?</p>
                <div className="flex flex-wrap items-center gap-2">
                  {[3, 7, 30, 60, 90].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDaysAfter(d)}
                      className={cn('rounded-full border px-3 py-1 text-xs', daysAfter === d ? 'border-violet-500 bg-violet-500/10 text-violet-700 dark:text-violet-300' : 'hover:bg-muted')}
                    >
                      {d} días
                    </button>
                  ))}
                  <Input type="number" min={1} max={365} className="h-8 w-20" value={daysAfter} onChange={(e) => setDaysAfter(Math.max(1, Math.min(365, Number(e.target.value) || 1)))} />
                </div>
              </div>
            )}
            {kind === 'SEASON' &&
              (data.seasons.length === 0 ? (
                <p className="mb-3 text-sm text-muted-foreground">
                  Aún no tienes temporadas.{' '}
                  <Link href="/seasons" className="text-violet-600 underline">
                    Créalas
                  </Link>{' '}
                  y asígnales destinos o salidas.
                </p>
              ) : (
                <div className="mb-3 grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-sm">
                    <span className="text-xs text-muted-foreground">Temporada</span>
                    <select
                      value={seasonId}
                      onChange={(e) => {
                        setSeasonId(e.target.value);
                        const s = data.seasons.find((x) => x.id === e.target.value);
                        if (!current) {
                          setSendDay(suggestedDay(s));
                          if (s) setName(`Preventa ${s.name}`);
                        }
                      }}
                      className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                    >
                      {data.seasons.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 text-sm">
                    <span className="text-xs text-muted-foreground">Día de la preventa</span>
                    <Input type="date" value={sendDay} min={yearly ? undefined : todayMx()} onChange={(e) => setSendDay(e.target.value)} />
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={yearly} onCheckedChange={(v) => setYearly(v === true)} /> Repetir cada año
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={includeLeads} onCheckedChange={(v) => setIncludeLeads(v === true)} /> También a prospectos interesados
                  </label>
                </div>
              ))}
            <label className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-xs text-muted-foreground">Hora de envío (México)</span>
              <select value={sendHour} onChange={(e) => setSendHour(Number(e.target.value))} className="h-9 rounded-md border bg-background px-2 text-sm">
                {Array.from({ length: SEND_HOURS.to - SEND_HOURS.from }, (_, i) => SEND_HOURS.from + i).map((h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
              </select>
            </label>
            <p className="mt-3 flex items-center gap-2 text-sm">
              <Users className="h-4 w-4 text-violet-600" />
              {counting && !preview ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : preview ? (
                <span className={cn(counting && 'opacity-50')}>
                  {preview.day ? `El ${longDay(preview.day)}` : 'La próxima vez'} le llegaría a <b className="tabular-nums">{fmt(preview.summary.total)}</b> persona{preview.summary.total === 1 ? '' : 's'}
                  {preview.summary.excluded.noOptIn > 0 && <span className="text-xs text-muted-foreground"> · {fmt(preview.summary.excluded.noOptIn)} sin permiso de promociones</span>}
                </span>
              ) : null}
            </p>
          </div>

          {/* Plantilla */}
          <div>
            <p className="mb-1.5 text-xs text-muted-foreground">Plantilla</p>
            {templates.length === 0 ? (
              <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">
                Aún no hay plantillas de este número.{' '}
                <Link href="/campanas/plantillas/nueva" className="text-violet-600 underline">
                  Crea una
                </Link>
                .
              </p>
            ) : (
              <select value={templateId} onChange={(e) => pick(e.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                <option value="">Elige una plantilla…</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id} disabled={!t.shape.supported || t.status === 'REJECTED'}>
                    {t.name}
                    {t.status === 'APPROVED' ? '' : t.status === 'PENDING' ? ' (en revisión)' : ` (${t.status.toLowerCase()})`}
                  </option>
                ))}
              </select>
            )}
            {tpl && tpl.status !== 'APPROVED' && <p className="mt-1 text-xs text-amber-600">Aún no la aprueba Meta: guárdala en pausa y actívala cuando esté aprobada.</p>}
          </div>

          {shape && shape.variables.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">¿Qué va en cada espacio?</p>
              {shape.variables.map((v, i) => (
                <div key={v} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-14 shrink-0 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs">{`{{${v}}}`}</span>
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
                    <Input className="h-9 min-w-0 flex-1" value={params[i]?.text ?? ''} maxLength={200} onChange={(e) => setParams((p) => p.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                  )}
                </div>
              ))}
            </div>
          )}

          {shape?.header.format === 'IMAGE' && (
            <div>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              {headerImage ? (
                <div className="relative inline-block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={headerImage} alt="" className="h-24 rounded-xl object-cover" />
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

          {shape && (
            <div className="rounded-2xl bg-[#e5ddd5] p-3 dark:bg-[#0b141a]">
              <div className="max-w-[300px] rounded-xl rounded-tl-none bg-white p-2 text-sm shadow-sm dark:bg-[#202c33]">
                {headerImage && shape.header.format === 'IMAGE' && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={headerImage} alt="" className="mb-2 aspect-video w-full rounded-lg object-cover" />
                )}
                {shape.header.text && <p className="mb-1 font-semibold">{shape.header.text}</p>}
                <p className="whitespace-pre-wrap break-words">{fillTemplate(shape.body, shape.variables, shape.variables.map((_, i) => sample(params[i], data.agency)))}</p>
                {shape.footer && <p className="mt-1 text-[11px] text-muted-foreground">{shape.footer}</p>}
                {shape.buttons.map((b, i) => (
                  <div key={i} className="mt-1 border-t pt-1 text-center text-sm text-sky-600">
                    {b.text}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={enabled} onCheckedChange={setEnabled} /> {enabled ? 'Activa al guardar' : 'Guardar en pausa'}
            </label>
            <div className="flex gap-2">
              <Button variant="outline" onClick={onClose} disabled={saving}>
                Cancelar
              </Button>
              <Button onClick={save} disabled={!ready || saving}>
                {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Guardar
              </Button>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">Solo les llega a quienes aceptaron promociones por WhatsApp y no pidieron BAJA. Meta cobra cada mensaje a la tarjeta de tu agencia.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
