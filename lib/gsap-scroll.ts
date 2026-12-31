'use client';

import { useEffect, useLayoutEffect, type DependencyList, type RefObject } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

if (typeof window !== 'undefined') gsap.registerPlugin(ScrollTrigger);

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Solo si la persona no pidio "reducir movimiento" en su sistema. */
export const MOTION_OK = '(prefers-reduced-motion: no-preference)';

/**
 * Animaciones ligadas al scroll dentro de un contenedor. Todo lo que se crea en
 * `setup` (tweens, ScrollTriggers, condiciones de pantalla con mm.add) se limpia
 * solo al salir de la pagina. Los selectores quedan limitados al contenedor.
 */
export function useScrollAnimation(scope: RefObject<HTMLElement | null>, setup: (mm: gsap.MatchMedia, el: HTMLElement) => void, deps: DependencyList = []) {
  useIsoLayoutEffect(() => {
    const el = scope.current;
    if (!el) return;
    const mm = gsap.matchMedia(el);
    setup(mm, el);
    return () => mm.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export { gsap, ScrollTrigger };
