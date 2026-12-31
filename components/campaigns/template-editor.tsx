'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Zoomable } from '@/components/ui/zoomable';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, ImagePlus, Link2, Loader2, Send, Sparkles, Wand2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { PageHeader } from '@/components/page-header';
import { usePlan } from '@/hooks/use-plan';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { AI_PLAN_ITEM } from '@/lib/plans';
import { NAMED_VARS, TEMPLATE_BUTTON, draftExample, draftVariables, templateBodyError, type TemplateDraft } from '@/lib/campaigns-shared';
import { CampaignsLocked } from './campaigns-board';
import { SelectField } from '@/components/ui/select-field';

const OPT_OUT_FOOTER = 'Responde BAJA si no quieres recibir promociones';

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

export function TemplateEditor() {
  const router = useRouter();
  const { lockedBy } = usePlan();
  const piloLocked = lockedBy(AI_PLAN_ITEM) !== undefined;
  const [setup, setSetup] = useState<{ connections: { id: string; label: string; isDefault: boolean }[]; agency: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [connectionId, setConnectionId] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<'MARKETING' | 'UTILITY'>('MARKETING');
  const [headerType, setHeaderType] = useState<'NONE' | 'TEXT' | 'IMAGE'>('NONE');
  const [headerText, setHeaderText] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const [body, setBody] = useState('');
  const [footer, setFooter] = useState(OPT_OUT_FOOTER);
  const [interest, setInterest] = useState(true);
  const [optOut, setOptOut] = useState(true);
  const [linkOn, setLinkOn] = useState(false);
  const [link, setLink] = useState({ text: 'Ver promoción', url: 'https://' });
  const [examples, setExamples] = useState<Record<string, string>>({});
  const [brief, setBrief] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [sending, setSending] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/campaigns/templates')
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error ?? 'No se pudo abrir');
        setSetup({ connections: d.connections, agency: d.agency });
        setConnectionId(d.connections.find((c: { isDefault: boolean }) => c.isDefault)?.id ?? d.connections[0]?.id ?? '');
      })
      .catch((e: Error) => setLoadError(e.message));
  }, []);

  // Vista previa de la imagen elegida
  const imageUrl = useMemo(() => (image ? URL.createObjectURL(image) : null), [image]);
  useEffect(() => () => (imageUrl ? URL.revokeObjectURL(imageUrl) : undefined), [imageUrl]);

  // Promocion vs aviso: el boton y el pie de BAJA solo tienen sentido en promociones
  const pickCategory = (c: 'MARKETING' | 'UTILITY') => {
    setCategory(c);
    if (c === 'UTILITY') {
      setOptOut(false);
      setInterest(false);
      if (footer === OPT_OUT_FOOTER) setFooter('');
    } else {
      setOptOut(true);
      setInterest(true);
      if (!footer) setFooter(OPT_OUT_FOOTER);
    }
  };

  const insertVar = (name: string) => {
    const el = bodyRef.current;
    const token = `{{${name}}}`;
    if (!el) return setBody((b) => b + token);
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const draft = async (improve: boolean) => {
    if (!improve && brief.trim().length < 5) return toast.error('Cuéntale a Pilo qué quieres anunciar');
    setDrafting(true);
    try {
      const res = await fetch('/api/campaigns/templates/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brief: brief.trim() || 'Mejora el texto', category, ...(improve && body.trim() ? { current: body.trim() } : {}) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? 'Pilo no pudo redactar');
      const p = d.draft as { title: string; headerText: string; body: string; footer: string };
      setBody(p.body);
      if (!title.trim()) setTitle(p.title);
      if (p.headerText && headerType !== 'IMAGE') {
        setHeaderType('TEXT');
        setHeaderText(p.headerText);
      }
      if (p.footer) setFooter(p.footer);
      toast.success('Listo. Revísalo y ajústalo a tu gusto ✍️');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDrafting(false);
    }
  };

  if (lockedBy('campanas') !== undefined) return <CampaignsLocked />;
  if (loadError) {
    return (
      <div className="space-y-4">
        <PageHeader title="Nueva plantilla" />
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
        <PageHeader title="Nueva plantilla" />
        <div className="mx-auto max-w-lg rounded-2xl border bg-card p-8 text-center shadow-sm">
          <h2 className="font-semibold">Primero conecta tu WhatsApp</h2>
          <Button asChild className="mt-4">
            <Link href="/bandeja/conexiones">Conectar WhatsApp</Link>
          </Button>
        </div>
      </div>
    );
  }

  const vars = draftVariables(body);
  const custom = vars.filter((v) => !NAMED_VARS[v]);
  const bodyError = body.trim() ? templateBodyError(body) : null;
  const preview = body.replace(/\{\{\s*([^}]*?)\s*\}\}/g, (_, v: string) => draftExample(v, setup.agency, examples));
  const missing = custom.find((v) => !examples[v]?.trim());
  const linkError = linkOn && (!/^https:\/\/[^\s.]+\.[^\s]+$/.test(link.url) || !link.text.trim());
  const problem =
    !title.trim() ? 'Ponle nombre' : body.trim().length < 10 ? 'Escribe el mensaje' : bodyError ? bodyError : headerType === 'TEXT' && !headerText.trim() ? 'Escribe el título' : headerType === 'IMAGE' && !image ? 'Sube la imagen' : missing ? `Escribe un ejemplo para {{${missing}}}` : linkError ? 'Revisa el botón con link' : null;

  const submit = async () => {
    if (problem) return toast.error(problem);
    setSending(true);
    try {
      const data: TemplateDraft = {
        connectionId,
        title: title.trim(),
        category,
        headerType,
        headerText: headerType === 'TEXT' ? headerText.trim() : undefined,
        body: body.trim(),
        footer: footer.trim() || undefined,
        interestButton: interest,
        optOutButton: optOut,
        link: linkOn ? { text: link.text.trim(), url: link.url.trim() } : null,
        examples: Object.fromEntries(custom.map((v) => [v, examples[v] ?? ''])),
      };
      const form = new FormData();
      form.set('data', JSON.stringify(data));
      if (headerType === 'IMAGE' && image) form.set('image', image);
      const res = await fetch('/api/campaigns/templates', { method: 'POST', body: form });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? 'No se pudo enviar a Meta');
      toast.success('Enviada a Meta para su revisión. Te avisamos en cuanto la aprueben (suele tardar minutos).');
      router.push('/campanas/plantillas');
    } catch (e) {
      toast.error((e as Error).message);
      setSending(false);
    }
  };

  return (
    <div className="space-y-4 pb-24">
      <PageHeader
        title="Nueva plantilla"
        description="Escríbela tú o pídele a Pilo una propuesta. Meta la revisa antes de poder usarla."
        actions={
          <Button variant="ghost" asChild>
            <Link href="/campanas/plantillas">
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Plantillas
            </Link>
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {/* Pilo */}
          <section className="rounded-2xl border border-violet-300/60 bg-gradient-to-br from-violet-500/10 to-transparent p-4 shadow-sm sm:p-5">
            <h2 className="mb-2 flex items-center gap-2 font-semibold">
              <Sparkles className="h-4 w-4 text-violet-600" /> Redactar con Pilo
            </h2>
            {piloLocked ? (
              <p className="text-sm text-muted-foreground">
                Pilo IA no viene en tu plan.{' '}
                <Link href={`/mejorar?modulo=${AI_PLAN_ITEM}`} className="text-violet-600 underline">
                  Actívalo
                </Link>{' '}
                para que te proponga el texto.
              </p>
            ) : (
              <>
                <Textarea
                  value={brief}
                  onChange={(e) => setBrief(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  placeholder="Ej. Preventa de Cancún para Semana Santa, 4 noches todo incluido desde $8,999 por persona, salida desde CDMX, solo 20 lugares."
                />
                <p className="mt-1 text-[11px] text-muted-foreground">Pilo usa solo los precios y fechas que escribas aquí; nunca inventa condiciones. Tú revisas el texto antes de enviarlo.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => draft(false)} disabled={drafting}>
                    {drafting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Wand2 className="mr-1.5 h-4 w-4" />} Proponer texto
                  </Button>
                  {body.trim().length >= 10 && (
                    <Button size="sm" variant="outline" onClick={() => draft(true)} disabled={drafting}>
                      Mejorar mi texto
                    </Button>
                  )}
                </div>
              </>
            )}
          </section>

          <section className="space-y-4 rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="text-xs text-muted-foreground">Nombre (solo lo ves tú)</span>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} placeholder="Preventa Cancún" />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-xs text-muted-foreground">Número</span>
                <SelectField
                  value={connectionId}
                  onChange={setConnectionId}
                  aria-label="Número de WhatsApp"
                  options={setup.connections.map((c) => ({ value: c.id, label: c.label }))}
                />
              </label>
            </div>

            <div>
              <p className="mb-1.5 text-xs text-muted-foreground">Tipo</p>
              <div className="flex flex-wrap gap-2">
                <Chip on={category === 'MARKETING'} onClick={() => pickCategory('MARKETING')}>
                  Promoción
                </Chip>
                <Chip on={category === 'UTILITY'} onClick={() => pickCategory('UTILITY')}>
                  Aviso (sin venta)
                </Chip>
              </div>
              {category === 'UTILITY' && (
                <p className="mt-1.5 text-[11px] text-muted-foreground">Solo para avisos de algo que el cliente ya compró (cambios, recordatorios). Si Meta ve una venta, la cambia a promoción.</p>
              )}
            </div>

            <div>
              <p className="mb-1.5 text-xs text-muted-foreground">Arriba del mensaje</p>
              <div className="flex flex-wrap gap-2">
                <Chip on={headerType === 'NONE'} onClick={() => setHeaderType('NONE')}>
                  Nada
                </Chip>
                <Chip on={headerType === 'TEXT'} onClick={() => setHeaderType('TEXT')}>
                  Título
                </Chip>
                <Chip on={headerType === 'IMAGE'} onClick={() => setHeaderType('IMAGE')}>
                  Imagen
                </Chip>
              </div>
              {headerType === 'TEXT' && <Input className="mt-2" value={headerText} onChange={(e) => setHeaderText(e.target.value.replace(/[{}]/g, ''))} maxLength={60} placeholder="¡Preventa Semana Santa!" />}
              {headerType === 'IMAGE' && (
                <div className="mt-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (!/^image\/(jpeg|png)$/.test(f.type)) return toast.error('Solo JPG o PNG.');
                      if (f.size > 5 * 1024 * 1024) return toast.error('Máximo 5 MB.');
                      setImage(f);
                    }}
                  />
                  {imageUrl ? (
                    <div className="relative inline-block">
                      <Zoomable src={imageUrl} name="Imagen del mensaje" className="rounded-xl">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={imageUrl} alt="" className="h-28 rounded-xl object-cover" />
                      </Zoomable>
                      <button type="button" onClick={() => setImage(null)} className="absolute -right-2 -top-2 rounded-full bg-background p-1 shadow" aria-label="Quitar imagen">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                      <ImagePlus className="mr-1.5 h-4 w-4" /> Subir imagen (JPG o PNG)
                    </Button>
                  )}
                  <p className="mt-1 text-[11px] text-muted-foreground">Queda guardada: cada campaña con esta plantilla la usa sola (puedes cambiarla al lanzarla).</p>
                </div>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">Mensaje</span>
                <span className="flex flex-wrap gap-1">
                  {Object.entries(NAMED_VARS).map(([k, v]) => (
                    <button key={k} type="button" onClick={() => insertVar(k)} className="rounded-md bg-violet-500/10 px-2 py-0.5 text-[11px] text-violet-700 hover:bg-violet-500/20 dark:text-violet-300">
                      + {v.label}
                    </button>
                  ))}
                </span>
              </div>
              <Textarea ref={bodyRef} value={body} onChange={(e) => setBody(e.target.value)} rows={7} maxLength={1024} placeholder="¡Hola {{nombre}}! 👋 ..." />
              <div className="mt-1 flex justify-between gap-2 text-[11px]">
                <span className={cn(bodyError ? 'text-red-600' : 'text-muted-foreground')}>
                  {bodyError ? (
                    <span className="flex items-center gap-1">
                      <AlertTriangle className="h-3 w-3" /> {bodyError}
                    </span>
                  ) : (
                    'Los botones de arriba ponen el nombre, destino o tu agencia en cada mensaje. *texto* = negritas.'
                  )}
                </span>
                <span className="tabular-nums text-muted-foreground">{body.length}/1024</span>
              </div>
              {custom.length > 0 && (
                <div className="mt-3 space-y-2 rounded-xl bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">Estas variables las llenas en cada campaña. Meta pide un ejemplo de cada una:</p>
                  {custom.map((v) => (
                    <div key={v} className="flex items-center gap-2">
                      <span className="w-28 shrink-0 truncate font-mono text-xs">{`{{${v}}}`}</span>
                      <Input className="h-8" value={examples[v] ?? ''} maxLength={200} placeholder="Ej. 20% de descuento" onChange={(e) => setExamples((x) => ({ ...x, [v]: e.target.value }))} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <label className="block space-y-1 text-sm">
              <span className="text-xs text-muted-foreground">Pie (opcional)</span>
              <Input value={footer} onChange={(e) => setFooter(e.target.value)} maxLength={60} />
            </label>

            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">Botones</p>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={interest} onCheckedChange={(v) => setInterest(v === true)} /> “{TEMPLATE_BUTTON.interest}” <span className="text-xs text-muted-foreground">(se vuelve prospecto y le llega a un asesor)</span>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={optOut} onCheckedChange={(v) => setOptOut(v === true)} /> “{TEMPLATE_BUTTON.optOut}” <span className="text-xs text-muted-foreground">(baja automática; cuida tu número)</span>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={linkOn} onCheckedChange={(v) => setLinkOn(v === true)} />
                <Link2 className="h-3.5 w-3.5" /> Botón con link
              </label>
              {linkOn && (
                <div className="grid gap-2 pl-6 sm:grid-cols-[160px_1fr]">
                  <Input value={link.text} maxLength={25} onChange={(e) => setLink((l) => ({ ...l, text: e.target.value }))} placeholder="Ver promoción" />
                  <Input value={link.url} maxLength={2000} onChange={(e) => setLink((l) => ({ ...l, url: e.target.value }))} placeholder="https://tuagencia.com/promo" />
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Vista previa */}
        <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-2xl border bg-[#e5ddd5] p-4 dark:bg-[#0b141a]">
            <div className="max-w-[280px] rounded-xl rounded-tl-none bg-white p-2 text-sm shadow-sm dark:bg-[#202c33]">
              {headerType === 'IMAGE' &&
                (imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={imageUrl} alt="" className="mb-2 aspect-video w-full rounded-lg object-cover" />
                ) : (
                  <div className="mb-2 flex aspect-video items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground">Imagen</div>
                ))}
              {headerType === 'TEXT' && headerText && <p className="mb-1 font-semibold">{headerText}</p>}
              <p className="whitespace-pre-wrap break-words">{preview || <span className="text-muted-foreground">Tu mensaje aparecerá aquí.</span>}</p>
              {footer && <p className="mt-1 text-[11px] text-muted-foreground">{footer}</p>}
              {interest && <div className="mt-1 border-t pt-1 text-center text-sm text-sky-600">{TEMPLATE_BUTTON.interest}</div>}
              {optOut && <div className="mt-1 border-t pt-1 text-center text-sm text-sky-600">{TEMPLATE_BUTTON.optOut}</div>}
              {linkOn && link.text && <div className="mt-1 border-t pt-1 text-center text-sm text-sky-600">↗ {link.text}</div>}
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">Vista previa con datos de ejemplo. Cada cliente verá su propio nombre.</p>
          <Button className="w-full" size="lg" onClick={submit} disabled={sending || !!problem}>
            {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />} Enviar a Meta
          </Button>
          {problem && <p className="text-center text-[11px] text-muted-foreground">{problem}</p>}
        </aside>
      </div>
    </div>
  );
}
