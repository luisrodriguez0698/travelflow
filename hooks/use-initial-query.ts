'use client';

import { useEffect } from 'react';

/**
 * Lee ?q= al abrir la pagina (p. ej. desde el buscador Ctrl+K) y lo aplica al
 * buscador de la lista. Se hace despues de montar para no romper la hidratacion.
 */
export function useInitialQuery(apply: (q: string) => void) {
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('q')?.trim();
    if (q) apply(q.slice(0, 100));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
