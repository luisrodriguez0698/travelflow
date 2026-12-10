'use client';

import { useState } from 'react';
import { CheckCircle2, Crown, Loader2 } from 'lucide-react';
import { toast } from '@/lib/toast';

/** Pide el cambio de plan: al dueño de TravelFlow le llega el aviso. */
export function UpgradeRequestButton({ planId, planName, modulo }: { planId: string; planName: string; modulo?: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');

  const send = async () => {
    setState('busy');
    const res = await fetch('/api/billing/upgrade-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planId, modulo }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && res.status !== 429) {
      setState('idle');
      return toast.error(data.error || 'No se pudo enviar');
    }
    setState('sent');
    toast.success('¡Listo! Te contactaremos para activar tu nuevo plan.');
  };

  if (state === 'sent') {
    return (
      <span className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 px-5 py-3 text-sm font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
        <CheckCircle2 className="h-5 w-5" /> Solicitud enviada: te contactaremos pronto
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={send}
      disabled={state === 'busy'}
      className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 px-5 py-3 text-sm font-bold text-amber-950 shadow-lg shadow-amber-500/30 transition hover:-translate-y-0.5 hover:shadow-xl disabled:opacity-70"
    >
      {state === 'busy' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crown className="h-4 w-4" />}
      Quiero el plan {planName}
    </button>
  );
}
