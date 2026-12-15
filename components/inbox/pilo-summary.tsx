'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { motion } from 'framer-motion';
import { CalendarSearch, ClipboardList, FileText, ListChecks, Loader2, MessageSquareText, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogDescription, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog';
import { PlaneMascot } from '@/components/plane-mascot';
import { TypingDots } from './typing-preview';
import { setPiloAiStatus, type PiloAiStatus } from '@/lib/use-pilo-ai';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import type { PiloSummary } from '@/lib/pilo-summary';

interface Saved {
  summary: PiloSummary | null;
  at: string | null;
  newMessages: number;
  /** Etapas de la agencia (configurables en Configuracion → Instrucciones para Pilo) */
  stages: string[];
}


const FIELDS: { key: keyof PiloSummary['datos']; label: string }[] = [
  { key: 'destino', label: 'Destino' },
  { key: 'fechas', label: 'Fechas' },
  { key: 'personas', label: 'Personas' },
  { key: 'origen', label: 'Sale de' },
  { key: 'presupuesto', label: 'Presupuesto' },
  { key: 'preferencias', label: 'Preferencias' },
];

/** Resumen de Pilo de un chat: para tener contexto en segundos y saber que cotizar. */
export function PiloSummaryDialog({
  conversationId,
  open,
  onOpenChange,
  onUseMessage,
  onQuote,
}: {
  conversationId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Poner un mensaje en la caja de texto (el agente lo revisa y lo envia) */
  onUseMessage?: (text: string) => void;
  /** Ir a cotizar con este cliente */
  onQuote?: () => void;
}) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const forId = useRef(conversationId);

  const generate = useCallback(async () => {
    setWorking(true);
    setError(null);
    const id = conversationId;
    try {
      const res = await fetch(`/api/inbox/conversations/${id}/summary`, { method: 'POST' });
      const body = await res.json().catch(() => null);
      if (forId.current !== id) return;
      if (!res.ok) {
        setError(body?.error ?? 'Pilo no pudo hacer el resumen');
        return;
      }
      setSaved(body.saved);
      if (body.status) setPiloAiStatus(body.status as PiloAiStatus);
    } catch {
      if (forId.current === id) setError('Sin conexión: Pilo no pudo hacer el resumen');
    } finally {
      if (forId.current === id) setWorking(false);
    }
  }, [conversationId]);

  // Al abrir: el guardado sale gratis y al instante; si no hay, Pilo lo hace
  useEffect(() => {
    forId.current = conversationId;
    if (!open) return;
    let alive = true;
    setLoading(true);
    setError(null);
    fetch(`/api/inbox/conversations/${conversationId}/summary`, { cache: 'no-store' })
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => null) }))
      .then(({ ok, body }) => {
        if (!alive) return;
        if (!ok) return setError(body?.error ?? 'No se pudo cargar el resumen');
        setSaved(body.saved);
        if (!body.saved?.summary) void generate();
      })
      .catch(() => alive && setError('Sin conexión'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [open, conversationId, generate]);

  const s = saved?.summary;
  const stages = saved?.stages ?? [];
  const stepIndex = s ? stages.indexOf(s.etapa) : -1;
  const use = (text: string) => {
    onUseMessage?.(text);
    onOpenChange(false);
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="max-h-[88vh] max-w-2xl gap-0 overflow-hidden p-0">
        {/* Encabezado */}
        <div className="flex items-center gap-3 border-b bg-gradient-to-r from-sky-50 via-background to-blue-50 px-5 py-4 dark:from-sky-500/10 dark:to-blue-500/10">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white shadow-sm">
            <PlaneMascot size={34} mood={working ? 'happy' : 'wave'} />
          </span>
          <div className="min-w-0 flex-1">
            <ResponsiveDialogTitle className="text-base">Resumen de Pilo</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="text-xs">
              {working
                ? 'Leyendo todo el chat…'
                : saved?.at
                  ? `Hecho ${formatDistanceToNow(new Date(saved.at), { addSuffix: true, locale: es })} · lo ve todo el equipo`
                  : 'Qué busca, qué falta y en qué va la plática'}
            </ResponsiveDialogDescription>
          </div>
          {s && !working && (
            <Button size="sm" variant="ghost" className="h-8 gap-1.5 text-xs" onClick={generate} title="Pilo vuelve a leer el chat (usa 1 uso)">
              <RefreshCw className="h-3.5 w-3.5" /> Actualizar
            </Button>
          )}
        </div>

        <div className="max-h-[calc(88vh-9rem)] overflow-y-auto">
          {saved && saved.newMessages > 0 && !working && (
            <button
              type="button"
              onClick={generate}
              className="flex w-full items-center gap-2 border-b bg-amber-50 px-5 py-2 text-left text-xs text-amber-900 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-100"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">
                Llegaron {saved.newMessages} mensaje{saved.newMessages === 1 ? '' : 's'} después de este resumen
              </span>
              <span className="font-semibold">Actualizar</span>
            </button>
          )}

          {(loading || working) && !s && (
            <div className="flex flex-col items-center gap-3 px-5 py-14 text-center text-sm text-muted-foreground">
              <PlaneMascot size={56} mood="happy" />
              <span className="flex items-center gap-2">
                <TypingDots /> Pilo está leyendo todo el chat…
              </span>
            </div>
          )}

          {error && !working && (
            <div className="space-y-3 px-5 py-10 text-center">
              <p className="text-sm text-muted-foreground">{error}</p>
              <Button size="sm" variant="outline" onClick={generate}>
                Intentar de nuevo
              </Button>
            </div>
          )}

          {s && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: working ? 0.5 : 1, y: 0 }} transition={{ duration: 0.3 }} className="space-y-5 px-5 py-4">
              {/* Resumen + etapa */}
              <section className="space-y-3">
                <p className="text-sm leading-relaxed">{s.resumen}</p>
                {stepIndex >= 0 ? (
                  <div className="flex items-start gap-1" aria-label={`Etapa: ${stages[stepIndex]}`}>
                    {stages.map((label, i) => (
                      <div key={label} className="min-w-0 flex-1" title={label}>
                        <div className={cn('h-1.5 rounded-full transition-colors', i <= stepIndex ? 'bg-gradient-to-r from-sky-500 to-blue-600' : 'bg-muted')} />
                        <p className={cn('mt-1 truncate text-[10px]', i === stepIndex ? 'font-semibold text-sky-700 dark:text-sky-300' : 'text-muted-foreground')}>{label}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  // La agencia cambio sus etapas despues de este resumen: se muestra como etiqueta
                  <span className="inline-flex rounded-full bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300">{s.etapa}</span>
                )}
                {s.esperandoCliente && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                    Esperando respuesta del cliente
                  </span>
                )}
              </section>

              {/* Datos para cotizar */}
              <section>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <ClipboardList className="h-3.5 w-3.5" /> Para cotizar
                </h4>
                <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {FIELDS.map((f) => {
                    const v = s.datos[f.key].trim();
                    return (
                      <div key={f.key} className={cn('rounded-xl border p-2.5', !v && 'border-dashed bg-amber-50/50 dark:bg-amber-500/5')}>
                        <dt className="text-[11px] text-muted-foreground">{f.label}</dt>
                        <dd className={cn('mt-0.5 text-sm', v ? 'font-medium' : 'text-amber-700 dark:text-amber-300')}>{v || 'Falta'}</dd>
                      </div>
                    );
                  })}
                </dl>
                {s.faltan.length > 0 && (
                  <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">
                    <b>Falta saber:</b> {s.faltan.join(' · ')}
                  </p>
                )}
              </section>

              {/* Linea de tiempo */}
              {s.lineaDeTiempo.length > 0 && (
                <section>
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <MessageSquareText className="h-3.5 w-3.5" /> Lo que ha pasado
                  </h4>
                  <ol className="relative space-y-3 border-l border-sky-200 pl-4 dark:border-sky-500/30">
                    {s.lineaDeTiempo.map((e, i) => (
                      <li key={i} className="relative">
                        <span className={cn('absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-background', i === s.lineaDeTiempo.length - 1 ? 'bg-sky-500' : 'bg-sky-300 dark:bg-sky-600')} />
                        <p className="text-[11px] font-medium text-muted-foreground">{e.fecha}</p>
                        <p className="text-sm">{e.evento}</p>
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              {/* Pendientes */}
              {s.pendientes.length > 0 && (
                <section>
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <ListChecks className="h-3.5 w-3.5" /> Pendientes
                  </h4>
                  <ul className="space-y-1.5">
                    {s.pendientes.map((p, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                        {p}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </motion.div>
          )}
        </div>

        {/* Acciones: siempre las revisa el agente antes de enviar */}
        {s && (
          <div className="flex flex-wrap items-center gap-2 border-t bg-muted/30 px-5 py-3">
            {onUseMessage && s.mensajeFaltantes.trim() && (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => use(s.mensajeFaltantes)} disabled={working}>
                <MessageSquareText className="h-3.5 w-3.5" /> Pedir lo que falta
              </Button>
            )}
            {onUseMessage && s.mensajeSeguimiento.trim() && (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => use(s.mensajeSeguimiento)} disabled={working} title="Avisarle que revisas disponibilidad y que los precios pueden variar">
                <CalendarSearch className="h-3.5 w-3.5" /> Avisar: reviso fechas y precios
              </Button>
            )}
            {onQuote && (
              <Button
                size="sm"
                className="ml-auto gap-1.5 bg-gradient-to-r from-sky-500 to-blue-600 text-white hover:from-sky-600 hover:to-blue-700"
                onClick={() => {
                  onOpenChange(false);
                  onQuote();
                }}
                disabled={working}
              >
                {working ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />} Cotizar
              </Button>
            )}
          </div>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
