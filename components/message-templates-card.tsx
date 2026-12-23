'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Loader2, MessageCircle, RotateCcw } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DirtyReporter, SaveButton } from '@/components/ui/save-button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  MAX_TEMPLATE_LENGTH,
  MESSAGE_TEMPLATES,
  SAMPLE_VALUES,
  TEMPLATE_GROUPS,
  TEMPLATE_KEYS,
  TEMPLATE_VARS,
  renderTemplate,
  type TemplateBodies,
  type TemplateKey,
} from '@/lib/message-templates';
import { invalidateMessageTemplates } from '@/hooks/use-message-templates';

type Group = (typeof TEMPLATE_GROUPS)[number];

/**
 * Configuracion → Mensajes de WhatsApp: el texto de cada seguimiento que sugiere
 * el sistema (Que hago hoy, Prospectos, link de cotizacion).
 */
export function MessageTemplatesCard({ canEdit, onDirtyChange }: { canEdit: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const [savedKey, setSavedKey] = useState<{ key: TemplateKey; at: number } | null>(null);
  const [saved, setSaved] = useState<TemplateBodies | null>(null);
  const [drafts, setDrafts] = useState<Partial<TemplateBodies>>({});
  const [group, setGroup] = useState<Group>('Prospectos');
  const [openKey, setOpenKey] = useState<TemplateKey | null>(null);
  const [saving, setSaving] = useState<TemplateKey | null>(null);
  const areas = useRef<Partial<Record<TemplateKey, HTMLTextAreaElement | null>>>({});

  useEffect(() => {
    fetch('/api/message-templates')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setSaved(d.bodies))
      .catch(() => {});
  }, []);

  // Llegó desde "Editar mensajes…" (/settings#mensajes): la tarjeta aparece despues de cargar
  useEffect(() => {
    if (saved && window.location.hash === '#mensajes') {
      document.getElementById('mensajes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [saved]);

  const textOf = (k: TemplateKey) => drafts[k] ?? saved?.[k] ?? MESSAGE_TEMPLATES[k].body;
  const dirty = (k: TemplateKey) => drafts[k] !== undefined && drafts[k] !== (saved?.[k] ?? MESSAGE_TEMPLATES[k].body);
  const anyDirty = (Object.keys(drafts) as TemplateKey[]).some(dirty);
  const isCustom = (k: TemplateKey) => (saved?.[k] ?? MESSAGE_TEMPLATES[k].body) !== MESSAGE_TEMPLATES[k].body;

  const save = async (k: TemplateKey, body: string) => {
    setSaving(k);
    try {
      const res = await fetch('/api/message-templates', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: k, body }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo guardar');
      setSaved((s) => (s ? { ...s, [k]: d.body } : s));
      setDrafts((x) => {
        const next = { ...x };
        delete next[k];
        return next;
      });
      invalidateMessageTemplates();
      setSavedKey({ key: k, at: Date.now() });
      toast.success(d.custom ? 'Mensaje guardado' : 'Se restauró el mensaje original');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(null);
    }
  };

  /** Inserta la variable donde esta el cursor */
  const insert = (k: TemplateKey, v: string) => {
    const el = areas.current[k];
    const text = textOf(k);
    const token = `{${v}}`;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    setDrafts((x) => ({ ...x, [k]: text.slice(0, start) + token + text.slice(end) }));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const keys = TEMPLATE_KEYS.filter((k) => MESSAGE_TEMPLATES[k].group === group);

  return (
    <Card id="mensajes" data-tour="settings-messages" className="scroll-mt-20 p-6">
      <DirtyReporter dirty={canEdit && anyDirty} onChange={onDirtyChange} />
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600">
          <MessageCircle className="h-5 w-5" />
        </span>
        <div>
          <h2 className="text-lg font-semibold">Mensajes de WhatsApp</h2>
          <p className="text-sm text-muted-foreground">
            El texto que se abre al presionar WhatsApp en <b>Qué hago hoy</b>, <b>Prospectos</b> y el link de la cotización. Se envía desde el WhatsApp de cada
            quien, sin costo.
          </p>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-1.5">
        {TEMPLATE_GROUPS.map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => setGroup(g)}
            className={cn(
              'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
              group === g ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'
            )}
          >
            {g}
          </button>
        ))}
      </div>

      {!saved ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <ul className="space-y-2">
          {keys.map((k) => {
            const t = MESSAGE_TEMPLATES[k];
            const open = openKey === k;
            const text = textOf(k);
            return (
              <li key={k} className="rounded-xl border">
                <button type="button" onClick={() => setOpenKey(open ? null : k)} className="flex w-full items-center gap-3 p-3 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {t.label}
                      {isCustom(k) && <span className="rounded-full bg-primary/10 px-1.5 text-[10px] font-medium text-primary">editado</span>}
                      {dirty(k) && <span className="rounded-full bg-amber-500/15 px-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">sin guardar</span>}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{t.when}</span>
                  </span>
                  <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
                </button>

                {open && (
                  <div className="grid gap-4 border-t p-3 lg:grid-cols-2">
                    <div className="space-y-2">
                      <Textarea
                        ref={(el) => {
                          areas.current[k] = el;
                        }}
                        value={text}
                        onChange={(e) => setDrafts((x) => ({ ...x, [k]: e.target.value }))}
                        rows={8}
                        maxLength={MAX_TEMPLATE_LENGTH}
                        disabled={!canEdit}
                        className="font-mono text-xs"
                      />
                      {canEdit && (
                        <div className="flex flex-wrap gap-1">
                          {t.vars.map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() => insert(k, v)}
                              title={v === 'link' && 'linkHint' in t ? `${TEMPLATE_VARS[v]}: ${t.linkHint}` : TEMPLATE_VARS[v]}
                              className="rounded-md border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] hover:bg-muted"
                            >
                              {`{${v}}`}
                            </button>
                          ))}
                        </div>
                      )}
                      <p className="text-[11px] text-muted-foreground">
                        Lo que pongas entre <b>[corchetes]</b> se quita solo si falta un dato. Ej.: <span className="font-mono">tu viaje[ a {'{destino}'}]</span>.
                      </p>
                      {canEdit && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <SaveButton
                            size="sm"
                            onClick={() => save(k, text)}
                            saving={saving === k}
                            savedAt={savedKey?.key === k ? savedKey.at : null}
                            disabled={!dirty(k) || !text.trim()}
                          />
                          {(isCustom(k) || dirty(k)) && (
                            <Button size="sm" variant="ghost" onClick={() => save(k, '')} disabled={saving === k}>
                              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                              Restaurar original
                            </Button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Vista previa tipo WhatsApp */}
                    <div className="rounded-xl bg-[#e5ddd5] p-3 dark:bg-[#0b141a]">
                      <p className="mb-2 text-center text-[10px] font-medium uppercase tracking-wide text-black/50 dark:text-white/40">Vista previa</p>
                      <div className="ml-auto max-w-[90%] whitespace-pre-line break-words rounded-lg rounded-tr-none bg-[#dcf8c6] px-3 py-2 text-[13px] text-slate-900 shadow-sm dark:bg-[#005c4b] dark:text-white">
                        {renderTemplate(text, SAMPLE_VALUES)}
                      </div>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
