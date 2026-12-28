'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Pause, Play, Sparkles } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  SEASONAL_CHANGE_EVENT,
  SEASONS,
  isSeasonId,
  isSeasonalBackdropEnabled,
  isSeasonalEnabled,
  seasonFor,
  setSeasonalBackdropEnabled,
  setSeasonalEnabled,
  type SeasonTheme,
} from '@/lib/seasonal';

const PREVIEW_KEY = 'niix:season-preview';

/**
 * Temporada activa para este dispositivo (null si no hay o si la apagó).
 * Para probar otra: ?temporada=muertos (se queda mientras la pestaña siga
 * abierta; ?temporada=off la quita).
 */
export function useSeason(): SeasonTheme | null {
  const [season, setSeason] = useState<SeasonTheme | null>(null);

  useEffect(() => {
    const compute = () => {
      if (!isSeasonalEnabled()) return setSeason(null);
      let preview: string | null = null;
      try {
        const param = new URLSearchParams(window.location.search).get('temporada');
        if (param === 'off') sessionStorage.removeItem(PREVIEW_KEY);
        else if (isSeasonId(param)) sessionStorage.setItem(PREVIEW_KEY, param);
        preview = sessionStorage.getItem(PREVIEW_KEY);
      } catch {
        /* sin sessionStorage */
      }
      setSeason(isSeasonId(preview) ? SEASONS[preview] : seasonFor(new Date()));
    };
    compute();
    window.addEventListener(SEASONAL_CHANGE_EVENT, compute);
    return () => window.removeEventListener(SEASONAL_CHANGE_EVENT, compute);
  }, []);

  return season;
}

/** ¿El fondo animado esta encendido en este dispositivo? (se puede pausar sin quitar a Pilo vestido). */
export function useSeasonalBackdrop(): boolean {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const sync = () => setOn(isSeasonalBackdropEnabled());
    sync();
    window.addEventListener(SEASONAL_CHANGE_EVENT, sync);
    return () => window.removeEventListener(SEASONAL_CHANGE_EVENT, sync);
  }, []);
  return on;
}

interface Particle {
  x: number;
  y: number;
  size: number;
  vy: number;
  sway: number;
  phase: number;
  rot: number;
  vrot: number;
  alpha: number;
  /** Empujón del cursor (se va frenando). */
  px: number;
  py: number;
  /** Emoji o color de confeti. */
  sprite: number;
}

const REPEL_RADIUS = 120;

/**
 * Fondo animado de temporada: cae detrás de las tarjetas y se aparta del
 * cursor (o del dedo en el celular). No captura clics, se pausa con la
 * pestaña oculta y no aparece si el sistema pide reducir movimiento.
 */
export function SeasonalBackdrop({
  contained = false,
  tone = 'auto',
}: {
  /** Dentro de una seccion (absolute, p. ej. el hero de la landing) en vez de toda la pantalla. */
  contained?: boolean;
  /** 'light': nieve blanca siempre (para fondos oscuros). */
  tone?: 'auto' | 'light';
}) {
  const season = useSeason();
  const backdropOn = useSeasonalBackdrop();
  // La landing (contained) siempre lleva su nieve; dentro del sistema se puede pausar
  const active = !!season && (contained || backdropOn);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!season || !canvas || !active) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0;
    let h = 0;
    const particles: Particle[] = [];
    let raf = 0;
    let last = performance.now();
    const pointer = { x: -9999, y: -9999 };

    // Emojis pre-dibujados una vez (dibujar texto en cada cuadro es caro)
    const sprites = (season.emojis ?? []).map((e) => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const cx = c.getContext('2d')!;
      cx.font = '48px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
      cx.textAlign = 'center';
      cx.textBaseline = 'middle';
      cx.fillText(e, 32, 36);
      return c;
    });

    const spawn = (anywhere: boolean): Particle => {
      const kind = season.particle;
      const size = kind === 'snow' ? 1.2 + Math.random() * 2.6 : kind === 'confetti' ? 4 + Math.random() * 4 : 14 + Math.random() * 12;
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : -20 - Math.random() * 60,
        size,
        vy: kind === 'snow' ? 18 + size * 10 + Math.random() * 12 : kind === 'confetti' ? 40 + Math.random() * 40 : 22 + Math.random() * 22,
        sway: 8 + Math.random() * 22,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * (kind === 'confetti' ? 6 : 1.2),
        alpha: kind === 'snow' ? 0.45 + Math.random() * 0.5 : 0.55 + Math.random() * 0.35,
        px: 0,
        py: 0,
        sprite: Math.floor(Math.random() * Math.max(1, kind === 'confetti' ? (season.colors?.length ?? 1) : sprites.length)),
      };
    };

    const resize = () => {
      w = contained ? canvas.clientWidth : window.innerWidth;
      h = contained ? canvas.clientHeight : window.innerHeight;
      if (!w || !h) return;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const mobile = w < 768;
      const max = season.particle === 'snow' ? (mobile ? 45 : 110) : season.particle === 'confetti' ? (mobile ? 30 : 70) : mobile ? 12 : 26;
      const target = Math.max(8, Math.min(max, Math.round((w * h) / (season.particle === 'emoji' ? 45000 : 14000))));
      while (particles.length < target) particles.push(spawn(true));
      particles.length = target;
    };

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      const dark = tone === 'light' || document.documentElement.classList.contains('dark');
      const snowColor = dark ? '255,255,255' : '148,163,184';
      const t = now / 1000;

      for (const p of particles) {
        // Se aparta del cursor: "limpia" la zona por donde pasa
        const dx = p.x - pointer.x;
        const dy = p.y - pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < REPEL_RADIUS && dist > 0.1) {
          const force = (1 - dist / REPEL_RADIUS) * 900 * dt;
          p.px += (dx / dist) * force;
          p.py += (dy / dist) * force;
        }
        p.px *= 0.92;
        p.py *= 0.92;
        p.y += p.vy * dt + p.py * dt * 10;
        p.x += Math.sin(t * 0.8 + p.phase) * p.sway * dt + p.px * dt * 10;
        p.rot += p.vrot * dt;

        if (p.y > h + 30 || p.x < -40 || p.x > w + 40) Object.assign(p, spawn(false));

        ctx.globalAlpha = p.alpha;
        if (season.particle === 'snow') {
          ctx.fillStyle = `rgb(${snowColor})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (season.particle === 'confetti') {
          const colors = season.colors ?? ['#fbbf24'];
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = colors[p.sprite % colors.length] ?? colors[0];
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          ctx.restore();
        } else if (sprites.length) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(Math.sin(p.rot) * 0.5);
          ctx.drawImage(sprites[p.sprite % sprites.length], -p.size / 2, -p.size / 2, p.size, p.size);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      raf = requestAnimationFrame(draw);
    };
    // Solo anima si la pestaña esta visible y (en modo seccion) la seccion esta en pantalla
    let onScreen = true;
    const sync = () => (document.hidden || !onScreen ? cancelAnimationFrame(raf) : start());
    const onVisibility = sync;
    const io = contained
      ? new IntersectionObserver(([entry]) => {
          onScreen = entry?.isIntersecting ?? true;
          sync();
        })
      : null;
    io?.observe(canvas);
    const ro = contained ? new ResizeObserver(() => resize()) : null;
    ro?.observe(canvas);

    const onMove = (e: PointerEvent) => {
      const r = contained ? canvas.getBoundingClientRect() : null;
      pointer.x = e.clientX - (r?.left ?? 0);
      pointer.y = e.clientY - (r?.top ?? 0);
    };
    const onLeave = () => {
      pointer.x = pointer.y = -9999;
    };

    resize();
    start();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onMove, { passive: true });
    window.addEventListener('pointerup', onLeave, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      io?.disconnect();
      ro?.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onMove);
      window.removeEventListener('pointerup', onLeave);
      document.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      ctx.clearRect(0, 0, w, h);
    };
  }, [season, contained, tone, active]);

  if (!season || !active) return null;
  return <canvas ref={canvasRef} aria-hidden className={cn('pointer-events-none h-full w-full', contained ? 'absolute inset-0' : 'fixed inset-0 -z-[5]')} />;
}

/** Interruptor en Mi perfil → Avisos y app. Se guarda por dispositivo. */
export function SeasonalToggle() {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    setEnabled(isSeasonalEnabled());
    const sync = () => setEnabled(isSeasonalEnabled());
    window.addEventListener(SEASONAL_CHANGE_EVENT, sync);
    return () => window.removeEventListener(SEASONAL_CHANGE_EVENT, sync);
  }, []);

  return (
    <div className="flex items-center gap-4 rounded-lg border p-4">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-100 dark:bg-amber-950/40">
        <Sparkles className="h-5 w-5 text-amber-600 dark:text-amber-400" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-medium">Decoraciones de temporada</p>
        <p className="text-sm text-muted-foreground">
          Nieve en Navidad, corazones el 14 de febrero, flores el día de las madres y cempasúchil en Día de Muertos. Solo en este dispositivo.
        </p>
      </div>
      <Switch
        checked={enabled}
        onCheckedChange={(on) => {
          setEnabled(on);
          setSeasonalEnabled(on);
        }}
        className="shrink-0"
        aria-label="Decoraciones de temporada"
      />
    </div>
  );
}

const BACKDROP_NAME: Record<string, string> = { snow: 'la nieve', confetti: 'el confeti' };
const EMOJI_NAME: Record<string, string> = { amor: 'los corazones', madres: 'las flores', muertos: 'las flores' };

/** Boton chico para pausar o volver a poner el fondo animado (nieve, corazones…), sin ir a Mi perfil. */
export function SeasonalBackdropToggle({ className }: { className?: string }) {
  const season = useSeason();
  const on = useSeasonalBackdrop();
  if (!season) return null;
  const what = season.particle === 'emoji' ? (EMOJI_NAME[season.id] ?? 'la animación') : BACKDROP_NAME[season.particle];
  return (
    <button
      type="button"
      onClick={() => setSeasonalBackdropEnabled(!on)}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border bg-card/80 px-3 py-1 text-xs font-medium text-muted-foreground backdrop-blur transition-colors hover:bg-muted hover:text-foreground',
        className,
      )}
      title={on ? `Pausar ${what} del fondo` : `Volver a poner ${what}`}
    >
      {on ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      {on ? `Pausar ${what}` : `Poner ${what}`}
    </button>
  );
}

/**
 * Nieve acumulada sobre el borde de una tarjeta (solo en temporada de nieve y con el fondo encendido).
 * Se pone dentro de un contenedor con position: relative. Mas montoncito en las esquinas, delgada al centro.
 */
export function SnowCap({ className }: { className?: string }) {
  const season = useSeason();
  const on = useSeasonalBackdrop();
  const id = useId().replace(/:/g, '');
  if (!season || season.particle !== 'snow' || !on) return null;
  const top =
    'M0 15 C3 7 13 3.5 24 4.5 C34 1.5 47 3 53 8.5 C63 6.5 75 8 86 10.5 C122 10 160 11.5 200 11 C240 10.5 280 11.5 312 10 C322 7.5 333 5.5 343 7 C353 2.5 367 2 377 5.5 C389 4.5 398 9 400 15';
  return (
    <svg
      aria-hidden
      viewBox="0 0 400 20"
      preserveAspectRatio="none"
      className={cn('pointer-events-none absolute -top-[10px] left-3 z-10 h-5 w-[calc(100%-1.5rem)] drop-shadow-[0_2px_2px_rgba(15,23,42,0.16)]', className)}
    >
      <defs>
        <linearGradient id={`${id}-snow`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#f4f7fb" />
          <stop offset="100%" stopColor="#dfe7f0" />
        </linearGradient>
      </defs>
      {/* Montoncito: mas alto en las esquinas, delgado al centro */}
      <path d={`${top} L400 20 L0 20 Z`} fill={`url(#${id}-snow)`} />
      {/* Orilla con sombra azulada: se ve tambien sobre tarjetas blancas */}
      <path d={top} fill="none" stroke="#b9c7d6" strokeWidth="1" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
      {/* Brillos */}
      <path d="M20 7.5 C29 5.6 39 5.8 46 8.5 M348 6 C357 4.4 367 4.6 372 7" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" fill="none" />
    </svg>
  );
}
