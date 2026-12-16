'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import { formatDistanceToNowStrict, isToday, format } from 'date-fns';
import { es } from 'date-fns/locale';
import { AnimatePresence, animate, motion, useMotionValue } from 'framer-motion';
import { AlarmClock, Archive, ArchiveRestore, ArrowLeft, Check, Mail, MailOpen, MoreHorizontal, Pin, BarChart3, BellRing, Bot, Loader2, Tag as TagIcon, Columns3, History, Inbox, Maximize2, MessagesSquare, Minimize2, PlugZap, Search, UserRound, UserX, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { LEAD_STAGES, STAGE_ORDER, type LeadStage } from '@/lib/lead-rules';
import { MAX_PINS, MAX_TAGS_PER_CHAT, CHANNEL_KEYS, CHANNELS, isChannel, type MessageHit, isReminder, isSnoozed, waitingLabel, waitingMinutes, windowHoursLeft, type Channel, type InboxCardDTO } from '@/lib/inbox-shared';
import { ChannelIcon, ContactAvatar } from './channel-icon';
import { ConversationPanel, StagePill } from './conversation-panel';
import { TAG_STYLE, TagChips, useInboxTags } from './tags';
import { InboxMetrics } from './inbox-metrics';
import { ChatRowMenu, archiveChange, pinChange, type RowChange } from './chat-row-menu';
import { BulkBar, type BulkAction } from './bulk-bar';
import { presets } from './snooze-menu';
import { cacheList, getCachedList, mergeCards, prefetchConversation } from '@/lib/inbox-cache';
import { draftPreview, useChatDraftsVersion } from '@/lib/chat-drafts';
import { TypingOr } from './typing-preview';
import { MobileChatShell } from '@/components/chat/mobile-chat-shell';

interface BoardData {
  cards: InboxCardDTO[];
  me: string;
  canAssign: boolean;
  team: { id: string; name: string }[];
  /** Cuantos chats hay archivados */
  archived: number;
}
type View = 'chats' | 'board' | 'metrics';
type Tab = 'all' | 'unread' | 'mine' | 'snoozed';

const VIEW_KEY = 'tf-inbox-view';
/** Chats que se pintan por tanda en la lista */
const PAGE = 60;
const FOCUS_KEY = 'tf-inbox-focus';
/** Filtros que se recuerdan (p. ej. un supervisor que prefiere ver solo "Míos") */
const FILTERS_KEY = 'tf-inbox-filters';
const CLIENT_COLUMN = { label: 'Clientes', hint: 'Clientes que respondieron un aviso (sin prospecto). Muévelos a una etapa si quieren un nuevo viaje.', dot: 'bg-teal-500' };

const shortTime = (iso: string) => {
  const d = new Date(iso);
  if (isToday(d)) return Date.now() - d.getTime() < 60_000 ? 'ahora' : formatDistanceToNowStrict(d, { locale: es }).replace(' minutos', ' min').replace(' minuto', ' min').replace(' horas', ' h').replace(' hora', ' h');
  return format(d, 'd MMM', { locale: es });
};

export function InboxBoard() {
  const router = useRouter();
  const params = useSearchParams();
  // La ultima lista vista se pinta al instante (sin el esqueleto de carga) y se actualiza por detras
  const [data, setData] = useState<BoardData | null>(() => getCachedList<BoardData>(''));
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('chats');
  const [tab, setTab] = useState<Tab>('all');
  const [archivedView, setArchivedView] = useState(false);
  // Reloj de la bandeja: cada minuto se actualizan "sin responder" y los recordatorios
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const [channel, setChannel] = useState<Channel | 'ALL'>('ALL');
  const [history, setHistory] = useState(false);
  const [q, setQ] = useState('');
  // Quien atiende: 'ALL' | 'none' | 'ai' | userId
  const [assigned, setAssigned] = useState('ALL');
  // Buscar dentro de los mensajes (ademas de contactos): resultados y mensaje a abrir
  const [hits, setHits] = useState<MessageHit[] | null>(null);
  const [focusMsg, setFocusMsg] = useState<{ id: string; conversationId: string; nonce: number } | null>(null);
  const searching = q.trim().length >= 2;
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return void setHits(null);
    setHits(null);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/inbox/search?q=${encodeURIComponent(term)}`, { cache: 'no-store', signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { hits: [] }))
        .then((b) => setHits(b.hits ?? []))
        .catch(() => {});
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);
  // Filtro por etiqueta ('ALL' o id)
  const [tagFilter, setTagFilter] = useState('ALL');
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

  // Se espera a recuperar los filtros guardados antes de pedir la lista (una sola consulta)
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    const saved = localStorage.getItem(VIEW_KEY);
    if (saved === 'board' || saved === 'chats' || saved === 'metrics') setView(saved);
    if (localStorage.getItem(FOCUS_KEY) === '1') setFocus(true);
    try {
      const f = JSON.parse(localStorage.getItem(FILTERS_KEY) ?? '{}') as Record<string, unknown>;
      if (f.tab === 'all' || f.tab === 'unread' || f.tab === 'mine') setTab(f.tab);
      if (f.channel === 'ALL' || isChannel(f.channel)) setChannel(f.channel as Channel | 'ALL');
      if (typeof f.assigned === 'string' && /^(ALL|none|ai|[\w-]{5,40})$/.test(f.assigned)) setAssigned(f.assigned);
      if (typeof f.tagFilter === 'string' && /^(ALL|[\w-]{5,40})$/.test(f.tagFilter)) setTagFilter(f.tagFilter);
    } catch {
      /* filtros guardados invalidos: los de siempre */
    }
    setRestored(true);
  }, []);
  useEffect(() => {
    if (!restored) return;
    try {
      localStorage.setItem(FILTERS_KEY, JSON.stringify({ tab: tab === 'snoozed' ? 'all' : tab, channel, assigned, tagFilter }));
    } catch {
      /* modo privado */
    }
  }, [restored, tab, channel, assigned, tagFilter]);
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

  // Filtros de la lista como parametros (los usan la carga completa y la de tiempo real)
  const listParams = useCallback(() => {
    const sp = new URLSearchParams();
    if (channel !== 'ALL') sp.set('channel', channel);
    if (tab === 'mine') sp.set('mine', '1');
    if (history) sp.set('history', '1');
    if (archivedView && view === 'chats') sp.set('archived', '1');
    if (assigned !== 'ALL') sp.set('assigned', assigned);
    if (tagFilter !== 'ALL') sp.set('tag', tagFilter);
    if (q.trim()) sp.set('q', q.trim());
    return sp;
  }, [channel, tab, history, assigned, tagFilter, q, archivedView, view]);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    const sp = listParams();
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
      cacheList(sp.toString(), body);
    } catch {
      if (id === reqId.current) setError('Sin conexión. Reintentando…');
    }
  }, [listParams]);

  useEffect(() => {
    if (!restored) return;
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q, restored]);

  // Tiempo real: solo se piden los chats que cambiaron y se acomodan en la lista (el que
  // recibe un mensaje sube solo, animado, respetando los fijados). Sin bajar toda la lista:
  // asi aguanta agencias con muchos chats y mensajes. Si cambian muchos a la vez, carga completa.
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconcile = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changed = useRef(new Set<string>());
  const dataRef = useRef(data);
  dataRef.current = data;
  const flush = useCallback(async () => {
    const ids = Array.from(changed.current);
    changed.current.clear();
    if (!dataRef.current || ids.includes('*') || ids.length > 20) return load();
    const req = reqId.current;
    const sp = listParams();
    sp.set('ids', ids.join(','));
    try {
      const res = await fetch(`/api/inbox/conversations?${sp}`, { cache: 'no-store' });
      if (!res.ok) return load();
      const body = (await res.json()) as { cards: InboxCardDTO[] };
      // Empezo una carga completa mientras tanto: esa trae lo mas nuevo
      if (req !== reqId.current) return;
      const current = dataRef.current;
      if (!current) return;
      const m = mergeCards(current.cards, body.cards, ids);
      setData((d) => (d ? { ...d, cards: mergeCards(d.cards, body.cards, ids).cards } : d));
      // Entro o salio un chat (nuevo, archivado...): en un momento se cuadran los contadores
      if (m.added || m.removed) {
        if (reconcile.current) clearTimeout(reconcile.current);
        reconcile.current = setTimeout(load, 3000);
      }
    } catch {
      /* sin red: al volver la conexion se recarga */
    }
  }, [listParams, load]);
  useRealtimeEvent<{ conversationId?: string } | undefined>('inbox:update', (d) => {
    changed.current.add(d?.conversationId && /^[\w-]{5,40}$/.test(d.conversationId) ? d.conversationId : '*');
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(flush, 150);
  });
  // Al volver la conexion: lista completa (pudo cambiar mucho)
  useEffect(() => {
    const onBack = () => load();
    window.addEventListener('tf-connection-back', onBack);
    return () => window.removeEventListener('tf-connection-back', onBack);
  }, [load]);

  // Se pintan por tandas al hacer scroll (cientos de chats sin trabar el celular)
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [channel, tab, history, assigned, tagFilter, q, archivedView, view]);
  // Seleccion de varios chats (null = no se esta seleccionando)
  const [selected, setSelected] = useState<Set<string> | null>(null);
  useEffect(() => setSelected(null), [channel, tab, history, assigned, tagFilter, q, archivedView, view]);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && setShown((n) => n + PAGE), { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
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

  const openHit = (h: MessageHit) => {
    setView('chats');
    setFocusMsg({ id: h.messageId, conversationId: h.conversationId, nonce: Date.now() });
    open(h.conversationId);
  };
  const focusFor = (cid: string) => (focusMsg && focusMsg.conversationId === cid ? { id: focusMsg.id, nonce: focusMsg.nonce } : null);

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

  /** Cambios desde el menu de la lista: se ven al instante y se deshacen si el servidor dice que no */
  const changeRow = async (card: InboxCardDTO, change: RowChange) => {
    if (change.body.pinned && data && data.cards.filter((c) => c.pinnedBy.includes(data.me)).length >= MAX_PINS) {
      toast.error(`Solo puedes fijar ${MAX_PINS} chats. Quita uno primero.`);
      return;
    }
    // Archivar saca el chat de la lista al instante; el contador se ajusta solo
    const moved = change.body.status && change.body.status !== card.status ? (change.body.status === 'CLOSED' ? 1 : -1) : 0;
    setData((d) => (d ? { ...d, archived: Math.max(0, d.archived + moved), cards: d.cards.map((c) => (c.id === card.id ? { ...c, ...change.card } : c)) } : d));
    const res = await fetch(`/api/inbox/conversations/${card.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change.body) });
    if (!res.ok) {
      toast.error((await res.json().catch(() => null))?.error ?? 'No se pudo guardar');
      load();
      return;
    }
    const undo = change.undo;
    if (change.done) toast.success(change.done, undo ? { action: { label: 'Deshacer', onClick: () => changeRow({ ...card, ...change.card }, undo) } } : undefined);
    if (change.body.stage === 'WON') toast.success('¡Vendido! 🎉', { action: card.leadId ? { label: 'Registrar venta', onClick: () => router.push(`/sales/new?lead=${card.leadId}`) } : undefined });
  };

  // ── Varios a la vez ──
  const toggleSelect = (id: string) =>
    setSelected((s) => {
      const next = new Set(s ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('[role="menu"]') && setSelected(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  /** Se ve al instante en la lista; si el servidor no acepta, se recarga como estaba. */
  const runBulk = async (a: BulkAction) => {
    if (!selected?.size || !data) return;
    const ids = Array.from(selected);
    const patch = (c: InboxCardDTO): InboxCardDTO => {
      switch (a.action) {
        case 'read':
          return { ...c, unread: 0 };
        case 'unread':
          return { ...c, unread: Math.max(c.unread, 1) };
        case 'archive':
          return { ...c, status: 'CLOSED' };
        case 'unarchive':
          return { ...c, status: 'OPEN' };
        case 'assign':
          // Sin permiso de supervisar solo se toman los que no tienen a nadie
          if (!data.canAssign && c.assignedUserId) return c;
          return { ...c, assignedUserId: a.userId, assignedName: a.userId === data.me ? null : a.name };
        case 'tagAdd':
          return c.tags.includes(a.tagId) || c.tags.length >= MAX_TAGS_PER_CHAT ? c : { ...c, tags: [...c.tags, a.tagId] };
        case 'tagRemove':
          return { ...c, tags: c.tags.filter((t) => t !== a.tagId) };
        case 'snooze':
          return { ...c, snoozedUntil: a.until, snoozedBy: data.me };
      }
    };
    const moved = a.action === 'archive' ? ids.length : a.action === 'unarchive' ? -ids.length : 0;
    setData((d) => (d ? { ...d, archived: Math.max(0, d.archived + moved), cards: d.cards.map((c) => (selected.has(c.id) ? patch(c) : c)) } : d));
    setSelected(null);

    const { name: _n, label: _l, ...rest } = a as BulkAction & { name?: string; label?: string };
    const res = await fetch('/api/inbox/conversations/bulk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...rest, ids }) });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      toast.error(body?.error ?? 'No se pudo aplicar');
      load();
      return;
    }
    const n = body?.updated ?? ids.length;
    const chats = `${n} ${n === 1 ? 'chat' : 'chats'}`;
    const done =
      a.action === 'read' ? `${chats} marcados como leídos`
      : a.action === 'unread' ? `${chats} marcados como no leídos`
      : a.action === 'archive' ? `${chats} archivados`
      : a.action === 'unarchive' ? `${chats} de vuelta en la bandeja`
      : a.action === 'assign' ? (a.userId ? `${chats} asignados a ${a.userId === data.me ? 'ti' : a.name}` : `${chats} sin asignar`)
      : a.action === 'tagAdd' ? `«${a.name}» en ${chats}`
      : a.action === 'tagRemove' ? `«${a.name}» quitada de ${chats}`
      : a.action === 'snooze' ? `Te recuerdo ${chats} ${a.label}`
      : chats;
    toast.success(done, body?.skipped ? { description: `${body.skipped} no se pudieron (sin permiso o con el máximo de etiquetas).` } : undefined);
    if (body?.skipped) load();
  };

  const all = useMemo(() => data?.cards ?? [], [data]);
  const snoozedCount = useMemo(() => all.filter((c) => isSnoozed(c, now)).length, [all, now]);
  const cards = useMemo(() => {
    if (tab === 'snoozed') return all.filter((c) => isSnoozed(c, now)).sort((a, b) => Date.parse(a.snoozedUntil!) - Date.parse(b.snoozedUntil!));
    const awake = all.filter((c) => !isSnoozed(c, now) && (tab !== 'unread' || c.unread > 0));
    // Un recordatorio que ya llego sube como si fuera un mensaje nuevo
    const at = (c: InboxCardDTO) => Math.max(Date.parse(c.lastMessageAt), isReminder(c, now) ? Date.parse(c.snoozedUntil!) : 0);
    // Los que fijaste van primero
    const me = data?.me ?? '';
    const pin = (c: InboxCardDTO) => (c.pinnedBy.includes(me) ? 1 : 0);
    return awake.sort((a, b) => pin(b) - pin(a) || at(b) - at(a));
  }, [all, tab, now, data?.me]);
  // En la lista se ve al instante lo que archivas o sacas del archivo
  const listCards = useMemo(() => (view === 'chats' ? cards.filter((c) => (c.status === 'CLOSED') === archivedView) : cards.filter((c) => c.status !== 'CLOSED')), [cards, view, archivedView]);

  // Aviso cuando llega la hora de un recordatorio que pusiste tu
  const asleep = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!data) return;
    const sleeping = new Set(data.cards.filter((c) => isSnoozed(c, now)).map((c) => c.id));
    const before = asleep.current;
    asleep.current = sleeping;
    if (!before) return;
    for (const c of data.cards) {
      if (before.has(c.id) && isReminder(c, now) && c.snoozedBy === data.me) {
        toast(`⏰ Recordatorio: escríbele a ${c.contactName}`, { action: { label: 'Abrir', onClick: () => open(c.id) }, duration: 15_000 });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, now]);
  const unreadChats = all.filter((c) => c.unread > 0).length;
  const empty = all.length === 0 && !data?.archived && !archivedView && !q && channel === 'ALL' && tab === 'all' && !history && assigned === 'ALL' && tagFilter === 'ALL';
  const filterProps = { tagFilter, setTagFilter, snoozed: snoozedCount, tab, setTab, channel, setChannel, history, setHistory, q, setQ, unread: unreadChats, assigned, setAssigned, me: data?.me ?? '', canAssign: !!data?.canAssign, team: data?.team ?? [] };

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
      <PageHeader
        title="Bandeja"
        description="WhatsApp, Facebook e Instagram en un solo lugar"
        badge={
          <AnimatePresence>
            {unreadChats > 0 && (
              <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} className="rounded-full bg-[#25D366] px-2 py-0.5 text-xs font-semibold text-white">
                {unreadChats} sin leer
              </motion.span>
            )}
          </AnimatePresence>
        }
        actions={
          <>
            <div className="relative flex rounded-xl border bg-card p-1 shadow-sm">
              {(
                [
                  ['chats', MessagesSquare, 'Chats'],
                  ['board', Columns3, 'Columnas'],
                  ['metrics', BarChart3, 'Métricas'],
                ] as const
              ).map(([v, Icon, label]) => (
                <button key={v} type="button" onClick={() => changeView(v)} aria-pressed={view === v} title={label} className="relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold">
                  {view === v && <motion.span layoutId="inbox-view-pill" className="absolute inset-0 rounded-lg bg-primary/10 ring-1 ring-primary/20" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                  <Icon className={cn('relative h-3.5 w-3.5', view === v ? 'text-primary' : 'text-muted-foreground')} />
                  <span className={cn('relative', view === v ? 'text-foreground' : 'text-muted-foreground', v !== view && 'hidden sm:inline')}>{label}</span>
                </button>
              ))}
            </div>
            {view === 'chats' && (
              <Button
                variant="outline"
                size="icon"
                className="hidden h-9 w-9 rounded-xl bg-card shadow-sm md:inline-flex"
                onClick={() => toggleFocus(true)}
                title="Pantalla completa (Esc para salir)"
                aria-label="Pantalla completa"
              >
                <Maximize2 className="h-4 w-4" />
              </Button>
            )}
          </>
        }
      />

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
        <FocusPortal active={focus}>
        <Card
          className={cn(
            'flex overflow-hidden shadow-sm',
            focus
              ? 'fixed inset-0 z-[49] h-[100dvh] rounded-none border-0 md:animate-in md:fade-in-0 md:zoom-in-95'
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
            {selected && data ? (
              <BulkBar
                count={selected.size}
                total={listCards.length}
                allSelected={listCards.length > 0 && listCards.every((c) => selected.has(c.id))}
                archivedView={archivedView}
                canAssign={data.canAssign}
                me={data.me}
                team={data.team}
                onToggleAll={() => setSelected(listCards.every((c) => selected.has(c.id)) ? new Set() : new Set(listCards.map((c) => c.id)))}
                onCancel={() => setSelected(null)}
                onRun={runBulk}
              />
            ) : (
              <ListFilters {...filterProps} />
            )}
            <div className="flex-1 overflow-y-auto">
              {!data ? (
                <ListSkeleton />
              ) : (
                <>
                  {archivedView ? (
                    <button type="button" onClick={() => setArchivedView(false)} className="flex w-full items-center gap-3 border-b bg-muted/40 px-4 py-2.5 text-left text-sm font-semibold transition hover:bg-muted">
                      <ArrowLeft className="h-4 w-4" /> Archivados
                      <span className="ml-auto text-[11px] font-normal text-muted-foreground">Vuelven solos si el cliente escribe</span>
                    </button>
                  ) : (
                    data.archived > 0 &&
                    !searching && (
                      <button type="button" onClick={() => setArchivedView(true)} className="flex w-full items-center gap-3 border-b px-4 py-2.5 text-left text-sm text-muted-foreground transition hover:bg-muted/50">
                        <Archive className="h-4 w-4" /> Archivados
                        <span className="ml-auto text-xs tabular-nums">{data.archived}</span>
                      </button>
                    )
                  )}
                  {listCards.length === 0 && !(searching && (hits === null || hits.length > 0)) && (
                    <p className="px-6 py-12 text-center text-sm text-muted-foreground">
                      {searching ? `Nada con «${q.trim()}»` : archivedView ? 'No hay chats archivados' : tab === 'unread' ? '¡Todo leído! 🎉' : 'Nada por aquí'}
                    </p>
                  )}
                  {searching && listCards.length > 0 && <SectionLabel>Chats</SectionLabel>}
                  <AnimatePresence initial={false}>
                    {listCards.slice(0, shown).map((c) => (
                      <ChatRow
                        key={c.id}
                        c={c}
                        me={data.me}
                        now={now}
                        active={openId === c.id}
                        onOpen={() => open(c.id)}
                        canAssign={data.canAssign}
                        team={data.team}
                        onChange={(ch) => changeRow(c, ch)}
                        selecting={!!selected}
                        checked={!!selected?.has(c.id)}
                        onToggleSelect={() => toggleSelect(c.id)}
                      />
                    ))}
                  </AnimatePresence>
                  {listCards.length > shown && <div ref={sentinel} className="h-12" aria-hidden />}
                  {/* Buscar dentro de los mensajes */}
                  {searching && (
                    <>
                      <SectionLabel>
                        Mensajes{hits && hits.length > 0 && ` · ${hits.length === 40 ? '40+' : hits.length}`}
                        {hits === null && <Loader2 className="ml-1.5 inline h-3 w-3 animate-spin" />}
                      </SectionLabel>
                      {hits?.length === 0 && <p className="px-4 py-3 text-xs text-muted-foreground">Ningún mensaje dice «{q.trim()}»</p>}
                      {hits?.map((h) => (
                        <MessageHitRow key={h.messageId} h={h} q={q.trim()} active={focusMsg?.id === h.messageId && openId === h.conversationId} onOpen={() => openHit(h)} />
                      ))}
                    </>
                  )}
                </>
              )}
            </div>
          </div>
          {openId && data && phone && (
            <MobileChatShell layer="page">
              <ConversationPanel key={openId} id={openId} me={data.me} canAssign={data.canAssign} team={data.team} onChanged={load} onBack={() => open(null)} focusMessage={focusFor(openId)} />
            </MobileChatShell>
          )}
          <div className="hidden min-w-0 flex-1 flex-col md:flex">
            {openId && data && !phone ? (
              <ConversationPanel key={openId} id={openId} me={data.me} canAssign={data.canAssign} team={data.team} onChanged={load} onBack={() => open(null)} focusMessage={focusFor(openId)} details />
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
        </FocusPortal>
      ) : view === 'metrics' ? (
        <InboxMetrics />
      ) : (
        /* ── Vista de tablero (embudo) ── */
        <div className="space-y-3">
          <ListFilters inline {...filterProps} />
          <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
            <div className="flex min-w-max snap-x gap-3">
              {[...(listCards.some((c) => c.stage === 'CLIENT') ? [{ key: 'CLIENT', ...CLIENT_COLUMN }] : []), ...STAGE_ORDER.map((s) => ({ key: s, label: LEAD_STAGES[s].label, hint: LEAD_STAGES[s].hint, dot: LEAD_STAGES[s].dot }))].map((col) => {
                const items = listCards.filter((c) => c.stage === col.key);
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
                      const card = listCards.find((c) => c.id === e.dataTransfer.getData('text/plain'));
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
                          <BoardCard key={c.id} c={c} me={data?.me ?? ''} now={now} onOpen={() => open(c.id)} />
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
  tagFilter,
  setTagFilter,
  snoozed,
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
  tagFilter: string;
  setTagFilter: (v: string) => void;
  snoozed: number;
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
            ...(snoozed || tab === 'snoozed' ? ([['snoozed', `💤 ${snoozed}`]] as const) : []),
          ] as const
        ).map(([t, label]) => (
          <button key={t} type="button" onClick={() => setTab(t)} aria-pressed={tab === t} title={t === 'snoozed' ? 'Pospuestos: vuelven solos a la hora que elegiste' : undefined} className="relative flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold">
            {tab === t && <motion.span layoutId={inline ? 'inbox-tab-inline' : 'inbox-tab'} className="absolute inset-0 rounded-lg bg-background shadow-sm" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
            <span className={cn('relative whitespace-nowrap', tab === t ? 'text-foreground' : 'text-muted-foreground')}>{label}</span>
          </button>
        ))}
      </div>
      <div className={cn('flex items-center gap-2', inline && 'order-1 min-w-[14rem] flex-1 sm:max-w-sm')}>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar chats y mensajes" className="h-9 rounded-xl bg-muted/40 pl-9" />
        </div>
        <AssignedFilter value={assigned} onChange={setAssigned} me={me} canAssign={canAssign} team={team} />
      </div>
      <div className={cn('flex min-w-0 items-center gap-1', inline && 'order-3')}>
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
        <span className="flex-1" />
        <TagFilter value={tagFilter} onChange={setTagFilter} compact={!inline} />
        <button
          type="button"
          onClick={() => setHistory((v) => !v)}
          aria-pressed={history}
          title="Chats de canales desconectados (historial)"
          className={cn('flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition', history ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent')}
        >
          <History className="h-3.5 w-3.5" />
          {/* En la lista angosta solo el icono (el nombre sale al pasar el mouse) */}
          <span className={cn(!inline && 'sr-only')}>Historial</span>
        </button>
      </div>
    </div>
  );
}

/** Filtro "quien atiende": cualquiera, nadie, tu, la IA o (quien supervisa) cada persona del equipo. */
/** Filtro por etiqueta: solo aparece cuando la agencia ya tiene etiquetas. */
function TagFilter({ value, onChange, compact = false }: { value: string; onChange: (v: string) => void; compact?: boolean }) {
  const { tags, byId } = useInboxTags();
  // Si borran la etiqueta filtrada, se quita el filtro
  useEffect(() => {
    if (value !== 'ALL' && tags.length && !byId.has(value)) onChange('ALL');
  }, [value, tags, byId, onChange]);
  if (!tags.length) return null;
  const active = value !== 'ALL' ? byId.get(value) : undefined;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        title="Filtrar por etiqueta"
        className={cn('h-7 w-auto shrink-0 gap-1', compact ? 'max-w-[6.5rem]' : 'max-w-[8.5rem]', ' rounded-lg border-0 px-2 text-[11px] font-medium [&>span]:truncate', active ? TAG_STYLE[active.color].chip + ' ring-1 ring-inset' : 'bg-transparent text-muted-foreground hover:bg-accent')}
      >
        <TagIcon className="h-3.5 w-3.5 shrink-0" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectItem value="ALL">Etiquetas</SelectItem>
        <SelectSeparator />
        {tags.map((t) => (
          <SelectItem key={t.id} value={t.id}>
            <span className="flex items-center gap-1.5">
              <span className={cn('h-2 w-2 rounded-full', TAG_STYLE[t.color].dot)} />
              {t.name}
              {!!t.count && <span className="text-muted-foreground">· {t.count}</span>}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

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

interface RowProps {
  c: InboxCardDTO;
  me: string;
  now: number;
  active: boolean;
  onOpen: () => void;
  canAssign: boolean;
  team: { id: string; name: string }[];
  onChange: (change: RowChange) => void;
  /** Eligiendo varios chats */
  selecting: boolean;
  checked: boolean;
  onToggleSelect: () => void;
}

/** Pantalla tactil (celular/tablet): ahi se desliza; con mouse se usa el ⋯ */
function useTouch() {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(hover: none) and (pointer: coarse)');
    const sync = () => setTouch(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return touch;
}

const SWIPE_BTN = 76; // ancho de cada boton que aparece al deslizar
const SWIPE_EVENT = 'inbox-row-swipe';

function ChatRow({ c, me, now, active, onOpen, canAssign, team, onChange, selecting, checked, onToggleSelect }: RowProps) {
  useChatDraftsVersion();
  const draft = active ? '' : draftPreview(me, `inbox:${c.id}`);
  const hours = windowHoursLeft(c.lastInboundAt);
  const [menu, setMenu] = useState(false);
  const touch = useTouch();
  const x = useMotionValue(0);
  const settle = (to: number) => animate(x, to, { type: 'spring', stiffness: 520, damping: 42 });
  const close = () => settle(0);

  // Solo un chat abierto a la vez, como en WhatsApp
  useEffect(() => {
    const other = (e: Event) => (e as CustomEvent<string>).detail !== c.id && x.get() !== 0 && settle(0);
    window.addEventListener(SWIPE_EVENT, other);
    return () => window.removeEventListener(SWIPE_EVENT, other);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id]);

  const unread = c.unread > 0;
  const toggleUnread = () => {
    close();
    onChange({ body: { unread: !unread }, card: { unread: unread ? 0 : Math.max(c.unread, 1) } });
  };
  const remind = () => {
    close();
    const p = presets().find((o) => o.label === 'Mañana')!;
    onChange({ body: { snoozedUntil: p.date.toISOString() }, card: { snoozedUntil: p.date.toISOString(), snoozedBy: me }, done: 'Te lo recuerdo mañana a las 9:00' });
  };
  const more = () => {
    close();
    setMenu(true);
  };
  const pinned = c.pinnedBy.includes(me);
  const archived = c.status === 'CLOSED';
  // Derecha: no leido + fijar. Izquierda: mas, recordar (si no esta archivado) y archivar
  const SWIPE_LEFT = SWIPE_BTN * 2;
  const SWIPE_RIGHT = SWIPE_BTN * (archived ? 2 : 3);
  const run = (change: RowChange) => {
    close();
    onChange(change);
  };

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className={cn('relative overflow-hidden border-b', !c.connectionActive && 'opacity-70')}
    >
      {/* Lo que aparece al deslizar */}
      {touch && (
        <>
          <div className="absolute inset-y-0 left-0 flex">
            <SwipeAction onClick={toggleUnread} className="bg-sky-600" style={{ width: SWIPE_BTN }}>
              {unread ? <MailOpen className="h-5 w-5" /> : <Mail className="h-5 w-5" />}
              {unread ? 'Leído' : 'No leído'}
            </SwipeAction>
            <SwipeAction onClick={() => run(pinChange(c, me))} className="bg-zinc-600" style={{ width: SWIPE_BTN }}>
              <Pin className={cn('h-5 w-5', pinned && 'fill-current')} />
              {pinned ? 'Desfijar' : 'Fijar'}
            </SwipeAction>
          </div>
          <div className="absolute inset-y-0 right-0 flex">
            <SwipeAction onClick={more} className="bg-zinc-500" style={{ width: SWIPE_BTN }}>
              <MoreHorizontal className="h-5 w-5" /> Más
            </SwipeAction>
            {!archived && (
              <SwipeAction onClick={remind} className="bg-violet-600" style={{ width: SWIPE_BTN }}>
                <AlarmClock className="h-5 w-5" /> Mañana
              </SwipeAction>
            )}
            <SwipeAction onClick={() => run(archiveChange(c))} className="bg-emerald-600" style={{ width: SWIPE_BTN }}>
              {archived ? <ArchiveRestore className="h-5 w-5" /> : <Archive className="h-5 w-5" />}
              {archived ? 'Sacar' : 'Archivar'}
            </SwipeAction>
          </div>
        </>
      )}
      <motion.div
        role="button"
        tabIndex={0}
        drag={touch && !selecting ? 'x' : false}
        dragDirectionLock
        dragConstraints={{ left: -SWIPE_RIGHT, right: SWIPE_LEFT }}
        dragElastic={0.12}
        dragMomentum={false}
        onDragStart={() => window.dispatchEvent(new CustomEvent(SWIPE_EVENT, { detail: c.id }))}
        onDragEnd={(_, info) => {
          const v = x.get() + info.velocity.x * 0.15;
          settle(v > SWIPE_LEFT / 2 ? SWIPE_LEFT : v < -SWIPE_RIGHT / 3 ? -SWIPE_RIGHT : 0);
        }}
        style={{ x, touchAction: 'pan-y' }}
        onClick={() => {
          // Si estaba deslizado, el toque solo lo cierra
          if (Math.abs(x.get()) > 4) return close();
          // Eligiendo varios: el toque marca o desmarca
          if (selecting) return onToggleSelect();
          onOpen();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (selecting) onToggleSelect();
            else onOpen();
          }
        }}
        // Clic derecho (o mantener presionado en el cel) abre las opciones
        onContextMenu={(e) => {
          e.preventDefault();
          close();
          setMenu(true);
        }}
        // Al acercar el mouse (o poner el dedo) ya se va cargando: al abrirlo sale al instante
        onPointerEnter={() => !active && prefetchConversation(c.id)}
        onTouchStart={() => !active && prefetchConversation(c.id)}
        className="group relative flex w-full cursor-pointer select-none gap-3 bg-background px-3 py-3 text-left outline-none"
      >
        <span className={cn('pointer-events-none absolute inset-0 transition-colors', active ? 'bg-primary/[0.06]' : 'group-hover:bg-muted/50 group-focus-visible:bg-muted/50')} />
        {active && !selecting && <motion.span layoutId="inbox-row-active" className="absolute inset-y-0 left-0 w-[3px] rounded-r bg-primary" />}
        {checked && <span className="pointer-events-none absolute inset-0 bg-primary/[0.08]" />}
        {/* El avatar es tambien la casilla: tocarlo empieza a elegir varios (como en Gmail) */}
        <span
          role="checkbox"
          aria-checked={checked}
          aria-label={checked ? 'Quitar de la selección' : 'Seleccionar chat'}
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            if (Math.abs(x.get()) > 4) return close();
            onToggleSelect();
          }}
          className="relative h-11 w-11 shrink-0"
        >
          {selecting ? (
            <motion.span
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={cn(
                'flex h-11 w-11 items-center justify-center rounded-full border-2 transition-colors',
                checked ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/30 bg-background'
              )}
            >
              {checked && <Check className="h-5 w-5" />}
            </motion.span>
          ) : (
            <span className="block transition-transform group-hover:scale-[0.97]">
              <ContactAvatar name={c.contactName} channel={c.channel} size={44} />
            </span>
          )}
        </span>
        <div className="relative min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <p className={cn('min-w-0 flex-1 truncate text-sm', unread ? 'font-bold' : 'font-semibold')}>{c.contactName}</p>
            {pinned && <Pin className="h-3 w-3 shrink-0 rotate-45 fill-current text-muted-foreground" aria-label="Fijado" />}
            <span className={cn('shrink-0 text-[11px] tabular-nums', unread ? 'font-semibold text-[#1da851]' : 'text-muted-foreground')}>{shortTime(c.lastMessageAt)}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <StagePill stage={c.stage} />
            <FollowUp c={c} now={now} />
            <TagChips ids={c.tags} max={3} className="flex-wrap" />
            {hours > 0 && hours <= 3 && <span className="text-[10px] font-medium text-amber-600">⏳ {hours} h</span>}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <p className={cn('min-w-0 flex-1 truncate text-[13px]', unread ? 'text-foreground' : 'text-muted-foreground')}>
              <TypingOr id={c.id} me={me}>
              {draft ? (
                      <>
                        <span className="font-medium text-[#1da851]">Borrador: </span>
                        {draft}
                      </>
                    ) : (
                      <>
                        {c.lastDirection === 'OUT' && <span className="text-muted-foreground">Tú: </span>}
                        {c.lastPreview || '—'}
                      </>
                    )}
              </TypingOr>
            </p>
            {unread ? (
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="min-w-[1.25rem] shrink-0 rounded-full bg-[#25D366] px-1.5 text-center text-[10px] font-bold leading-5 text-white">
                {c.unread}
              </motion.span>
            ) : c.assignedUserId ? (
              <span className="shrink-0 text-[10px] text-muted-foreground">{c.assignedUserId === me ? 'Tú' : c.assignedName?.split(' ')[0]}</span>
            ) : null}
          </div>
        </div>
        <ChatRowMenu
          c={c}
          me={me}
          canAssign={canAssign}
          team={team}
          open={menu}
          onOpenChange={setMenu}
          onChange={onChange}
          onSelect={selecting ? undefined : onToggleSelect}
          className={cn(
            'absolute right-2 top-1/2 -translate-y-1/2 transition-opacity',
            selecting ? 'hidden' : menu ? 'opacity-100' : touch ? 'pointer-events-none opacity-0' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
          )}
        />
      </motion.div>
    </motion.div>
  );
}

function SwipeAction({ onClick, className, style, children }: { onClick: () => void; className: string; style: React.CSSProperties; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} style={style} className={cn('flex h-full flex-col items-center justify-center gap-1 text-[11px] font-semibold text-white active:brightness-90', className)}>
      {children}
    </button>
  );
}

function BoardCard({ c, me, now, onOpen }: { c: InboxCardDTO; me: string; now: number; onOpen: () => void }) {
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
          <FollowUp c={c} now={now} />
          {c.unread > 0 && <span className="ml-auto min-w-[1.25rem] rounded-full bg-[#25D366] px-1.5 text-center text-[10px] font-bold leading-5 text-white">{c.unread}</span>}
        </div>
        {c.tags.length > 0 && <TagChips ids={c.tags} max={3} className="mt-1.5 pl-[2.6rem]" />}
      </button>
    </motion.div>
  );
}

/** Seguimiento: recordatorio que ya llego, pospuesto, o cuanto lleva el cliente esperando. */
function FollowUp({ c, now }: { c: InboxCardDTO; now: number }) {
  if (isReminder(c, now)) {
    return (
      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-violet-500/10 px-1.5 py-px text-[10px] font-semibold text-violet-700 dark:text-violet-300">
        <BellRing className="h-2.5 w-2.5" /> Recordatorio
      </span>
    );
  }
  if (isSnoozed(c, now)) {
    return (
      <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-muted-foreground">
        <AlarmClock className="h-2.5 w-2.5" /> {snoozeLabel(c.snoozedUntil!)}
      </span>
    );
  }
  const min = waitingMinutes(c, now);
  if (min === null || min < 15) return null;
  return (
    <span
      title="Tiempo que lleva el cliente esperando respuesta"
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-1.5 py-px text-[10px] font-semibold tabular-nums',
        min >= 240 ? 'bg-red-500/10 text-red-600 dark:text-red-400' : min >= 60 ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'bg-muted text-muted-foreground'
      )}
    >
      ⏱ {waitingLabel(min)} sin responder
    </span>
  );
}

export function snoozeLabel(iso: string) {
  const d = new Date(iso);
  return isToday(d) ? `Hoy ${format(d, 'HH:mm')}` : format(d, "EEE d MMM, HH:mm", { locale: es });
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="sticky top-0 z-[1] border-b bg-muted/80 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur">{children}</p>;
}

/** Resalta lo buscado (texto plano: React lo escapa). */
function Highlight({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (!q || i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-amber-200/80 px-0.5 text-foreground dark:bg-amber-500/40">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

function MessageHitRow({ h, q, active, onOpen }: { h: MessageHit; q: string; active: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={cn('flex w-full gap-3 border-b px-3 py-2.5 text-left transition-colors', active ? 'bg-primary/[0.06]' : 'hover:bg-muted/50')}>
      <ContactAvatar name={h.contactName} channel={h.channel} size={36} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">{h.contactName}</p>
          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{shortTime(h.createdAt)}</span>
        </div>
        <p className="mt-0.5 line-clamp-2 text-[13px] text-muted-foreground">
          {h.direction === 'OUT' && <span>Tú: </span>}
          {h.direction === 'NOTE' && <span className="font-medium text-amber-700 dark:text-amber-300">Nota: </span>}
          <Highlight text={h.snippet} q={q} />
        </p>
      </div>
    </button>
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

/**
 * Pantalla completa: se dibuja directo sobre la ventana (fuera del contenido de la
 * pagina), asi nada de la barra superior ni de los contenedores la puede desplazar.
 */
function FocusPortal({ active, children }: { active: boolean; children: React.ReactNode }) {
  if (!active || typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.body);
}
