'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Ban, CalendarPlus, Check, FileCheck2, Gift, Loader2, Pause, Pencil, Play, RefreshCw, Trash2, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
// En celular salen como hoja desde abajo
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DatePicker } from '@/components/ui/date-picker';
import { toast } from '@/lib/toast';
import { AI_PACK_SIZE, BILLING_MODES, BILLING_MODE_LABELS, PAYMENT_METHODS, PAYMENT_METHOD_LABELS, PLAN_ITEMS, STATUS_LABELS, SUBSCRIPTION_STATUSES, formatMoney, planItemLabel } from '@/lib/plans';
import { cn } from '@/lib/utils';

interface PlanOption {
  id: string;
  name: string;
  priceMonthly: number;
  priceYearly: number | null;
  currency: string;
  isActive: boolean;
}

interface SubInfo {
  planId: string | null;
  status: string;
  billingMode: string;
  interval: string;
  priceOverride: number | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  notes: string | null;
  hasStripe: boolean;
  price: number;
}

// Fecha elegida a mediodia local: evita que cambie de dia por zona horaria
const toNoonIso = (d: Date | null) => (d ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).toISOString() : null);
const toDate = (iso: string | null) => (iso ? new Date(iso) : null);

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: { error?: string; warning?: string | null; note?: string } }> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) toast.error(data.error || 'No se pudo guardar');
  return { ok: res.ok, data };
}

export function TenantActions({ tenantId, plans, sub }: { tenantId: string; plans: PlanOption[]; sub: SubInfo | null }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<'edit' | 'payment' | 'trial' | 'pause' | 'cancel' | null>(null);
  const [busy, setBusy] = useState(false);

  // Editar suscripcion
  const [form, setForm] = useState(() => ({
    planId: sub?.planId ?? plans.find((p) => p.isActive)?.id ?? '',
    status: sub?.status ?? 'ACTIVE',
    billingMode: sub?.billingMode ?? 'MANUAL',
    interval: sub?.interval ?? 'MONTHLY',
    priceOverride: sub?.priceOverride != null ? String(sub.priceOverride) : '',
    trialEndsAt: toDate(sub?.trialEndsAt ?? null),
    currentPeriodEnd: toDate(sub?.currentPeriodEnd ?? null),
    notes: sub?.notes ?? '',
  }));
  // Pago manual
  const [pay, setPay] = useState(() => ({
    amount: sub ? String(sub.price || '') : '',
    method: 'TRANSFER',
    paidAt: new Date() as Date | null,
    reference: '',
    notes: '',
    extendPeriod: true,
  }));
  const [trialDays, setTrialDays] = useState('7');
  const [pauseReason, setPauseReason] = useState('');

  const run = async (fn: () => Promise<{ ok: boolean; data: { warning?: string | null; note?: string } }>, okMsg: string) => {
    setBusy(true);
    const { ok, data } = await fn();
    setBusy(false);
    if (!ok) return;
    toast.success(okMsg);
    if (data.warning) toast.warning(data.warning);
    if (data.note) toast.message(data.note);
    setDialog(null);
    router.refresh();
  };

  const selectedPlan = plans.find((p) => p.id === form.planId);
  const paused = sub?.status === 'PAUSED';

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => setDialog('edit')}>
        <Pencil className="mr-1.5 h-4 w-4" /> {sub ? 'Editar suscripción' : 'Asignar plan'}
      </Button>
      {sub && (
        <>
          <Button variant="outline" size="sm" onClick={() => setDialog('payment')}>
            <Wallet className="mr-1.5 h-4 w-4" /> Registrar pago
          </Button>
          <Button variant="outline" size="sm" onClick={() => setDialog('trial')}>
            <CalendarPlus className="mr-1.5 h-4 w-4" /> Extender prueba
          </Button>
          {paused ? (
            <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700" disabled={busy} onClick={() => run(() => send(`/api/admin/tenants/${tenantId}`, 'PATCH', { action: 'resume' }), 'Cuenta reactivada')}>
              <Play className="mr-1.5 h-4 w-4" /> Reactivar
            </Button>
          ) : (
            <Button variant="outline" size="sm" className="text-amber-700" onClick={() => setDialog('pause')}>
              <Pause className="mr-1.5 h-4 w-4" /> Pausar
            </Button>
          )}
          {sub.status !== 'CANCELED' && (
            <Button variant="outline" size="sm" className="text-red-600" onClick={() => setDialog('cancel')}>
              <Ban className="mr-1.5 h-4 w-4" /> Cancelar
            </Button>
          )}
        </>
      )}

      {/* ── Editar / asignar ── */}
      <Dialog open={dialog === 'edit'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{sub ? 'Editar suscripción' : 'Asignar plan'}</DialogTitle>
            <DialogDescription>Los módulos y límites del plan se aplican en cuanto guardes.</DialogDescription>
          </DialogHeader>
          {plans.length === 0 ? (
            <p className="text-sm text-muted-foreground">Primero crea un plan en «Planes».</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Plan</Label>
                <Select value={form.planId} onValueChange={(v) => setForm({ ...form, planId: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Elige un plan" />
                  </SelectTrigger>
                  <SelectContent>
                    {plans.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} · {formatMoney(p.priceMonthly, p.currency)}/mes{p.isActive ? '' : ' (inactivo)'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Estado</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SUBSCRIPTION_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Cobro</Label>
                <Select value={form.billingMode} onValueChange={(v) => setForm({ ...form, billingMode: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BILLING_MODES.map((m) => (
                      <SelectItem key={m} value={m}>
                        {BILLING_MODE_LABELS[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Periodo</Label>
                <Select value={form.interval} onValueChange={(v) => setForm({ ...form, interval: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MONTHLY">Mensual</SelectItem>
                    <SelectItem value="YEARLY" disabled={selectedPlan?.priceYearly == null && !form.priceOverride}>
                      Anual{selectedPlan?.priceYearly == null ? ' (el plan no tiene precio anual)' : ''}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Precio especial (opcional)</Label>
                <Input type="number" min={0} step="0.01" placeholder="Precio del plan" value={form.priceOverride} onChange={(e) => setForm({ ...form, priceOverride: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Prueba hasta</Label>
                <DatePicker value={form.trialEndsAt} onChange={(d) => setForm({ ...form, trialEndsAt: d ?? null })} placeholder="Sin prueba" />
              </div>
              <div className="space-y-1.5">
                <Label>Próximo cobro</Label>
                <DatePicker value={form.currentPeriodEnd} onChange={(d) => setForm({ ...form, currentPeriodEnd: d ?? null })} placeholder="Sin fecha" />
                {form.currentPeriodEnd && (
                  <button type="button" className="text-[11px] text-muted-foreground hover:underline" onClick={() => setForm({ ...form, currentPeriodEnd: null })}>
                    Quitar fecha
                  </button>
                )}
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Notas internas</Label>
                <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Solo las ves tú" />
              </div>
              {sub?.hasStripe && (
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Tiene suscripción en Stripe: si cambias plan, periodo o precio, también se cambia allá (desde el siguiente cobro, sin prorrateo).
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Cancelar
            </Button>
            <Button
              disabled={busy || !form.planId}
              onClick={() =>
                run(
                  () =>
                    send(`/api/admin/tenants/${tenantId}`, 'PATCH', {
                      action: 'update',
                      planId: form.planId,
                      status: form.status,
                      billingMode: form.billingMode,
                      interval: form.interval,
                      priceOverride: form.priceOverride === '' ? null : Number(form.priceOverride),
                      trialEndsAt: toNoonIso(form.trialEndsAt),
                      currentPeriodEnd: toNoonIso(form.currentPeriodEnd),
                      notes: form.notes.trim() || null,
                    }),
                  'Suscripción guardada'
                )
              }
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Pago manual ── */}
      <Dialog open={dialog === 'payment'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar pago</DialogTitle>
            <DialogDescription>Para pagos por transferencia, efectivo u otro medio fuera de Stripe.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Monto</Label>
              <Input type="number" min={0} step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Fecha</Label>
              <DatePicker value={pay.paidAt} onChange={(d) => setPay({ ...pay, paidAt: d ?? null })} />
            </div>
            <div className="space-y-1.5">
              <Label>Forma de pago</Label>
              <Select value={pay.method} onValueChange={(v) => setPay({ ...pay, method: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.filter((m) => m !== 'STRIPE').map((m) => (
                    <SelectItem key={m} value={m}>
                      {PAYMENT_METHOD_LABELS[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Referencia</Label>
              <Input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} placeholder="Folio, rastreo…" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Nota</Label>
              <Input value={pay.notes} onChange={(e) => setPay({ ...pay, notes: e.target.value })} />
            </div>
            <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm sm:col-span-2">
              <span>
                Mover el próximo cobro un {sub?.interval === 'YEARLY' ? 'año' : 'mes'}
                <span className="block text-xs text-muted-foreground">Y reactiva la cuenta si esperaba este pago.</span>
              </span>
              <Switch checked={pay.extendPeriod} onCheckedChange={(v) => setPay({ ...pay, extendPeriod: v })} />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Cancelar
            </Button>
            <Button
              disabled={busy || !(Number(pay.amount) > 0) || !pay.paidAt}
              onClick={() =>
                run(
                  () =>
                    send(`/api/admin/tenants/${tenantId}/payments`, 'POST', {
                      amount: Number(pay.amount),
                      method: pay.method,
                      paidAt: toNoonIso(pay.paidAt),
                      reference: pay.reference.trim() || null,
                      notes: pay.notes.trim() || null,
                      extendPeriod: pay.extendPeriod,
                    }),
                  'Pago registrado'
                )
              }
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Registrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Extender prueba ── */}
      <Dialog open={dialog === 'trial'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Extender prueba</DialogTitle>
            <DialogDescription>Se suma a la fecha de fin (o desde hoy si ya terminó) y la cuenta pasa a «En prueba».</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Días</Label>
            <Input type="number" min={1} max={365} value={trialDays} onChange={(e) => setTrialDays(e.target.value)} />
          </div>
          <DialogFooter>
            <Button
              disabled={busy || !(Number(trialDays) >= 1)}
              onClick={() => run(() => send(`/api/admin/tenants/${tenantId}`, 'PATCH', { action: 'extend_trial', days: Number(trialDays) }), 'Prueba extendida')}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Extender
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Pausar ── */}
      <Dialog open={dialog === 'pause'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pausar la cuenta</DialogTitle>
            <DialogDescription>
              Nadie de la agencia podrá usar el sistema: solo verán su plan y cómo pagar. Sus datos no se borran.
              {sub?.hasStripe ? ' En Stripe se pausan los cobros.' : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Motivo (lo ven ellos)</Label>
            <Input value={pauseReason} onChange={(e) => setPauseReason(e.target.value)} placeholder="P. ej. falta de pago" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              No
            </Button>
            <Button
              className="bg-amber-600 hover:bg-amber-700"
              disabled={busy}
              onClick={() => run(() => send(`/api/admin/tenants/${tenantId}`, 'PATCH', { action: 'pause', reason: pauseReason.trim() || undefined }), 'Cuenta pausada')}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Pausar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Cancelar ── */}
      <Dialog open={dialog === 'cancel'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancelar la suscripción</DialogTitle>
            <DialogDescription>
              La agencia ya no podrá usar el sistema. Sus datos se conservan y puedes reactivarla después.
              {sub?.hasStripe ? ' La suscripción de Stripe se cancela y deja de cobrarse (esto no se puede deshacer allá).' : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              No
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => run(() => send(`/api/admin/tenants/${tenantId}`, 'PATCH', { action: 'cancel' }), 'Suscripción cancelada')}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Sí, cancelar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function DeletePaymentButton({ tenantId, paymentId }: { tenantId: string; paymentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      title="Borrar pago capturado por error"
      disabled={busy}
      className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
      onClick={async () => {
        if (!window.confirm('¿Borrar este pago? El próximo cobro no se mueve.')) return;
        setBusy(true);
        const { ok } = await send(`/api/admin/tenants/${tenantId}/payments?paymentId=${encodeURIComponent(paymentId)}`, 'DELETE');
        setBusy(false);
        if (ok) {
          toast.success('Pago borrado');
          router.refresh();
        }
      }}
    >
      <Trash2 className="h-4 w-4" />
    </button>
  );
}

export function RecomputeStorageButton({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
      onClick={async () => {
        setBusy(true);
        const { ok } = await send(`/api/admin/tenants/${tenantId}/storage`, 'POST');
        setBusy(false);
        if (ok) router.refresh();
      }}
    >
      <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} /> Recalcular
    </button>
  );
}

/**
 * Zona de peligro: eliminar la agencia por completo. Pide escribir el nombre exacto
 * y tu contraseña; el boton no se habilita hasta que el nombre coincide.
 */
export function DeleteTenantZone({
  tenantId,
  name,
  summary,
  hasStripe,
  protectedReason,
}: {
  tenantId: string;
  name: string;
  /** Lo que se va a borrar, para que se vea antes de confirmar. */
  summary: { label: string; value: string | number }[];
  hasStripe: boolean;
  /** Si no se puede eliminar (p. ej. es tu propia agencia), el motivo. */
  protectedReason?: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const nameOk = confirmName.trim() === name.trim();

  const reset = (v: boolean) => {
    setOpen(v);
    if (!v) {
      setConfirmName('');
      setPassword('');
    }
  };

  const submit = async () => {
    if (!nameOk || !password) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmName, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'No se pudo eliminar la agencia');
        return;
      }
      toast.success(`«${name}» se eliminó por completo`);
      if (data.stripeWarning) toast.warning(data.stripeWarning);
      setOpen(false);
      router.push('/admin/agencias');
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-red-200 bg-red-50/50 p-5 dark:border-red-500/30 dark:bg-red-500/5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-400">
            <AlertTriangle className="h-4 w-4" /> Zona de peligro
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Eliminar la agencia borra para siempre sus datos, usuarios, ventas, clientes, pagos y archivos. No se puede deshacer.
            Si solo quieres que deje de entrar, mejor <strong>pausa</strong> la cuenta.
          </p>
          {protectedReason && <p className="mt-2 text-sm font-medium text-amber-700 dark:text-amber-400">{protectedReason}</p>}
        </div>
        <Button variant="destructive" onClick={() => setOpen(true)} disabled={Boolean(protectedReason)}>
          <Trash2 className="mr-1.5 h-4 w-4" /> Eliminar agencia
        </Button>
      </div>

      <Dialog open={open} onOpenChange={reset}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-700 dark:text-red-400">
              <AlertTriangle className="h-5 w-5" /> Eliminar «{name}»
            </DialogTitle>
            <DialogDescription>Esto no se puede deshacer. Se borrará todo lo siguiente:</DialogDescription>
          </DialogHeader>

          <ul className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
            {summary.map((s) => (
              <li key={s.label} className="flex justify-between gap-2">
                <span className="text-muted-foreground">{s.label}</span>
                <span className="font-semibold tabular-nums">{s.value}</span>
              </li>
            ))}
          </ul>
          {hasStripe && <p className="text-xs text-muted-foreground">También se cancela su suscripción en Stripe para que no se le vuelva a cobrar.</p>}

          <div className="space-y-1.5">
            <Label>
              Escribe <span className="select-all font-mono font-semibold">{name}</span> para confirmar
            </Label>
            <Input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoComplete="off" disabled={busy} />
          </div>
          <div className="space-y-1.5">
            <Label>Tu contraseña</Label>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" disabled={busy} />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => reset(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={submit} disabled={!nameOk || !password || busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Trash2 className="mr-1.5 h-4 w-4" />}
              Eliminar para siempre
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Regalar modulos o funciones (p. ej. la pagina web) a una agencia sin cambiarle el plan. */
export function ExtrasButton({ tenantId, planModules, extras }: { tenantId: string; planModules: string[]; extras: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>(extras);
  const available = PLAN_ITEMS.filter((m) => !planModules.includes(m));

  const toggle = (m: string) => setSelected((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m]));

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'extras', extraModules: selected.filter((m) => available.includes(m)) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      toast.success('Funciones extra guardadas');
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setSelected(extras); setOpen(true); }}>
        <Gift className="mr-1 h-3.5 w-3.5" /> Funciones extra{extras.length ? ` (${extras.length})` : ''}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Funciones extra</DialogTitle>
            <DialogDescription>Regálale algo que su plan no trae, sin cambiarle el plan ni el precio. Se aplica en unos segundos.</DialogDescription>
          </DialogHeader>
          {available.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Su plan ya incluye todo.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {available.map((m) => {
                const on = selected.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggle(m)}
                    className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors', on ? 'border-violet-500 bg-violet-50 text-foreground dark:bg-violet-500/10' : 'text-muted-foreground hover:bg-muted')}
                  >
                    <span className={cn('flex h-4 w-4 items-center justify-center rounded border', on ? 'border-violet-600 bg-violet-600 text-white' : 'border-input')}>
                      {on && <Check className="h-3 w-3" />}
                    </span>
                    {planItemLabel(m)}
                  </button>
                );
              })}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={busy || available.length === 0}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Poner, cambiar o quitar el descuento de una agencia (sin fecha = para siempre). */
export function DiscountButton({ tenantId, current }: { tenantId: string; current: { type: 'PERCENT' | 'AMOUNT'; value: number; endsAt: string | null } | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState<'PERCENT' | 'AMOUNT'>(current?.type ?? 'PERCENT');
  const [value, setValue] = useState(current ? String(current.value) : '10');
  const [endsAt, setEndsAt] = useState<Date | null>(toDate(current?.endsAt ?? null));

  const send = async (remove: boolean) => {
    const v = Number(value);
    if (!remove && !(v > 0)) return toast.error('Escribe el descuento');
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          remove
            ? { action: 'discount', discountType: null, discountValue: null, discountEndsAt: null }
            : { action: 'discount', discountType: type, discountValue: v, discountEndsAt: toNoonIso(endsAt) }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      toast.success(remove ? 'Descuento quitado' : 'Descuento guardado');
      if (data.warning) toast.warning(data.warning);
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setOpen(true)}>
        <Pencil className="mr-1 h-3 w-3" /> {current ? 'Cambiar' : 'Dar descuento'}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Descuento de la agencia</DialogTitle>
            <DialogDescription>Se aplica sobre su precio normal. Al llegar la fecha vuelve solo al precio normal (y se le avisa una semana antes).</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Tipo</Label>
              <Select value={type} onValueChange={(v) => setType(v as 'PERCENT' | 'AMOUNT')}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PERCENT">Porcentaje (%)</SelectItem>
                  <SelectItem value="AMOUNT">Cantidad fija ($)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{type === 'PERCENT' ? 'Porcentaje' : 'Cantidad'}</Label>
              <Input type="number" min={0} step="any" value={value} onChange={(e) => setValue(e.target.value)} />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label>Hasta (vacío = para siempre)</Label>
              <DatePicker value={endsAt} onChange={(d) => setEndsAt(d ?? null)} placeholder="Para siempre" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            {current && (
              <Button variant="outline" className="text-red-600" onClick={() => send(true)} disabled={busy}>
                Quitar descuento
              </Button>
            )}
            <Button onClick={() => send(false)} disabled={busy}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// Extras contratados aparte del plan: suben su limite y se suman a su mensualidad.
const ADDONS = {
  users: { title: 'Usuarios extra', unit: 'usuario', units: 'usuarios', priceLabel: 'Precio por usuario / mes', suggested: 300, max: 500, action: 'seats', qtyKey: 'extraUsers', priceKey: 'extraUserPrice', perUnit: 1 },
  storage: { title: 'Espacio extra (GB)', unit: 'GB', units: 'GB', priceLabel: 'Precio por GB / mes', suggested: 50, max: 10_000, action: 'storage', qtyKey: 'extraStorageGb', priceKey: 'extraStoragePrice', perUnit: 1 },
  ai: { title: `Pilo IA extra (paquetes de ${AI_PACK_SIZE} usos)`, unit: 'paquete', units: 'paquetes', priceLabel: 'Precio por paquete / mes', suggested: 99, max: 1_000, action: 'ai', qtyKey: 'extraAiPacks', priceKey: 'extraAiPackPrice', perUnit: AI_PACK_SIZE },
} as const;

/** Agregar o quitar usuarios o GB extra a una agencia, con su propio precio. */
export function AddonButton({
  kind,
  tenantId,
  qty,
  unitPrice,
  planAmount,
  currency,
  yearly,
}: {
  kind: keyof typeof ADDONS;
  tenantId: string;
  qty: number;
  unitPrice: number;
  /** Lo que trae el plan (usuarios o GB); null = sin limite */
  planAmount: number | null;
  currency: string;
  yearly: boolean;
}) {
  const cfg = ADDONS[kind];
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(String(qty));
  const [price, setPrice] = useState(String(unitPrice || cfg.suggested));
  const n = Math.min(cfg.max, Math.max(0, Math.round(Number(count) || 0)));
  const each = Math.max(0, Number(price) || 0);
  const total = n * each;
  const fmtAmount = (v: number) => (kind === 'storage' ? `${+v.toFixed(1)} GB` : kind === 'ai' ? `${v.toLocaleString('es-MX')} usos` : `${v} usuarios`);

  const send = async (q: number) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: cfg.action, [cfg.qtyKey]: q, [cfg.priceKey]: each }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      toast.success(q > 0 ? `${cfg.title}: ${q} ${q === 1 ? cfg.unit : cfg.units}` : `${cfg.title}: quitado`);
      if (data.warning) toast.warning(data.warning);
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setOpen(true)}>
        <Pencil className="mr-1 h-3 w-3" /> {qty > 0 ? 'Cambiar' : 'Agregar'}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{cfg.title}</DialogTitle>
            <DialogDescription>Se suman al límite de su plan y a su cobro{yearly ? ' (x12 porque paga anual)' : ' mensual'}. El descuento de la agencia no aplica a los extras.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Cantidad ({cfg.units})</Label>
              <Input type="number" min={0} max={cfg.max} step={1} value={count} onChange={(e) => setCount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>{cfg.priceLabel}</Label>
              <Input type="number" min={0} step="any" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
          </div>
          <div className="rounded-lg bg-muted/60 p-3 text-sm">
            <p>
              Límite: <b>{planAmount != null ? `${fmtAmount(planAmount)} del plan + ${fmtAmount(n * cfg.perUnit)} = ${fmtAmount(planAmount + n * cfg.perUnit)}${kind === 'ai' ? ' al mes' : ''}` : 'Sin límite (el plan no tiene tope)'}</b>
            </p>
            <p>
              Se suma: <b>{formatMoney(total, currency)}</b> al mes{yearly && total > 0 ? ` (${formatMoney(total * 12, currency)} al año)` : ''}
            </p>
          </div>
          <DialogFooter className="gap-2">
            {qty > 0 && (
              <Button variant="outline" className="text-red-600" onClick={() => send(0)} disabled={busy}>
                Quitar
              </Button>
            )}
            <Button onClick={() => send(n)} disabled={busy}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Adjuntar la factura (folio + link) a un pago. */
export function InvoiceButton({ tenantId, paymentId, folio, url, compact }: { tenantId: string; paymentId: string; folio: string | null; url: string | null; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState(folio ?? '');
  const [u, setU] = useState(url ?? '');

  const send = async (remove: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}/payments`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentId, invoiceFolio: remove ? null : f.trim() || null, invoiceUrl: remove ? null : u.trim() || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      toast.success(remove ? 'Factura quitada' : folio ? 'Factura actualizada' : 'Factura adjuntada: la agencia ya fue avisada');
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        size="sm"
        variant={folio ? 'ghost' : 'outline'}
        className={cn('h-7 px-2 text-xs', folio ? 'text-emerald-700 dark:text-emerald-400' : 'border-amber-300 text-amber-700 dark:text-amber-300')}
        onClick={() => {
          setF(folio ?? '');
          setU(url ?? '');
          setOpen(true);
        }}
      >
        <FileCheck2 className="mr-1 h-3.5 w-3.5" />
        {folio ? (compact ? 'Facturado' : `Folio ${folio}`) : 'Adjuntar factura'}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Factura del pago</DialogTitle>
            <DialogDescription>Emítela en tu sistema de facturación y pega aquí el folio y el link para descargarla. La agencia recibe el aviso.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Folio o UUID</Label>
              <Input value={f} onChange={(e) => setF(e.target.value)} placeholder="A-1024" maxLength={60} />
            </div>
            <div className="space-y-1.5">
              <Label>Link de la factura (PDF/XML, opcional)</Label>
              <Input value={u} onChange={(e) => setU(e.target.value)} placeholder="https://…" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            {folio && (
              <Button variant="outline" className="text-red-600" onClick={() => send(true)} disabled={busy}>
                Quitar
              </Button>
            )}
            <Button onClick={() => send(false)} disabled={busy || !f.trim()}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Sumar contactos de campañas a una agencia solo por este mes (regalo o pago por transferencia). */
export function CampaignCreditButton({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [contacts, setContacts] = useState('1000');
  const [amount, setAmount] = useState('');

  const save = async () => {
    const n = Math.round(Number(contacts));
    if (!Number.isFinite(n) || n < 1) return toast.error('Escribe cuántos contactos');
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'campaignCredit', contacts: n, amount: Number(amount) || 0 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      toast.success(`+${n.toLocaleString('es-MX')} contactos este mes`);
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setOpen(true)}>
        <Gift className="mr-1 h-3.5 w-3.5" /> Contactos extra
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Contactos extra de campañas</DialogTitle>
            <DialogDescription>Se suman solo a este mes. Si te pagaron por transferencia, anota el monto para tu control.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1">
              <Label>Contactos</Label>
              <Input type="number" min={1} value={contacts} onChange={(e) => setContacts(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Monto cobrado (opcional)</Label>
              <Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0 = regalo" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={busy}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Sumar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
