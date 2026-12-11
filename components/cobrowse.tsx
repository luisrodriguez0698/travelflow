'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowUp, Eye, Headset, Loader2, MapPin, ShieldOff } from 'lucide-react';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { destinationFor } from '@/lib/navigation';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

// Vista compartida con soporte (tipo Figma): cada lado ve el cursor del otro con
// su nombre, sus clics ("mira aqui") y en que pantalla esta, con "Ir ahi".
// - mode="support": soporte viendo la agencia (siempre comparte su cursor).
// - mode="agency": la agencia; solo comparte mientras soporte esta viendo.

type Role = 'support' | 'agency';

interface Msg {
  role: Role;
  id: string;
  name: string;
  path: string;
  x: number | null;
  y: number | null;
  click?: boolean;
  leave?: boolean;
  revoked?: boolean;
}

interface Peer extends Msg {
  seenAt: number;
  clickAt: number;
}

const SEND_EVERY_MS = 120;
const HEARTBEAT_MS = 10_000;
const STALE_MS = 30_000;

const COLORS: Record<Role, { bg: string; fill: string }> = {
  support: { bg: 'bg-violet-600', fill: '#7c3aed' },
  agency: { bg: 'bg-emerald-600', fill: '#059669' },
};

const pageName = (path: string) => destinationFor(path.split('?')[0])?.title ?? 'otra pantalla';

/** Contenido principal: las posiciones se miden contra el, no contra la ventana. */
const contentEl = () => document.querySelector('main');

function post(body: object): Promise<Response | null> {
  return fetch('/api/cobrowse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => null);
}

export function Cobrowse({ mode, tenantId }: { mode: Role; tenantId: string }) {
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const { data: session, update } = useSession();
  const myId = (session?.user as { id?: string } | undefined)?.id;

  const [peers, setPeers] = useState<Record<string, Peer>>({});
  const [, setFrame] = useState(0); // repinta cursores al hacer scroll
  const [revoking, setRevoking] = useState(false);

  // Lo ultimo medido y lo ultimo enviado
  const pos = useRef<{ x: number | null; y: number | null }>({ x: null, y: null });
  const sent = useRef<string>('');
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  // ¿Hay alguien del otro lado? (la agencia solo envia si soporte esta viendo)
  const supportHere = Object.values(peers).some((p) => p.role === 'support');
  const sharing = mode === 'support' || supportHere;
  const sharingRef = useRef(sharing);
  sharingRef.current = sharing;

  const upsert = useCallback((m: Msg) => {
    setPeers((prev) => {
      if (m.leave) {
        const { [m.id]: _gone, ...rest } = prev;
        return rest;
      }
      const old = prev[m.id];
      return { ...prev, [m.id]: { ...m, seenAt: Date.now(), clickAt: m.click ? Date.now() : old?.clickAt ?? 0 } };
    });
  }, []);

  useRealtimeEvent<Msg>('cobrowse', (m) => {
    if (!m || m.id === myId) {
      // La agencia quito el permiso mientras yo (soporte) veia
      if (m?.revoked && mode === 'support') {
        toast.error('La agencia quitó el permiso de soporte');
        update({ viewAs: null })
          .catch(() => undefined)
          .finally(() => (window.location.href = `/admin/agencias/${tenantId}`));
      }
      return;
    }
    if (mode === 'support' && m.role !== 'agency') return;
    if (mode === 'agency' && m.role !== 'support') return;
    upsert(m);
  });

  const send = useCallback(
    async (extra: { click?: boolean; leave?: boolean } = {}, force = false) => {
      if (!sharingRef.current && !force) return;
      if (document.visibilityState !== 'visible' && !extra.leave) return;
      const body = { path: pathRef.current, x: pos.current.x, y: pos.current.y, ...extra };
      const key = JSON.stringify(body);
      if (!force && !extra.click && key === sent.current) return;
      sent.current = key;
      const res = await post(body);
      // La agencia se entera al momento si soporte ya estaba viendo
      if (mode === 'agency' && res?.ok) {
        const data = (await res.json().catch(() => null)) as { support?: { id: string; name: string; path: string } | null } | null;
        if (data?.support) upsert({ role: 'support', id: data.support.id, name: data.support.name, path: data.support.path, x: null, y: null });
      }
    },
    [mode, upsert]
  );

  // Medir el mouse (relativo al contenido) y enviar con limite de frecuencia
  useEffect(() => {
    const measure = (e: PointerEvent) => {
      const main = contentEl();
      if (!main) return;
      const r = main.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right;
      pos.current = inside ? { x: (e.clientX - r.left) / r.width, y: e.clientY - r.top } : { x: null, y: null };
    };
    const onDown = (e: PointerEvent) => {
      measure(e);
      void send({ click: true });
    };
    const hide = () => {
      pos.current = { x: null, y: null };
    };
    window.addEventListener('pointermove', measure, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    document.documentElement.addEventListener('pointerleave', hide);
    const tick = setInterval(() => void send(), SEND_EVERY_MS);
    return () => {
      window.removeEventListener('pointermove', measure);
      window.removeEventListener('pointerdown', onDown);
      document.documentElement.removeEventListener('pointerleave', hide);
      clearInterval(tick);
    };
  }, [send]);

  // Avisar al cambiar de pantalla + "sigo aqui" cada 10 s.
  // La agencia tambien pregunta al entrar si soporte ya esta viendo.
  useEffect(() => {
    void send({}, mode === 'support' || sharingRef.current);
  }, [pathname, send, mode]);

  useEffect(() => {
    // Soporte avisa siempre que sigue ahi; la agencia solo mientras soporte esta viendo
    // (si soporte llega despues, su aviso llega por tiempo real y la agencia empieza)
    const beat = setInterval(() => {
      if (mode === 'support' || sharingRef.current) void send({}, true);
    }, HEARTBEAT_MS);
    // Agencia: pregunta una vez al cargar
    if (mode === 'agency') void send({}, true);
    // Soporte: al salir, avisa
    const bye = () => {
      if (mode === 'support') void post({ path: pathRef.current, x: null, y: null, leave: true });
    };
    window.addEventListener('pagehide', bye);
    return () => {
      clearInterval(beat);
      window.removeEventListener('pagehide', bye);
    };
  }, [mode, send]);

  // Quitar a quien ya no da señales
  useEffect(() => {
    const sweep = setInterval(() => {
      setPeers((prev) => {
        const now = Date.now();
        const next = Object.fromEntries(Object.entries(prev).filter(([, p]) => now - p.seenAt < STALE_MS));
        return Object.keys(next).length === Object.keys(prev).length ? prev : next;
      });
    }, 5000);
    return () => clearInterval(sweep);
  }, []);

  // Repintar cursores al hacer scroll o cambiar tamaño
  useEffect(() => {
    let raf = 0;
    const repaint = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setFrame((f) => f + 1));
    };
    window.addEventListener('scroll', repaint, { passive: true, capture: true });
    window.addEventListener('resize', repaint);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', repaint, { capture: true });
      window.removeEventListener('resize', repaint);
    };
  }, []);

  const revoke = async () => {
    setRevoking(true);
    try {
      const res = await fetch('/api/settings/support-access', { method: 'DELETE' });
      if (res.status === 403) return toast.error('Solo quien administra la agencia puede quitar el permiso');
      if (!res.ok) return toast.error('No se pudo quitar el permiso');
      setPeers({});
      toast.success('Listo: soporte ya no puede ver tu cuenta');
    } finally {
      setRevoking(false);
    }
  };

  const list = Object.values(peers);
  const main = typeof document !== 'undefined' ? contentEl() : null;
  const rect = main?.getBoundingClientRect();
  const vh = typeof window !== 'undefined' ? window.innerHeight : 0;

  return (
    <>
      {/* Cursores de quien esta en esta misma pantalla */}
      <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden" aria-hidden>
        {rect &&
          list
            .filter((p) => p.path === pathname && p.x !== null && p.y !== null)
            .map((p) => {
              const left = rect.left + p.x! * rect.width;
              const top = rect.top + p.y!;
              const color = COLORS[p.role];
              const offscreen = top < 0 ? 'up' : top > vh ? 'down' : null;
              if (offscreen) {
                return (
                  <div
                    key={p.id}
                    className={cn('absolute flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold text-white shadow', color.bg)}
                    style={{ left: Math.min(Math.max(left, 8), window.innerWidth - 160), top: offscreen === 'up' ? 8 : vh - 30 }}
                  >
                    {offscreen === 'up' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                    {p.name.split(' · ').pop()} está más {offscreen === 'up' ? 'arriba' : 'abajo'}
                  </div>
                );
              }
              const recentClick = Date.now() - p.clickAt < 900;
              return (
                <div key={p.id} className="absolute left-0 top-0 transition-transform duration-150 ease-linear" style={{ transform: `translate(${left}px, ${top}px)` }}>
                  {recentClick && <span key={p.clickAt} className="absolute -left-4 -top-4 h-8 w-8 animate-ping rounded-full" style={{ background: color.fill, opacity: 0.45 }} />}
                  <svg width="20" height="22" viewBox="0 0 20 22" className="drop-shadow">
                    <path d="M1 1 L1 17 L5.5 12.8 L8.6 20 L11.6 18.7 L8.6 11.6 L14.8 11.6 Z" fill={color.fill} stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
                  </svg>
                  <span className={cn('absolute left-4 top-5 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-white shadow', color.bg)}>{p.name}</span>
                </div>
              );
            })}
      </div>

      {/* Quien esta y en que pantalla */}
      <AnimatePresence>
        {list.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed bottom-24 left-1/2 z-[71] w-[min(92vw,34rem)] -translate-x-1/2 space-y-1.5 lg:bottom-5"
          >
            {list.map((p) => {
              const here = p.path === pathname;
              return (
                <div key={p.id} className={cn('flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2 text-sm text-white shadow-xl', COLORS[p.role].bg)}>
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-60" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
                  </span>
                  {p.role === 'support' ? <Headset className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  <span className="min-w-0 flex-1 truncate">
                    <b>{p.name}</b> {p.role === 'support' ? 'está viendo tu cuenta' : 'está conectado'} ·{' '}
                    {here ? 'en esta pantalla' : `en ${pageName(p.path)}`}
                  </span>
                  {!here && (
                    <button type="button" onClick={() => router.push(p.path)} className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold hover:bg-white/30">
                      <MapPin className="h-3 w-3" /> Ir ahí
                    </button>
                  )}
                  {mode === 'agency' && p.role === 'support' && (
                    <button type="button" onClick={revoke} disabled={revoking} className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold hover:bg-white/30">
                      {revoking ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldOff className="h-3 w-3" />} Quitar acceso
                    </button>
                  )}
                </div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
