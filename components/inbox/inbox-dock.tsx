'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { AnimatePresence, motion } from 'framer-motion';
import { formatDistanceToNowStrict, format, isToday } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, Inbox, Maximize2, Minus, Pin, Search, X } from 'lucide-react';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { cn } from '@/lib/utils';
import { toast } from '@/lib/toast';
import { isChannel, type InboxCardDTO } from '@/lib/inbox-shared';
import { dockConversation, setDockActive, setDockOpen, undockConversation, useChatBubbleState, useDock, type DockItem } from '@/lib/inbox-dock';
import { cacheList, getCachedList, mergeCards, prefetchConversation } from '@/lib/inbox-cache';
import { draftPreview, useChatDraftsVersion } from '@/lib/chat-drafts';
import { clearInboxTyping, noteInboxTyping } from '@/lib/inbox-typing';
import { TypingOr } from './typing-preview';
import { badgeLabel, useInboxAllowed, useNavBadges, useNavOff } from '@/hooks/use-nav-badges';
import { ContactAvatar } from './channel-icon';
import { ConversationPanel } from './conversation-panel';

interface ListData {
  cards: InboxCardDTO[];
  me: string;
  canAssign: boolean;
  team: { id: string; name: string }[];
  archived: number;
}

const EDGE_KEY = 'tf-inbox-bubble-docked';
const DOCK_PAGE = 40;
const ID_RE = /^[A-Za-z0-9_-]{5,40}$/;

const shortTime = (iso: string) => {
  const d = new Date(iso);
  if (isToday(d)) return Date.now() - d.getTime() < 60_000 ? 'ahora' : formatDistanceToNowStrict(d, { locale: es }).replace(/ minutos?/, ' min').replace(/ horas?/, ' h');
  return format(d, 'd MMM', { locale: es });
};

/**
 * La Bandeja en una sola ventana flotante sobre cualquier pagina (como el chat interno):
 * la burbuja verde abre la lista de chats; los chats abiertos quedan como pestañas.
 * Sigue abierta al cambiar de pagina y abre al instante (memoria de chats).
 * En la propia Bandeja no se muestra (ahi ya esta todo).
 */
export function InboxDock() {
  const dock = useDock();
  const chatBubble = useChatBubbleState();
  // Unico oyente de "escribiendo…" de la Bandeja (esta ventana siempre esta montada)
  useRealtimeEvent('inbox:typing', noteInboxTyping);
  useRealtimeEvent<{ conversationId?: string } | undefined>('inbox:update', (d) => clearInboxTyping(d?.conversationId));
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();
  const me = (session?.user as { id?: string } | undefined)?.id ?? '';
  const badges = useNavBadges();
  const off = useNavOff();
  const unread = badges['/bandeja'] ?? 0;
  // Sin permiso de Prospectos o la agencia no tiene la Bandeja: sin burbuja
  const allowed = useInboxAllowed();
  // Burbuja minimizada a la orilla (como la del chat interno); se recuerda en este navegador
  const [docked, setDocked] = useState(false);
  useEffect(() => {
    try {
      setDocked(localStorage.getItem(EDGE_KEY) === '1');
    } catch {
      /* sin almacenamiento: burbuja normal */
    }
  }, []);
  const toggleDocked = () => {
    const next = !docked;
    setDocked(next);
    if (next) setDockOpen(false);
    try {
      localStorage.setItem(EDGE_KEY, next ? '1' : '0');
    } catch {
      /* solo dura esta visita */
    }
  };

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

  if (pathname?.startsWith('/bandeja') || off.includes('/bandeja') || !allowed) return null;
  const activeItem = dock.items.find((i) => i.id === dock.active) ?? null;

  return (
    <>
      {/* Escritorio: una sola ventana con la lista y los chats abiertos como pestañas */}
      <AnimatePresence>
        {dock.open && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            style={{ originX: 1, originY: 1 }}
            className="fixed bottom-4 right-[5.5rem] z-[48] hidden h-[min(74vh,600px)] w-[380px] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl ring-1 ring-black/5 lg:flex"
          >
            {/* Barra: regresar a la lista, nombre y acciones */}
            <div className="flex items-center gap-1.5 bg-gradient-to-r from-emerald-500 to-teal-500 px-2 py-1.5 text-white">
              {activeItem ? (
                <button type="button" onClick={() => setDockActive(null)} title="Ver todos los chats" className="rounded-md p-1 transition hover:bg-white/20">
                  <ArrowLeft className="h-4 w-4" />
                </button>
              ) : (
                <Inbox className="ml-1 h-4 w-4" />
              )}
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{activeItem ? activeItem.name : 'Bandeja'}</span>
              <Link
                href={activeItem ? `/bandeja?c=${activeItem.id}` : '/bandeja'}
                onClick={() => setDockOpen(false)}
                title="Abrir en la Bandeja"
                className="rounded-md p-1 transition hover:bg-white/20"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </Link>
              <button type="button" onClick={() => setDockOpen(false)} title="Minimizar" className="rounded-md p-1 transition hover:bg-white/20">
                <Minus className="h-4 w-4" />
              </button>
            </div>

            {/* Pestañas: los chats que tienes abiertos */}
            {dock.items.length > 0 && <DockTabs items={dock.items} active={dock.active} />}

            <div className="flex min-h-0 flex-1">
              {activeItem ? (
                <ConversationPanel key={activeItem.id} id={activeItem.id} me={me} canAssign={false} team={[]} onChanged={() => undefined} compact />
              ) : (
                <DockList />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Minimizada: pestañita verde en la orilla derecha (arriba de la del chat interno) que no tapa la pantalla */}
      {docked && !dock.open && (
        <button
          type="button"
          onClick={() => setDockOpen(true)}
          aria-label={unread ? `Abrir Bandeja (${unread} sin leer)` : 'Abrir Bandeja'}
          title="Abrir Bandeja"
          className={cn(
            'tf-fab tf-fab-green tf-fab-tab group fixed bottom-40 right-0 z-[48] hidden h-12 w-3 items-center justify-center rounded-l-xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white opacity-80 hover:w-10 hover:opacity-100 focus-visible:w-10 focus-visible:opacity-100 lg:flex',
            unread > 0 && 'tf-fab-pulse'
          )}
        >
          <Inbox className="h-5 w-5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
          {unread > 0 && <span className="absolute left-0.5 top-1 h-2 w-2 rounded-full bg-rose-500 ring-1 ring-white" />}
        </button>
      )}

      {/* Burbuja verde (encima de la del chat interno). En el celular solo si hay chats abiertos y lleva a la Bandeja */}
      <div
        className={cn(
          'group fixed right-4 z-[48] bottom-[calc(5.5rem+env(safe-area-inset-bottom))] transition-[bottom] duration-300',
          // Escritorio: arriba de la burbuja del chat interno; si esa se minimizo, baja a la esquina
          chatBubble.bubble ? 'lg:bottom-20' : 'lg:bottom-4',
          // Con la ventana del chat interno abierta no se asoma por detras
          chatBubble.open && !dock.open && 'lg:pointer-events-none lg:opacity-0',
          !dock.items.length && 'hidden lg:block',
          // Minimizada a la orilla: en escritorio no se ve la burbuja (salvo con la ventana abierta, para cerrarla)
          docked && !dock.open && 'lg:hidden'
        )}
      >
        <motion.button
          type="button"
          onClick={() => {
            if (!window.matchMedia('(min-width: 1024px)').matches) return router.push(dock.active ? `/bandeja?c=${dock.active}` : '/bandeja');
            setDockOpen(!dock.open);
          }}
          onPointerEnter={() => dock.active && prefetchConversation(dock.active)}
          whileHover={{ scale: 1.08, y: -2 }}
          whileTap={{ scale: 0.9, y: 0 }}
          transition={{ type: 'spring', stiffness: 500, damping: 22 }}
          aria-label={unread ? `Bandeja, ${unread} chats sin leer` : 'Bandeja'}
          title="Bandeja"
          className={cn(
            'tf-fab tf-fab-green relative flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-500 text-white',
            !dock.open && unread > 0 && 'tf-fab-pulse'
          )}
        >
          {dock.open ? <X className="h-5 w-5" /> : <Inbox className="h-5 w-5" />}
          {!dock.open && unread > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold ring-2 ring-background">
              {badgeLabel(unread)}
            </span>
          )}
        </motion.button>
        {/* Minimizar a la orilla / volver a fijar la burbuja */}
        <button
          type="button"
          onClick={toggleDocked}
          aria-label={docked ? 'Mostrar siempre la burbuja de la Bandeja' : 'Minimizar la burbuja de la Bandeja a la orilla'}
          title={docked ? 'Mostrar siempre la burbuja' : 'Minimizar a la orilla'}
          className="absolute -left-2 -top-2 hidden h-5 w-5 items-center justify-center rounded-full border bg-card text-muted-foreground opacity-0 shadow transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 lg:flex"
        >
          {docked ? <Pin className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
        </button>
      </div>
    </>
  );
}

function DockTabs({ items, active }: { items: DockItem[]; active: string | null }) {
  return (
    <div className="flex items-center gap-1 overflow-x-auto border-b bg-muted/40 px-2 py-1.5 [scrollbar-width:none]">
      {items.map((it) => {
        const on = it.id === active;
        return (
          <div key={it.id} className="group relative shrink-0">
            <button
              type="button"
              onClick={() => setDockActive(it.id)}
              onPointerEnter={() => prefetchConversation(it.id)}
              title={it.name}
              className={cn(
                'flex max-w-[8.5rem] items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5 text-xs font-medium transition',
                on ? 'bg-background shadow-sm ring-1 ring-emerald-500/40' : 'text-muted-foreground hover:bg-background/70'
              )}
            >
              <ContactAvatar name={it.name} channel={it.channel} size={22} />
              <span className="truncate">{it.name}</span>
            </button>
            <button
              type="button"
              onClick={() => undockConversation(it.id)}
              aria-label={`Cerrar ${it.name}`}
              className="absolute -right-1 -top-1 hidden h-4 w-4 items-center justify-center rounded-full bg-foreground/80 text-background group-hover:flex"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Lista de chats dentro de la ventana: la misma de la Bandeja (se pinta al instante desde memoria). */
function DockList() {
  const { data: session } = useSession();
  const me = (session?.user as { id?: string } | undefined)?.id ?? '';
  useChatDraftsVersion();
  const [data, setData] = useState<ListData | null>(() => getCachedList<ListData>(''));
  const [q, setQ] = useState('');
  const req = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const id = ++req.current;
    try {
      const res = await fetch('/api/inbox/conversations', { cache: 'no-store' });
      if (id !== req.current) return;
      if (!res.ok) return;
      const body = (await res.json()) as ListData;
      if (id !== req.current) return;
      setData(body);
      cacheList('', body);
    } catch {
      /* sin red: se queda la ultima lista */
    }
  }, []);

  useEffect(() => {
    load();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);
  // Tiempo real: solo los chats que cambiaron (el que recibe un mensaje sube animado)
  const changed = useRef(new Set<string>());
  const dataRef = useRef(data);
  dataRef.current = data;
  const flush = useCallback(async () => {
    const ids = Array.from(changed.current);
    changed.current.clear();
    if (!dataRef.current || ids.includes('*') || ids.length > 20) return load();
    const r = req.current;
    try {
      const res = await fetch(`/api/inbox/conversations?ids=${ids.join(',')}`, { cache: 'no-store' });
      if (!res.ok) return load();
      const body = (await res.json()) as { cards: InboxCardDTO[] };
      if (r !== req.current) return;
      setData((d) => {
        if (!d) return d;
        const next = { ...d, cards: mergeCards(d.cards, body.cards, ids).cards };
        cacheList('', next);
        return next;
      });
    } catch {
      /* sin red: se queda la ultima lista */
    }
  }, [load]);
  useRealtimeEvent<{ conversationId?: string } | undefined>('inbox:update', (d) => {
    changed.current.add(d?.conversationId && ID_RE.test(d.conversationId) ? d.conversationId : '*');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 150);
  });
  useEffect(() => {
    const onBack = () => load();
    window.addEventListener('tf-connection-back', onBack);
    return () => window.removeEventListener('tf-connection-back', onBack);
  }, [load]);

  // Por tandas al hacer scroll
  const [shown, setShown] = useState(DOCK_PAGE);
  useEffect(() => setShown(DOCK_PAGE), [q]);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && setShown((n) => n + DOCK_PAGE), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  });

  const cards = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = (data?.cards ?? []).filter((c) => c.status !== 'CLOSED' && (!t || c.contactName.toLowerCase().includes(t) || (c.lastPreview ?? '').toLowerCase().includes(t)));
    const pin = (c: InboxCardDTO) => (data && c.pinnedBy.includes(data.me) ? 1 : 0);
    return list.sort((a, b) => pin(b) - pin(a) || Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt));
  }, [data, q]);

  return (
    // min-w-0: sin esto la lista crece al ancho del texto mas largo y se corta a la derecha
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="border-b p-2">
        <label className="flex items-center gap-2 rounded-xl bg-muted/60 px-3 py-1.5 text-sm">
          <Search className="h-3.5 w-3.5 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar chat" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground" />
        </label>
      </div>
      <div className="flex-1 overflow-y-auto">
        {!data ? (
          <div className="space-y-1 p-2">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 rounded-xl p-2">
                <div className="h-10 w-10 animate-pulse rounded-full bg-muted" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-3/4 animate-pulse rounded bg-muted" />
                </div>
              </div>
            ))}
          </div>
        ) : cards.length === 0 ? (
          <p className="px-6 py-12 text-center text-sm text-muted-foreground">{q ? `Nada con «${q.trim()}»` : 'Aún no hay chats'}</p>
        ) : (
          cards.slice(0, shown).map((c) => (
            <motion.button
              key={c.id}
              layout="position"
              transition={{ type: 'spring', stiffness: 520, damping: 42 }}
              type="button"
              onPointerEnter={() => prefetchConversation(c.id)}
              onClick={() => dockConversation({ id: c.id, name: c.contactName, channel: c.channel })}
              className="flex w-full items-center gap-3 border-b px-3 py-2.5 text-left transition-colors hover:bg-muted/50"
            >
              <ContactAvatar name={c.contactName} channel={c.channel} size={40} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className={cn('min-w-0 flex-1 truncate text-sm', c.unread > 0 ? 'font-bold' : 'font-semibold')}>{c.contactName}</span>
                  <span className={cn('shrink-0 text-[11px] tabular-nums', c.unread > 0 ? 'font-semibold text-[#1da851]' : 'text-muted-foreground')}>{shortTime(c.lastMessageAt)}</span>
                </span>
                <span className="mt-0.5 flex items-center gap-2">
                  <span className={cn('min-w-0 flex-1 truncate text-[13px]', c.unread > 0 ? 'text-foreground' : 'text-muted-foreground')}>
                    <TypingOr id={c.id} me={me}>
                    {draftPreview(me, `inbox:${c.id}`) ? (
                      <>
                        <span className="font-medium text-[#1da851]">Borrador: </span>
                        {draftPreview(me, `inbox:${c.id}`)}
                      </>
                    ) : (
                      <>
                        {c.lastDirection === 'OUT' && <span className="text-muted-foreground">Tú: </span>}
                        {c.lastPreview || '—'}
                      </>
                    )}
                    </TypingOr>
                  </span>
                  {c.unread > 0 && (
                    <span className="min-w-[1.25rem] shrink-0 rounded-full bg-[#25D366] px-1.5 text-center text-[10px] font-bold leading-5 text-white">{c.unread}</span>
                  )}
                </span>
              </span>
            </motion.button>
          ))
        )}
        {cards.length > shown && <div ref={sentinel} className="h-10" aria-hidden />}
      </div>
    </div>
  );
}
