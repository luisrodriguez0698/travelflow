'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { changedKeys } from '@/lib/dirty';
import { useUnsavedGuard } from '@/hooks/use-unsaved-guard';

/**
 * Aviso de "cambios sin guardar" para cualquier ventana con formulario, sin
 * marcar campo por campo: al abrir se toma una "foto" del formulario y, si al
 * cerrar (X, Esc, clic afuera o Cancelar) algo cambio, se pregunta antes de
 * descartar.
 *
 * La foto se toma un instante despues de abrir, para que ya tenga los datos que
 * la ventana carga al abrirse (editar). `resetKey`: vuelve a tomar la foto cuando
 * cambia (p. ej. al terminar de cargar datos que llegan despues).
 *
 * Uso:
 *   const g = useDialogGuard(open, form, { busy: saving });
 *   <Dialog open={open} onOpenChange={g.wrap(setOpen)}> ... {g.dialog}
 *   <Button onClick={() => g.guard(() => setOpen(false))}>Cancelar</Button>
 */
export function useDialogGuard<T extends object>(
  open: boolean,
  value: T,
  { busy = false, keys, resetKey }: { busy?: boolean; keys?: readonly (keyof T)[]; resetKey?: unknown } = {}
) {
  const valueRef = useRef(value);
  valueRef.current = value;
  const [snap, setSnap] = useState<T | null>(null);

  useEffect(() => {
    if (!open) {
      setSnap(null);
      return;
    }
    const t = setTimeout(() => setSnap(valueRef.current), 80);
    return () => clearTimeout(t);
  }, [open, resetKey]);

  const count = open && snap ? changedKeys(snap, value, keys).length : 0;
  const { guard, dialog } = useUnsavedGuard(count > 0 && !busy);

  /** Para el onOpenChange de la ventana: abrir pasa directo, cerrar pregunta si hay cambios. */
  const wrap = useCallback((setOpen: (open: boolean) => void) => (next: boolean) => (next ? setOpen(true) : guard(() => setOpen(false))), [guard]);

  return { count, dirty: count > 0, guard, wrap, dialog };
}
