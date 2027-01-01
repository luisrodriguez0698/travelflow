'use client';

import { forwardRef, useEffect, useRef, useState } from 'react';
import { getFontEmbedCSS, toPng } from 'html-to-image';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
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
import { Fireworks } from './fireworks';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import type { SeasonId } from '@/lib/seasonal';
import {
  RECAP_SEASONS,
  hasRecap,
  recapHighlight,
  recapYearFor,
  seasonFortune,
  seasonMessage,
  seasonTitle,
  type CardAudience,
  type SeasonRecap,
} from '@/lib/seasonal-messages';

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
  aniversario: 'Aniversario',
};

const THEMES: Record<SeasonId, { bg: string; ink: string; sub: string; pill: string; deco: string[]; accent?: string }> = {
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
    accent: '#fcd34d',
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
  aniversario: {
    bg: 'linear-gradient(160deg,#3b0764 0%,#7c2d12 55%,#d97706 100%)',
    ink: '#ffffff',
    sub: 'rgba(255,255,255,0.88)',
    pill: 'rgba(251,191,36,0.24)',
    deco: ['🎉', '✨', '🎈', '⭐', '🎊', '🥂', '✨'],
  },
};

/** Donde va cada adorno (en %), fijo para que la postal siempre se vea igual. */
/** Temporadas de fiesta: fuegos artificiales al abrir y destellos dibujados en la postal. */
const FIREWORK_SEASONS: SeasonId[] = ['anio-nuevo', 'aniversario', 'patrias'];

/** Destellos de fuegos artificiales dibujados (salen tambien en la imagen descargada). */
const BURSTS = [
  { top: 17, left: 70, size: 58, color: '#fcd34d', opacity: 0.5 },
  { top: 14, left: -6, size: 56, color: '#f472b6', opacity: 0.45 },
  { top: 72, left: -8, size: 62, color: '#60a5fa', opacity: 0.35 },
];

function Burst({ size, color }: { size: number; color: string }) {
  const rays = 12;
  return (
    <svg width={size} height={size} viewBox="-50 -50 100 100" aria-hidden>
      {Array.from({ length: rays }, (_, i) => {
        const a = (Math.PI * 2 * i) / rays;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        return (
          <g key={i}>
            <line x1={c * 14} y1={s * 14} x2={c * 36} y2={s * 36} stroke={color} strokeWidth={3} strokeLinecap="round" />
            <circle cx={c * 44} cy={s * 44} r={3} fill={color} />
          </g>
        );
      })}
    </svg>
  );
}

const DECO_SPOTS = [
  { top: 4, left: 6, size: 22, rotate: -12, opacity: 0.9 },
  { top: 10, left: 84, size: 18, rotate: 10, opacity: 0.8 },
  { top: 30, left: 4, size: 14, rotate: 8, opacity: 0.6 },
  { top: 26, left: 88, size: 24, rotate: -8, opacity: 0.85 },
  { top: 58, left: 90, size: 14, rotate: 14, opacity: 0.55 },
  { top: 64, left: 3, size: 20, rotate: -6, opacity: 0.7 },
  { top: 88, left: 86, size: 16, rotate: 6, opacity: 0.6 },
];

/** Colores del sobre por temporada (cuerpo, solapas, sello y lo que lleva el sello). */
const ENVELOPES: Record<SeasonId, { back: string; front: string; side: string; flap: string; seal: string; mark: string }> = {
  navidad: { back: '#7f1d1d', front: '#c62828', side: '#a91f1f', flap: '#dc3434', seal: '#f5c34b', mark: '❄️' },
  'anio-nuevo': { back: '#1e1b4b', front: '#4338ca', side: '#3730a3', flap: '#5b5bd6', seal: '#f5c34b', mark: '✨' },
  amor: { back: '#be185d', front: '#f472b6', side: '#ec4899', flap: '#f9a8d4', seal: '#e11d48', mark: '❤️' },
  madres: { back: '#db2777', front: '#fbcfe8', side: '#f9a8d4', flap: '#fce7f3', seal: '#ec4899', mark: '🌸' },
  patrias: { back: '#14532d', front: '#16a34a', side: '#15803d', flap: '#22c55e', seal: '#dc2626', mark: '🇲🇽' },
  muertos: { back: '#7c2d12', front: '#ea580c', side: '#c2410c', flap: '#f97316', seal: '#7c3aed', mark: '🌼' },
  aniversario: { back: '#78350f', front: '#f59e0b', side: '#d97706', flap: '#fbbf24', seal: '#be123c', mark: '🎉' },
};

/**
 * Sobre que se abre cuando lo tocan: se rompe el sello, la solapa gira despacio, sale
 * la carta y vuelan adornos. onOpened avisa al terminar para mostrar la postal.
 * Con "reducir movimiento" se abre directo.
 */
function Envelope({ season, to, onOpened }: { season: SeasonId; to: string; onOpened: () => void }) {
  const env = ENVELOPES[season];
  const deco = THEMES[season].deco;
  const reduce = useReducedMotion();
  const [opening, setOpening] = useState(false);
  const [flapBehind, setFlapBehind] = useState(false);
  const done = useRef(false);

  const open = () => {
    if (opening) return;
    setOpening(true);
    setTimeout(() => setFlapBehind(true), 800); // a media vuelta la solapa pasa detras de la carta
    setTimeout(() => {
      if (!done.current) {
        done.current = true;
        onOpened();
      }
    }, 3000);
  };

  useEffect(() => {
    if (reduce) onOpened();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex flex-col items-center gap-5 pb-4 pt-24">
      <motion.button
        type="button"
        onClick={open}
        aria-label="Abrir la carta"
        className="relative aspect-[3/2] w-full max-w-[300px] cursor-pointer select-none rounded-xl outline-none [perspective:900px]"
        animate={opening ? { y: 0, rotate: 0 } : { y: [0, -6, 0], rotate: [0, -1.5, 0, 1.5, 0] }}
        transition={opening ? { duration: 0.3 } : { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
        whileHover={opening ? undefined : { scale: 1.03 }}
        whileTap={opening ? undefined : { scale: 0.97 }}
      >
        {/* Sombra */}
        <span className="absolute -bottom-5 left-[12%] right-[12%] h-4 rounded-[50%] bg-black/25 blur-md" />
        {/* Fondo del sobre */}
        <span className="absolute inset-0 rounded-xl" style={{ background: env.back }} />
        {/* La carta: sube al abrir */}
        <motion.span
          className="absolute left-[7%] right-[7%] top-[7%] flex h-[86%] flex-col items-center justify-start gap-1.5 rounded-lg bg-white px-3 pt-4 text-center shadow-md"
          style={{ zIndex: 2 }}
          initial={false}
          animate={opening ? { y: '-58%' } : { y: '0%' }}
          transition={{ delay: 1.15, duration: 1.3, ease: [0.22, 1, 0.36, 1] }}
        >
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Para</span>
          <span className="line-clamp-1 text-sm font-bold text-slate-800">{to}</span>
          <span className="text-2xl leading-none">{env.mark}</span>
          <span className="mt-1 h-1 w-3/4 rounded-full bg-slate-200" />
          <span className="h-1 w-2/3 rounded-full bg-slate-200" />
        </motion.span>
        {/* Bolsillo del frente: tres solapas en V (la carta queda adentro) */}
        <span className="absolute inset-0 rounded-xl" style={{ zIndex: 3, background: env.side, clipPath: 'polygon(0 0, 50% 56%, 0 100%)' }} />
        <span className="absolute inset-0 rounded-xl" style={{ zIndex: 3, background: env.side, clipPath: 'polygon(100% 0, 50% 56%, 100% 100%)' }} />
        <span className="absolute inset-0 rounded-xl" style={{ zIndex: 4, background: env.front, clipPath: 'polygon(0 100%, 50% 48%, 100% 100%)' }} />
        {/* Solapa de arriba: gira hacia atras */}
        <motion.span
          className="absolute inset-x-0 top-0 h-[58%] rounded-t-xl [transform-origin:top] [backface-visibility:visible]"
          style={{ zIndex: flapBehind ? 1 : 5, background: env.flap, clipPath: 'polygon(0 0, 100% 0, 50% 100%)' }}
          initial={false}
          animate={opening ? { rotateX: 180 } : { rotateX: 0 }}
          transition={{ delay: 0.35, duration: 0.9, ease: [0.4, 0, 0.2, 1] }}
        />
        {/* Sello */}
        <motion.span
          className="absolute left-1/2 top-[58%] flex h-11 w-11 items-center justify-center rounded-full text-lg shadow-lg ring-4 ring-white/25"
          // El centrado va en x/y de framer: su animacion de escala reescribe el transform (un -translate de Tailwind se perdia)
          style={{ zIndex: 6, background: env.seal, x: '-50%', y: '-50%' }}
          animate={opening ? { scale: [1, 1.25, 0], opacity: [1, 1, 0] } : { scale: [1, 1.08, 1] }}
          transition={opening ? { duration: 0.4, times: [0, 0.4, 1] } : { duration: 1.6, repeat: Infinity }}
        >
          {env.mark}
        </motion.span>
        {/* Adornos que salen volando al abrir */}
        <AnimatePresence>
          {opening &&
            [0, 1, 2, 3, 4, 5, 6].map((i) => (
              <motion.span
                key={i}
                className="pointer-events-none absolute left-1/2 top-[30%] text-lg"
                style={{ zIndex: 7 }}
                initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
                animate={{ x: (i - 3) * 34 + (i % 2 ? 8 : -8), y: -90 - (i % 3) * 22, opacity: [0, 1, 0], scale: [0.4, 1.1, 0.8], rotate: (i - 3) * 14 }}
                transition={{ delay: 1.3 + i * 0.08, duration: 1.5, ease: 'easeOut' }}
              >
                {deco[i % deco.length]}
              </motion.span>
            ))}
        </AnimatePresence>
      </motion.button>
      <motion.p
        className="text-sm text-muted-foreground"
        animate={opening ? { opacity: 0 } : { opacity: [0.6, 1, 0.6] }}
        transition={opening ? { duration: 0.2 } : { duration: 2, repeat: Infinity }}
      >
        Toca el sobre para abrirlo
      </motion.p>
    </div>
  );
}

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
  /** Aniversario: los años que cumple la agencia. */
  years?: number;
}

/** La postal en si (es lo que se exporta a imagen). */
export const SeasonPostcard = forwardRef<HTMLDivElement, PostcardProps>(function SeasonPostcard(
  { season, year, audience, agencyName, logo, message, recap, fortune, years = 0 },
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
      {FIREWORK_SEASONS.includes(season) &&
        BURSTS.map((b, i) => (
          <span key={`b${i}`} aria-hidden className="absolute" style={{ top: `${b.top}%`, left: `${b.left}%`, opacity: b.opacity }}>
            <Burst size={b.size} color={b.color} />
          </span>
        ))}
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
            <PlaneMascot size={withRecap ? 100 : 132} mood="happy" costume={season} />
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
        <h2
          className={cn('mt-1 font-extrabold leading-[1.1] tracking-tight', withRecap ? 'text-[30px]' : 'text-[27px]')}
          style={theme.accent ? { color: theme.accent, textShadow: `0 0 18px ${theme.accent}66` } : undefined}
        >
          {seasonTitle(season, year, years)}
        </h2>

        {withRecap ? (
          <>
            {/* Logro del año en una linea (sin ceros ni recuadros de numeros chicos) */}
            <p className="mt-3 w-full rounded-2xl border border-white/20 px-3 py-2 text-[13px] font-semibold leading-snug" style={{ background: theme.pill }}>
              ✈️ {recapHighlight(recap)}
            </p>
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
  years = 0,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  season: SeasonId;
  year: number;
  agencyId: string;
  agencyName: string;
  agencyLogo: string | null;
  /** Aniversario de la agencia: los años que cumple. */
  years?: number;
}) {
  const [audience, setAudience] = useState<CardAudience>('team');
  const [opened, setOpened] = useState(false);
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
  const title = seasonTitle(season, year, years);
  const message = seasonMessage(season, audience, agencyId, agencyName, year, years);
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
        {/* En celular la hoja no separa sus partes: el espacio va aqui (gap) */}
        <div className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>
              {!opened
                ? season === 'aniversario'
                  ? `¡Feliz aniversario, ${name}! 🎉`
                  : `Pilo te mandó una carta 💌`
                : team
                  ? `Pilo tiene un mensaje para ${name} 💌`
                  : 'Postal para tus clientes'}
            </DialogTitle>
            <DialogDescription>
              {!opened
                ? season === 'aniversario'
                  ? 'Pilo te trajo una carta por tu aniversario. ¡Ábrela!'
                  : `Es para ${name}. ¡Ábrela!`
                : team
                  ? 'Descárgala o compártela con tu equipo y en tus redes.'
                  : `Lista para publicar en tus redes, a nombre de ${name}.`}
            </DialogDescription>
          </DialogHeader>

          {!opened ? (
            <Envelope season={season} to={name} onOpened={() => setOpened(true)} />
          ) : (
            <motion.div className="flex flex-col gap-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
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

              {/* La postal sale del sobre */}
              <motion.div
                className="relative flex justify-center"
                initial={{ y: 40, scale: 0.9, opacity: 0 }}
                animate={{ y: 0, scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 180, damping: 18 }}
              >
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
                    years={years}
                  />
                )}
                {!loading && FIREWORK_SEASONS.includes(season) && <Fireworks key={audience} className="-top-6 h-[calc(100%+24px)]" />}
              </motion.div>

              <div className="flex flex-col gap-2 pt-1">
                {!team && (
                  <Button variant="outline" className="w-full" onClick={() => void copyText()}>
                    <Copy className="mr-2 h-4 w-4" />
                    Copiar texto
                  </Button>
                )}
                <div className="grid grid-cols-2 gap-2 [&>*:only-child]:col-span-2">
                  <Button variant={isTouch() ? 'outline' : 'default'} disabled={!!busy || loading} onClick={() => void download()}>
                    {busy === 'png' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                    Descargar
                  </Button>
                  {isTouch() && (
                    <Button disabled={!!busy || loading} onClick={() => void share()}>
                      {busy === 'share' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Share2 className="mr-2 h-4 w-4" />}
                      Compartir
                    </Button>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
