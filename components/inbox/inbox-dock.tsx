'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AnimatePresence, motion } from 'framer-motion';
import { Maximize2, Minus, X } from 'lucide-react';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { cn } from '@/lib/utils';
import { toast } from '@/lib/toast';
import { isChannel } from '@/lib/inbox-shared';
import { dockConversation, setDockMinimized, undockConversation, useDock, type DockItem } from '@/lib/inbox-dock';
import { ContactAvatar } from './channel-icon';
import { ConversationPanel } from './conversation-panel';

/**
 * Chats de la Bandeja que flotan sobre cualquier pagina (cotizar, vender, cobrar...)
 * sin perder la conversacion. Abiertos como ventana o minimizados como burbuja.
 * En la propia Bandeja no se muestran (ahi ya esta el chat completo).
 */
export function InboxDock() {
  const items = useDock();
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();
  const me = (session?.user as { id?: string } | undefined)?.id ?? '';

  // Te mencionaron en una nota interna: aviso con acceso directo al chat
  useRealtimeEvent<{ conversationId: string; channel?: string; contact: string; by: string; text: string }>('inbox:mention', (d) => {
    if (!d?.conversationId) return;
    toast(`${d.by} te mencionó · ${d.contact}`, {
      description: d.text,
      duration: 10_000,
      action: {
        label: 'Ver chat',
        onClick: () => {
          const desktop = window.matchMedia('(min-width: 1024px)').matches;
          if (desktop && !window.location.pathname.startsWith('/bandeja')) dockConversation({ id: d.conversationId, name: d.contact, channel: isChannel(d.channel) ? d.channel : 'WHATSAPP' });
          else router.push(`/bandeja?c=${encodeURIComponent(d.conversationId)}`);
        },
      },
    });
  });

  if (!items.length || pathname?.startsWith('/bandeja')) return null;
  const open = items.filter((i) => !i.minimized);

  return (
    <>
      {/* Ventanas abiertas (escritorio): de derecha a izquierda, junto al chat interno */}
      <div className="pointer-events-none fixed bottom-4 right-24 z-[48] hidden items-end gap-3 lg:flex">
        <AnimatePresence initial={false}>
          {open.slice(0, 2).map((item) => (
            <DockWindow key={item.id} item={item} me={me} />
          ))}
        </AnimatePresence>
      </div>

      {/* Burbujas: minimizados (y en celular, todos) */}
      <div className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-3 z-[48] flex flex-col-reverse gap-2 lg:bottom-20 lg:right-6">
        <AnimatePresence initial={false}>
          {items.map((item) => (
            <DockBubble key={item.id} item={item} desktopHidden={!item.minimized && open.slice(0, 2).some((o) => o.id === item.id)} />
          ))}
        </AnimatePresence>
      </div>
    </>
  );
}

function DockWindow({ item, me }: { item: DockItem; me: string }) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 24, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 24, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
      className="pointer-events-auto flex h-[min(72vh,560px)] w-[360px] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl ring-1 ring-black/5"
    >
      {/* Barra de la ventana */}
      <div className="flex items-center gap-2 border-b bg-gradient-to-r from-emerald-500 to-teal-500 px-3 py-1.5 text-white">
        <span className="min-w-0 flex-1 truncate text-xs font-semibold">{item.name}</span>
        <Link href={`/bandeja?c=${item.id}`} onClick={() => undockConversation(item.id)} title="Abrir en la Bandeja" className="rounded-md p-1 transition hover:bg-white/20">
          <Maximize2 className="h-3.5 w-3.5" />
        </Link>
        <button type="button" onClick={() => setDockMinimized(item.id, true)} title="Minimizar" className="rounded-md p-1 transition hover:bg-white/20">
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={() => undockConversation(item.id)} title="Cerrar ventana (el chat sigue en la Bandeja)" className="rounded-md p-1 transition hover:bg-white/20">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        <ConversationPanel id={item.id} me={me} canAssign={false} team={[]} onChanged={() => undefined} compact />
      </div>
    </motion.div>
  );
}

function DockBubble({ item, desktopHidden }: { item: DockItem; desktopHidden: boolean }) {
  const [unread, setUnread] = useState(0);
  // Mensajes nuevos mientras esta minimizado
  useRealtimeEvent<{ conversationId: string }>('inbox:update', (d) => {
    if (d?.conversationId === item.id && item.minimized) setUnread((n) => n + 1);
  });
  useEffect(() => {
    if (!item.minimized) setUnread(0);
  }, [item.minimized]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6 }}
      className={cn('group relative', desktopHidden && 'lg:hidden')}
    >
      {/* Escritorio: abre la ventana. Celular: abre el chat en la Bandeja (pantalla completa) */}
      <button type="button" onClick={() => setDockMinimized(item.id, false)} title={item.name} className="hidden rounded-full shadow-lg ring-2 ring-background transition hover:scale-105 lg:block">
        <ContactAvatar name={item.name} channel={item.channel} size={48} />
      </button>
      <Link href={`/bandeja?c=${item.id}`} title={item.name} className="block rounded-full shadow-lg ring-2 ring-background lg:hidden">
        <ContactAvatar name={item.name} channel={item.channel} size={48} />
      </Link>
      {unread > 0 && (
        <span className="pointer-events-none absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#25D366] px-1 text-[10px] font-bold text-white ring-2 ring-background">
          {unread}
        </span>
      )}
      <button
        type="button"
        onClick={() => undockConversation(item.id)}
        aria-label={`Quitar ${item.name}`}
        className="absolute -left-1 -top-1 hidden h-5 w-5 items-center justify-center rounded-full bg-foreground/80 text-background group-hover:flex"
      >
        <X className="h-3 w-3" />
      </button>
    </motion.div>
  );
}
