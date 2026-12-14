'use client';

import { CloudOff, X } from 'lucide-react';

/** Aviso: se perdio la conexion al guardar; se guardara solo al volver. */
export function PendingSaveBanner({ queued, what, onCancel }: { queued: boolean; what: string; onCancel: () => void }) {
  if (!queued) return null;
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 animate-in fade-in slide-in-from-top-1 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100"
    >
      <CloudOff className="h-4 w-4 shrink-0 animate-pulse" />
      <p className="min-w-0 flex-1">
        <b>Sin conexión.</b> Tu {what} está a salvo en este equipo y se guardará sola en cuanto vuelva el internet. Puedes seguir editando.
      </p>
      <button type="button" onClick={onCancel} className="shrink-0 rounded p-1 hover:bg-amber-200/60 dark:hover:bg-amber-500/20" title="No guardar automáticamente">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
