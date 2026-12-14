'use client';

import { useState } from 'react';
import { PlugZap } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/lib/toast';

/** Interruptor del panel: la agencia ve el boton "Conectar con Facebook" (un clic) en Bandeja › Conexiones. */
export function MetaOneClickToggle({ tenantId, initial }: { tenantId: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);

  const change = async (v: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}/meta-one-click`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: v }),
      });
      if (!res.ok) return toast.error('No se pudo guardar');
      setOn(v);
      toast.success(v ? 'Conexión con un clic activada' : 'Conexión con un clic quitada');
    } finally {
      setBusy(false);
    }
  };

  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-sm">
      <span className="flex items-start gap-2">
        <PlugZap className="mt-0.5 h-4 w-4 text-[#0866FF]" />
        <span>
          <b className="block">Conectar WhatsApp / Facebook con un clic (piloto)</b>
          <span className="text-xs text-muted-foreground">
            Mientras la app de Meta esté en desarrollo, actívalo solo si sus usuarios ya son evaluadores de la app NIIX en Meta. Sin esto, la agencia conecta con IDs.
          </span>
        </span>
      </span>
      <Switch checked={on} onCheckedChange={change} disabled={busy} />
    </label>
  );
}
