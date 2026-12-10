'use client';

import { useState } from 'react';
import { Crown, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/lib/toast';

/** Subir de plan al momento (con confirmacion). El precio nuevo se cobra desde el proximo pago. */
export function SelfUpgradeButton({ planId, planName, priceText }: { planId: string; planName: string; priceText: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/billing/change-plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ planId }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'No se pudo cambiar el plan');
        return;
      }
      toast.success(`¡Listo! Ya tienes el plan ${planName}.`);
      // Relee la sesion para que aparezca todo lo nuevo
      window.location.href = '/session-refresh?to=%2Fdashboard';
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 px-5 py-3 text-sm font-bold text-amber-950 shadow-lg shadow-amber-500/30 transition hover:-translate-y-0.5 hover:shadow-xl"
      >
        <Crown className="h-4 w-4" /> Cambiar a {planName} ahora
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Crown className="h-5 w-5 text-amber-500" /> Cambiar al plan {planName}
            </DialogTitle>
            <DialogDescription>
              Todo lo del plan {planName} se activa en este momento. Desde tu próximo pago tu plan costará <b>{priceText}</b>. Hoy no se te cobra nada extra.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={confirm} disabled={busy} className="bg-amber-500 text-amber-950 hover:bg-amber-400">
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Sí, cambiar mi plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
