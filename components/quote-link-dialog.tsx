'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Eye, HandHeart, Link2, Loader2, MessageCircle, Presentation, RefreshCw, Sparkles } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { whatsappTo } from '@/components/client-link-dialog';
import { toast } from '@/lib/toast';
import { useCan } from '@/hooks/use-can';
import { recordFollowUp, useMessageTemplates } from '@/hooks/use-message-templates';

export interface QuoteShareInfo {
  enabled: boolean;
  url: string | null;
  views: number;
  lastViewedAt: string | null;
  acceptedAt: string | null;
  expirationDate: string | null;
  clientName: string;
  clientPhone: string | null;
  destination: string | null;
}

// El link puede abrir directo en modo presentacion (se recuerda por dispositivo)
const PRESENT_KEY = 'niix:quote-link-presentation';
const withPresentation = (url: string, on: boolean) => (on ? `${url}${url.includes('?') ? '&' : '?'}ver=presentacion` : url);

const when = (d: string) => new Date(d).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Link de la cotizacion: pagina para el cliente con "Quiero apartar" y "Tengo dudas".
 * Muestra cuantas veces la abrio y si ya presiono "Quiero apartar".
 */
export function QuoteLinkDialog({ quoteId, open, onOpenChange: setOpen }: { quoteId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const can = useCan();
  const { fill } = useMessageTemplates();
  // Mensaje de la plantilla "Enviar cotización" (Configuracion → Mensajes de WhatsApp)
  const quoteMessage = (i: QuoteShareInfo) =>
    shareUrl
      ? fill('QUOTE_SEND', {
          nombre: i.clientName.split(/\s+/)[0] ?? '',
          destino: i.destination,
          link: shareUrl,
          fecha: i.expirationDate ? new Date(i.expirationDate).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : null,
        })
      : '';
  const [info, setInfo] = useState<QuoteShareInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [asPresentation, setAsPresentation] = useState(true);
  useEffect(() => {
    try {
      setAsPresentation(localStorage.getItem(PRESENT_KEY) !== '0');
    } catch {
      /* modo privado */
    }
  }, []);
  const togglePresentation = (on: boolean) => {
    setAsPresentation(on);
    try {
      localStorage.setItem(PRESENT_KEY, on ? '1' : '0');
    } catch {
      /* modo privado */
    }
  };
  const shareUrl = info?.url ? withPresentation(info.url, asPresentation) : null;
  const canEdit = can('cotizaciones', 'edit');

  const load = useCallback(async () => {
    const res = await fetch(`/api/quotations/${quoteId}/share`);
    if (res.ok) setInfo(await res.json());
  }, [quoteId]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const act = async (action: 'enable' | 'disable' | 'regenerate') => {
    setBusy(true);
    try {
      const res = await fetch(`/api/quotations/${quoteId}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      setInfo(data);
      if (action === 'regenerate') toast.success('Link nuevo generado', { description: 'El anterior ya no funciona.' });
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo actualizar');
    } finally {
      setBusy(false);
    }
  };

  const copy = () => {
    if (!shareUrl) return;
    navigator.clipboard?.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  const firstName = info?.clientName.split(/\s+/)[0] ?? '';
  const expired = !!info?.expirationDate && new Date(info.expirationDate).getTime() + 24 * 60 * 60 * 1000 < Date.now();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-lg overflow-hidden">
        <DialogHeader>
          <DialogTitle>Link de la cotización</DialogTitle>
          <DialogDescription>
            Una página premium con fotos, precio y plan de pagos, con botones de «Quiero apartar» y «Tengo dudas». Te avisamos cuando la abra. Nunca
            muestra costos ni proveedores.
          </DialogDescription>
        </DialogHeader>

        {!info ? (
          <div className="py-8 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        ) : !info.enabled ? (
          <div className="py-4 space-y-4 text-center">
            <p className="text-sm text-muted-foreground">El link de esta cotización aún no está activo.</p>
            {canEdit ? (
              <Button variant="gradient" onClick={() => act('enable')} disabled={busy}>
                {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Sparkles className="w-4 h-4 mr-2" />}
                Activar link
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">Pide a quien pueda editar cotizaciones que lo active.</p>
            )}
          </div>
        ) : (
          <div className="space-y-4 py-2 min-w-0">
            {info.acceptedAt && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm flex items-start gap-2">
                <HandHeart className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" />
                <p>
                  <span className="font-semibold">{firstName} quiere apartar</span>
                  <span className="text-muted-foreground"> · {when(info.acceptedAt)}</span>
                </p>
              </div>
            )}
            {expired && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                Esta cotización ya venció: el cliente la ve como vencida y no puede presionar «Quiero apartar». Cambia la fecha de validez para
                reactivarla.
              </p>
            )}

            <label className="flex items-start gap-3 rounded-lg border p-3 cursor-pointer">
              <Presentation className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">Que se abra como presentación</span>
                <span className="block text-xs text-muted-foreground">Pantalla completa con fotos, itinerario y al final el precio. Puede cerrarla y ver todos los detalles.</span>
              </span>
              <Switch checked={asPresentation} onCheckedChange={togglePresentation} />
            </label>

            <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-2 min-w-0">
              <p className="flex-1 min-w-0 truncate font-mono text-xs px-1" title={shareUrl ?? ''}>
                {shareUrl}
              </p>
              <Button size="sm" variant="outline" onClick={copy} className="shrink-0" title="Copiar link">
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </Button>
              <a href={shareUrl ?? '#'} target="_blank" rel="noopener noreferrer" className="shrink-0">
                <Button size="sm" variant="outline" title="Ver como el cliente (tus visitas no cuentan)">
                  <ExternalLink className="w-3.5 h-3.5" />
                </Button>
              </a>
            </div>

            <a
              href={whatsappTo(info.clientPhone, quoteMessage(info))}
              target="_blank"
              rel="noopener noreferrer"
              className="block"
              // Queda registrado (y en el prospecto ligado): el Dashboard ya no sugiere "¿pudiste revisarla?" de inmediato
              onClick={() => recordFollowUp('QUOTE_SEND', quoteId)}
            >
              <Button className="w-full bg-emerald-500 hover:bg-emerald-600 text-white">
                <MessageCircle className="w-4 h-4 mr-2 shrink-0" />
                <span className="truncate">Enviar por WhatsApp a {firstName}</span>
              </Button>
            </a>

            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 shrink-0" />
              {info.views > 0 && info.lastViewedAt
                ? `Abierta ${info.views} ${info.views === 1 ? 'vez' : 'veces'} · última: ${when(info.lastViewedAt)}`
                : 'El cliente aún no la ha abierto'}
            </p>

            {canEdit && (
              <div className="flex flex-wrap gap-2 pt-1 border-t">
                <Button variant="ghost" size="sm" onClick={() => act('regenerate')} disabled={busy}>
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                  Generar link nuevo
                </Button>
                <Button variant="ghost" size="sm" className="text-red-600 hover:text-red-700" onClick={() => act('disable')} disabled={busy}>
                  Desactivar link
                </Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Boton "Link para el cliente" (detalle de la cotizacion). */
export function QuoteLinkButton({ quoteId }: { quoteId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} data-tour="quote-link">
        <Link2 className="w-4 h-4 mr-2" />
        Link para el cliente
      </Button>
      <QuoteLinkDialog quoteId={quoteId} open={open} onOpenChange={setOpen} />
    </>
  );
}
