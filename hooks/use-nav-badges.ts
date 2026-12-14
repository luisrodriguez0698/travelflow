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
/** Apartados escondidos para esta agencia (se recuerda para no parpadear al entrar) */
const OFF_KEY = 'tf-nav-off';
/** ¿Este usuario puede usar la Bandeja? (null = aun no se sabe) */
let inboxOk: boolean | null = null;
const NO_OFF: string[] = [];
let off: string[] = (() => {
  try {
    const v = typeof window !== 'undefined' ? JSON.parse(localStorage.getItem(OFF_KEY) ?? '[]') : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : NO_OFF;
  } catch {
    return NO_OFF;
  }
})();
const subs = new Set<() => void>();
let users = 0;
let req = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

async function load() {
  const id = ++req;
  try {
    const res = await fetch('/api/nav-badges', { cache: 'no-store' });
    if (!res.ok || id !== req) return;
    const body = (await res.json()) as { badges?: Badges; hints?: Record<string, string>; off?: string[]; inbox?: boolean };
    if (id !== req) return;
    hints = body.hints ?? {};
    inboxOk = !!body.inbox;
    const nextOff = body.off ?? NO_OFF;
    if (nextOff.join() !== off.join()) {
      off = nextOff;
      try {
        localStorage.setItem(OFF_KEY, JSON.stringify(off));
      } catch {
        /* modo privado */
      }
    }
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

/** Rutas del menu que esta agencia no tiene (p. ej. ['/bandeja'] si no esta en el piloto) */
export function useNavOff(): string[] {
  useNavBadges();
  return useSyncExternalStore(subscribe, () => off, () => NO_OFF);
}

/** ¿Puede usar la Bandeja? null mientras se confirma (para la burbuja flotante) */
export function useInboxAllowed(): boolean | null {
  useNavBadges();
  return useSyncExternalStore(subscribe, () => inboxOk, () => null);
}

/** Total de pendientes (para el boton del menu en el celular) */
export const badgeTotal = (b: Badges) => Object.values(b).reduce((a, n) => a + n, 0);

export const badgeHint = (href: string) => hints[href] ?? '';

export const badgeLabel = (n: number) => (n > 99 ? '99+' : String(n));
