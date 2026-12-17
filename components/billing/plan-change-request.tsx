'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, CheckCircle2, Loader2, Repeat } from 'lucide-react';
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
import { cn } from '@/lib/utils';

export interface PlanOption {
  id: string;
  name: string;
  priceText: string;
  /** true = mas caro que el actual (se sube al momento, con cobro proporcional) */
  up: boolean;
}

const fmt = (d: string) => new Date(d).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * "Cambiar de plan" desde Mi plan. Subir lleva a la pantalla de subir (con cobro
 * proporcional). Bajar nunca es automatico: queda como solicitud y se aplica al
 * terminar el periodo que ya pago (sin reembolsos).
 */
export function PlanChangeRequest({ plans, periodEnd }: { plans: PlanOption[]; periodEnd: string | null }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<PlanOption | null>(null);
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');

  const send = async () => {
    if (!picked) return;
    setState('busy');
    const res = await fetch('/api/billing/upgrade-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planId: picked.id, note: note.trim() || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && res.status !== 429) {
      setState('idle');
      toast.error(data.error || 'No se pudo enviar');
      return;
    }
    setState('sent');
    toast.success('Solicitud enviada. Te confirmamos el cambio por aquí.');
  };

  return (
    <>
      <button type="button" onClick={() => { setOpen(true); setState('idle'); setPicked(null); setNote(''); }} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground hover:underline">
        <Repeat className="h-4 w-4" /> Cambiar de plan
      </button>
      <Dialog open={open} onOpenChange={(v) => state !== 'busy' && setOpen(v)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cambiar de plan</DialogTitle>
            <DialogDescription>Elige el plan que quieres.</DialogDescription>
          </DialogHeader>

          {state === 'sent' ? (
            <p className="flex items-start gap-2 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
              <span>
                Recibimos tu solicitud para pasar a <b>{picked?.name}</b>. Conservas todo lo de tu plan actual
                {periodEnd ? ` hasta el ${fmt(periodEnd)}` : ' hasta que termine tu periodo pagado'}; te avisamos cuando quede aplicado.
              </span>
            </p>
          ) : (
            <>
              <div className="grid gap-2">
                {plans.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPicked(p)}
                    className={cn(
                      'flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors',
                      picked?.id === p.id ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-muted/50'
                    )}
                  >
                    <span className="flex items-center gap-2 font-medium">
                      {p.up ? <ArrowUp className="h-4 w-4 text-emerald-500" /> : <ArrowDown className="h-4 w-4 text-amber-500" />}
                      {p.name}
                    </span>
                    <span className="text-sm text-muted-foreground">{p.priceText}</span>
                  </button>
                ))}
              </div>

              {picked?.up && (
                <p className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
                  Subir de plan se activa al momento: antes de confirmar verás lo que se cobra hoy (solo la diferencia por los días que faltan).
                </p>
              )}
              {picked && !picked.up && (
                <div className="space-y-2">
                  <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                    Bajar de plan se aplica al terminar el periodo que ya pagaste{periodEnd ? ` (${fmt(periodEnd)})` : ''}. Hasta entonces conservas todo lo de tu plan actual. Las secciones que no vengan en {picked.name} se ocultan, pero tu información no se borra.
                  </p>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={300}
                    rows={2}
                    placeholder="¿Algo que debamos saber? (opcional)"
                    className="w-full resize-none rounded-xl border bg-background px-3 py-2 text-sm outline-none ring-primary/30 focus:ring-2"
                  />
                </div>
              )}
            </>
          )}

          <DialogFooter>
            {state === 'sent' ? (
              <Button onClick={() => setOpen(false)}>Listo</Button>
            ) : picked?.up ? (
              <Button asChild>
                <Link href={`/mejorar?plan=${encodeURIComponent(picked.id)}`}>Continuar</Link>
              </Button>
            ) : (
              <Button onClick={send} disabled={!picked || state === 'busy'}>
                {state === 'busy' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Solicitar cambio
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
