'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AlarmClock, ArrowLeft, AlertCircle, Download, Forward, ImagePlus, Mic, Pause, Play, ArrowUpRight, AtSign, Bell, BellOff, BellRing, Check, CheckCheck, CheckCircle2, ChevronDown, Circle, Clock, Copy, Crown, FileText, Hash, Headset, Loader2, Lock, Maximize2, MessageCircle, MonitorUp, Pencil, Pin, PinOff, Trash2, Paperclip, Reply, Search, Send, SmilePlus, Users, Volume2, VolumeX, X } from 'lucide-react';
import { EntityLink } from '@/components/entity-link';
import { fixWebmDuration, isWebm, readWebmDuration } from '@/lib/webm-duration';
import { ImageViewer } from './image-viewer';
import { HUMAN_TOPIC, SUPPORT_TOPICS } from '@/lib/support-bot';
import { chatSoundEnabled, setChatSoundEnabled } from '@/lib/chat-sound';
import { compressImage } from '@/components/package-image-upload';
import { usePresence, useRealtimeEvent } from '@/components/realtime-provider';
import { usePlan } from '@/hooks/use-plan';
import { can } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { loadTextDraft, saveTextDraft, sweepTextDrafts } from '@/lib/chat-drafts';
import { IDEMPOTENCY_HEADER, newIdempotencyKey, onConnectionBack } from '@/lib/offline-save';
import { cn } from '@/lib/utils';
import {
  CHAT_FILE_TYPES,
  CHAT_REACTIONS,
  REMINDER_MAX_LENGTH,
  canChangeMessage,
  chatPlainText,
  hasCardNumber,
  maskCardNumbers,
  splitRefs,
  isAccessRequest,
  type ChatPinDTO,
  type ChatReminderDTO,
  isImageType,
  parseChatBody,
  refToken,
  type ChatRefKind,
  CHAT_MAX_LENGTH,
  SUPPORT_HOURS_LABEL,
  SUPPORT_RETENTION_DAYS,
  chatTime,
  supportOpenNow,
  type ChatConversationDTO,
  type ChatMessageDTO,
  fileLabel,
  isAudioType,
  CHAT_FORWARDED_PATH,
  CHAT_MAX_FORWARD,
  VOICE_NOTE_NAME,
} from '@/lib/chat-shared';

// Chat: Soporte NIIX (todas las agencias) + "Toda la agencia" y directos (plan con chat).
// compact = dentro de la burbuja (lista o conversacion); si no, pagina completa (lista | conversacion).

export type ChatSelection = { kind: 'SUPPORT' } | { kind: 'TEAM' } | { kind: 'DIRECT'; userId: string };

interface Person {
  id: string;
  name: string;
  avatar: string | null;
}

interface ListData {
  me: string;
  teamEnabled: boolean;
  retentionDays: number;
  conversations: ChatConversationDTO[];
  people: Person[];
}

export const OPEN_CHAT_EVENT = 'tf:open-chat';
/** Abre la burbuja del chat (opcional: en una conversacion). */
export const openChat = (target?: ChatSelection) => window.dispatchEvent(new CustomEvent<ChatSelection | undefined>(OPEN_CHAT_EVENT, { detail: target }));

// ─── Conversaciones en memoria: abrir una ya vista (o precargada) es instantaneo ───
interface ThreadData {
  messages: ChatMessageDTO[];
  hasMore: boolean;
  peerReadAt: string | null;
  pins: ChatPinDTO[];
  muted: boolean;
  pushAll: boolean;
  handoff: boolean;
  /** Grupo: userId -> hasta cuando leyo */
  readers: Record<string, string>;
}
const threadCache = new Map<string, ThreadData>();

/** Borradores sin enviar por conversacion (solo en memoria de esta pestaña) */
type Draft = {
  text: string;
  caption: string;
  staged: { file: File; preview: string | null }[];
  refs: { kind: ChatRefKind; id: string; label: string }[];
  replyTo: { id: string; authorName: string; body: string } | null;
  mentioned: Person[];
};
const drafts = new Map<string, Draft>();
const draftLabel = (key: string, me: string) => {
  const d = drafts.get(key);
  // Sin borrador en memoria (p. ej. tras recargar): el texto guardado en este navegador
  if (!d) return (loadTextDraft(me, `chat:${key}`) ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const t = (d.text || d.caption).trim().replace(/\s+/g, ' ');
  if (t) return t.slice(0, 80);
  if (d.staged.length) return d.staged.length > 1 ? `📎 ${d.staged.length} archivos` : fileLabel(d.staged[0].file.name);
  return d.refs.length ? `# ${d.refs[0].label}` : '';
};

/** Capturas pegadas llegan como "image.png" o "{57A10FDD-...}.png": se renombran */
const friendlyName = (f: File) => {
  const base = f.name.replace(/\.[^.]+$/, '');
  const generic = !f.name || /^image$/i.test(base) || /^\{?[0-9a-f]{8}-[0-9a-f-]{20,}\}?$/i.test(base);
  if (!generic || !isImageType(f.type)) return f;
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ext = f.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
  const name = `Captura ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}.${ext}`;
  return new File([f], name, { type: f.type, lastModified: f.lastModified });
};
const threadInflight = new Map<string, Promise<ThreadData | null>>();

const toThread = (d: Record<string, unknown>): ThreadData => ({
  messages: (d.messages as ChatMessageDTO[]) ?? [],
  hasMore: !!d.hasMore,
  peerReadAt: (d.peerReadAt as string | null) ?? null,
  pins: (d.pins as ChatPinDTO[]) ?? [],
  muted: !!d.muted,
  pushAll: !!d.pushAll,
  handoff: !!d.handoff,
  readers: Object.fromEntries(((d.readers as { userId: string; at: string }[] | undefined) ?? []).map((r) => [r.userId, r.at])),
});

/** Precarga las ultimas fotos para que aparezcan sin esperar al abrir */
function warmImages(messages: ChatMessageDTO[]) {
  messages
    .filter((m) => m.file?.url && isImageType(m.file.type))
    .slice(-6)
    .forEach((m) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = m.file!.url;
    });
}

/** Adelanta una conversacion (sin marcarla como leida). Una sola peticion a la vez por conversacion. */
function prefetchThread(id: string) {
  if (threadCache.has(id) || threadInflight.has(id)) return;
  const p = fetch(`/api/chat/${id}?peek=1`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (!d) return null;
      const t = toThread(d);
      if (!threadCache.has(id)) threadCache.set(id, t);
      warmImages(t.messages);
      return t;
    })
    .catch(() => null)
    .finally(() => threadInflight.delete(id));
  threadInflight.set(id, p);
}

const selKey = (s: ChatSelection) => (s.kind === 'DIRECT' ? `dm:${s.userId}` : s.kind);
const convKey = (c: ChatConversationDTO) => (c.kind === 'DIRECT' ? `dm:${c.peer?.id}` : c.kind);

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

// Un color fijo por persona: nombre y avatar del mismo tono en el chat del grupo
const TONES = [
  { text: 'text-rose-600 dark:text-rose-400', bg: 'from-rose-500 to-pink-600' },
  { text: 'text-orange-600 dark:text-orange-400', bg: 'from-orange-500 to-amber-600' },
  { text: 'text-emerald-600 dark:text-emerald-400', bg: 'from-emerald-500 to-green-600' },
  { text: 'text-teal-600 dark:text-teal-400', bg: 'from-teal-500 to-cyan-600' },
  { text: 'text-sky-600 dark:text-sky-400', bg: 'from-sky-500 to-blue-600' },
  { text: 'text-indigo-600 dark:text-indigo-400', bg: 'from-indigo-500 to-blue-700' },
  { text: 'text-violet-600 dark:text-violet-400', bg: 'from-violet-500 to-purple-600' },
  { text: 'text-fuchsia-600 dark:text-fuchsia-400', bg: 'from-fuchsia-500 to-pink-600' },
  { text: 'text-lime-700 dark:text-lime-400', bg: 'from-lime-500 to-green-600' },
  { text: 'text-amber-700 dark:text-amber-400', bg: 'from-amber-500 to-orange-600' },
] as const;
const toneOf = (seed: string) => {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
};

function Avatar({ name, src, online, className, seed }: { name: string; src?: string | null; online?: boolean; className?: string; seed?: string }) {
  return (
    <span
      className={cn(
        'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-xs font-bold text-white',
        seed ? toneOf(seed).bg : 'from-sky-500 to-blue-600',
        className
      )}
    >
      {src ? <img src={src} alt="" className="h-full w-full rounded-full object-cover" /> : initials(name)}
      {online !== undefined && (
        <span className={cn('absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card', online ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600')} />
      )}
    </span>
  );
}

function ConvIcon({ kind, className }: { kind: 'SUPPORT' | 'TEAM'; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white',
        kind === 'SUPPORT' ? 'bg-gradient-to-br from-violet-500 to-indigo-600' : 'bg-gradient-to-br from-emerald-500 to-teal-600',
        className
      )}
    >
      {kind === 'SUPPORT' ? <Headset className="h-[45%] w-[45%]" /> : <Users className="h-[45%] w-[45%]" />}
    </span>
  );
}

const dayLabel = (iso: string) => {
  const t = chatTime(iso);
  if (t === 'ayer') return 'Ayer';
  if (t.includes(':')) return 'Hoy';
  // "Jueves, 10 de diciembre" (solo la primera letra en mayuscula)
  const s = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Mexico_City' }).format(new Date(iso));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
/** "últ. vez hoy a las 10:32 p.m." / "ayer a las…" / "el 10 dic" */
const lastSeenLabel = (iso: string) => {
  const t = chatTime(iso);
  if (t.includes(':')) return `Últ. vez hoy a las ${hourOf(iso)}`;
  if (t === 'ayer') return `Últ. vez ayer a las ${hourOf(iso)}`;
  return `Últ. vez el ${t}`;
};
const dayOf = (iso: string) => new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeZone: 'America/Mexico_City' }).format(new Date(iso));
const hourOf = (iso: string) => new Intl.DateTimeFormat('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Mexico_City' }).format(new Date(iso));

const sortMsgs = (list: ChatMessageDTO[]) => [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

const REF_LABELS: Record<ChatRefKind, string> = { sale: 'Venta', quote: 'Cotización', client: 'Cliente', supplier: 'Proveedor', lead: 'Prospecto' };

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Respuestas de soporte (Pilo o una persona): **negritas** y [links](/ruta).
// Solo rutas internas de NIIX (empiezan con "/", nunca "//" ni javascript:).
const RICH_RE = /(\*\*[^*\n]+\*\*|\[[^\]\n]{1,80}\]\(\/[^)\s]{0,200}\))/g;
function RichText({ text, onDark }: { text: string; onDark: boolean }) {
  return (
    <>
      {text.split(RICH_RE).map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
        const m = /^\[([^\]]+)\]\((\/[^)\s]*)\)$/.exec(part);
        if (!m || m[2].startsWith('//')) return <Fragment key={i}>{part}</Fragment>;
        return (
          <Link key={i} href={m[2]} onClick={(e) => e.stopPropagation()} className={cn('font-semibold underline underline-offset-2', onDark ? 'text-white' : 'text-primary')}>
            {m[1]}
          </Link>
        );
      })}
    </>
  );
}

/** Soporte pidio permiso para ver la cuenta: la agencia lo da con un toque (24 h, solo lectura). */
function AccessGrant({ onGranted }: { onGranted: () => void }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const grant = async () => {
    setState('busy');
    const res = await fetch('/api/settings/support-access', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes: 60 }),
    }).catch(() => null);
    if (!res?.ok) {
      setState('idle');
      return toast.error(
        res?.status === 403
          ? 'Solo quien administra tu agencia puede dar este permiso (Configuración › Soporte de NIIX).'
          : 'No se pudo dar el permiso. Intenta de nuevo.'
      );
    }
    setState('done');
    onGranted();
  };
  if (state === 'done') return <p className="mt-2 text-xs font-semibold">✅ Permiso dado por 1 hora</p>;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={state === 'busy'}
        onClick={(e) => {
          e.stopPropagation();
          void grant();
        }}
        className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-violet-700 shadow-sm hover:bg-violet-50 disabled:opacity-60"
      >
        {state === 'busy' ? 'Dando permiso…' : 'Dar permiso por 1 hora'}
      </button>
      <Link href="/settings" onClick={(e) => e.stopPropagation()} className="text-[11px] underline underline-offset-2 opacity-80">
        Ver o quitar permiso
      </Link>
    </div>
  );
}

/** Texto del mensaje: @menciones resaltadas y ventas/cotizaciones/clientes como tarjeta (con vistazo al pasar el mouse). */
function MessageBody({ body, mentionNames, onDark, rich = false }: { body: string; mentionNames: string[]; onDark: boolean; rich?: boolean }) {
  if (!body) return null;
  const re = mentionNames.length ? new RegExp(`(@(?:${mentionNames.map(escapeRe).join('|')}))`, 'g') : null;
  return (
    <>
      {parseChatBody(body).map((seg, i) => {
        if (seg.type === 'ref') {
          // Tarjeta para ir directo a la venta, cotizacion o cliente
          return (
            <span
              key={i}
              onClick={(e) => e.stopPropagation()}
              className={cn('my-1 flex w-fit max-w-full items-center gap-2 rounded-xl border px-2 py-1.5 text-xs', onDark ? 'border-white/25 bg-white/15' : 'border-border bg-muted/60')}
            >
              <EntityLink kind={seg.kind} id={seg.id} showIcon className={cn('font-semibold', onDark && 'text-white')}>
                {seg.label}
                <span className="ml-1.5 font-normal opacity-70">· {REF_LABELS[seg.kind]}</span>
              </EntityLink>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden />
            </span>
          );
        }
        if (rich) return <RichText key={i} text={seg.text} onDark={onDark} />;
        if (!re) return <Fragment key={i}>{seg.text}</Fragment>;
        return (
          <Fragment key={i}>
            {seg.text.split(re).map((part, j) =>
              j % 2 === 1 ? (
                <span key={j} className={cn('font-semibold', onDark ? 'underline decoration-white/60 underline-offset-2' : 'text-sky-600 dark:text-sky-400')}>
                  {part}
                </span>
              ) : (
                <Fragment key={j}>{part}</Fragment>
              )
            )}
          </Fragment>
        );
      })}
    </>
  );
}

const fileSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Foto (se ve en el chat) o documento (para abrir/descargar). Se abre por la ruta que revisa el acceso. */
/** Foto del chat: espacio reservado mientras carga (nada brinca) y aparece suave */
function ChatImage({ src, alt }: { src: string; alt: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) setLoaded(true);
  }, [src]);
  return (
    <span className={cn('relative block overflow-hidden rounded-lg', !loaded && 'min-h-[160px] min-w-[200px] animate-pulse bg-black/10 dark:bg-white/10')}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={ref}
        src={src}
        alt={alt}
        decoding="async"
        onLoad={() => setLoaded(true)}
        className={cn('max-h-72 max-w-full rounded-lg object-cover transition-opacity duration-300 hover:brightness-95', loaded ? 'opacity-100' : 'opacity-0')}
      />
    </span>
  );
}

const fmtDur = (sec: number) => {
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
const audioCtor = (): AudioCtor | null =>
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
  return peaks.map((p) => 0.12 + 0.88 * Math.min(1, p / max));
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
function VoicePlayer({ src, light, voice }: { src: string; light: boolean; voice: boolean }) {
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
          {wave.map((h, i) => {
            const played = (i + 0.5) / wave.length <= progress;
            return (
              <span
                key={i}
                className={cn(
                  'tf-wave-bar w-[3px] rounded-full transition-[height,background-color] duration-300',
                  played ? (light ? 'bg-white' : 'bg-primary') : light ? 'bg-white/35' : 'bg-muted-foreground/30',
                  i === liveBar && 'tf-wave-live'
                )}
                style={{ height: `${Math.round(4 + h * 24)}px`, animationDelay: i === liveBar ? undefined : `${i * 14}ms` }}
              />
            );
          })}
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

/** Enlace que descarga el archivo con su nombre (no lo abre) */
const downloadUrl = (url: string) => `${url}${url.includes('?') ? '&' : '?'}download=1`;

function FileBlock({
  file,
  pending,
  light,
  onOpenImage,
}: {
  file: NonNullable<ChatMessageDTO['file']>;
  pending: boolean;
  light: boolean;
  onOpenImage: (file: { url: string; name: string }) => void;
}) {
  if (isAudioType(file.type)) {
    if (pending || !file.url) {
      return (
        <span className="mb-1 flex w-60 max-w-full items-center gap-2.5 py-1">
          <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', light ? 'bg-white/20' : 'bg-muted')}>
            <Loader2 className="h-4 w-4 animate-spin" />
          </span>
          <span className="text-xs opacity-80">Enviando {file.name.startsWith(VOICE_NOTE_NAME) ? 'nota de voz' : 'audio'}…</span>
        </span>
      );
    }
    return <VoicePlayer src={file.url} light={light} voice={file.name.startsWith(VOICE_NOTE_NAME)} />;
  }
  if (pending && file.url.startsWith('blob:') && isImageType(file.type)) {
    return (
      <span className="relative mb-1 block overflow-hidden rounded-lg">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={file.url} alt={file.name} className="max-h-72 max-w-full rounded-lg object-cover opacity-80" />
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur">
            <Loader2 className="h-5 w-5 animate-spin" />
          </span>
        </span>
      </span>
    );
  }
  if (pending || !file.url) {
    return (
      <span className="mb-1 flex items-center gap-1.5 text-xs opacity-80">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Subiendo {file.name}…
      </span>
    );
  }
  if (isImageType(file.type)) {
    return (
      // Se abre en grande aqui mismo (con zoom), no en otra pestaña
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenImage({ url: file.url, name: file.name });
        }}
        className="group/img relative mb-1 block cursor-zoom-in overflow-hidden rounded-lg"
        aria-label={`Ver ${file.name}`}
      >
        <ChatImage src={file.url} alt={file.name} />
        {/* Descargar directo (en computadora aparece al pasar el mouse; en celular siempre) */}
        <a
          href={downloadUrl(file.url)}
          download={file.name}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Descargar ${file.name}`}
          title="Descargar"
          className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur transition hover:bg-black/70 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/img:opacity-100"
        >
          <Download className="h-4 w-4" />
        </a>
      </button>
    );
  }
  return (
    <a
      href={file.url}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={cn('mb-1 flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs', light ? 'bg-white/15 hover:bg-white/25' : 'bg-muted hover:bg-muted/70')}
    >
      <FileText className="h-5 w-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{file.name}</span>
        <span className="opacity-75">
          {CHAT_FILE_TYPES[file.type] ?? 'Archivo'} · {fileSize(file.size)}
        </span>
      </span>
      <span
        role="button"
        tabIndex={0}
        aria-label={`Descargar ${file.name}`}
        title="Descargar"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          window.location.href = downloadUrl(file.url);
        }}
        className={cn('ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full', light ? 'bg-white/20 hover:bg-white/30' : 'bg-background hover:bg-muted')}
      >
        <Download className="h-4 w-4" />
      </span>
    </a>
  );
}

export function ChatApp({ compact = false, initial, onClose }: { compact?: boolean; initial?: ChatSelection | null; onClose?: () => void }) {
  const { data: session } = useSession();
  const permissions = (session?.user as { permissions?: string[] } | undefined)?.permissions;
  const { isOnline, lastSeenOf } = usePresence();
  const { lockedBy } = usePlan();
  const pathname = usePathname() || '/';

  const [list, setList] = useState<ListData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<ChatSelection | null>(initial ?? (compact ? null : { kind: 'SUPPORT' }));
  const [convId, setConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [peerReadAt, setPeerReadAt] = useState<string | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [typing, setTyping] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sharing, setSharing] = useState(false);
  // Parte 2: responder, menciones, referencias, archivos y reacciones
  const [replyTo, setReplyTo] = useState<{ id: string; authorName: string; body: string } | null>(null);
  const [refs, setRefs] = useState<{ kind: ChatRefKind; id: string; label: string }[]>([]);
  const [mentioned, setMentioned] = useState<Person[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  // Menu del mensaje (flechita) o barra de reacciones (carita), como WhatsApp
  const [actionsFor, setActionsFor] = useState<{ id: string; mode: 'react' | 'menu' | 'who' | 'info' } | null>(null);
  // Abrir hacia arriba solo si abajo no cabe y arriba hay mas espacio (nunca se corta)
  const [popUp, setPopUp] = useState(false);
  const [refOpen, setRefOpen] = useState(false);
  const [refQuery, setRefQuery] = useState('');
  // Fijados, silenciar, editar, eliminar y recordatorios
  const [pins, setPins] = useState<ChatPinDTO[]>([]);
  const [pinIdx, setPinIdx] = useState(0);
  const [muted, setMuted] = useState(false);
  const [pushAll, setPushAll] = useState(false);
  // Soporte: false = contesta Pilo (asistente); true = ya lo atiende una persona
  const [handoff, setHandoff] = useState(false);
  // Grupo: hasta donde leyo cada persona ("Visto por…")
  const [readers, setReaders] = useState<Record<string, string>>({});
  const [notifyMenu, setNotifyMenu] = useState(false);
  const [editing, setEditing] = useState<{ id: string; tokens: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [reminderFor, setReminderFor] = useState<{ messageId: string | null } | null>(null);
  const [remText, setRemText] = useState('');
  const [remAssignee, setRemAssignee] = useState('');
  const [remDue, setRemDue] = useState('');
  const [remSaving, setRemSaving] = useState(false);
  const [reminders, setReminders] = useState<ChatReminderDTO[] | null>(null);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [pendingJump, setPendingJump] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ url: string; name: string } | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  useEffect(() => setSoundOn(chatSoundEnabled()), []);
  // Aviso: el texto parece traer un numero de tarjeta
  const [cardWarn, setCardWarn] = useState(false);
  // "#venta" escrito directo en el mensaje (sin abrir el buscador)
  const [refInline, setRefInline] = useState(false);
  // Buscar dentro de la conversacion
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [searchHits, setSearchHits] = useState<{ id: string; authorId: string | null; authorName: string; fromSupport: boolean; text: string; createdAt: string }[] | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [refHits, setRefHits] = useState<{ kind: ChatRefKind; id: string; title: string; subtitle: string }[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const me = list?.me ?? (session?.user as { id?: string } | undefined)?.id ?? '';
  const convIdRef = useRef<string | null>(null);
  // Ids de los mensajes que ya estaban al abrir la conversacion: solo los nuevos se animan
  const initialIds = useRef<Set<string>>(new Set());
  convIdRef.current = convId;
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickBottom = useRef(true);
  // Boton "bajar al ultimo" (con cuantos mensajes nuevos llegaron mientras leias arriba)
  const [showJump, setShowJump] = useState(false);
  // Fecha flotante (una sola, como WhatsApp): el dia que estas viendo; se oculta al dejar de mover
  const [floatDay, setFloatDay] = useState<string | null>(null);
  const floatTimer = useRef<ReturnType<typeof setTimeout>>();
  // Ultimo texto mostrado: se conserva mientras se desvanece (si no, queda una pastilla vacia)
  const floatLabel = useRef('');
  if (floatDay) floatLabel.current = floatDay;
  const [unseen, setUnseen] = useState(0);
  // Deslizar un mensaje a la derecha para responder (celular)
  const swipe = useRef<{ x: number; y: number; el: HTMLElement; dx: number; lock: 'h' | 'v' | null; fired: boolean } | null>(null);
  const lastCount = useRef(0);
  const lastTypingSent = useRef(0);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>();
  const reloadTimer = useRef<ReturnType<typeof setTimeout>>();
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const loadList = useCallback(async () => {
    const res = await fetch('/api/chat', { cache: 'no-store' }).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;
    if (!res?.ok) {
      setError(data?.error ?? 'No se pudo cargar el chat');
      return;
    }
    setError(null);
    setList(data as ListData);
  }, []);

  const scheduleReload = useCallback(() => {
    clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => void loadList(), 400);
  }, [loadList]);

  useEffect(() => {
    void loadList();
    return () => clearTimeout(reloadTimer.current);
  }, [loadList]);

  // Abrir una conversacion desde otro lado (p. ej. Pilo -> Soporte)
  useEffect(() => {
    const onOpen = (e: Event) => {
      const t = (e as CustomEvent<ChatSelection | undefined>).detail;
      if (t) setSel(t);
    };
    window.addEventListener(OPEN_CHAT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, onOpen);
  }, []);

  const selectedKey = sel ? selKey(sel) : null;
  const current = list && sel ? list.conversations.find((c) => convKey(c) === selectedKey) : undefined;
  const currentId = current?.id ?? null;

  // Cargar la conversacion elegida
  useEffect(() => {
    setTyping(null);
    setReplyTo(null);
    setRefs([]);
    setMentioned([]);
    setMentionQuery(null);
    setActionsFor(null);
    setSearchOpen(false);
    setSearchQ('');
    setSearchHits(null);
    setPins([]);
    setPinIdx(0);
    setMuted(false);
    setPushAll(false);
    setHandoff(false);
    setNotifyMenu(false);
    setEditing(null);
    setConfirmDelete(null);
    setReminderFor(null);
    if (!selectedKey || !currentId) {
      setConvId(null);
      setMessages([]);
      setHasMore(false);
      setPeerReadAt(current?.peerReadAt ?? null);
      return;
    }
    if (currentId === convIdRef.current) return; // ya cargada (p. ej. tras el primer mensaje)
    let alive = true;
    const apply = (t: ThreadData) => {
      setConvId(currentId);
      setHasMore(t.hasMore);
      setPeerReadAt(t.peerReadAt);
      setPins(t.pins);
      setMuted(t.muted);
      setPushAll(t.pushAll);
      setHandoff(t.handoff);
      setReaders(t.readers);
    };
    // Ya la teniamos (abierta antes o precargada): se muestra al instante
    const cached = threadCache.get(currentId);
    if (cached) {
      initialIds.current = new Set(cached.messages.map((x) => x.id));
      setMessages(cached.messages);
      apply(cached);
      stickBottom.current = true;
      setLoadingThread(false);
    } else {
      setLoadingThread(true);
      setMessages([]);
    }
    // Siempre se pide la version al dia (y se marca como leida)
    fetch(`/api/chat/${currentId}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d) return;
        const t = toThread(d);
        threadCache.set(currentId, t);
        warmImages(t.messages);
        // Los que ya se veian no se vuelven a animar
        initialIds.current = new Set([...initialIds.current, ...t.messages.map((x) => x.id)]);
        if (cached) {
          // Se conservan los "enviando" que aun no llegan y los anteriores ya cargados
          const byId = new Set(t.messages.map((m) => m.id));
          setMessages((prev) => sortMsgs([...prev.filter((m) => !byId.has(m.id) && (m.id.startsWith('tmp-') || m.createdAt < (t.messages[0]?.createdAt ?? ''))), ...t.messages]));
        } else {
          setMessages(t.messages);
          stickBottom.current = true;
        }
        apply(t);
        setList((l) => l && { ...l, conversations: l.conversations.map((c) => (c.id === currentId ? { ...c, unread: 0 } : c)) });
      })
      .finally(() => alive && setLoadingThread(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, currentId]);

  useLayoutEffect(() => {
    if (!actionsFor) return;
    const row = document.getElementById(`msg-${actionsFor.id}`);
    const box = scrollRef.current;
    if (!row || !box) return;
    const r = row.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const need = actionsFor.mode === 'react' ? 64 : 300;
    const below = b.bottom - r.bottom;
    const above = r.top - b.top;
    setPopUp(below < need && above > below);
  }, [actionsFor]);

  // Mensajes nuevos de otros mientras lees arriba: se cuentan en el boton de bajar
  useEffect(() => {
    const added = messages.length - lastCount.current;
    lastCount.current = messages.length;
    if (added <= 0 || added > 5 || stickBottom.current) return;
    const last = messages[messages.length - 1];
    if (last && last.authorId !== me) setUnseen((n) => n + added);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length]);
  useEffect(() => {
    setShowJump(false);
    setUnseen(0);
    lastCount.current = 0;
  }, [selectedKey]);

  // Las primeras conversaciones de la lista se precargan en un momento libre
  const prefetchKey = list?.conversations.slice(0, 4).map((c) => c.id).join('|') ?? '';
  useEffect(() => {
    if (!prefetchKey) return;
    const t = setTimeout(() => prefetchKey.split('|').filter(Boolean).forEach((id) => prefetchThread(id)), 600);
    return () => clearTimeout(t);
  }, [prefetchKey]);

  // La memoria sigue al dia con lo que se ve (mensajes nuevos, reacciones, fijados)
  useEffect(() => {
    if (!convId || loadingThread) return;
    threadCache.set(convId, {
      messages: messages.filter((m) => !m.id.startsWith('tmp-')).slice(-80),
      hasMore: hasMore || messages.length > 80,
      peerReadAt,
      pins,
      muted,
      pushAll,
      handoff,
      readers,
    });
  }, [convId, loadingThread, messages, hasMore, peerReadAt, pins, muted, pushAll, handoff, readers]);

  // Siempre al ultimo mensaje (salvo al cargar anteriores)
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stickBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, typing]);

  useEffect(() => {
    if (sel && !compact) inputRef.current?.focus();
  }, [selectedKey, compact, sel]);

  // Si el area se achica (se abre el teclado en el celular), seguir viendo lo ultimo
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (stickBottom.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [selectedKey]);

  // ─── Tiempo real ───
  useRealtimeEvent<{ message: ChatMessageDTO; handoff?: boolean }>('chat', ({ message, handoff: nextHandoff }) => {
    if (!message) return;
    if (message.conversationId === convIdRef.current && typeof nextHandoff === 'boolean') setHandoff(nextHandoff);
    if (message.conversationId === convIdRef.current) {
      stickBottom.current = true;
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        // Mi propio mensaje (de esta pestaña): reemplaza al que estaba "enviando"
        const pending = message.authorId === me ? prev.find((m) => m.id.startsWith('tmp-') && m.body === message.body && !!m.file === !!message.file && !retryFns.current.has(m.id)) : undefined;
        return sortMsgs([...prev.filter((m) => m !== pending), message]);
      });
      if (message.authorId !== me) {
        setTyping(null);
        if (document.visibilityState === 'visible') void fetch(`/api/chat/${message.conversationId}`, { method: 'POST' });
      }
    }
    scheduleReload();
  });

  useRealtimeEvent<{ conversationId: string; messageId: string; reactions: ChatMessageDTO['reactions'] }>('chat-react', (d) => {
    if (d?.conversationId !== convIdRef.current) return;
    setMessages((prev) => prev.map((m) => (m.id === d.messageId ? { ...m, reactions: d.reactions } : m)));
  });

  useRealtimeEvent<{ conversationId: string; userId?: string; at: string }>('chat-read', (d) => {
    if (d?.conversationId !== convIdRef.current || d.userId === me) return;
    setPeerReadAt(d.at);
    if (d.userId) setReaders((r) => ({ ...r, [d.userId!]: d.at }));
  });

  useRealtimeEvent<{ message: ChatMessageDTO }>('chat-update', (d) => {
    if (!d?.message) return;
    if (d.message.conversationId === convIdRef.current) setMessages((prev) => prev.map((m) => (m.id === d.message.id ? d.message : m)));
    scheduleReload();
  });

  useRealtimeEvent<{ conversationId: string; pins: ChatPinDTO[] }>('chat-pin', (d) => {
    if (d?.conversationId !== convIdRef.current) return;
    applyPins(d.pins);
  });

  /** Fijados nuevos: barra de arriba y marca en cada mensaje. */
  const applyPins = (next: ChatPinDTO[]) => {
    setPins(next);
    setPinIdx(0);
    const byId = new Map(next.map((x) => [x.id, x.pinnedAt]));
    setMessages((prev) => prev.map((m) => ((byId.get(m.id) ?? null) === m.pinnedAt ? m : { ...m, pinnedAt: byId.get(m.id) ?? null })));
  };

  // Recordatorios: lista (se recarga cuando llega uno nuevo o vence)
  const loadReminders = useCallback(async () => {
    const d = await fetch('/api/chat/reminders', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (d) setReminders(d.reminders);
  }, []);
  useEffect(() => {
    void loadReminders();
    // Desde el aviso de la campanita: /chat?recordatorios=1
    if (window.location.pathname === '/chat' && new URLSearchParams(window.location.search).has('recordatorios')) setRemindersOpen(true);
  }, [loadReminders]);
  useRealtimeEvent('chat-reminder', () => void loadReminders());

  // Cerrar el menu o las reacciones al tocar fuera o con Esc
  useEffect(() => {
    if (!actionsFor) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest('[data-chat-pop]')) setActionsFor(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setActionsFor(null);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [actionsFor]);

  // Respaldo: si un aviso en vivo se pierde (reconexion, celular en segundo plano,
  // red inestable), se pone al dia con lo ultimo de la conversacion abierta.
  const catchUp = useCallback(async () => {
    const id = convIdRef.current;
    if (!id || document.visibilityState !== 'visible') return;
    const d = await fetch(`/api/chat/${id}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (!d || id !== convIdRef.current) return;
    const fresh = d.messages as ChatMessageDTO[];
    const byId = new Set(fresh.map((m) => m.id));
    setMessages((prev) => {
      if (fresh.every((m) => prev.some((p) => p.id === m.id && p.reactions.length === m.reactions.length))) return prev;
      // Se quedan los anteriores ya cargados y los "enviando" que aun no llegan
      const kept = prev.filter((m) => !byId.has(m.id) && !(m.id.startsWith('tmp-') && fresh.some((f) => f.authorId === m.authorId && f.body === m.body)));
      stickBottom.current = true;
      return sortMsgs([...kept, ...fresh]);
    });
    setPeerReadAt(d.peerReadAt ?? null);
    if (d.pins) setPins(d.pins);
  }, []);

  useRealtimeEvent('ready', () => void catchUp());
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && void catchUp();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    // Soporte: revision ligera cada 20 s mientras la conversacion esta abierta
    const t = sel?.kind === 'SUPPORT' ? setInterval(() => void catchUp(), 20_000) : undefined;
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      clearInterval(t);
    };
  }, [catchUp, sel?.kind]);

  useRealtimeEvent<{ conversationId: string; userId: string; name: string }>('chat-typing', (d) => {
    if (!d || d.conversationId !== convIdRef.current || d.userId === me) return;
    setTyping(d.name);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => setTyping(null), 4000);
  });

  // ─── Acciones ───
  const startEdit = (m: ChatMessageDTO) => {
    const parts = splitRefs(m.body);
    setEditing({ id: m.id, tokens: parts.tokens });
    setReplyTo(null);
    setRefs([]);
    setText(parts.text);
    setActionsFor(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const cancelEdit = () => {
    setEditing(null);
    setText('');
  };
  const saveEdit = async () => {
    if (!editing || !convId) return;
    if (hasCardNumber(text)) return setCardWarn(true);
    const typed = text.trim();
    const extra = refs.map((r) => refToken(r.kind, r.id, r.label)).join(' ');
    const body = [typed, [editing.tokens, extra].filter(Boolean).join(' ')].filter(Boolean).join('\n');
    const before = messages.find((m) => m.id === editing.id);
    if (!before) return cancelEdit();
    if (!body && !before.file) return toast.error('Escribe un mensaje o elimínalo');
    if (body.length > CHAT_MAX_LENGTH) return toast.error(`Máximo ${CHAT_MAX_LENGTH} letras por mensaje`);
    const id = editing.id;
    setMessages((p) => p.map((m) => (m.id === id ? { ...m, body, editedAt: new Date().toISOString() } : m)));
    setEditing(null);
    setText('');
    setRefs([]);
    const res = await fetch(`/api/chat/${convId}/message`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId: id, body }) }).catch(() => null);
    const d = res ? await res.json().catch(() => null) : null;
    if (!res?.ok) {
      setMessages((p) => p.map((m) => (m.id === id ? before : m)));
      return toast.error(d?.error ?? 'No se pudo editar');
    }
    setMessages((p) => p.map((m) => (m.id === id ? d.message : m)));
  };
  const removeMessage = async (m: ChatMessageDTO) => {
    if (!convId) return;
    setActionsFor(null);
    setConfirmDelete(null);
    setMessages((p) => p.map((x) => (x.id === m.id ? { ...x, body: '', file: null, replyTo: null, mentions: [], reactions: [], deleted: true, pinnedAt: null } : x)));
    const res = await fetch(`/api/chat/${convId}/message?messageId=${encodeURIComponent(m.id)}`, { method: 'DELETE' }).catch(() => null);
    const d = res ? await res.json().catch(() => null) : null;
    if (!res?.ok) {
      setMessages((p) => p.map((x) => (x.id === m.id ? m : x)));
      return toast.error(d?.error ?? 'No se pudo eliminar');
    }
    scheduleReload();
  };
  const togglePin = async (messageId: string, pinned: boolean) => {
    if (!convId) return;
    setActionsFor(null);
    const res = await fetch(`/api/chat/${convId}/pin`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId, pinned }) }).catch(() => null);
    const d = res ? await res.json().catch(() => null) : null;
    if (!res?.ok) return toast.error(d?.error ?? 'No se pudo fijar');
    applyPins(d.pins);
    if (pinned) toast.success('Mensaje fijado arriba');
  };
  /** Avisos: 'normal' | 'all' (grupo: cada mensaje al celular) | 'muted'. */
  const setNotifyMode = async (mode: 'normal' | 'all' | 'muted') => {
    if (!convId) return;
    setNotifyMenu(false);
    const prev = { muted, pushAll };
    const next = { muted: mode === 'muted', pushAll: mode === 'all' };
    setMuted(next.muted);
    setPushAll(next.pushAll);
    const res = await fetch(`/api/chat/${convId}/mute`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }).catch(() => null);
    if (!res?.ok) {
      setMuted(prev.muted);
      setPushAll(prev.pushAll);
      return toast.error('No se pudo guardar');
    }
    setList((l) => l && { ...l, conversations: l.conversations.map((c) => (c.id === convId ? { ...c, muted: next.muted } : c)) });
    window.dispatchEvent(new Event('tf-chat-mute'));
    toast.success(
      mode === 'muted' ? 'Silenciada: solo te avisaremos si te mencionan' : mode === 'all' ? 'Te avisaremos al celular de cada mensaje' : 'Avisos normales activados'
    );
  };

  // Avisarle al servidor que conversacion estas viendo (asi no te llega push de ella)
  useEffect(() => {
    if (!convId) return;
    const ping = (on: boolean) =>
      fetch(`/api/chat/${convId}/viewing`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on }), keepalive: true }).catch(() => undefined);
    const onVisibility = () => void ping(document.visibilityState === 'visible');
    onVisibility();
    const t = setInterval(() => document.visibilityState === 'visible' && void ping(true), 25_000);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisibility);
      void ping(false);
    };
  }, [convId]);

  // Desde un aviso del celular: /chat?c=<conversacion>
  const openedFromUrl = useRef(false);
  useEffect(() => {
    if (!list || openedFromUrl.current) return;
    openedFromUrl.current = true;
    if (window.location.pathname !== '/chat') return;
    const id = new URLSearchParams(window.location.search).get('c');
    const c = id ? list.conversations.find((x) => x.id === id) : undefined;
    if (c) setSel(c.kind === 'DIRECT' ? { kind: 'DIRECT', userId: c.peer!.id } : { kind: c.kind as 'SUPPORT' | 'TEAM' });
  }, [list]);

  // Fecha para <input type="datetime-local"> (hora de este dispositivo)
  const localInput = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const quickDue = () => {
    const now = new Date();
    const inHour = new Date(now.getTime() + 60 * 60 * 1000);
    const today6 = new Date(now);
    today6.setHours(18, 0, 0, 0);
    const tomorrow9 = new Date(now);
    tomorrow9.setDate(now.getDate() + 1);
    tomorrow9.setHours(9, 0, 0, 0);
    const monday9 = new Date(now);
    monday9.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7));
    monday9.setHours(9, 0, 0, 0);
    return [
      { label: 'En 1 hora', at: inHour },
      ...(now.getHours() < 17 ? [{ label: 'Hoy 6 p.m.', at: today6 }] : []),
      { label: 'Mañana 9 a.m.', at: tomorrow9 },
      { label: 'Lunes 9 a.m.', at: monday9 },
    ];
  };
  const openReminder = (m: ChatMessageDTO | null) => {
    setActionsFor(null);
    setRefOpen(false);
    setReminderFor({ messageId: m?.id ?? null });
    setRemText(m ? chatPlainText(m.body).slice(0, REMINDER_MAX_LENGTH) : '');
    setRemAssignee(me);
    setRemDue(localInput(new Date(Date.now() + 60 * 60 * 1000)));
  };
  const saveReminder = async () => {
    if (!reminderFor || !convId) return;
    const due = new Date(remDue);
    if (!remText.trim()) return toast.error('Escribe qué hay que recordar');
    if (Number.isNaN(due.getTime()) || due.getTime() < Date.now() - 60_000) return toast.error('Elige una fecha de hoy en adelante');
    setRemSaving(true);
    const res = await fetch('/api/chat/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: convId, messageId: reminderFor.messageId, assigneeId: remAssignee || me, text: remText.trim(), dueAt: due.toISOString() }),
    }).catch(() => null);
    const d = res ? await res.json().catch(() => null) : null;
    setRemSaving(false);
    if (!res?.ok) return toast.error(d?.error ?? 'No se pudo guardar');
    setReminderFor(null);
    void loadReminders();
    const forName = remAssignee && remAssignee !== me ? nameById.get(remAssignee)?.split(' ')[0] : null;
    toast.success(forName ? `Listo: a ${forName} le llegará el aviso` : 'Listo: te avisaremos a esa hora');
  };
  const toggleReminderDone = async (r: ChatReminderDTO) => {
    setReminders((cur) => cur && cur.map((x) => (x.id === r.id ? { ...x, done: !r.done } : x)));
    const res = await fetch('/api/chat/reminders', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, done: !r.done }) }).catch(() => null);
    if (!res?.ok) {
      setReminders((cur) => cur && cur.map((x) => (x.id === r.id ? r : x)));
      return toast.error('No se pudo guardar');
    }
    // Los hechos se quitan de la lista al rato
    if (!r.done) setTimeout(() => setReminders((cur) => cur && cur.filter((x) => x.id !== r.id || !x.done)), 1500);
  };
  /** Abrir la conversacion de un recordatorio y llevar al mensaje. */
  const openReminderMessage = (r: ChatReminderDTO) => {
    const c = list?.conversations.find((x) => x.id === r.conversationId);
    if (!c) return toast.error('Esa conversación ya no está disponible');
    setSel(c.kind === 'DIRECT' ? { kind: 'DIRECT', userId: c.peer!.id } : { kind: c.kind as 'SUPPORT' | 'TEAM' });
    if (r.messageId) setPendingJump(r.messageId);
  };

  /** Soporte: tocar un tema manda ese texto tal cual (Pilo contesta). */
  const sendQuick = async (label: string) => {
    if (!sel) return;
    const tempId = `tmp-${Date.now()}`;
    stickBottom.current = true;
    setMessages((p) => [
      ...p,
      {
        id: tempId,
        conversationId: convId ?? '',
        authorId: me,
        authorName: 'Tú',
        fromSupport: false,
        body: label,
        path: pathname,
        createdAt: new Date().toISOString(),
        replyTo: null,
        mentions: [],
        file: null,
        reactions: [],
        editedAt: null,
        deleted: false,
        pinnedAt: null,
      },
    ]);
    const payload = { body: label, path: pathname };
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(convId ? { conversationId: convId, ...payload } : { target: sel, ...payload }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;
    if (!res?.ok) {
      setMessages((p) => p.filter((m) => m.id !== tempId));
      return toast.error(data?.error ?? 'No se pudo enviar. Revisa tu conexión.');
    }
    if (!convIdRef.current) {
      convIdRef.current = data.conversationId;
      setConvId(data.conversationId);
    }
    sendKeys.current.delete(tempId);
    // replayed: ya habia llegado antes de perder la señal; se quita el temporal y se recarga
    if (data.message) setMessages((p) => sortMsgs([...p.filter((m) => m.id !== tempId && m.id !== data.message.id), data.message]));
    else setMessages((p) => p.filter((m) => m.id !== tempId));
    scheduleReload();
  };

  // ─── Mensajes que no salieron (sin señal): se quedan con "!" para reintentar ───
  const [failed, setFailed] = useState<Record<string, true>>({});
  const retryFns = useRef(new Map<string, { retry: () => void; discard?: () => void }>());
  const markFailed = (tempId: string, retry: () => void, discard?: () => void) => {
    retryFns.current.set(tempId, { retry, discard });
    setFailed((f) => ({ ...f, [tempId]: true }));
  };
  const clearFailed = (tempId: string) => {
    setFailed((f) => {
      if (!f[tempId]) return f;
      const next = { ...f };
      delete next[tempId];
      return next;
    });
  };
  const retryMessage = (tempId: string) => {
    const fn = retryFns.current.get(tempId);
    retryFns.current.delete(tempId);
    clearFailed(tempId);
    fn?.retry();
  };
  const discardMessage = (tempId: string) => {
    const fn = retryFns.current.get(tempId);
    retryFns.current.delete(tempId);
    clearFailed(tempId);
    fn?.discard?.();
    setMessages((p) => p.filter((m) => m.id !== tempId));
  };

  type SendPayload = { body: string; path: string; replyToId?: string; mentions: string[]; file?: { key: string; name: string; type: string; size: number } };
  /** Manda al servidor. Sin conexion (o servidor caido) el mensaje queda para reintentar. */
  // Una llave por mensaje: sus reintentos no lo duplican aunque el primero si haya llegado
  const sendKeys = useRef(new Map<string, string>());
  const deliver = async (tempId: string, payload: SendPayload, target: ChatSelection, onReject?: (error: string) => void) => {
    const cid = convIdRef.current;
    let key = sendKeys.current.get(tempId);
    if (!key) {
      key = newIdempotencyKey();
      sendKeys.current.set(tempId, key);
    }
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [IDEMPOTENCY_HEADER]: key },
      body: JSON.stringify(cid ? { conversationId: cid, ...payload } : { target, ...payload }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;
    if (!res?.ok) {
      // 409: el mismo mensaje aun se esta guardando; se reintenta igual que sin señal
      const retryable = !res || res.status >= 500 || res.status === 429 || res.status === 409;
      if (retryable) {
        markFailed(tempId, () => void deliver(tempId, payload, target, onReject));
        return toast.error('No se envió. Toca el ⚠ para reintentar.');
      }
      setMessages((p) => p.filter((m) => m.id !== tempId));
      onReject?.(data?.error);
      return toast.error(data?.error ?? 'No se pudo enviar.');
    }
    if (!convIdRef.current) {
      convIdRef.current = data.conversationId;
      setConvId(data.conversationId);
    }
    setMessages((p) => sortMsgs([...p.filter((m) => m.id !== tempId && m.id !== data.message.id), data.message]));
    scheduleReload();
  };

  /**
   * caption: texto de la vista previa de adjuntos (no toca lo escrito en la caja normal).
   * extras=false: sin respuesta, referencias ni menciones (2.º archivo en adelante de un envio).
   */
  const send = async (file?: { key: string; name: string; type: string; size: number }, caption?: string, existingTemp?: string, extras = true) => {
    if (editing && !file) return saveEdit();
    const source = caption ?? text;
    // Tarjeta: primero se avisa; al confirmar se manda con solo los ultimos 4 digitos
    if (hasCardNumber(source)) {
      if (existingTemp) setMessages((p) => p.filter((m) => m.id !== existingTemp));
      if (caption !== undefined) return toast.error('Por seguridad no mandes números de tarjeta por chat');
      return setCardWarn(true);
    }
    const typed = source.trim();
    const useRefs = extras ? refs : [];
    const reply = extras ? replyTo : null;
    const tokens = useRefs.map((r) => refToken(r.kind, r.id, r.label)).join(' ');
    const body = [typed, tokens].filter(Boolean).join('\n');
    if ((!body && !file) || !sel) return;
    if (body.length > CHAT_MAX_LENGTH) return toast.error(`Máximo ${CHAT_MAX_LENGTH} letras por mensaje`);
    // Solo cuentan las menciones que siguen en el texto
    const mentions = extras ? mentioned.filter((p) => typed.includes(`@${p.name}`)).map((p) => p.id) : [];
    const tempId = existingTemp ?? `tmp-${Date.now()}`;
    stickBottom.current = true;
    if (existingTemp) setMessages((p) => p.map((m) => (m.id === existingTemp ? { ...m, body, replyTo: reply, mentions } : m)));
    else setMessages((p) => [
      ...p,
      {
        id: tempId,
        conversationId: convId ?? '',
        authorId: me,
        authorName: 'Tú',
        fromSupport: false,
        body,
        path: pathname,
        createdAt: new Date().toISOString(),
        replyTo: reply,
        mentions,
        file: file ? { name: file.name, type: file.type, size: file.size, url: '' } : null,
        reactions: [],
        editedAt: null,
        deleted: false,
        pinnedAt: null,
      },
    ]);
    const saved = { text, refs, replyTo, mentioned };
    if (caption === undefined) setText('');
    if (extras) {
      setRefs([]);
      setReplyTo(null);
      setMentioned([]);
    }
    const payload: SendPayload = { body, path: pathname, replyToId: reply?.id, mentions, ...(file && { file }) };
    // Si el servidor lo rechaza (no es falta de señal), lo escrito regresa a la caja
    await deliver(tempId, payload, sel, () => {
      if (caption === undefined) setText(saved.text);
      if (!extras) return;
      setRefs(saved.refs);
      setReplyTo(saved.replyTo);
      setMentioned(saved.mentioned);
    });
  };

  /**
   * Foto, documento o nota de voz: se sube directo a R2 (las fotos se comprimen).
   * Se ve en el chat al instante; sin señal queda con "⚠" para reintentar.
   * Regresa 'retry' si quedo pendiente (su vista previa local se sigue usando).
   */
  const attach = async (picked: File, caption?: string, localUrl?: string | null, opts: { extras?: boolean; reuseTemp?: string } = {}): Promise<'sent' | 'retry' | 'error'> => {
    if (!CHAT_FILE_TYPES[picked.type]) {
      toast.error('Solo imágenes, PDF, Word, Excel o audio');
      return 'error';
    }
    if (!sel) return 'error';
    const extras = opts.extras ?? true;
    setUploading(true);
    const tempId = opts.reuseTemp ?? `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    stickBottom.current = true;
    if (!opts.reuseTemp) {
      setMessages((p) => [
        ...p,
        {
          id: tempId,
          conversationId: convId ?? '',
          authorId: me,
          authorName: 'Tú',
          fromSupport: false,
          body: (caption ?? '').trim(),
          path: pathname,
          createdAt: new Date().toISOString(),
          replyTo: extras ? replyTo : null,
          mentions: [],
          file: { name: picked.name, type: picked.type, size: picked.size, url: localUrl ?? '' },
          reactions: [],
          editedAt: null,
          deleted: false,
          pinnedAt: null,
        },
      ]);
    }
    let outcome: 'sent' | 'retry' | 'error' = 'error';
    try {
      let blob: Blob = picked;
      let type = picked.type;
      if (isImageType(picked.type)) {
        const c = await compressImage(picked).catch(() => null);
        if (c) {
          blob = c.blob;
          type = c.contentType;
        }
      }
      // La foto ya comprimida cambia de formato: el nombre lleva la extension real
      const ext = type === 'image/webp' ? 'webp' : type === 'image/jpeg' ? 'jpg' : type === 'image/png' ? 'png' : null;
      const base = picked.name.replace(/\.[^.]+$/, '') || 'foto';
      const name = ext && isImageType(type) ? `${base}.${ext}` : picked.name || 'archivo';
      const prep = await fetch('/api/chat/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: name, contentType: type, size: blob.size }),
      }).catch(() => null);
      if (!prep || prep.status >= 500) {
        outcome = 'retry';
        return outcome;
      }
      const d = await prep.json().catch(() => null);
      if (!prep.ok) {
        toast.error(d?.error ?? 'No se pudo subir el archivo');
        return 'error';
      }
      const put = await fetch(d.uploadUrl, { method: 'PUT', headers: { 'Content-Type': type }, body: blob }).catch(() => null);
      if (!put?.ok) {
        outcome = 'retry';
        return outcome;
      }
      outcome = 'sent';
      await send({ key: d.key, name, type, size: blob.size }, caption ?? '', tempId, extras);
      return outcome;
    } finally {
      if (outcome === 'error') setMessages((p) => p.filter((m) => m.id !== tempId));
      if (outcome === 'retry') {
        toast.error('No se pudo subir. Toca el ⚠ para reintentar.');
        markFailed(
          tempId,
          () => void attach(picked, caption, localUrl, { extras: false, reuseTemp: tempId }),
          () => localUrl && URL.revokeObjectURL(localUrl)
        );
      }
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // Vista previa antes de enviar (como WhatsApp): fotos/archivos elegidos, pegados o
  // arrastrados se revisan primero y se les puede agregar un mensaje (opcional)
  const [staged, setStaged] = useState<{ file: File; preview: string | null }[]>([]);
  const [stagedIdx, setStagedIdx] = useState(0);
  const [caption, setCaption] = useState('');
  const captionRef = useRef<HTMLTextAreaElement>(null);
  const MAX_STAGED = 5;
  // Borrador por conversacion: al cambiar de chat se guarda lo escrito (y los adjuntos sin
  // enviar) y al volver se recupera. Vive en memoria: al cerrar o recargar se borra.
  const draftSrc = useRef({ text, caption, staged, refs, replyTo, mentioned, editing });
  draftSrc.current = { text, caption, staged, refs, replyTo, mentioned, editing };
  const [, setDraftTick] = useState(0);
  useEffect(() => {
    if (!selectedKey) return;
    sweepTextDrafts();
    const d = drafts.get(selectedKey);
    drafts.delete(selectedKey);
    setText(d?.text ?? loadTextDraft(me, `chat:${selectedKey}`) ?? '');
    setCaption(d?.caption ?? '');
    setStaged(d?.staged ?? []);
    setStagedIdx(0);
    if (d) {
      setRefs(d.refs);
      setReplyTo(d.replyTo);
      setMentioned(d.mentioned);
    }
    setDraftTick((t) => t + 1);
    return () => {
      const c = draftSrc.current;
      if (!c.editing) saveTextDraft(me, `chat:${selectedKey}`, c.text);
      const hasText = !c.editing && !!c.text.trim();
      if (hasText || c.staged.length || c.refs.length) {
        drafts.set(selectedKey, {
          text: c.editing ? '' : c.text,
          caption: c.caption,
          staged: c.staged,
          refs: c.refs,
          replyTo: c.replyTo,
          mentioned: c.mentioned,
        });
      }
    };
  }, [selectedKey]);

  // El texto tambien queda en este navegador: si recargas o se cierra, no se pierde
  useEffect(() => {
    if (!selectedKey || editing) return;
    const t = setTimeout(() => saveTextDraft(me, `chat:${selectedKey}`, text), 400);
    return () => clearTimeout(t);
  }, [text, selectedKey, editing, me]);

  // Mensajes con ⚠ (sin señal): se reenvian solos cuando vuelve la conexion
  const failedCount = Object.keys(failed).length;
  useEffect(() => {
    if (!failedCount) return;
    return onConnectionBack(() => {
      const ids = Array.from(retryFns.current.keys());
      ids.forEach((tid, i) => setTimeout(() => retryMessage(tid), i * 250));
      if (ids.length) toast.success(ids.length === 1 ? 'Conexión de vuelta: reenviando tu mensaje' : `Conexión de vuelta: reenviando ${ids.length} mensajes`);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failedCount]);

  const stage = (input: File[]) => {
    const files = input.map(friendlyName);
    const valid = files.filter((f) => f.size > 0 && CHAT_FILE_TYPES[f.type]);
    if (valid.length < files.length) toast.error('Solo imágenes, PDF, Word o Excel');
    if (!valid.length) return;
    const room = MAX_STAGED - staged.length;
    if (valid.length > room) toast.info(`Máximo ${MAX_STAGED} archivos por envío`);
    const added = valid.slice(0, Math.max(0, room)).map((file) => ({ file, preview: isImageType(file.type) ? URL.createObjectURL(file) : null }));
    if (!added.length) return;
    if (staged.length === 0) {
      // Lo que ya estaba escrito pasa a ser el mensaje del adjunto
      setCaption(editing ? '' : text);
      if (!editing) setText('');
      setStagedIdx(0);
    } else {
      setStagedIdx(staged.length);
    }
    setStaged([...staged, ...added]);
    if (fileRef.current) fileRef.current.value = '';
    setTimeout(() => captionRef.current?.focus(), 50);
  };

  const clearStaged = (restoreText: boolean) => {
    staged.forEach((s) => s.preview && URL.revokeObjectURL(s.preview));
    if (restoreText && caption && !text) setText(caption);
    setStaged([]);
    setCaption('');
    setStagedIdx(0);
  };

  const removeStaged = (i: number) => {
    const item = staged[i];
    if (item?.preview) URL.revokeObjectURL(item.preview);
    const next = staged.filter((_, k) => k !== i);
    if (!next.length) return clearStaged(true);
    setStaged(next);
    setStagedIdx((k) => Math.min(k, next.length - 1));
  };

  /** Se manda cada archivo; el mensaje va con el primero */
  const sendStaged = async () => {
    const items = staged;
    const text0 = caption;
    setStaged([]);
    setCaption('');
    setStagedIdx(0);
    const done: (string | null)[] = [];
    for (let i = 0; i < items.length; i++) {
      // La respuesta, referencias y menciones van solo con el primero
      const r = await attach(items[i].file, i === 0 ? text0 : '', items[i].preview, { extras: i === 0 });
      // Pendiente de reintento: su vista previa se libera al reintentar o descartar
      if (r !== 'retry') done.push(items[i].preview);
    }
    // La foto del servidor tarda un momento en cargar: se libera la local despues
    setTimeout(() => done.forEach((p) => p && URL.revokeObjectURL(p)), 30_000);
  };

  /** Varios archivos (pegados o arrastrados): primero la vista previa */
  const attachMany = async (files: File[]) => stage(files);

  // ─── Reenviar a otros chats del equipo ───
  const [forwardMsg, setForwardMsg] = useState<ChatMessageDTO | null>(null);
  const [fwdSel, setFwdSel] = useState<string[]>([]);
  const [fwdQ, setFwdQ] = useState('');
  const [fwdBusy, setFwdBusy] = useState(false);
  const toggleFwd = (key: string) => {
    if (fwdSel.includes(key)) return setFwdSel(fwdSel.filter((k) => k !== key));
    if (fwdSel.length >= CHAT_MAX_FORWARD) return toast.info(`Máximo ${CHAT_MAX_FORWARD} chats a la vez`);
    setFwdSel([...fwdSel, key]);
  };
  const doForward = async () => {
    if (!forwardMsg || fwdSel.length === 0 || fwdBusy) return;
    setFwdBusy(true);
    const targets = fwdSel.map((k) => (k === 'team' ? { kind: 'TEAM' as const } : { kind: 'DIRECT' as const, userId: k }));
    const res = await fetch('/api/chat/forward', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId: forwardMsg.id, targets }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;
    setFwdBusy(false);
    if (!res?.ok) return toast.error(data?.error ?? 'No se pudo reenviar. Revisa tu conexión.');
    toast.success(fwdSel.length > 1 ? `Reenviado a ${fwdSel.length} chats` : 'Mensaje reenviado');
    setForwardMsg(null);
    setFwdSel([]);
    scheduleReload();
  };

  // ─── Notas de voz (como WhatsApp): grabar, pausar/seguir, cancelar o enviar ───
  const MAX_VOICE_MS = 5 * 60_000;
  const REC_BARS = 56;
  type RecState = { start: number; pausedAt: number | null; pausedMs: number };
  const [rec, setRec] = useState<RecState | null>(null);
  const [recNow, setRecNow] = useState(0);
  const [recLevels, setRecLevels] = useState<{ id: number; v: number }[]>([]);
  const recRef = useRef<RecState | null>(null);
  recRef.current = rec;
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recCancel = useRef(false);
  const recTick = useRef(0);
  const recAudio = useRef<{ ctx: AudioContext; analyser: AnalyserNode; buf: Uint8Array } | null>(null);
  const recElapsed = (r: RecState, now = Date.now()) => (r.pausedAt ?? now) - r.start - r.pausedMs;

  const closeRecAudio = () => {
    void recAudio.current?.ctx.close().catch(() => undefined);
    recAudio.current = null;
  };
  const stopRec = (cancel: boolean) => {
    recCancel.current = cancel;
    const r = recorderRef.current;
    if (r && r.state !== 'inactive') r.stop();
  };
  const togglePause = () => {
    const r = recorderRef.current;
    if (!r || !rec) return;
    if (r.state === 'recording') {
      r.pause();
      setRec({ ...rec, pausedAt: Date.now() });
    } else if (r.state === 'paused') {
      r.resume();
      setRec({ ...rec, pausedAt: null, pausedMs: rec.pausedMs + (Date.now() - (rec.pausedAt ?? Date.now())) });
    }
    navigator.vibrate?.(10);
  };
  const startRec = async () => {
    if (rec || recorderRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return toast.error('Este navegador no permite grabar audio');
    // La onda en vivo: se prepara dentro del toque (el iPhone lo exige)
    const Ctx = audioCtor();
    const ctx = Ctx ? new Ctx() : null;
    let stream: MediaStream;
    try {
      // Voz clara: un canal, 48 kHz, sin eco, sin ruido de fondo y volumen parejo
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: 48_000, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch {
      void ctx?.close().catch(() => undefined);
      return toast.error('Permite el uso del micrófono para grabar notas de voz');
    }
    const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    let mr: MediaRecorder;
    try {
      // Opus se oye muy bien a 64 kbps; AAC (iPhone) necesita mas para sonar igual de claro
      mr = new MediaRecorder(stream, { ...(mime && { mimeType: mime }), audioBitsPerSecond: mime?.startsWith('audio/mp4') ? 128_000 : 64_000 });
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      void ctx?.close().catch(() => undefined);
      return toast.error('No se pudo iniciar la grabación');
    }
    if (ctx) {
      try {
        await ctx.resume();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.2;
        ctx.createMediaStreamSource(stream).connect(analyser);
        recAudio.current = { ctx, analyser, buf: new Uint8Array(new ArrayBuffer(analyser.fftSize)) };
      } catch {
        void ctx.close().catch(() => undefined);
      }
    }
    const chunks: Blob[] = [];
    recCancel.current = false;
    mr.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    mr.onstop = () => {
      const r = recRef.current;
      const ms = r ? recElapsed(r) : 0;
      stream.getTracks().forEach((t) => t.stop());
      closeRecAudio();
      recorderRef.current = null;
      setRec(null);
      setRecLevels([]);
      if (recCancel.current) return;
      if (ms < 800) return toast.info('Muy corta: graba un poco más');
      const type = (mr.mimeType || mime || 'audio/webm').split(';')[0];
      if (!CHAT_FILE_TYPES[type]) return toast.error('Formato de audio no compatible');
      const ext = type === 'audio/mp4' ? 'm4a' : type === 'audio/ogg' ? 'ogg' : 'webm';
      void (async () => {
        let blob = new Blob(chunks, { type });
        // Chrome no guarda la duracion en el WebM: se escribe aqui para poder adelantar/regresar
        if (type === 'audio/webm') {
          const fixed = fixWebmDuration(new Uint8Array(await blob.arrayBuffer()), ms / 1000);
          if (fixed) blob = new Blob([fixed], { type });
        }
        void attach(new File([blob], `${VOICE_NOTE_NAME}.${ext}`, { type }), '', null);
      })();
    };
    recorderRef.current = mr;
    mr.start(250);
    navigator.vibrate?.(15);
    const started = Date.now();
    setRec({ start: started, pausedAt: null, pausedMs: 0 });
    setRecNow(started);
    setRecLevels([]);
  };
  // Contador, onda en vivo y limite de 5 minutos
  useEffect(() => {
    if (!rec) return;
    const id = setInterval(() => {
      const now = Date.now();
      setRecNow(now);
      if (rec.pausedAt) return;
      const a = recAudio.current;
      if (a) {
        a.analyser.getByteTimeDomainData(a.buf);
        let sum = 0;
        for (let i = 0; i < a.buf.length; i++) {
          const x = (a.buf[i] - 128) / 128;
          sum += x * x;
        }
        const level = Math.min(1, Math.pow(Math.sqrt(sum / a.buf.length) * 4, 0.75));
        recTick.current += 1;
        const bar = { id: recTick.current, v: level };
        setRecLevels((prev) => [...prev.slice(-(REC_BARS - 1)), bar]);
      }
      if (recElapsed(rec, now) >= MAX_VOICE_MS) {
        toast.info('Máximo 5 minutos por nota de voz');
        stopRec(false);
      }
    }, 90);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec]);
  // Al cambiar de chat o salir, la grabacion se descarta
  useEffect(
    () => () => {
      recCancel.current = true;
      const r = recorderRef.current;
      if (r && r.state !== 'inactive') r.stop();
      else closeRecAudio();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedKey]
  );

  // Arrastrar archivos encima de la conversacion
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

  const react = async (messageId: string, emoji: string) => {
    if (!convId || messageId.startsWith('tmp-')) return;
    setActionsFor(null);
    // Al instante en pantalla; el servidor confirma
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        const has = m.reactions.find((r) => r.emoji === emoji);
        const mine = has?.userIds.includes(me);
        const reactions = has
          ? m.reactions
              .map((r) => (r.emoji === emoji ? { ...r, userIds: mine ? r.userIds.filter((u) => u !== me) : [...r.userIds, me] } : r))
              .filter((r) => r.userIds.length > 0)
          : [...m.reactions, { emoji, userIds: [me] }];
        return { ...m, reactions };
      })
    );
    const res = await fetch(`/api/chat/${convId}/react`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId, emoji }) }).catch(() => null);
    const d = res ? await res.json().catch(() => null) : null;
    if (res?.ok && d?.reactions) setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions: d.reactions } : m)));
  };

  // Buscar venta, cotizacion o cliente para compartir (mismo buscador que Ctrl+K: respeta permisos)
  useEffect(() => {
    if (!refOpen || refQuery.trim().length < 2) {
      setRefHits([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(refQuery.trim())}`)
        .then((r) => (r.ok ? r.json() : { hits: [] }))
        .then((d: { hits: { kind: string; id: string; title: string; subtitle: string }[] }) =>
          setRefHits(
            d.hits
              .filter((h) => ['sale', 'quote', 'client', 'supplier', 'lead'].includes(h.kind))
              .map((h) => ({ kind: h.kind as ChatRefKind, id: h.id, title: h.title, subtitle: h.subtitle }))
          )
        )
        .catch(() => setRefHits([]));
    }, 250);
    return () => clearTimeout(t);
  }, [refOpen, refQuery]);

  // Buscar mensajes en la conversacion abierta
  useEffect(() => {
    const q = searchQ.trim();
    if (!searchOpen || !convId || q.length < 2) {
      setSearchHits(null);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/chat/${convId}/search?q=${encodeURIComponent(q)}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : { hits: [] }))
        .then((d) => setSearchHits(d.hits ?? []))
        .catch(() => setSearchHits([]));
    }, 300);
    return () => clearTimeout(t);
  }, [searchOpen, searchQ, convId]);

  /** Lleva a un mensaje (carga los anteriores si hace falta) y lo resalta un momento. */
  const jumpTo = async (id: string) => {
    const conv = convIdRef.current;
    if (!conv) return;
    let loaded = messages;
    let more = hasMore;
    for (let guard = 0; !loaded.some((m) => m.id === id) && more && loaded.length > 0 && guard < 20; guard++) {
      const d = await fetch(`/api/chat/${conv}?before=${encodeURIComponent(loaded[0].createdAt)}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (!d || conv !== convIdRef.current) return;
      loaded = sortMsgs([...(d.messages as ChatMessageDTO[]), ...loaded]);
      more = d.hasMore;
    }
    if (!loaded.some((m) => m.id === id)) return toast.error('Ese mensaje ya no está disponible');
    stickBottom.current = false;
    if (loaded !== messages) {
      setMessages((prev) => sortMsgs([...loaded.filter((m) => !prev.some((p) => p.id === m.id)), ...prev]));
      setHasMore(more);
    }
    setTimeout(() => {
      document.getElementById(`msg-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFlashId(id);
      setTimeout(() => setFlashId((f) => (f === id ? null : f)), 2200);
    }, 60);
  };

  // Ir al mensaje de un recordatorio cuando su conversacion ya cargo
  useEffect(() => {
    if (!pendingJump || loadingThread || !convId || messages.length === 0) return;
    const id = pendingJump;
    setPendingJump(null);
    void jumpTo(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingJump, loadingThread, convId, messages.length]);

  /** Elegir una venta, cotizacion o cliente para mandar en el mensaje. */
  const pickRef = (h: { kind: ChatRefKind; id: string; title: string }) => {
    setRefs((p) => (p.some((x) => x.id === h.id) ? p : [...p, { kind: h.kind, id: h.id, label: h.title }].slice(0, 5)));
    if (refInline) {
      // Quita el "#texto" que se escribio para buscar
      const el = inputRef.current;
      const caret = el?.selectionStart ?? text.length;
      const before = text.slice(0, caret).replace(/(^|\s)#[^\s#]{0,30}$/u, '$1');
      setText(before + text.slice(caret));
    }
    setRefInline(false);
    setRefOpen(false);
    setRefQuery('');
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const onType = (v: string, caret?: number) => {
    setText(v);
    // "@nom" justo antes del cursor -> sugerencias de personas
    const before = v.slice(0, caret ?? v.length);
    const m = /(^|\s)@([\p{L}\p{N}]{0,20})$/u.exec(before);
    setMentionQuery(m && sel?.kind !== 'SUPPORT' ? m[2].toLowerCase() : null);
    const h = sel?.kind !== 'SUPPORT' ? /(^|\s)#([^\s#]{0,30})$/u.exec(before) : null;
    if (h) {
      setRefInline(true);
      setRefOpen(true);
      setRefQuery(h[2]);
    } else if (refInline) {
      setRefInline(false);
      setRefOpen(false);
      setRefQuery('');
    }
    if (convId && v && Date.now() - lastTypingSent.current > 3000) {
      lastTypingSent.current = Date.now();
      void fetch(`/api/chat/${convId}/typing`, { method: 'POST' }).catch(() => undefined);
    }
  };

  const loadOlder = async () => {
    if (!convId || !messages.length) return;
    setLoadingOlder(true);
    stickBottom.current = false;
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    try {
      const d = await fetch(`/api/chat/${convId}?before=${encodeURIComponent(messages[0].createdAt)}`).then((r) => (r.ok ? r.json() : null));
      if (!d) return;
      setMessages((p) => sortMsgs([...d.messages, ...p]));
      setHasMore(d.hasMore);
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - prevHeight;
      });
    } finally {
      setLoadingOlder(false);
    }
  };

  const shareScreen = async () => {
    setSharing(true);
    try {
      const res = await fetch('/api/settings/support-access', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hours: 24 }) });
      if (res.status === 403) return toast.error('Pídele a quien administra tu agencia que dé el permiso (Configuración › Soporte de NIIX)');
      if (!res.ok) return toast.error('No se pudo dar el permiso');
      toast.success('Listo: soporte puede ver tu cuenta por 24 horas, solo para mirar', { description: 'Verás su cursor en morado. Puedes quitarlo cuando quieras.' });
    } finally {
      setSharing(false);
    }
  };


  // ─── Vista: lista ───
  const existingDm = new Set(list?.conversations.filter((c) => c.kind === 'DIRECT').map((c) => c.peer?.id));
  const startable = (list?.people ?? []).filter((p) => !existingDm.has(p.id));
  const locked = lockedBy('chat');

  const renderItem = (c: ChatConversationDTO) => {
    const active = selectedKey === convKey(c);
    const target: ChatSelection = c.kind === 'DIRECT' ? { kind: 'DIRECT', userId: c.peer!.id } : { kind: c.kind as 'SUPPORT' | 'TEAM' };
    return (
      <button
        key={convKey(c)}
        type="button"
        onClick={() => setSel(target)}
        // Se adelanta al pasar el mouse / poner el dedo: al soltar ya esta cargada
        onPointerEnter={() => c.id && prefetchThread(c.id)}
        onTouchStart={() => c.id && prefetchThread(c.id)}
        className={cn('flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition active:scale-[0.99]', active ? 'bg-primary/10' : 'hover:bg-muted active:bg-muted')}
      >
        {c.kind === 'DIRECT' ? (
          <Avatar name={c.title} src={c.peer?.avatar} online={isOnline(c.peer!.id)} className="h-12 w-12 text-sm md:h-10 md:w-10 md:text-xs" />
        ) : (
          <ConvIcon kind={c.kind as 'SUPPORT' | 'TEAM'} className="h-12 w-12 md:h-10 md:w-10" />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className={cn('flex min-w-0 items-center gap-1 text-[15px] md:text-sm', c.unread ? 'font-bold' : 'font-semibold')}>
              <span className="truncate">{c.title}</span>
              {c.muted && <BellOff className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Silenciada" />}
            </span>
            {c.lastMessage && (
              <span className={cn('shrink-0 text-xs md:text-[10px]', c.unread && !c.muted ? 'font-semibold text-primary' : 'text-muted-foreground')}>
                {chatTime(c.lastMessage.createdAt)}
              </span>
            )}
          </span>
          <span className="mt-0.5 flex items-center justify-between gap-2">
            <span className={cn('truncate text-sm md:text-xs', c.unread ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
              {draftLabel(convKey(c), me) && convKey(c) !== selectedKey ? (
                <>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">Borrador: </span>
                  {draftLabel(convKey(c), me)}
                </>
              ) : c.lastMessage
                ? c.lastMessage.body
                : c.kind === 'SUPPORT'
                  ? '¿Dudas? Escríbenos aquí'
                  : 'Saluda a tu equipo 👋'}
            </span>
            {c.unread > 0 && (
              <span className={cn('flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold md:h-4 md:min-w-4 md:text-[10px]', c.muted ? 'bg-muted-foreground/40 text-white' : 'bg-primary text-primary-foreground')}>
                {c.unread > 99 ? '99+' : c.unread}
              </span>
            )}
          </span>
        </span>
      </button>
    );
  };

  const listView = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b px-3">
        <p className="text-xl font-bold tracking-tight md:text-base md:font-semibold">Chat</p>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setChatSoundEnabled(!soundOn);
              setSoundOn(!soundOn);
              toast.success(soundOn ? 'Sonidos del chat apagados' : 'Sonidos del chat activados');
            }}
            title={soundOn ? 'Apagar sonidos' : 'Activar sonidos'}
            aria-label={soundOn ? 'Apagar sonidos' : 'Activar sonidos'}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          {compact && (
            <Link href="/chat" onClick={onClose} title="Abrir en grande" className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
              <Maximize2 className="h-4 w-4" />
            </Link>
          )}
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Cerrar chat" className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
        {!list && !error && (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {error && <p className="p-4 text-center text-sm text-muted-foreground">{error}</p>}
        {reminders && reminders.length > 0 && (
          <div className="mb-1 overflow-hidden rounded-xl border bg-amber-50/60 dark:bg-amber-950/20">
            <button type="button" onClick={() => setRemindersOpen((o) => !o)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-semibold">
              <AlarmClock className="h-4 w-4 text-amber-600" />
              <span className="flex-1">Recordatorios</span>
              {reminders.some((r) => !r.done && r.assignee.id === me && new Date(r.dueAt).getTime() <= Date.now()) && (
                <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">Ya es hora</span>
              )}
              <span className="rounded-full bg-amber-500/20 px-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">{reminders.filter((r) => !r.done).length}</span>
              <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition', remindersOpen && 'rotate-180')} />
            </button>
            {remindersOpen && (
              <div className="max-h-72 space-y-0.5 overflow-y-auto border-t p-1">
                {reminders.map((r) => {
                  const late = !r.done && new Date(r.dueAt).getTime() <= Date.now();
                  const forMe = r.assignee.id === me;
                  return (
                    <div key={r.id} className={cn('flex items-start gap-2 rounded-lg px-2 py-1.5', r.done && 'opacity-50')}>
                      <button type="button" onClick={() => void toggleReminderDone(r)} aria-label={r.done ? 'Marcar pendiente' : 'Marcar como hecho'} className="mt-0.5 text-muted-foreground hover:text-emerald-600">
                        {r.done ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Circle className="h-4 w-4" />}
                      </button>
                      <span className="min-w-0 flex-1">
                        <span className={cn('line-clamp-2 text-sm', r.done && 'line-through')}>{r.text}</span>
                        <span className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                          <span className={cn(late && 'font-semibold text-red-600')}>
                            {chatTime(r.dueAt).includes(':') ? `Hoy ${hourOf(r.dueAt)}` : `${dayLabel(r.dueAt)} · ${hourOf(r.dueAt)}`}
                          </span>
                          <span>{forMe ? (r.createdById === me ? 'Para ti' : `De ${r.createdByName.split(' ')[0]}`) : `Para ${r.assignee.name.split(' ')[0]}`}</span>
                          {r.messageId && (
                            <button type="button" onClick={() => openReminderMessage(r)} className="font-medium text-primary hover:underline">
                              Ver mensaje
                            </button>
                          )}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {list?.conversations.map(renderItem)}

        {list && !list.teamEnabled && (
          <div className="mt-2 rounded-xl border border-dashed p-3 text-sm">
            <p className="flex items-center gap-1.5 font-semibold">
              <Lock className="h-3.5 w-3.5 text-amber-500" /> Chat del equipo
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Platica en tiempo real con tu equipo: grupo de toda la agencia y mensajes directos.</p>
            <Link href="/mejorar" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
              <Crown className="h-3.5 w-3.5" /> Disponible en el plan {locked || 'superior'}
            </Link>
          </div>
        )}

        {list?.teamEnabled && startable.length > 0 && (
          <>
            <p className="px-2.5 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Escribirle a</p>
            {startable.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSel({ kind: 'DIRECT', userId: p.id })}
                className={cn('flex w-full items-center gap-3 rounded-xl px-2.5 py-1.5 text-left text-sm transition', selectedKey === `dm:${p.id}` ? 'bg-primary/10' : 'hover:bg-muted')}
              >
                <Avatar name={p.name} src={p.avatar} online={isOnline(p.id)} className="h-8 w-8" />
                <span className="truncate">{p.name}</span>
              </button>
            ))}
          </>
        )}
      </div>
      {list?.teamEnabled && (
        // Solo aviso: los mensajes del equipo se guardan {retentionDays} dias (30 por defecto)
        <div className="flex items-center gap-1.5 border-t px-3 py-2.5 text-[11px] text-muted-foreground">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>Los mensajes del equipo se guardan {list.retentionDays} días y después se borran solos.</span>
        </div>
      )}
    </div>
  );

  // Nombres para menciones y reacciones
  const nameById = new Map<string, string>((list?.people ?? []).map((p) => [p.id, p.name]));
  const personById = new Map((list?.people ?? []).map((p) => [p.id, p]));
  if (me) nameById.set(me, (session?.user as { name?: string } | undefined)?.name ?? 'Tú');
  const mentionPool = sel?.kind === 'DIRECT' ? (list?.people ?? []).filter((p) => p.id === sel.userId) : list?.people ?? [];
  const mentionCandidates =
    mentionQuery === null ? [] : mentionPool.filter((p) => p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(mentionQuery)) || p.name.toLowerCase().includes(mentionQuery)).slice(0, 6);
  const pickMention = (p: Person) => {
    const el = inputRef.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@([\p{L}\p{N}]{0,20})$/u, `@${p.name} `);
    const next = before + text.slice(caret);
    setText(next);
    setMentioned((prev) => (prev.some((x) => x.id === p.id) ? prev : [...prev, p]));
    setMentionQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  };

  // ─── Vista: conversacion ───
  const peer = sel?.kind === 'DIRECT' ? list?.people.find((p) => p.id === sel.userId) ?? current?.peer ?? null : null;
  const title = sel?.kind === 'SUPPORT' ? 'Soporte NIIX' : sel?.kind === 'TEAM' ? 'Toda la agencia' : peer?.name ?? 'Chat';
  const open = supportOpenNow();

  const threadView = sel && (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        void attachMany(Array.from(e.dataTransfer.files));
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary bg-primary/10 text-primary backdrop-blur-sm">
          <Paperclip className="h-8 w-8" />
          <p className="text-sm font-semibold">Suelta para adjuntar</p>
          <p className="text-xs opacity-80">Fotos, PDF, Word o Excel</p>
        </div>
      )}
      {forwardMsg && list && (
        <div className="absolute inset-0 z-50 flex items-end justify-center bg-black/40 animate-in fade-in sm:items-center sm:p-4" onClick={() => !fwdBusy && setForwardMsg(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85%] w-full flex-col overflow-hidden rounded-t-2xl bg-background shadow-2xl animate-in slide-in-from-bottom-4 sm:max-w-sm sm:rounded-2xl"
          >
            <div className="flex items-center gap-2 border-b px-3 py-2.5">
              <Forward className="h-4 w-4 text-primary" />
              <p className="flex-1 text-sm font-semibold">Reenviar a…</p>
              <button type="button" onClick={() => setForwardMsg(null)} aria-label="Cerrar" className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="border-b px-3 py-2">
              <p className="line-clamp-2 rounded-lg border-l-[3px] border-primary bg-muted/60 px-2.5 py-1.5 text-xs text-muted-foreground">
                {forwardMsg.file && <span className="font-medium">{fileLabel(forwardMsg.file.name)} </span>}
                {chatPlainText(forwardMsg.body)}
              </p>
              <input
                value={fwdQ}
                onChange={(e) => setFwdQ(e.target.value)}
                placeholder="Buscar persona…"
                className="mt-2 h-9 w-full rounded-full border bg-muted/50 px-3 text-sm outline-none focus:border-primary/40 focus:bg-background"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto py-1">
              {[
                ...(list.teamEnabled && !fwdQ.trim() ? [{ key: 'team', name: 'Toda la agencia', avatar: null as string | null, team: true }] : []),
                ...list.people
                  .filter((p) => p.id !== me && p.name.toLowerCase().includes(fwdQ.trim().toLowerCase()))
                  .map((p) => ({ key: p.id, name: p.name, avatar: p.avatar, team: false })),
              ].map((o) => {
                const on = fwdSel.includes(o.key);
                return (
                  <button
                    key={o.key}
                    type="button"
                    onClick={() => toggleFwd(o.key)}
                    className={cn('flex w-full items-center gap-3 px-3 py-2 text-left transition hover:bg-muted', on && 'bg-primary/5')}
                  >
                    {o.team ? <ConvIcon kind="TEAM" className="h-10 w-10" /> : <Avatar name={o.name} src={o.avatar} className="h-10 w-10 text-xs" />}
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{o.name}</span>
                    <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border-2', on ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40')}>
                      {on && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {fwdSel.length === 0 ? 'Elige hasta 5 chats' : `${fwdSel.length} seleccionado${fwdSel.length > 1 ? 's' : ''}`}
              </p>
              <button
                type="button"
                onClick={() => void doForward()}
                disabled={fwdSel.length === 0 || fwdBusy}
                className="flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-md shadow-primary/30 transition active:scale-95 disabled:opacity-40 disabled:shadow-none"
              >
                {fwdBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Enviar
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Vista previa del adjunto antes de enviarlo (como WhatsApp) */}
      {staged.length > 0 && (
        <div className="absolute inset-0 z-40 flex flex-col bg-background animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="flex h-14 shrink-0 items-center gap-2 border-b px-3">
            <button
              type="button"
              onClick={() => clearStaged(true)}
              aria-label="Cancelar"
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-muted"
            >
              <X className="h-5 w-5" />
            </button>
            <p className="min-w-0 flex-1 truncate text-sm font-semibold">{staged[stagedIdx]?.file.name}</p>
            <span className="shrink-0 text-xs text-muted-foreground">{fileSize(staged[stagedIdx]?.file.size ?? 0)}</span>
          </div>
          <div className="tf-chat-wallpaper flex min-h-0 flex-1 items-center justify-center p-4">
            {staged[stagedIdx]?.preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={staged[stagedIdx].preview ?? undefined}
                alt={staged[stagedIdx].file.name}
                className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
              />
            ) : (
              <div className="flex w-full max-w-xs flex-col items-center gap-3 rounded-2xl border bg-card p-6 text-center shadow-xl">
                <FileText className="h-14 w-14 text-primary" />
                <p className="w-full truncate text-sm font-semibold">{staged[stagedIdx]?.file.name}</p>
                <p className="text-xs text-muted-foreground">
                  {CHAT_FILE_TYPES[staged[stagedIdx]?.file.type ?? ''] ?? 'Archivo'} · {fileSize(staged[stagedIdx]?.file.size ?? 0)}
                </p>
              </div>
            )}
          </div>
          <div className="shrink-0 space-y-2 border-t bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center gap-2.5 overflow-x-auto px-1 pb-1 pt-2.5">
              {staged.map((s, i) => (
                <div key={s.preview ?? `${s.file.name}-${i}`} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setStagedIdx(i)}
                    className={cn(
                      'flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg border-2 bg-muted',
                      i === stagedIdx ? 'border-primary' : 'border-transparent opacity-70',
                    )}
                    aria-label={`Ver ${s.file.name}`}
                  >
                    {s.preview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.preview} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <FileText className="h-6 w-6 text-muted-foreground" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeStaged(i)}
                    aria-label={`Quitar ${s.file.name}`}
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-background shadow"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              {staged.length < MAX_STAGED && (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  aria-label="Agregar otro archivo"
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border-2 border-dashed text-muted-foreground hover:bg-muted"
                >
                  <ImagePlus className="h-5 w-5" />
                </button>
              )}
            </div>
            <div className="flex items-end gap-2">
              <textarea
                ref={captionRef}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                onPaste={(e) => {
                  const files = Array.from(e.clipboardData?.files ?? []);
                  if (!files.length) return;
                  e.preventDefault();
                  stage(files);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    clearStaged(true);
                  } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void sendStaged();
                  }
                }}
                rows={1}
                maxLength={CHAT_MAX_LENGTH}
                placeholder="Añade un mensaje (opcional)"
                className="max-h-32 min-h-[44px] flex-1 resize-none rounded-3xl border bg-card px-4 py-2.5 text-[15px] outline-none focus:ring-2 focus:ring-primary/30"
              />
              <button
                type="button"
                onClick={() => void sendStaged()}
                disabled={uploading}
                aria-label="Enviar"
                className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 transition active:scale-95 disabled:opacity-60"
              >
                <Send className="h-5 w-5 -translate-x-px translate-y-px" />
                {staged.length > 1 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-white">
                    {staged.length}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {viewer && <ImageViewer src={viewer.url} name={viewer.name} onClose={() => setViewer(null)} />}
      {/* Misma altura que el encabezado de la lista: las lineas quedan alineadas */}
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b px-3">
        {/* Volver a la lista: en la burbuja siempre; en la pagina, solo en celular */}
        {(
          <button type="button" onClick={() => setSel(null)} aria-label="Volver" className={cn('-ml-1.5 rounded-full p-2 hover:bg-muted active:bg-muted', !compact && 'md:hidden')}>
            <ArrowLeft className="h-5 w-5 md:h-4 md:w-4" />
          </button>
        )}
        {sel.kind === 'DIRECT' ? (
          <Avatar name={title} src={peer?.avatar} online={isOnline(sel.userId)} className="h-10 w-10 md:h-9 md:w-9" />
        ) : (
          <ConvIcon kind={sel.kind} className="h-10 w-10 md:h-9 md:w-9" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold leading-tight md:text-sm">{title}</p>
          <p className="truncate text-xs text-muted-foreground md:text-[11px]">
            {sel.kind === 'SUPPORT'
              ? !handoff
                ? '🤖 Pilo te responde al instante'
                : open
                  ? '🟢 Con un asesor: te respondemos pronto'
                  : '🌙 Fuera de horario: te contestamos al abrir'
              : sel.kind === 'TEAM'
                ? `${(list?.people.length ?? 0) + 1} personas`
                : isOnline(sel.userId)
                  ? 'En línea'
                  : lastSeenOf(sel.userId)
                    ? lastSeenLabel(lastSeenOf(sel.userId)!)
                  : 'Desconectado'}
          </p>
        </div>
        {convId && sel.kind !== 'SUPPORT' && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifyMenu((o) => !o)}
              aria-label="Avisos de esta conversación"
              title="Avisos de esta conversación"
              className={cn('rounded-lg p-1.5 hover:bg-muted', muted ? 'text-amber-600' : pushAll ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}
            >
              {muted ? <BellOff className="h-4 w-4" /> : pushAll ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
            </button>
            {notifyMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setNotifyMenu(false)} />
                <div className="absolute right-0 top-full z-50 mt-1 w-64 overflow-hidden rounded-xl border bg-popover p-1 text-sm shadow-xl animate-in fade-in zoom-in-95">
                  {(
                    [
                      {
                        mode: 'normal',
                        icon: Bell,
                        label: 'Normal',
                        hint: sel.kind === 'TEAM' ? 'Al celular solo si te mencionan' : 'Cada mensaje te llega al celular',
                        on: !muted && !pushAll,
                      },
                      ...(sel.kind === 'TEAM'
                        ? [{ mode: 'all', icon: BellRing, label: 'Todos los mensajes', hint: 'Cada mensaje del grupo te llega al celular', on: pushAll && !muted }]
                        : []),
                      { mode: 'muted', icon: BellOff, label: 'Silenciar', hint: 'Sin sonido ni avisos (salvo @menciones)', on: muted },
                    ] as const
                  ).map((o) => (
                    <button
                      key={o.mode}
                      type="button"
                      onClick={() => void setNotifyMode(o.mode as 'normal' | 'all' | 'muted')}
                      className={cn('flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-muted', o.on && 'bg-primary/10')}
                    >
                      <o.icon className={cn('mt-0.5 h-4 w-4 shrink-0', o.on ? 'text-primary' : 'text-muted-foreground')} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{o.label}</span>
                        <span className="block text-[11px] text-muted-foreground">{o.hint}</span>
                      </span>
                      {o.on && <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {convId && (
          <button
            type="button"
            onClick={() => {
              setSearchOpen((o) => !o);
              setSearchQ('');
              setSearchHits(null);
            }}
            aria-label="Buscar en la conversación"
            title="Buscar mensajes"
            className={cn('rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground', searchOpen && 'bg-muted text-foreground')}
          >
            <Search className="h-4 w-4" />
          </button>
        )}
        {sel.kind === 'SUPPORT' && (
          <button
            type="button"
            onClick={shareScreen}
            disabled={sharing}
            title="Dejar que soporte vea tu pantalla (solo mirar, 24 horas)"
            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold hover:bg-muted"
          >
            {sharing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MonitorUp className="h-3.5 w-3.5 text-violet-500" />}
            <span className="hidden sm:inline">Ver mi pantalla</span>
          </button>
        )}
        {compact && onClose && (
          <button type="button" onClick={onClose} aria-label="Cerrar chat" className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Mensajes fijados: tocar lleva al mensaje; con varios, va pasando de uno en uno */}
      {pins.length > 0 &&
        (() => {
          const idx = pinIdx % pins.length;
          const p = pins[idx];
          return (
            <div className="flex items-center gap-2 border-b bg-card px-3 py-1.5">
              <button
                type="button"
                onClick={() => {
                  void jumpTo(p.id);
                  setPinIdx((n) => n + 1);
                }}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                {pins.length > 1 && (
                  <span className="flex flex-col gap-0.5">
                    {pins.map((x, n) => (
                      <span key={x.id} className={cn('h-2 w-0.5 rounded-full', n === idx ? 'bg-primary' : 'bg-muted-foreground/30')} />
                    ))}
                  </span>
                )}
                <Pin className="h-3.5 w-3.5 shrink-0 rotate-45 text-primary" />
                <span className="min-w-0 flex-1 text-xs">
                  <span className="block font-semibold text-primary">Fijado{pins.length > 1 ? ` ${idx + 1} de ${pins.length}` : ''}</span>
                  <span className="block truncate text-muted-foreground">
                    {p.authorName.split(' ')[0]}: {p.text}
                  </span>
                </span>
              </button>
              <button type="button" onClick={() => void togglePin(p.id, false)} title="Desfijar" aria-label="Desfijar" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                <PinOff className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })()}

      {/* Buscar mensajes */}
      {searchOpen && (
        <div className="relative border-b bg-card px-3 py-2">
          <div className="flex items-center gap-2 rounded-lg bg-muted px-2">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input
              autoFocus
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setSearchOpen(false)}
              placeholder="Buscar en esta conversación…"
              className="h-9 flex-1 bg-transparent text-base outline-none sm:text-sm"
            />
            <button type="button" onClick={() => setSearchOpen(false)} aria-label="Cerrar búsqueda" className="rounded p-0.5 hover:bg-background">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {searchHits && (
            <div className="absolute inset-x-3 top-full z-40 mt-1 max-h-72 overflow-y-auto rounded-xl border bg-popover p-1 shadow-xl">
              {searchHits.length === 0 ? (
                <p className="px-3 py-3 text-center text-xs text-muted-foreground">Sin mensajes con “{searchQ.trim()}”</p>
              ) : (
                searchHits.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => {
                      setSearchHits(null);
                      void jumpTo(h.id);
                    }}
                    className="flex w-full flex-col rounded-lg px-2.5 py-2 text-left hover:bg-muted"
                  >
                    <span className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={cn('truncate font-semibold', h.fromSupport ? 'text-violet-600 dark:text-violet-400' : h.authorId === me ? 'text-primary' : toneOf(h.authorId ?? h.authorName).text)}>
                        {h.authorId === me && !h.fromSupport ? 'Tú' : h.authorName}
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {dayOf(h.createdAt) === dayOf(new Date().toISOString()) ? hourOf(h.createdAt) : `${dayLabel(h.createdAt)} · ${hourOf(h.createdAt)}`}
                      </span>
                    </span>
                    <span className="line-clamp-2 text-sm">{h.text}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          stickBottom.current = fromBottom < 80;
          setShowJump(fromBottom > 320);
          // El ultimo separador de dia que ya paso por arriba = el dia que se ve
          // Solo aparece cuando su separador ya salio por arriba: nunca se encima con el
          let day: string | null = null;
          const top = el.getBoundingClientRect().top;
          for (const d of el.querySelectorAll<HTMLElement>('[data-day]')) {
            const rect = d.getBoundingClientRect();
            if (rect.top - top <= 8) day = rect.bottom - top < 0 ? d.dataset.day ?? null : null;
            else break;
          }
          setFloatDay(day);
          clearTimeout(floatTimer.current);
          floatTimer.current = setTimeout(() => setFloatDay(null), 1200);
          if (fromBottom < 80) setUnseen(0);
          // Como WhatsApp: al subir hasta arriba se cargan los anteriores
          if (el.scrollTop < 150 && hasMore && !loadingOlder && !loadingThread) void loadOlder();
        }}
        onLoadCapture={() => {
          // Una foto termino de cargar: si estabas al final, sigues al final
          const el = scrollRef.current;
          if (el && stickBottom.current) el.scrollTop = el.scrollHeight;
        }}
        className="tf-chat-wallpaper relative min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3"
      >
        {/* Fecha flotante: un solo elemento pegado arriba (alto 0: no mueve nada) */}
        <div className="pointer-events-none sticky top-0 z-10 flex h-0 items-start justify-center overflow-visible">
          <span
            className={cn(
              // Mismo estilo que los separadores del dia
              'tf-day-chip mt-2 shrink-0 whitespace-nowrap transition-opacity duration-300',
              floatDay ? 'opacity-100' : 'opacity-0'
            )}
          >
            {floatLabel.current}
          </span>
        </div>
        {hasMore && (
          <div className="flex justify-center pb-2">
            <button type="button" onClick={() => void loadOlder()} disabled={loadingOlder} className="rounded-full border bg-card px-3 py-1 text-xs font-medium hover:bg-muted">
              {loadingOlder ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Ver mensajes anteriores'}
            </button>
          </div>
        )}
        {loadingThread && (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}

        {!loadingThread && messages.length === 0 && (
          <div className="mx-auto max-w-xs space-y-2 py-6 text-center text-sm">
            {sel.kind === 'SUPPORT' ? (
              <>
                <ConvIcon kind="SUPPORT" className="mx-auto h-12 w-12" />
                <p className="font-semibold">¿En qué te ayudamos?</p>
                <p className="text-xs text-muted-foreground">Escríbenos tu duda y te respondemos aquí mismo. {SUPPORT_HOURS_LABEL}.</p>
                <p className="text-[11px] text-muted-foreground">Esta conversación se borra sola a los {SUPPORT_RETENTION_DAYS} días sin mensajes.</p>
              </>
            ) : sel.kind === 'TEAM' ? (
              <>
                <ConvIcon kind="TEAM" className="mx-auto h-12 w-12" />
                <p className="font-semibold">Toda la agencia</p>
                <p className="text-xs text-muted-foreground">Lo que escribas aquí lo ve todo tu equipo. Saluda 👋</p>
              </>
            ) : (
              <>
                <Avatar name={title} src={peer?.avatar} className="mx-auto h-12 w-12" />
                <p className="font-semibold">Escríbele a {title.split(' ')[0]}</p>
                <p className="text-xs text-muted-foreground">Solo ustedes dos ven esta conversación.</p>
              </>
            )}
          </div>
        )}

        {messages.map((m, i) => {
          const mine = m.authorId === me && !m.fromSupport;
          const prev = messages[i - 1];
          const newDay = !prev || dayOf(prev.createdAt) !== dayOf(m.createdAt);
          const firstOfRun = newDay || prev?.authorName !== m.authorName || prev?.fromSupport !== m.fromSupport;
          // Grupo: foto y color por persona (los mensajes propios y de soporte no llevan)
          const inGroup = sel.kind === 'TEAM' && !mine && !m.fromSupport;
          const showName = !mine && (sel.kind !== 'DIRECT' || m.fromSupport) && firstOfRun;
          const pending = m.id.startsWith('tmp-');
          // Entra con animacion: el mio al enviarlo (temporal) y los que llegan de otros.
          // El mio confirmado no se vuelve a animar (solo cambia de id temporal a real)
          const animateIn = pending || (!mine && !initialIds.current.has(m.id) && i >= messages.length - 3);
          // Grupo: quienes ya lo vieron (las demas personas de la agencia)
          const seenBy = sel.kind === 'TEAM' ? (list?.people ?? []).filter((p) => (readers[p.id] ?? '') >= m.createdAt) : [];
          const groupSize = sel.kind === 'TEAM' ? (list?.people.length ?? 0) : 0;
          const seen = sel.kind === 'TEAM' ? groupSize > 0 && seenBy.length >= groupSize : !!peerReadAt && peerReadAt >= m.createdAt;
          const dark = mine || m.fromSupport;
          const tone = dark ? 'text-white/70' : 'text-muted-foreground';
          const canReact = !pending && !m.deleted && sel.kind !== 'SUPPORT';
          const canChange = mine && !pending && !m.deleted && canChangeMessage(m.createdAt);
          const open = actionsFor?.id === m.id ? actionsFor.mode : null;
          const author = m.authorId ? personById.get(m.authorId) : undefined;
          // Cerca del final, los menus abren hacia arriba para no salirse
          const total = m.reactions.reduce((n, r) => n + r.userIds.length, 0);
          const startReply = () => {
            setReplyTo({ id: m.id, authorName: mine ? 'Tú' : m.authorName, body: chatPlainText(m.body).slice(0, 120) || fileLabel(m.file?.name) });
            setActionsFor(null);
            inputRef.current?.focus();
          };
          const copy = () => {
            setActionsFor(null);
            void navigator.clipboard?.writeText(chatPlainText(m.body)).then(() => toast.success('Mensaje copiado'));
          };
          return (
            <Fragment key={m.id}>
              {newDay && (
                <div data-day={dayLabel(m.createdAt)} className="flex justify-center py-2">
                  <span className="tf-day-chip">{dayLabel(m.createdAt)}</span>
                </div>
              )}
              <div
                onTouchStart={(e) => {
                  if (pending || m.deleted) return;
                  const t = e.touches[0];
                  swipe.current = { x: t.clientX, y: t.clientY, el: e.currentTarget, dx: 0, lock: null, fired: false };
                }}
                onTouchMove={(e) => {
                  const g = swipe.current;
                  if (!g) return;
                  const t = e.touches[0];
                  const dx = t.clientX - g.x;
                  const dy = t.clientY - g.y;
                  if (!g.lock && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) g.lock = dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.4 ? 'h' : 'v';
                  if (g.lock !== 'h') return;
                  g.dx = Math.min(72, Math.max(0, dx * 0.8));
                  g.el.style.transition = 'none';
                  g.el.style.transform = `translateX(${g.dx}px)`;
                  if (g.dx >= 56 && !g.fired) {
                    g.fired = true;
                    navigator.vibrate?.(10);
                  }
                }}
                onTouchEnd={() => {
                  const g = swipe.current;
                  swipe.current = null;
                  if (!g) return;
                  g.el.style.transition = 'transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)';
                  g.el.style.transform = '';
                  // Despues del rebote vuelve su transicion normal (resaltado al saltar a un mensaje)
                  const row = g.el;
                  setTimeout(() => (row.style.transition = ''), 320);
                  if (g.lock === 'h' && g.dx >= 56) startReply();
                }}
                onTouchCancel={() => {
                  const g = swipe.current;
                  swipe.current = null;
                  if (g) g.el.style.transform = '';
                }}
                id={`msg-${m.id}`}
                className={cn(
                  'group flex items-start gap-1.5 rounded-xl transition-[background-color,box-shadow] duration-700',
                  animateIn && 'tf-msg-in',
                  // Resaltado al saltar a un mensaje: el borde amarillo crece parejo por los 4 lados (sin mover nada)
                  flashId === m.id && 'bg-amber-300/30 shadow-[0_0_0_6px_rgba(252,211,77,0.3)]', mine ? 'justify-end' : 'justify-start', firstOfRun && !newDay && i > 0 && 'pt-1.5', m.reactions.length > 0 && 'pb-3')}
              >
                {inGroup &&
                  (firstOfRun ? (
                    <Avatar name={m.authorName} src={author?.avatar} seed={m.authorId ?? m.authorName} className="h-7 w-7 text-[10px]" />
                  ) : (
                    <span className="w-7 shrink-0" />
                  ))}
                <div className="relative min-w-0 max-w-[85%] sm:max-w-[75%]">
                  <div
                    onClick={() => {
                      // En celular (sin mouse) tocar el mensaje abre el menu
                      if (!pending && !m.deleted && window.matchMedia('(hover: none)').matches) setActionsFor(open ? null : { id: m.id, mode: 'menu' });
                    }}
                    className={cn(
                      'relative min-w-0 whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-[15px] leading-snug sm:py-1.5 sm:text-sm',
                      mine ? 'tf-bubble-mine text-white' : m.fromSupport ? 'tf-bubble-support text-white' : 'tf-bubble-other',
                      firstOfRun && (mine ? 'rounded-tr-sm' : 'rounded-tl-sm'),
                      pending && 'opacity-70'
                    )}
                  >
                    {showName && (
                      <span className={cn('block text-xs font-semibold', m.fromSupport ? 'text-white/90' : toneOf(m.authorId ?? m.authorName).text)}>{m.authorName}</span>
                    )}
                    {m.path === CHAT_FORWARDED_PATH && !m.deleted && (
                      <span className={cn('mb-0.5 flex items-center gap-1 text-[11px] italic', tone)}>
                        <Forward className="h-3 w-3" /> Reenviado
                      </span>
                    )}
                    {m.deleted && <span className="italic opacity-75">🚫 {mine ? 'Eliminaste este mensaje' : 'Se eliminó este mensaje'}</span>}
                    {m.replyTo && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void jumpTo(m.replyTo!.id);
                        }}
                        className={cn('mb-1.5 block w-full rounded-lg border-l-[3px] px-2.5 py-1.5 text-left text-xs transition hover:brightness-110', dark ? 'border-sky-300 bg-black/20' : 'border-primary bg-primary/[0.07]')}
                      >
                        <span className={cn('block font-semibold', dark ? 'text-sky-200' : 'text-primary')}>{m.replyTo.authorName}</span>
                        <span className="line-clamp-2 opacity-90">{m.replyTo.body}</span>
                      </button>
                    )}
                    {m.file && <FileBlock file={m.file} pending={pending} light={dark} onOpenImage={setViewer} />}
                    <MessageBody body={m.body} mentionNames={m.mentions.map((id) => nameById.get(id)).filter((n): n is string => !!n)} onDark={dark} rich={m.fromSupport} />
                    {failed[m.id] && (
                      <span className="mt-1 flex items-center gap-2 rounded-lg bg-red-600/90 px-2 py-1 text-xs font-medium text-white">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" /> No se envió
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            retryMessage(m.id);
                          }}
                          className="ml-auto rounded-md bg-white/20 px-2 py-0.5 font-semibold hover:bg-white/30"
                        >
                          Reintentar
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            discardMessage(m.id);
                          }}
                          aria-label="Descartar mensaje"
                          className="rounded-md p-0.5 hover:bg-white/20"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    )}
                    {sel.kind === 'SUPPORT' && isAccessRequest(m) && (
                      <AccessGrant onGranted={() => void sendQuick('✅ Listo, les di permiso de ver mi cuenta (solo lectura) por 1 hora.')} />
                    )}
                    <span className={cn('ml-2 inline-flex translate-y-0.5 items-center gap-0.5 text-[11px] sm:text-[10px]', tone)}>
                      {m.pinnedAt && <Pin className="h-2.5 w-2.5 rotate-45" aria-label="Fijado" />}
                      {m.editedAt && !m.deleted && <span className="italic">Editado</span>}
                      {hourOf(m.createdAt)}
                      {/* Palomitas tipo WhatsApp: reloj enviando, gris enviado, azul visto */}
                      {/* Grupo: ✓ nadie lo ha visto, ✓✓ gris algunos, ✓✓ azul todos */}
                      {mine &&
                        (failed[m.id] ? (
                          <AlertCircle className="h-3.5 w-3.5 text-red-200" aria-label="No enviado" />
                        ) : pending ? (
                          <Clock className="h-3 w-3" aria-label="Enviando" />
                        ) : seen ? (
                          <CheckCheck className="h-3.5 w-3.5 text-sky-300" aria-label="Visto" />
                        ) : seenBy.length > 0 ? (
                          <CheckCheck className="h-3.5 w-3.5" aria-label={`Visto por ${seenBy.length}`} />
                        ) : (
                          <Check className="h-3.5 w-3.5" aria-label="Enviado" />
                        ))}
                    </span>
                    {/* Flechita de opciones: flota sobre la esquina, no mueve el mensaje */}
                    {!pending && !m.deleted && (
                      <button
                        type="button"
                        data-chat-pop
                        aria-label="Opciones del mensaje"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActionsFor(open === 'menu' ? null : { id: m.id, mode: 'menu' });
                        }}
                        className={cn(
                          'absolute right-1 top-1 hidden rounded-full p-0.5 shadow-sm sm:block',
                          mine ? 'bg-[#1d4ed8] text-white/90' : m.fromSupport ? 'bg-violet-600 text-white/80' : 'bg-card text-muted-foreground',
                          open === 'menu' ? 'opacity-100' : 'opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100'
                        )}
                      >
                        <ChevronDown className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {/* Carita para reaccionar: a un lado del mensaje, solo al pasar el mouse */}
                  {canReact && (
                    <button
                      type="button"
                      data-chat-pop
                      aria-label="Reaccionar"
                      onClick={() => setActionsFor(open === 'react' ? null : { id: m.id, mode: 'react' })}
                      className={cn(
                        'absolute top-1/2 hidden -translate-y-1/2 rounded-full bg-card p-1 text-muted-foreground shadow-sm ring-1 ring-border hover:text-foreground sm:block',
                        mine ? 'right-full mr-1.5' : 'left-full ml-1.5',
                        open === 'react' ? 'opacity-100' : 'opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100'
                      )}
                    >
                      <SmilePlus className="h-4 w-4" />
                    </button>
                  )}

                  {/* Barra de reacciones */}
                  {open === 'react' && (
                    <div
                      data-chat-pop
                      className={cn(
                        'absolute z-30 flex items-center gap-0.5 rounded-full border bg-popover px-1.5 py-1 shadow-xl animate-in fade-in zoom-in-95',
                        popUp ? 'bottom-full mb-1' : 'top-full mt-1',
                        mine ? 'right-0' : 'left-0'
                      )}
                    >
                      {CHAT_REACTIONS.map((e) => (
                        <button key={e} type="button" onClick={() => void react(m.id, e)} className="rounded-full p-1 text-lg leading-none transition hover:scale-125 hover:bg-muted">
                          {e}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Menu de opciones (en celular trae tambien las reacciones) */}
                  {open === 'menu' && (
                    <div
                      data-chat-pop
                      className={cn(
                        'absolute z-30 w-[17rem] overflow-hidden rounded-xl border bg-popover py-1 text-sm shadow-xl animate-in fade-in zoom-in-95',
                        popUp ? 'bottom-full mb-1' : 'top-full mt-1',
                        mine ? 'right-0' : 'left-0'
                      )}
                    >
                      {canReact && (
                        <div className="flex justify-between gap-0.5 overflow-x-auto border-b px-1.5 pb-1.5 pt-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                          {CHAT_REACTIONS.map((e) => (
                            <button key={e} type="button" onClick={() => void react(m.id, e)} className="shrink-0 rounded-full p-1.5 text-xl leading-none transition hover:scale-125 hover:bg-muted active:scale-110">
                              {e}
                            </button>
                          ))}
                        </div>
                      )}
                      {canReact && (
                        <button type="button" onClick={startReply} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted">
                          <Reply className="h-4 w-4 text-muted-foreground" /> Responder
                        </button>
                      )}
                      {canReact && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionsFor(null);
                            setFwdSel([]);
                            setFwdQ('');
                            setForwardMsg(m);
                          }}
                          className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted"
                        >
                          <Forward className="h-4 w-4 text-muted-foreground" /> Reenviar
                        </button>
                      )}
                      {inGroup && author && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionsFor(null);
                            setSel({ kind: 'DIRECT', userId: author.id });
                          }}
                          className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted"
                        >
                          <MessageCircle className="h-4 w-4 text-muted-foreground" /> Enviar mensaje a {author.name.split(' ')[0]}
                        </button>
                      )}
                      {m.file?.url && (
                        <a
                          href={downloadUrl(m.file.url)}
                          download={m.file.name}
                          onClick={() => setActionsFor(null)}
                          className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted"
                        >
                          <Download className="h-4 w-4 text-muted-foreground" /> Descargar
                        </a>
                      )}
                      {!!m.body && (
                        <button type="button" onClick={copy} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted">
                          <Copy className="h-4 w-4 text-muted-foreground" /> Copiar
                        </button>
                      )}
                      {canReact && (
                        <button type="button" onClick={() => void togglePin(m.id, !m.pinnedAt)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted">
                          {m.pinnedAt ? <PinOff className="h-4 w-4 text-muted-foreground" /> : <Pin className="h-4 w-4 text-muted-foreground" />}
                          {m.pinnedAt ? 'Desfijar' : 'Fijar arriba'}
                        </button>
                      )}
                      {canReact && (
                        <button type="button" onClick={() => openReminder(m)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted">
                          <AlarmClock className="h-4 w-4 text-muted-foreground" /> Crear recordatorio
                        </button>
                      )}
                      {mine && sel.kind === 'TEAM' && (
                        <button type="button" onClick={() => setActionsFor({ id: m.id, mode: 'info' })} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted">
                          <CheckCheck className="h-4 w-4 text-muted-foreground" /> Visto por…
                          <span className="ml-auto text-xs text-muted-foreground">
                            {seenBy.length}/{groupSize}
                          </span>
                        </button>
                      )}
                      {canChange && (!!m.body || !m.file) && (
                        <button type="button" onClick={() => startEdit(m)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted">
                          <Pencil className="h-4 w-4 text-muted-foreground" /> Editar
                        </button>
                      )}
                      {canChange && (
                        <button
                          type="button"
                          onClick={() => (confirmDelete === m.id ? void removeMessage(m) : setConfirmDelete(m.id))}
                          className={cn('flex w-full items-center gap-3 px-3 py-2 text-left text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30', confirmDelete === m.id && 'bg-red-50 font-semibold dark:bg-red-950/30')}
                        >
                          <Trash2 className="h-4 w-4" />
                          {confirmDelete === m.id ? 'Toca otra vez para eliminar' : 'Eliminar para todos'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Grupo: quien ya vio tu mensaje y quien falta */}
                  {open === 'info' && (
                    <div
                      data-chat-pop
                      className={cn(
                        'absolute z-30 w-64 rounded-xl border bg-popover p-2 text-sm shadow-xl animate-in fade-in zoom-in-95',
                        popUp ? 'bottom-full mb-1' : 'top-full mt-1',
                        'right-0'
                      )}
                    >
                      <p className="flex items-center gap-1.5 px-1.5 pb-1 text-xs font-semibold text-sky-600 dark:text-sky-400">
                        <CheckCheck className="h-3.5 w-3.5" /> Visto por {seenBy.length}
                      </p>
                      <div className="max-h-64 overflow-y-auto">
                        {seenBy.length === 0 && <p className="px-1.5 py-1 text-xs text-muted-foreground">Aún nadie</p>}
                        {seenBy.map((p) => (
                          <div key={p.id} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5">
                            <Avatar name={p.name} src={p.avatar} seed={p.id} className="h-8 w-8 text-[10px]" />
                            <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                            <span className="shrink-0 text-[11px] text-muted-foreground">{chatTime(readers[p.id])}</span>
                          </div>
                        ))}
                        {groupSize > seenBy.length && (
                          <>
                            <p className="mt-1 flex items-center gap-1.5 border-t px-1.5 pb-1 pt-2 text-xs font-semibold text-muted-foreground">
                              <Check className="h-3.5 w-3.5" /> Falta por ver
                            </p>
                            {(list?.people ?? [])
                              .filter((p) => !seenBy.includes(p))
                              .map((p) => (
                                <div key={p.id} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 opacity-70">
                                  <Avatar name={p.name} src={p.avatar} seed={p.id} className="h-8 w-8 text-[10px]" />
                                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                                </div>
                              ))}
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Reacciones: una pastilla pegada a la orilla del mensaje */}
                  {m.reactions.length > 0 && (
                    <div className={cn('absolute -bottom-3 z-10', mine ? 'right-2' : 'left-2')}>
                      {/* Como WhatsApp: tocar las reacciones muestra quien reacciono */}
                      <button
                        type="button"
                        data-chat-pop
                        onClick={() => setActionsFor(open === 'who' ? null : { id: m.id, mode: 'who' })}
                        aria-label="Ver quién reaccionó"
                        className="flex items-center gap-0.5 rounded-full border bg-card px-1.5 py-0.5 text-sm leading-none shadow-sm transition hover:scale-105 active:scale-95"
                      >
                        {m.reactions.map((r) => (
                          <span key={r.emoji} className={cn(r.userIds.includes(me) && 'drop-shadow-[0_0_2px_rgba(59,130,246,0.6)]')}>
                            {r.emoji}
                          </span>
                        ))}
                        {total > 1 && <span className="pl-0.5 text-[11px] font-semibold text-muted-foreground">{total}</span>}
                      </button>
                    </div>
                  )}

                  {/* Quien reacciono (y quitar la tuya) */}
                  {open === 'who' && (
                    <div
                      data-chat-pop
                      className={cn(
                        'absolute z-30 w-64 rounded-xl border bg-popover p-2 text-sm shadow-xl animate-in fade-in zoom-in-95',
                        popUp ? 'bottom-full mb-1' : 'top-full mt-4',
                        mine ? 'right-0' : 'left-0'
                      )}
                    >
                      <p className="px-1.5 pb-1.5 text-xs font-semibold text-muted-foreground">
                        {total} {total === 1 ? 'reacción' : 'reacciones'}
                      </p>
                      <div className="max-h-60 overflow-y-auto">
                        {m.reactions
                          .flatMap((r) => r.userIds.map((uid) => ({ uid, emoji: r.emoji })))
                          .map(({ uid, emoji }) => {
                            const self = uid === me;
                            const person = personById.get(uid);
                            const name = self ? 'Tú' : person?.name ?? 'Alguien';
                            return (
                              <button
                                key={`${uid}-${emoji}`}
                                type="button"
                                disabled={!self || !canReact}
                                onClick={() => {
                                  void react(m.id, emoji);
                                  setActionsFor(null);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left enabled:hover:bg-muted"
                              >
                                <Avatar name={name} src={person?.avatar} seed={uid} className="h-8 w-8 text-[10px]" />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate font-medium">{name}</span>
                                  {self && canReact && <span className="block text-[11px] text-muted-foreground">Toca para quitarla</span>}
                                </span>
                                <span className="text-xl leading-none">{emoji}</span>
                              </button>
                            );
                          })}
                      </div>
                      {canReact && (
                        <button
                          type="button"
                          onClick={() => setActionsFor({ id: m.id, mode: 'react' })}
                          className="mt-1 flex w-full items-center gap-2 border-t px-1.5 pt-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                        >
                          <SmilePlus className="h-4 w-4" /> Agregar reacción
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </Fragment>
          );
        })}
        {typing && (
          // "Escribiendo…" con puntitos animados, como WhatsApp
          <div className="tf-msg-in flex items-center gap-2 px-1 py-1">
            <span className="flex items-center gap-1 rounded-2xl rounded-tl-sm bg-card px-3 py-2.5 shadow-sm">
              <span className="tf-typing-dot" />
              <span className="tf-typing-dot [animation-delay:0.15s]" />
              <span className="tf-typing-dot [animation-delay:0.3s]" />
            </span>
            <span className="text-[11px] italic text-muted-foreground">{typing.split(' ')[0]} está escribiendo…</span>
          </div>
        )}
        {/* Bajar al ultimo mensaje (aparece al subir a leer) */}
        {showJump && (
          <div className="pointer-events-none sticky bottom-1 z-10 flex justify-end">
            <button
              type="button"
              onClick={() => {
                const el = scrollRef.current;
                el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
                setUnseen(0);
              }}
              aria-label={unseen ? `Bajar: ${unseen} mensajes nuevos` : 'Bajar al último mensaje'}
              className="tf-msg-in pointer-events-auto relative flex h-10 w-10 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-lg transition active:scale-90"
            >
              <ChevronDown className="h-5 w-5" />
              {unseen > 0 && (
                <span className="absolute -top-1.5 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                  {unseen > 99 ? '99+' : unseen}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Parece un numero de tarjeta */}
      {cardWarn && (
        <div className="space-y-2 border-t bg-red-50 px-3 py-2.5 text-xs dark:bg-red-950/30">
          <p className="font-semibold text-red-700 dark:text-red-300">⚠️ Eso parece un número de tarjeta</p>
          <p className="text-muted-foreground">Por seguridad no compartas tarjetas ni contraseñas por chat. Si lo envías, solo se verán los últimos 4 dígitos.</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setCardWarn(false);
                setText((t) => maskCardNumbers(t));
                inputRef.current?.focus();
              }}
              className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700"
            >
              Ocultar número
            </button>
            <button
              type="button"
              onClick={() => {
                setCardWarn(false);
                inputRef.current?.focus();
              }}
              className="rounded-lg border bg-card px-3 py-1.5 font-semibold hover:bg-muted"
            >
              Corregir yo
            </button>
          </div>
        </div>
      )}

      {/* Editando un mensaje */}
      {editing && (
        <div className="flex items-center gap-2 border-t bg-amber-50 px-3 py-2 text-xs dark:bg-amber-950/30">
          <Pencil className="h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span className="flex-1 font-semibold">Editando mensaje</span>
          <button type="button" onClick={cancelEdit} aria-label="Cancelar edición" className="rounded p-0.5 hover:bg-background">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Crear recordatorio desde un mensaje */}
      {reminderFor && (
        <div className="space-y-2 border-t bg-card p-3">
          <div className="flex items-center gap-2">
            <AlarmClock className="h-4 w-4 text-amber-600" />
            <p className="flex-1 text-sm font-semibold">Crear recordatorio</p>
            <button type="button" onClick={() => setReminderFor(null)} aria-label="Cerrar" className="rounded p-0.5 hover:bg-muted">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <textarea
            value={remText}
            onChange={(e) => setRemText(e.target.value.slice(0, REMINDER_MAX_LENGTH))}
            rows={2}
            placeholder="¿Qué hay que hacer?"
            className="w-full resize-none rounded-lg border bg-background px-2.5 py-1.5 text-base outline-none focus:ring-2 focus:ring-primary/30 sm:text-sm"
          />
          <div className="flex flex-wrap gap-1.5">
            {quickDue().map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => setRemDue(localInput(q.at))}
                className={cn('rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-muted', remDue === localInput(q.at) && 'border-primary bg-primary/10 text-primary')}
              >
                {q.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="datetime-local"
              value={remDue}
              min={localInput(new Date())}
              onChange={(e) => setRemDue(e.target.value)}
              className="h-9 rounded-lg border bg-background px-2 text-base outline-none sm:text-sm"
            />
            {sel.kind !== 'SUPPORT' && (
              <select
                value={remAssignee || me}
                onChange={(e) => setRemAssignee(e.target.value)}
                className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-2 text-base outline-none sm:text-sm"
              >
                <option value={me}>Para mí</option>
                {(sel.kind === 'DIRECT' ? (list?.people ?? []).filter((p) => p.id === sel.userId) : list?.people ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    Para {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <button
            type="button"
            onClick={() => void saveReminder()}
            disabled={remSaving}
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
          >
            {remSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <AlarmClock className="h-4 w-4" />} Guardar recordatorio
          </button>
        </div>
      )}

      {/* Respondiendo a… / referencias por mandar */}
      {(replyTo || refs.length > 0) && (
        <div className="space-y-1.5 border-t bg-muted/40 px-3 py-2">
          {replyTo && (
            <div className="flex items-start gap-2 rounded-lg border-l-4 border-primary bg-card px-2 py-1 text-xs">
              <Reply className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">Respondiendo a {replyTo.authorName}</span>
                <span className="line-clamp-1 text-muted-foreground">{replyTo.body}</span>
              </span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancelar respuesta" className="rounded p-0.5 hover:bg-muted">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {refs.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {refs.map((r) => (
                <span key={`${r.kind}:${r.id}`} className="inline-flex max-w-full items-center gap-1 rounded-full border bg-card px-2 py-0.5 text-xs">
                  <Hash className="h-3 w-3 text-primary" />
                  <span className="truncate">{r.label}</span>
                  <button type="button" onClick={() => setRefs((p) => p.filter((x) => x !== r))} aria-label="Quitar" className="rounded-full hover:bg-muted">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Buscar venta, cotizacion o cliente para compartir */}
      {refOpen && (
        <div className="space-y-1 border-t bg-card p-2">
          {refInline ? (
            <p className="px-2 text-[11px] text-muted-foreground">
              {refQuery.trim().length < 2 ? 'Escribe el folio, cliente o destino después de # para etiquetar' : 'Toca para etiquetar en tu mensaje'}
            </p>
          ) : (
          <div className="flex items-center gap-2 rounded-lg bg-muted px-2">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input
              autoFocus
              value={refQuery}
              onChange={(e) => setRefQuery(e.target.value)}
              placeholder="Busca una venta, cotización o cliente…"
              className="h-9 flex-1 bg-transparent text-base outline-none sm:text-sm"
            />
            <button type="button" onClick={() => setRefOpen(false)} aria-label="Cerrar búsqueda" className="rounded p-0.5 hover:bg-background">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          )}
          <div className="max-h-44 overflow-y-auto">
            {refQuery.trim().length >= 2 && refHits.length === 0 && <p className="px-2 py-2 text-xs text-muted-foreground">Sin resultados</p>}
            {refHits.map((h) => (
              <button
                key={`${h.kind}:${h.id}`}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pickRef(h)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted"
              >
                <span className="rounded bg-muted px-1.5 text-[10px] font-semibold uppercase text-muted-foreground">{REF_LABELS[h.kind]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{h.title}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{h.subtitle}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* @menciones */}
      {mentionQuery !== null && mentionCandidates.length > 0 && (
        <div className="max-h-44 overflow-y-auto border-t bg-card p-1">
          {mentionCandidates.map((p) => (
            <button
              key={p.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pickMention(p)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted"
            >
              <Avatar name={p.name} src={p.avatar} online={isOnline(p.id)} className="h-7 w-7" />
              <span className="truncate">{p.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* Soporte con Pilo: temas con un toque (desaparecen cuando entra un asesor) */}
      {sel.kind === 'SUPPORT' && !handoff && !editing && (
        <div
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
          }}
          className="flex touch-pan-x gap-1.5 overflow-x-auto overscroll-x-contain border-t px-2 py-2 [scrollbar-width:none] sm:[scrollbar-width:thin] [mask-image:linear-gradient(to_right,black_88%,transparent)]"
        >
          {[...SUPPORT_TOPICS.map((t) => ({ key: t.id, label: t.label, emoji: t.emoji })), { key: 'human', label: HUMAN_TOPIC, emoji: '🙋' }].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => void sendQuick(t.label)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:bg-muted',
                t.key === 'human' ? 'border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300' : 'bg-card'
              )}
            >
              {t.emoji} {t.label}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="relative flex items-end gap-1.5 border-t bg-card/95 p-2 backdrop-blur"
      >
        {rec && (
          <div className="absolute inset-0 z-10 flex items-center gap-1 bg-card px-2 animate-in fade-in slide-in-from-right-4 duration-200 sm:gap-2">
            <button
              type="button"
              onClick={() => stopRec(true)}
              aria-label="Cancelar grabación"
              title="Cancelar"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-red-50 hover:text-red-600 active:scale-90 dark:hover:bg-red-950/30"
            >
              <Trash2 className="h-5 w-5" />
            </button>
            <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full bg-red-500', rec.pausedAt ? 'opacity-40' : 'tf-rec-dot')} />
            <span className="w-11 shrink-0 text-center text-base font-medium tabular-nums">{fmtDur(recElapsed(rec, recNow) / 1000)}</span>
            {/* Onda en vivo: entra por la derecha y avanza, como WhatsApp */}
            <span className="flex h-9 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_18%)]">
              {recLevels.length === 0 ? (
                <span className="truncate text-sm text-muted-foreground">Habla ahora…</span>
              ) : (
                recLevels.map((b) => (
                  <span
                    key={b.id}
                    className={cn('tf-rec-bar w-[3px] shrink-0 rounded-full', rec.pausedAt ? 'bg-muted-foreground/40' : 'bg-primary/80')}
                    style={{ height: `${Math.round(3 + b.v * 30)}px` }}
                  />
                ))
              )}
            </span>
            <button
              type="button"
              onClick={togglePause}
              aria-label={rec.pausedAt ? 'Seguir grabando' : 'Pausar grabación'}
              title={rec.pausedAt ? 'Seguir grabando' : 'Pausar'}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-red-500 transition hover:bg-muted active:scale-90"
            >
              {rec.pausedAt ? <Mic className="h-5 w-5" /> : <Pause className="h-5 w-5 fill-current" />}
            </button>
            <button
              type="button"
              onClick={() => stopRec(false)}
              aria-label="Enviar nota de voz"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md shadow-primary/30 transition active:scale-90"
            >
              <Send className="h-5 w-5 -translate-x-px translate-y-px" />
            </button>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          hidden
          multiple
          accept={Object.keys(CHAT_FILE_TYPES).join(',')}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) stage(files);
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          title="Adjuntar foto o documento"
          className="flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted"
        >
          {uploading ? <Loader2 className="h-5 w-5 animate-spin md:h-4 md:w-4" /> : <Paperclip className="h-5 w-5 md:h-4 md:w-4" />}
        </button>
        {sel.kind !== 'SUPPORT' && (
          <button
            type="button"
            onClick={() => {
              setRefInline(false);
              setRefOpen((o) => !o || refInline);
            }}
            title="Compartir una venta, cotización o cliente"
            className={cn('flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted', refOpen && 'bg-muted text-foreground')}
          >
            <Hash className="h-5 w-5 md:h-4 md:w-4" />
          </button>
        )}
        {sel.kind === 'TEAM' && (
          <button
            type="button"
            onClick={() => {
              onType(`${text}${text && !text.endsWith(' ') ? ' ' : ''}@`);
              inputRef.current?.focus();
            }}
            title="Mencionar a alguien"
            className="hidden h-10 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:flex"
          >
            <AtSign className="h-4 w-4" />
          </button>
        )}
        <textarea
          ref={inputRef}
          value={text}
          onChange={(e) => onType(e.target.value, e.target.selectionStart ?? undefined)}
          onPaste={(e) => {
            // Ctrl+V con una captura o archivo copiado: se manda como adjunto
            const files = Array.from(e.clipboardData?.files ?? []);
            if (files.length === 0) return;
            e.preventDefault();
            void attachMany(files);
          }}
          onKeyDown={(e) => {
            if (mentionQuery !== null && mentionCandidates.length > 0 && (e.key === 'Enter' || e.key === 'Tab')) {
              e.preventDefault();
              pickMention(mentionCandidates[0]);
              return;
            }
            if (refInline && refHits.length > 0 && (e.key === 'Enter' || e.key === 'Tab')) {
              e.preventDefault();
              pickRef(refHits[0]);
              return;
            }
            if (e.key === 'Escape') {
              setMentionQuery(null);
              setReplyTo(null);
              if (editing) cancelEdit();
              if (refInline) {
                setRefInline(false);
                setRefOpen(false);
              }
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          rows={1}
          maxLength={CHAT_MAX_LENGTH}
          placeholder={sel.kind === 'SUPPORT' ? 'Escribe tu duda…' : sel.kind === 'TEAM' ? 'Mensaje (@ persona, # venta)' : 'Mensaje (# venta)'}
          {...{ enterkeyhint: 'send' }}
          className="max-h-32 min-h-[44px] min-w-0 flex-1 resize-none rounded-3xl border border-transparent bg-muted px-4 py-2.5 text-base outline-none transition-colors focus:border-primary/40 focus:bg-background sm:text-sm"
          style={{ height: Math.min(128, 44 + Math.max(0, text.split('\n').length - 1) * 20) }}
        />
        {!text.trim() && refs.length === 0 && !editing && sel.kind !== 'SUPPORT' ? (
          <button
            type="button"
            onClick={() => void startRec()}
            disabled={uploading}
            aria-label="Grabar nota de voz"
            title="Grabar nota de voz"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md shadow-primary/30 transition active:scale-90 disabled:opacity-60"
          >
            <Mic className="h-5 w-5 md:h-4 md:w-4" />
          </button>
        ) : (
        <button
          type="submit"
          disabled={!text.trim() && refs.length === 0}
          aria-label="Enviar"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md shadow-primary/30 transition active:scale-90 disabled:opacity-40 disabled:shadow-none"
        >
          <Send className="h-5 w-5 -translate-x-px translate-y-px md:h-4 md:w-4" />
        </button>
        )}
      </form>
      {text.length > CHAT_MAX_LENGTH - 200 && <p className="px-3 pb-1 text-right text-[10px] text-muted-foreground">{text.length}/{CHAT_MAX_LENGTH}</p>}
    </div>
  );

  if (compact) return <div className="flex h-full min-h-0 flex-1 flex-col">{sel ? threadView : listView}</div>;

  return (
    <div className="grid h-full min-h-0 overflow-hidden rounded-2xl border bg-card md:grid-cols-[300px_1fr]">
      <div className={cn('min-h-0 border-r', sel && 'hidden md:block')}>{listView}</div>
      <div className={cn('min-h-0', !sel && 'hidden md:block')}>
        {threadView || (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">Elige una conversación</div>
        )}
      </div>
    </div>
  );
}
