'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { Eye, Loader2, LogOut } from 'lucide-react';

/** Franja fija mientras soporte ve una agencia: recuerda que es solo lectura y permite salir. */
export function ViewAsBanner({ tenantId, name }: { tenantId: string; name: string }) {
  const { update } = useSession();
  const [busy, setBusy] = useState(false);

  const exit = async () => {
    setBusy(true);
    await update({ viewAs: null }).catch(() => undefined);
    window.location.href = `/admin/agencias/${tenantId}`;
  };

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/40 bg-violet-600 px-4 py-2.5 text-sm text-white shadow-lg">
      <span className="flex items-center gap-2">
        <Eye className="h-4 w-4 shrink-0" />
        Estás viendo la cuenta de <b>{name}</b> en modo solo lectura. Nada se guarda.
      </span>
      <button type="button" onClick={exit} disabled={busy} className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 font-semibold hover:bg-white/25">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
        Salir y volver al panel
      </button>
    </div>
  );
}
