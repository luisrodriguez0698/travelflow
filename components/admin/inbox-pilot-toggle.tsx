'use client';

import { useState } from 'react';
import { Inbox } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/lib/toast';

/** Interruptor del panel: Bandeja (WhatsApp/FB/IG) para esta agencia aunque no este abierta para todas. */
export function InboxPilotToggle({ tenantId, initial, forAll }: { tenantId: string; initial: boolean; forAll: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);

  const change = async (v: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}/inbox`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: v }),
      });
      if (!res.ok) return toast.error('No se pudo guardar');
      setOn(v);
      toast.success(v ? 'Bandeja activada para esta agencia' : 'Bandeja quitada a esta agencia');
    } finally {
      setBusy(false);
    }
  };

  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-sm">
      <span className="flex items-start gap-2">
        <Inbox className="mt-0.5 h-4 w-4 text-emerald-600" />
        <span>
          <b className="block">Bandeja WhatsApp, Facebook e Instagram (piloto)</b>
          <span className="text-xs text-muted-foreground">
            {forAll
              ? 'Ahora la Bandeja está abierta para todas las agencias según su plan. Esto se la da a esta agencia aunque su plan no la incluya.'
              : 'La Bandeja está en piloto: solo la ven las agencias con esto encendido. Incluye «Enviar WhatsApp desde NIIX».'}
          </span>
        </span>
      </span>
      <Switch checked={on} onCheckedChange={change} disabled={busy} />
    </label>
  );
}
