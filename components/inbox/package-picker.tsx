'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, ImageIcon, Loader2, Package, Search, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import type { InboxMessageDTO } from '@/lib/inbox-shared';
import type { HotelCardData } from '@/lib/inbox-package';
import { HotelCardImageModal } from '@/components/hotel-card-image-modal';

interface PackageItem {
  ref: string;
  kind: 'template' | 'destination' | 'package' | 'hotel';
  name: string;
  image: string | null;
  subtitle: string | null;
  hotel: HotelCardData | null;
  canAttach: boolean;
  fromPrice: number | null;
  nextDeparture: string | null;
  includes: number;
  text: string;
}

// Lista en memoria por conversacion: al reabrir sale al instante y se refresca atras
const cache = new Map<string, PackageItem[]>();

export function prefetchPackages(conversationId: string) {
  if (cache.has(conversationId)) return;
  fetch(`/api/inbox/conversations/${conversationId}/package`)
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => b?.packages && cache.set(conversationId, b.packages))
    .catch(() => {});
}

const KIND = {
  template: { label: 'Plantilla', tone: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  destination: { label: 'Destino', tone: 'bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  package: { label: 'Con salidas', tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  hotel: { label: 'Hotel', tone: 'bg-amber-500/15 text-amber-800 dark:text-amber-300' },
} as const;

const money = (n: number) => `$${n.toLocaleString('es-MX', { maximumFractionDigits: 0 })}`;

export function PackagePicker({
  conversationId,
  open,
  onOpenChange,
  onSent,
}: {
  conversationId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSent: (messages: InboxMessageDTO[]) => void;
}) {
  const [items, setItems] = useState<PackageItem[] | null>(() => cache.get(conversationId) ?? null);
  const [allowed, setAllowed] = useState(true);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<PackageItem | null>(null);
  const [text, setText] = useState('');
  const [withImage, setWithImage] = useState(true);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setPicked(null);
    setQ('');
    setItems(cache.get(conversationId) ?? null);
    let alive = true;
    fetch(`/api/inbox/conversations/${conversationId}/package`)
      .then((r) => r.json().then((b) => ({ ok: r.ok, b })))
      .then(({ ok, b }) => {
        if (!alive) return;
        if (!ok) throw new Error(b?.error ?? 'No se pudieron cargar los paquetes');
        setAllowed(b.allowed !== false);
        cache.set(conversationId, b.packages);
        setItems(b.packages);
      })
      .catch((e) => alive && toast.error((e as Error).message));
    return () => {
      alive = false;
    };
  }, [open, conversationId]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (items ?? []).filter((p) => !t || p.name.toLowerCase().includes(t));
  }, [items, q]);

  // Hotel: se abre su tarjeta (foto + logo) para mandarla como imagen
  const [hotelCard, setHotelCard] = useState<PackageItem | null>(null);

  const pick = (p: PackageItem) => {
    if (p.kind === 'hotel' && p.hotel) {
      onOpenChange(false);
      setHotelCard(p);
      return;
    }
    setPicked(p);
    setText(p.text);
    setWithImage(p.canAttach);
  };

  const send = () => {
    if (!picked) return;
    const p = picked;
    const body = { ref: p.ref, text: text.trim() === p.text.trim() ? undefined : text.trim(), withImage: withImage && p.canAttach };
    onOpenChange(false);
    toast.promise(
      (async () => {
        const res = await fetch(`/api/inbox/conversations/${conversationId}/package`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const b = await res.json().catch(() => null);
        if (!res.ok) throw new Error(b?.error ?? 'No se pudo enviar el paquete');
        const msgs = (b.messages ?? []) as InboxMessageDTO[];
        onSent(msgs);
        const failed = msgs.find((m) => m.status === 'FAILED');
        if (failed) throw new Error(failed.error ?? 'Meta no aceptó el mensaje');
      })(),
      { loading: `Enviando ${p.name}…`, success: `${p.name} enviado`, error: (e: Error) => e.message }
    );
  };

    /** Sube la tarjeta y la manda; si el mensaje es largo va aparte (WhatsApp corta el pie de foto) */
  const sendCard = (p: PackageItem, image: Blob, caption: string) => {
    setHotelCard(null);
    const post = async (body: object) => {
      const res = await fetch(`/api/inbox/conversations/${conversationId}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const b = await res.json().catch(() => null);
      if (!res.ok) throw new Error(b?.error ?? 'No se pudo enviar');
      return b.message as InboxMessageDTO;
    };
    toast.promise(
      (async () => {
        const name = `${p.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-').toLowerCase() || 'hotel'}.jpg`;
        const prep = await fetch('/api/inbox/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fileName: name, contentType: 'image/jpeg', size: image.size }) });
        const pb = await prep.json().catch(() => null);
        if (!prep.ok) throw new Error(pb?.error ?? 'No se pudo subir la tarjeta');
        const up = await fetch(pb.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: image });
        if (!up.ok) throw new Error('No se pudo subir la tarjeta');
        const file = { key: pb.key, name, type: 'image/jpeg', size: image.size };
        const short = caption.length <= 1000;
        const msgs = [await post({ file, text: short && caption ? caption : undefined })];
        if (!short) msgs.push(await post({ text: caption }));
        onSent(msgs);
        const failed = msgs.find((m) => m.status === 'FAILED');
        if (failed) throw new Error(failed.error ?? 'Meta no aceptó el mensaje');
      })(),
      { loading: `Enviando ${p.name}…`, success: `${p.name} enviado`, error: (e: Error) => e.message }
    );
  };

  return (
    <>
    <HotelCardImageModal
      hotel={hotelCard?.hotel ?? null}
      open={!!hotelCard}
      onClose={() => setHotelCard(null)}
      caption={hotelCard?.text ?? ''}
      onSend={(img, caption) => hotelCard && sendCard(hotelCard, img, caption)}
    />
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        className="flex max-h-[85vh] max-w-lg flex-col gap-0 overflow-hidden p-0"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          search.current?.focus();
        }}
      >
        <div className="flex items-center gap-2 border-b px-4 py-3 sm:px-5">
          {picked && (
            <Button size="icon" variant="ghost" className="-ml-2 h-8 w-8" onClick={() => setPicked(null)} aria-label="Elegir otro paquete">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          )}
          <Package className="h-4 w-4 text-violet-500" />
          <ResponsiveDialogTitle className="text-base">{picked ? picked.name : 'Mandar un paquete'}</ResponsiveDialogTitle>
        </div>

        {!picked ? (
          <>
            <div className="relative px-4 pt-3 sm:px-5">
              <Search className="pointer-events-none absolute left-7 top-1/2 mt-1.5 h-4 w-4 -translate-y-1/2 text-muted-foreground sm:left-8" />
              <input
                ref={search}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar paquete, plantilla o destino…"
                className="h-10 w-full rounded-xl border bg-muted/40 pl-9 pr-3 text-base outline-none ring-primary/30 focus:ring-2 sm:text-sm"
              />
            </div>
            <div className="min-h-[200px] flex-1 overflow-y-auto p-2 sm:p-3">
              {!items ? (
                <div className="flex h-40 items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : !allowed ? (
                <p className="py-12 text-center text-sm text-muted-foreground">No tienes permiso para ver paquetes.</p>
              ) : shown.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted-foreground">{q ? 'Ningún paquete con ese nombre' : 'Aún no tienes paquetes. Crea una plantilla en Cotizaciones › Plantillas o un destino en Catálogo.'}</p>
              ) : (
                <div className="grid gap-1">
                  {shown.map((p) => (
                    <button
                      key={p.ref}
                      type="button"
                      onClick={() => pick(p)}
                      className="flex items-center gap-3 rounded-xl p-2 text-left transition hover:bg-muted active:scale-[0.99]"
                    >
                      <Thumb src={p.image} className="h-14 w-14" />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                          <span className="truncate">{p.name}</span>
                          <span className={cn('shrink-0 rounded px-1 py-px text-[10px] font-medium', KIND[p.kind].tone)}>{KIND[p.kind].label}</span>
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {p.subtitle && `${p.subtitle} · `}
                          {p.fromPrice ? `${p.kind === 'template' ? '' : 'Desde '}${money(p.fromPrice)}` : p.kind === 'destination' ? 'Destino' : 'Sin precio'}
                          {p.nextDeparture && ` · Sale ${format(new Date(p.nextDeparture), "d 'de' MMM", { locale: es })}`}
                          {p.includes > 0 && ` · ${p.includes} ${p.kind === 'destination' ? 'hoteles' : 'servicios'}`}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-5">
            {/* Asi lo vera el cliente */}
            <div className="overflow-hidden rounded-2xl border bg-emerald-50/60 dark:bg-emerald-500/5">
              {withImage && picked.canAttach && <Thumb src={picked.image} className="h-40 w-full rounded-none" />}
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={9}
                maxLength={4000}
                className="block w-full resize-none bg-transparent p-3 text-base leading-relaxed outline-none sm:text-sm"
              />
            </div>
            <div className="flex items-center gap-2">
              {picked.canAttach ? (
                <button
                  type="button"
                  onClick={() => setWithImage((v) => !v)}
                  aria-pressed={withImage}
                  className={cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition', withImage ? 'border-violet-300 bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300' : 'text-muted-foreground')}
                >
                  <ImageIcon className="h-3.5 w-3.5" /> {withImage ? 'Con foto' : 'Sin foto'}
                </button>
              ) : (
                <span className="text-[11px] text-muted-foreground">Sin foto JPG/PNG: se manda solo el texto</span>
              )}
              <Button onClick={send} disabled={!text.trim()} className="ml-auto gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white hover:from-emerald-600 hover:to-teal-600">
                <Send className="h-4 w-4" /> Enviar
              </Button>
            </div>
          </div>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
    </>
  );
}

function Thumb({ src, className }: { src: string | null; className?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" className={cn('shrink-0 rounded-lg bg-muted object-cover', className)} />
  ) : (
    <div className={cn('flex shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-100 to-sky-100 text-violet-500 dark:from-violet-500/10 dark:to-sky-500/10', className)}>
      <Package className="h-5 w-5" />
    </div>
  );
}
