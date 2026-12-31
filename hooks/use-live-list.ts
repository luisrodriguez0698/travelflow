'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { listMounted, takeOwnChanges } from '@/lib/own-changes';

export { recordOwnChange } from '@/lib/own-changes';

interface DataChanged {
  entity: string;
  id: string;
  action: 'CREATE' | 'UPDATE' | 'DELETE';
  actorId: string;
}

const HIGHLIGHT_MS = 3500;
/** Al volver a la lista la fila tarda en llegar (se recarga): margen para que se vea la animacion completa. */
const RETURN_HIGHLIGHT_MS = 6000;
/**
 * Lista "viva": cuando OTRO usuario crea o modifica un registro de esta lista,
 * se recarga sola (agrupando cambios seguidos) y la fila queda resaltada unos
 * segundos. Los cambios propios tambien se iluminan (al hacerlos aqui o al volver
 * a la lista despues de guardar en otra pantalla), sin recargar.
 */
export function useLiveList(entities: string | string[], refetch: () => void) {
  const { data: session } = useSession();
  const myId = (session?.user as { id?: string } | undefined)?.id;
  const list = Array.isArray(entities) ? entities : [entities];
  const key = list.join(',');

  const [highlighted, setHighlighted] = useState<Set<string>>(new Set());
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const firstReady = useRef(true);

  const scheduleRefetch = useCallback(() => {
    clearTimeout(debounce.current);
    debounce.current = setTimeout(() => refetchRef.current(), 450);
  }, []);

  const highlight = useCallback((ids: string[], ms: number) => {
    if (!ids.length) return;
    setHighlighted((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
    setTimeout(() => {
      setHighlighted((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }, ms);
  }, []);

  // Mientras la lista esta abierta, los cambios propios se iluminan aqui; al abrirla, los que se hicieron en otra pantalla
  useEffect(() => {
    const entities = key.split(',');
    const unmount = listMounted(entities);
    highlight(takeOwnChanges(entities), RETURN_HIGHLIGHT_MS);
    return unmount;
  }, [key, highlight]);

  useRealtimeEvent<DataChanged>('data-changed', (e) => {
    if (!key.split(',').includes(e.entity)) return;
    const own = !!myId && e.actorId === myId;
    if (!own) scheduleRefetch(); // lo propio ya lo pinta la pantalla
    if (e.action === 'DELETE') return;
    highlight([e.id], own ? RETURN_HIGHLIGHT_MS : HIGHLIGHT_MS);
  });

  // Al reconectar el stream, sincroniza por si hubo cambios mientras tanto
  useRealtimeEvent('ready', () => {
    if (firstReady.current) {
      firstReady.current = false;
      return;
    }
    scheduleRefetch();
  });

  useEffect(() => () => clearTimeout(debounce.current), []);

  return {
    isHighlighted: useCallback((id: string) => highlighted.has(id), [highlighted]),
  };
}
