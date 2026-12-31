'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Building2,
  CalendarX2,
  CreditCard,
  Download,
  FileText,
  Globe,
  ImagePlus,
  Loader2,
  Info,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  BarChart3,
  LifeBuoy,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { UnsavedMark, dirtyRing, useDirty } from '@/components/ui/unsaved';
import { ZoomButton } from '@/components/ui/zoomable';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { addPendingFile, discardPending, isPendingUrl, pendingFile } from '@/lib/pending-files';
import { useCan } from '@/hooks/use-can';
import { useUnsavedGuard } from '@/hooks/use-unsaved-guard';
import { PageSkeleton } from '@/components/skeletons';
import { DayInput } from '@/components/ui/day-input';
import { DangerZone } from '@/components/danger-zone';
import { CustomDomainCard } from '@/components/custom-domain-card';
import { MessageTemplatesCard } from '@/components/message-templates-card';
import { PiloInstructionsCard } from '@/components/pilo-instructions-card';
import { PlanSummaryCard } from '@/components/billing/plan-summary-card';
import { ExportDataCard } from '@/components/export-data-card';
import { DigestSettingsCard } from '@/components/digest-settings-card';
import { CancellationPolicyCard } from '@/components/cancellation-policy-card';
import { SupportAccessCard } from '@/components/support-access-card';
import { SaveBar } from '@/components/settings/save-bar';
import { SectionNav, SectionStrip, useActiveSection, type SectionAccess, type SectionItem } from '@/components/settings/section-layout';

interface AgencyForm {
  name: string;
  email: string;
  phone: string;
  address: string;
  policies: string;
  anniversaryDate: string;
}

const EMPTY_FORM: AgencyForm = { name: '', email: '', phone: '', address: '', policies: '', anniversaryDate: '' };

const LIMITS = { name: 120, email: 160, phone: 40, address: 500, policies: 10000 } as const;

const toForm = (d: Record<string, unknown>): AgencyForm => ({
  name: String(d.name ?? ''),
  email: String(d.email ?? ''),
  phone: String(d.phone ?? ''),
  address: String(d.address ?? ''),
  policies: String(d.policies ?? ''),
  anniversaryDate: d.anniversaryDate ? String(d.anniversaryDate).slice(0, 10) : '',
});

const sameForm = (a: AgencyForm, b: AgencyForm) =>
  (Object.keys(EMPTY_FORM) as (keyof AgencyForm)[]).every((k) => a[k].trim() === b[k].trim());

const logoSrc = (logo: string) => (logo.startsWith('http') || isPendingUrl(logo) ? logo : `/api/files/${logo}`);

/** Sube el logo de la agencia (publico) y devuelve su URL. */
async function uploadAgencyLogo(file: File): Promise<string> {
  const pre = await fetch('/api/upload/presigned', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: file.name, contentType: file.type, size: file.size, isPublic: true }),
  });
  if (!pre.ok) throw new Error((await pre.json().catch(() => ({}))).error || 'No se pudo preparar la subida del logo');
  const { uploadUrl, publicUrl } = await pre.json();
  const signed = new URLSearchParams(String(uploadUrl).split('?')[1]).get('X-Amz-SignedHeaders') || '';
  const headers: Record<string, string> = { 'Content-Type': file.type };
  if (signed.includes('content-disposition')) headers['Content-Disposition'] = 'attachment';
  const up = await fetch(uploadUrl, { method: 'PUT', headers, body: file });
  if (!up.ok) throw new Error('No se pudo subir el logo');
  return publicUrl as string;
}

// Secciones con formulario propio que se pierde al cambiar de seccion
const CARD_SECTIONS = ['mensajes', 'pilo', 'cancelaciones', 'resumen'] as const;
type CardSection = (typeof CARD_SECTIONS)[number];

/** Quita un archivo viejo de R2 sin frenar nada si falla. */
const deleteFile = (url: string) =>
  fetch('/api/upload/delete', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  }).catch(() => undefined);

export default function SettingsPage() {
  const can = useCan();
  const canEdit = can('configuracion', 'edit');
  const canManageRoles = can('usuarios', 'edit');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [form, setForm] = useState<AgencyForm>(EMPTY_FORM);
  const [saved, setSaved] = useState<AgencyForm>(EMPTY_FORM);
  // logo = el que se ve (puede estar sin guardar); savedLogo = el guardado
  const [logo, setLogo] = useState('');
  const [savedLogo, setSavedLogo] = useState('');
  // Campo por campo: lo cambiado se marca en amarillo hasta guardar
  const d = useDirty(canEdit ? saved : null, form);
  const mark = (k: keyof AgencyForm) => <UnsavedMark show={d.is(k)} before={d.before(k)} />;
  const logoDirty = logo !== savedLogo;
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [cardDirty, setCardDirty] = useState<Record<CardSection, boolean>>({
    mensajes: false,
    pilo: false,
    cancelaciones: false,
    resumen: false,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await fetch('/api/settings');
      if (!res.ok) throw new Error();
      const data = await res.json();
      const f = toForm(data);
      setForm(f);
      setSaved(f);
      setLogo(data.logo || '');
      setSavedLogo(data.logo || '');
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    fetch('/api/profile')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setIsOwner(Boolean(d?.isOwner)))
      .catch(() => {});
  }, [load]);

  // ── Menu ───────────────────────────────────────────────────────────────
  const sections = useMemo<SectionItem[]>(() => {
    const list: (SectionItem & { show: boolean })[] = [
      { id: 'agencia', label: 'Datos y logo', hint: 'Nombre, contacto, aniversario', icon: Building2, group: 'Agencia', show: true },
      { id: 'plan', label: 'Plan y pagos', hint: 'Tu plan de NIIX y recibos', icon: CreditCard, group: 'Agencia', show: true },
      { id: 'dominio', label: 'Dominio propio', hint: 'Tu página web y links', icon: Globe, group: 'Agencia', show: true },
      { id: 'pdf', label: 'Textos del PDF', hint: 'Políticas al final del PDF', icon: FileText, group: 'Ventas', show: true },
      { id: 'cancelaciones', label: 'Cancelaciones', hint: 'Cuánto se retiene', icon: CalendarX2, group: 'Ventas', show: true },
      { id: 'mensajes', label: 'Mensajes', hint: 'Textos de WhatsApp', icon: MessageCircle, group: 'Comunicación', show: true },
      { id: 'pilo', label: 'Pilo IA', hint: 'Cómo responde tu asistente', icon: Sparkles, group: 'Comunicación', show: true },
      { id: 'resumen', label: 'Resumen por correo', hint: 'Reporte semanal o mensual', icon: BarChart3, group: 'Reportes', show: canEdit },
      { id: 'soporte', label: 'Acceso de soporte', hint: 'Permiso para ayudarte', icon: LifeBuoy, group: 'Seguridad y datos', show: canEdit },
      { id: 'datos', label: 'Respaldo de datos', hint: 'Descarga tu información', icon: Download, group: 'Seguridad y datos', show: canEdit },
      { id: 'peligro', label: 'Zona de peligro', hint: 'Restablecer o eliminar', icon: ShieldAlert, group: 'Seguridad y datos', show: isOwner },
    ];
    return list.filter((s) => s.show).map(({ show: _show, ...s }) => s);
  }, [canEdit, isOwner]);

  const ids = useMemo(() => sections.map((s) => s.id), [sections]);
  const [active, setActive] = useActiveSection(ids, 'agencia', { mensajes: 'mensajes', pilo: 'pilo' });
  const current = sections.find((s) => s.id === active) ?? sections[0];

  // ── Cambios sin guardar ────────────────────────────────────────────────
  const formDirty = canEdit && (!sameForm(form, saved) || logoDirty);
  const anyCardDirty = CARD_SECTIONS.some((k) => cardDirty[k]);
  const { guard, dialog } = useUnsavedGuard(formDirty || anyCardDirty);

  const reportDirty = useMemo(
    () =>
      Object.fromEntries(
        CARD_SECTIONS.map((k) => [k, (d: boolean) => setCardDirty((prev) => (prev[k] === d ? prev : { ...prev, [k]: d }))])
      ) as Record<CardSection, (d: boolean) => void>,
    []
  );

  const goTo = useCallback(
    (id: string) => {
      if (id === active) return;
      const go = () => {
        // La tarjeta que se deja se desmonta: sus cambios ya no cuentan
        setCardDirty({ mensajes: false, pilo: false, cancelaciones: false, resumen: false });
        setActive(id);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      };
      // El formulario de la agencia vive en la pagina y no se pierde al cambiar de seccion
      if (anyCardDirty) guard(go);
      else go();
    },
    [active, anyCardDirty, guard, setActive]
  );

  const dirtyIds = useMemo(() => {
    const list: string[] = CARD_SECTIONS.filter((k) => cardDirty[k]);
    if (formDirty) {
      if (form.policies.trim() !== saved.policies.trim()) list.push('pdf');
      if (logoDirty || (Object.keys(EMPTY_FORM) as (keyof AgencyForm)[]).some((k) => k !== 'policies' && form[k].trim() !== saved[k].trim())) list.push('agencia');
    }
    return list;
  }, [cardDirty, formDirty, form, saved, logoDirty]);

  // ── Guardar datos de la agencia ───────────────────────────────────────
  const set = <K extends keyof AgencyForm>(k: K, v: AgencyForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    if (!form.name.trim()) {
      toast.error('El nombre de la agencia es obligatorio');
      if (active !== 'agencia') setActive('agencia');
      setTimeout(() => document.getElementById('name')?.focus(), 80);
      return;
    }
    setSaving(true);
    let uploaded = '';
    try {
      // El logo nuevo solo tenia vista previa: se sube hasta ahora
      let finalLogo = logo;
      if (isPendingUrl(logo)) {
        const file = pendingFile(logo);
        if (!file) throw new Error('Vuelve a elegir el logo');
        uploaded = finalLogo = await uploadAgencyLogo(file);
      }
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        // El logo nuevo (o quitado) se aplica hasta guardar, junto con lo demas
        body: JSON.stringify(logoDirty ? { ...form, logo: finalLogo || null } : form),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'No se pudieron guardar los cambios');
      const f = toForm(data);
      setForm(f);
      setSaved(f);
      if (logoDirty) {
        // Ya guardado: el logo anterior deja de usarse y se borra de Cloudflare
        if (savedLogo && savedLogo !== finalLogo) deleteFile(savedLogo);
        discardPending(logo);
        setLogo(finalLogo);
        setSavedLogo(finalLogo);
      }
      uploaded = '';
      setSavedAt(Date.now());
    } catch (e) {
      // Se subio pero no se guardo: no lo usa nada
      if (uploaded) deleteFile(uploaded);
      toast.error((e as Error).message || 'No se pudieron guardar los cambios');
    } finally {
      setSaving(false);
    }
  };

  // ── Logo: se ve al momento, pero se aplica hasta presionar Guardar ─────
  const fileRef = useRef<HTMLInputElement>(null);
  // Subiendo el logo nuevo (pasa al guardar)
  const uploading = saving && isPendingUrl(logo);
  /** Cambia el logo que se ve; si el anterior era solo vista previa, se suelta. */
  const setLogoDraft = (next: string) => {
    if (logo !== next) discardPending(logo);
    setLogo(next);
  };
  const discard = () => {
    setForm(saved);
    setLogoDraft(savedLogo);
  };

  const onPickLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return void toast.error('Solo se permiten imágenes');
    if (file.size > 2 * 1024 * 1024) return void toast.error('El logo no puede pesar más de 2 MB');

    // Solo vista previa: se sube a Cloudflare al presionar Guardar
    setLogoDraft(addPendingFile(file));
  };


  // ── Render ─────────────────────────────────────────────────────────────
  if (loading) return <PageSkeleton variant="form" />;

  if (loadError) {
    return (
      <Card className="mx-auto mt-10 flex max-w-md flex-col items-center gap-3 p-8 text-center">
        <AlertTriangle className="h-8 w-8 text-amber-500" />
        <p className="font-semibold">No se pudo cargar la configuración</p>
        <p className="text-sm text-muted-foreground">Revisa tu conexión e inténtalo de nuevo.</p>
        <Button variant="outline" onClick={load} className="gap-2">
          <RefreshCw className="h-4 w-4" /> Reintentar
        </Button>
      </Card>
    );
  }

  const access: SectionAccess = active === 'peligro' ? 'owner' : canEdit ? 'admin' : 'readonly';

  const readOnlyBanner = !canEdit && (
    <div className="mb-4 flex items-start gap-3 rounded-xl border bg-muted/50 p-3 text-sm text-muted-foreground">
      <Lock className="mt-0.5 h-4 w-4 shrink-0" />
      <p>Puedes ver esta información, pero solo un administrador de la agencia puede cambiarla.</p>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-7xl">
      {/* Encabezado */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Configuración</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Todo lo de <span className="font-medium text-foreground">{saved.name || 'tu agencia'}</span> en un solo lugar.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-10">
        <SectionNav
          items={sections}
          active={active}
          onSelect={goTo}
          dirtyIds={dirtyIds}
          tour="settings-nav"
          footer={<AccessNote canEdit={canEdit} canManageRoles={canManageRoles} />}
        />

        <main className="min-w-0">
          <SectionStrip group={current.group} label={current.label} access={access} />
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={active}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
              {active === 'agencia' && (
                <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
                  <Card data-tour="settings-agency" className="overflow-hidden">
                    {/* Logo + nombre */}
                    <div className="flex flex-col gap-5 border-b bg-gradient-to-br from-primary/[0.06] via-card to-card p-5 sm:flex-row sm:items-center sm:p-6">
                      <div
                        className={cn(
                          'group relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-muted',
                          logoDirty && 'ring-2 ring-amber-400 ring-offset-2 ring-offset-background',
                        )}
                      >
                        {logo ? (
                          <Image src={logoSrc(logo)} unoptimized={isPendingUrl(logo)} alt="Logo de la agencia" fill sizes="96px" className="object-contain p-2" />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
                            <ImagePlus className="h-7 w-7" />
                            <span className="text-[10px] font-medium">Sin logo</span>
                          </div>
                        )}
                        {uploading && (
                          <div className="absolute inset-0 flex items-center justify-center bg-background/70 backdrop-blur-sm">
                            <Loader2 className="h-6 w-6 animate-spin text-primary" />
                          </div>
                        )}
                        {canEdit && !uploading && (
                          <button
                            type="button"
                            onClick={() => fileRef.current?.click()}
                            className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-semibold text-white opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                          >
                            {logo ? 'Cambiar' : 'Subir logo'}
                          </button>
                        )}
                        {logo && !uploading && <ZoomButton src={logoSrc(logo)} name="Logo de la agencia" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 text-lg font-semibold">
                          Logo de la agencia
                          <UnsavedMark show={logoDirty} before={savedLogo ? 'el logo anterior' : 'sin logo'} />
                        </p>
                        <p className="text-sm text-muted-foreground">Sale en tus PDF, en la web y en los links que mandas. PNG, JPG o SVG, máximo 2 MB.</p>
                        {canEdit && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => fileRef.current?.click()} disabled={uploading}>
                              <ImagePlus className="h-4 w-4" /> {logo ? 'Cambiar logo' : 'Subir logo'}
                            </Button>
                            {logo && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="gap-1.5 text-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/30"
                                onClick={() => setLogoDraft('')}
                                disabled={uploading}
                              >
                                <Trash2 className="h-4 w-4" /> Quitar
                              </Button>
                            )}
                          </div>
                        )}
                        {logoDirty && (
                          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                            {logo ? 'Logo nuevo: se aplica a tus PDF y a la web al guardar.' : 'Se quitará el logo al guardar.'}
                            <button type="button" onClick={() => setLogoDraft(savedLogo)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold underline-offset-2 hover:underline">
                              <Undo2 className="h-3 w-3" /> Deshacer
                            </button>
                          </p>
                        )}
                        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={onPickLogo} className="hidden" />
                      </div>
                    </div>

                    <fieldset disabled={!canEdit} className="space-y-5 p-5 sm:p-6">
                      {readOnlyBanner}
                      <div className="space-y-2">
                        <Label htmlFor="name" className="flex items-center gap-1.5">Nombre de la agencia *{mark('name')}</Label>
                        <Input id="name" className={dirtyRing(d.is('name'))} value={form.name} maxLength={LIMITS.name} onChange={(e) => set('name', e.target.value)} placeholder="Nombre de tu agencia de viajes" />
                      </div>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="email" className="flex items-center gap-1.5">Correo de contacto{mark('email')}</Label>
                          <Input id="email" className={dirtyRing(d.is('email'))} type="email" value={form.email} maxLength={LIMITS.email} onChange={(e) => set('email', e.target.value)} placeholder="contacto@miagencia.com" />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="phone" className="flex items-center gap-1.5">Teléfono{mark('phone')}</Label>
                          <Input id="phone" className={dirtyRing(d.is('phone'))} type="tel" value={form.phone} maxLength={LIMITS.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+52 555 123 4567" />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="address" className="flex items-center gap-1.5">Dirección{mark('address')}</Label>
                        <Textarea id="address" className={dirtyRing(d.is('address'))} rows={2} value={form.address} maxLength={LIMITS.address} onChange={(e) => set('address', e.target.value)} placeholder="Calle, número, colonia, ciudad, estado, CP" />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="anniversaryDate" className="flex items-center gap-1.5">🎉 Aniversario de la agencia{mark('anniversaryDate')}</Label>
                        <DayInput
                          id="anniversaryDate"
                          className={cn('max-w-[16rem] rounded-md', dirtyRing(d.is('anniversaryDate')))}
                          clearable
                          fromYear={1950}
                          toYear={new Date().getFullYear()}
                          value={form.anniversaryDate}
                          onChange={(v) => set('anniversaryDate', v)}
                          disabled={!canEdit}
                        />
                        <p className="text-xs text-muted-foreground">El día que abrieron. Aparece cada año en la Agenda de todo el equipo.</p>
                      </div>
                    </fieldset>
                  </Card>

                  <PdfPreview logo={logo} form={form} />
                </div>
              )}

              {active === 'pdf' && (
                <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
                  <Card className="p-5 sm:p-6">
                    <div className="mb-4 flex items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-blue-600">
                        <FileText className="h-5 w-5" />
                      </span>
                      <div>
                        <p className="flex items-center gap-1.5 font-semibold">Políticas y condiciones{mark('policies')}</p>
                        <p className="text-sm text-muted-foreground">Van al final de los PDF de ventas, cotizaciones y estados de cuenta.</p>
                      </div>
                    </div>
                    <fieldset disabled={!canEdit}>
                      {readOnlyBanner}
                      <Textarea
                        id="policies"
                        rows={14}
                        value={form.policies}
                        maxLength={LIMITS.policies}
                        onChange={(e) => set('policies', e.target.value)}
                        placeholder="Políticas de cancelación, condiciones de pago, términos del servicio…"
                        className={cn('resize-y leading-relaxed', dirtyRing(d.is('policies')))}
                      />
                      <p className="mt-2 text-right text-xs tabular-nums text-muted-foreground">
                        {form.policies.length.toLocaleString('es-MX')} / {LIMITS.policies.toLocaleString('es-MX')}
                      </p>
                    </fieldset>
                  </Card>
                  <PdfPreview logo={logo} form={form} showPolicies />
                </div>
              )}

              {active === 'plan' && <PlanSummaryCard />}
              {active === 'dominio' && <CustomDomainCard />}
              {active === 'cancelaciones' && <CancellationPolicyCard canEdit={canEdit} onDirtyChange={reportDirty.cancelaciones} />}
              {active === 'mensajes' && <MessageTemplatesCard canEdit={canEdit} onDirtyChange={reportDirty.mensajes} />}
              {active === 'pilo' && <PiloInstructionsCard canEdit={canEdit} onDirtyChange={reportDirty.pilo} />}
              {active === 'resumen' && canEdit && <DigestSettingsCard onDirtyChange={reportDirty.resumen} />}
              {active === 'soporte' && canEdit && <SupportAccessCard />}
              {active === 'datos' && canEdit && <ExportDataCard />}
              {active === 'peligro' && <DangerZone />}
            </motion.div>
          </AnimatePresence>

          {/* En celular el menu es una fila de pestañas: la aclaracion va al final */}
          <div className="mt-6 lg:hidden">
            <AccessNote canEdit={canEdit} canManageRoles={canManageRoles} />
          </div>

          {canEdit && (
            <SaveBar
              dirty={formDirty}
              saving={saving}
              savedAt={savedAt}
              onSave={save}
              onDiscard={discard}
              message={(() => {
                const n = d.count + (logoDirty ? 1 : 0);
                const what = n > 0 ? `${n} cambio${n === 1 ? '' : 's'} sin guardar` : 'Cambios sin guardar';
                return active === 'agencia' || active === 'pdf' ? `Tienes ${what}` : `${what} en los datos de la agencia`;
              })()}
            />
          )}
        </main>
      </div>

      {dialog}

    </div>
  );
}

/** Explica quien puede cambiar que, para que nadie se pregunte por que no puede editar algo. */
function AccessNote({ canEdit, canManageRoles }: { canEdit: boolean; canManageRoles: boolean }) {
  return (
    <div className="rounded-xl border bg-muted/40 p-4 text-xs leading-relaxed text-muted-foreground lg:mt-6">
      <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-foreground">
        <Info className="h-3.5 w-3.5 text-primary" /> ¿Quién puede cambiar esto?
      </p>
      <p>
        Lo de Configuración aplica a <b className="text-foreground">toda la agencia</b>. Solo lo editan los roles con permiso de{' '}
        <b className="text-foreground">editar Configuración</b> (normalmente Administrador); los demás lo ven en solo lectura.
      </p>
      <p className="mt-1.5">
        La <b className="text-foreground">Zona de peligro</b> es solo para quien creó la agencia. Tu foto, contraseña y avisos están en{' '}
        <Link href="/profile" className="font-medium text-primary hover:underline">
          Mi perfil
        </Link>{' '}
        y son solo tuyos.
      </p>
      {canManageRoles ? (
        <p className="mt-1.5">
          Los permisos de cada rol se cambian en{' '}
          <Link href="/users" className="font-medium text-primary hover:underline">
            Usuarios › Roles
          </Link>
          .
        </p>
      ) : (
        !canEdit && <p className="mt-1.5">Si necesitas cambiar algo, pídeselo a un administrador de tu agencia.</p>
      )}
    </div>
  );
}

/** Vista previa en vivo del encabezado (y pie) de los PDF que reciben los clientes. */
function PdfPreview({ logo, form, showPolicies = false }: { logo: string; form: AgencyForm; showPolicies?: boolean }) {
  const contact = [
    form.email && { icon: Mail, text: form.email },
    form.phone && { icon: Phone, text: form.phone },
    form.address && { icon: MapPin, text: form.address },
  ].filter(Boolean) as { icon: typeof Mail; text: string }[];

  return (
    <aside className="hidden xl:block">
      <div className="sticky top-20">
        <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">Así se ve en tus PDF</p>
        <div className="overflow-hidden rounded-xl border bg-white text-slate-900 shadow-lg shadow-slate-900/5">
          <div className="flex items-start gap-3 border-b border-slate-100 p-4">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-50">
              {logo ? (
                <Image src={logoSrc(logo)} unoptimized={isPendingUrl(logo)} alt="" fill sizes="48px" className="object-contain p-1" />
              ) : (
                <Building2 className="h-5 w-5 text-slate-300" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className={cn('truncate text-sm font-bold', !form.name && 'text-slate-300')}>{form.name || 'Nombre de tu agencia'}</p>
              <div className="mt-1 space-y-0.5">
                {contact.length ? (
                  contact.map(({ icon: Icon, text }) => (
                    <p key={text} className="flex items-start gap-1 text-[10px] leading-snug text-slate-500">
                      <Icon className="mt-px h-2.5 w-2.5 shrink-0" />
                      <span className="line-clamp-2 break-words">{text}</span>
                    </p>
                  ))
                ) : (
                  <p className="text-[10px] text-slate-300">Correo · Teléfono · Dirección</p>
                )}
              </div>
            </div>
          </div>
          <div className="space-y-2 p-4">
            <div className="h-2 w-2/3 rounded bg-slate-100" />
            <div className="h-2 w-full rounded bg-slate-100" />
            <div className="h-2 w-5/6 rounded bg-slate-100" />
            <div className="mt-3 h-12 rounded-md bg-slate-50" />
          </div>
          {showPolicies && (
            <div className="border-t border-slate-100 bg-slate-50/60 p-4">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Políticas y condiciones</p>
              <p className={cn('line-clamp-[10] whitespace-pre-line break-words text-[10px] leading-snug', form.policies ? 'text-slate-600' : 'text-slate-300')}>
                {form.policies || 'Aquí aparecerán tus políticas.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
