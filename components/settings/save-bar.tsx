'use client';

import { CircleDot, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SaveButton, useSavedFlash } from '@/components/ui/save-button';
import { cn } from '@/lib/utils';

interface SaveBarProps {
  dirty: boolean;
  saving: boolean;
  savedAt: number | null;
  onSave: () => void;
  onDiscard: () => void;
  message?: string;
}

/**
 * Barra flotante abajo: aparece en cuanto hay cambios sin guardar y confirma
 * «Cambios guardados» al terminar. Una sola forma de guardar en Configuracion.
 */
export function SaveBar({ dirty, saving, savedAt, onSave, onDiscard, message = 'Tienes cambios sin guardar' }: SaveBarProps) {
  const flash = useSavedFlash(savedAt);
  const visible = dirty || saving || flash;

  return (
    <div
      aria-hidden={!visible}
      className={cn(
        'pointer-events-none sticky bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-20 mt-6 flex justify-center transition-all duration-300',
        visible ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
      )}
    >
      <div
        className={cn(
          'niix-float flex w-full max-w-2xl items-center gap-3 rounded-2xl border bg-card/95 px-4 py-3 backdrop-blur',
          visible && 'pointer-events-auto',
          !dirty && flash && 'border-emerald-300 dark:border-emerald-800'
        )}
      >
        {dirty || saving ? (
          <>
            <CircleDot className="h-4 w-4 shrink-0 animate-pulse text-amber-500" />
            <p className="min-w-0 flex-1 truncate text-sm font-medium">{message}</p>
            <Button variant="ghost" size="sm" onClick={onDiscard} disabled={saving} tabIndex={visible ? 0 : -1}>
              Descartar
            </Button>
            <SaveButton size="sm" saving={saving} onClick={onSave} tabIndex={visible ? 0 : -1} />
          </>
        ) : (
          <>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
              <Check className="h-3.5 w-3.5" />
            </span>
            <p className="flex-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">Cambios guardados</p>
          </>
        )}
      </div>
    </div>
  );
}
