'use client';

import { forwardRef, useEffect, useRef, useState } from 'react';
import { getFontEmbedCSS, toPng } from 'html-to-image';
import { Copy, Download, Loader2, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { PlaneMascot } from '@/components/plane-mascot';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import type { SeasonId } from '@/lib/seasonal';
import { RECAP_SEASONS, hasRecap, recapYearFor, seasonFortune, seasonMessage, seasonTitle, type CardAudience, type SeasonRecap } from '@/lib/seasonal-messages';

// Postal de temporada: Pilo le manda un mensaje a la agencia (para el equipo)
// y la agencia tiene una postal lista para sus clientes. Se exporta a PNG
// 1080×1350 (formato vertical de Instagram/Facebook/estados de WhatsApp).
// Colores fijos (no del tema) para que la imagen salga igual en claro y oscuro.

const CARD_W = 320;
const CARD_H = 400;
const EXPORT_W = 1080;

const LABEL: Record<SeasonId, string> = {
  navidad: 'Navidad',
  'anio-nuevo': 'Año nuevo',
  amor: '14 de febrero',
  madres: '10 de mayo',
  patrias: 'Fiestas patrias',
  muertos: 'Día de Muertos',
};

const THEMES: Record<SeasonId, { bg: string; ink: string; sub: string; pill: string; deco: string[] }> = {
  navidad: {
    bg: 'linear-gradient(160deg,#0b1f3a 0%,#123a5e 55%,#0e5a4a 100%)',
    ink: '#ffffff',
    sub: 'rgba(255,255,255,0.85)',
    pill: 'rgba(255,255,255,0.14)',
    deco: ['❄️', '✨', '⭐', '❄️', '🎄', '❄️', '✨'],
  },
  'anio-nuevo': {
    bg: 'linear-gradient(160deg,#1e1b4b 0%,#312e81 55%,#0f172a 100%)',
    ink: '#ffffff',
    sub: 'rgba(255,255,255,0.85)',
    pill: 'rgba(251,191,36,0.22)',
    deco: ['✨', '🎉', '⭐', '🥂', '🎆', '✨', '⭐'],
  },
  amor: {
    bg: 'linear-gradient(160deg,#fb7185 0%,#e11d48 55%,#9d174d 100%)',
    ink: '#ffffff',
    sub: 'rgba(255,255,255,0.9)',
    pill: 'rgba(255,255,255,0.2)',
    deco: ['💕', '❤️', '✨', '💗', '💕', '❤️', '✨'],
  },
  madres: {
    bg: 'linear-gradient(160deg,#fdf2f8 0%,#fbcfe8 60%,#f9a8d4 100%)',
    ink: '#831843',
    sub: '#9d174d',
    pill: 'rgba(219,39,119,0.12)',
    deco: ['🌸', '🌷', '✨', '💐', '🌺', '🌸', '🌷'],
  },
  patrias: {
    bg: 'linear-gradient(160deg,#065f46 0%,#0f766e 45%,#7f1d1d 100%)',
    ink: '#ffffff',
    sub: 'rgba(255,255,255,0.88)',
    pill: 'rgba(255,255,255,0.16)',
    deco: ['🇲🇽', '🎉', '✨', '🌶️', '🇲🇽', '✨', '🎉'],
  },
  muertos: {
    bg: 'linear-gradient(160deg,#2e1065 0%,#581c87 50%,#9a3412 100%)',
    ink: '#ffffff',
    sub: 'rgba(255,255,255,0.88)',
    pill: 'rgba(251,146,60,0.22)',
    deco: ['🌼', '🏵️', '🕯️', '✨', '🌼', '💀', '🏵️'],
  },
};

/** Donde va cada adorno (en %), fijo para que la postal siempre se vea igual. */
const DECO_SPOTS = [
  { top: 4, left: 6, size: 22, rotate: -12, opacity: 0.9 },
  { top: 10, left: 84, size: 18, rotate: 10, opacity: 0.8 },
  { top: 30, left: 4, size: 14, rotate: 8, opacity: 0.6 },
  { top: 26, left: 88, size: 24, rotate: -8, opacity: 0.85 },
  { top: 58, left: 90, size: 14, rotate: 14, opacity: 0.55 },
  { top: 64, left: 3, size: 20, rotate: -6, opacity: 0.7 },
  { top: 88, left: 86, size: 16, rotate: 6, opacity: 0.6 },
];

const isTouch = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

/** Logo como PNG chico en dataURL (las fotos grandes/HEIC fallan al exportar en Safari). */
async function loadLogo(logo: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/files/${encodeURIComponent(logo)}`);
    if (!res.ok) return null;
    const url = URL.createObjectURL(await res.blob());
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const ratio = Math.min(1, 240 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png');
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

const fileSlug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase();

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

interface PostcardProps {
  season: SeasonId;
  year: number;
  audience: CardAudience;
  agencyName: string;
  logo: string | null;
  message: string;
  /** Solo en la postal del equipo de fin de año (con actividad). */
  recap?: SeasonRecap | null;
  fortune?: string;
}

/** La postal en si (es lo que se exporta a imagen). */
export const SeasonPostcard = forwardRef<HTMLDivElement, PostcardProps>(function SeasonPostcard(
  { season, year, audience, agencyName, logo, message, recap, fortune },
  ref,
) {
  const theme = THEMES[season];
  const team = audience === 'team';
  const withRecap = team && hasRecap(recap);
  const name = agencyName || 'tu agencia';

  return (
    <div
      ref={ref}
      className="relative shrink-0 overflow-hidden rounded-[28px] shadow-xl"
      style={{ width: CARD_W, height: CARD_H, background: theme.bg, color: theme.ink, fontFamily: 'inherit' }}
    >
      {DECO_SPOTS.map((spot, i) => (
        <span
          key={i}
          aria-hidden
          className="absolute select-none leading-none"
          style={{ top: `${spot.top}%`, left: `${spot.left}%`, fontSize: spot.size, opacity: spot.opacity, transform: `rotate(${spot.rotate}deg)` }}
        >
          {theme.deco[i % theme.deco.length]}
        </span>
      ))}

      <div className={cn('relative flex h-full flex-col items-center px-6 text-center', withRecap ? 'pb-5 pt-5' : 'pb-6 pt-6')}>
        <span className="rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wider" style={{ background: theme.pill }}>
          {LABEL[season]} {year}
        </span>

        <div className={cn('flex items-center justify-center', withRecap ? 'mt-2 h-[72px]' : 'mt-3 h-[96px]')}>
          {team ? (
            <PlaneMascot size={withRecap ? 100 : 132} mood="happy" />
          ) : logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="max-h-[88px] max-w-[180px] rounded-2xl bg-white object-contain p-2 shadow-lg" />
          ) : (
            <span className="text-[64px] leading-none">{theme.deco[4]}</span>
          )}
        </div>

        {team && (
          <p className={cn('font-medium', withRecap ? 'mt-1 text-[11px]' : 'mt-2 text-[12px]')} style={{ color: theme.sub }}>
            Para el equipo de {name}
          </p>
        )}
        <h2 className={cn('mt-1 font-extrabold leading-[1.1] tracking-tight', withRecap ? 'text-[24px]' : 'text-[27px]')}>
          {withRecap ? `Tu ${recap.year} en viajes` : seasonTitle(season, year)}
        </h2>

        {withRecap ? (
          <>
            <div className="mt-3 grid w-full grid-cols-3 gap-2">
              {[
                [recap.trips, plural(recap.trips, 'viaje', 'viajes')],
                [recap.clients, plural(recap.clients, 'cliente', 'clientes')],
                [recap.destinations, plural(recap.destinations, 'destino', 'destinos')],
              ].map(([value, label]) => (
                <div key={String(label)} className="rounded-2xl py-2" style={{ background: theme.pill }}>
                  <p className="text-[22px] font-extrabold leading-none">{Number(value).toLocaleString('es-MX')}</p>
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: theme.sub }}>
                    {label}
                  </p>
                </div>
              ))}
            </div>
            {recap.topDestination && (
              <p className="mt-2.5 text-[12px]" style={{ color: theme.sub }}>
                ⭐ Destino estrella:{' '}
                <span className="font-bold" style={{ color: theme.ink }}>
                  {recap.topDestination}
                </span>
              </p>
            )}
            {fortune && (
              <div className="mt-2.5 w-full rounded-2xl px-3 py-2 text-[12px] leading-snug" style={{ background: theme.pill }}>
                <span className="mr-1">🥠</span>
                {fortune}
              </div>
            )}
          </>
        ) : (
          <p className="mt-3 text-[14px] leading-relaxed" style={{ color: theme.sub }}>
            {message}
          </p>
        )}

        <div className="mt-auto pt-3">
          {team ? (
            <>
              <p className="text-[13px] font-semibold">Con cariño, Pilo ✈️</p>
              <p className="text-[11px]" style={{ color: theme.sub }}>
                y todo el equipo de NIIX · niix.mx
              </p>
            </>
          ) : (
            <p className="text-[15px] font-bold tracking-tight">{name}</p>
          )}
        </div>
      </div>
    </div>
  );
});

export function SeasonCardDialog({
  open,
  onOpenChange,
  season,
  year,
  agencyId,
  agencyName,
  agencyLogo,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  season: SeasonId;
  year: number;
  agencyId: string;
  agencyName: string;
  agencyLogo: string | null;
}) {
  const [audience, setAudience] = useState<CardAudience>('team');
  const [logo, setLogo] = useState<string | null>(null);
  const [busy, setBusy] = useState<'png' | 'share' | null>(null);
  // Resumen del año (fin de año): undefined = cargando, null = no aplica o sin datos
  const recapSeason = RECAP_SEASONS.includes(season);
  const [recap, setRecap] = useState<SeasonRecap | null | undefined>(recapSeason ? undefined : null);
  const cardRef = useRef<HTMLDivElement>(null);
  const fontCss = useRef<Promise<string> | null>(null);

  useEffect(() => {
    if (!open || !agencyLogo || logo) return;
    let alive = true;
    void loadLogo(agencyLogo).then((l) => alive && setLogo(l));
    return () => {
      alive = false;
    };
  }, [open, agencyLogo, logo]);

  useEffect(() => {
    if (!open || !recapSeason || recap !== undefined) return;
    let alive = true;
    fetch(`/api/season-recap?year=${recapYearFor(season, year)}`)
      .then((r) => (r.ok ? (r.json() as Promise<SeasonRecap>) : null))
      .catch(() => null)
      .then((data) => alive && setRecap(data));
    return () => {
      alive = false;
    };
  }, [open, recapSeason, recap, season, year]);

  const team = audience === 'team';
  const name = agencyName || 'tu agencia';
  const title = seasonTitle(season, year);
  const message = seasonMessage(season, audience, agencyId, agencyName, year);
  const withRecap = team && hasRecap(recap);
  const fortune = withRecap ? seasonFortune(agencyId, recap.year + 1) : undefined;
  const loading = team && recap === undefined;

  const render = async () => {
    const node = cardRef.current;
    if (!node) throw new Error('sin postal');
    fontCss.current ??= getFontEmbedCSS(node).catch(() => '');
    const opts = { pixelRatio: EXPORT_W / CARD_W, cacheBust: false, width: CARD_W, height: CARD_H, fontEmbedCSS: await fontCss.current };
    let dataUrl = await toPng(node, opts);
    // Safari a veces omite imagenes (el logo) en la primera pasada
    if (logo && !team) dataUrl = await toPng(node, opts);
    return (await fetch(dataUrl)).blob();
  };

  const fileName = `${team ? 'postal_niix' : 'postal'}_${fileSlug(LABEL[season])}_${fileSlug(name)}.png`;

  const download = async () => {
    setBusy('png');
    try {
      const blob = await render();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast.success('Postal descargada');
    } catch {
      toast.error('No se pudo crear la imagen. Intenta de nuevo.');
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    setBusy('share');
    try {
      const file = new File([await render()], fileName, { type: 'image/png' });
      if (!navigator.canShare?.({ files: [file] })) {
        setBusy(null);
        return download();
      }
      const text = !team
        ? message
        : withRecap
          ? `¡Pilo de NIIX nos mandó nuestro ${recap.year} en viajes! ✈️`
          : `¡Pilo de NIIX nos mandó esta postal! ✈️ ${title}`;
      await navigator.share({ files: [file], text });
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') toast.error('No se pudo compartir. Prueba con Descargar.');
    } finally {
      setBusy(null);
    }
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(`${title}\n\n${message}`);
      toast.success('Texto copiado: pégalo en tu publicación');
    } catch {
      toast.error('No se pudo copiar el texto');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>{team ? `Pilo tiene un mensaje para ${name} 💌` : 'Postal para tus clientes'}</DialogTitle>
          <DialogDescription>
            {team ? 'Descárgala o compártela con tu equipo y en tus redes.' : `Lista para publicar en tus redes, a nombre de ${name}.`}
          </DialogDescription>
        </DialogHeader>

        {/* Para quien es la postal */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-sm font-medium">
          {(
            [
              ['team', 'Para tu equipo'],
              ['clients', 'Para tus clientes'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setAudience(value)}
              className={cn(
                'rounded-lg px-3 py-1.5 transition-colors',
                audience === value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex justify-center">
          {loading ? (
            <div
              className="flex shrink-0 items-center justify-center rounded-[28px]"
              style={{ width: CARD_W, height: CARD_H, background: THEMES[season].bg }}
              aria-label="Preparando tu postal"
            >
              <Loader2 className="h-8 w-8 animate-spin text-white/80" />
            </div>
          ) : (
            <SeasonPostcard
              ref={cardRef}
              season={season}
              year={year}
              audience={audience}
              agencyName={agencyName}
              logo={logo}
              message={message}
              recap={recap}
              fortune={fortune}
            />
          )}
        </div>

        {!team && (
          <Button variant="outline" onClick={() => void copyText()}>
            <Copy className="mr-2 h-4 w-4" />
            Copiar texto
          </Button>
        )}
        <div className="flex gap-2">
          <Button className="flex-1" variant={isTouch() ? 'outline' : 'default'} disabled={!!busy || loading} onClick={() => void download()}>
            {busy === 'png' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            Descargar
          </Button>
          {isTouch() && (
            <Button className="flex-1" disabled={!!busy || loading} onClick={() => void share()}>
              {busy === 'share' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Share2 className="mr-2 h-4 w-4" />}
              Compartir
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
