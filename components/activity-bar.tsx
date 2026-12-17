'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

// Barra delgada arriba de la pantalla que avisa "estoy trabajando":
//  - al cambiar de pagina (desde que se toca el enlace hasta que carga), y
//  - mientras se guarda, elimina o envia algo (peticiones POST/PUT/PATCH/DELETE).
// Solo aparece si tarda mas de un instante (sin parpadeos en lo rapido) y no
// cambia ninguna peticion: solo las observa.

/** Peticiones de fondo que no deben mostrar la barra (chat, presencia, avisos...) */
const IGNORE = [
  /^\/api\/chat\//,
  /^\/api\/chat$/,
  /^\/api\/inbox\//, // la Bandeja muestra su propio "enviando" en cada boton
  /^\/api\/cobrowse/,
  /^\/api\/realtime/,
  /^\/api\/help-events/,
  /^\/api\/push\//,
  /^\/api\/notifications/,
  /^\/api\/follow-ups/,
  /^\/api\/auth\//,
];

const SHOW_AFTER_MS = 180;
const NAV_TIMEOUT_MS = 10_000;

let pending = 0;
const listeners = new Set<(n: number) => void>();
const emit = () => listeners.forEach((fn) => fn(pending));

function tracked(input: RequestInfo | URL, init?: RequestInit) {
  try {
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (method === 'GET' || method === 'HEAD' || init?.keepalive) return false;
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return false;
    return !IGNORE.some((re) => re.test(url.pathname));
  } catch {
    return false;
  }
}

let patched = false;
function patchFetch() {
  if (patched || typeof window === 'undefined') return;
  patched = true;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const promise = original(input, init);
    if (tracked(input, init)) {
      pending += 1;
      emit();
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(guard);
        pending = Math.max(0, pending - 1);
        emit();
      };
      // Si una peticion se queda colgada, la barra no se queda para siempre
      const guard = setTimeout(done, 20_000);
      // Se observa sin cambiar la promesa que recibe quien llamo
      promise.then(done, done);
    }
    return promise;
  };
}

export function ActivityBar() {
  const pathname = usePathname();
  const [requests, setRequests] = useState(0);
  const [navigating, setNavigating] = useState(false);
  const [visible, setVisible] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const navTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    patchFetch();
    listeners.add(setRequests);
    return () => {
      listeners.delete(setRequests);
    };
  }, []);

  // Clic en un enlace interno a otra pagina: empieza la barra
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.('a');
      if (!a || !a.href || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return; // mismo lugar (o solo cambia #seccion)
      setNavigating(true);
      clearTimeout(navTimer.current);
      navTimer.current = setTimeout(() => setNavigating(false), NAV_TIMEOUT_MS);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  // Llego la pagina nueva
  useEffect(() => {
    setNavigating(false);
    clearTimeout(navTimer.current);
  }, [pathname]);

  const busy = navigating || requests > 0;
  useEffect(() => {
    if (busy) {
      setFinishing(false);
      const t = setTimeout(() => setVisible(true), SHOW_AFTER_MS);
      return () => clearTimeout(t);
    }
    if (!visible) return;
    // Termina: se completa la barra y se desvanece
    setFinishing(true);
    const t = setTimeout(() => {
      setVisible(false);
      setFinishing(false);
    }, 380);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);

  if (!visible) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 z-[100] h-[3px]"
      style={{ top: 'env(safe-area-inset-top, 0px)' }}
    >
      <div
        className={finishing ? 'tf-activity-done' : 'tf-activity-run'}
        style={{
          height: '100%',
          background: 'linear-gradient(90deg,#2563EB,#0EA5E9,#22D3EE)',
          boxShadow: '0 0 10px rgba(14,165,233,0.7)',
          borderRadius: '0 3px 3px 0',
        }}
      />
    </div>
  );
}
