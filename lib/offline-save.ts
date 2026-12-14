'use client';

import { useEffect, useRef, useState } from 'react';

// Guardar sin conexion: si al guardar no hay internet (o el servidor no responde),
// el trabajo sigue en pantalla (y en su borrador local) y se guarda solo en cuanto
// vuelve la conexion, sin recargar la pagina.

/** Evento que avisa que la conexion volvio (lo lanza el indicador de conexion). */
export const CONNECTION_BACK_EVENT = 'tf-connection-back';

/** No llego al servidor: sin red, servidor caido o puerta de enlace sin respuesta. */
export class OfflineError extends Error {
  constructor() {
    super('Sin conexión');
    this.name = 'OfflineError';
  }
}

export const isOfflineError = (e: unknown): e is OfflineError => e instanceof OfflineError;

/** fetch que lanza OfflineError cuando la peticion no llega (en vez de un error generico). */
export async function fetchOnline(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') throw error;
    throw new OfflineError();
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) throw new OfflineError();
  return res;
}

/** Llama a `run` cuando vuelve la conexion (evento del indicador, `online` o sondeo lento). */
export function onConnectionBack(run: () => void): () => void {
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    cleanup();
    run();
  };
  const onOnline = () => setTimeout(() => navigator.onLine && go(), 800);
  // Respaldo: si los eventos no llegan, probar la salud del servidor cada 15 s
  const poll = setInterval(() => {
    if (!navigator.onLine) return;
    fetch(`/api/health?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.ok && go())
      .catch(() => {});
  }, 15_000);
  const cleanup = () => {
    window.removeEventListener(CONNECTION_BACK_EVENT, go);
    window.removeEventListener('tf-server-ok', go);
    window.removeEventListener('online', onOnline);
    clearInterval(poll);
  };
  window.addEventListener(CONNECTION_BACK_EVENT, go);
  window.addEventListener('tf-server-ok', go);
  window.addEventListener('online', onOnline);
  return () => {
    done = true;
    cleanup();
  };
}

/**
 * Guardado pendiente: `queue()` cuando el guardado fallo por conexion; al volver
 * se vuelve a llamar `save` una sola vez. Si vuelve a fallar, se puede encolar de nuevo.
 */
export function useSaveWhenOnline(save: () => unknown) {
  const [queued, setQueued] = useState(false);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!queued) return;
    return onConnectionBack(() => {
      setQueued(false);
      void saveRef.current();
    });
  }, [queued]);
  return { queued, queue: () => setQueued(true), cancel: () => setQueued(false) };
}

/** Cabecera para que el servidor no cree dos veces lo mismo al reintentar. */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';

/** Llave unica por formulario: la misma en todos sus reintentos. */
export function newIdempotencyKey(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
