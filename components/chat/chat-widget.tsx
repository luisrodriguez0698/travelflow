'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageCircle, X } from 'lucide-react';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import { ChatApp, OPEN_CHAT_EVENT, openChat, type ChatSelection } from './chat-app';
import { chatPlainText, type ChatMessageDTO } from '@/lib/chat-shared';

/** Burbuja del chat (abajo a la derecha) con el globito de no leidos. En /chat no se muestra. */
export function ChatWidget() {
  const pathname = usePathname() || '/';
  const { data: session } = useSession();
  const me = (session?.user as { id?: string } | undefined)?.id;
  const [open, setOpen] = useState(false);
  const [initial, setInitial] = useState<ChatSelection | null>(null);
  const [unread, setUnread] = useState(0);
  const openRef = useRef(open);
  openRef.current = open;
  const onChatPage = pathname === '/chat' || pathname.startsWith('/chat/');

  const refreshCount = useCallback(() => {
    fetch('/api/chat?count=1', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setUnread(d.unread ?? 0))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshCount();
  }, [refreshCount]);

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
    if (!d?.message || d.message.authorId === me || openRef.current || onChatPage) return;
    setUnread((u) => u + 1);
    // Directos, soporte y @menciones avisan; el resto del grupo solo suma al globito
    if (d.kind === 'TEAM' && !(me && d.message.mentions.includes(me))) return;
    const target: ChatSelection =
      d.kind === 'TEAM' ? { kind: 'TEAM' } : d.message.fromSupport || !d.message.authorId ? { kind: 'SUPPORT' } : { kind: 'DIRECT', userId: d.message.authorId };
    const text = chatPlainText(d.message.body) || `📎 ${d.message.file?.name ?? 'Archivo'}`;
    const mentioned = !!me && d.message.mentions.includes(me);
    toast(`${mentioned ? '📣' : '💬'} ${d.message.authorName}${mentioned ? ' te mencionó' : ''}`, {
      description: text.length > 90 ? `${text.slice(0, 90)}…` : text,
      action: { label: 'Responder', onClick: () => openChat(target) },
    });
  });

  if (onChatPage) return null;

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            style={{ originX: 1, originY: 1 }}
            className="fixed inset-x-2 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] top-16 z-[60] overflow-hidden rounded-2xl border bg-card shadow-2xl sm:inset-x-auto sm:right-4 sm:top-auto sm:h-[min(72vh,580px)] sm:w-[380px] lg:bottom-24 lg:right-5"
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
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-[60] flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-lg shadow-blue-600/30 lg:bottom-5 lg:right-5 lg:h-14 lg:w-14"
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
