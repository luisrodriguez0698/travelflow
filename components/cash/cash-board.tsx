'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, Banknote, Check, Clock, FileImage, FileSpreadsheet, FileText, Landmark, Loader2, Paperclip, Send, Settings2, Users, Wallet, X } from 'lucide-react';
import { dayKeyMx, shiftDay } from '@/lib/automations-shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { PageHeader } from '@/components/page-header';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { CreateCashBoxButton } from '@/components/cash-box-button';
import { PayoutSummary } from '@/components/payout-summary';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { HANDOVER_STATUS, MAX_CASH_ALERT_DAYS, type CashBoxDTO, type CashOverview, type CashReport, type HandoverDTO } from '@/lib/cash-shared';

const money = (n: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(n);
const dateTime = (iso: string) => new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const daysLabel = (d: number) => (d === 0 ? 'desde hoy' : d === 1 ? 'desde ayer' : `hace ${d} días`);

const TONE: Record<string, string> = {
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  red: 'bg-red-500/15 text-red-700 dark:text-red-300',
  muted: 'bg-muted text-muted-foreground',
};

export function CashBoard() {
  const [data, setData] = useState<CashOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [handoverFrom, setHandoverFrom] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<HandoverDTO | null>(null);
  const [reportBox, setReportBox] = useState<CashBoxDTO | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/cash', { cache: 'no-store' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(body.error || 'No se pudo cargar el efectivo');
      return;
    }
    setError(null);
    setData(body as CashOverview);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useRealtimeEvent<{ entity?: string }>('data-changed', (d) => {
    if (d?.entity === 'cash' || d?.entity === 'bank-accounts') load();
  });

  const act = async (h: HandoverDTO, action: 'confirm' | 'reject' | 'cancel', note?: string) => {
    setBusy(h.id);
    const res = await fetch(`/api/cash/handovers/${h.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, note }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) return toast.error(body.error || 'No se pudo actualizar');
    toast.success(action === 'confirm' ? 'Recibido: el traspaso ya está en Bancos' : action === 'reject' ? 'Entrega rechazada' : 'Entrega cancelada');
    setRejecting(null);
    load();
  };

  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader title="Efectivo" />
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

  const myBox = data.boxes.find((b) => b.mine) ?? null;
  const pending = data.handovers.filter((h) => h.status === 'PENDING');
  const toConfirm = data.manager ? pending : [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Efectivo"
        description="El efectivo que cobra cada quien queda en su caja hasta que lo entrega al banco o a la oficina"
        actions={
          myBox && myBox.available > 0 ? (
            <Button onClick={() => setHandoverFrom(myBox.id)}>
              <Send className="mr-1.5 h-4 w-4" /> Entregar efectivo
            </Button>
          ) : undefined
        }
      />

      {/* Entregas por confirmar (quien administra Bancos) */}
      {toConfirm.length > 0 && (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4 space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Clock className="h-4 w-4 text-amber-600" /> Por confirmar ({toConfirm.length})
          </h2>
          <div className="space-y-2">
            {toConfirm.map((h) => (
              <HandoverRow key={h.id} h={h} busy={busy === h.id} onConfirm={() => act(h, 'confirm')} onReject={() => setRejecting(h)} />
            ))}
          </div>
        </section>
      )}

      {/* Mi caja */}
      {myBox ? (
        <MyBoxCard box={myBox} alertDays={data.alertDays} onHandover={() => setHandoverFrom(myBox.id)} onReport={() => setReportBox(myBox)} />
      ) : (
        !data.manager && (
          <div className="rounded-2xl border bg-card p-6 text-center space-y-3">
            <Wallet className="mx-auto h-8 w-8 text-emerald-600" />
            <div>
              <p className="font-medium">Aún no tienes caja de efectivo</p>
              <p className="text-sm text-muted-foreground">
                Cuando un cliente te pague en efectivo, el dinero entra a tu caja y queda a tu nombre hasta que lo entregues.
              </p>
            </div>
            <CreateCashBoxButton onCreated={() => load()} />
          </div>
        )
      )}

      {/* Efectivo del equipo */}
      {data.manager && <TeamCard data={data} onHandover={setHandoverFrom} onReport={setReportBox} onChanged={load} />}

      <CashReportDialog box={reportBox} onClose={() => setReportBox(null)} />

      {/* Historial */}
      <section className="rounded-2xl border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-sm font-semibold">Entregas de efectivo</h2>
          <Link href="/banks" className="text-xs text-primary hover:underline">
            Ver movimientos en Bancos
          </Link>
        </div>
        {data.handovers.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Todavía no hay entregas. Cuando deposites o entregues efectivo, regístralo aquí.</p>
        ) : (
          <div className="divide-y">
            {data.handovers
              .filter((h) => !toConfirm.includes(h))
              .map((h) => (
                <div key={h.id} className="px-4 py-2.5">
                  <HandoverRow h={h} flat busy={busy === h.id} onCancel={() => act(h, 'cancel')} />
                </div>
              ))}
          </div>
        )}
      </section>

      <HandoverDialog
        open={handoverFrom !== null}
        fromId={handoverFrom}
        data={data}
        onClose={() => setHandoverFrom(null)}
        onDone={() => {
          setHandoverFrom(null);
          load();
        }}
      />

      <Dialog open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rechazar entrega</DialogTitle>
            <DialogDescription>
              {rejecting && `${rejecting.createdByName} · ${money(rejecting.amount)}. El efectivo regresa a su caja y le avisamos.`}
            </DialogDescription>
          </DialogHeader>
          {rejecting && <RejectForm busy={busy === rejecting.id} onSubmit={(note) => act(rejecting, 'reject', note)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'amber' | 'emerald' }) {
  return (
    <div className="rounded-xl bg-muted/50 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn('text-lg font-semibold tabular-nums', tone === 'amber' && 'text-amber-600', tone === 'emerald' && 'text-emerald-600')}>{value}</p>
    </div>
  );
}

function MyBoxCard({ box, alertDays, onHandover, onReport }: { box: CashBoxDTO; alertDays: number; onHandover: () => void; onReport: () => void }) {
  return (
    <section className="rounded-2xl border bg-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Wallet className="h-5 w-5 text-emerald-600" /> {box.name}
        </h2>
        <div className="flex items-center gap-2">
          {box.balance > 0 && <span className="hidden text-xs text-muted-foreground sm:inline">Traes efectivo {daysLabel(box.days)}</span>}
          <Button size="sm" variant="ghost" className="h-8" onClick={onReport}>
            <FileText className="mr-1.5 h-4 w-4" /> Corte de caja
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="En tu caja" value={money(box.balance)} />
        <Stat label="En camino" value={money(box.pending)} tone={box.pending > 0 ? 'amber' : undefined} />
        <Stat label="Por entregar" value={money(box.available)} tone={box.available > 0 ? 'emerald' : undefined} />
      </div>
      {box.overdue && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          Llevas {box.days} días con este efectivo (el límite de la agencia es {alertDays}). Entrégalo al banco o a la oficina.
        </p>
      )}
      {box.available > 0 ? (
        <Button variant="outline" className="w-full sm:w-auto" onClick={onHandover}>
          <Send className="mr-1.5 h-4 w-4" /> Entregar efectivo
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">
          {box.pending > 0 ? 'Tu entrega va en camino: en cuanto la confirmen sale de tu caja.' : 'Tu caja está en cero. Los cobros en efectivo que registres entran aquí.'}
        </p>
      )}
    </section>
  );
}

function TeamCard({
  data,
  onHandover,
  onReport,
  onChanged,
}: {
  data: CashOverview;
  onHandover: (id: string) => void;
  onReport: (box: CashBoxDTO) => void;
  onChanged: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [days, setDays] = useState(String(data.alertDays));
  const [savingDays, setSavingDays] = useState(false);
  useEffect(() => setDays(String(data.alertDays)), [data.alertDays]);

  const office = data.boxes.filter((b) => !b.ownerUserId);
  const personal = data.boxes.filter((b) => b.ownerUserId).sort((a, b) => b.balance - a.balance);

  const createBoxes = async () => {
    setCreating(true);
    const res = await fetch('/api/cash', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'teamBoxes' }) });
    const body = await res.json().catch(() => ({}));
    setCreating(false);
    if (!res.ok) return toast.error(body.error || 'No se pudieron crear');
    toast.success(body.created ? `${body.created} cajas creadas` : 'Todo el equipo ya tiene caja');
    onChanged();
  };

  const saveDays = async () => {
    setSavingDays(true);
    const res = await fetch('/api/cash', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'settings', alertDays: days }) });
    const body = await res.json().catch(() => ({}));
    setSavingDays(false);
    if (!res.ok) return toast.error(body.error || 'No se pudo guardar');
    toast.success('Guardado');
    onChanged();
  };

  return (
    <section className="rounded-2xl border bg-card p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Users className="h-5 w-5 text-primary" /> Efectivo en manos del equipo
        </h2>
        {data.canCreateBoxes && data.withoutBox.length > 0 && (
          <Button size="sm" variant="outline" onClick={createBoxes} disabled={creating}>
            {creating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Banknote className="mr-1.5 h-4 w-4" />}
            Crear cajas para el equipo ({data.withoutBox.length})
          </Button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Stat label="Lo trae el equipo" value={money(data.totals.held)} />
        <Stat label="En camino" value={money(data.totals.pending)} tone={data.totals.pending > 0 ? 'amber' : undefined} />
        <Stat label={`Más de ${data.alertDays} días`} value={String(data.totals.overdue)} tone={data.totals.overdue > 0 ? 'amber' : undefined} />
      </div>

      {personal.length === 0 && office.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nadie tiene caja todavía. Créalas de un clic o cada quien la crea al cobrar en efectivo.</p>
      ) : (
        <div className="divide-y rounded-xl border">
          {[...personal, ...office].map((b) => (
            <div key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {b.ownerUserId ? <Wallet className="mr-1.5 inline h-4 w-4 text-emerald-600" /> : <Landmark className="mr-1.5 inline h-4 w-4 text-primary" />}
                  {b.ownerName ?? b.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {b.balance > 0 ? (b.ownerUserId ? `Lo trae ${daysLabel(b.days)}` : 'Caja de la oficina') : 'Sin efectivo'}
                  {b.pending > 0 && ` · ${money(b.pending)} en camino`}
                </p>
              </div>
              {b.overdue && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-3 w-3" /> {b.days} días
                </span>
              )}
              <span className="text-sm font-semibold tabular-nums">{money(b.balance)}</span>
              <Button size="sm" variant="ghost" onClick={() => onReport(b)} title="Corte de caja (Excel o PDF)" aria-label="Corte de caja">
                <FileText className="h-4 w-4" />
              </Button>
              {b.available > 0 && (
                <Button size="sm" variant="ghost" onClick={() => onHandover(b.id)} title="Registrar que te entregó el efectivo o que se depositó">
                  <Send className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2 border-t pt-3">
        <div className="space-y-1">
          <Label className="flex items-center gap-1.5 text-xs">
            <Settings2 className="h-3.5 w-3.5" /> Avisar si alguien trae efectivo más de
          </Label>
          <div className="flex items-center gap-2">
            <Input type="number" min={1} max={MAX_CASH_ALERT_DAYS} value={days} onChange={(e) => setDays(e.target.value)} className="h-9 w-20" />
            <span className="text-sm text-muted-foreground">días</span>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={saveDays} disabled={savingDays || days === String(data.alertDays)}>
          {savingDays ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar'}
        </Button>
      </div>
    </section>
  );
}

function HandoverRow({
  h,
  flat,
  busy,
  onConfirm,
  onReject,
  onCancel,
}: {
  h: HandoverDTO;
  flat?: boolean;
  busy?: boolean;
  onConfirm?: () => void;
  onReject?: () => void;
  onCancel?: () => void;
}) {
  const st = HANDOVER_STATUS[h.status];
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2', !flat && 'rounded-xl border bg-card p-3')}>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="font-medium">{h.fromName}</span>
          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="font-medium">{h.toName}</span>
          <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', TONE[st.tone])}>{st.label}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {h.createdByName} · {dateTime(h.createdAt)}
          {h.note && ` · ${h.note}`}
          {h.decidedByName && h.status !== 'PENDING' && h.status !== 'CANCELLED' && ` · ${h.status === 'CONFIRMED' ? 'confirmó' : 'rechazó'} ${h.decidedByName}`}
          {h.decisionNote && `: ${h.decisionNote}`}
        </p>
      </div>
      {h.receiptUrl && (
        <a href={h.receiptUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
          <FileImage className="h-3.5 w-3.5" /> Ficha
        </a>
      )}
      <span className="text-sm font-semibold tabular-nums">{money(h.amount)}</span>
      {h.canDecide && onConfirm && (
        <div className="flex gap-1.5">
          <Button size="sm" onClick={onConfirm} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />} Recibido
          </Button>
          <Button size="sm" variant="ghost" onClick={onReject} disabled={busy}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}
      {h.canCancel && !h.canDecide && onCancel && (
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancelar
        </Button>
      )}
    </div>
  );
}

type Preset = 'today' | 'week' | 'month' | 'lastMonth' | 'custom';
const PRESETS: { key: Preset; label: string }[] = [
  { key: 'today', label: 'Hoy' },
  { key: 'week', label: 'Esta semana' },
  { key: 'month', label: 'Este mes' },
  { key: 'lastMonth', label: 'Mes pasado' },
  { key: 'custom', label: 'Otras fechas' },
];

function presetRange(p: Exclude<Preset, 'custom'>): { from: string; to: string } {
  const today = dayKeyMx();
  if (p === 'today') return { from: today, to: today };
  if (p === 'week') {
    const dow = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 = domingo
    return { from: shiftDay(today, -((dow + 6) % 7)), to: today };
  }
  const monthStart = `${today.slice(0, 8)}01`;
  if (p === 'month') return { from: monthStart, to: today };
  const lastEnd = shiftDay(monthStart, -1);
  return { from: `${lastEnd.slice(0, 8)}01`, to: lastEnd };
}

/** Corte de caja: resumen del periodo y descarga en Excel o PDF. */
function CashReportDialog({ box, onClose }: { box: CashBoxDTO | null; onClose: () => void }) {
  const [preset, setPreset] = useState<Preset>('month');
  const [range, setRange] = useState(() => presetRange('month'));
  const [report, setReport] = useState<CashReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<'csv' | 'pdf' | null>(null);

  useEffect(() => {
    if (!box) return;
    setPreset('month');
    setRange(presetRange('month'));
  }, [box]);

  useEffect(() => {
    if (!box) return;
    let alive = true;
    setLoading(true);
    setError(null);
    const q = new URLSearchParams({ boxId: box.id, from: range.from, to: range.to });
    fetch(`/api/cash/report?${q}`, { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok) {
          setReport(null);
          setError(body.error || 'No se pudo generar el corte');
        } else setReport(body as CashReport);
      })
      .catch(() => alive && setError('No se pudo generar el corte'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [box, range.from, range.to]);

  const download = async (kind: 'csv' | 'pdf') => {
    if (!report) return;
    setDownloading(kind);
    try {
      const exp = await import('@/lib/cash-report-export');
      if (kind === 'csv') exp.downloadCashCsv(report);
      else await exp.downloadCashPdf(report);
    } catch {
      toast.error('No se pudo descargar');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <Dialog open={!!box} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Corte de caja</DialogTitle>
          <DialogDescription>{box ? (box.ownerName ? `${box.name} · ${box.ownerName}` : box.name) : ''}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <Button
                key={p.key}
                type="button"
                size="sm"
                variant={preset === p.key ? 'default' : 'outline'}
                className="h-8"
                onClick={() => {
                  setPreset(p.key);
                  if (p.key !== 'custom') setRange(presetRange(p.key));
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Desde</Label>
                <Input type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Hasta</Label>
                <Input type="date" value={range.to} min={range.from} max={dayKeyMx()} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} />
              </div>
            </div>
          )}

          {error ? (
            <p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">{error}</p>
          ) : !report || loading ? (
            <div className="grid grid-cols-2 gap-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-muted/60" />
              ))}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Stat label="Saldo inicial" value={money(report.opening)} />
                <Stat label="Saldo final" value={money(report.closing)} />
                <Stat label="Entradas" value={money(report.totalIn)} tone="emerald" />
                <Stat label="Salidas" value={money(report.totalOut)} tone="amber" />
              </div>
              <p className="text-xs text-muted-foreground">
                {report.rows.length} movimiento{report.rows.length === 1 ? '' : 's'} en el periodo
                {report.pending.length > 0 && ` · ${report.pending.length} entrega${report.pending.length === 1 ? '' : 's'} en camino`}
              </p>
            </>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" disabled={!report || loading || !!downloading} onClick={() => download('csv')}>
              {downloading === 'csv' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileSpreadsheet className="mr-1.5 h-4 w-4" />}
              Excel
            </Button>
            <Button disabled={!report || loading || !!downloading} onClick={() => download('pdf')}>
              {downloading === 'pdf' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileText className="mr-1.5 h-4 w-4" />}
              PDF
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RejectForm({ busy, onSubmit }: { busy: boolean; onSubmit: (note: string) => void }) {
  const [note, setNote] = useState('');
  return (
    <div className="space-y-3">
      <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="¿Por qué? (p. ej. faltan $200, no llegó el depósito)" />
      <Button variant="destructive" className="w-full" disabled={busy} onClick={() => onSubmit(note)}>
        {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Rechazar entrega
      </Button>
    </div>
  );
}

function HandoverDialog({ open, fromId, data, onClose, onDone }: { open: boolean; fromId: string | null; data: CashOverview; onClose: () => void; onDone: () => void }) {
  const sources = useMemo(() => data.boxes.filter((b) => b.available > 0 && (data.manager || b.mine)), [data]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  // Paso 2: resumen antes de entregar
  const [confirming, setConfirming] = useState(false);

  const box = data.boxes.find((b) => b.id === from);
  const destinations = data.destinations.filter((d) => d.id !== from);

  useEffect(() => {
    if (!open) return;
    const start = fromId ?? sources[0]?.id ?? '';
    setFrom(start);
    setAmount(String(data.boxes.find((b) => b.id === start)?.available ?? ''));
    setTo((cur) => (cur && cur !== start && data.destinations.some((d) => d.id === cur) ? cur : data.destinations.find((d) => d.id !== start)?.id ?? ''));
    setNote('');
    setFile(null);
    setConfirming(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fromId]);

  const submit = async () => {
    const n = Number(amount);
    if (!from || !to) return toast.error('Elige de dónde sale y a dónde va el efectivo');
    if (!(n > 0)) return toast.error('Escribe el monto');
    if (box && n > box.available + 0.009) return toast.error(`Solo puedes entregar ${money(box.available)}`);
    if (!confirming) {
      setConfirming(true);
      return;
    }
    const form = new FormData();
    form.set('fromAccountId', from);
    form.set('toAccountId', to);
    form.set('amount', String(n));
    if (note.trim()) form.set('note', note.trim());
    if (file) form.set('receipt', file);
    setSaving(true);
    const res = await fetch('/api/cash', { method: 'POST', body: form });
    const body = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return toast.error(body.error || 'No se pudo registrar la entrega');
    toast.success(body.status === 'CONFIRMED' ? 'Listo: el traspaso ya está en Bancos' : 'Entrega registrada: va en camino hasta que la confirmen');
    onDone();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Entregar efectivo</DialogTitle>
          <DialogDescription>
            {data.manager ? 'Se aplica de inmediato como traspaso en Bancos.' : 'Queda en camino hasta que quien administra el dinero confirme que lo recibió.'}
          </DialogDescription>
        </DialogHeader>
        {destinations.length === 0 ? (
          <p className="rounded-lg bg-amber-500/10 p-3 text-sm">
            No hay a dónde entregarlo: pide que den de alta la cuenta del banco o la caja de la oficina en Bancos.
          </p>
        ) : confirming ? (
          <div className="space-y-3">
            <PayoutSummary
              toKind="account"
              toLabel={data.manager ? 'Se pasa a' : 'Se entrega a (queda en camino hasta que lo confirmen)'}
              toName={data.destinations.find((d) => d.id === to)?.name ?? 'Cuenta'}
              lines={[{ account: box?.ownerName ? `Caja de ${box.ownerName}` : box?.name ?? 'Caja', amount: Number(amount) || 0, balance: box?.available, cash: true }]}
              extra={[note.trim() ? `Nota: ${note.trim()}` : '', file ? `Ficha adjunta: ${file.name}` : 'Sin foto de la ficha']}
            />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => setConfirming(false)} disabled={saving}>
                Volver
              </Button>
              <Button onClick={submit} disabled={saving}>
                {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />}
                Confirmar
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {sources.length > 1 && (
              <div className="space-y-1.5">
                <Label>De la caja</Label>
                <Select
                  value={from}
                  onValueChange={(v) => {
                    setFrom(v);
                    setAmount(String(data.boxes.find((b) => b.id === v)?.available ?? ''));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sources.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.ownerName ?? b.name} · {money(b.available)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>¿A dónde va?</Label>
              <Select value={to} onValueChange={setTo}>
                <SelectTrigger>
                  <SelectValue placeholder="Banco, tarjeta o caja de la oficina" />
                </SelectTrigger>
                <SelectContent>
                  {destinations.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.cash ? `💵 ${d.name}` : d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Monto</Label>
              <Input type="number" inputMode="decimal" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
              {box && <p className="text-xs text-muted-foreground">Disponible en la caja: {money(box.available)}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Nota (opcional)</Label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Folio de la ficha, a quién se lo entregaste…" />
            </div>
            <div className="space-y-1.5">
              <Label>Foto de la ficha de depósito (opcional)</Label>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground hover:bg-muted/50">
                <Paperclip className="h-4 w-4" />
                <span className="truncate">{file ? file.name : 'Elegir foto o PDF'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            <Button className="w-full" onClick={submit} disabled={saving}>
              <Send className="mr-1.5 h-4 w-4" />
              Continuar
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
