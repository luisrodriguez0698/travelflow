'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowUp, Loader2, Pencil, Plus, Trash2, UserRound, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
// En celular se abre como panel desde abajo (no se corta ni esconde el boton)
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { fillQuickReply, type QuickReply } from '@/lib/inbox-shared';

// ─── Datos: una sola carga compartida por todos los chats abiertos ───

let cache: { replies: QuickReply[]; canEdit: boolean } | null = null;
let inflight: Promise<void> | null = null;
const subscribers = new Set<() => void>();

async function fetchReplies(force = false) {
  if (inflight && !force) return inflight;
  inflight = (async () => {
    const res = await fetch('/api/inbox/quick-replies', { cache: 'no-store' });
    const body = await res.json().catch(() => null);
    if (res.ok && body) cache = { replies: body.replies, canEdit: !!body.canEdit };
    subscribers.forEach((fn) => fn());
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

export function useQuickReplies() {
  const [, bump] = useState(0);
  useEffect(() => {
    const fn = () => bump((n) => n + 1);
    subscribers.add(fn);
    if (!cache) fetchReplies();
    return () => {
      subscribers.delete(fn);
    };
  }, []);
  // Si alguien del equipo las cambia, se actualizan en todos lados
  useRealtimeEvent('inbox:quick-replies', () => fetchReplies(true));
  return { list: cache?.replies ?? [], canEdit: cache?.canEdit ?? false, loaded: !!cache, reload: () => fetchReplies(true) };
}

// ─── Administrador (mini CRUD) ───

interface Draft {
  id: string | null; // null = nueva
  label: string;
  text: string;
}

export function QuickRepliesManager({ open, onOpenChange, initialText }: { open: boolean; onOpenChange: (v: boolean) => void; initialText?: string }) {
  const { list, canEdit, reload } = useQuickReplies();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);

  // Al abrir desde "+" con texto escrito, arranca una nueva con ese texto
  useEffect(() => {
    if (!open) return;
    setDraft(initialText?.trim() ? { id: null, label: '', text: initialText.trim() } : null);
  }, [open, initialText]);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    const res = await fetch(draft.id ? `/api/inbox/quick-replies/${draft.id}` : '/api/inbox/quick-replies', {
      method: draft.id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: draft.label, text: draft.text }),
    });
    const body = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) return toast.error(body?.error ?? 'No se pudo guardar');
    toast.success(draft.id ? 'Respuesta actualizada' : 'Respuesta rápida creada');
    setDraft(null);
    reload();
  };

  const remove = async (q: QuickReply) => {
    if (!window.confirm(`¿Borrar la respuesta «${q.label}»? Se quita para todo el equipo.`)) return;
    const res = await fetch(`/api/inbox/quick-replies/${q.id}`, { method: 'DELETE' });
    if (!res.ok) return toast.error((await res.json().catch(() => null))?.error ?? 'No se pudo borrar');
    if (draft?.id === q.id) setDraft(null);
    reload();
  };

  const move = async (index: number, dir: -1 | 1) => {
    const next = [...list];
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    if (cache) cache = { ...cache, replies: next }; // se ve al instante
    subscribers.forEach((fn) => fn());
    const res = await fetch('/api/inbox/quick-replies', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: next.map((q) => q.id) }),
    });
    if (!res.ok) {
      toast.error('No se pudo cambiar el orden');
      reload();
    }
  };

  const insertName = () => {
    const el = textRef.current;
    if (!draft || !el) return;
    const start = el.selectionStart ?? draft.text.length;
    const end = el.selectionEnd ?? start;
    const text = `${draft.text.slice(0, start)}{nombre}${draft.text.slice(end)}`;
    setDraft({ ...draft, text });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + 8, start + 8);
    });
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-w-xl gap-0 p-0">
        <DialogHeader className="border-b p-5 pb-4">
          <DialogTitle className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300">
              <Zap className="h-4 w-4 fill-current" />
            </span>
            Respuestas rápidas
          </DialogTitle>
          <DialogDescription>
            Botones con mensajes listos para contestar en un clic. Son de toda la agencia: las ve todo el equipo.
            {!canEdit && ' Solo quien administra o supervisa puede cambiarlas.'}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[55dvh] space-y-2 overflow-y-auto p-5">
          {list.length === 0 && !draft && <p className="py-6 text-center text-sm text-muted-foreground">Todavía no hay respuestas rápidas.</p>}
          <AnimatePresence initial={false}>
            {list.map((q, i) =>
              draft?.id === q.id ? (
                <Editor key={q.id} draft={draft} setDraft={setDraft} textRef={textRef} onInsertName={insertName} onSave={save} onCancel={() => setDraft(null)} busy={busy} />
              ) : (
                <motion.div
                  key={q.id}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  transition={{ duration: 0.18 }}
                  className="group flex items-start gap-3 rounded-xl border bg-card p-3 transition hover:border-violet-200 hover:shadow-sm dark:hover:border-violet-500/30"
                >
                  <span className="mt-0.5 shrink-0 rounded-lg border border-violet-200 bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-200">{q.label}</span>
                  <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{q.text}</p>
                  {canEdit && (
                    <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition group-hover:opacity-100">
                      <IconBtn label="Subir" disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp className="h-3.5 w-3.5" />
                      </IconBtn>
                      <IconBtn label="Bajar" disabled={i === list.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown className="h-3.5 w-3.5" />
                      </IconBtn>
                      <IconBtn label="Editar" onClick={() => setDraft({ id: q.id, label: q.label, text: q.text })}>
                        <Pencil className="h-3.5 w-3.5" />
                      </IconBtn>
                      <IconBtn label="Borrar" danger onClick={() => remove(q)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconBtn>
                    </div>
                  )}
                </motion.div>
              )
            )}
          </AnimatePresence>
          {draft && !draft.id && <Editor draft={draft} setDraft={setDraft} textRef={textRef} onInsertName={insertName} onSave={save} onCancel={() => setDraft(null)} busy={busy} />}
        </div>

        <div className="flex items-center justify-between gap-2 border-t p-4">
          <span className="text-[11px] text-muted-foreground">{list.length} de 30</span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cerrar
            </Button>
            {canEdit && !draft && (
              <Button onClick={() => setDraft({ id: null, label: '', text: '' })} disabled={list.length >= 30} className="bg-violet-600 text-white hover:bg-violet-700">
                <Plus className="mr-1.5 h-4 w-4" /> Nueva respuesta
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Editor({
  draft,
  setDraft,
  textRef,
  onInsertName,
  onSave,
  onCancel,
  busy,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  textRef: React.RefObject<HTMLTextAreaElement | null>;
  onInsertName: () => void;
  onSave: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const preview = fillQuickReply(draft.text, 'Ana López');
  return (
    <motion.div layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-3 rounded-xl border-2 border-violet-300 bg-violet-50/40 p-3 dark:border-violet-500/40 dark:bg-violet-500/5">
      <div className="space-y-1">
        <Label className="text-xs">Nombre del botón</Label>
        <Input autoFocus value={draft.label} maxLength={24} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Ej. Datos de pago" className="h-9 bg-background" />
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <Label className="text-xs">Mensaje</Label>
          <button type="button" onClick={onInsertName} className="inline-flex items-center gap-1 rounded-md bg-violet-100 px-1.5 py-0.5 text-[11px] font-medium text-violet-700 transition hover:bg-violet-200 dark:bg-violet-500/15 dark:text-violet-200">
            <UserRound className="h-3 w-3" /> Insertar nombre del cliente
          </button>
        </div>
        <textarea
          ref={textRef}
          value={draft.text}
          maxLength={1000}
          rows={4}
          onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          placeholder="Ej. Hola {nombre}, te comparto los datos para depositar…"
          className="block w-full resize-none rounded-lg border bg-background px-3 py-2 text-base sm:text-sm outline-none transition placeholder:text-muted-foreground focus:border-violet-400 focus:ring-2 focus:ring-violet-400/20"
        />
        {draft.text.includes('{nombre}') && (
          <p className="text-[11px] text-muted-foreground">
            Así se verá: <span className="text-foreground">{preview.length > 120 ? `${preview.slice(0, 120)}…` : preview}</span>
          </p>
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancelar
        </Button>
        <Button size="sm" onClick={onSave} disabled={busy || !draft.label.trim() || !draft.text.trim()} className="bg-violet-600 text-white hover:bg-violet-700">
          {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} Guardar
        </Button>
      </div>
    </motion.div>
  );
}

function IconBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={cn('flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent disabled:pointer-events-none disabled:opacity-30', danger ? 'hover:text-red-600' : 'hover:text-foreground')}
    >
      {children}
    </button>
  );
}

