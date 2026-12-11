'use client';

import { useState } from 'react';
import { Plane } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/lib/toast';

/** Interruptor del panel: esta agencia puede usar la invitacion "pase de abordar". */
export function ExclusiveInvitationToggle({ tenantId, initial }: { tenantId: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);

  const change = async (v: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}/exclusive-invitation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: v }),
      });
      if (!res.ok) return toast.error('No se pudo guardar');
      setOn(v);
      toast.success(v ? 'Invitación pase de abordar activada' : 'Invitación pase de abordar quitada');
    } finally {
      setBusy(false);
    }
  };

  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-sm">
      <span className="flex items-start gap-2">
        <Plane className="mt-0.5 h-4 w-4 text-sky-500" />
        <span>
          <b className="block">Invitación pase de abordar (exclusiva)</b>
          <span className="text-xs text-muted-foreground">Lleva el logo y las fotos de Entre Nubes. Actívala solo para esa agencia.</span>
        </span>
      </span>
      <Switch checked={on} onCheckedChange={change} disabled={busy} />
    </label>
  );
}
