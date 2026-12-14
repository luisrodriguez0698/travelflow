'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useRealtimeEvent } from '@/components/realtime-provider';

/**
 * Numeritos del menu por ruta ({ '/bandeja': 3 }), por usuario. Un solo lugar para toda la app:
 * el menu lateral, la barra de arriba y la de abajo leen lo mismo sin pedirlo tres veces.
 * Se actualizan solos (sin recargar): con cada aviso en tiempo real y al volver a la pestaña.
 */
type Badges = Record<string, number>;

const EMPTY: Badges = {};
let badges: Badges = EMPTY;
/** Que significa cada numero ("2 quieren apartar · 1 vence mañana") */
let hints: Record<string, string> = {};
let clock: ReturnType<typeof setInterval> | null = null;
const subs = new Set<() => void>();
let users = 0;
let req = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

async function load() {
  const id = ++req;
  try {
    const res = await fetch('/api/nav-badges', { cache: 'no-store' });
    if (!res.ok || id !== req) return;
    const body = (await res.json()) as { badges?: Badges; hints?: Record<string, string> };
    if (id !== req) return;
    hints = body.hints ?? {};
    badges = body.badges ?? EMPTY;
    subs.forEach((f) => f());
  } catch {
    /* sin red: se queda el ultimo numero */
  }
}

/** Varios avisos seguidos (llegan 3 mensajes) se juntan en una sola consulta */
export function refreshNavBadges() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(load, 350);
}

const onVisible = () => document.visibilityState === 'visible' && refreshNavBadges();

function subscribe(cb: () => void) {
  subs.add(cb);
  return () => subs.delete(cb);
}

export function useNavBadges(): Badges {
  useEffect(() => {
    // El primero que lo usa arranca la escucha; el ultimo en irse la apaga
    if (users++ === 0) {
      load();
      document.addEventListener('visibilitychange', onVisible);
      // Lo que depende de la hora (un abono que vence hoy) se revisa cada 5 min
      clock = setInterval(() => document.visibilityState === 'visible' && load(), 5 * 60_000);
    }
    return () => {
      if (--users === 0) {
        document.removeEventListener('visibilitychange', onVisible);
        if (clock) clearInterval(clock);
      }
    };
  }, []);
  useRealtimeEvent('inbox:update', refreshNavBadges);
  // Cualquier cambio de ventas, abonos, cotizaciones o prospectos (de quien sea)
  useRealtimeEvent('data-changed', refreshNavBadges);
  return useSyncExternalStore(subscribe, () => badges, () => EMPTY);
}

/** Total de pendientes (para el boton del menu en el celular) */
export const badgeTotal = (b: Badges) => Object.values(b).reduce((a, n) => a + n, 0);

export const badgeHint = (href: string) => hints[href] ?? '';

export const badgeLabel = (n: number) => (n > 99 ? '99+' : String(n));
