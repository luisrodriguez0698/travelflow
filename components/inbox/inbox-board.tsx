'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { formatDistanceToNowStrict, isToday, format } from 'date-fns';
import { es } from 'date-fns/locale';
import { AnimatePresence, motion } from 'framer-motion';
import { Bot, Columns3, History, Inbox, Maximize2, MessagesSquare, Minimize2, PlugZap, Search, UserRound, UserX, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { EmptyState } from '@/components/empty-state';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { LEAD_STAGES, STAGE_ORDER, type LeadStage } from '@/lib/lead-rules';
import { CHANNEL_KEYS, CHANNELS, windowHoursLeft, type Channel, type InboxCardDTO } from '@/lib/inbox-shared';
import { ChannelIcon, ContactAvatar } from './channel-icon';
import { ConversationPanel, StagePill } from './conversation-panel';
import { MobileChatShell } from '@/components/chat/mobile-chat-shell';

interface BoardData {
  cards: InboxCardDTO[];
  me: string;
  canAssign: boolean;
  team: { id: string; name: string }[];
}
type View = 'chats' | 'board';
type Tab = 'all' | 'unread' | 'mine';

const VIEW_KEY = 'tf-inbox-view';
const FOCUS_KEY = 'tf-inbox-focus';
const CLIENT_COLUMN = { label: 'Clientes', hint: 'Clientes que respondieron un aviso (sin prospecto). Muévelos a una etapa si quieren un nuevo viaje.', dot: 'bg-teal-500' };

const shortTime = (iso: string) => {
  const d = new Date(iso);
  if (isToday(d)) return Date.now() - d.getTime() < 60_000 ? 'ahora' : formatDistanceToNowStrict(d, { locale: es }).replace(' minutos', ' min').replace(' minuto', ' min').replace(' horas', ' h').replace(' hora', ' h');
  return format(d, 'd MMM', { locale: es });
};

export function InboxBoard() {
  const router = useRouter();
  const params = useSearchParams();
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('chats');
  const [tab, setTab] = useState<Tab>('all');
  const [channel, setChannel] = useState<Channel | 'ALL'>('ALL');
  const [history, setHistory] = useState(false);
  const [q, setQ] = useState('');
  // Quien atiende: 'ALL' | 'none' | 'ai' | userId
  const [assigned, setAssigned] = useState('ALL');
  // Pantalla completa (como WhatsApp Web): la bandeja cubre todo, sin perder lista ni ficha
  const [focus, setFocus] = useState(false);
  const [openId, setOpenId] = useState<string | null>(params.get('c'));
  // ?c=<id> tambien estando ya en la bandeja (botones de WhatsApp en modo NIIX)
  const cParam = params.get('c');
  useEffect(() => {
    if (!cParam) return;
    setOpenId(cParam);
    setView('chats');
  }, [cParam]);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    const saved = localStorage.getItem(VIEW_KEY);
    if (saved === 'board' || saved === 'chats') setView(saved);
    if (localStorage.getItem(FOCUS_KEY) === '1') setFocus(true);
  }, []);
  const toggleFocus = useCallback((v: boolean) => {
    setFocus(v);
    localStorage.setItem(FOCUS_KEY, v ? '1' : '0');
  }, []);
  // Esc sale de pantalla completa (si no hay un dialogo abierto encima)
  useEffect(() => {
    if (!focus) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"],[role="listbox"],[role="menu"]')) toggleFocus(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focus, toggleFocus]);
  // Celular: el chat abierto va a pantalla completa y se acomoda al teclado (como WhatsApp)
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setPhone(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Con la bandeja encima, la pagina de atras no se desplaza
  const covering = view === 'chats' && (focus || !!openId);
  useEffect(() => {
    if (!covering) return;
    const mobile = window.matchMedia('(max-width: 767px)').matches;
    if (!focus && !mobile) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [covering, focus]);
  const changeView = (v: View) => {
    setView(v);
    localStorage.setItem(VIEW_KEY, v);
  };

  const load = useCallback(async () => {
    const id = ++reqId.current;
    const sp = new URLSearchParams();
    if (channel !== 'ALL') sp.set('channel', channel);
    if (tab === 'mine') sp.set('mine', '1');
    if (history) sp.set('history', '1');
    if (assigned !== 'ALL') sp.set('assigned', assigned);
    if (q.trim()) sp.set('q', q.trim());
    try {
      const res = await fetch(`/api/inbox/conversations?${sp}`, { cache: 'no-store' });
      const body = await res.json().catch(() => null);
      if (id !== reqId.current) return;
      if (!res.ok) {
        setError(body?.error ?? 'No se pudo cargar la bandeja');
        return;
      }
      setError(null);
      setData(body);
    } catch {
      if (id === reqId.current) setError('Sin conexión. Reintentando…');
    }
  }, [channel, tab, history, assigned, q]);

  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  // Tiempo real: cualquier cambio en una conversacion recarga la lista (agrupado)
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useRealtimeEvent('inbox:update', () => {
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(load, 350);
  });

  const open = (id: string | null) => {
    setOpenId(id);
    const sp = new URLSearchParams(window.location.search);
    if (id) sp.set('c', id);
    else sp.delete('c');
    router.replace(`/bandeja${sp.size ? `?${sp}` : ''}`, { scroll: false });
    // Al abrir se marca como leido: se refleja de inmediato en la lista
    if (id) setData((d) => (d ? { ...d, cards: d.cards.map((c) => (c.id === id ? { ...c, unread: 0 } : c)) } : d));
  };

  const moveTo = async (card: InboxCardDTO, stage: LeadStage) => {
    if (card.stage === stage) return;
    setData((d) => (d ? { ...d, cards: d.cards.map((c) => (c.id === card.id ? { ...c, stage } : c)) } : d));
    const res = await fetch(`/api/inbox/conversations/${card.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stage }) });
    if (!res.ok) {
      toast.error((await res.json().catch(() => null))?.error ?? 'No se pudo mover');
      load();
    } else if (stage === 'WON') {
      toast.success('¡Vendido! 🎉', { action: card.leadId ? { label: 'Registrar venta', onClick: () => router.push(`/sales/new?lead=${card.leadId}`) } : undefined });
    }
  };

  const all = useMemo(() => data?.cards ?? [], [data]);
  const cards = useMemo(() => (tab === 'unread' ? all.filter((c) => c.unread > 0) : all), [all, tab]);
  const unreadChats = all.filter((c) => c.unread > 0).length;
  const empty = all.length === 0 && !q && channel === 'ALL' && tab === 'all' && !history && assigned === 'ALL';
  const filterProps = { tab, setTab, channel, setChannel, history, setHistory, q, setQ, unread: unreadChats, assigned, setAssigned, me: data?.me ?? '', canAssign: !!data?.canAssign, team: data?.team ?? [] };

  if (error && !data) {
    return (
      <Card>
        <EmptyState
          icon={PlugZap}
          title="Bandeja no disponible"
          description={error}
          action={
            <Button asChild variant="outline">
              <Link href="/mejorar?modulo=omnicanal">Ver planes</Link>
            </Button>
          }
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Encabezado */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            Bandeja
            <AnimatePresence>
              {unreadChats > 0 && (
                <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} className="rounded-full bg-[#25D366] px-2 py-0.5 text-xs font-semibold text-white">
                  {unreadChats} sin leer
                </motion.span>
              )}
            </AnimatePresence>
          </h1>
          <p className="text-sm text-muted-foreground">WhatsApp, Facebook e Instagram en un solo lugar.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex rounded-xl border bg-muted/40 p-1">
            {(
              [
                ['chats', MessagesSquare, 'Chats'],
                ['board', Columns3, 'Tablero'],
              ] as const
            ).map(([v, Icon, label]) => (
              <button key={v} type="button" onClick={() => changeView(v)} aria-pressed={view === v} className="relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold">
                {view === v && <motion.span layoutId="inbox-view-pill" className="absolute inset-0 rounded-lg bg-background shadow-sm" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                <Icon className={cn('relative h-3.5 w-3.5', view === v ? 'text-primary' : 'text-muted-foreground')} />
                <span className={cn('relative', view === v ? 'text-foreground' : 'text-muted-foreground')}>{label}</span>
              </button>
            ))}
          </div>
          {view === 'chats' && (
            <Button variant="outline" size="sm" className="hidden h-9 rounded-xl md:inline-flex" onClick={() => toggleFocus(true)} title="Pantalla completa (Esc para salir)">
              <Maximize2 className="mr-1.5 h-4 w-4" /> Pantalla completa
            </Button>
          )}
          <Button asChild variant="outline" size="sm" className="h-9 rounded-xl">
            <Link href="/bandeja/conexiones">
              <PlugZap className="mr-1.5 h-4 w-4" /> Conexiones
            </Link>
          </Button>
        </div>
      </div>

      {empty && data ? (
        <Card>
          <EmptyState
            icon={Inbox}
            title="Aún no hay chats"
            description="Conecta tu WhatsApp (y el admin, Facebook e Instagram de la agencia). Cada mensaje nuevo aparecerá aquí al instante."
            action={
              <Button asChild variant="gradient">
                <Link href="/bandeja/conexiones">
                  <PlugZap className="mr-1.5 h-4 w-4" /> Conectar un canal
                </Link>
              </Button>
            }
          />
        </Card>
      ) : view === 'chats' ? (
        /* ── Vista de chats: lista · conversacion · ficha ── */
        <Card
          className={cn(
            'flex overflow-hidden shadow-sm',
            focus
              ? 'fixed inset-0 z-[45] h-[100dvh] rounded-none border-0 md:animate-in md:fade-in-0 md:zoom-in-95'
              : 'h-[calc(100dvh-11rem)] min-h-[34rem] rounded-2xl',
          )}
        >
          <div className={cn('flex w-full shrink-0 flex-col border-r md:w-[21rem]', focus && '2xl:w-[25rem]')}>
            {focus && (
              <div className="flex items-center gap-2 border-b px-3 py-2">
                <Inbox className="h-4 w-4 text-primary" />
                <span className="text-sm font-semibold">Bandeja</span>
                {unreadChats > 0 && <span className="rounded-full bg-[#25D366] px-1.5 text-[10px] font-bold leading-5 text-white">{unreadChats}</span>}
                <Button size="sm" variant="ghost" className="ml-auto h-7 gap-1 px-2 text-xs text-muted-foreground" onClick={() => toggleFocus(false)} title="Salir de pantalla completa (Esc)">
                  <Minimize2 className="h-3.5 w-3.5" /> Salir
                </Button>
              </div>
            )}
            <ListFilters {...filterProps} />
            <div className="flex-1 overflow-y-auto">
              {!data ? (
                <ListSkeleton />
              ) : cards.length === 0 ? (
                <p className="px-6 py-12 text-center text-sm text-muted-foreground">{tab === 'unread' ? '¡Todo leído! 🎉' : 'Nada por aquí'}</p>
              ) : (
                <AnimatePresence initial={false}>
                  {cards.map((c) => (
                    <ChatRow key={c.id} c={c} me={data.me} active={openId === c.id} onOpen={() => open(c.id)} />
                  ))}
                </AnimatePresence>
              )}
            </div>
          </div>
          {openId && data && phone && (
            <MobileChatShell layer="page">
              <ConversationPanel key={openId} id={openId} me={data.me} canAssign={data.canAssign} team={data.team} onChanged={load} onBack={() => open(null)} />
            </MobileChatShell>
          )}
          <div className="hidden min-w-0 flex-1 flex-col md:flex">
            {openId && data && !phone ? (
              <ConversationPanel key={openId} id={openId} me={data.me} canAssign={data.canAssign} team={data.team} onChanged={load} onBack={() => open(null)} details />
            ) : (
              <div className="tf-inbox-canvas flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex -space-x-2">
                  {CHANNEL_KEYS.map((c) => (
                    <ChannelIcon key={c} channel={c} className="h-11 w-11 ring-4 ring-background" />
                  ))}
                </motion.div>
                <p className="font-semibold">Elige un chat para empezar</p>
                <p className="max-w-xs text-sm text-muted-foreground">Responde, mueve la etapa y convierte en venta sin salir de aquí.</p>
              </div>
            )}
          </div>
        </Card>
      ) : (
        /* ── Vista de tablero (embudo) ── */
        <div className="space-y-3">
          <ListFilters inline {...filterProps} />
          <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
            <div className="flex min-w-max snap-x gap-3">
              {[...(cards.some((c) => c.stage === 'CLIENT') ? [{ key: 'CLIENT', ...CLIENT_COLUMN }] : []), ...STAGE_ORDER.map((s) => ({ key: s, label: LEAD_STAGES[s].label, hint: LEAD_STAGES[s].hint, dot: LEAD_STAGES[s].dot }))].map((col) => {
                const items = cards.filter((c) => c.stage === col.key);
                const droppable = col.key !== 'CLIENT';
                return (
                  <div
                    key={col.key}
                    onDragOver={(e) => {
                      if (!droppable) return;
                      e.preventDefault();
                      setDragOver(col.key);
                    }}
                    onDragLeave={() => setDragOver((d) => (d === col.key ? null : d))}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOver(null);
                      const card = cards.find((c) => c.id === e.dataTransfer.getData('text/plain'));
                      if (card && droppable) moveTo(card, col.key as LeadStage);
                    }}
                    className={cn('flex w-[17.5rem] shrink-0 snap-start flex-col rounded-2xl border bg-muted/30 transition-all', dragOver === col.key && 'scale-[1.01] border-primary bg-primary/5 shadow-md')}
                  >
                    <div className="flex items-center gap-2 px-3 pb-2 pt-3" title={col.hint}>
                      <span className={cn('h-2 w-2 rounded-full', col.dot)} />
                      <span className="text-sm font-semibold">{col.label}</span>
                      <span className="rounded-full bg-background px-1.5 text-[11px] font-semibold tabular-nums text-muted-foreground">{items.length}</span>
                    </div>
                    <div className="flex max-h-[calc(100dvh-19rem)] min-h-[8rem] flex-col gap-2 overflow-y-auto px-2 pb-2">
                      <AnimatePresence initial={false}>
                        {items.map((c) => (
                          <BoardCard key={c.id} c={c} me={data?.me ?? ''} onOpen={() => open(c.id)} />
                        ))}
                      </AnimatePresence>
                      {items.length === 0 && <p className="rounded-xl border border-dashed px-3 py-6 text-center text-[11px] text-muted-foreground">{droppable ? 'Arrastra aquí' : 'Vacío'}</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <Sheet open={!!openId} onOpenChange={(v) => !v && open(null)}>
            <SheetContent side="right" hideClose className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
              <SheetTitle className="sr-only">Conversación</SheetTitle>
              {openId && data && <ConversationPanel key={openId} id={openId} me={data.me} canAssign={data.canAssign} team={data.team} onChanged={load} onClose={() => open(null)} />}
            </SheetContent>
          </Sheet>
        </div>
      )}
    </div>
  );
}

function ListFilters({
  tab,
  setTab,
  channel,
  setChannel,
  history,
  setHistory,
  q,
  setQ,
  unread,
  assigned,
  setAssigned,
  me,
  canAssign,
  team,
  inline,
}: {
  tab: Tab;
  setTab: (t: Tab) => void;
  channel: Channel | 'ALL';
  setChannel: (c: Channel | 'ALL') => void;
  history: boolean;
  setHistory: (fn: (v: boolean) => boolean) => void;
  q: string;
  setQ: (v: string) => void;
  unread: number;
  assigned: string;
  setAssigned: (v: string) => void;
  me: string;
  canAssign: boolean;
  team: { id: string; name: string }[];
  inline?: boolean;
}) {
  return (
    <div className={cn(inline ? 'flex flex-wrap items-center gap-2' : 'space-y-2.5 border-b p-3')}>
      <div className={cn('relative flex rounded-xl bg-muted/60 p-1', inline && 'order-2')}>
        {(
          [
            ['all', 'Todos'],
            ['unread', unread ? `Sin leer · ${unread}` : 'Sin leer'],
            ['mine', 'Míos'],
          ] as const
        ).map(([t, label]) => (
          <button key={t} type="button" onClick={() => setTab(t)} aria-pressed={tab === t} className="relative flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold">
            {tab === t && <motion.span layoutId={inline ? 'inbox-tab-inline' : 'inbox-tab'} className="absolute inset-0 rounded-lg bg-background shadow-sm" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
            <span className={cn('relative whitespace-nowrap', tab === t ? 'text-foreground' : 'text-muted-foreground')}>{label}</span>
          </button>
        ))}
      </div>
      <div className={cn('flex items-center gap-2', inline && 'order-1 min-w-[14rem] flex-1 sm:max-w-sm')}>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar contactos" className="h-9 rounded-xl bg-muted/40 pl-9" />
        </div>
        <AssignedFilter value={assigned} onChange={setAssigned} me={me} canAssign={canAssign} team={team} />
      </div>
      <div className={cn('flex items-center gap-1', inline && 'order-3')}>
        <button
          type="button"
          onClick={() => setChannel('ALL')}
          className={cn('rounded-lg px-2.5 py-1 text-xs font-semibold transition', channel === 'ALL' ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-accent')}
        >
          Todas
        </button>
        {CHANNEL_KEYS.map((c) => (
          <button
            key={c}
            type="button"
            title={CHANNELS[c].label}
            onClick={() => setChannel(channel === c ? 'ALL' : c)}
            aria-pressed={channel === c}
            className={cn('rounded-full p-0.5 transition hover:scale-110', channel === c ? 'ring-2 ring-offset-2 ring-offset-background ' + CHANNELS[c].ring : channel !== 'ALL' && 'opacity-40 grayscale')}
          >
            <ChannelIcon channel={c} className="h-6 w-6" />
          </button>
        ))}
        <button
          type="button"
          onClick={() => setHistory((v) => !v)}
          aria-pressed={history}
          title="Chats de canales desconectados (historial)"
          className={cn('ml-auto flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition', history ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent')}
        >
          <History className="h-3.5 w-3.5" /> Historial
        </button>
      </div>
    </div>
  );
}

/** Filtro "quien atiende": cualquiera, nadie, tu, la IA o (quien supervisa) cada persona del equipo. */
function AssignedFilter({ value, onChange, me, canAssign, team }: { value: string; onChange: (v: string) => void; me: string; canAssign: boolean; team: { id: string; name: string }[] }) {
  const others = canAssign ? team.filter((u) => u.id !== me) : [];
  const active = value !== 'ALL';
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        title="Quién lo atiende"
        className={cn('h-9 w-auto max-w-[9.5rem] shrink-0 gap-1 rounded-xl px-2.5 text-xs [&>span]:truncate', active ? 'border-primary/40 bg-primary/10 font-semibold text-primary' : 'bg-muted/40 text-muted-foreground')}
      >
        <Users className="h-3.5 w-3.5 shrink-0" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectItem value="ALL">Atiende: todos</SelectItem>
        <SelectItem value="none">
          <span className="flex items-center gap-1.5"><UserX className="h-3.5 w-3.5" /> Sin asignar</span>
        </SelectItem>
        {me && (
          <SelectItem value={me}>
            <span className="flex items-center gap-1.5"><UserRound className="h-3.5 w-3.5" /> Tú</span>
          </SelectItem>
        )}
        <SelectItem value="ai">
          <span className="flex items-center gap-1.5"><Bot className="h-3.5 w-3.5" /> IA (automático)</span>
        </SelectItem>
        {others.length > 0 && <SelectSeparator />}
        {others.map((u) => (
          <SelectItem key={u.id} value={u.id}>
            {u.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ChatRow({ c, me, active, onOpen }: { c: InboxCardDTO; me: string; active: boolean; onOpen: () => void }) {
  const hours = windowHoursLeft(c.lastInboundAt);
  return (
    <motion.button
      layout="position"
      type="button"
      onClick={onOpen}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className={cn(
        'relative flex w-full gap-3 border-b px-3 py-3 text-left transition-colors',
        active ? 'bg-primary/[0.06]' : 'hover:bg-muted/50',
        !c.connectionActive && 'opacity-70'
      )}
    >
      {active && <motion.span layoutId="inbox-row-active" className="absolute inset-y-0 left-0 w-[3px] rounded-r bg-primary" />}
      <ContactAvatar name={c.contactName} channel={c.channel} size={44} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className={cn('min-w-0 flex-1 truncate text-sm', c.unread > 0 ? 'font-bold' : 'font-semibold')}>{c.contactName}</p>
          <span className={cn('shrink-0 text-[11px] tabular-nums', c.unread > 0 ? 'font-semibold text-[#1da851]' : 'text-muted-foreground')}>{shortTime(c.lastMessageAt)}</span>
        </div>
        <div className="mt-1 flex items-center gap-1.5">
          <StagePill stage={c.stage} />
          {hours > 0 && hours <= 3 && <span className="text-[10px] font-medium text-amber-600">⏳ {hours} h</span>}
        </div>
        <div className="mt-1 flex items-center gap-2">
          <p className={cn('min-w-0 flex-1 truncate text-[13px]', c.unread > 0 ? 'text-foreground' : 'text-muted-foreground')}>
            {c.lastDirection === 'OUT' && <span className="text-muted-foreground">Tú: </span>}
            {c.lastPreview || '—'}
          </p>
          {c.unread > 0 ? (
            <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="min-w-[1.25rem] shrink-0 rounded-full bg-[#25D366] px-1.5 text-center text-[10px] font-bold leading-5 text-white">
              {c.unread}
            </motion.span>
          ) : c.assignedUserId ? (
            <span className="shrink-0 text-[10px] text-muted-foreground">{c.assignedUserId === me ? 'Tú' : c.assignedName?.split(' ')[0]}</span>
          ) : null}
        </div>
      </div>
    </motion.button>
  );
}

function BoardCard({ c, me, onOpen }: { c: InboxCardDTO; me: string; onOpen: () => void }) {
  return (
    <motion.div layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.2 }}>
      <button
        type="button"
        draggable
        onDragStart={(e) => e.dataTransfer.setData('text/plain', c.id)}
        onClick={onOpen}
        className={cn(
          'group relative w-full cursor-grab overflow-hidden rounded-xl border bg-card p-3 pl-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md active:cursor-grabbing',
          !c.connectionActive && 'opacity-70'
        )}
      >
        <span className={cn('absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b', CHANNELS[c.channel].bar)} />
        <div className="flex items-start gap-2.5">
          <ContactAvatar name={c.contactName} channel={c.channel} size={34} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5">
              <p className={cn('min-w-0 flex-1 truncate text-sm', c.unread > 0 ? 'font-bold' : 'font-semibold')}>{c.contactName}</p>
              <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">{shortTime(c.lastMessageAt)}</span>
            </div>
            <p className={cn('mt-0.5 line-clamp-2 text-xs', c.unread > 0 ? 'text-foreground' : 'text-muted-foreground')}>
              {c.lastDirection === 'OUT' && <span className="text-muted-foreground">Tú: </span>}
              {c.lastPreview || '—'}
            </p>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-1.5 pl-[2.6rem]">
          <span className="truncate text-[10px] text-muted-foreground">{c.assignedUserId ? (c.assignedUserId === me ? 'Tú' : c.assignedName) : 'Sin asignar'}</span>
          {c.unread > 0 && <span className="ml-auto min-w-[1.25rem] rounded-full bg-[#25D366] px-1.5 text-center text-[10px] font-bold leading-5 text-white">{c.unread}</span>}
        </div>
      </button>
    </motion.div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-0">
      {Array.from({ length: 7 }).map((_, i) => (
        <div key={i} className="flex gap-3 border-b px-3 py-3">
          <div className="h-11 w-11 shrink-0 animate-pulse rounded-full bg-muted" />
          <div className="flex-1 space-y-2 py-1">
            <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
            <div className="h-2.5 w-1/3 animate-pulse rounded bg-muted" />
            <div className="h-2.5 w-5/6 animate-pulse rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}
