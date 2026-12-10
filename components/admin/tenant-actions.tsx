'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { Ban, CalendarPlus, Loader2, Pause, Pencil, Play, RefreshCw, Trash2, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/lib/toast';
import { BILLING_MODES, BILLING_MODE_LABELS, PAYMENT_METHODS, PAYMENT_METHOD_LABELS, STATUS_LABELS, SUBSCRIPTION_STATUSES, formatMoney } from '@/lib/plans';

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

const selectCls = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm';
const toInputDate = (iso: string | null) => (iso ? format(new Date(iso), 'yyyy-MM-dd') : '');
// Fecha del input a mediodia local: evita que cambie de dia por zona horaria
const fromInputDate = (v: string) => (v ? new Date(`${v}T12:00:00`).toISOString() : null);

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
    trialEndsAt: toInputDate(sub?.trialEndsAt ?? null),
    currentPeriodEnd: toInputDate(sub?.currentPeriodEnd ?? null),
    notes: sub?.notes ?? '',
  }));
  // Pago manual
  const [pay, setPay] = useState(() => ({
    amount: sub ? String(sub.price || '') : '',
    method: 'TRANSFER',
    paidAt: format(new Date(), 'yyyy-MM-dd'),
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
                <select className={selectCls} value={form.planId} onChange={(e) => setForm({ ...form, planId: e.target.value })}>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {formatMoney(p.priceMonthly, p.currency)}/mes{p.isActive ? '' : ' (inactivo)'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Estado</Label>
                <select className={selectCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  {SUBSCRIPTION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Cobro</Label>
                <select className={selectCls} value={form.billingMode} onChange={(e) => setForm({ ...form, billingMode: e.target.value })}>
                  {BILLING_MODES.map((m) => (
                    <option key={m} value={m}>
                      {BILLING_MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Periodo</Label>
                <select className={selectCls} value={form.interval} onChange={(e) => setForm({ ...form, interval: e.target.value })}>
                  <option value="MONTHLY">Mensual</option>
                  <option value="YEARLY" disabled={selectedPlan?.priceYearly == null && !form.priceOverride}>
                    Anual{selectedPlan?.priceYearly == null ? ' (el plan no tiene precio anual)' : ''}
                  </option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Precio especial (opcional)</Label>
                <Input type="number" min={0} step="0.01" placeholder="Precio del plan" value={form.priceOverride} onChange={(e) => setForm({ ...form, priceOverride: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Prueba hasta</Label>
                <Input type="date" value={form.trialEndsAt} onChange={(e) => setForm({ ...form, trialEndsAt: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label>Próximo cobro</Label>
                <Input type="date" value={form.currentPeriodEnd} onChange={(e) => setForm({ ...form, currentPeriodEnd: e.target.value })} />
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
                      trialEndsAt: fromInputDate(form.trialEndsAt),
                      currentPeriodEnd: fromInputDate(form.currentPeriodEnd),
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
              <Input type="date" value={pay.paidAt} onChange={(e) => setPay({ ...pay, paidAt: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Forma de pago</Label>
              <select className={selectCls} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                {PAYMENT_METHODS.filter((m) => m !== 'STRIPE').map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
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
                      paidAt: fromInputDate(pay.paidAt),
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
