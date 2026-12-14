'use client';

import { useCallback, useEffect, useState } from 'react';
import { signOut } from 'next-auth/react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { Laptop, Loader2, LogOut, MapPin, ShieldCheck, Smartphone, Tablet } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

interface SessionRow {
  id: string;
  kind: 'mobile' | 'tablet' | 'desktop';
  os: string;
  browser: string;
  ip: string | null;
  location: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

const ICONS = { mobile: Smartphone, tablet: Tablet, desktop: Laptop } as const;

const ago = (iso: string) => formatDistanceToNow(new Date(iso), { addSuffix: true, locale: es });

/** Mis sesiones abiertas: ver en que equipos estoy dentro y cerrar las que no reconozca. */
export function SessionsCard() {
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [tracked, setTracked] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/profile/sessions', { cache: 'no-store' }).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    setSessions(data?.sessions ?? []);
    setTracked(data?.tracked !== false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const closeOne = async (s: SessionRow) => {
    setBusy(s.id);
    // Se quita al instante; si falla, regresa
    const prev = sessions;
    setSessions((list) => list?.filter((x) => x.id !== s.id) ?? null);
    const res = await fetch(`/api/profile/sessions?id=${encodeURIComponent(s.id)}`, { method: 'DELETE' }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      setSessions(prev);
      return toast.error((await res?.json().catch(() => null))?.error ?? 'No se pudo cerrar esa sesión');
    }
    toast.success(`Sesión cerrada en ${s.browser} · ${s.os}`);
  };

  const closeOthers = async () => {
    setBusy('others');
    const res = await fetch('/api/profile/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ others: true }),
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) return toast.error('No se pudieron cerrar las sesiones');
    toast.success('Listo: solo sigues dentro en este equipo');
    void load();
  };

  const closeAll = async () => {
    setBusy('all');
    const res = await fetch('/api/profile/sessions', { method: 'POST' }).catch(() => null);
    if (!res?.ok) {
      setBusy(null);
      return toast.error('No se pudieron cerrar las sesiones');
    }
    signOut({ callbackUrl: '/login?changed=1' });
  };

  const others = sessions?.filter((s) => !s.current).length ?? 0;

  return (
    <Card className="p-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <ShieldCheck className="h-5 w-5 text-emerald-500" /> Sesiones abiertas
          </h2>
          <p className="text-sm text-muted-foreground">Equipos donde tu cuenta está abierta. Si ves uno que no reconoces, ciérralo y cambia tu contraseña.</p>
        </div>
      </div>

      <div className="mt-4 divide-y rounded-xl border">
        {sessions === null ? (
          <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
          </div>
        ) : sessions.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            {tracked ? 'No hay otras sesiones abiertas.' : 'Esta sesión es anterior al registro de equipos. Cierra sesión y vuelve a entrar para ver la lista.'}
          </p>
        ) : (
          sessions.map((s) => {
            const Icon = ICONS[s.kind];
            return (
              <div key={s.id} className={cn('flex items-center gap-3 p-3', s.current && 'bg-emerald-50/60 dark:bg-emerald-500/5')}>
                <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', s.current ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-muted text-muted-foreground')}>
                  <Icon className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {s.browser} · {s.os}
                    {s.current && <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">Este equipo</span>}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    {s.location && (
                      <span className="inline-flex items-center gap-0.5">
                        <MapPin className="h-3 w-3" /> {s.location}
                      </span>
                    )}
                    <span>{s.current ? 'Activa ahora' : `Activa ${ago(s.lastSeenAt)}`}</span>
                    <span>· Entró {ago(s.createdAt)}</span>
                  </p>
                </div>
                {!s.current && (
                  <Button size="sm" variant="ghost" className="shrink-0 text-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-500/10" disabled={busy === s.id} onClick={() => closeOne(s)}>
                    {busy === s.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
                    <span className="ml-1.5 hidden sm:inline">Cerrar</span>
                  </Button>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
        {tracked && others > 0 && (
          <Button variant="outline" onClick={closeOthers} disabled={busy !== null}>
            {busy === 'others' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Cerrar las demás ({others})
          </Button>
        )}
        <Button variant="outline" className="text-red-600" onClick={closeAll} disabled={busy !== null}>
          {busy === 'all' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          Cerrar en todos los equipos (incluido este)
        </Button>
      </div>
    </Card>
  );
}
