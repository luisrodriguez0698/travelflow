'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ExternalLink, Loader2, MonitorPlay, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/lib/toast';

/** Crear, reiniciar o quitar la agencia de demostracion (boton "Ver demo" de la pagina principal). */
export function DemoControl({ createdAt }: { createdAt: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<'reset' | 'delete' | null>(null);

  const run = async (kind: 'reset' | 'delete') => {
    setBusy(kind);
    try {
      const res = await fetch('/api/admin/demo', { method: kind === 'reset' ? 'POST' : 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo completar');
      toast.success(kind === 'reset' ? 'Demostración lista' : 'Demostración quitada');
      router.refresh();
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="space-y-3">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <MonitorPlay className="h-5 w-5 text-primary" /> Demostración
        </h2>
        <p className="text-sm text-muted-foreground">
          Una agencia de ejemplo con datos ficticios. Si existe, la página principal muestra el botón «Ver demo». Es de solo lectura y sus datos se renuevan solos cada día.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-5">
        <p className="flex-1 text-sm">
          {createdAt ? (
            <>
              <b className="text-emerald-600">Activa.</b> Datos del {new Date(createdAt).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}.
            </>
          ) : (
            <span className="text-muted-foreground">No hay demostración creada.</span>
          )}
        </p>
        <Button onClick={() => run('reset')} disabled={busy !== null}>
          {busy === 'reset' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-2 h-4 w-4" />}
          {createdAt ? 'Reiniciar datos' : 'Crear demostración'}
        </Button>
        {createdAt && (
          <>
            <Button variant="outline" asChild>
              <a href="/demo" target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-2 h-4 w-4" /> Probar
              </a>
            </Button>
            <Button variant="outline" className="text-red-600" onClick={() => run('delete')} disabled={busy !== null}>
              {busy === 'delete' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              Quitar
            </Button>
          </>
        )}
      </div>
      {createdAt && <p className="text-xs text-muted-foreground">Ojo: «Probar» cierra tu sesión en este navegador (entras como la demo). Ábrelo en una ventana de incógnito.</p>}
    </section>
  );
}
