'use client';

import { useEffect, useRef, useState } from 'react';
import { Zoomable } from '@/components/ui/zoomable';
import Link from 'next/link';
import { Reorder, useDragControls } from 'framer-motion';
import { ArrowDown, ArrowLeft, ArrowUp, Copy, ExternalLink, GripVertical, ImagePlus, Loader2, Palette, Pencil, Plane, Plus, Redo2, Save, Trash2, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { compressImage } from '@/components/package-image-upload';
import type { InvitationEvent, InvitationGuest } from '@/lib/special-events';
import {
  BLOCK_INFO,
  BLOCK_PADS,
  DESIGN_PRESETS,
  FONTS,
  cloneBlock,
  defaultDesign,
  designSchema,
  newBlock,
  parseDesign,
  setInlineText,
  type BlockPad,
  type BlockStyle,
  type BlockType,
  type DesignBlock,
  type EventDesign,
  type FontKey,
  type ImageFocus,
} from '@/lib/event-design';
import { CustomInvitation } from './custom-invitation';

const ADDABLE: BlockType[] = ['cover', 'text', 'details', 'countdown', 'image', 'schedule', 'map', 'dresscode', 'button', 'spacer', 'divider'];

const SAMPLE_GUEST: InvitationGuest = { name: 'Invitado de ejemplo', token: 'vista-previa-0000000000000000', status: 'PENDING', checkedIn: false, supplier: null };

/** Sube una imagen al almacenamiento de la agencia y regresa su URL publica. */
async function uploadImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Elige una imagen');
  const { blob, contentType } = await compressImage(file);
  const ext = contentType === 'image/webp' ? 'webp' : contentType === 'image/png' ? 'png' : 'jpg';
  const name = `${file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'imagen'}.${ext}`;
  const res = await fetch('/api/upload/presigned', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: name, contentType, size: blob.size, folder: 'uploads' }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudo subir la imagen');
  const { uploadUrl, publicUrl } = await res.json();
  const put = await fetch(uploadUrl, { method: 'PUT', body: blob, headers: { 'Content-Type': contentType } });
  if (!put.ok) throw new Error('No se pudo subir la imagen');
  if (!/^https:\/\//.test(publicUrl)) throw new Error('El almacenamiento de imágenes no tiene URL pública (R2_PUBLIC_URL)');
  return publicUrl as string;
}

function ImageField({ value, onChange, label = 'Imagen' }: { value?: string; onChange: (url: string) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      onChange(await uploadImage(file));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <div className="flex items-center gap-2">
        {value ? (
          <Zoomable src={value} name={label} className="h-14 w-20 shrink-0 rounded-md border" iconClassName="bottom-1 right-1 h-5 w-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={value} alt="" className="h-full w-full object-cover" />
          </Zoomable>
        ) : (
          <div className="flex h-14 w-20 items-center justify-center rounded-md border border-dashed text-muted-foreground">
            <ImagePlus className="h-5 w-5" />
          </div>
        )}
        <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-2 h-4 w-4" />}
          {value ? 'Cambiar' : 'Subir'}
        </Button>
        {value && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange('')}>
            Quitar
          </Button>
        )}
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={pick} />
      </div>
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-10 cursor-pointer rounded border bg-transparent p-0.5" />
      {label}
    </label>
  );
}

/** Color opcional: vacio = el del tema. */
function OptionalColor({ label, value, fallback, onChange }: { label: string; value?: string; fallback: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <input
        type="color"
        value={value || fallback}
        onChange={(e) => onChange(e.target.value)}
        className={cn('h-8 w-10 cursor-pointer rounded border bg-transparent p-0.5', !value && 'opacity-40')}
        aria-label={label}
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {value ? (
        <button type="button" onClick={() => onChange('')} className="text-xs text-muted-foreground underline">
          Quitar
        </button>
      ) : (
        <span className="text-xs text-muted-foreground">Del tema</span>
      )}
    </div>
  );
}

/** Estilo propio del bloque: fondo, color de letra y espacio. */
function BlockStyleFields({ block, theme, onChange }: { block: DesignBlock; theme: EventDesign['theme']; onChange: (b: DesignBlock) => void }) {
  const s = block.style ?? {};
  const set = (patch: Partial<BlockStyle>) => {
    const next = { ...s, ...patch };
    // Sin nada propio no se guarda el objeto vacio
    const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v)) as BlockStyle;
    onChange({ ...block, style: Object.keys(clean).length ? clean : undefined });
  };
  return (
    <div className="space-y-2.5 border-t pt-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Estilo del bloque</p>
      <OptionalColor label="Fondo" value={s.bg} fallback={theme.surface} onChange={(bg) => set({ bg })} />
      <OptionalColor label="Color de letra" value={s.color} fallback={theme.text} onChange={(color) => set({ color })} />
      <div className="space-y-1.5">
        <Label className="text-xs">Espacio alrededor</Label>
        <div className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
          {(Object.keys(BLOCK_PADS) as BlockPad[]).map((p) => {
            const active = (s.pad ?? (s.bg ? 'md' : 'none')) === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => set({ pad: p })}
                className={cn('rounded-md py-1 text-xs font-medium', active ? 'bg-background shadow' : 'text-muted-foreground hover:text-foreground')}
              >
                {BLOCK_PADS[p].label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const FOCUS_LABELS: Record<ImageFocus, string> = { top: 'Arriba', center: 'Centro', bottom: 'Abajo' };

/** Que parte de la foto se ve cuando se recorta. */
function FocusField({ value, onChange }: { value?: ImageFocus; onChange: (f: ImageFocus) => void }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">Parte de la foto que se ve</Label>
      <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
        {(Object.keys(FOCUS_LABELS) as ImageFocus[]).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => onChange(f)}
            className={cn('rounded-md py-1 text-xs font-medium', (value ?? 'center') === f ? 'bg-background shadow' : 'text-muted-foreground hover:text-foreground')}
          >
            {FOCUS_LABELS[f]}
          </button>
        ))}
      </div>
    </div>
  );
}

function BlockRow({ block, selected, onSelect, onRemove }: { block: DesignBlock; selected: boolean; onSelect: () => void; onRemove?: () => void }) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      value={block}
      dragListener={false}
      dragControls={controls}
      className={cn('flex items-center gap-2 rounded-lg border bg-card px-2 py-2 text-sm', selected && 'border-sky-500 ring-1 ring-sky-500')}
    >
      <button
        type="button"
        onPointerDown={(e) => controls.start(e)}
        className="cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-muted active:cursor-grabbing"
        aria-label="Arrastrar para mover"
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <button type="button" onClick={onSelect} className="min-w-0 flex-1 text-left">
        <span className="block truncate font-medium">{BLOCK_INFO[block.type].label}</span>
        {block.type === 'text' && <span className="block truncate text-xs text-muted-foreground">{block.text}</span>}
        {block.type === 'cover' && <span className="block truncate text-xs text-muted-foreground">{block.title}</span>}
      </button>
      {onRemove ? (
        <button type="button" onClick={onRemove} className="rounded p-1 text-muted-foreground hover:bg-red-500/10 hover:text-red-600" aria-label="Quitar bloque">
          <Trash2 className="h-4 w-4" />
        </button>
      ) : (
        <span className="px-1 text-[10px] uppercase text-muted-foreground">fijo</span>
      )}
    </Reorder.Item>
  );
}

/** Campos del bloque seleccionado. */
function BlockFields({ block, onChange }: { block: DesignBlock; onChange: (b: DesignBlock) => void }) {
  switch (block.type) {
    case 'cover':
      return (
        <div className="space-y-3">
          <ImageField value={block.image} onChange={(image) => onChange({ ...block, image })} label="Foto de portada" />
          {block.image && <FocusField value={block.focus} onChange={(focus) => onChange({ ...block, focus })} />}
          <div className="space-y-1.5">
            <Label className="text-xs">Título</Label>
            <Input value={block.title} maxLength={120} onChange={(e) => onChange({ ...block, title: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Subtítulo</Label>
            <Input value={block.subtitle} maxLength={200} onChange={(e) => onChange({ ...block, subtitle: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Oscurecer la foto ({block.overlay}%)</Label>
            <input type="range" min={0} max={85} value={block.overlay} onChange={(e) => onChange({ ...block, overlay: Number(e.target.value) })} className="w-full" />
          </div>
        </div>
      );
    case 'text':
      return (
        <div className="space-y-3">
          <Textarea rows={5} value={block.text} maxLength={2000} onChange={(e) => onChange({ ...block, text: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <Select value={block.align} onValueChange={(v) => onChange({ ...block, align: v as 'left' | 'center' })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="center">Centrado</SelectItem>
                <SelectItem value="left">A la izquierda</SelectItem>
              </SelectContent>
            </Select>
            <Select value={block.size} onValueChange={(v) => onChange({ ...block, size: v as 'sm' | 'md' | 'lg' })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sm">Chico</SelectItem>
                <SelectItem value="md">Normal</SelectItem>
                <SelectItem value="lg">Grande</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      );
    case 'countdown':
      return (
        <div className="space-y-1.5">
          <Label className="text-xs">Texto arriba</Label>
          <Input value={block.label} maxLength={80} onChange={(e) => onChange({ ...block, label: e.target.value })} />
        </div>
      );
    case 'image':
      return (
        <div className="space-y-3">
          <ImageField value={block.image} onChange={(image) => onChange({ ...block, image })} />
          {block.image && <FocusField value={block.focus} onChange={(focus) => onChange({ ...block, focus })} />}
          <div className="space-y-1.5">
            <Label className="text-xs">Pie de foto</Label>
            <Input value={block.caption} maxLength={160} onChange={(e) => onChange({ ...block, caption: e.target.value })} />
          </div>
        </div>
      );
    case 'schedule':
      return (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Título</Label>
            <Input value={block.title} maxLength={80} onChange={(e) => onChange({ ...block, title: e.target.value })} />
          </div>
          {block.items.map((it, i) => (
            <div key={i} className="flex gap-2">
              <Input
                className="w-24"
                value={it.time}
                maxLength={20}
                placeholder="19:00"
                onChange={(e) => onChange({ ...block, items: block.items.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)) })}
              />
              <Input
                value={it.label}
                maxLength={120}
                placeholder="Actividad"
                onChange={(e) => onChange({ ...block, items: block.items.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
              />
              <Button type="button" variant="ghost" size="icon" onClick={() => onChange({ ...block, items: block.items.filter((_, j) => j !== i) })} aria-label="Quitar">
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {block.items.length < 20 && (
            <Button type="button" variant="outline" size="sm" onClick={() => onChange({ ...block, items: [...block.items, { time: '', label: '' }] })}>
              <Plus className="mr-1 h-4 w-4" /> Agregar actividad
            </Button>
          )}
        </div>
      );
    case 'rsvp':
      return (
        <div className="space-y-1.5">
          <Label className="text-xs">Título</Label>
          <Input value={block.title} maxLength={80} onChange={(e) => onChange({ ...block, title: e.target.value })} />
          <p className="text-xs text-muted-foreground">Aquí el invitado escribe su teléfono, confirma y recibe su QR para la entrada. Funciona igual que en el pase de abordar.</p>
        </div>
      );
    case 'button':
      return (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Texto del botón</Label>
            <Input value={block.label} maxLength={60} onChange={(e) => onChange({ ...block, label: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Link (https://…)</Label>
            <Input value={block.url} maxLength={600} placeholder="https://" onChange={(e) => onChange({ ...block, url: e.target.value.trim() })} />
          </div>
        </div>
      );
    case 'spacer':
      return (
        <Select value={block.size} onValueChange={(v) => onChange({ ...block, size: v as 'sm' | 'md' | 'lg' })}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="sm">Poco</SelectItem>
            <SelectItem value="md">Normal</SelectItem>
            <SelectItem value="lg">Mucho</SelectItem>
          </SelectContent>
        </Select>
      );
    default:
      return <p className="text-sm text-muted-foreground">{BLOCK_INFO[block.type].hint}. Se edita en los datos del evento.</p>;
  }
}

const HISTORY_MAX = 50;
const HISTORY_MERGE_MS = 700;
const DRAFT_MAX_AGE = 30 * 86_400_000;

/** Borrador guardado en este equipo (validado igual que en el servidor). */
function readDraft(key: string): { design: EventDesign; mode: 'AVIATION' | 'CUSTOM' } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null') as { design?: unknown; mode?: unknown; at?: unknown } | null;
    if (!raw || typeof raw.at !== 'number' || Date.now() - raw.at > DRAFT_MAX_AGE) return null;
    const design = parseDesign(raw.design);
    if (!design) return null;
    return { design, mode: raw.mode === 'AVIATION' ? 'AVIATION' : 'CUSTOM' };
  } catch {
    return null;
  }
}

/** Editor del diseño de una invitacion (solo para este evento). */
export function DesignEditor({ eventId }: { eventId: string }) {
  const [loading, setLoading] = useState(true);
  const [event, setEvent] = useState<InvitationEvent | null>(null);
  const [publicUrl, setPublicUrl] = useState('');
  const [mode, setMode] = useState<'AVIATION' | 'CUSTOM'>('AVIATION');
  const [aviationAllowed, setAviationAllowed] = useState(false);
  const [design, setDesign] = useState<EventDesign | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [asGuest, setAsGuest] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const phone = useRef<HTMLDivElement>(null);

  /** Lleva la vista previa al bloque indicado y lo resalta un momento. */
  const focusPreview = (selector: string) => {
    // Espera a que la vista previa se vuelva a pintar (cambia de invitado a anonimo)
    window.setTimeout(() => {
      const box = phone.current;
      const el = box?.querySelector<HTMLElement>(selector);
      if (!box || !el) return;
      const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 24;
      box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      el.animate([{ boxShadow: '0 0 0 3px rgb(14 165 233 / 0.9)' }, { boxShadow: '0 0 0 3px rgb(14 165 233 / 0)' }], { duration: 1200, easing: 'ease-out' });
    }, 60);
  };
  const viewAs = (guest: boolean) => {
    setAsGuest(guest);
    // Lo que cambia entre uno y otro es la confirmacion (y el lugar): se lleva ahi
    focusPreview('[data-block-type="rsvp"]');
  };

  // Borrador en este equipo: lo que no se ha guardado no se pierde si se cierra la pestaña
  // (no se publica solo: los invitados solo ven lo que se guarda)
  const draftKey = `niix:diseno:${eventId}`;
  const [draftSaved, setDraftSaved] = useState(false);

  useEffect(() => {
    fetch(`/api/events/${eventId}/design`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setEvent(d.event);
        setPublicUrl(d.publicUrl);
        setAviationAllowed(d.aviationAllowed === true);
        const serverMode: 'AVIATION' | 'CUSTOM' = d.design === 'CUSTOM' ? 'CUSTOM' : 'AVIATION';
        // Sin diseño propio todavia: se parte de la plantilla base (la que ya ven los invitados)
        const serverDesign: EventDesign | null = d.customDesign ?? (d.aviationAllowed ? null : defaultDesign());
        setMode(serverMode);
        setDesign(serverDesign);

        const draft = readDraft(draftKey);
        if (draft && JSON.stringify(draft.design) !== JSON.stringify(serverDesign)) {
          setDesign(draft.design);
          setMode(draft.mode === 'AVIATION' && d.aviationAllowed ? 'AVIATION' : 'CUSTOM');
          setDirty(true);
          toast('Recuperamos los cambios que no guardaste', {
            description: 'Guárdalos para que tus invitados los vean.',
            duration: 8000,
            action: {
              label: 'Descartar',
              onClick: () => {
                setDesign(serverDesign);
                setMode(serverMode);
                setPast([]);
                setFuture([]);
                setSelected(null);
                setDirty(false);
                localStorage.removeItem(draftKey);
              },
            },
          });
        }
      })
      .catch(() => toast.error('No se pudo cargar el diseño'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    setDraftSaved(false);
    if (!dirty || !design) return;
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify({ design, mode, at: Date.now() }));
        setDraftSaved(true);
      } catch {
        // Sin espacio o modo privado: solo no hay borrador
      }
    }, 600);
    return () => window.clearTimeout(t);
  }, [design, mode, dirty, draftKey]);

  // ── Deshacer / rehacer ──
  const [past, setPast] = useState<EventDesign[]>([]);
  const [future, setFuture] = useState<EventDesign[]>([]);
  const lastChange = useRef(0);

  const update = (next: EventDesign, step = false) => {
    const now = Date.now();
    // Cambios seguidos (escribir, mover un color) cuentan como un solo paso
    if (design && (step || now - lastChange.current > HISTORY_MERGE_MS)) setPast((p) => [...p.slice(-(HISTORY_MAX - 1)), design]);
    lastChange.current = now;
    setFuture([]);
    setDesign(next);
    setDirty(true);
  };
  const keepSelection = (d: EventDesign) => setSelected((id) => (id && d.blocks.some((b) => b.id === id) ? id : null));
  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev || !design) return;
    setPast(past.slice(0, -1));
    setFuture((f) => [design, ...f]);
    setDesign(prev);
    keepSelection(prev);
    lastChange.current = 0;
    setDirty(true);
  };
  const redo = () => {
    const next = future[0];
    if (!next || !design) return;
    setFuture(future.slice(1));
    setPast((p) => [...p, design]);
    setDesign(next);
    keepSelection(next);
    lastChange.current = 0;
    setDirty(true);
  };

  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y (dentro de un campo de texto se deja el deshacer del navegador)
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e) => {
    if (!(e.ctrlKey || e.metaKey) || mode !== 'CUSTOM') return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if ((k === 'z' && e.shiftKey) || k === 'y') {
      e.preventDefault();
      redo();
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const setTheme = (patch: Partial<EventDesign['theme']>) => design && update({ ...design, theme: { ...design.theme, ...patch } });
  const setBlock = (b: DesignBlock) => design && update({ ...design, blocks: design.blocks.map((x) => (x.id === b.id ? b : x)) });

  // ── Acciones sobre un bloque (barrita de la vista previa) ──
  const moveBlock = (id: string, dir: -1 | 1) => {
    if (!design) return;
    const i = design.blocks.findIndex((b) => b.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= design.blocks.length) return;
    const blocks = [...design.blocks];
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    update({ ...design, blocks }, true);
    focusPreview(`[data-block-id="${id}"]`);
  };
  const duplicateBlock = (id: string) => {
    if (!design || design.blocks.length >= 30) return;
    const i = design.blocks.findIndex((b) => b.id === id);
    if (i < 0 || design.blocks[i].type === 'rsvp') return;
    const copy = cloneBlock(design.blocks[i]);
    const blocks = [...design.blocks];
    blocks.splice(i + 1, 0, copy);
    update({ ...design, blocks }, true);
    setSelected(copy.id);
  };
  const removeBlock = (id: string) => {
    if (!design) return;
    const b = design.blocks.find((x) => x.id === id);
    if (!b || b.type === 'rsvp') return;
    update({ ...design, blocks: design.blocks.filter((x) => x.id !== id) }, true);
    if (selected === id) setSelected(null);
    toast(`Quitaste "${BLOCK_INFO[b.type].label}"`, { action: { label: 'Deshacer', onClick: () => undoRef.current() } });
  };
  // Para los toasts (se ejecutan despues, con el estado de ese momento)
  const undoRef = useRef(undo);
  undoRef.current = undo;

  const editText = (id: string, field: string, value: string) => {
    const b = design?.blocks.find((x) => x.id === id);
    if (b) setBlock(setInlineText(b, field, value));
  };

  const applyPreset = (key: string) => {
    const p = DESIGN_PRESETS.find((x) => x.key === key);
    if (!p) return;
    const hadDesign = !!design;
    // Copia con ids nuevos
    update({ theme: { ...p.design.theme }, blocks: p.design.blocks.map((b) => cloneBlock(b)) }, true);
    setMode('CUSTOM');
    setSelected(null);
    if (hadDesign) toast(`Plantilla "${p.label}" aplicada`, { action: { label: 'Deshacer', onClick: () => undoRef.current() } });
  };

  const addBlock = (type: BlockType) => {
    if (!design) return;
    const b = newBlock(type);
    // Se agrega antes de la confirmacion para que esta quede al final
    const idx = design.blocks.findIndex((x) => x.type === 'rsvp');
    const blocks = [...design.blocks];
    blocks.splice(idx >= 0 ? idx : blocks.length, 0, b);
    update({ ...design, blocks }, true);
    setSelected(b.id);
  };

  const save = async () => {
    if (mode === 'CUSTOM') {
      const check = designSchema.safeParse(design);
      if (!check.success) return toast.error(check.error.issues[0]?.message || 'Revisa el diseño');
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/events/${eventId}/design`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ design: mode, ...(design ? { customDesign: design } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      setDirty(false);
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // nada que limpiar
      }
      toast.success(mode === 'CUSTOM' ? 'Diseño guardado: tus invitados ya lo ven' : 'Se usará el pase de abordar');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!event) return <p className="py-20 text-center text-muted-foreground">No se encontró el evento.</p>;

  const selectedBlock = design?.blocks.find((b) => b.id === selected) ?? null;
  const previewEvent: InvitationEvent = asGuest ? event : { ...event, venueName: null, address: null, googleMapsUrl: null, appleMapsUrl: null, dressCode: null };

  return (
    <div className="space-y-4">
      {/* Barra superior */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/events" className="rounded-lg p-2 hover:bg-muted" aria-label="Volver a eventos">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold">
              <Palette className="h-6 w-6 text-pink-500" /> Diseño de la invitación
            </h1>
            <p className="text-sm text-muted-foreground">
              {event.name} · solo para este evento
              {dirty && draftSaved && <span className="ml-1 text-xs">· borrador guardado en este equipo</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mode === 'CUSTOM' && design && (
            <div className="flex rounded-lg border">
              <Button variant="ghost" size="icon" onClick={undo} disabled={past.length === 0} title="Deshacer (Ctrl+Z)" aria-label="Deshacer">
                <Undo2 className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" onClick={redo} disabled={future.length === 0} title="Rehacer (Ctrl+Shift+Z)" aria-label="Rehacer">
                <Redo2 className="h-4 w-4" />
              </Button>
            </div>
          )}
          {publicUrl && (
            <Button asChild variant="outline">
              <a href={publicUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-2 h-4 w-4" /> Ver invitación
              </a>
            </Button>
          )}
          <Button onClick={save} disabled={saving} variant="gradient">
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Guardar{dirty ? ' cambios' : ''}
          </Button>
        </div>
      </div>

      {/* Que diseño se usa (el pase de abordar solo para agencias con el diseño exclusivo) */}
      {aviationAllowed && (
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => {
            setMode('AVIATION');
            setDirty(true);
          }}
          className={cn('flex items-start gap-3 rounded-xl border p-3 text-left', mode === 'AVIATION' ? 'border-sky-500 bg-sky-500/10' : 'hover:bg-muted/40')}
        >
          <Plane className="mt-0.5 h-5 w-5 text-sky-500" />
          <span>
            <b className="block">Pase de abordar (exclusivo)</b>
            <span className="text-xs text-muted-foreground">La invitación animada con ventanilla, hecha para tu agencia.</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            if (!design) applyPreset('elegante');
            else {
              setMode('CUSTOM');
              setDirty(true);
            }
          }}
          className={cn('flex items-start gap-3 rounded-xl border p-3 text-left', mode === 'CUSTOM' ? 'border-pink-500 bg-pink-500/10' : 'hover:bg-muted/40')}
        >
          <Palette className="mt-0.5 h-5 w-5 text-pink-500" />
          <span>
            <b className="block">Mi diseño</b>
            <span className="text-xs text-muted-foreground">Arma tu invitación con bloques: arrastra, cambia colores, letra y fotos.</span>
          </span>
        </button>
      </div>
      )}

      {mode === 'CUSTOM' && design && (
        <>
          {/* Celular: editar / vista previa */}
          <div className="flex gap-1 rounded-lg bg-muted p-1 lg:hidden">
            {(['edit', 'preview'] as const).map((t) => (
              <button key={t} type="button" onClick={() => setTab(t)} className={cn('flex-1 rounded-md py-1.5 text-sm font-medium', tab === t && 'bg-background shadow')}>
                {t === 'edit' ? 'Editar' : 'Vista previa'}
              </button>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,400px)_1fr]">
            <div className={cn('space-y-4', tab === 'preview' && 'hidden lg:block')}>
              <Card className="space-y-3 p-4">
                <h2 className="font-semibold">Plantillas</h2>
                <div className="grid grid-cols-2 gap-2">
                  {DESIGN_PRESETS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyPreset(p.key)}
                      className="flex items-center gap-2 rounded-lg border p-2 text-left text-sm hover:bg-muted/40"
                    >
                      <span className="flex h-8 w-8 shrink-0 overflow-hidden rounded-md border">
                        <span className="w-1/2" style={{ background: p.design.theme.background }} />
                        <span className="w-1/2" style={{ background: p.design.theme.accent }} />
                      </span>
                      {p.label}
                    </button>
                  ))}
                </div>
              </Card>

              <Card className="space-y-3 p-4">
                <h2 className="font-semibold">Estilo</h2>
                <div className="grid grid-cols-2 gap-2">
                  <ColorField label="Fondo" value={design.theme.background} onChange={(background) => setTheme({ background })} />
                  <ColorField label="Tarjetas" value={design.theme.surface} onChange={(surface) => setTheme({ surface })} />
                  <ColorField label="Texto" value={design.theme.text} onChange={(text) => setTheme({ text })} />
                  <ColorField label="Acento" value={design.theme.accent} onChange={(accent) => setTheme({ accent })} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Letra</Label>
                  <Select value={design.theme.font} onValueChange={(v) => setTheme({ font: v as FontKey })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(FONTS) as FontKey[]).map((f) => (
                        <SelectItem key={f} value={f}>
                          <span style={{ fontFamily: FONTS[f].css }}>{FONTS[f].label}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <label className="flex items-center justify-between text-sm">
                  Esquinas redondeadas
                  <Switch checked={design.theme.rounded} onCheckedChange={(rounded) => setTheme({ rounded })} />
                </label>
                <ImageField value={design.theme.bgImage} onChange={(bgImage) => setTheme({ bgImage })} label="Imagen de fondo (opcional)" />
              </Card>

              <Card className="space-y-3 p-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold">Bloques</h2>
                  <span className="text-xs text-muted-foreground">Arrastra para ordenar</span>
                </div>
                <Reorder.Group axis="y" values={design.blocks} onReorder={(blocks) => update({ ...design, blocks })} className="space-y-1.5">
                  {design.blocks.map((b) => (
                    <BlockRow
                      key={b.id}
                      block={b}
                      selected={selected === b.id}
                      onSelect={() => {
                        setSelected(b.id);
                        focusPreview(`[data-block-id="${b.id}"]`);
                      }}
                      onRemove={b.type === 'rsvp' ? undefined : () => removeBlock(b.id)}
                    />
                  ))}
                </Reorder.Group>
                {design.blocks.length < 30 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Agregar</p>
                    <div className="flex flex-wrap gap-1.5">
                      {ADDABLE.map((t) => (
                        <button key={t} type="button" onClick={() => addBlock(t)} title={BLOCK_INFO[t].hint} className="rounded-full border px-2.5 py-1 text-xs hover:bg-muted">
                          + {BLOCK_INFO[t].label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </Card>

              {selectedBlock && (
                <Card className="space-y-3 p-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-semibold">{BLOCK_INFO[selectedBlock.type].label}</h2>
                    <button type="button" onClick={() => setSelected(null)} className="rounded p-1 hover:bg-muted" aria-label="Cerrar">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <BlockFields block={selectedBlock} onChange={setBlock} />
                  {selectedBlock.type !== 'spacer' && <BlockStyleFields block={selectedBlock} theme={design.theme} onChange={setBlock} />}
                </Card>
              )}
            </div>

            {/* Vista previa en un celular */}
            <div className={cn('lg:sticky lg:top-20 lg:self-start', tab === 'edit' && 'hidden lg:block')}>
              <div className="mb-2 flex items-center justify-center gap-2 text-xs">
                <span className="text-muted-foreground">Ver como:</span>
                <button type="button" onClick={() => viewAs(false)} className={cn('rounded-full px-2.5 py-1', !asGuest ? 'bg-foreground text-background' : 'border')}>
                  Sin identificarse
                </button>
                <button type="button" onClick={() => viewAs(true)} className={cn('rounded-full px-2.5 py-1', asGuest ? 'bg-foreground text-background' : 'border')}>
                  Invitado
                </button>
              </div>
              <p className="mb-2 text-center text-[11px] text-muted-foreground">
                {asGuest
                  ? 'Así lo ve quien abre su link personal: con su nombre, el lugar y su pase QR.'
                  : 'Así lo ve quien abre el link general: el lugar se oculta hasta que se identifica con su teléfono.'}
              </p>
              <p className="mb-2 text-center text-[11px] font-medium text-sky-600 dark:text-sky-400">
                Toca un bloque para moverlo o duplicarlo, y escribe directo sobre sus textos.
              </p>
              <div ref={phone} className="mx-auto h-[720px] w-full max-w-[390px] overflow-y-auto rounded-[2.5rem] border-[10px] border-slate-900 bg-white shadow-2xl">
                <CustomInvitation
                  key={asGuest ? 'guest' : 'anon'}
                  event={previewEvent}
                  guest={asGuest ? SAMPLE_GUEST : null}
                  design={design}
                  preview
                  selectedId={selected}
                  onSelect={setSelected}
                  onEditText={editText}
                  toolbar={(b) => {
                    const i = design.blocks.findIndex((x) => x.id === b.id);
                    const fixed = b.type === 'rsvp';
                    const tool = 'rounded-full p-1.5 hover:bg-white/15 disabled:opacity-30 disabled:hover:bg-transparent';
                    return (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute -top-4 right-2 z-20 flex items-center gap-0.5 rounded-full bg-slate-900 px-1.5 py-0.5 font-sans text-xs text-white shadow-lg ring-1 ring-white/10"
                      >
                        <span className="px-1.5 font-medium">{BLOCK_INFO[b.type].label}</span>
                        <button type="button" className={tool} onClick={() => moveBlock(b.id, -1)} disabled={i <= 0} title="Subir" aria-label="Subir">
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" className={tool} onClick={() => moveBlock(b.id, 1)} disabled={i >= design.blocks.length - 1} title="Bajar" aria-label="Bajar">
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        {!fixed && (
                          <button type="button" className={tool} onClick={() => duplicateBlock(b.id)} disabled={design.blocks.length >= 30} title="Duplicar" aria-label="Duplicar">
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button type="button" className={cn(tool, 'lg:hidden')} onClick={() => setTab('edit')} title="Editar" aria-label="Editar">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {!fixed && (
                          <button type="button" className={cn(tool, 'hover:bg-red-500/80')} onClick={() => removeBlock(b.id)} title="Quitar" aria-label="Quitar">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  }}
                />
              </div>
            </div>
          </div>
        </>
      )}

      {mode === 'AVIATION' && (
        <Card className="p-6 text-sm text-muted-foreground">
          Tus invitados verán el pase de abordar exclusivo de tu agencia. Si ya armaste uno propio, se queda guardado y puedes regresar a él cuando quieras.
          Presiona <b>Guardar</b> para aplicar el cambio.
        </Card>
      )}
    </div>
  );
}
