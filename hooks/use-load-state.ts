'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * Carga de una lista sin "parpadeo": solo la primera vez se muestra el esqueleto
 * (`loading`). Despues (ordenar, buscar, cambiar de pagina, guardar) los datos
 * se quedan en pantalla y `refreshing` permite atenuar la tabla un instante.
 */
export function useLoadState() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const loaded = useRef(false);

  const startLoad = useCallback(() => {
    if (loaded.current) setRefreshing(true);
    else setLoading(true);
  }, []);

  const endLoad = useCallback(() => {
    loaded.current = true;
    setLoading(false);
    setRefreshing(false);
  }, []);

  return { loading, refreshing, startLoad, endLoad };
}

/** Clase para la tabla mientras se actualiza (se atenua, sin desaparecer). */
export const refreshingClass = (refreshing: boolean) => (refreshing ? 'opacity-60 transition-opacity duration-150' : 'transition-opacity duration-150');
