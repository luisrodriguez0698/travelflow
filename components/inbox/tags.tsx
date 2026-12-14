'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Loader2, Pencil, Plus, Settings2, Tag, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { MAX_TAGS_PER_CHAT, TAG_COLOR_KEYS, type InboxTagDTO, type TagColor } from '@/lib/inbox-shared';

// Clases completas aqui (Tailwind no revisa lib/)
export const TAG_STYLE: Record<TagColor, { chip: string; dot: string }> = {
  violet: { chip: 'bg-violet-500/10 text-violet-700 ring-violet-500/25 dark:text-violet-300', dot: 'bg-violet-500' },
  sky: { chip: 'bg-sky-500/10 text-sky-700 ring-sky-500/25 dark:text-sky-300', dot: 'bg-sky-500' },
  emerald: { chip: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300', dot: 'bg-emerald-500' },
  amber: { chip: 'bg-amber-500/15 text-amber-800 ring-amber-500/30 dark:text-amber-300', dot: 'bg-amber-500' },
  rose: { chip: 'bg-rose-500/10 text-rose-700 ring-rose-500/25 dark:text-rose-300', dot: 'bg-rose-500' },
  orange: { chip: 'bg-orange-500/10 text-orange-700 ring-orange-500/25 dark:text-orange-300', dot: 'bg-orange-500' },
  teal: { chip: 'bg-teal-500/10 text-teal-700 ring-teal-500/25 dark:text-teal-300', dot: 'bg-teal-500' },
  slate: { chip: 'bg-slate-500/10 text-slate-700 ring-slate-500/25 dark:text-slate-300', dot: 'bg-slate-500' },
};

// ── Almacen compartido: una sola lista para toda la app, al dia en tiempo real ──
let tags: InboxTagDTO[] | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const setTags = (next: InboxTagDTO[]) => {
  tags = next;
  emit();
};

function refresh(): Promise<void> {
  loading ??= fetch('/api/inbox/tags', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => b?.tags && setTags(b.tags))
    .catch(() => {})
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function useInboxTags() {
  const list = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => tags,
    () => null
  );
  useEffect(() => {
    if (!tags) refresh();
  }, []);
  useRealtimeEvent('inbox:tags', () => refresh());
  const byId = useMemo(() => new Map((list ?? []).map((t) => [t.id, t])), [list]);
  return { tags: list ?? [], byId, ready: !!list };
}

export function TagChip({ tag, className }: { tag: Pick<InboxTagDTO, 'name' | 'color'>; className?: string }) {
  return (
    <span className={cn('inline-flex max-w-[9rem] shrink-0 items-center gap-1 truncate rounded-full px-1.5 py-px text-[10px] font-semibold ring-1 ring-inset', TAG_STYLE[tag.color].chip, className)}>
      <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', TAG_STYLE[tag.color].dot)} />
      <span className="truncate">{tag.name}</span>
    </span>
  );
}

/** Chips de un chat: muestra hasta `max` y el resto como "+n". */
export function TagChips({ ids, max = 2, className }: { ids: string[]; max?: number; className?: string }) {
  const { byId } = useInboxTags();
  const list = ids.map((id) => byId.get(id)).filter((t): t is InboxTagDTO => !!t);
  if (!list.length) return null;
  return (
    <span className={cn('flex min-w-0 items-center gap-1 overflow-hidden', className)}>
      {list.slice(0, max).map((t) => (
        <TagChip key={t.id} tag={t} />
      ))}
      {list.length > max && (
        <span className="shrink-0 text-[10px] font-medium text-muted-foreground" title={list.slice(max).map((t) => t.name).join(', ')}>
          +{list.length - max}
        </span>
      )}
    </span>
  );
}

async function createTag(name: string, color: TagColor): Promise<InboxTagDTO> {
  const res = await fetch('/api/inbox/tags', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, color }) });
  const b = await res.json().catch(() => null);
  if (!res.ok) throw new Error(b?.error ?? 'No se pudo crear la etiqueta');
  setTags([...(tags ?? []), b.tag].sort((a, z) => a.name.localeCompare(z.name, 'es')));
  return b.tag;
}

/** Siguiente color sin usar, para que las etiquetas nuevas se distingan solas. */
const nextColor = (list: InboxTagDTO[]): TagColor => TAG_COLOR_KEYS.find((c) => !list.some((t) => t.color === c)) ?? TAG_COLOR_KEYS[list.length % TAG_COLOR_KEYS.length];

/** Boton para poner/quitar etiquetas de un chat. Buscar y crear en el mismo lugar. */
export function TagMenu({ value, onChange, canManage, className }: { value: string[]; onChange: (ids: string[]) => void; canManage: boolean; className?: string }) {
  const { tags: list } = useInboxTags();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [manage, setManage] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const shown = list.filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase()));
  const exact = list.some((t) => t.name.toLowerCase() === q.trim().toLowerCase());

  const toggle = (id: string) => {
    if (value.includes(id)) onChange(value.filter((x) => x !== id));
    else if (value.length >= MAX_TAGS_PER_CHAT) toast.error(`Máximo ${MAX_TAGS_PER_CHAT} etiquetas por chat`);
    else onChange([...value, id]);
  };

  const create = async () => {
    const name = q.trim();
    if (!name || exact || busy) return;
    setBusy(true);
    try {
      const tag = await createTag(name, nextColor(list));
      setQ('');
      if (value.length < MAX_TAGS_PER_CHAT) onChange([...value, tag.id]);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Popover open={open} onOpenChange={(v) => (setOpen(v), v || setQ(''))}>
        <PopoverTrigger asChild>
          <Button size="icon" variant="ghost" className={cn('h-8 w-8 shrink-0', value.length ? 'text-violet-600 dark:text-violet-300' : 'text-muted-foreground', className)} title="Etiquetas" aria-label="Etiquetas">
            <Tag className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-64 p-0"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            input.current?.focus();
          }}
        >
          <div className="border-b p-2">
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value.slice(0, 24))}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                if (shown.length === 1 && exact) toggle(shown[0].id);
                else create();
              }}
              placeholder="Buscar o crear etiqueta…"
              className="h-9 w-full rounded-lg bg-muted/50 px-2.5 text-base outline-none ring-primary/30 focus:ring-2 sm:text-sm"
            />
          </div>
          <div className="max-h-64 overflow-y-auto p-1">
            {shown.map((t) => {
              const on = value.includes(t.id);
              return (
                <button key={t.id} type="button" onClick={() => toggle(t.id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition hover:bg-muted">
                  <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border transition', on ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40')}>
                    {on && <Check className="h-3 w-3" />}
                  </span>
                  <TagChip tag={t} className="max-w-[11rem] text-[11px]" />
                </button>
              );
            })}
            {q.trim() && !exact && (
              <button type="button" onClick={create} disabled={busy} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-primary transition hover:bg-muted">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Crear «{q.trim()}»
              </button>
            )}
            {!list.length && !q && <p className="px-2 py-4 text-center text-xs text-muted-foreground">Escribe para crear tu primera etiqueta: «Luna de miel», «Grupo», «VIP»…</p>}
          </div>
          {canManage && list.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setManage(true);
              }}
              className="flex w-full items-center gap-2 border-t px-3 py-2 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <Settings2 className="h-3.5 w-3.5" /> Administrar etiquetas
            </button>
          )}
        </PopoverContent>
      </Popover>
      <TagManager open={manage} onOpenChange={setManage} />
    </>
  );
}

/** Renombrar, recolorear y borrar (quien supervisa). */
export function TagManager({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { tags: list } = useInboxTags();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');

  const save = async (t: InboxTagDTO, data: { name?: string; color?: TagColor }) => {
    const before = tags;
    setTags((tags ?? []).map((x) => (x.id === t.id ? { ...x, ...data } : x)));
    const res = await fetch(`/api/inbox/tags/${t.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (!res.ok) {
      if (before) setTags(before);
      toast.error((await res.json().catch(() => null))?.error ?? 'No se pudo guardar');
    }
  };

  const remove = async (t: InboxTagDTO) => {
    if (!window.confirm(`¿Borrar «${t.name}»?${t.count ? ` Se quitará de ${t.count} chat${t.count === 1 ? '' : 's'}.` : ''}`)) return;
    const before = tags;
    setTags((tags ?? []).filter((x) => x.id !== t.id));
    const res = await fetch(`/api/inbox/tags/${t.id}`, { method: 'DELETE' });
    if (!res.ok) {
      if (before) setTags(before);
      toast.error((await res.json().catch(() => null))?.error ?? 'No se pudo borrar');
    } else toast.success(`«${t.name}» borrada`);
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="max-w-md">
        <ResponsiveDialogTitle className="text-base">Etiquetas de la bandeja</ResponsiveDialogTitle>
        <p className="text-xs text-muted-foreground">Los cambios se ven al instante en los chats de todo el equipo.</p>
        <div className="mt-3 max-h-[60vh] space-y-1 overflow-y-auto">
          {list.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center gap-2 rounded-lg px-1 py-1.5">
              {editing === t.id ? (
                <form
                  className="flex min-w-0 flex-1 gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const n = name.trim();
                    if (n && n !== t.name) save(t, { name: n });
                    setEditing(null);
                  }}
                >
                  <input autoFocus value={name} maxLength={24} onChange={(e) => setName(e.target.value)} className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-base outline-none ring-primary/30 focus:ring-2 sm:text-sm" />
                  <Button type="submit" size="sm" className="h-8">
                    Guardar
                  </Button>
                </form>
              ) : (
                <>
                  <TagChip tag={t} className="max-w-[10rem] text-[11px]" />
                  <span className="text-[11px] tabular-nums text-muted-foreground">{t.count ?? 0} chats</span>
                  <div className="ml-auto flex items-center gap-0.5">
                    {TAG_COLOR_KEYS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => c !== t.color && save(t, { color: c })}
                        aria-label={`Color ${c}`}
                        className={cn('h-4 w-4 rounded-full transition hover:scale-110', TAG_STYLE[c].dot, c === t.color ? 'ring-2 ring-foreground/60 ring-offset-1 ring-offset-background' : 'opacity-60')}
                      />
                    ))}
                    <Button
                      size="icon"
                      variant="ghost"
                      className="ml-1 h-7 w-7 text-muted-foreground"
                      onClick={() => {
                        setEditing(t.id);
                        setName(t.name);
                      }}
                      aria-label="Renombrar"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground hover:text-red-600" onClick={() => remove(t)} aria-label="Borrar">
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </>
              )}
            </div>
          ))}
          {!list.length && <p className="py-6 text-center text-sm text-muted-foreground">Aún no hay etiquetas.</p>}
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
