'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Pause, Play } from 'lucide-react';
import { fixWebmDuration, isWebm, readWebmDuration } from '@/lib/webm-duration';
import { cn } from '@/lib/utils';

// Reproductor de notas de voz estilo WhatsApp (chat interno y Bandeja):
// onda real del audio, se pinta conforme suena, adelantar tocando la onda y velocidad.

export const fmtDur = (sec: number) => {
  const t = Math.max(0, Math.floor(sec));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

// ─── Notas de voz ───
const WAVE_BARS = 34;

/** Onda de respaldo (si el audio no se puede leer): siempre la misma para el mismo archivo */
const fakeWave = (seed: string) => {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return Array.from({ length: WAVE_BARS }, (_, i) => {
    h = Math.imul(h ^ (h >>> 13), 1274126177) + i;
    const r = ((h >>> 0) % 1000) / 1000;
    const middle = Math.sin((Math.PI * (i + 1)) / (WAVE_BARS + 1));
    return 0.18 + 0.82 * (0.35 * middle + 0.65 * r);
  });
};

type AudioCtor = typeof AudioContext;
export const audioCtor = (): AudioCtor | null =>
  typeof window === 'undefined' ? null : window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext ?? null;

/** Nota lista para sonar: en memoria (arranca al instante y se puede adelantar), con su onda y duracion reales */
type LoadedVoice = { url: string; peaks: number[] | null; duration: number };
const voiceCache = new Map<string, Promise<LoadedVoice | null>>();

function peaksOf(audio: AudioBuffer): number[] {
  const data = audio.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / WAVE_BARS));
  const peaks: number[] = [];
  for (let b = 0; b < WAVE_BARS; b++) {
    let sum = 0;
    let n = 0;
    for (let i = b * step; i < Math.min(data.length, (b + 1) * step); i += 16) {
      sum += data[i] * data[i];
      n++;
    }
    peaks.push(Math.sqrt(sum / Math.max(1, n)));
  }
  const max = Math.max(...peaks, 0.0001);
  // Curva suave: las partes calladas siguen viendose (como WhatsApp), lo fuerte no se dispara
  return peaks.map((p) => 0.16 + 0.84 * Math.pow(Math.min(1, p / max), 0.7));
}

/**
 * Baja la nota una sola vez (se comparte entre burbujas), calcula su onda y
 * duracion y, si es un WebM de Chrome sin duracion, se la escribe: asi el
 * navegador puede adelantar/regresar y no corta el final.
 */
function loadVoice(src: string): Promise<LoadedVoice | null> {
  const hit = voiceCache.get(src);
  if (hit) return hit;
  const job = (async () => {
    try {
      const res = await fetch(src);
      if (!res.ok) return null;
      const type = res.headers.get('content-type')?.split(';')[0] || 'audio/webm';
      let bytes = new Uint8Array(await res.arrayBuffer());
      let peaks: number[] | null = null;
      let duration = 0;
      const Ctx = audioCtor();
      if (Ctx) {
        try {
          const ctx = new Ctx();
          const audio = await ctx.decodeAudioData(bytes.slice().buffer);
          void ctx.close().catch(() => undefined);
          peaks = peaksOf(audio);
          duration = audio.duration;
        } catch {
          /* el navegador no lo decodifica: se toca igual con <audio> */
        }
      }
      if (isWebm(bytes)) {
        const known = readWebmDuration(bytes);
        if (known) duration = duration || known;
        else if (duration > 0) bytes = fixWebmDuration(bytes, duration) ?? bytes;
      }
      return { url: URL.createObjectURL(new Blob([bytes], { type: isWebm(bytes) ? 'audio/webm' : type })), peaks, duration };
    } catch {
      return null;
    }
  })();
  voiceCache.set(src, job);
  // Si fallo (sin internet), se puede reintentar despues
  void job.then((r) => !r && voiceCache.delete(src));
  return job;
}

/** Nota de voz / audio como WhatsApp: onda que se va pintando, adelantar tocando la onda y velocidad 1× · 1.5× · 2× */
export function VoicePlayer({ src, light, voice }: { src: string; light: boolean; voice: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  const boxRef = useRef<HTMLSpanElement>(null);
  const waveRef = useRef<HTMLSpanElement>(null);
  const wantPlay = useRef(false);
  const [queued, setQueued] = useState(false);
  const [loaded, setLoaded] = useState<LoadedVoice | null>(null);
  // idle: aun no se baja · loading · ready · fallback: se toca directo del servidor
  const [phase, setPhase] = useState<'idle' | 'loading' | 'ready' | 'fallback'>('idle');
  const [playing, setPlaying] = useState(false);
  const [dur, setDur] = useState(0);
  const [t, setT] = useState(0);
  const [rate, setRate] = useState(1);
  const [broken, setBroken] = useState(false);
  const wave = loaded?.peaks ?? fakeWave(src);

  const ensureLoaded = useCallback(() => {
    if (phase !== 'idle') return;
    setPhase('loading');
    void loadVoice(src).then((v) => {
      if (v) {
        setLoaded(v);
        if (v.duration > 0) setDur(v.duration);
        setPhase('ready');
      } else setPhase('fallback');
    });
  }, [phase, src]);

  // Se prepara cuando la nota esta por verse (asi al tocar play suena al instante)
  useEffect(() => {
    const el = boxRef.current;
    if (!el || phase !== 'idle') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          ensureLoaded();
        }
      },
      { rootMargin: '300px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ensureLoaded, phase]);

  // Si tocaron play mientras se preparaba, suena en cuanto esta lista
  useEffect(() => {
    if ((phase === 'ready' || phase === 'fallback') && wantPlay.current) {
      wantPlay.current = false;
      setQueued(false);
      const a = ref.current;
      if (a) {
        a.playbackRate = rate;
        void a.play().catch(() => setBroken(true));
      }
    }
  }, [phase, rate]);

  // Avance suave mientras suena
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      if (ref.current) setT(ref.current.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const onMeta = () => {
    const a = ref.current;
    if (a && Number.isFinite(a.duration) && a.duration > 0 && !dur) setDur(a.duration);
  };
  const toggle = () => {
    const a = ref.current;
    if (phase === 'idle' || phase === 'loading') {
      // Aun se prepara: se reproduce en cuanto este lista (un solo toque)
      wantPlay.current = true;
      setQueued(true);
      ensureLoaded();
      return;
    }
    if (!a) return;
    if (a.paused) {
      // Solo suena una a la vez
      document.querySelectorAll('audio').forEach((o) => o !== a && o.pause());
      if (dur > 0 && a.currentTime >= dur - 0.05) a.currentTime = 0;
      a.playbackRate = rate;
      void a.play().catch(() => setBroken(true));
    } else a.pause();
  };
  const cycle = () => {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (ref.current) ref.current.playbackRate = next;
  };
  const seekTo = (sec: number) => {
    const a = ref.current;
    if (!a || !dur) return;
    const v = Math.min(dur, Math.max(0, sec));
    a.currentTime = v;
    setT(v);
  };
  const seekAt = (clientX: number) => {
    const el = waveRef.current;
    if (!el || !dur) return;
    const r = el.getBoundingClientRect();
    seekTo(((clientX - r.left) / r.width) * dur);
  };
  const progress = dur > 0 ? Math.min(1, t / dur) : 0;
  const liveBar = playing ? Math.floor(progress * wave.length) : -1;
  const audioSrc = phase === 'ready' ? loaded?.url : phase === 'fallback' ? src : undefined;
  const busy = phase === 'loading' && queued;

  return (
    // No abre el menu del mensaje ni activa "deslizar para responder"
    <span ref={boxRef} className="mb-1 flex w-64 max-w-full items-center gap-2.5 py-1 sm:w-72" onClick={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
      <audio
        ref={ref}
        src={audioSrc}
        preload="auto"
        onLoadedMetadata={onMeta}
        onDurationChange={onMeta}
        onTimeUpdate={() => !playing && ref.current && setT(ref.current.currentTime)}
        onPlay={() => {
          setPlaying(true);
          setBroken(false);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setT(0);
          if (ref.current) ref.current.currentTime = 0;
        }}
        onError={() => {
          // El archivo en memoria fallo: se intenta directo del servidor
          if (phase === 'ready') setPhase('fallback');
          else setBroken(true);
        }}
        className="hidden"
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Pausar' : 'Reproducir'}
        className={cn(
          'relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-md transition active:scale-90',
          light ? 'bg-white text-blue-700' : 'bg-primary text-primary-foreground shadow-primary/30'
        )}
      >
        {playing && <span className={cn('absolute inset-0 animate-ping rounded-full opacity-25', light ? 'bg-white' : 'bg-primary')} style={{ animationDuration: '1.6s' }} />}
        {busy ? (
          <Loader2 className="relative h-4 w-4 animate-spin" />
        ) : playing ? (
          <Pause className="relative h-4 w-4 fill-current" />
        ) : (
          <Play className="relative ml-0.5 h-4 w-4 fill-current" />
        )}
      </button>
      <span className="min-w-0 flex-1">
        <span
          ref={waveRef}
          role="slider"
          aria-label="Avanzar audio"
          aria-valuemin={0}
          aria-valuemax={Math.round(dur)}
          aria-valuenow={Math.round(t)}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seekAt(e.clientX);
          }}
          onPointerMove={(e) => {
            if (e.buttons) seekAt(e.clientX);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') seekTo(t + 5);
            if (e.key === 'ArrowLeft') seekTo(t - 5);
          }}
          className={cn('relative flex h-8 touch-none items-center justify-between outline-none', dur > 0 ? 'cursor-pointer' : 'cursor-default')}
        >
          {/* Fondo: la onda completa en tono tenue (lo que falta por oir) */}
          {wave.map((h, i) => (
            <span
              key={i}
              className={cn('tf-wave-bar w-[3px] rounded-full', light ? 'bg-white/40' : 'bg-muted-foreground/35')}
              style={{ height: `${Math.round(4 + h * 24)}px`, animationDelay: `${i * 14}ms` }}
            />
          ))}
          {/* Encima: la misma onda a color que se va descubriendo de forma continua mientras suena */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 flex items-center justify-between"
            style={{ clipPath: `inset(0 ${(1 - progress) * 100}% 0 0)` }}
          >
            {wave.map((h, i) => (
              <span
                key={i}
                className={cn('w-[3px] rounded-full', light ? 'bg-white' : 'bg-primary', i === liveBar && 'tf-wave-live')}
                style={{ height: `${Math.round(4 + h * 24)}px` }}
              />
            ))}
          </span>
          {/* Bolita que marca por donde va */}
          <span
            className={cn('pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-md ring-2', light ? 'bg-white ring-blue-700/30' : 'bg-primary ring-background')}
            style={{ left: `${progress * 100}%` }}
          />
        </span>
        <span className={cn('mt-0.5 flex items-center justify-between text-[11px]', light ? 'text-white/80' : 'text-muted-foreground')}>
          <span className="flex items-center gap-1 tabular-nums">
            {voice && <Mic className={cn('h-3 w-3', playing ? (light ? 'text-white' : 'text-primary') : '')} aria-label="Nota de voz" />}
            {broken ? 'No se pudo reproducir' : dur > 0 || t > 0 ? fmtDur(playing || t > 0 ? t : dur) : '…'}
          </span>
        </span>
      </span>
      <button
        type="button"
        onClick={cycle}
        aria-label="Velocidad"
        className={cn(
          'shrink-0 rounded-full px-2 py-1 text-[11px] font-bold tabular-nums transition active:scale-90',
          rate !== 1 ? (light ? 'bg-white text-blue-700' : 'bg-primary text-primary-foreground') : light ? 'bg-white/20' : 'bg-muted'
        )}
      >
        {rate}×
      </button>
    </span>
  );
}
