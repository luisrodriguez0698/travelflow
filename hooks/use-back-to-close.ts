'use client';

import { useCallback, useEffect, useRef } from 'react';

const KEY = 'niixOverlay';

/**
 * Para pantallas que se abren encima de la pagina (presentacion, visor): mientras estan
 * abiertas agregan una entrada al historial, asi el boton "atras" del navegador o del
 * celular las cierra en vez de salir de la pagina. close() regresa esa entrada (sin ciclos).
 */
export function useBackToClose(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pushed = useRef(false);

  useEffect(() => {
    if (!open) {
      pushed.current = false;
      return;
    }
    if (!pushed.current) {
      pushed.current = true;
      window.history.pushState({ ...(window.history.state ?? {}), [KEY]: true }, '');
    }
    const onPop = () => onCloseRef.current();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [open]);

  return useCallback(() => {
    if (window.history.state?.[KEY]) window.history.back();
    else onCloseRef.current();
  }, []);
}
