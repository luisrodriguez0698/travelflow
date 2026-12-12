'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

// Transicion al cambiar de pagina. No vuelve a montar nada (no se pierde ningun
// estado): solo anima el contenedor cuando cambia la ruta.
//  - Celular: desliza de derecha a izquierda al avanzar (entrar a una venta, ir
//    a una pestaña de la barra de abajo que esta mas a la derecha) y al reves al
//    regresar (boton atras, pestaña a la izquierda).
//  - Computadora: aparece suave desde abajo.
// Con "reducir movimiento" activado en el sistema no anima.

/** Orden de la barra inferior: decide la direccion entre pestañas */
const TAB_ORDER = ['/dashboard', '/sales', '/clients', '/quotations'];

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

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
    if (!el || from === pathname || typeof el.animate !== 'function') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const mobile = window.matchMedia('(max-width: 1023px)').matches;
    const dir = direction(from, pathname, back);
    const keyframes: Keyframe[] = mobile
      ? [
          { opacity: 0, transform: `translate3d(${dir * 28}px,0,0)` },
          { opacity: 1, transform: 'translate3d(0,0,0)' },
        ]
      : [
          { opacity: 0, transform: 'translate3d(0,8px,0)' },
          { opacity: 1, transform: 'translate3d(0,0,0)' },
        ];
    // Sin "fill": al terminar no queda ningun estilo (no afecta posiciones fijas ni capas)
    const animation = el.animate(keyframes, { duration: mobile ? 260 : 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    return () => animation.cancel();
  }, [pathname]);

  return <div ref={ref}>{children}</div>;
}
