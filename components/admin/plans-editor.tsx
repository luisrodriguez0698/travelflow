'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Eye, EyeOff, Loader2, Pencil, Plus, Star, Tag, Trash2, X } from 'lucide-react';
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
import { toast } from '@/lib/toast';
import { CAMPAIGN_PACK_SIZE } from '@/lib/campaigns-shared';
import { activePromo, asBadgeStyle, BADGE_STYLES, BADGE_STYLE_LABELS, CORE_MODULES, AI_PLAN_ITEM, INBOX_PLAN_ITEM, FEATURE_LABELS, MODULE_LABELS, OPTIONAL_MODULES, PLAN_FEATURES, PLAN_ITEMS, formatMoney, planItemLabel, type BadgeStyle } from '@/lib/plans';
import { PlanBadge } from '@/components/billing/plan-badge';
import { cn } from '@/lib/utils';
import { checkRequired } from '@/lib/required-fields';
import { DayInput } from '@/components/ui/day-input';

interface Plan {
  id: string;
  name: string;
  description: string | null;
  priceMonthly: number;
  priceYearly: number | null;
  currency: string;
  trialDays: number;
  modules: string[];
  maxUsers: number | null;
  maxStorageMb: number | null;
  maxFileMb: number | null;
  maxWaMessages: number | null;
  maxAiRequests: number | null;
  maxCampaignContacts: number | null;
  campaignPackPrice?: number | null;
  features: string[];
  isActive: boolean;
  isPublic: boolean;
  highlighted: boolean;
  badge: string | null;
  badgeStyle: string;
  sortOrder: number;
  compareAtPrice: number | null;
  promoLabel: string | null;
  promoStartsAt: string | null;
  promoEndsAt: string | null;
  _count: { subscriptions: number };
}

// Formulario: numeros como texto ('' = sin limite / sin precio anual)
interface Form {
  name: string;
  description: string;
  priceMonthly: string;
  priceYearly: string;
  currency: string;
  trialDays: string;
  modules: string[];
  maxUsers: string;
  maxStorageGb: string;
  maxFileMb: string;
  maxWaMessages: string;
  maxAiRequests: string;
  maxCampaignContacts: string;
  campaignPackPrice: string;
  features: string;
  isActive: boolean;
  isPublic: boolean;
  highlighted: boolean;
  badge: string;
  badgeStyle: BadgeStyle;
  sortOrder: string;
  compareAtPrice: string;
  promoLabel: string;
  promoStartsAt: string;
  promoEndsAt: string;
}

const EMPTY: Form = {
  name: '',
  description: '',
  priceMonthly: '',
  priceYearly: '',
  currency: 'MXN',
  trialDays: '14',
  modules: PLAN_ITEMS.filter((m) => m !== AI_PLAN_ITEM),
  maxUsers: '5',
  maxStorageGb: '2',
  maxFileMb: '10',
  maxWaMessages: '100',
  maxAiRequests: '300',
  maxCampaignContacts: '',
  campaignPackPrice: '',
  features: '',
  isActive: true,
  isPublic: true,
  highlighted: false,
  badge: '',
  badgeStyle: 'slate',
  sortOrder: '0',
  compareAtPrice: '',
  promoLabel: '',
  promoStartsAt: '',
  promoEndsAt: '',
};

// Fechas de la promo como dia en hora de Mexico (UTC-6)
const mxDay = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - 6 * 3600_000).toISOString().slice(0, 10) : '');

const toForm = (p: Plan): Form => ({
  name: p.name,
  description: p.description ?? '',
  priceMonthly: String(p.priceMonthly),
  priceYearly: p.priceYearly != null ? String(p.priceYearly) : '',
  currency: p.currency,
  trialDays: String(p.trialDays),
  modules: p.modules,
  maxUsers: p.maxUsers != null ? String(p.maxUsers) : '',
  maxStorageGb: p.maxStorageMb != null ? String(+(p.maxStorageMb / 1024).toFixed(2)) : '',
  maxFileMb: p.maxFileMb != null ? String(p.maxFileMb) : '',
  maxWaMessages: p.maxWaMessages != null ? String(p.maxWaMessages) : '',
  maxAiRequests: p.maxAiRequests != null ? String(p.maxAiRequests) : '',
  maxCampaignContacts: p.maxCampaignContacts != null ? String(p.maxCampaignContacts) : '',
  campaignPackPrice: p.campaignPackPrice != null ? String(p.campaignPackPrice) : '',
  features: p.features.join('\n'),
  isActive: p.isActive,
  isPublic: p.isPublic,
  highlighted: p.highlighted,
  badge: p.badge ?? '',
  badgeStyle: asBadgeStyle(p.badgeStyle),
  sortOrder: String(p.sortOrder),
  compareAtPrice: p.compareAtPrice != null ? String(p.compareAtPrice) : '',
  promoLabel: p.promoLabel ?? '',
  promoStartsAt: mxDay(p.promoStartsAt),
  promoEndsAt: mxDay(p.promoEndsAt),
});

const intOrNull = (v: string) => (v.trim() === '' ? null : Math.round(Number(v)));

function toPayload(f: Form) {
  return {
    name: f.name.trim(),
    description: f.description.trim() || null,
    priceMonthly: Number(f.priceMonthly) || 0,
    priceYearly: f.priceYearly.trim() === '' ? null : Number(f.priceYearly),
    currency: f.currency,
    trialDays: Math.max(0, Math.round(Number(f.trialDays) || 0)),
    modules: f.modules,
    maxUsers: intOrNull(f.maxUsers),
    maxStorageMb: f.maxStorageGb.trim() === '' ? null : Math.max(1, Math.round(Number(f.maxStorageGb) * 1024)),
    maxFileMb: intOrNull(f.maxFileMb),
    maxWaMessages: intOrNull(f.maxWaMessages),
    maxAiRequests: intOrNull(f.maxAiRequests),
    maxCampaignContacts: intOrNull(f.maxCampaignContacts),
    campaignPackPrice: f.campaignPackPrice.trim() === '' ? null : Math.max(1, Number(f.campaignPackPrice) || 1),
    features: f.features
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
    isActive: f.isActive,
    isPublic: f.isPublic,
    highlighted: f.highlighted,
    badge: f.badge.trim() || null,
    badgeStyle: f.badgeStyle,
    sortOrder: Math.max(0, Math.round(Number(f.sortOrder) || 0)),
    compareAtPrice: f.compareAtPrice.trim() === '' ? null : Math.max(0, Number(f.compareAtPrice) || 0),
    promoLabel: f.promoLabel.trim() || null,
    promoStartsAt: f.promoStartsAt ? `${f.promoStartsAt}T00:00:00-06:00` : null,
    promoEndsAt: f.promoEndsAt ? `${f.promoEndsAt}T23:59:59-06:00` : null,
  };
}

/** Estado de la promo en la tarjeta del admin: activa, programada o vencida. */
function PromoLine({ plan }: { plan: Plan }) {
  if (plan.compareAtPrice == null || plan.compareAtPrice <= plan.priceMonthly) return null;
  const promo = activePromo(plan);
  const day = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' });
  const upcoming = !promo && plan.promoStartsAt && new Date(plan.promoStartsAt) > new Date();
  const status = promo
    ? plan.promoEndsAt ? `hasta ${day(plan.promoEndsAt)}` : 'siempre'
    : upcoming && plan.promoStartsAt ? `programada ${day(plan.promoStartsAt)}` : 'vencida';
  return (
    <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-muted-foreground line-through">{formatMoney(plan.compareAtPrice, plan.currency)}</span>
      <span className={cn('rounded-full px-2 py-0.5 font-semibold', promo ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' : 'bg-muted text-muted-foreground')}>
        {plan.promoLabel || 'Promo'} · {status}
      </span>
    </p>
  );
}

const limitText = (n: number | null, unit = '') => (n == null ? 'Sin límite' : `${n}${unit}`);

export function PlansEditor() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/plans', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (res.ok) setPlans(data.plans);
    else toast.error(data.error || 'No se pudieron cargar los planes');
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const open = (p: Plan | 'new') => {
    setEditing(p);
    setForm(p === 'new' ? { ...EMPTY, sortOrder: String(plans?.length ?? 0) } : toForm(p));
  };

  const save = async () => {
    if (!checkRequired()) return;
    if (!editing) return;
    setSaving(true);
    const isNew = editing === 'new';
    const res = await fetch(isNew ? '/api/admin/plans' : `/api/admin/plans/${editing.id}`, {
      method: isNew ? 'POST' : 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toPayload(form)),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
    toast.success(isNew ? 'Plan creado' : 'Plan guardado');
    setEditing(null);
    load();
  };

  const remove = async (p: Plan) => {
    if (!window.confirm(`¿Eliminar el plan «${p.name}»?`)) return;
    const res = await fetch(`/api/admin/plans/${p.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(data.error || 'No se pudo eliminar');
    toast.success('Plan eliminado');
    load();
  };

  const toggleModule = (m: string) =>
    setForm((f) => ({ ...f, modules: f.modules.includes(m) ? f.modules.filter((x) => x !== m) : [...f.modules, m] }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Planes</h1>
          <p className="text-sm text-muted-foreground">
            Lo que vendes. Los planes activos y visibles salen en la página de NIIX y en el registro, en este orden.
          </p>
        </div>
        <Button onClick={() => open('new')}>
          <Plus className="mr-1.5 h-4 w-4" /> Nuevo plan
        </Button>
      </div>

      {!plans ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : plans.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          Aún no hay planes. Mientras no haya ninguno, el registro funciona como antes y la página no muestra precios.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => (
            <div key={p.id} className={cn('flex flex-col rounded-xl border bg-card p-5 shadow-sm', p.highlighted && 'border-indigo-400 ring-2 ring-indigo-400/30', !p.isActive && 'opacity-60')}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-1.5 text-lg font-semibold">
                    {p.name}
                    {p.highlighted && <Star className="h-4 w-4 fill-amber-400 text-amber-400" />}
                  </h2>
                  <PlanBadge name={p.name} badgeStyle={asBadgeStyle(p.badgeStyle)} size="xs" className="mr-1" />
                  {p.badge && <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">{p.badge}</span>}
                </div>
                <div className="flex gap-1">
                  <button type="button" onClick={() => open(p)} className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" title="Editar">
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => remove(p)} className="rounded p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600" title="Eliminar">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <PromoLine plan={p} />
              <p className="mt-2 text-2xl font-bold">
                {formatMoney(p.priceMonthly, p.currency)}
                <span className="text-sm font-normal text-muted-foreground">/mes</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {p.priceYearly != null ? `${formatMoney(p.priceYearly, p.currency)}/año` : 'Sin opción anual'} · {p.trialDays > 0 ? `${p.trialDays} días de prueba` : 'Sin prueba'}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                <span className={cn('flex items-center gap-1 rounded-full px-2 py-0.5', p.isActive ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-muted')}>
                  {p.isActive ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />} {p.isActive ? 'Activo' : 'Inactivo'}
                </span>
                <span className="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5">
                  {p.isPublic ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />} {p.isPublic ? 'Visible en la página' : 'Privado'}
                </span>
                <span className="rounded-full bg-muted px-2 py-0.5">{p._count.subscriptions} agencia(s)</span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">
                <div className="rounded-lg bg-muted/50 p-2">
                  <dt className="text-muted-foreground">Usuarios</dt>
                  <dd className="font-semibold">{limitText(p.maxUsers)}</dd>
                </div>
                <div className="rounded-lg bg-muted/50 p-2">
                  <dt className="text-muted-foreground">Espacio</dt>
                  <dd className="font-semibold">{p.maxStorageMb == null ? 'Sin límite' : `${+(p.maxStorageMb / 1024).toFixed(2)} GB`}</dd>
                </div>
                <div className="rounded-lg bg-muted/50 p-2">
                  <dt className="text-muted-foreground">Por archivo</dt>
                  <dd className="font-semibold">{limitText(p.maxFileMb, ' MB')}</dd>
                </div>
                {p.modules.includes(INBOX_PLAN_ITEM) && (
                  <div className="rounded-lg bg-muted/50 p-2">
                    <dt className="text-muted-foreground">WhatsApp/mes</dt>
                    <dd className="font-semibold">{limitText(p.maxWaMessages)}</dd>
                  </div>
                )}
                {p.modules.includes(AI_PLAN_ITEM) && (
                  <div className="rounded-lg bg-muted/50 p-2">
                    <dt className="text-muted-foreground">Pilo IA/mes</dt>
                    <dd className="font-semibold">{limitText(p.maxAiRequests)}</dd>
                  </div>
                )}
                {p.modules.includes('campanas') && (
                  <div className="rounded-lg bg-muted/50 p-2">
                    <dt className="text-muted-foreground">Campañas/mes</dt>
                    <dd className="font-semibold">{limitText(p.maxCampaignContacts)}</dd>
                  </div>
                )}
              </dl>
              <div className="mt-3 flex flex-wrap gap-1">
                {PLAN_ITEMS.map((m) => (
                  <span key={m} className={cn('rounded px-1.5 py-0.5 text-[11px]', p.modules.includes(m) ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground line-through')}>
                    {planItemLabel(m)}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? 'Nuevo plan' : 'Editar plan'}</DialogTitle>
            <DialogDescription>
              Los cambios de módulos y límites aplican al momento a las agencias con este plan. Un cambio de precio aplica a las suscripciones nuevas; las de Stripe
              ya existentes conservan su precio (cámbialo en la agencia si quieres).
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Nombre *</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Profesional" />
            </div>
            <div className="space-y-1.5">
              <Label>Etiqueta (opcional)</Label>
              <Input value={form.badge} onChange={(e) => setForm({ ...form, badge: e.target.value })} placeholder="Más popular" maxLength={30} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Descripción corta</Label>
              <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Para agencias que ya venden todos los días" maxLength={300} />
            </div>

            <div className="space-y-1.5">
              <Label>Precio mensual *</Label>
              <Input type="number" min={0} step="0.01" value={form.priceMonthly} onChange={(e) => setForm({ ...form, priceMonthly: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Precio anual (vacío = sin opción anual)</Label>
              <Input type="number" min={0} step="0.01" value={form.priceYearly} onChange={(e) => setForm({ ...form, priceYearly: e.target.value })} />
            </div>
            <div className="space-y-3 rounded-xl border border-dashed border-rose-300 bg-rose-50/50 p-3 dark:border-rose-500/30 dark:bg-rose-500/5 sm:col-span-2">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-rose-700 dark:text-rose-300">
                <Tag className="h-4 w-4" /> Promoción (solo marketing)
              </p>
              <p className="text-xs text-muted-foreground">Se muestra el precio &quot;antes&quot; tachado junto al mensual. Se cobra siempre el precio mensual. Sin fechas = siempre activa; vacía el precio antes para quitarla.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Precio antes (tachado)</Label>
                  <Input type="number" min={0} step="0.01" value={form.compareAtPrice} onChange={(e) => setForm({ ...form, compareAtPrice: e.target.value })} placeholder="1800" />
                </div>
                <div className="space-y-1.5">
                  <Label>Etiqueta de la promo</Label>
                  <Input value={form.promoLabel} onChange={(e) => setForm({ ...form, promoLabel: e.target.value })} placeholder="Buen Fin · Precio de lanzamiento" maxLength={30} />
                </div>
                <div className="space-y-1.5">
                  <Label>Desde (opcional)</Label>
                  <DayInput compact clearable value={form.promoStartsAt} onChange={(v) => setForm({ ...form, promoStartsAt: v })} />
                </div>
                <div className="space-y-1.5">
                  <Label>Hasta (opcional)</Label>
                  <DayInput compact clearable min={form.promoStartsAt || undefined} value={form.promoEndsAt} onChange={(v) => setForm({ ...form, promoEndsAt: v })} />
                </div>
              </div>
              {form.compareAtPrice.trim() !== '' && Number(form.compareAtPrice) <= (Number(form.priceMonthly) || 0) && (
                <p className="text-xs font-medium text-amber-700 dark:text-amber-400">El precio antes debe ser mayor al mensual para que se muestre.</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Moneda</Label>
              <Select value={form.currency} onValueChange={(v) => setForm({ ...form, currency: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MXN">MXN (pesos)</SelectItem>
                  <SelectItem value="USD">USD (dólares)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Días de prueba (0 = paga desde el inicio)</Label>
              <Input type="number" min={0} max={365} value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} />
            </div>

            <div className="sm:col-span-2">
              <Label>Límites (vacío = sin límite)</Label>
              <div className="mt-1.5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">Usuarios</span>
                  <Input type="number" min={1} value={form.maxUsers} onChange={(e) => setForm({ ...form, maxUsers: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">Espacio total (GB)</span>
                  <Input type="number" min={0.1} step="0.1" value={form.maxStorageGb} onChange={(e) => setForm({ ...form, maxStorageGb: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">Por archivo (MB)</span>
                  <Input type="number" min={1} value={form.maxFileMb} onChange={(e) => setForm({ ...form, maxFileMb: e.target.value })} />
                </div>
              </div>
            </div>

            <div className="sm:col-span-2">
              <Label>Módulos incluidos</Label>
              <p className="mb-2 text-xs text-muted-foreground">Siempre incluidos: {CORE_MODULES.map((m) => MODULE_LABELS[m]).join(', ')}.</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {OPTIONAL_MODULES.map((m) => {
                  const on = form.modules.includes(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => toggleModule(m)}
                      className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors', on ? 'border-primary bg-primary/5 text-foreground' : 'text-muted-foreground hover:bg-muted')}
                    >
                      <span className={cn('flex h-4 w-4 items-center justify-center rounded border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>
                        {on && <Check className="h-3 w-3" />}
                      </span>
                      {MODULE_LABELS[m]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sm:col-span-2">
              <Label>Funciones extra</Label>
              <p className="mb-2 text-xs text-muted-foreground">Sin «Página web», la agencia no puede editar su sitio ni lo que sale en él (si ya tenía uno, sigue visible).</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {PLAN_FEATURES.map((m) => {
                  const on = form.modules.includes(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => toggleModule(m)}
                      className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors', on ? 'border-primary bg-primary/5 text-foreground' : 'text-muted-foreground hover:bg-muted')}
                    >
                      <span className={cn('flex h-4 w-4 items-center justify-center rounded border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>
                        {on && <Check className="h-3 w-3" />}
                      </span>
                      {FEATURE_LABELS[m]}
                    </button>
                  );
                })}
              </div>
              {form.modules.includes(AI_PLAN_ITEM) && (
                <div className="mt-3 flex flex-wrap items-end gap-3 rounded-xl border border-sky-200 bg-sky-50/60 p-3 dark:border-sky-500/30 dark:bg-sky-500/10">
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-sky-800 dark:text-sky-200">Usos de Pilo IA al mes</span>
                    <Input type="number" min={1} className="w-36" value={form.maxAiRequests} onChange={(e) => setForm({ ...form, maxAiRequests: e.target.value })} placeholder="Sin límite" />
                  </div>
                  <p className="min-w-[12rem] flex-1 text-xs text-sky-900/80 dark:text-sky-100/80">Cada sugerencia de Pilo cuenta 1. Se reinicia el día 1. Vacío = sin límite (cuidado: cada uso te cuesta en Claude).</p>
                </div>
              )}
              {form.modules.includes(INBOX_PLAN_ITEM) && (
                <div className="mt-3 flex flex-wrap items-end gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-500/30 dark:bg-emerald-500/10">
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-emerald-800 dark:text-emerald-200">Avisos automáticos de WhatsApp al mes</span>
                    <Input type="number" min={1} className="w-36" value={form.maxWaMessages} onChange={(e) => setForm({ ...form, maxWaMessages: e.target.value })} placeholder="Sin límite" />
                  </div>
                  <p className="min-w-[12rem] flex-1 text-xs text-emerald-900/80 dark:text-emerald-100/80">
                    Recordatorios de pago que salen solos desde el número de WhatsApp conectado en la Bandeja. Se reinicia el día 1 y no se acumula. Vacío = sin límite (cada mensaje te cuesta en Meta).
                  </p>
                </div>
              )}
              {form.modules.includes('campanas') && (
                <div className="mt-3 flex flex-wrap items-end gap-3 rounded-xl border border-violet-200 bg-violet-50/60 p-3 dark:border-violet-500/30 dark:bg-violet-500/10">
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-violet-800 dark:text-violet-200">Contactos de campañas al mes</span>
                    <Input type="number" min={1} className="w-36" value={form.maxCampaignContacts} onChange={(e) => setForm({ ...form, maxCampaignContacts: e.target.value })} placeholder="Sin límite" />
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-violet-800 dark:text-violet-200">Paquete extra de {CAMPAIGN_PACK_SIZE.toLocaleString('es-MX')} ({form.currency})</span>
                    <Input type="number" min={1} className="w-36" value={form.campaignPackPrice} onChange={(e) => setForm({ ...form, campaignPackPrice: e.target.value })} placeholder="No se vende" />
                  </div>
                  <p className="min-w-[12rem] flex-1 text-xs text-violet-900/80 dark:text-violet-100/80">
                    Cuántas personas puede alcanzar la agencia con campañas cada mes. Meta le cobra cada mensaje a la tarjeta de la agencia, no a ti. Se reinicia el día 1 y no se acumula. Vacío = sin límite. El paquete extra lo compra la agencia con tarjeta desde Campañas y solo vale ese mes.
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label>Insignia dentro del sistema</Label>
              <div className="flex flex-wrap items-center gap-3">
                <Select value={form.badgeStyle} onValueChange={(v) => setForm({ ...form, badgeStyle: v as BadgeStyle })}>
                  <SelectTrigger className="w-56">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BADGE_STYLES.map((b) => (
                      <SelectItem key={b} value={b}>
                        {BADGE_STYLE_LABELS[b]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-xs text-muted-foreground">Así se verá junto al logo:</span>
                <PlanBadge name={form.name.trim() || 'Plan'} badgeStyle={form.badgeStyle} />
              </div>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label>Lo que incluye (una línea por punto, para la tarjeta de precios)</Label>
              <Textarea rows={5} value={form.features} onChange={(e) => setForm({ ...form, features: e.target.value })} placeholder={'Ventas y cotizaciones ilimitadas\nPágina web de tu agencia\nSoporte por WhatsApp'} />
            </div>

            <div className="grid gap-2 sm:col-span-2 sm:grid-cols-3">
              {(
                [
                  ['isActive', 'Activo', 'Se puede elegir al registrarse'],
                  ['isPublic', 'Visible', 'Sale en la página de precios'],
                  ['highlighted', 'Destacado', 'La tarjeta llamativa (solo uno)'],
                ] as const
              ).map(([key, label, hint]) => (
                <label key={key} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    {label}
                    <span className="block text-[11px] text-muted-foreground">{hint}</span>
                  </span>
                  <Switch checked={form[key]} onCheckedChange={(v) => setForm({ ...form, [key]: v })} />
                </label>
              ))}
            </div>
            <div className="space-y-1.5">
              <Label>Orden</Label>
              <Input type="number" min={0} value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={saving || !form.name.trim() || form.priceMonthly === ''}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
