'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

// En celular el chat va a pantalla completa (como WhatsApp) y se ajusta al
// espacio que deja el teclado: iOS no encoge la ventana al abrirlo, asi que se
// mide la parte visible (visualViewport) y la caja se acomoda justo encima.

const MOBILE_QUERY = '(max-width: 639px)';

export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const update = () => setMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return mobile;
}

/** Alto y posicion de lo que se ve (sin el teclado). Bloquea el scroll de la pagina de atras. */
function useVisibleBox(active: boolean) {
  const [box, setBox] = useState<{ top: number; height: number; keyboard: boolean } | null>(null);
  useEffect(() => {
    if (!active) return;
    const vv = window.visualViewport;
    const update = () => {
      const height = vv?.height ?? window.innerHeight;
      setBox({ top: vv?.offsetTop ?? 0, height, keyboard: window.innerHeight - height > 120 });
    };
    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);

    const html = document.documentElement;
    const prev = { html: html.style.overflow, body: document.body.style.overflow };
    html.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      html.style.overflow = prev.html;
      document.body.style.overflow = prev.body;
    };
  }, [active]);
  return box;
}

/** Contenedor del chat a pantalla completa en celular (encima de la barra inferior). */
/**
 * iOS: con el teclado abierto, arrastrar el dedo sobre zonas sin scroll (caja de
 * texto, encabezado) movia toda la pantalla. Aqui solo se deja hacer scroll a la
 * lista de mensajes (y sin "jalar" la pagina de atras al llegar al tope).
 */
function useTouchLock(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let startY = 0;
    let startX = 0;
    const onStart = (e: TouchEvent) => {
      startY = e.touches[0]?.clientY ?? 0;
      startX = e.touches[0]?.clientX ?? 0;
    };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length > 1) return; // pellizcar
      const dy = (e.touches[0]?.clientY ?? 0) - startY;
      const dx = (e.touches[0]?.clientX ?? 0) - startX;
      const sideways = Math.abs(dx) > Math.abs(dy);
      let node = e.target as HTMLElement | null;
      while (node && node !== root) {
        // Filas que se deslizan de lado (temas de soporte, reacciones): se dejan mover
        if (sideways) {
          const ox = getComputedStyle(node).overflowX;
          if ((ox === 'auto' || ox === 'scroll') && node.scrollWidth > node.clientWidth + 1) return;
        }
        const oy = getComputedStyle(node).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 1) {
          const atTop = node.scrollTop <= 0;
          const atBottom = node.scrollTop + node.clientHeight >= node.scrollHeight - 1;
          if ((dy > 0 && atTop) || (dy < 0 && atBottom)) e.preventDefault();
          return;
        }
        node = node.parentElement;
      }
      e.preventDefault();
    };
    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchmove', onMove, { passive: false });
    return () => {
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchmove', onMove);
    };
  }, [ref]);
}

/**
 * layer "page": encima de la pagina y la barra inferior (z-40) pero debajo de menus
 * y ventanas (z-50), para que el menu de etapa o un dialogo se vean encima.
 */
export function MobileChatShell({ children, className, layer = 'top' }: { children: React.ReactNode; className?: string; layer?: 'top' | 'page' }) {
  const box = useVisibleBox(true);
  const ref = useRef<HTMLDivElement>(null);
  useTouchLock(ref);
  return (
    <>
    {/* Fondo: lo que se alcanza a ver detras de la barra del teclado es el chat, no la pagina */}
    <div aria-hidden className={cn('fixed inset-0 bg-card', layer === 'page' ? 'z-[46]' : 'z-[79]')} />
    <div
      ref={ref}
      className={cn('fixed inset-x-0 flex flex-col overflow-hidden overscroll-none bg-card', layer === 'page' ? 'z-[47]' : 'z-[80]', className)}
      style={{
        top: box?.top ?? 0,
        height: box ? box.height : '100dvh',
        // Con el teclado cerrado se respeta la isla y la barra del iPhone
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: box?.keyboard ? 0 : 'env(safe-area-inset-bottom)',
      }}
    >
      {children}
    </div>
    </>
  );
}
