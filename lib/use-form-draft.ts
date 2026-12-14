'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { toast } from '@/lib/toast';

// Borrador automatico de formularios (cotizacion, venta...): se guarda en
// localStorage mientras escribes y se restaura al volver, aunque recargues o
// navegues a otra pagina. Solo vive en este navegador y por usuario.

const PREFIX = 'tf-draft:';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

interface Stored<T> { v: 1; at: number; data: T }

function revive(_key: string, value: unknown): unknown {
  return typeof value === 'string' && ISO_DATE.test(value) ? new Date(value) : value;
}

function read<T>(key: string): Stored<T> | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw, revive) as Stored<T>;
    if (parsed?.v !== 1 || typeof parsed.at !== 'number' || Date.now() - parsed.at > MAX_AGE_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** Borra los borradores vencidos de cualquier formulario. */
function sweep() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX)) read(k);
    }
  } catch { /* sin acceso a localStorage */ }
}

interface Options<T> {
  /** Contexto del borrador, p. ej. `quotation:lead_123`. null = aun no listo. */
  scope: string | null;
  /** Estado actual del formulario (debe ser serializable a JSON). */
  value: T;
  /** Aplica un borrador guardado al formulario. */
  restore: (data: T) => void;
  /** true si el formulario sigue vacio (no se guarda nada). */
  isEmpty: (data: T) => boolean;
  /** false = no restaurar (p. ej. vienes de una plantilla). Se sigue guardando. */
  allowRestore?: boolean;
}

export function useFormDraft<T>({ scope, value, restore, isEmpty, allowRestore = true }: Options<T>) {
  const { data: session, status } = useSession();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const key = scope && userId ? `${PREFIX}${userId}:${scope}` : null;

  const [savedAt, setSavedAt] = useState<number | null>(null);
  const ready = useRef(false);
  const skipNext = useRef(false);
  const restoreRef = useRef(restore);
  restoreRef.current = restore;

  const discard = useCallback(() => {
    if (key) try { localStorage.removeItem(key); } catch { /* ignore */ }
    setSavedAt(null);
  }, [key]);

  // Restaurar una sola vez, cuando ya sabemos quien es el usuario.
  useEffect(() => {
    // Espera a tener usuario y contexto (p. ej. una edicion que aun carga)
    if (ready.current || status === 'loading' || !key) return;
    ready.current = true;
    sweep();
    const stored = allowRestore ? read<T>(key) : null;
    if (!stored) return;
    skipNext.current = true;
    restoreRef.current(stored.data);
    setSavedAt(stored.at);
    toast('Recuperamos tu borrador', {
      description: 'El formulario quedo como lo dejaste.',
      action: {
        label: 'Empezar de cero',
        onClick: () => {
          try { localStorage.removeItem(key); } catch { /* ignore */ }
          window.location.reload();
        },
      },
    });
  }, [key, status, allowRestore]);

  // Guardar con debounce cada vez que cambia el formulario.
  useEffect(() => {
    if (!ready.current || !key) return;
    if (skipNext.current) { skipNext.current = false; return; }
    const t = setTimeout(() => {
      try {
        if (isEmpty(value)) {
          localStorage.removeItem(key);
          setSavedAt(null);
          return;
        }
        const at = Date.now();
        localStorage.setItem(key, JSON.stringify({ v: 1, at, data: value } satisfies Stored<T>));
        setSavedAt(at);
      } catch { /* cuota llena o modo privado: el formulario sigue funcionando */ }
    }, 600);
    return () => clearTimeout(t);
    // isEmpty es una funcion pura de la pagina
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, value]);

  return { savedAt, discard };
}
