'use client';

import { useEffect, useState } from 'react';
import { CalendarPlus, Copy, Loader2, RefreshCw } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/lib/toast';

/** Link para ver salidas, regresos y pagos en Google Calendar o el iPhone. */
export function CalendarFeedCard() {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/profile/calendar')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setUrl(d.url))
      .catch(() => setUrl(null));
  }, []);

  const call = async (method: 'POST' | 'DELETE') => {
    setBusy(true);
    try {
      const res = await fetch('/api/profile/calendar', { method });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo actualizar el calendario');
      setUrl(method === 'POST' ? data.url : null);
      if (method === 'POST') toast.success(url ? 'Link nuevo creado. El anterior ya no funciona.' : 'Link listo. Cópialo en tu calendario.');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!url) return;
    await navigator.clipboard.writeText(url).catch(() => undefined);
    toast.success('Link copiado');
  };

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <CalendarPlus className="h-5 w-5 text-blue-500" /> Mi calendario
        </h2>
        <p className="text-sm text-muted-foreground">
          Ve las salidas, regresos, pagos de clientes y fechas límite con proveedores en Google Calendar, el iPhone u Outlook. Se actualiza solo
          cada pocas horas.
        </p>
      </div>

      {url === undefined ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : url ? (
        <div className="space-y-3">
          <div className="flex gap-2">
            <Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
            <Button variant="outline" onClick={copy}>
              <Copy className="mr-2 h-4 w-4" /> Copiar
            </Button>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            <li>
              <b>Google Calendar</b> (en computadora): Otros calendarios → <b>+</b> → Desde URL → pega el link.
            </li>
            <li>
              <b>iPhone</b>: Ajustes → Calendario → Cuentas → Agregar cuenta → Otra → Agregar calendario suscrito.
            </li>
            <li>Este link es personal: quien lo tenga puede ver tu calendario. Si lo compartiste por error, cámbialo.</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => call('POST')} disabled={busy}>
              <RefreshCw className="mr-2 h-3.5 w-3.5" /> Cambiar link
            </Button>
            <Button variant="ghost" size="sm" onClick={() => call('DELETE')} disabled={busy}>
              Desactivar
            </Button>
          </div>
        </div>
      ) : (
        <Button onClick={() => call('POST')} disabled={busy}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Crear mi link de calendario
        </Button>
      )}
    </Card>
  );
}
