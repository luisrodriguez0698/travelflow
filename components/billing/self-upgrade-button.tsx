'use client';

import { useState } from 'react';
import { Crown, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
// En celular se abre como panel desde abajo (no se corta ni esconde el boton)
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';

interface Preview {
  dueNow: number;
  currency: string;
  nextChargeAt: string | null;
  prorationDate: number | null;
  viaStripe: boolean;
  newPriceText: string;
}

const money = (n: number, currency: string) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
const longDate = (d: string) => new Date(d).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Subir de plan al momento. Antes de confirmar se muestra lo que Stripe cobra hoy
 * (la parte proporcional de los dias que faltan); si la tarjeta no pasa, no cambia nada.
 */
export function SelfUpgradeButton({ planId, planName, priceText }: { planId: string; planName: string; priceText: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const openDialog = () => {
    setOpen(true);
    setPreview(null);
    setPreviewError(null);
    fetch(`/api/billing/change-plan?planId=${encodeURIComponent(planId)}`)
      .then((r) => r.json().then((b) => ({ ok: r.ok, b })))
      .then(({ ok, b }) => (ok ? setPreview(b) : setPreviewError(b?.error || 'No se pudo calcular el cobro')))
      .catch(() => setPreviewError('No se pudo calcular el cobro'));
  };

  const confirm = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/billing/change-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId, prorationDate: preview?.prorationDate ?? null }),
      });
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

  const nextPrice = preview?.newPriceText ?? priceText;
  const charges = !!preview?.viaStripe && preview.dueNow > 0;

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 px-5 py-3 text-sm font-bold text-amber-950 shadow-lg shadow-amber-500/30 transition hover:-translate-y-0.5 hover:shadow-xl"
      >
        <Crown className="h-4 w-4" /> Cambiar a {planName} ahora
      </button>
      <Dialog open={open} onOpenChange={(v) => !busy && setOpen(v)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Crown className="h-5 w-5 text-amber-500" /> Cambiar al plan {planName}
            </DialogTitle>
            <DialogDescription>Todo lo del plan {planName} se activa en cuanto confirmes.</DialogDescription>
          </DialogHeader>

          {previewError ? (
            <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{previewError}</p>
          ) : !preview ? (
            <div className="flex items-center gap-2 rounded-xl border bg-muted/40 p-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Calculando tu cobro…
            </div>
          ) : (
            <div className="space-y-2 rounded-xl border bg-muted/40 p-4 text-sm">
              {charges ? (
                <>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-muted-foreground">Hoy se cobra</span>
                    <span className="text-xl font-bold">{money(preview.dueNow, preview.currency)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Es solo la diferencia por los días que faltan de tu periodo actual, a tu tarjeta registrada.</p>
                </>
              ) : (
                <p className="font-medium">Hoy no se te cobra nada extra.</p>
              )}
              <div className="flex items-baseline justify-between gap-3 border-t pt-2">
                <span className="text-muted-foreground">{preview.nextChargeAt ? `Desde el ${longDate(preview.nextChargeAt)}` : 'Desde tu próximo pago'}</span>
                <span className="font-semibold">{nextPrice}</span>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={confirm} disabled={busy || !preview} className="bg-amber-500 text-amber-950 hover:bg-amber-400">
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {charges && preview ? `Pagar ${money(preview.dueNow, preview.currency)} y cambiar` : 'Sí, cambiar mi plan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
