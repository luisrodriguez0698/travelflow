'use client';

import { useRef, useState, useEffect, type CSSProperties } from 'react';
import { toJpeg, toPng } from 'html-to-image';
import { toast } from '@/lib/toast';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Download, Loader2, ImageOff, Send,
  CornerUpLeft, CornerUpRight, CornerDownLeft, CornerDownRight,
} from 'lucide-react';

const DEFAULT_IMG = 'https://gsxw2i31kz.ufs.sh/f/ad7xoTb5AU8ssMAwLqQ2veqATUR7yWXE8xwNVbjnK14Jk39s';

type LogoPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

const LOGO_POSITIONS: { value: LogoPosition; label: string; icon: typeof CornerUpLeft }[] = [
  { value: 'top-left', label: 'Arriba izquierda', icon: CornerUpLeft },
  { value: 'top-right', label: 'Arriba derecha', icon: CornerUpRight },
  { value: 'bottom-left', label: 'Abajo izquierda', icon: CornerDownLeft },
  { value: 'bottom-right', label: 'Abajo derecha', icon: CornerDownRight },
];

function logoPositionStyle(position: LogoPosition): CSSProperties {
  const offset = 8;
  const base: CSSProperties = { position: 'absolute' };
  if (position === 'top-left') return { ...base, top: offset, left: offset };
  if (position === 'top-right') return { ...base, top: offset, right: offset };
  if (position === 'bottom-left') return { ...base, bottom: offset, left: offset };
  return { ...base, bottom: offset, right: offset };
}

interface Hotel {
  id: string;
  name: string;
  images: string[];
  webDescription: string | null;
  packagePrice: number | null;
  packageCurrency: string | null;
}

interface Props {
  hotel: Hotel | null;
  open: boolean;
  onClose: () => void;
  /** Desde el chat: envia la tarjeta (PNG) con un mensaje opcional */
  onSend?: (image: Blob, caption: string) => void;
  /** Mensaje sugerido para acompañar la tarjeta */
  caption?: string;
}

/**
 * Foto como dataURL ya reducida. Safari (iPhone/iPad) omite las imagenes con
 * blob: URL o muy grandes al convertir la tarjeta a imagen: la foto salia en la
 * vista previa pero no en lo enviado. Redibujarla en un canvas chico lo evita.
 */
async function fetchAsDataUrl(src: string, max: number, type: 'image/jpeg' | 'image/png'): Promise<string> {
  try {
    // Por nuestro propio dominio: el navegador no necesita CORS del bucket
    const res = await fetch(`/api/image-proxy?url=${encodeURIComponent(src)}`);
    if (!res.ok) throw new Error('proxy');
    const url = URL.createObjectURL(await res.blob());
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const ratio = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL(type, 0.9);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return src;
  }
}

const isAppleTouch = () =>
  typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/** Espera a que todas las imagenes de la tarjeta esten decodificadas */
async function imagesReady(node: HTMLElement) {
  await Promise.all(Array.from(node.querySelectorAll('img')).map((img) => img.decode().catch(() => undefined)));
}

/**
 * Captura la tarjeta. Safari a veces deja fuera las imagenes en la primera
 * pasada de html-to-image: se hacen pasadas de calentamiento y se usa la ultima.
 */
async function captureCard(node: HTMLElement, kind: 'png' | 'jpeg'): Promise<string> {
  await imagesReady(node);
  const opts = { pixelRatio: 2, quality: 0.9, backgroundColor: '#ffffff' };
  const shot = () => (kind === 'png' ? toPng(node, opts) : toJpeg(node, opts));
  let dataUrl = await shot();
  const passes = isAppleTouch() ? 2 : 0;
  for (let i = 0; i < passes; i++) dataUrl = await shot();
  return dataUrl;
}

export function HotelCardImageModal({ hotel, open, onClose, onSend, caption = '' }: Props) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [imgLoading, setImgLoading] = useState(true);
  const [logoBlobUrl, setLogoBlobUrl] = useState<string | null>(null);
  const [logoPosition, setLogoPosition] = useState<LogoPosition>('top-left');
  const [note, setNote] = useState(caption);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (open) setNote(caption);
  }, [open, caption]);

  const images = hotel?.images?.length ? hotel.images : [DEFAULT_IMG];
  const currency = hotel?.packageCurrency ?? 'MXN';

  // Cada vez que cambia imagen seleccionada, cargarla como blob
  useEffect(() => {
    if (!open || !hotel) return;
    setImgLoading(true);
    setBlobUrl(null);
    setSelectedIdx(0);
  }, [hotel, open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setImgLoading(true);
    fetchAsDataUrl(images[selectedIdx], 900, 'image/jpeg').then((url) => {
      if (!alive) return;
      setBlobUrl(url);
      setImgLoading(false);
    });
    return () => { alive = false; };
  }, [selectedIdx, images, open]);

  // Logo del tenant, cargado una vez por apertura del modal
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLogoBlobUrl(null);
    fetch('/api/tenant/branding')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !data?.logoUrl) return;
        return fetchAsDataUrl(data.logoUrl, 400, 'image/png').then((url) => {
          if (alive) setLogoBlobUrl(url);
        });
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [open]);

  const handleDownload = async () => {
    if (!cardRef.current || !hotel) return;
    setDownloading(true);
    try {
      // cacheBust appends a "?timestamp" to every image URL, which breaks blob: URLs
      // (they don't support query strings) — the card image is already loaded fresh via blob.
      const dataUrl = await captureCard(cardRef.current, 'png');
      const link = document.createElement('a');
      link.download = `${hotel.name.toLowerCase().replace(/\s+/g, '-')}.png`;
      link.href = dataUrl;
      link.click();
    } catch {
      /* silent */
    } finally {
      setDownloading(false);
    }
  };

  const handleSend = async () => {
    if (!cardRef.current || !hotel || !onSend) return;
    setSending(true);
    try {
      // JPEG: WhatsApp acepta imágenes de hasta 5 MB y una foto en PNG 2x se pasa fácil
      const dataUrl = await captureCard(cardRef.current, 'jpeg');
      const blob = await (await fetch(dataUrl)).blob();
      onSend(blob, note.trim());
    } catch {
      toast.error('No se pudo generar la tarjeta del hotel');
    } finally {
      setSending(false);
    }
  };

  if (!hotel) return null;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Vista previa del card</DialogTitle>
        </DialogHeader>

        {/* Selector de imágenes */}
        {images.length > 1 && (
          <div className="flex gap-2 flex-wrap justify-center pb-1">
            {images.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={i}
                src={src}
                alt={`imagen ${i + 1}`}
                onClick={() => setSelectedIdx(i)}
                className={`w-14 h-14 object-cover rounded-lg cursor-pointer border-2 transition-all ${
                  i === selectedIdx ? 'border-blue-500 scale-105' : 'border-transparent opacity-60 hover:opacity-90'
                }`}
              />
            ))}
          </div>
        )}

        {/* Posición del logo */}
        {logoBlobUrl && (
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Posición del logo</Label>
            <div className="grid grid-cols-4 gap-2">
              {LOGO_POSITIONS.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setLogoPosition(value)}
                  title={label}
                  className={`flex items-center justify-center h-9 rounded-lg border transition-colors ${
                    logoPosition === value
                      ? 'border-blue-500 bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                      : 'border-input text-muted-foreground hover:bg-muted'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Card a capturar */}
        <div className="flex justify-center py-2">
          <div
            ref={cardRef}
            style={{
              width: 300,
              borderRadius: 16,
              overflow: 'hidden',
              background: '#ffffff',
              boxShadow: '0 8px 32px rgba(0,0,0,0.18)',
              display: 'flex',
              flexDirection: 'column',
              fontFamily: 'system-ui, -apple-system, sans-serif',
            }}
          >
            {/* Imagen */}
            <div style={{ position: 'relative', width: '100%', height: 168, background: '#f3f4f6', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {imgLoading ? (
                <Loader2 style={{ width: 24, height: 24, color: '#9ca3af', animation: 'spin 1s linear infinite' }} />
              ) : blobUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={blobUrl}
                  alt={hotel.name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              ) : (
                <ImageOff style={{ width: 32, height: 32, color: '#d1d5db' }} />
              )}

              {/* Logo pequeño, opacidad normal */}
              {logoBlobUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logoBlobUrl}
                  alt="Logo"
                  style={{
                    ...logoPositionStyle(logoPosition),
                    height: 60,
                    width: 'auto',
                    maxWidth: 130,
                    objectFit: 'contain',
                    display: 'block',
                  }}
                />
              )}
            </div>

            {/* Contenido */}
            <div style={{ position: 'relative', padding: '14px 16px 16px', display: 'flex', flexDirection: 'column', gap: 8, overflow: 'hidden' }}>
              {/* Logo grande como marca de agua */}
              {logoBlobUrl && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'none',
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={logoBlobUrl}
                    alt=""
                    style={{ width: '140%', height: 'auto', maxHeight: '140%', objectFit: 'contain', opacity: 0.1 }}
                  />
                </div>
              )}

              <p style={{ position: 'relative', color: '#0f2d5e', fontWeight: 900, fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.05em', margin: 0, lineHeight: 1.3 }}>
                {hotel.name}
              </p>

              {hotel.webDescription && (
                <p style={{ position: 'relative', color: '#6b7280', fontSize: 12, lineHeight: 1.6, whiteSpace: 'pre-line', margin: 0 }}>
                  {hotel.webDescription}
                </p>
              )}

              {hotel.packagePrice != null && (
                <p style={{ position: 'relative', color: '#0f2d5e', fontWeight: 900, fontSize: 22, margin: '4px 0 0', lineHeight: 1 }}>
                  ${hotel.packagePrice.toLocaleString('es-MX')}{' '}
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#9ca3af' }}>{currency}</span>
                </p>
              )}
            </div>
          </div>
        </div>

        {onSend ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="hotel-card-note" className="text-xs text-muted-foreground">Mensaje (opcional)</Label>
              <textarea
                id="hotel-card-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={5}
                maxLength={2000}
                placeholder="Se envía solo la tarjeta"
                className="w-full resize-none rounded-xl border bg-muted/30 px-3 py-2 text-base outline-none ring-primary/30 focus:ring-2 sm:text-sm"
              />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="icon" onClick={handleDownload} disabled={downloading || imgLoading || sending} title="Descargar PNG" aria-label="Descargar PNG">
                {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              </Button>
              <Button onClick={handleSend} disabled={sending || imgLoading} className="flex-1 bg-emerald-600 text-white hover:bg-emerald-700">
                {sending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
                {sending ? 'Preparando…' : 'Enviar al chat'}
              </Button>
            </div>
          </>
        ) : (
          <Button onClick={handleDownload} disabled={downloading || imgLoading} className="w-full mt-1">
            {downloading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Download className="w-4 h-4 mr-2" />}
            {downloading ? 'Generando...' : 'Descargar PNG'}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
