'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, ExternalLink, FileText, Link2, Loader2, MessageCircle, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { dockConversation } from '@/lib/inbox-dock';
import { niixAvailable } from '@/lib/whatsapp-open';
import { CHANNELS, type Channel } from '@/lib/inbox-shared';
import { recordFollowUp, useMessageTemplates } from '@/hooks/use-message-templates';
import { shareMessage, whatsappTo, type ShareInfo } from '@/components/client-link-dialog';
import type { QuoteShareInfo } from '@/components/quote-link-dialog';

// Enviar la cotizacion o la venta al chat del cliente (Bandeja), sin salir de la pagina.

export type DocKind = 'quote' | 'sale';
type Mode = 'link' | 'pdf' | 'both';

export interface ClientChat { id: string; name: string; channel: Channel; windowOpen: boolean }
type Chat = ClientChat;
type Info = (QuoteShareInfo & { pinRequired?: boolean }) | ShareInfo;

interface Props {
  kind: DocKind;
  docId: string;
  clientId: string;
  /** Genera el PDF sin descargarlo. */
  buildPdf: () => Promise<{ blob: Blob; fileName: string }>;
  /** Abrir solo al llegar (despues de crearla desde un chat). */
  autoOpen?: boolean;
  /** Chat a preseleccionar. */
  conversationId?: string | null;
  className?: string;
}

const shareUrl = (kind: DocKind, id: string) => `/api/${kind === 'quote' ? 'quotations' : 'sales'}/${id}/share`;

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? 'No se pudo completar');
  return data as T;
}

/** Chats de la Bandeja del cliente (available: false = sin bandeja en el plan o sin permiso). */
export async function fetchClientChats(clientId: string, phone?: string): Promise<{ available: boolean; chats: ClientChat[] }> {
  try {
    const q = phone ? `phone=${encodeURIComponent(phone)}` : `clientId=${encodeURIComponent(clientId)}`;
    const r = await fetch(`/api/inbox/client-chats?${q}`);
    return r.ok ? await r.json() : { available: false, chats: [] };
  } catch {
    return { available: false, chats: [] };
  }
}

/**
 * Envia texto y/o archivo al chat (con aviso de progreso) y deja el chat flotando
 * para ver la respuesta. Se puede llamar sin esperar: la pantalla no se bloquea.
 */
export function sendToChat(
  chat: ClientChat,
  build: () => Promise<{ text?: string; file?: { blob: Blob; name: string; type: string } }>,
  opts: { onSent?: () => void } = {},
): Promise<void> {
  const job = (async () => {
    const { text, file } = await build();
    let payload: { key: string; name: string; type: string; size: number } | undefined;
    if (file) {
      const prep = await postJson<{ uploadUrl: string; key: string }>('/api/inbox/upload', { fileName: file.name, contentType: file.type, size: file.blob.size });
      const up = await fetch(prep.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file.blob });
      if (!up.ok) throw new Error('No se pudo subir el archivo');
      payload = { key: prep.key, name: file.name, type: file.type, size: file.blob.size };
    }
    const res = await postJson<{ message: { status: string; error?: string | null } }>(`/api/inbox/conversations/${chat.id}/messages`, { text, file: payload });
    if (res.message.status === 'FAILED') throw new Error(res.message.error ?? 'Meta no aceptó el mensaje');
    opts.onSent?.();
    dockConversation({ id: chat.id, name: chat.name, channel: chat.channel });
  })();
  toast.promise(job, {
    loading: `Enviando a ${chat.name}…`,
    success: `Enviado por ${CHANNELS[chat.channel].label} ✓`,
    error: (e: Error) => e.message || 'No se pudo enviar',
  });
  return job.catch(() => undefined);
}

export function SendToChatButton({ kind, docId, clientId, buildPdf, autoOpen, conversationId, className, shortLabel }: Props & { shortLabel?: string }) {
  const [open, setOpen] = useState(false);
  // Sin Bandeja (plan, permiso o numero conectado) no se muestra: quedan los botones de siempre (wa.me)
  const [enabled, setEnabled] = useState(false);
  useEffect(() => setEnabled(niixAvailable() || !!autoOpen), [autoOpen]);
  const opened = useRef(false);
  useEffect(() => {
    if (autoOpen && !opened.current) {
      opened.current = true;
      setOpen(true);
    }
  }, [autoOpen]);

  if (!enabled) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} className={cn('border-emerald-200 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-900 dark:text-emerald-400 dark:hover:bg-emerald-950/40', className)}>
        <MessageCircle className="mr-2 h-4 w-4" />
        {shortLabel ? (
          <>
            <span className="sm:hidden">{shortLabel}</span>
            <span className="hidden sm:inline">Enviar por WhatsApp</span>
          </>
        ) : (
          'Enviar por WhatsApp'
        )}
      </Button>
      {open && (
        <SendDialog kind={kind} docId={docId} clientId={clientId} buildPdf={buildPdf} conversationId={conversationId} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function SendDialog({ kind, docId, clientId, buildPdf, conversationId, onClose }: Omit<Props, 'autoOpen' | 'className'> & { onClose: () => void }) {
  const { fill } = useMessageTemplates();
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [available, setAvailable] = useState(true);
  const [info, setInfo] = useState<Info | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('link');
  const [text, setText] = useState('');
  const edited = useRef(false);
  const noun = kind === 'quote' ? 'cotización' : 'estado de cuenta';

  // Chats del cliente y link del portal, en paralelo
  useEffect(() => {
    let alive = true;
    fetchClientChats(clientId)
      .then((d) => {
        if (!alive) return;
        setAvailable(d.available);
        setChats(d.chats);
        const pick = d.chats.find((c) => c.id === conversationId && c.windowOpen) ?? d.chats.find((c) => c.windowOpen) ?? d.chats[0];
        setChatId(pick?.id ?? null);
      })
    fetch(shareUrl(kind, docId))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setInfo(d))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [clientId, conversationId, docId, kind]);

  const firstName = info?.clientName.split(/\s+/)[0] ?? '';
  // El link real se pone al enviar (puede que aun no exista)
  const LINK = info?.url ?? '{link}';
  const defaultText = (m: Mode): string => {
    if (m === 'pdf') return `¡Hola ${firstName}! Te comparto tu ${noun} en PDF.`;
    if (kind === 'quote') {
      const q = info as QuoteShareInfo | null;
      return fill('QUOTE_SEND', {
        nombre: firstName,
        destino: q?.destination ?? null,
        link: LINK,
        fecha: q?.expirationDate ? new Date(q.expirationDate).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : null,
      });
    }
    return shareMessage({ ...(info as ShareInfo), url: LINK });
  };

  useEffect(() => {
    if (info && !edited.current) setText(defaultText(mode));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, mode]);

  const chat = chats?.find((c) => c.id === chatId) ?? null;
  const needsLink = mode !== 'pdf';
  const ready = !!info && !!chat?.windowOpen && !!text.trim() && (!needsLink || text.includes(LINK) || text.includes('{link}'));

  // Envio optimista: se cierra al instante y el aviso muestra el avance
  const send = () => {
    if (!ready || !chat || !info) return;
    const target = chat;
    const message = text.trim();
    onClose();
    void sendToChat(
      target,
      async () => {
        let body = message;
        if (needsLink) {
          const url = info.enabled && info.url ? info.url : (await postJson<Info>(shareUrl(kind, docId), { action: 'enable' })).url;
          if (!url) throw new Error('No se pudo generar el link');
          body = body.split('{link}').join(url);
        }
        if (mode === 'link') return { text: body };
        const pdf = await buildPdf();
        return { text: body, file: { blob: pdf.blob, name: pdf.fileName, type: 'application/pdf' } };
      },
      { onSent: () => kind === 'quote' && needsLink && void recordFollowUp('QUOTE_SEND', docId) },
    );
  };

  const waFallback = info?.url ? whatsappTo(info.clientPhone, text.split('{link}').join(info.url)) : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="h-5 w-5 text-emerald-500" />
            Enviar {noun}
          </DialogTitle>
          <DialogDescription>Le llega al chat del cliente y la conversación queda en la Bandeja.</DialogDescription>
        </DialogHeader>

        {chats === null || !info ? (
          <div className="space-y-2 py-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : !available || chats.length === 0 ? (
          <div className="space-y-3 text-sm">
            <p className="rounded-lg bg-muted/60 p-3 text-muted-foreground">
              {available
                ? `${info.clientName} todavía no tiene chat en la Bandeja. Cuando te escriba podrás enviárselo desde aquí.`
                : 'Tu plan o tus permisos no incluyen la Bandeja de WhatsApp.'}
            </p>
            <FallbackLink kind={kind} docId={docId} info={info} />
          </div>
        ) : (
          <div className="space-y-4">
            {chats.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Chat</p>
                <div className="grid gap-1.5">
                  {chats.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setChatId(c.id)}
                      className={cn(
                        'flex items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition',
                        c.id === chatId ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30' : 'hover:bg-muted/60',
                      )}
                    >
                      <span className="truncate">{c.name} · {CHANNELS[c.channel].label}</span>
                      {c.id === chatId && <Check className="h-4 w-4 text-emerald-600" />}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-muted/60 p-1">
              {([
                ['link', Link2, 'Link'],
                ['pdf', FileText, 'PDF'],
                ['both', Send, 'Link + PDF'],
              ] as const).map(([m, Icon, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition',
                    mode === m ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>
            <p className="-mt-2 text-[11px] text-muted-foreground">
              {mode === 'pdf'
                ? 'Solo el archivo. No sabrás si lo abrió.'
                : kind === 'quote'
                  ? 'Recomendado: verás cuándo lo abre y podrá apartar desde ahí.'
                  : 'Recomendado: siempre ve su saldo y pagos actualizados.'}
            </p>

            <textarea
              value={text}
              onChange={(e) => {
                edited.current = true;
                setText(e.target.value);
              }}
              rows={5}
              className="w-full resize-none rounded-xl border bg-background px-3 py-2.5 text-base outline-none transition focus:border-primary/40 sm:text-sm"
            />
            {needsLink && !text.includes(LINK) && !text.includes('{link}') && (
              <p className="-mt-2 text-[11px] text-amber-600">Deja el link en el mensaje (o escribe {'{link}'} donde va).</p>
            )}

            {chat && !chat.windowOpen && (
              <div className="flex gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Pasaron más de 24 h desde su último mensaje: Meta no deja escribirle hasta que vuelva a escribir.
                  {waFallback && ' Puedes mandárselo desde tu WhatsApp.'}
                </span>
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              {chat && !chat.windowOpen && waFallback ? (
                <a href={waFallback} target="_blank" rel="noopener noreferrer">
                  <Button variant="outline" className="w-full">
                    <ExternalLink className="mr-2 h-4 w-4" /> Abrir mi WhatsApp
                  </Button>
                </a>
              ) : (
                <Button variant="ghost" onClick={onClose}>Cancelar</Button>
              )}
              <Button onClick={send} disabled={!ready} className="bg-emerald-500 text-white hover:bg-emerald-600">
                <Send className="mr-2 h-4 w-4" /> Enviar
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Sin chat en la Bandeja: abrir WhatsApp del asesor con el link listo. */
function FallbackLink({ kind, docId, info }: { kind: DocKind; docId: string; info: Info }) {
  const { fill } = useMessageTemplates();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    // Se abre la ventana antes del await para que el navegador no la bloquee
    const win = window.open('', '_blank');
    setBusy(true);
    try {
      const url = info.enabled && info.url ? info.url : (await postJson<Info>(shareUrl(kind, docId), { action: 'enable' })).url;
      if (!url) throw new Error('No se pudo generar el link');
      const firstName = info.clientName.split(/\s+/)[0] ?? '';
      const text =
        kind === 'quote'
          ? fill('QUOTE_SEND', { nombre: firstName, destino: (info as QuoteShareInfo).destination ?? null, link: url, fecha: null })
          : shareMessage({ ...(info as ShareInfo), url });
      if (kind === 'quote') recordFollowUp('QUOTE_SEND', docId);
      const href = whatsappTo(info.clientPhone, text);
      if (win) win.location.href = href;
      else window.location.href = href;
    } catch (e) {
      win?.close();
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button onClick={go} disabled={busy} className="w-full bg-emerald-500 text-white hover:bg-emerald-600">
      {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ExternalLink className="mr-2 h-4 w-4" />}
      Mandar el link desde mi WhatsApp
    </Button>
  );
}

/**
 * `?enviar=1&conversation=<id>` al llegar desde un formulario creado en un chat:
 * abre la ventana de envio una vez y limpia la URL (al recargar no vuelve a salir).
 */
export function useSendIntent(): { open: boolean; conversation: string | null } {
  const [intent, setIntent] = useState<{ open: boolean; conversation: string | null }>({ open: false, conversation: null });
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('enviar') !== '1') return;
    const conv = url.searchParams.get('conversation');
    setIntent({ open: true, conversation: conv && /^[\w-]{5,40}$/.test(conv) ? conv : null });
    url.searchParams.delete('enviar');
    url.searchParams.delete('conversation');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, []);
  return intent;
}
