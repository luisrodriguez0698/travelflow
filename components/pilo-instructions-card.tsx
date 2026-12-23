'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowUp, Lock, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DirtyReporter, SaveButton } from '@/components/ui/save-button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { PlaneMascot } from '@/components/plane-mascot';
import { cn } from '@/lib/utils';
import {
  DEFAULT_PILO_INTAKE,
  DEFAULT_PILO_STAGES,
  PILO_INTAKE_ITEM_MAX,
  PILO_INTAKE_MAX,
  PILO_FIELDS,
  PILO_FIELD_INFO,
  PILO_MAX,
  PILO_STAGES_MAX,
  PILO_STAGES_MIN,
  PILO_STAGE_HINT_MAX,
  PILO_STAGE_LABEL_MAX,
  emptyPiloInstructions,
  sameList,
  sameStages,
  type PiloInstructions,
  type PiloStage,
} from '@/lib/pilo-instructions';

interface Loaded {
  included: boolean;
  agencyName: string;
  instructions: PiloInstructions;
  stages: PiloStage[];
  askFirst: boolean;
  intake: string[];
}

const trimStages = (list: PiloStage[]) => list.map((s) => ({ label: s.label.replace(/\s+/g, ' ').trim(), hint: s.hint.replace(/\s+/g, ' ').trim() }));

/**
 * Configuracion → Instrucciones para Pilo: tono, politicas, preguntas frecuentes y las etapas
 * del resumen. Pilo IA las lee en cada sugerencia y resumen (no hay que "entrenarlo").
 */
export function PiloInstructionsCard({ canEdit, onDirtyChange }: { canEdit: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [form, setForm] = useState<PiloInstructions>(emptyPiloInstructions);
  const [stages, setStages] = useState<PiloStage[]>(DEFAULT_PILO_STAGES);
  const [askFirst, setAskFirst] = useState(true);
  const [intake, setIntake] = useState<string[]>(DEFAULT_PILO_INTAKE);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/settings/pilo', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Loaded | null) => {
        if (!alive || !d) return;
        setData(d);
        setForm(d.instructions);
        setStages(d.stages);
        setAskFirst(d.askFirst);
        setIntake(d.intake);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Llegó desde un enlace a /settings#pilo
  useEffect(() => {
    if (data && window.location.hash === '#pilo') {
      document.getElementById('pilo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [data]);

  if (!data) return null;

  if (!data.included) {
    return (
      <Card id="pilo" className="flex flex-wrap items-center gap-4 p-5">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-500/10">
          <PlaneMascot size={36} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 font-semibold">
            Pilo IA <Lock className="h-3.5 w-3.5 text-muted-foreground" />
          </p>
          <p className="text-sm text-muted-foreground">Un asistente que te sugiere qué contestar en WhatsApp con tus paquetes, precios y políticas, y te resume cada chat.</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/mejorar?modulo=ia">Ver planes</Link>
        </Button>
      </Card>
    );
  }

  const cleanStages = trimStages(stages);
  const stagesDirty = !sameStages(cleanStages, data.stages);
  const cleanIntake = intake.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const intakeDirty = askFirst !== data.askFirst || !sameList(cleanIntake, data.intake);
  const dirty = PILO_FIELDS.some((k) => form[k].trim() !== data.instructions[k].trim()) || stagesDirty || intakeDirty;
  const filled = PILO_FIELDS.filter((k) => data.instructions[k].trim()).length;
  const isDefault = sameStages(cleanStages, DEFAULT_PILO_STAGES);

  const stageError = (() => {
    if (cleanStages.some((s) => !s.label)) return 'Ponle nombre a cada etapa';
    const names = cleanStages.map((s) => s.label.toLowerCase());
    if (new Set(names).size !== names.length) return 'Hay dos etapas con el mismo nombre';
    if (cleanStages.length < PILO_STAGES_MIN) return `Deja al menos ${PILO_STAGES_MIN} etapas`;
    return null;
  })();

  const editStage = (i: number, patch: Partial<PiloStage>) => setStages((list) => list.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const moveStage = (i: number, d: -1 | 1) =>
    setStages((list) => {
      const next = [...list];
      const j = i + d;
      if (j < 0 || j >= next.length) return list;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const save = async () => {
    if (stageError) return void toast.error(stageError);
    setSaving(true);
    try {
      const res = await fetch('/api/settings/pilo', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, stages: cleanStages, askFirst, intake: cleanIntake }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) return void toast.error(body?.error ?? 'No se pudieron guardar las instrucciones');
      const instructions = { piloTone: form.piloTone.trim(), piloPolicies: form.piloPolicies.trim(), piloFaq: form.piloFaq.trim() };
      const savedStages: PiloStage[] = body?.stages ?? cleanStages;
      const savedIntake: string[] = body?.intake ?? cleanIntake;
      setData({ ...data, instructions, stages: savedStages, askFirst, intake: savedIntake });
      setIntake(savedIntake);
      setForm(instructions);
      setStages(savedStages);
      setSavedAt(Date.now());
      toast.success('Listo: Pilo ya usa tus instrucciones');
    } catch {
      toast.error('Sin conexión: no se guardaron las instrucciones');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card id="pilo" className="scroll-mt-24 overflow-hidden">
      <DirtyReporter dirty={canEdit && dirty} onChange={onDirtyChange} />
      <div className="flex flex-wrap items-center gap-4 border-b bg-gradient-to-r from-sky-50 via-card to-blue-50 px-5 py-4 dark:from-sky-500/10 dark:via-card dark:to-blue-500/10">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white shadow-sm">
          <PlaneMascot size={38} mood="wave" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-1.5 font-semibold">
            Instrucciones para Pilo <Sparkles className="h-4 w-4 text-sky-500" />
          </h3>
          <p className="text-sm text-muted-foreground">
            Cuéntale a Pilo cómo trabaja tu agencia. Las lee cada vez que te sugiere una respuesta o te resume un chat: no hay que entrenarlo.
          </p>
        </div>
        <span className={cn('rounded-full px-2.5 py-1 text-xs font-medium', filled === 3 ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground')}>
          {filled} de 3 listas
        </span>
      </div>

      {/* Quien habla: la agencia, nunca "Pilo" */}
      <p className="mx-5 mt-4 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:bg-sky-500/10 dark:text-sky-100">
        Tus clientes nunca ven a «Pilo»: los mensajes que te sugiere hablan en nombre de <b>{data.agencyName || 'tu agencia'}</b>, como si los escribiera tu equipo. Pilo es solo
        el nombre de tu asistente dentro de NIIX.
      </p>

      <div className="grid gap-4 p-5 lg:grid-cols-3">
        {PILO_FIELDS.map((k) => {
          const info = PILO_FIELD_INFO[k];
          const len = form[k].length;
          return (
            <label key={k} className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{info.title}</span>
              <span className="text-xs text-muted-foreground">{info.hint}</span>
              <Textarea
                value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                placeholder={info.placeholder}
                maxLength={PILO_MAX}
                rows={7}
                disabled={!canEdit}
                className="min-h-[9rem] resize-y text-sm"
              />
              <span className={cn('self-end text-[11px] tabular-nums', len > PILO_MAX * 0.9 ? 'text-amber-600' : 'text-muted-foreground')}>
                {len} / {PILO_MAX}
              </span>
            </label>
          );
        })}
      </div>

      {/* Primer contacto: que datos pide Pilo antes de dar precios */}
      <div className="border-t px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Primer contacto</p>
            <p className="text-xs text-muted-foreground">
              Lo que Pilo pregunta cuando un cliente apenas escribe. Pide 1 o 2 datos por mensaje, sin abrumar, y no repite lo que el cliente ya dijo.
            </p>
          </div>
          <label className="flex shrink-0 items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-sm">
            <Switch checked={askFirst} onCheckedChange={setAskFirst} disabled={!canEdit} />
            <span>
              <span className="block font-medium leading-tight">Datos antes que precios</span>
              <span className="block text-[11px] text-muted-foreground">{askFirst ? 'No da precios hasta saber destino, fechas y personas' : 'Puede dar precios desde el principio'}</span>
            </span>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {intake.map((item, i) => (
            <span key={i} className="group flex items-center gap-1 rounded-full border bg-background py-1 pl-3 pr-1 text-sm shadow-sm">
              <input
                value={item}
                onChange={(e) => setIntake((list) => list.map((x, j) => (j === i ? e.target.value : x)))}
                maxLength={PILO_INTAKE_ITEM_MAX}
                disabled={!canEdit}
                size={Math.max(8, item.length)}
                className="min-w-0 bg-transparent outline-none"
                aria-label={`Dato ${i + 1} que pide Pilo`}
                placeholder="Nuevo dato"
              />
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setIntake((list) => list.filter((_, j) => j !== i))}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10"
                  aria-label="Quitar dato"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
          {canEdit && intake.length < PILO_INTAKE_MAX && (
            <button
              type="button"
              onClick={() => setIntake((list) => [...list, ''])}
              className="flex items-center gap-1 rounded-full border border-dashed px-3 py-1 text-sm text-muted-foreground hover:border-sky-300 hover:text-sky-700"
            >
              <Plus className="h-3.5 w-3.5" /> Agregar dato
            </button>
          )}
          {canEdit && !sameList(cleanIntake, DEFAULT_PILO_INTAKE) && (
            <button type="button" onClick={() => setIntake(DEFAULT_PILO_INTAKE)} className="flex items-center gap-1 px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
              <RotateCcw className="h-3 w-3" /> Usar los estándar
            </button>
          )}
        </div>

        {/* Ejemplo de como suena: natural, corto, una o dos preguntas */}
        <div className="mt-4 rounded-xl bg-[#efeae2] p-3 dark:bg-[#0b141a]">
          <p className="mb-2 text-[11px] font-medium text-muted-foreground">Así suena (ejemplo)</p>
          <div className="space-y-1.5 text-sm">
            <p className="w-fit max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-3 py-1.5 text-[#111b21] shadow-sm dark:bg-[#202c33] dark:text-[#e9edef]">Hola, ¿cuánto cuesta un viaje a Cancún?</p>
            <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-sm bg-[#d9fdd3] px-3 py-1.5 text-[#111b21] shadow-sm dark:bg-[#005c4b] dark:text-[#e9edef]">
              {askFirst
                ? '¡Hola! Qué buen destino 🌴 Para darte el precio exacto, ¿en qué fechas te gustaría ir y cuántas personas viajan?'
                : '¡Hola! Qué buen destino 🌴 Tenemos Cancún todo incluido desde $8,900 por persona. ¿En qué fechas te gustaría ir y cuántos viajan?'}
            </p>
          </div>
        </div>
      </div>

      {/* Etapas del resumen */}
      <div className="border-t px-5 py-4">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-sm font-medium">Etapas de tus chats</p>
            <p className="text-xs text-muted-foreground">
              Pilo ubica cada chat en una de estas etapas en su resumen. Ponles el nombre que uses en tu agencia y explica cuándo aplica cada una.
            </p>
          </div>
          {canEdit && !isDefault && (
            <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => setStages(DEFAULT_PILO_STAGES)}>
              <RotateCcw className="h-3.5 w-3.5" /> Usar las estándar
            </Button>
          )}
        </div>

        <ol className="space-y-2">
          <AnimatePresence initial={false}>
            {stages.map((s, i) => (
              <motion.li
                key={i}
                layout="position"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, height: 0 }}
                className="flex flex-col gap-2 rounded-xl border bg-muted/20 p-2 sm:flex-row sm:items-center"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-xs font-bold text-white">{i + 1}</span>
                <Input
                  value={s.label}
                  onChange={(e) => editStage(i, { label: e.target.value })}
                  maxLength={PILO_STAGE_LABEL_MAX}
                  placeholder="Nombre de la etapa"
                  disabled={!canEdit}
                  className="h-8 sm:w-48"
                  aria-label={`Nombre de la etapa ${i + 1}`}
                />
                <Input
                  value={s.hint}
                  onChange={(e) => editStage(i, { hint: e.target.value })}
                  maxLength={PILO_STAGE_HINT_MAX}
                  placeholder="Cuándo aplica (Pilo lo usa para decidir)"
                  disabled={!canEdit}
                  className="h-8 flex-1"
                  aria-label={`Cuándo aplica la etapa ${i + 1}`}
                />
                {canEdit && (
                  <span className="flex shrink-0 items-center gap-0.5 self-end sm:self-auto">
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => moveStage(i, -1)} disabled={i === 0} aria-label="Subir">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => moveStage(i, 1)} disabled={i === stages.length - 1} aria-label="Bajar">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-muted-foreground hover:text-red-600"
                      onClick={() => setStages((list) => list.filter((_, j) => j !== i))}
                      disabled={stages.length <= PILO_STAGES_MIN}
                      aria-label="Quitar etapa"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </span>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
        {canEdit && stages.length < PILO_STAGES_MAX && (
          <Button size="sm" variant="outline" className="mt-2 gap-1.5 border-dashed" onClick={() => setStages((list) => [...list, { label: '', hint: '' }])}>
            <Plus className="h-3.5 w-3.5" /> Agregar etapa
          </Button>
        )}
        {stageError && stagesDirty && <p className="mt-2 text-xs text-red-600">{stageError}</p>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/30 px-5 py-3">
        <p className="text-xs text-muted-foreground">Pilo nunca inventa precios: esos los toma de tu catálogo. Aquí solo va cómo hablas y cómo trabajas.</p>
        {canEdit && (
          <SaveButton size="sm" onClick={save} saving={saving} savedAt={savedAt} disabled={!dirty} />
        )}
      </div>
    </Card>
  );
}
