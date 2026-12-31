'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, CircleAlert, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/lib/toast';
import type { LandingStage, PlatformSettings } from '@/lib/platform-core';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { UnsavedCount, useDirty } from '@/components/ui/unsaved';
import { useUnsavedGuard } from '@/hooks/use-unsaved-guard';

interface StripeStatus {
  configured: boolean;
  hasSecret: boolean;
  hasWebhook: boolean;
  testMode: boolean;
}

function Toggle({ title, hint, checked, onChange, disabled }: { title: string; hint: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cn('flex items-center justify-between gap-4 rounded-lg border p-4', disabled && 'opacity-60')}>
      <span>
        <span className="font-medium">{title}</span>
        <span className="block text-sm text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </label>
  );
}

const STAGES: { value: LandingStage; label: string; hint: string }[] = [
  { value: 'hide', label: 'Oculta', hint: 'No aparece en la página' },
  { value: 'soon', label: 'Próximamente', hint: 'Aparece con la etiqueta «Próximamente»' },
  { value: 'beta', label: 'Beta', hint: 'Aparece con la etiqueta «Beta»' },
  { value: 'live', label: 'Disponible', hint: 'Aparece como una función más («Nuevo»)' },
];

function StageSelect({ title, hint, value, onChange }: { title: string; hint: string; value: LandingStage; onChange: (v: LandingStage) => void }) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
      <span>
        <span className="font-medium">{title}</span>
        <span className="block text-sm text-muted-foreground">{hint}</span>
      </span>
      <Select value={value} onValueChange={(v) => onChange(v as LandingStage)}>
        <SelectTrigger className="w-full sm:w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {STAGES.map((st) => (
            <SelectItem key={st.value} value={st.value}>
              <span className="font-medium">{st.label}</span>
              <span className="block text-xs text-muted-foreground">{st.hint}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

const Check = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
  <li className="flex items-center gap-2">
    {ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <CircleAlert className="h-4 w-4 text-amber-600" />}
    {children}
  </li>
);

export function SettingsForm({ initial, stripe, webhookPath }: { initial: PlatformSettings; stripe: StripeStatus; webhookPath: string }) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [saving, setSaving] = useState(false);
  // Cambios sin guardar: contador junto al boton y aviso si sales de la pagina sin guardar
  const [saved, setSaved] = useState(initial);
  const d = useDirty(saved, s);
  const { dialog: unsavedDialog } = useUnsavedGuard(d.any && !saving);
  const set = <K extends keyof PlatformSettings>(k: K, v: PlatformSettings[K]) => setS((p) => ({ ...p, [k]: v }));

  const save = async () => {
    setSaving(true);
    const res = await fetch('/api/admin/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
    // Lo que quedo guardado (el servidor limpia espacios, etc.) es la nueva base
    const next: PlatformSettings = data.settings ?? s;
    setS(next);
    setSaved(next);
    toast.success('Ajustes guardados');
    router.refresh();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Ajustes de la plataforma</h1>
        <p className="text-sm text-muted-foreground">Cómo se cobra y qué se muestra en la página de NIIX.</p>
      </div>

      <section className="space-y-3">
        <h2 className="font-semibold">Cobro</h2>
        <Toggle
          title="Cobro activo"
          hint="Apagado: nadie se bloquea por falta de pago (las pausas manuales sí aplican). Útil mientras arrancas."
          checked={s.billingEnabled}
          onChange={(v) => set('billingEnabled', v)}
        />
        <Toggle
          title="Pago con tarjeta (Stripe)"
          hint="Las agencias nuevas pagan con tarjeta y se les cobra solo cada periodo."
          checked={s.stripeEnabled}
          onChange={(v) => set('stripeEnabled', v)}
          disabled={!stripe.configured && !s.stripeEnabled}
        />
        <Toggle
          title="Pago por transferencia (manual)"
          hint="Muestra tus datos de transferencia en «Mi plan». Tú registras el pago en la agencia."
          checked={s.manualEnabled}
          onChange={(v) => set('manualEnabled', v)}
        />
        <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-[180px_1fr]">
          <div className="space-y-1.5">
            <Label>Días de tolerancia</Label>
            <Input type="number" min={0} max={60} value={s.graceDays} onChange={(e) => set('graceDays', Math.max(0, Math.min(60, Number(e.target.value) || 0)))} />
          </div>
          <p className="self-end text-sm text-muted-foreground">Después de la fecha de cobro, cuántos días puede seguir usando el sistema (con aviso) antes de que se pause solo.</p>
        </div>
        <div className="space-y-1.5 rounded-lg border p-4">
          <Label>Datos para transferencia</Label>
          <Textarea
            rows={4}
            value={s.transferInstructions ?? ''}
            onChange={(e) => set('transferInstructions', e.target.value)}
            placeholder={'Banco: …\nCLABE: …\nA nombre de: …\nEnvía tu comprobante por WhatsApp al …'}
          />
          <p className="text-xs text-muted-foreground">Lo ven las agencias en «Mi plan» cuando su cobro es por transferencia.</p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Stripe</h2>
        <div className="rounded-lg border p-4 text-sm">
          <ul className="space-y-1.5">
            <Check ok={stripe.hasSecret}>
              Llave secreta <code className="rounded bg-muted px-1">STRIPE_SECRET_KEY</code>
              {stripe.hasSecret && (stripe.testMode ? ' (modo prueba)' : ' (modo real)')}
            </Check>
            <Check ok={stripe.hasWebhook}>
              Firma del webhook <code className="rounded bg-muted px-1">STRIPE_WEBHOOK_SECRET</code>
            </Check>
          </ul>
          <p className="mt-3 text-muted-foreground">
            En Stripe › Developers › Webhooks agrega el destino <code className="rounded bg-muted px-1">https://TU-DOMINIO{webhookPath}</code> con los eventos{' '}
            <i>checkout.session.completed, customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, invoice.paid, invoice.payment_failed</i>
            . Activa también el «Portal del cliente» en Stripe › Settings › Billing.
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Página de NIIX</h2>
        <Toggle
          title="Mostrar precios"
          hint="Sección de planes en la página principal. Solo aparece si hay planes activos y visibles."
          checked={s.showPricing}
          onChange={(v) => set('showPricing', v)}
        />
        <StageSelect
          title="Bandeja de WhatsApp"
          hint="Cómo aparece en las funciones de la página mientras sale para todos."
          value={s.landingInbox}
          onChange={(v) => set('landingInbox', v)}
        />
        <StageSelect
          title="Campañas automáticas"
          hint="Cumpleaños, después del viaje y preventas que salen solas."
          value={s.landingCampaigns}
          onChange={(v) => set('landingCampaigns', v)}
        />
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Bandeja (WhatsApp, Facebook e Instagram)</h2>
        <Toggle
          title="Habilitar para todas las agencias"
          hint="Encendido: la tienen todas las agencias cuyo plan la incluye. Apagado: solo las agencias piloto (se activan una por una en Agencias › detalle). También controla «Enviar WhatsApp desde NIIX»."
          checked={s.inboxForAll}
          onChange={(v) => set('inboxForAll', v)}
        />
      </section>

      <div className="sticky bottom-4 flex items-center justify-end gap-3">
        <UnsavedCount count={d.count} className="rounded-full bg-background/90 px-3 py-1.5 shadow-sm backdrop-blur" />
        <Button onClick={save} disabled={saving} className="shadow-lg">
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar ajustes
        </Button>
      </div>
      {unsavedDialog}
    </div>
  );
}
