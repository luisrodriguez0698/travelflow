'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Headset, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from '@/lib/toast';

// Ventanas cortas a proposito: el permiso es para resolver una duda, no para dejarlo abierto
const OPTIONS = [
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hora' },
  { minutes: 180, label: '3 horas' },
  { minutes: 360, label: '6 horas' },
];

const fmt = (d: string) => format(new Date(d), "d 'de' MMMM, HH:mm", { locale: es });

/** La agencia autoriza a soporte de NIIX a ver su cuenta (solo lectura) por un tiempo. */
export function SupportAccessCard() {
  const [until, setUntil] = useState<string | null | undefined>(undefined);
  const [visits, setVisits] = useState<{ userName: string; createdAt: string }[]>([]);
  const [busy, setBusy] = useState(false);

  const load = () =>
    fetch('/api/settings/support-access')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setUntil(d.until);
        setVisits(d.visits ?? []);
      })
      .catch(() => setUntil(null));

  useEffect(() => {
    load();
  }, []);

  const grant = async (minutes: number) => {
    setBusy(true);
    try {
      const res = await fetch('/api/settings/support-access', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minutes }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      setUntil(data.until);
      toast.success('Listo: soporte ya puede ver tu cuenta');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/settings/support-access', { method: 'DELETE' });
      if (!res.ok) return toast.error('No se pudo quitar el permiso');
      setUntil(null);
      toast.success('Permiso quitado');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <Headset className="h-5 w-5 text-blue-500" /> Soporte de NIIX
        </h2>
        <p className="text-sm text-muted-foreground">
          Si necesitas ayuda, da permiso para que soporte vea tu cuenta tal como tú la ves, <b>solo para mirar</b>: no puede guardar, borrar ni
          cambiar nada, y nunca le das tu contraseña. Mientras te ve, verás su cursor en morado y en qué pantalla está, y soporte verá el tuyo: así te puede señalar justo dónde hacer clic. Cada visita queda registrada aquí y en tu bitácora.
        </p>
      </div>

      {until === undefined ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : until ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-200">
          <span>
            Permiso activo hasta el <b>{fmt(until)}</b>.
          </span>
          <Button variant="outline" size="sm" onClick={revoke} disabled={busy}>
            Quitar permiso ahora
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Dar permiso por:</span>
          {OPTIONS.map((o) => (
            <Button key={o.minutes} variant="outline" size="sm" onClick={() => grant(o.minutes)} disabled={busy}>
              {o.label}
            </Button>
          ))}
        </div>
      )}

      {visits.length > 0 && (
        <div className="space-y-1 text-xs text-muted-foreground">
          <p className="font-semibold uppercase tracking-wide">Últimas visitas de soporte</p>
          {visits.map((v) => (
            <p key={v.createdAt}>
              {fmt(v.createdAt)} · {v.userName}
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}
