'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getFontEmbedCSS, toPng } from 'html-to-image';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, ArrowLeft, BedDouble, CalendarDays, CheckCircle2, Download, ExternalLink, FileText, Loader2, MapPin, Send, Share2, Sparkles, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { useToast } from '@/hooks/use-toast';
import { paymentMethodLabel } from '@/lib/payment-methods';
import { coverPlan, suggestedPayment, type PlanRow, type SuggestedPayment } from '@/lib/payment-allocation';
import { SuggestPaymentRow, suggestedLabel, whatsappTo } from '@/components/client-link-dialog';
import { useCan } from '@/hooks/use-can';
import { fetchClientChats, sendToChat, type ClientChat } from '@/components/inbox/send-to-chat';
import { CHANNELS } from '@/lib/inbox-shared';
import { getWhatsAppMode, openExternal } from '@/lib/whatsapp-open';

// Comprobante de pago para el cliente (uno por cobro) y resumen de todo lo pagado.
// Se dibuja como tarjeta HTML y se exporta a PNG (ideal para WhatsApp) o PDF.
// Colores fijos (no del tema) para que se vea igual en modo claro y oscuro.

export interface ReceiptSale {
  id: string;
  totalPrice: number;
  downPayment?: number | null;
  paymentType?: string;
  departureDate?: string | null;
  returnDate?: string | null;
  client: { id?: string; fullName: string; phone?: string | null; email?: string | null };
  destination?: { name: string } | null;
  payments: PlanRow[];
  /** Servicios: de aqui sale el hotel que se muestra en el comprobante */
  items?: { type: string; description?: string | null; hotel?: { name: string } | null }[];
  /** Mostrar al cliente el pago sugerido (por venta; tambien en el link y el PDF) */
  shareSuggestPayment?: boolean;
  tenant?: { name: string; phone?: string | null; email?: string | null; logo?: string | null } | null;
}

export interface ReceiptCollection {
  id: string;
  kind: 'anticipo' | 'contado' | 'abono';
  amount: number;
  date: string;
  note: string;
  paymentMethod: string | null;
  agent: string | null;
  account: { bank: string; last4: string | null };
}

export type ReceiptTarget = { type: 'single'; collection: ReceiptCollection } | { type: 'summary' };

const round2 = (n: number) => Math.round(n * 100) / 100;
const mxn = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const longDate = (d: string | Date) => format(new Date(d), "d 'de' MMMM 'de' yyyy", { locale: es });
const shortDate = (d: string | Date) => format(new Date(d), 'd MMM yyyy', { locale: es });
const KIND_TITLE = { anticipo: 'Anticipo recibido', contado: 'Pago recibido', abono: 'Abono recibido' } as const;
const KIND_LABEL = { anticipo: 'Anticipo', contado: 'Pago de contado', abono: 'Abono' } as const;
/**
 * Las fuentes incrustadas en la imagen se calculan una sola vez por sesion: era lo
 * mas lento al generar el comprobante (y lo que "atoraba" el celular al abrirlo).
 */
let fontCss: Promise<string> | null = null;

/** Fondo detras de la tarjeta (tambien el color de los cortes tipo boleto) */
const BACKDROP = '#E9EEF6';

/** Ancho fijo de la tarjeta exportada (en pantalla se escala para caber) */
const CARD_WIDTH = 420;

/**
 * Logo como PNG pequeño en dataURL. Se redibuja en un canvas: las fotos grandes
 * (o HEIC/WebP) fallan al exportar en Safari de iPhone; un PNG chico siempre sale.
 */
async function loadLogo(logo: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/files/${encodeURIComponent(logo)}`);
    if (!res.ok) return null;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const max = 192;
      const ratio = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png');
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

const isTouch = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

/** Descarga un archivo (blob URL: funciona tambien en Safari, a diferencia de un dataURL largo). */
function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** En celular: menu de compartir (Guardar imagen / Archivos / WhatsApp). Devuelve false si no se pudo. */
async function shareFile(file: File, text?: string): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (!isTouch() || !navigator.canShare?.({ files: [file] })) return 'unsupported';
  try {
    await navigator.share({ files: [file], ...(text && { text }) });
    return 'shared';
  } catch (error) {
    // AbortError = el usuario cerro el menu; NotAllowedError = el navegador lo bloqueo
    return (error as Error)?.name === 'AbortError' ? 'cancelled' : 'unsupported';
  }
}

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

export function PaymentReceiptDialog({
  sale,
  collections,
  target,
  onClose,
  onSaleChanged,
}: {
  sale: ReceiptSale;
  collections: ReceiptCollection[];
  target: ReceiptTarget | null;
  onClose: () => void;
  /** La venta cambio (p. ej. se activo/desactivo el pago sugerido) */
  onSaleChanged?: () => void;
}) {
  const { toast } = useToast();
  const cardRef = useRef<HTMLDivElement>(null);
  const [logo, setLogo] = useState<string | null>(null);
  // El logo ya se intento cargar (con o sin exito): hasta entonces no se exporta
  const [logoReady, setLogoReady] = useState(!sale.tenant?.logo);
  const [busy, setBusy] = useState<'png' | 'pdf' | 'share' | null>(null);
  const open = !!target;

  // Chat del cliente en la Bandeja (con la ventana de 24 h abierta): se envia directo ahi
  const [chat, setChat] = useState<ClientChat | null>(null);
  // Modo NIIX: al tocar WhatsApp se confirma aqui mismo (mensaje opcional) en vez de abrir WhatsApp Web
  const [niix, setNiix] = useState<{ chats: ClientChat[] } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    setConfirm(false);
    // Solo si en su perfil eligio enviar "Desde NIIX" (se elige solo si tiene la Bandeja)
    if (!open || getWhatsAppMode() !== 'niix' || (!sale.client.id && !sale.client.phone)) return;
    let alive = true;
    fetchClientChats(sale.client.id ?? '', sale.client.id ? undefined : (sale.client.phone ?? undefined)).then((d) => {
      if (!alive) return;
      setNiix(d.available ? { chats: d.chats } : null);
      setChat(d.chats.find((c) => c.windowOpen) ?? null);
    });
    return () => {
      alive = false;
    };
  }, [open, sale.client.id, sale.client.phone]);

  useEffect(() => {
    if (!open || !sale.tenant?.logo || logo) return;
    let alive = true;
    loadLogo(sale.tenant.logo).then((l) => {
      if (!alive) return;
      setLogo(l);
      setLogoReady(true);
    });
    return () => {
      alive = false;
    };
  }, [open, sale.tenant?.logo, logo]);

  // Vista previa: la tarjeta mide siempre 420px (asi se exporta) y en pantallas
  // chicas se escala para caber, sin scroll horizontal
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [cardHeight, setCardHeight] = useState(0);
  useEffect(() => {
    if (!open) return;
    const measure = () => {
      const w = frameRef.current?.clientWidth ?? CARD_WIDTH;
      setScale(Math.min(1, w / CARD_WIDTH));
      setCardHeight(cardRef.current?.offsetHeight ?? 0);
    };
    const t = setTimeout(measure, 0);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (frameRef.current) ro?.observe(frameRef.current);
    if (cardRef.current) ro?.observe(cardRef.current);
    return () => {
      clearTimeout(t);
      ro?.disconnect();
    };
  }, [open, target, logo]);

  // Imagen lista de antemano: en iPhone compartir debe ocurrir justo al tocar;
  // si se genera en ese momento, Safari bloquea el menu de compartir
  const prepared = useRef<{ key: string; blob: Blob; dataUrl: string; w: number; h: number } | null>(null);
  const targetKey = target ? (target.type === 'single' ? target.collection.id : 'summary') : '';
  // Pago sugerido: una opcion por venta (la misma del link y del estado de cuenta)
  const can = useCan();
  const [suggestOn, setSuggestOn] = useState(sale.shareSuggestPayment !== false);
  useEffect(() => setSuggestOn(sale.shareSuggestPayment !== false), [sale.shareSuggestPayment]);
  const toggleSuggest = async (v: boolean) => {
    setSuggestOn(v); // al instante; si falla se regresa
    const res = await fetch(`/api/sales/${sale.id}/share`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'suggest', suggestPayment: v }),
    }).catch(() => null);
    if (!res?.ok) {
      setSuggestOn(!v);
      toast({ title: 'No se pudo guardar', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } else onSaleChanged?.();
  };

  const prepKey = `${targetKey}|${logo ? 'logo' : 'nologo'}|${collections.length}|${suggestOn ? 's' : 'n'}`;

  const data = useMemo(() => buildData(sale, collections), [sale, collections]);
  const suggested = suggestOn && data.balance > 0.01 ? data.suggested : null;
  const folio = sale.id.slice(-8).toUpperCase();
  const firstName = sale.client.fullName.split(/\s+/)[0] ?? '';
  const agency = sale.tenant?.name || 'Agencia de viajes';

  const single = target?.type === 'single' ? data.byId.get(target.collection.id) : undefined;
  const fileBase =
    target?.type === 'single' && single
      ? `comprobante_${slug(sale.client.fullName)}_${format(new Date(single.c.date), 'yyyyMMdd')}`
      : `resumen_pagos_${slug(sale.client.fullName)}_${format(new Date(), 'yyyyMMdd')}`;

  const message =
    target?.type === 'single' && single
      ? `¡Hola ${firstName}! 👋 Te compartimos el comprobante de tu ${KIND_LABEL[single.c.kind].toLowerCase()} de ${mxn(single.c.amount)} del ${shortDate(single.c.date)}${sale.destination?.name ? ` para tu viaje a ${sale.destination.name}` : ''}.\n\nSaldo pendiente: ${mxn(single.balanceAfter)}.\n¡Gracias por tu pago! ✈️`
      : `¡Hola ${firstName}! 👋 Te compartimos el resumen de tus pagos${sale.destination?.name ? ` de tu viaje a ${sale.destination.name}` : ''}.\n\nPagado: ${mxn(data.paid)} de ${mxn(sale.totalPrice)}\nSaldo pendiente: ${mxn(data.balance)}${suggested ? `\nPago sugerido: ${suggestedLabel(suggested)}` : ''}\n\n¡Gracias! ✈️`;

  /**
   * Genera la imagen. Safari (iPhone) a veces omite las imagenes (el logo) en la
   * primera pasada de html-to-image: se hacen pasadas de calentamiento y se usa la ultima.
   */
  const render = async () => {
    if (prepared.current?.key === prepKey) return prepared.current;
    const node = cardRef.current;
    if (!node) throw new Error('sin tarjeta');
    const pixelRatio = isTouch() ? 2 : 3;
    fontCss ??= getFontEmbedCSS(node).catch(() => '');
    const fontEmbedCSS = await fontCss;
    const opts = { pixelRatio, backgroundColor: BACKDROP, cacheBust: false, width: CARD_WIDTH, style: { transform: 'none' }, fontEmbedCSS };
    let dataUrl = await toPng(node, opts);
    // Pasada extra solo si hay logo (Safari lo omite en la primera)
    if (logo) dataUrl = await toPng(node, opts);
    const blob = await (await fetch(dataUrl)).blob();
    const result = { key: prepKey, blob, dataUrl, w: node.offsetWidth, h: node.offsetHeight };
    prepared.current = result;
    return result;
  };

  // Se prepara sola en cuanto la tarjeta esta lista (logo incluido)
  useEffect(() => {
    if (!open || !logoReady) return;
    prepared.current = null;
    // Se espera a que termine de abrir (en celular la hoja sube animada) y a un
    // momento libre del navegador: generar la imagen es pesado y causaba el "tirón"
    let idle: number | undefined;
    const t = setTimeout(() => {
      const run = () => void render().catch(() => undefined);
      const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
      if (w.requestIdleCallback) idle = w.requestIdleCallback(run, { timeout: 1500 });
      else run();
    }, 900);
    return () => {
      clearTimeout(t);
      const w = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (idle !== undefined) w.cancelIdleCallback?.(idle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, logoReady, prepKey]);

  const downloadPng = async () => {
    setBusy('png');
    try {
      const { blob } = await render();
      const file = new File([blob], `${fileBase}.png`, { type: 'image/png' });
      // Celular: menu de compartir (ahi esta "Guardar imagen"); computadora: descarga
      const shared = await shareFile(file);
      if (shared === 'unsupported') {
        saveFile(blob, file.name);
        if (isTouch()) toast({ title: 'Imagen lista', description: 'Si se abrió en otra pestaña, mantenla presionada y elige "Guardar imagen".' });
      }
    } catch {
      toast({ title: 'No se pudo generar la imagen', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const downloadPdf = async () => {
    setBusy('pdf');
    try {
      const { dataUrl, w, h } = await render();
      const { default: jsPDF } = await import('jspdf');
      const pdf = new jsPDF({ orientation: w > h ? 'l' : 'p', unit: 'px', format: [w, h], hotfixes: ['px_scaling'] });
      pdf.addImage(dataUrl, 'PNG', 0, 0, w, h);
      const blob = pdf.output('blob');
      const file = new File([blob], `${fileBase}.pdf`, { type: 'application/pdf' });
      const shared = await shareFile(file);
      if (shared === 'unsupported') saveFile(blob, file.name);
    } catch {
      toast({ title: 'No se pudo generar el PDF', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  /** Celular: menu de compartir con la imagen adjunta. Computadora: descarga la imagen y abre el chat del cliente. */
  /**
   * WhatsApp. Celular con telefono del cliente: abre directo su chat con el
   * mensaje y deja la imagen copiada para pegarla (WhatsApp no permite adjuntar
   * desde un link). Todo pasa en el mismo toque, sin esperas: si no, el telefono
   * bloquea abrir WhatsApp y copiar.
   */
  const sendWhatsapp = () => {
    if (niix) {
      setNote(message);
      setConfirm(true);
      return;
    }
    if (chat) return void sendViaInbox(chat);
    const phone = sale.client.phone;
    if (isTouch() && phone) {
      const ready = prepared.current?.key === prepKey ? prepared.current : null;
      const canCopy = !!ready && !!navigator.clipboard?.write && typeof ClipboardItem !== 'undefined';
      if (canCopy) {
        navigator.clipboard
          .write([new ClipboardItem({ 'image/png': ready!.blob })])
          .catch(() =>
            toast({ title: 'No se pudo copiar la imagen', description: 'Toca PNG para guardarla y adjúntala en el chat.', variant: 'destructive' })
          );
      }
      window.open(whatsappTo(phone, message), '_blank', 'noopener,noreferrer');
      toast(
        canCopy
          ? { title: 'Comprobante copiado 📋', description: 'En el chat del cliente mantén presionado donde se escribe y elige "Pegar" para enviar la imagen.' }
          : { title: 'Se abrió el chat del cliente', description: 'Para enviar la imagen, tócala en PNG, guárdala y adjúntala en WhatsApp.' }
      );
      return;
    }
    void shareOrDownload();
  };

  /** Directo al chat de la Bandeja: imagen + mensaje, sin descargar ni pegar nada. */
  const sendViaInbox = async (target: ClientChat, custom?: string) => {
    setBusy('share');
    try {
      // La imagen normalmente ya esta lista; se genera antes de cerrar (necesita la tarjeta en pantalla)
      const { blob } = await render();
      const text = (custom ?? message).trim() || undefined;
      const name = `${fileBase}.png`;
      onClose();
      void sendToChat(target, async () => ({ text, file: { blob, name, type: 'image/png' } }));
    } catch {
      toast({ title: 'No se pudo preparar el comprobante', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  /** Sin telefono (celular) o en computadora: menu de compartir o descarga + chat */
  const shareOrDownload = async () => {
    setBusy('share');
    try {
      const { blob } = await render();
      const file = new File([blob], `${fileBase}.png`, { type: 'image/png' });
      const href = whatsappTo(sale.client.phone ?? null, message);
      if (!isTouch()) {
        // Computadora: la imagen queda copiada y se abre WhatsApp Web (o la app, segun su perfil): solo pegar
        const copied = await navigator.clipboard
          ?.write([new ClipboardItem({ 'image/png': blob })])
          .then(() => true)
          .catch(() => false);
        if (!copied) saveFile(blob, file.name);
        openExternal(href);
        toast(
          copied
            ? { title: 'Comprobante copiado 📋', description: 'En el chat de WhatsApp que se abrió, pega la imagen con Ctrl+V y envía.' }
            : { title: 'Imagen descargada', description: 'Adjúntala en el chat de WhatsApp que se abrió (arrástrala a la conversación).' }
        );
        return;
      }
      const shared = await shareFile(file, message);
      if (shared !== 'unsupported') return;
      saveFile(blob, file.name);
      openExternal(href);
      toast({ title: 'Imagen descargada', description: 'Adjúntala en el chat de WhatsApp que se abrió.' });
    } catch {
      toast({ title: 'No se pudo preparar el comprobante', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{target?.type === 'summary' ? 'Resumen de pagos para el cliente' : 'Comprobante de pago'}</DialogTitle>
          <DialogDescription>Descárgalo o envíalo por WhatsApp. Así lo verá tu cliente:</DialogDescription>
        </DialogHeader>

        {target?.type === 'summary' && !confirm && data.suggested && data.balance > 0.01 && (
          <SuggestPaymentRow checked={suggestOn} suggested={data.suggested} disabled={!can('ventas', 'edit')} onChange={(v) => void toggleSuggest(v)} />
        )}

        <div ref={frameRef} className="overflow-x-hidden rounded-xl md:max-h-[60vh] md:overflow-y-auto">
          <div
            className="mx-auto"
            style={{ width: CARD_WIDTH * scale, height: cardHeight ? cardHeight * scale : undefined }}
          >
          <div
            ref={cardRef}
            style={{ background: BACKDROP, width: CARD_WIDTH, transform: scale < 1 ? `scale(${scale})` : undefined, transformOrigin: 'top left' }}
            className="p-5 font-sans antialiased"
          >
            <div className="relative overflow-hidden rounded-[22px] bg-white shadow-[0_10px_30px_-10px_rgba(15,23,42,0.35)]">
              <Header agency={agency} logo={logo} title={target?.type === 'summary' ? 'Resumen de pagos' : 'Comprobante de pago'} />
              {target?.type === 'single' && single && (
                <SingleBody sale={sale} folio={folio} info={single} total={sale.totalPrice} />
              )}
              {target?.type === 'summary' && <SummaryBody sale={sale} folio={folio} data={data} suggested={suggested} />}
              <Footer sale={sale} />
            </div>
          </div>
          </div>
        </div>

        {/* Confirmar envio desde NIIX: mensaje opcional y Enviar, sin salir de la app */}
        {confirm && niix && (
          <div className="sticky bottom-0 z-10 -mx-4 space-y-3 bg-background px-4 pb-1 pt-3 md:static md:mx-0 md:p-0">
            <div className="flex items-center gap-2">
              <Button size="icon" variant="ghost" className="-ml-2 h-8 w-8" onClick={() => setConfirm(false)} aria-label="Regresar">
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <p className="text-sm font-semibold">
                Enviar a {sale.client.fullName.split(' ')[0] || 'tu cliente'}
                {chat && <span className="font-normal text-muted-foreground"> · {CHANNELS[chat.channel].label}</span>}
              </p>
            </div>
            {chat ? (
              <>
                <div className="grid gap-1.5">
                  <label htmlFor="receipt-note" className="text-xs text-muted-foreground">Mensaje (opcional)</label>
                  <textarea
                    id="receipt-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={4}
                    maxLength={1000}
                    placeholder="Se envía solo el comprobante"
                    className="w-full resize-none rounded-xl border bg-muted/30 px-3 py-2 text-base outline-none ring-primary/30 focus:ring-2 sm:text-sm"
                  />
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1" onClick={() => setConfirm(false)}>
                    Cancelar
                  </Button>
                  <Button className="flex-1 bg-emerald-600 text-white hover:bg-emerald-700" disabled={!!busy || !logoReady} onClick={() => void sendViaInbox(chat, note)}>
                    {busy === 'share' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />} Enviar
                  </Button>
                </div>
                <p className="text-center text-[11px] text-muted-foreground">Le llega como imagen a su WhatsApp y queda guardado en su chat de la Bandeja.</p>
              </>
            ) : (
              <>
                <p className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    {niix.chats.length
                      ? 'Pasaron más de 24 h desde su último mensaje: Meta no deja escribirle desde NIIX hasta que vuelva a escribir.'
                      : 'Aún no tiene un chat contigo en la Bandeja: Meta solo deja escribirle desde NIIX después de que él te escriba.'}{' '}
                    Mientras, envíalo por WhatsApp Web (la imagen queda copiada para pegarla).
                  </span>
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1" onClick={() => setConfirm(false)}>
                    Cancelar
                  </Button>
                  <Button
                    className="flex-1 bg-emerald-600 text-white hover:bg-emerald-700"
                    disabled={!!busy || !logoReady}
                    onClick={() => {
                      setConfirm(false);
                      void shareOrDownload();
                    }}
                  >
                    <ExternalLink className="mr-1.5 h-4 w-4" /> WhatsApp Web
                  </Button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Siempre a la vista, encima de la vista previa (no hay que bajar hasta el final) */}
        {!confirm && <div className="sticky bottom-0 z-10 -mx-4 grid grid-cols-3 gap-2 bg-gradient-to-t from-background via-background to-background/80 px-4 pb-1 pt-3 md:static md:mx-0 md:bg-none md:p-0">
          <Button variant="outline" onClick={downloadPng} disabled={!!busy || !logoReady}>
            {busy === 'png' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
            PNG
          </Button>
          <Button variant="outline" onClick={downloadPdf} disabled={!!busy || !logoReady}>
            {busy === 'pdf' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileText className="mr-1.5 h-4 w-4" />}
            PDF
          </Button>
          <Button onClick={sendWhatsapp} disabled={!!busy || !logoReady} className="bg-emerald-600 text-white hover:bg-emerald-700">
            {busy === 'share' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Share2 className="mr-1.5 h-4 w-4" />}
            WhatsApp
          </Button>
        </div>}
        {chat && !confirm && (
          <p className="-mt-1 text-center text-[11px] text-muted-foreground">
            WhatsApp lo manda directo a su chat de {CHANNELS[chat.channel].label} en la Bandeja.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── Datos ───

interface SingleInfo {
  c: ReceiptCollection;
  number: number;
  count: number;
  balanceBefore: number;
  balanceAfter: number;
  paidAfter: number;
  appliedTo: { paymentNumber: number; amount: number }[];
}

function buildData(sale: ReceiptSale, collections: ReceiptCollection[]) {
  const sorted = [...collections].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  // Anticipo/contado aun sin banco: igual cuenta como pagado
  const hasInitial = sorted.some((c) => c.kind !== 'abono');
  const isCash = sale.paymentType === 'CASH';
  const base = hasInitial ? 0 : isCash ? sale.totalPrice : sale.downPayment || 0;

  const covered = coverPlan(
    sale.payments,
    sorted.map((c) => ({ id: c.id, date: c.date, amount: c.amount, kind: c.kind }))
  );
  const byId = new Map<string, SingleInfo>();
  let acc = base;
  sorted.forEach((c, i) => {
    const before = acc;
    acc = round2(acc + c.amount);
    const appliedTo = covered.flatMap((row) =>
      row.pieces.filter((p) => p.sourceId === c.id).map((p) => ({ paymentNumber: row.paymentNumber, amount: p.amount }))
    );
    byId.set(c.id, {
      c,
      number: i + 1,
      count: sorted.length,
      balanceBefore: Math.max(0, round2(sale.totalPrice - before)),
      balanceAfter: Math.max(0, round2(sale.totalPrice - acc)),
      paidAfter: acc,
      appliedTo,
    });
  });

  // Totales como en la venta: anticipo + lo abonado al plan (o contado)
  const paid = isCash ? sale.totalPrice : round2((sale.downPayment || 0) + sale.payments.reduce((s, p) => s + (p.paidAmount || 0), 0));
  const balance = Math.max(0, round2(sale.totalPrice - paid));
  // Guia para el cliente (sin atrasos): solo si la venta tiene plan
  const suggested = !isCash && sale.payments.length ? suggestedPayment(sale.payments) : null;
  const items: { date: string; label: string; amount: number; ref?: string }[] = sorted.map((c) => ({
    date: c.date,
    label: KIND_LABEL[c.kind],
    amount: c.amount,
    ref: c.note || undefined,
  }));
  if (base > 0 && !isCash) items.unshift({ date: '', label: 'Anticipo', amount: base });
  return { byId, paid, balance, suggested, items, progress: sale.totalPrice ? Math.min(100, Math.round((paid / sale.totalPrice) * 100)) : 0 };
}

// ─── Piezas de la tarjeta ───

function Header({ agency, logo, title }: { agency: string; logo: string | null; title: string }) {
  const initials = agency
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <div className="relative overflow-hidden px-6 pb-14 pt-6 text-white" style={{ background: 'linear-gradient(135deg,#0B1B3F 0%,#1E3A8A 55%,#0EA5E9 100%)' }}>
      {/* Decoracion */}
      <div className="absolute -right-10 -top-12 h-40 w-40 rounded-full" style={{ background: 'rgba(255,255,255,0.08)' }} />
      <div className="absolute -right-2 top-16 h-24 w-24 rounded-full" style={{ background: 'rgba(255,255,255,0.06)' }} />
      <div className="absolute -left-8 bottom-[-40px] h-28 w-28 rounded-full" style={{ background: 'rgba(14,165,233,0.25)' }} />
      <div className="relative flex items-center gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-1.5 shadow-md">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="h-full w-full object-contain" />
          ) : (
            <span className="text-sm font-black" style={{ color: '#1E3A8A' }}>
              {initials}
            </span>
          )}
        </div>
        <div className="min-w-0">
          <p className="truncate text-[15px] font-bold leading-tight">{agency}</p>
          <p className="text-[11px] uppercase tracking-[0.18em]" style={{ color: 'rgba(255,255,255,0.7)' }}>
            {title}
          </p>
        </div>
      </div>
    </div>
  );
}

/** Corte tipo boleto entre secciones */
function TicketCut() {
  return (
    <div className="relative my-1 h-5">
      <div className="absolute -left-2.5 top-0 h-5 w-5 rounded-full" style={{ background: BACKDROP }} />
      <div className="absolute -right-2.5 top-0 h-5 w-5 rounded-full" style={{ background: BACKDROP }} />
      <div className="absolute left-5 right-5 top-1/2 border-t-2 border-dashed" style={{ borderColor: '#E2E8F0' }} />
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <span className="text-[12px]" style={{ color: '#64748B' }}>
        {label}
      </span>
      <span className={`text-right text-[13px] ${strong ? 'font-bold' : 'font-semibold'}`} style={{ color: '#0F172A' }}>
        {value}
      </span>
    </div>
  );
}

function ProgressBar({ pct }: { pct: number }) {
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ background: '#E2E8F0' }}>
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'linear-gradient(90deg,#1D4ED8,#0EA5E9)' }} />
    </div>
  );
}

/** Hoteles de la venta (sin repetir), p. ej. "Barceló Huatulco" */
function hotelNames(sale: ReceiptSale) {
  const names = (sale.items ?? []).filter((i) => i.type === 'HOTEL').map((i) => (i.hotel?.name || i.description || '').trim()).filter(Boolean);
  return Array.from(new Set(names));
}

function TripLine({ sale }: { sale: ReceiptSale }) {
  const hotels = hotelNames(sale);
  if (!sale.destination?.name && !sale.departureDate && !hotels.length) return null;
  return (
    <div className="space-y-1">
      {hotels.length > 0 && (
        <p className="flex items-start gap-1 text-[12px] font-semibold" style={{ color: '#0F172A' }}>
          <BedDouble className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: '#0EA5E9' }} />
          <span>{hotels.join(' · ')}</span>
        </p>
      )}
      <TripMeta sale={sale} />
    </div>
  );
}

function TripMeta({ sale }: { sale: ReceiptSale }) {
  if (!sale.destination?.name && !sale.departureDate) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]" style={{ color: '#334155' }}>
      {sale.destination?.name && (
        <span className="inline-flex items-center gap-1 font-semibold">
          <MapPin className="h-3.5 w-3.5" style={{ color: '#0EA5E9' }} />
          {sale.destination.name}
        </span>
      )}
      {sale.departureDate && (
        <span className="inline-flex items-center gap-1">
          <CalendarDays className="h-3.5 w-3.5" style={{ color: '#0EA5E9' }} />
          {shortDate(sale.departureDate)}
          {sale.returnDate ? ` – ${shortDate(sale.returnDate)}` : ''}
        </span>
      )}
    </div>
  );
}

function SingleBody({ sale, folio, info, total }: { sale: ReceiptSale; folio: string; info: SingleInfo; total: number }) {
  const { c } = info;
  const pct = total ? Math.min(100, Math.round((info.paidAfter / total) * 100)) : 0;
  const method = paymentMethodLabel(c.paymentMethod);
  const applied =
    c.kind === 'anticipo'
      ? 'Anticipo del viaje'
      : c.kind === 'contado'
        ? 'Pago total del viaje'
        : info.appliedTo.length
          ? info.appliedTo.map((a) => `Pago #${a.paymentNumber} · ${mxn(a.amount)}`).join('\n')
          : 'Saldo del viaje';
  return (
    <>
      {/* Monto destacado: tarjeta que se monta sobre el encabezado */}
      <div className="relative -mt-10 px-5">
        <div className="rounded-2xl bg-white px-5 pb-5 pt-6 text-center shadow-[0_8px_24px_-12px_rgba(30,58,138,0.45)]" style={{ border: '1px solid #EEF2F7' }}>
          <div className="mx-auto -mt-11 mb-2 flex h-12 w-12 items-center justify-center rounded-full shadow-lg" style={{ background: 'linear-gradient(135deg,#10B981,#059669)', boxShadow: '0 0 0 6px #ffffff' }}>
            <CheckCircle2 className="h-7 w-7 text-white" />
          </div>
          <p className="text-[13px] font-semibold" style={{ color: '#059669' }}>
            {KIND_TITLE[c.kind]}
          </p>
          <p className="mt-1 text-[34px] font-extrabold leading-none tracking-tight" style={{ color: '#0B1B3F' }}>
            {mxn(c.amount)}
            <span className="ml-1 align-top text-[12px] font-bold" style={{ color: '#64748B' }}>
              MXN
            </span>
          </p>
          <p className="mt-2 text-[12px]" style={{ color: '#64748B' }}>
            {longDate(c.date)}
          </p>
        </div>
      </div>

      <div className="px-6 pt-4">
        <Row label="Cliente" value={sale.client.fullName} />
        <div className="pb-1">
          <TripLine sale={sale} />
        </div>
      </div>

      <TicketCut />

      <div className="px-6">
        <Row label="Concepto" value={`${KIND_LABEL[c.kind]} ${info.number} de ${info.count}`} />
        <Row label="Aplicado a" value={<span className="whitespace-pre-line">{applied}</span>} />
        {method && <Row label="Forma de pago" value={method} />}
        {c.note && <Row label="Referencia" value={<span className="break-all">{c.note}</span>} />}
        <Row label="Cuenta destino" value={`${c.account.bank}${c.account.last4 ? ` ··${c.account.last4}` : ''}`} />
        {c.agent && <Row label="Recibió" value={c.agent} />}
        <Row label="Folio" value={<span className="font-mono">{`${folio}-${String(info.number).padStart(2, '0')}`}</span>} />
      </div>

      <TicketCut />

      {/* Saldo antes y despues */}
      <div className="px-6 pb-5">
        <div className="rounded-2xl p-4" style={{ background: '#F1F5FB' }}>
          <div className="mb-3 flex items-center justify-between text-[12px]">
            <span style={{ color: '#64748B' }}>Saldo anterior</span>
            <span className="font-semibold line-through" style={{ color: '#94A3B8' }}>
              {mxn(info.balanceBefore)}
            </span>
          </div>
          <div className="mb-3 flex items-end justify-between">
            <span className="text-[12px] font-semibold" style={{ color: '#0F172A' }}>
              {info.balanceAfter <= 0.01 ? '¡Viaje liquidado!' : 'Saldo pendiente'}
            </span>
            <span className="text-[22px] font-extrabold leading-none" style={{ color: info.balanceAfter <= 0.01 ? '#059669' : '#EA580C' }}>
              {mxn(info.balanceAfter)}
            </span>
          </div>
          <ProgressBar pct={pct} />
          <p className="mt-1.5 text-right text-[11px] font-medium" style={{ color: '#64748B' }}>
            {pct}% pagado de {mxn(total)}
          </p>
        </div>
      </div>
    </>
  );
}

function SummaryBody({
  sale,
  folio,
  data,
  suggested,
}: {
  sale: ReceiptSale;
  folio: string;
  data: ReturnType<typeof buildData>;
  suggested: SuggestedPayment | null;
}) {
  // Al cliente nunca se le dice "atrasado" ni "vencido": solo cuanto lleva y cuanto falta
  const pill =
    data.balance <= 0.01
      ? { text: 'Viaje liquidado', bg: '#DCFCE7', fg: '#15803D' }
      : { text: `${data.progress}% pagado`, bg: '#DBEAFE', fg: '#1D4ED8' };
  return (
    <>
      <div className="relative -mt-10 px-5">
        <div className="rounded-2xl bg-white px-5 pb-5 pt-5 shadow-[0_8px_24px_-12px_rgba(30,58,138,0.45)]" style={{ border: '1px solid #EEF2F7' }}>
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-semibold" style={{ color: '#64748B' }}>
              Llevas pagado
            </p>
            <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: pill.bg, color: pill.fg }}>
              {pill.text}
            </span>
          </div>
          <p className="mt-1 text-[32px] font-extrabold leading-none tracking-tight" style={{ color: '#0B1B3F' }}>
            {mxn(data.paid)}
          </p>
          <p className="mb-3 mt-1 text-[12px]" style={{ color: '#64748B' }}>
            de {mxn(sale.totalPrice)} · {data.progress}% de tu viaje
          </p>
          <ProgressBar pct={data.progress} />
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-xl p-3" style={{ background: '#F1F5FB' }}>
              <p className="text-[11px]" style={{ color: '#64748B' }}>
                Total del viaje
              </p>
              <p className="text-[15px] font-bold" style={{ color: '#0F172A' }}>
                {mxn(sale.totalPrice)}
              </p>
            </div>
            <div className="rounded-xl p-3" style={{ background: '#FFF4EC' }}>
              <p className="text-[11px]" style={{ color: '#9A3412' }}>
                Saldo pendiente
              </p>
              <p className="text-[15px] font-bold" style={{ color: '#EA580C' }}>
                {mxn(data.balance)}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="px-6 pt-4">
        <Row label="Cliente" value={sale.client.fullName} />
        <Row label="Reservación" value={<span className="font-mono">{folio}</span>} />
        <div className="pb-1">
          <TripLine sale={sale} />
        </div>
      </div>

      {suggested && (
        <div className="px-6 pt-3">
          <div className="flex items-center gap-3 rounded-2xl p-3.5" style={{ background: 'linear-gradient(135deg,#EFF6FF,#E0F2FE)', border: '1px solid #BFDBFE' }}>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: '#1D4ED8' }}>
              <Wallet className="h-5 w-5 text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: '#1D4ED8' }}>
                Pago sugerido
              </p>
              <p className="text-[12px] font-medium leading-snug" style={{ color: '#334155' }}>
                {suggested.dueDate ? `Antes del ${shortDate(suggested.dueDate)}` : 'Cuando puedas'} · abona lo que gustes
              </p>
            </div>
            <p className="text-[16px] font-extrabold" style={{ color: '#0B1B3F' }}>
              {mxn(suggested.amount)}
            </p>
          </div>
        </div>
      )}

      <TicketCut />

      <div className="px-6 pb-5">
        <p className="mb-2 flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider" style={{ color: '#1E3A8A' }}>
          <Sparkles className="h-3.5 w-3.5" />
          Pagos recibidos
        </p>
        <div className="overflow-hidden rounded-2xl" style={{ border: '1px solid #E2E8F0' }}>
          {data.items.map((it, i) => (
            <div key={i} className="flex items-center justify-between gap-3 px-3.5 py-2.5" style={{ background: i % 2 ? '#F8FAFC' : '#FFFFFF' }}>
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full" style={{ background: '#DCFCE7' }}>
                  <CheckCircle2 className="h-4 w-4" style={{ color: '#16A34A' }} />
                </div>
                <div className="min-w-0">
                  <p className="text-[12.5px] font-semibold" style={{ color: '#0F172A' }}>
                    {it.label}
                  </p>
                  <p className="truncate text-[11px]" style={{ color: '#64748B' }}>
                    {it.date ? shortDate(it.date) : 'Al reservar'}
                    {it.ref ? ` · Ref. ${it.ref}` : ''}
                  </p>
                </div>
              </div>
              <p className="shrink-0 text-[13px] font-bold" style={{ color: '#0F172A' }}>
                {mxn(it.amount)}
              </p>
            </div>
          ))}
          <div className="flex items-center justify-between px-3.5 py-2.5" style={{ background: '#0B1B3F' }}>
            <span className="text-[12px] font-semibold text-white">Total pagado</span>
            <span className="text-[14px] font-extrabold text-white">{mxn(data.paid)}</span>
          </div>
        </div>
      </div>
    </>
  );
}

function Footer({ sale }: { sale: ReceiptSale }) {
  const contact = [sale.tenant?.phone, sale.tenant?.email].filter(Boolean).join(' · ');
  return (
    <div className="px-6 pb-5 pt-1 text-center" style={{ borderTop: '1px solid #F1F5F9' }}>
      {contact && (
        <p className="pt-3 text-[11px] font-medium" style={{ color: '#334155' }}>
          {contact}
        </p>
      )}
      <p className="mt-1 text-[10px] leading-snug" style={{ color: '#94A3B8' }}>
        Comprobante de recepción de pago. No es un comprobante fiscal (CFDI).
        <br />
        Emitido el {longDate(new Date())}.
      </p>
    </div>
  );
}
