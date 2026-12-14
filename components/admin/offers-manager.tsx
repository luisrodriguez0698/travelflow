'use client';

import { useCallback, useEffect, useState } from 'react';
import { Ban, Check, Clock, Copy, Gift, Link2, Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { toast } from '@/lib/toast';
import { formatMoney } from '@/lib/plans';
import { OFFER_STATE_COLORS, OFFER_STATE_LABELS, discounted, discountText, offerState } from '@/lib/offer-math';
import { cn } from '@/lib/utils';

interface Offer {
  id: string;
  token: string;
  label: string | null;
  email: string | null;
  planId: string | null;
  plan: { id: string; name: string } | null;
  discountType: 'PERCENT' | 'AMOUNT';
  discountValue: number;
  trialDays: number | null;
  discountMonths: number | null;
  expiresAt: string;
  maxUses: number;
  uses: number;
  disabledAt: string | null;
  usedByTenantId: string | null;
  createdAt: string;
}

interface PlanOption {
  id: string;
  name: string;
  priceMonthly: number;
  currency: string;
  isActive: boolean;
}

const ANY_PLAN = '__any';
const FOREVER = '__forever';

const MONTHS = [
  { value: FOREVER, label: 'Siempre' },
  { value: '1', label: '1 mes' },
  { value: '2', label: '2 meses' },
  { value: '3', label: '3 meses' },
  { value: '6', label: '6 meses' },
  { value: '12', label: '12 meses' },
];

const DURATIONS = [
  { value: '20', label: '20 minutos' },
  { value: '60', label: '1 hora' },
  { value: '240', label: '4 horas' },
  { value: '1440', label: '24 horas' },
  { value: '4320', label: '3 días' },
  { value: '10080', label: '7 días' },
];

interface Form {
  label: string;
  email: string;
  planId: string;
  discountType: 'PERCENT' | 'AMOUNT';
  discountValue: string;
  trialDays: string;
  months: string;
  minutes: string;
  maxUses: string;
}

const EMPTY: Form = {
  label: '',
  email: '',
  planId: ANY_PLAN,
  discountType: 'PERCENT',
  discountValue: '10',
  trialDays: '',
  months: '3',
  minutes: '20',
  maxUses: '1',
};

const pad = (n: number) => String(n).padStart(2, '0');
function timeLeft(ms: number) {
  if (ms <= 0) return 'vencido';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h}:${pad(m)}:${pad(s % 60)}`;
  return `${pad(m)}:${pad(s % 60)}`;
}

const linkFor = (token: string) => `${window.location.origin}/register?oferta=${token}`;

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success('Enlace copiado');
  } catch {
    toast.error('No se pudo copiar; selecciónalo a mano');
  }
}

/** Enlaces de registro con descuento: se crean, se copian y se pueden desactivar. */
export function OffersManager() {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [dialog, setDialog] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<Offer | null>(null);

  const load = useCallback(async () => {
    const [o, p] = await Promise.all([
      fetch('/api/admin/offers').then((r) => (r.ok ? r.json() : { offers: [] })),
      fetch('/api/admin/plans').then((r) => (r.ok ? r.json() : { plans: [] })),
    ]);
    setOffers(o.offers ?? []);
    setPlans((p.plans ?? []).filter((x: PlanOption) => x.isActive));
  }, []);

  useEffect(() => {
    load().catch(() => setOffers([]));
  }, [load]);

  // Reloj para las cuentas regresivas
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const openNew = () => {
    setForm(EMPTY);
    setCreated(null);
    setDialog(true);
  };

  const save = async () => {
    const value = Number(form.discountValue);
    if (!value || value <= 0) return toast.error('Escribe el descuento');
    setSaving(true);
    try {
      const res = await fetch('/api/admin/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: form.label.trim() || null,
          email: form.email.trim() || null,
          planId: form.planId === ANY_PLAN ? null : form.planId,
          discountType: form.discountType,
          discountValue: value,
          trialDays: form.trialDays.trim() === '' ? null : Number(form.trialDays),
          discountMonths: form.months === FOREVER ? null : Number(form.months),
          minutes: Number(form.minutes),
          maxUses: Number(form.maxUses) || 1,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo crear el enlace');
      setCreated(data.offer);
      copy(linkFor(data.offer.token));
      load();
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (o: Offer) => {
    const disabled = !o.disabledAt;
    const res = await fetch(`/api/admin/offers/${o.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ disabled }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(data.error || 'No se pudo actualizar');
    toast.success(disabled ? 'Enlace desactivado: ya no funciona' : 'Enlace reactivado');
    load();
  };

  const remove = async (o: Offer) => {
    if (!window.confirm(`¿Eliminar el enlace${o.label ? ` «${o.label}»` : ''}? Si alguien lo tiene abierto, dejará de funcionar.`)) return;
    const res = await fetch(`/api/admin/offers/${o.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(data.error || 'No se pudo eliminar');
    toast.success('Enlace eliminado');
    load();
  };

  const previewPlan = plans.find((p) => p.id === form.planId) ?? plans[0];
  const previewValue = Number(form.discountValue) || 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Enlaces con descuento</h1>
          <p className="text-sm text-muted-foreground">
            Crea un enlace de registro para una persona, con descuento y tiempo límite. Al usarse o vencer deja de funcionar.
          </p>
        </div>
        <Button onClick={openNew} disabled={plans.length === 0}>
          <Plus className="mr-1.5 h-4 w-4" /> Nuevo enlace
        </Button>
      </div>

      {!offers ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : plans.length === 0 && offers.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          Primero crea un plan activo en Planes.
        </div>
      ) : offers.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          <Link2 className="mx-auto mb-2 h-8 w-8 opacity-40" />
          Aún no has creado enlaces.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="divide-y">
            {offers.map((o) => {
              const state = offerState(o, new Date(now));
              const ms = new Date(o.expiresAt).getTime() - now;
              return (
                <div key={o.id} className={cn('flex flex-wrap items-center gap-3 p-4', state !== 'active' && 'opacity-70')}>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white">
                    <Gift className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{o.label || 'Sin nombre'}</span>
                      <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', OFFER_STATE_COLORS[state])}>{OFFER_STATE_LABELS[state]}</span>
                    </div>
                    <p className="break-words text-sm text-muted-foreground">
                      {discountText(o)} · {o.plan ? `plan ${o.plan.name}` : 'cualquier plan'}
                      {o.trialDays != null ? ` · ${o.trialDays} días de prueba` : ''}
                      {o.email ? ` · solo ${o.email}` : ''}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Usos {o.uses}/{o.maxUses}
                      {o.usedByTenantId && (
                        <>
                          {' · '}
                          <a href={`/admin/agencias/${o.usedByTenantId}`} className="text-primary hover:underline">
                            ver agencia
                          </a>
                        </>
                      )}
                    </p>
                  </div>
                  {state === 'active' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-mono text-xs font-semibold tabular-nums">
                      <Clock className="h-3 w-3" /> {timeLeft(ms)}
                    </span>
                  )}
                  <div className="ml-auto flex gap-1">
                    {state === 'active' && (
                      <Button size="sm" variant="outline" onClick={() => copy(linkFor(o.token))}>
                        <Copy className="mr-1.5 h-3.5 w-3.5" /> Copiar
                      </Button>
                    )}
                    {(state === 'active' || state === 'disabled') && (
                      <Button size="sm" variant="ghost" onClick={() => toggle(o)} title={o.disabledAt ? 'Reactivar' : 'Desactivar'}>
                        {o.disabledAt ? <RotateCcw className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-red-600" onClick={() => remove(o)} title="Eliminar">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogContent className="max-w-lg">
          {created ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Check className="h-5 w-5 text-emerald-600" /> Enlace listo
                </DialogTitle>
                <DialogDescription>Ya se copió. Envíalo a la persona; vence en {timeLeft(new Date(created.expiresAt).getTime() - now)}.</DialogDescription>
              </DialogHeader>
              <div className="flex gap-2">
                <Input readOnly value={linkFor(created.token)} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
                <Button variant="outline" onClick={() => copy(linkFor(created.token))}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
              <DialogFooter>
                <Button onClick={() => setDialog(false)}>Listo</Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Nuevo enlace con descuento</DialogTitle>
                <DialogDescription>Solo funciona durante el tiempo que elijas y las veces que indiques.</DialogDescription>
              </DialogHeader>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Para quién (nota interna)</Label>
                  <Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Agencia Viajes del Sur" maxLength={80} />
                </div>

                <div className="space-y-1.5">
                  <Label>Tipo de descuento</Label>
                  <Select value={form.discountType} onValueChange={(v) => setForm({ ...form, discountType: v as Form['discountType'] })}>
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
                  <Label>{form.discountType === 'PERCENT' ? 'Porcentaje' : 'Cantidad'}</Label>
                  <Input
                    type="number"
                    min={0}
                    max={form.discountType === 'PERCENT' ? 100 : undefined}
                    step="any"
                    value={form.discountValue}
                    onChange={(e) => setForm({ ...form, discountValue: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label>¿Por cuánto tiempo aplica el descuento?</Label>
                  <Select value={form.months} onValueChange={(v) => setForm({ ...form, months: v })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MONTHS.map((m) => (
                        <SelectItem key={m.value} value={m.value}>
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">Cuenta desde su primer pago (después de la prueba). Al terminar, paga el precio normal y se le avisa una semana antes.</p>
                </div>

                <div className="space-y-1.5">
                  <Label>Plan</Label>
                  <Select value={form.planId} onValueChange={(v) => setForm({ ...form, planId: v })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ANY_PLAN}>Cualquier plan</SelectItem>
                      {plans.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Vence en</Label>
                  <Select value={form.minutes} onValueChange={(v) => setForm({ ...form, minutes: v })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DURATIONS.map((d) => (
                        <SelectItem key={d.value} value={d.value}>
                          {d.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Solo para este correo (opcional)</Label>
                  <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="persona@agencia.com" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label>Días de prueba</Label>
                    <Input type="number" min={0} value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} placeholder="Del plan" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Usos</Label>
                    <Input type="number" min={1} max={100} value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} />
                  </div>
                </div>
              </div>

              {previewPlan && previewValue > 0 && (
                <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                  {previewPlan.name}: <span className="text-muted-foreground line-through">{formatMoney(previewPlan.priceMonthly, previewPlan.currency)}</span>{' '}
                  <span className="font-semibold text-emerald-600">
                    {formatMoney(discounted(previewPlan.priceMonthly, { discountType: form.discountType, discountValue: previewValue }), previewPlan.currency)}
                  </span>{' '}
                  al mes{form.months === FOREVER ? ', siempre.' : <>{` durante ${form.months} ${form.months === '1' ? 'mes' : 'meses'}; después `}{formatMoney(previewPlan.priceMonthly, previewPlan.currency)}.</>}
                </div>
              )}

              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(false)}>
                  Cancelar
                </Button>
                <Button onClick={save} disabled={saving}>
                  {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Link2 className="mr-1.5 h-4 w-4" />}
                  Crear y copiar
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
