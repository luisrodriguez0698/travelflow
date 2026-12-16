'use client';

import { useState } from 'react';
import { Banknote, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/lib/toast';

/** Crea (o reactiva) la caja de efectivo de quien esta usando NIIX. */
export async function createMyCashBox(): Promise<string | null> {
  const res = await fetch('/api/cash', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'myBox' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    toast.error(data.error || 'No se pudo crear tu caja');
    return null;
  }
  return typeof data.id === 'string' ? data.id : null;
}

export function CreateCashBoxButton({ onCreated, className }: { onCreated: (id: string) => void; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const id = await createMyCashBox();
        setBusy(false);
        if (id) {
          toast.success('Tu caja de efectivo está lista');
          onCreated(id);
        }
      }}
    >
      {busy ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Banknote className="w-4 h-4 mr-1.5" />}
      Crear mi caja de efectivo
    </Button>
  );
}
