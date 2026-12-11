'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { Eye, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/lib/toast';

/** "Ver como la agencia" (solo lectura). Solo se activa si la agencia dio permiso. */
export function ViewAsButton({ tenantId, allowedUntil, compact = false }: { tenantId: string; allowedUntil: string | null; compact?: boolean }) {
  const { update } = useSession();
  const [busy, setBusy] = useState(false);
  const allowed = Boolean(allowedUntil && new Date(allowedUntil) > new Date());

  const start = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}/view-as`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo entrar');
      const session = await update({ viewAs: tenantId });
      if ((session?.user as { viewAs?: string | null } | undefined)?.viewAs !== tenantId) {
        return toast.error('No se pudo entrar. Revisa que tengas la verificación en dos pasos y que el permiso siga vigente.');
      }
      window.location.href = '/dashboard';
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      variant="outline"
      size={compact ? 'sm' : 'default'}
      className={compact ? 'h-7 rounded-full px-2.5 text-xs' : undefined}
      onClick={start}
      disabled={!allowed || busy}
      title={allowed ? 'Ver la cuenta tal como la ve la agencia (solo lectura)' : 'La agencia no ha dado permiso (Configuración › Soporte de NIIX)'}
    >
      {busy ? <Loader2 className={compact ? 'mr-1 h-3.5 w-3.5 animate-spin' : 'mr-2 h-4 w-4 animate-spin'} /> : <Eye className={compact ? 'mr-1 h-3.5 w-3.5' : 'mr-2 h-4 w-4'} />}
      {compact ? 'Ver como agencia' : allowed ? 'Ver como la agencia' : 'Ver como la agencia (sin permiso)'}
    </Button>
  );
}
