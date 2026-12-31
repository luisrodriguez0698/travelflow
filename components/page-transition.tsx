'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

// Transicion al cambiar de pagina. No vuelve a montar nada (no se pierde ningun
// estado): solo anima el contenedor cuando cambia la ruta.
//  - Celular: desliza de derecha a izquierda al avanzar (entrar a una venta, ir
//    a una pestaña de la barra de abajo que esta mas a la derecha) y al reves al
//    regresar (boton atras, pestaña a la izquierda).
//  - Computadora: aparece suave desde abajo.
//  - Si la pagina muestra su esqueleto de carga, el contenido real tambien entra
//    suave al llegar (en vez de cambiar de golpe).
// Con "reducir movimiento" activado en el sistema no anima.

/** Orden de la barra inferior: decide la direccion entre pestañas */
const TAB_ORDER = ['/dashboard', '/sales', '/clients', '/quotations'];

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Mientras la pagina tenga su esqueleto, espera; cuando llega el contenido real lo
 * hace aparecer suave. Deja de vigilar al terminar (o a los 10 s): no pesa.
 */
function fadeInWhenLoaded(el: HTMLElement): () => void {
  if (!el.querySelector('[data-page-skeleton]')) return () => {};
  let animation: Animation | null = null;
  const observer = new MutationObserver(() => {
    if (el.querySelector('[data-page-skeleton]')) return;
    stop();
    animation = el.animate(
      [
        { opacity: 0, transform: 'translate3d(0,6px,0)' },
        { opacity: 1, transform: 'translate3d(0,0,0)' },
      ],
      { duration: 280, easing: EASE }
    );
  });
  const timer = window.setTimeout(() => stop(), 10_000);
  function stop() {
    observer.disconnect();
    window.clearTimeout(timer);
  }
  observer.observe(el, { childList: true, subtree: true });
  return () => {
    stop();
    animation?.cancel();
  };
}

const tabIndex = (path: string) => TAB_ORDER.findIndex((t) => path === t || path.startsWith(t + '/'));
const depth = (path: string) => path.split('/').filter(Boolean).length;

function direction(from: string, to: string, back: boolean): 1 | -1 {
  if (back) return -1;
  const a = tabIndex(from);
  const b = tabIndex(to);
  // Entre pestañas distintas de la barra (desde su pagina principal)
  if (a !== -1 && b !== -1 && a !== b && depth(from) === 1 && depth(to) === 1) return b > a ? 1 : -1;
  // Subir de nivel (de /sales/123 a /sales) = regresar
  if (depth(to) < depth(from) && from.startsWith(to)) return -1;
  return 1;
}

export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const ref = useRef<HTMLDivElement>(null);
  const prev = useRef(pathname);
  const goingBack = useRef(false);

  // Boton "atras" del navegador / gesto de regresar del celular
  useEffect(() => {
    const onPop = () => {
      goingBack.current = true;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useIsoLayoutEffect(() => {
    const from = prev.current;
    prev.current = pathname;
    const back = goingBack.current;
    goingBack.current = false;
    const el = ref.current;
    if (!el || typeof el.animate !== 'function' || reducedMotion()) return;
    // Al abrir el sistema: solo el contenido que llega despues del esqueleto
    if (from === pathname) return fadeInWhenLoaded(el);

    const mobile = window.matchMedia('(max-width: 1023px)').matches;
    const dir = direction(from, pathname, back);
    const keyframes: Keyframe[] = mobile
      ? [
          { opacity: 0, transform: `translate3d(${dir * 28}px,0,0)` },
          { opacity: 1, transform: 'translate3d(0,0,0)' },
        ]
      : [
          { opacity: 0, transform: 'translate3d(0,10px,0)' },
          { opacity: 1, transform: 'translate3d(0,0,0)' },
        ];
    // Sin "fill": al terminar no queda ningun estilo (no afecta posiciones fijas ni capas)
    const animation = el.animate(keyframes, { duration: mobile ? 280 : 320, easing: EASE });
    // Si la pagina nueva muestra su esqueleto, el contenido real entra suave al llegar
    const stopWatching = fadeInWhenLoaded(el);
    return () => {
      animation.cancel();
      stopWatching();
    };
  }, [pathname]);

  return <div ref={ref}>{children}</div>;
}
