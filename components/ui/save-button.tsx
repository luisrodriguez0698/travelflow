'use client';

import { useEffect, useState } from 'react';
import { Check, Loader2, Save } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const FLASH_MS = 2200;

/** true durante unos segundos despues de cada guardado (savedAt = Date.now() al guardar). */
export function useSavedFlash(savedAt: number | null | undefined) {
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!savedAt) return;
    setFlash(true);
    const t = setTimeout(() => setFlash(false), FLASH_MS);
    return () => clearTimeout(t);
  }, [savedAt]);
  return flash;
}

interface SaveButtonProps extends ButtonProps {
  saving: boolean;
  /** Date.now() del ultimo guardado exitoso: muestra «Guardado» un momento. */
  savedAt?: number | null;
  savingLabel?: string;
  savedLabel?: string;
  icon?: React.ReactNode;
}

/**
 * Boton de guardar con estados claros: Guardar → Guardando… → ✓ Guardado.
 * Asi siempre se nota que el cambio quedo.
 */
export function SaveButton({
  saving,
  savedAt,
  savingLabel = 'Guardando…',
  savedLabel = 'Guardado',
  icon,
  children = 'Guardar',
  className,
  disabled,
  ...props
}: SaveButtonProps) {
  const flash = useSavedFlash(savedAt);
  const showSaved = flash && !saving;
  return (
    <Button
      {...props}
      disabled={disabled || saving}
      aria-live="polite"
      className={cn(
        'min-w-[7.5rem] transition-colors',
        showSaved && 'bg-emerald-600 text-white hover:bg-emerald-600 disabled:opacity-100',
        className
      )}
    >
      {saving ? (
        <>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          {savingLabel}
        </>
      ) : showSaved ? (
        <>
          <Check className="mr-2 h-4 w-4 animate-in zoom-in-50 duration-300" />
          {savedLabel}
        </>
      ) : (
        <>
          {icon ?? <Save className="mr-2 h-4 w-4" />}
          {children}
        </>
      )}
    </Button>
  );
}

/**
 * Avisa al padre si hay cambios sin guardar. Sirve en componentes que calculan
 * «dirty» despues de un return temprano, donde no se puede usar un hook.
 */
export function DirtyReporter({ dirty, onChange }: { dirty: boolean; onChange?: (dirty: boolean) => void }) {
  useEffect(() => {
    onChange?.(dirty);
  }, [dirty, onChange]);
  useEffect(() => () => onChange?.(false), [onChange]);
  return null;
}
