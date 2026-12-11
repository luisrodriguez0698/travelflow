'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageCircle, X } from 'lucide-react';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import { ChatApp, OPEN_CHAT_EVENT, openChat, type ChatSelection } from './chat-app';
import { MobileChatShell, useIsMobile } from './mobile-chat-shell';
import { playChatSound } from '@/lib/chat-sound';
import { chatPreviewText, type ChatMessageDTO } from '@/lib/chat-shared';

export const CHAT_UNREAD_EVENT = 'tf:chat-unread';
export const CHAT_TOGGLE_EVENT = 'tf:chat-toggle';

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
  const mobile = useIsMobile();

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

      <motion.button
        type="button"
        onClick={() => {
          setInitial(null);
          setOpen((o) => !o);
        }}
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.94 }}
        aria-label={open ? 'Cerrar chat' : 'Abrir chat'}
        // En celular, con el chat abierto se cierra con la X de arriba (no tapa el boton de enviar)
        style={open && mobile ? { display: 'none' } : undefined}
        className="fixed bottom-5 right-5 z-[60] hidden h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-lg shadow-blue-600/30 lg:flex"
      >
        {open ? <X className="h-5 w-5" /> : <MessageCircle className="h-6 w-6" />}
        {!open && unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold ring-2 ring-background">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </motion.button>
    </>
  );
}
