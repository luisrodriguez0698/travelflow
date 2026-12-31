'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AnimatePresence, motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import { setChatBubbleState, useInboxComposerOpen } from '@/lib/inbox-dock';
import { MessageCircle, Minus, Pin, X } from 'lucide-react';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import dynamic from 'next/dynamic';
import { OPEN_CHAT_EVENT, openChat, type ChatSelection } from './chat-open';

// El chat completo se descarga hasta que se usa (y se precarga en segundo plano, asi abre al instante)
const loadChatApp = () => import('./chat-app');
const ChatApp = dynamic(() => loadChatApp().then((m) => m.ChatApp), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[200px] items-center justify-center">
      <span className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
    </div>
  ),
});
import { MobileChatShell, useIsMobile } from './mobile-chat-shell';
import { playChatSound } from '@/lib/chat-sound';
import { chatPreviewText, type ChatMessageDTO } from '@/lib/chat-shared';

export const CHAT_UNREAD_EVENT = 'tf:chat-unread';
export const CHAT_TOGGLE_EVENT = 'tf:chat-toggle';
const DOCK_KEY = 'tf-chat-docked';

/** Burbuja del chat (abajo a la derecha) con el globito de no leidos. En /chat no se muestra. */
export function ChatWidget() {
  const pathname = usePathname() || '/';
  const { data: session } = useSession();
  const me = (session?.user as { id?: string } | undefined)?.id;
  const [open, setOpen] = useState(false);
  const [initial, setInitial] = useState<ChatSelection | null>(null);
  const [unread, setUnread] = useState(0);
  // Conversaciones silenciadas: no suman al globito ni avisan (salvo @menciones)
  const mutedRef = useRef<Set<string>>(new Set());
  const openRef = useRef(open);
  openRef.current = open;
  const onChatPage = pathname === '/chat' || pathname.startsWith('/chat/');
  // Con un chat de la Bandeja abierto la burbuja pasa a la orilla (a media altura) para no tapar "Enviar"
  const inboxOpen = useInboxComposerOpen();
  // Burbuja minimizada a la orilla (se recuerda en este navegador)
  const [docked, setDocked] = useState(false);
  useEffect(() => {
    try {
      setDocked(localStorage.getItem(DOCK_KEY) === '1');
    } catch {
      // sin almacenamiento: burbuja normal
    }
  }, []);
  const mobile = useIsMobile();

  // Precarga el chat cuando el navegador esta libre (no frena la primera carga de la pagina)
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => void loadChatApp(), { timeout: 8000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = setTimeout(() => void loadChatApp(), 4000);
    return () => clearTimeout(t);
  }, []);
  // La burbuja de la Bandeja se acomoda segun esta (baja a la esquina si esta se minimiza)
  useEffect(() => {
    setChatBubbleState({ bubble: !onChatPage && !((docked || inboxOpen) && !open), open: !onChatPage && open });
  }, [onChatPage, docked, inboxOpen, open]);
  useEffect(() => () => setChatBubbleState({ bubble: false, open: false }), []);

  const refreshCount = useCallback(() => {
    fetch('/api/chat?count=1', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setUnread(d.unread ?? 0);
        mutedRef.current = new Set<string>(d.muted ?? []);
      })
      .catch(() => undefined);
  }, []);

  // La barra de abajo (celular) muestra el mismo globito
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(CHAT_UNREAD_EVENT, { detail: open ? 0 : unread }));
  }, [unread, open]);
  useEffect(() => {
    const onToggle = () => {
      setInitial(null);
      setOpen((o) => !o);
    };
    window.addEventListener(CHAT_TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(CHAT_TOGGLE_EVENT, onToggle);
  }, []);

  useEffect(() => {
    refreshCount();
    window.addEventListener('tf-chat-mute', refreshCount);
    return () => window.removeEventListener('tf-chat-mute', refreshCount);
  }, [refreshCount]);

  // En celular el chat tapa la pantalla: al abrir una venta desde el chat, se cierra
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current !== pathname && mobile) setOpen(false);
    lastPath.current = pathname;
  }, [pathname, mobile]);

  // Al cerrar la ventana, se recalcula lo que quedo sin leer
  useEffect(() => {
    if (!open) refreshCount();
  }, [open, refreshCount]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      setInitial((e as CustomEvent<ChatSelection | undefined>).detail ?? null);
      setOpen(true);
    };
    window.addEventListener(OPEN_CHAT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, onOpen);
  }, []);

  useRealtimeEvent<{ message: ChatMessageDTO; kind: string }>('chat', (d) => {
    if (!d?.message || d.message.authorId === me) return;
    const mentionedMe = !!me && d.message.mentions.includes(me);
    if (mutedRef.current.has(d.message.conversationId) && !mentionedMe) return;
    // Sonido distinto segun el caso (con el chat abierto, solo un toque discreto)
    const viewing = (openRef.current || onChatPage) && document.visibilityState === 'visible';
    playChatSound(viewing ? 'soft' : mentionedMe ? 'mention' : d.message.fromSupport ? 'support' : d.kind === 'TEAM' ? 'team' : 'direct');
    if (openRef.current || onChatPage) return;
    setUnread((u) => u + 1);
    // Directos, soporte y @menciones avisan; el resto del grupo solo suma al globito
    if (d.kind === 'TEAM' && !(me && d.message.mentions.includes(me))) return;
    const target: ChatSelection =
      d.kind === 'TEAM' ? { kind: 'TEAM' } : d.message.fromSupport || !d.message.authorId ? { kind: 'SUPPORT' } : { kind: 'DIRECT', userId: d.message.authorId };
    const text = chatPreviewText(d.message.body) || `📎 ${d.message.file?.name ?? 'Archivo'}`;
    const mentioned = !!me && d.message.mentions.includes(me);
    toast(`${mentioned ? '📣' : '💬'} ${d.message.authorName}${mentioned ? ' te mencionó' : ''}`, {
      description: text.length > 90 ? `${text.slice(0, 90)}…` : text,
      action: { label: 'Responder', onClick: () => openChat(target) },
    });
  });

  if (onChatPage) return null;

  return (
    <>
      {/* Celular: pantalla completa que se ajusta al teclado (como WhatsApp) */}
      {open && mobile && (
        <MobileChatShell>
          <ChatApp compact initial={initial} onClose={() => setOpen(false)} />
        </MobileChatShell>
      )}

      <AnimatePresence>
        {open && !mobile && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            style={{ originX: 1, originY: 1 }}
            className="fixed bottom-24 right-4 z-[60] h-[min(72vh,580px)] w-[380px] overflow-hidden rounded-2xl border bg-card shadow-2xl lg:right-5"
          >
            <ChatApp compact initial={initial} onClose={() => setOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Minimizado: pestaña delgada en la orilla derecha que no tapa la pantalla */}
      {(docked || inboxOpen) && !open && (
        <button
          type="button"
          onClick={() => {
            setInitial(null);
            setOpen(true);
          }}
          aria-label={unread > 0 ? `Abrir chat (${unread} sin leer)` : 'Abrir chat'}
          title="Abrir chat"
          className={cn(inboxOpen ? 'top-1/2 -translate-y-1/2' : 'bottom-24', 'fixed right-0 z-[60] hidden h-12 w-3 items-center justify-center overflow-hidden rounded-l-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white opacity-70 shadow-lg shadow-blue-600/30 transition-all duration-200 hover:w-10 hover:opacity-100 focus-visible:w-10 focus-visible:opacity-100 lg:flex group')}
        >
          <MessageCircle className="h-5 w-5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
          {unread > 0 && <span className="absolute left-0.5 top-1 h-2 w-2 rounded-full bg-rose-500 ring-1 ring-white" />}
        </button>
      )}

      {/* Burbuja (oculta si esta minimizada y el chat cerrado) */}
      <div
        // En celular, con el chat abierto se cierra con la X de arriba (no tapa el boton de enviar)
        style={(open && mobile) || ((docked || inboxOpen) && !open) ? { display: 'none' } : undefined}
        className="group fixed bottom-4 right-4 z-[60] hidden lg:block"
      >
        <motion.button
          type="button"
          onClick={() => {
            setInitial(null);
            setOpen((o) => !o);
          }}
          whileHover={{ scale: 1.08, y: -2 }}
          whileTap={{ scale: 0.9, y: 0 }}
          transition={{ type: 'spring', stiffness: 500, damping: 22 }}
          aria-label={open ? 'Cerrar chat' : 'Abrir chat'}
          className={cn(
            'tf-fab tf-fab-blue relative flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-white',
            !open && unread > 0 && 'tf-fab-pulse'
          )}
        >
          {open ? <X className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
          {!open && unread > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold ring-2 ring-background">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </motion.button>
        {/* Minimizar a la orilla / volver a fijar la burbuja */}
        <button
          type="button"
          onClick={() => {
            const next = !docked;
            setDocked(next);
            if (next) setOpen(false);
            try {
              localStorage.setItem(DOCK_KEY, next ? '1' : '0');
            } catch {
              // sin almacenamiento: solo dura esta visita
            }
          }}
          aria-label={docked ? 'Mostrar siempre la burbuja del chat' : 'Minimizar la burbuja del chat a la orilla'}
          title={docked ? 'Mostrar siempre la burbuja' : 'Minimizar a la orilla'}
          className="absolute -left-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full border bg-card text-muted-foreground opacity-0 shadow transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
        >
          {docked ? <Pin className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
        </button>
      </div>
    </>
  );
}
