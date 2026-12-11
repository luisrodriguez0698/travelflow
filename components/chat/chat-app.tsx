'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { ArrowLeft, AtSign, Check, CheckCheck, Clock, Crown, FileText, Hash, Headset, Loader2, Lock, Maximize2, MonitorUp, Paperclip, Reply, Search, Send, Users, X } from 'lucide-react';
import { EntityLink } from '@/components/entity-link';
import { compressImage } from '@/components/package-image-upload';
import { usePresence, useRealtimeEvent } from '@/components/realtime-provider';
import { usePlan } from '@/hooks/use-plan';
import { can } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import {
  CHAT_FILE_TYPES,
  CHAT_REACTIONS,
  isImageType,
  parseChatBody,
  refToken,
  type ChatRefKind,
  CHAT_MAX_LENGTH,
  SUPPORT_HOURS_LABEL,
  SUPPORT_RETENTION_DAYS,
  TEAM_RETENTION_OPTIONS,
  chatTime,
  supportOpenNow,
  type ChatConversationDTO,
  type ChatMessageDTO,
} from '@/lib/chat-shared';

// Chat: Soporte NIIX (todas las agencias) + "Toda la agencia" y directos (plan con chat).
// compact = dentro de la burbuja (lista o conversacion); si no, pagina completa (lista | conversacion).

export type ChatSelection = { kind: 'SUPPORT' } | { kind: 'TEAM' } | { kind: 'DIRECT'; userId: string };

interface Person {
  id: string;
  name: string;
  avatar: string | null;
}

interface ListData {
  me: string;
  teamEnabled: boolean;
  retentionDays: number;
  conversations: ChatConversationDTO[];
  people: Person[];
}

export const OPEN_CHAT_EVENT = 'tf:open-chat';
/** Abre la burbuja del chat (opcional: en una conversacion). */
export const openChat = (target?: ChatSelection) => window.dispatchEvent(new CustomEvent<ChatSelection | undefined>(OPEN_CHAT_EVENT, { detail: target }));

const selKey = (s: ChatSelection) => (s.kind === 'DIRECT' ? `dm:${s.userId}` : s.kind);
const convKey = (c: ChatConversationDTO) => (c.kind === 'DIRECT' ? `dm:${c.peer?.id}` : c.kind);

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

function Avatar({ name, src, online, className }: { name: string; src?: string | null; online?: boolean; className?: string }) {
  return (
    <span className={cn('relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-xs font-bold text-white', className)}>
      {src ? <img src={src} alt="" className="h-full w-full rounded-full object-cover" /> : initials(name)}
      {online !== undefined && (
        <span className={cn('absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card', online ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600')} />
      )}
    </span>
  );
}

function ConvIcon({ kind, className }: { kind: 'SUPPORT' | 'TEAM'; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white',
        kind === 'SUPPORT' ? 'bg-gradient-to-br from-violet-500 to-indigo-600' : 'bg-gradient-to-br from-emerald-500 to-teal-600',
        className
      )}
    >
      {kind === 'SUPPORT' ? <Headset className="h-4 w-4" /> : <Users className="h-4 w-4" />}
    </span>
  );
}

const dayLabel = (iso: string) => {
  const t = chatTime(iso);
  if (t === 'ayer') return 'Ayer';
  return t.includes(':') ? 'Hoy' : new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Mexico_City' }).format(new Date(iso));
};
const dayOf = (iso: string) => new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeZone: 'America/Mexico_City' }).format(new Date(iso));
const hourOf = (iso: string) => new Intl.DateTimeFormat('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Mexico_City' }).format(new Date(iso));

const sortMsgs = (list: ChatMessageDTO[]) => [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

const REF_LABELS: Record<ChatRefKind, string> = { sale: 'Venta', quote: 'Cotización', client: 'Cliente', supplier: 'Proveedor', lead: 'Prospecto' };

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Texto del mensaje: @menciones resaltadas y ventas/cotizaciones/clientes como tarjeta (con vistazo al pasar el mouse). */
function MessageBody({ body, mentionNames, onDark }: { body: string; mentionNames: string[]; onDark: boolean }) {
  if (!body) return null;
  const re = mentionNames.length ? new RegExp(`(@(?:${mentionNames.map(escapeRe).join('|')}))`, 'g') : null;
  return (
    <>
      {parseChatBody(body).map((seg, i) => {
        if (seg.type === 'ref') {
          return (
            <span key={i} className={cn('my-0.5 flex w-fit max-w-full items-center rounded-lg px-1.5 py-0.5 text-xs font-medium', onDark ? 'bg-white/20' : 'bg-muted')}>
              <EntityLink kind={seg.kind} id={seg.id} showIcon className={onDark ? 'text-white' : ''}>
                {seg.label}
              </EntityLink>
            </span>
          );
        }
        if (!re) return <Fragment key={i}>{seg.text}</Fragment>;
        return (
          <Fragment key={i}>
            {seg.text.split(re).map((part, j) =>
              j % 2 === 1 ? (
                <span key={j} className={cn('rounded px-0.5 font-semibold', onDark ? 'bg-white/20' : 'bg-sky-500/15 text-sky-700 dark:text-sky-300')}>
                  {part}
                </span>
              ) : (
                <Fragment key={j}>{part}</Fragment>
              )
            )}
          </Fragment>
        );
      })}
    </>
  );
}

const fileSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Foto (se ve en el chat) o documento (para abrir/descargar). Se abre por la ruta que revisa el acceso. */
function FileBlock({ file, pending, light }: { file: NonNullable<ChatMessageDTO['file']>; pending: boolean; light: boolean }) {
  if (pending || !file.url) {
    return (
      <span className="mb-1 flex items-center gap-1.5 text-xs opacity-80">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Subiendo {file.name}…
      </span>
    );
  }
  if (isImageType(file.type)) {
    return (
      <a href={file.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="mb-1 block">
        <img src={file.url} alt={file.name} loading="lazy" className="max-h-60 max-w-full rounded-lg object-cover" />
      </a>
    );
  }
  return (
    <a
      href={file.url}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={cn('mb-1 flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs', light ? 'bg-white/15 hover:bg-white/25' : 'bg-muted hover:bg-muted/70')}
    >
      <FileText className="h-5 w-5 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate font-medium">{file.name}</span>
        <span className="opacity-75">
          {CHAT_FILE_TYPES[file.type] ?? 'Archivo'} · {fileSize(file.size)}
        </span>
      </span>
    </a>
  );
}

export function ChatApp({ compact = false, initial, onClose }: { compact?: boolean; initial?: ChatSelection | null; onClose?: () => void }) {
  const { data: session } = useSession();
  const permissions = (session?.user as { permissions?: string[] } | undefined)?.permissions;
  const canConfig = can(permissions, 'configuracion', 'edit');
  const { isOnline } = usePresence();
  const { lockedBy } = usePlan();
  const pathname = usePathname() || '/';

  const [list, setList] = useState<ListData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<ChatSelection | null>(initial ?? (compact ? null : { kind: 'SUPPORT' }));
  const [convId, setConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [peerReadAt, setPeerReadAt] = useState<string | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [typing, setTyping] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sharing, setSharing] = useState(false);
  // Parte 2: responder, menciones, referencias, archivos y reacciones
  const [replyTo, setReplyTo] = useState<{ id: string; authorName: string; body: string } | null>(null);
  const [refs, setRefs] = useState<{ kind: ChatRefKind; id: string; label: string }[]>([]);
  const [mentioned, setMentioned] = useState<Person[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [actionsFor, setActionsFor] = useState<string | null>(null);
  const [refOpen, setRefOpen] = useState(false);
  const [refQuery, setRefQuery] = useState('');
  const [refHits, setRefHits] = useState<{ kind: ChatRefKind; id: string; title: string; subtitle: string }[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const me = list?.me ?? (session?.user as { id?: string } | undefined)?.id ?? '';
  const convIdRef = useRef<string | null>(null);
  convIdRef.current = convId;
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickBottom = useRef(true);
  const lastTypingSent = useRef(0);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>();
  const reloadTimer = useRef<ReturnType<typeof setTimeout>>();
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const loadList = useCallback(async () => {
    const res = await fetch('/api/chat', { cache: 'no-store' }).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;
    if (!res?.ok) {
      setError(data?.error ?? 'No se pudo cargar el chat');
      return;
    }
    setError(null);
    setList(data as ListData);
  }, []);

  const scheduleReload = useCallback(() => {
    clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => void loadList(), 400);
  }, [loadList]);

  useEffect(() => {
    void loadList();
    return () => clearTimeout(reloadTimer.current);
  }, [loadList]);

  // Abrir una conversacion desde otro lado (p. ej. Pilo -> Soporte)
  useEffect(() => {
    const onOpen = (e: Event) => {
      const t = (e as CustomEvent<ChatSelection | undefined>).detail;
      if (t) setSel(t);
    };
    window.addEventListener(OPEN_CHAT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, onOpen);
  }, []);

  const selectedKey = sel ? selKey(sel) : null;
  const current = list && sel ? list.conversations.find((c) => convKey(c) === selectedKey) : undefined;
  const currentId = current?.id ?? null;

  // Cargar la conversacion elegida
  useEffect(() => {
    setTyping(null);
    setReplyTo(null);
    setRefs([]);
    setMentioned([]);
    setMentionQuery(null);
    setActionsFor(null);
    if (!selectedKey || !currentId) {
      setConvId(null);
      setMessages([]);
      setHasMore(false);
      setPeerReadAt(current?.peerReadAt ?? null);
      return;
    }
    if (currentId === convIdRef.current) return; // ya cargada (p. ej. tras el primer mensaje)
    let alive = true;
    setLoadingThread(true);
    setMessages([]);
    fetch(`/api/chat/${currentId}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d) return;
        setConvId(currentId);
        setMessages(d.messages);
        setHasMore(d.hasMore);
        setPeerReadAt(d.peerReadAt);
        stickBottom.current = true;
        setList((l) => l && { ...l, conversations: l.conversations.map((c) => (c.id === currentId ? { ...c, unread: 0 } : c)) });
      })
      .finally(() => alive && setLoadingThread(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, currentId]);

  // Siempre al ultimo mensaje (salvo al cargar anteriores)
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stickBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, typing]);

  useEffect(() => {
    if (sel && !compact) inputRef.current?.focus();
  }, [selectedKey, compact, sel]);

  // ─── Tiempo real ───
  useRealtimeEvent<{ message: ChatMessageDTO }>('chat', ({ message }) => {
    if (!message) return;
    if (message.conversationId === convIdRef.current) {
      stickBottom.current = true;
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        // Mi propio mensaje (de esta pestaña): reemplaza al que estaba "enviando"
        const pending = message.authorId === me ? prev.find((m) => m.id.startsWith('tmp-') && m.body === message.body) : undefined;
        return sortMsgs([...prev.filter((m) => m !== pending), message]);
      });
      if (message.authorId !== me) {
        setTyping(null);
        if (document.visibilityState === 'visible') void fetch(`/api/chat/${message.conversationId}`, { method: 'POST' });
      }
    }
    scheduleReload();
  });

  useRealtimeEvent<{ conversationId: string; messageId: string; reactions: ChatMessageDTO['reactions'] }>('chat-react', (d) => {
    if (d?.conversationId !== convIdRef.current) return;
    setMessages((prev) => prev.map((m) => (m.id === d.messageId ? { ...m, reactions: d.reactions } : m)));
  });

  useRealtimeEvent<{ conversationId: string; at: string }>('chat-read', (d) => {
    if (d?.conversationId === convIdRef.current) setPeerReadAt(d.at);
  });

  useRealtimeEvent<{ conversationId: string; userId: string; name: string }>('chat-typing', (d) => {
    if (!d || d.conversationId !== convIdRef.current || d.userId === me) return;
    setTyping(d.name);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => setTyping(null), 4000);
  });

  // ─── Acciones ───
  const send = async (file?: { key: string; name: string; type: string; size: number }) => {
    const typed = text.trim();
    const tokens = refs.map((r) => refToken(r.kind, r.id, r.label)).join(' ');
    const body = [typed, tokens].filter(Boolean).join('\n');
    if ((!body && !file) || !sel) return;
    if (body.length > CHAT_MAX_LENGTH) return toast.error(`Máximo ${CHAT_MAX_LENGTH} letras por mensaje`);
    // Solo cuentan las menciones que siguen en el texto
    const mentions = mentioned.filter((p) => typed.includes(`@${p.name}`)).map((p) => p.id);
    const tempId = `tmp-${Date.now()}`;
    stickBottom.current = true;
    setMessages((p) => [
      ...p,
      {
        id: tempId,
        conversationId: convId ?? '',
        authorId: me,
        authorName: 'Tú',
        fromSupport: false,
        body,
        path: pathname,
        createdAt: new Date().toISOString(),
        replyTo,
        mentions,
        file: file ? { name: file.name, type: file.type, size: file.size, url: '' } : null,
        reactions: [],
      },
    ]);
    const saved = { text, refs, replyTo, mentioned };
    setText('');
    setRefs([]);
    setReplyTo(null);
    setMentioned([]);
    const payload = { body, path: pathname, replyToId: replyTo?.id, mentions, file };
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(convId ? { conversationId: convId, ...payload } : { target: sel, ...payload }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;
    if (!res?.ok) {
      setMessages((p) => p.filter((m) => m.id !== tempId));
      setText(saved.text);
      setRefs(saved.refs);
      setReplyTo(saved.replyTo);
      setMentioned(saved.mentioned);
      return toast.error(data?.error ?? 'No se pudo enviar. Revisa tu conexión.');
    }
    if (!convIdRef.current) {
      convIdRef.current = data.conversationId;
      setConvId(data.conversationId);
    }
    setMessages((p) => sortMsgs([...p.filter((m) => m.id !== tempId && m.id !== data.message.id), data.message]));
    scheduleReload();
  };

  /** Foto o documento: se sube directo a R2 (las fotos se comprimen) y se manda con el texto escrito. */
  const attach = async (picked: File) => {
    if (!CHAT_FILE_TYPES[picked.type]) return toast.error('Solo imágenes, PDF, Word o Excel');
    setUploading(true);
    try {
      let blob: Blob = picked;
      let type = picked.type;
      if (isImageType(picked.type)) {
        const c = await compressImage(picked).catch(() => null);
        if (c) {
          blob = c.blob;
          type = c.contentType;
        }
      }
      const name = picked.name;
      const prep = await fetch('/api/chat/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: name, contentType: type, size: blob.size }),
      });
      const d = await prep.json().catch(() => null);
      if (!prep.ok) return toast.error(d?.error ?? 'No se pudo subir el archivo');
      const put = await fetch(d.uploadUrl, { method: 'PUT', headers: { 'Content-Type': type }, body: blob }).catch(() => null);
      if (!put?.ok) return toast.error('No se pudo subir el archivo. Revisa tu conexión.');
      await send({ key: d.key, name, type, size: blob.size });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const react = async (messageId: string, emoji: string) => {
    if (!convId || messageId.startsWith('tmp-')) return;
    setActionsFor(null);
    // Al instante en pantalla; el servidor confirma
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        const has = m.reactions.find((r) => r.emoji === emoji);
        const mine = has?.userIds.includes(me);
        const reactions = has
          ? m.reactions
              .map((r) => (r.emoji === emoji ? { ...r, userIds: mine ? r.userIds.filter((u) => u !== me) : [...r.userIds, me] } : r))
              .filter((r) => r.userIds.length > 0)
          : [...m.reactions, { emoji, userIds: [me] }];
        return { ...m, reactions };
      })
    );
    const res = await fetch(`/api/chat/${convId}/react`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId, emoji }) }).catch(() => null);
    const d = res ? await res.json().catch(() => null) : null;
    if (res?.ok && d?.reactions) setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions: d.reactions } : m)));
  };

  // Buscar venta, cotizacion o cliente para compartir (mismo buscador que Ctrl+K: respeta permisos)
  useEffect(() => {
    if (!refOpen || refQuery.trim().length < 2) {
      setRefHits([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(refQuery.trim())}`)
        .then((r) => (r.ok ? r.json() : { hits: [] }))
        .then((d: { hits: { kind: string; id: string; title: string; subtitle: string }[] }) =>
          setRefHits(
            d.hits
              .filter((h) => ['sale', 'quote', 'client', 'supplier', 'lead'].includes(h.kind))
              .map((h) => ({ kind: h.kind as ChatRefKind, id: h.id, title: h.title, subtitle: h.subtitle }))
          )
        )
        .catch(() => setRefHits([]));
    }, 250);
    return () => clearTimeout(t);
  }, [refOpen, refQuery]);

  const onType = (v: string, caret?: number) => {
    setText(v);
    // "@nom" justo antes del cursor -> sugerencias de personas
    const before = v.slice(0, caret ?? v.length);
    const m = /(^|\s)@([\p{L}\p{N}]{0,20})$/u.exec(before);
    setMentionQuery(m && sel?.kind !== 'SUPPORT' ? m[2].toLowerCase() : null);
    if (convId && v && Date.now() - lastTypingSent.current > 3000) {
      lastTypingSent.current = Date.now();
      void fetch(`/api/chat/${convId}/typing`, { method: 'POST' }).catch(() => undefined);
    }
  };

  const loadOlder = async () => {
    if (!convId || !messages.length) return;
    setLoadingOlder(true);
    stickBottom.current = false;
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    try {
      const d = await fetch(`/api/chat/${convId}?before=${encodeURIComponent(messages[0].createdAt)}`).then((r) => (r.ok ? r.json() : null));
      if (!d) return;
      setMessages((p) => sortMsgs([...d.messages, ...p]));
      setHasMore(d.hasMore);
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - prevHeight;
      });
    } finally {
      setLoadingOlder(false);
    }
  };

  const shareScreen = async () => {
    setSharing(true);
    try {
      const res = await fetch('/api/settings/support-access', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hours: 24 }) });
      if (res.status === 403) return toast.error('Pídele a quien administra tu agencia que dé el permiso (Configuración › Soporte de NIIX)');
      if (!res.ok) return toast.error('No se pudo dar el permiso');
      toast.success('Listo: soporte puede ver tu cuenta por 24 horas, solo para mirar', { description: 'Verás su cursor en morado. Puedes quitarlo cuando quieras.' });
    } finally {
      setSharing(false);
    }
  };

  const saveRetention = async (days: number) => {
    const res = await fetch('/api/settings/chat', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ retentionDays: days }) });
    if (!res.ok) return toast.error('No se pudo guardar');
    setList((l) => l && { ...l, retentionDays: days });
    toast.success(`Los mensajes del equipo se guardarán ${days} días`);
  };

  // ─── Vista: lista ───
  const existingDm = new Set(list?.conversations.filter((c) => c.kind === 'DIRECT').map((c) => c.peer?.id));
  const startable = (list?.people ?? []).filter((p) => !existingDm.has(p.id));
  const locked = lockedBy('chat');

  const renderItem = (c: ChatConversationDTO) => {
    const active = selectedKey === convKey(c);
    const target: ChatSelection = c.kind === 'DIRECT' ? { kind: 'DIRECT', userId: c.peer!.id } : { kind: c.kind as 'SUPPORT' | 'TEAM' };
    return (
      <button
        key={convKey(c)}
        type="button"
        onClick={() => setSel(target)}
        className={cn('flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition', active ? 'bg-primary/10' : 'hover:bg-muted')}
      >
        {c.kind === 'DIRECT' ? <Avatar name={c.title} src={c.peer?.avatar} online={isOnline(c.peer!.id)} /> : <ConvIcon kind={c.kind as 'SUPPORT' | 'TEAM'} />}
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className={cn('truncate text-sm', c.unread ? 'font-bold' : 'font-medium')}>{c.title}</span>
            {c.lastMessage && <span className="shrink-0 text-[10px] text-muted-foreground">{chatTime(c.lastMessage.createdAt)}</span>}
          </span>
          <span className="flex items-center justify-between gap-2">
            <span className={cn('truncate text-xs', c.unread ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
              {c.lastMessage
                ? c.lastMessage.body
                : c.kind === 'SUPPORT'
                  ? '¿Dudas? Escríbenos aquí'
                  : 'Saluda a tu equipo 👋'}
            </span>
            {c.unread > 0 && <span className="shrink-0 rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">{c.unread > 99 ? '99+' : c.unread}</span>}
          </span>
        </span>
      </button>
    );
  };

  const listView = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
        <p className="text-base font-semibold">Chat</p>
        <div className="flex items-center gap-1">
          {compact && (
            <Link href="/chat" onClick={onClose} title="Abrir en grande" className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
              <Maximize2 className="h-4 w-4" />
            </Link>
          )}
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Cerrar chat" className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
        {!list && !error && (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {error && <p className="p-4 text-center text-sm text-muted-foreground">{error}</p>}
        {list?.conversations.map(renderItem)}

        {list && !list.teamEnabled && (
          <div className="mt-2 rounded-xl border border-dashed p-3 text-sm">
            <p className="flex items-center gap-1.5 font-semibold">
              <Lock className="h-3.5 w-3.5 text-amber-500" /> Chat del equipo
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Platica en tiempo real con tu equipo: grupo de toda la agencia y mensajes directos.</p>
            <Link href="/mejorar" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
              <Crown className="h-3.5 w-3.5" /> Disponible en el plan {locked || 'superior'}
            </Link>
          </div>
        )}

        {list?.teamEnabled && startable.length > 0 && (
          <>
            <p className="px-2.5 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Escribirle a</p>
            {startable.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSel({ kind: 'DIRECT', userId: p.id })}
                className={cn('flex w-full items-center gap-3 rounded-xl px-2.5 py-1.5 text-left text-sm transition', selectedKey === `dm:${p.id}` ? 'bg-primary/10' : 'hover:bg-muted')}
              >
                <Avatar name={p.name} src={p.avatar} online={isOnline(p.id)} className="h-8 w-8" />
                <span className="truncate">{p.name}</span>
              </button>
            ))}
          </>
        )}
      </div>
      {list?.teamEnabled && (
        <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <Clock className="h-3 w-3" /> El chat del equipo guarda {list.retentionDays} días
          </span>
          {canConfig && (
            <select
              aria-label="Días que se guardan los mensajes del equipo"
              value={list.retentionDays}
              onChange={(e) => void saveRetention(Number(e.target.value))}
              className="rounded-md border bg-background px-1.5 py-0.5 text-[11px]"
            >
              {TEAM_RETENTION_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {d} días
                </option>
              ))}
            </select>
          )}
        </div>
      )}
    </div>
  );

  // Nombres para menciones y reacciones
  const nameById = new Map<string, string>((list?.people ?? []).map((p) => [p.id, p.name]));
  if (me) nameById.set(me, (session?.user as { name?: string } | undefined)?.name ?? 'Tú');
  const mentionPool = sel?.kind === 'DIRECT' ? (list?.people ?? []).filter((p) => p.id === sel.userId) : list?.people ?? [];
  const mentionCandidates =
    mentionQuery === null ? [] : mentionPool.filter((p) => p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(mentionQuery)) || p.name.toLowerCase().includes(mentionQuery)).slice(0, 6);
  const pickMention = (p: Person) => {
    const el = inputRef.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@([\p{L}\p{N}]{0,20})$/u, `@${p.name} `);
    const next = before + text.slice(caret);
    setText(next);
    setMentioned((prev) => (prev.some((x) => x.id === p.id) ? prev : [...prev, p]));
    setMentionQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  };

  // ─── Vista: conversacion ───
  const peer = sel?.kind === 'DIRECT' ? list?.people.find((p) => p.id === sel.userId) ?? current?.peer ?? null : null;
  const title = sel?.kind === 'SUPPORT' ? 'Soporte NIIX' : sel?.kind === 'TEAM' ? 'Toda la agencia' : peer?.name ?? 'Chat';
  const open = supportOpenNow();
  const myLast = [...messages].reverse().find((m) => m.authorId === me);

  const threadView = sel && (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2.5 border-b px-3 py-2">
        {/* Volver a la lista: en la burbuja siempre; en la pagina, solo en celular */}
        {(
          <button type="button" onClick={() => setSel(null)} aria-label="Volver" className={cn('-ml-1 rounded-lg p-1.5 hover:bg-muted', !compact && 'md:hidden')}>
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}
        {sel.kind === 'DIRECT' ? <Avatar name={title} src={peer?.avatar} online={isOnline(sel.userId)} /> : <ConvIcon kind={sel.kind} />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{title}</p>
          <p className="truncate text-[11px] text-muted-foreground">
            {sel.kind === 'SUPPORT'
              ? open
                ? '🟢 En horario: te respondemos pronto'
                : '🌙 Fuera de horario: te contestamos al abrir'
              : sel.kind === 'TEAM'
                ? `${(list?.people.length ?? 0) + 1} personas`
                : isOnline(sel.userId)
                  ? 'En línea'
                  : 'Desconectado'}
          </p>
        </div>
        {sel.kind === 'SUPPORT' && (
          <button
            type="button"
            onClick={shareScreen}
            disabled={sharing}
            title="Dejar que soporte vea tu pantalla (solo mirar, 24 horas)"
            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold hover:bg-muted"
          >
            {sharing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MonitorUp className="h-3.5 w-3.5 text-violet-500" />}
            <span className="hidden sm:inline">Ver mi pantalla</span>
          </button>
        )}
        {compact && onClose && (
          <button type="button" onClick={onClose} aria-label="Cerrar chat" className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 space-y-1 overflow-y-auto bg-muted/30 px-3 py-3"
      >
        {hasMore && (
          <div className="flex justify-center pb-2">
            <button type="button" onClick={loadOlder} disabled={loadingOlder} className="rounded-full border bg-card px-3 py-1 text-xs font-medium hover:bg-muted">
              {loadingOlder ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Ver mensajes anteriores'}
            </button>
          </div>
        )}
        {loadingThread && (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}

        {!loadingThread && messages.length === 0 && (
          <div className="mx-auto max-w-xs space-y-2 py-6 text-center text-sm">
            {sel.kind === 'SUPPORT' ? (
              <>
                <ConvIcon kind="SUPPORT" className="mx-auto h-12 w-12" />
                <p className="font-semibold">¿En qué te ayudamos?</p>
                <p className="text-xs text-muted-foreground">Escríbenos tu duda y te respondemos aquí mismo. {SUPPORT_HOURS_LABEL}.</p>
                <p className="text-[11px] text-muted-foreground">Esta conversación se borra sola a los {SUPPORT_RETENTION_DAYS} días sin mensajes.</p>
              </>
            ) : sel.kind === 'TEAM' ? (
              <>
                <ConvIcon kind="TEAM" className="mx-auto h-12 w-12" />
                <p className="font-semibold">Toda la agencia</p>
                <p className="text-xs text-muted-foreground">Lo que escribas aquí lo ve todo tu equipo. Saluda 👋</p>
              </>
            ) : (
              <>
                <Avatar name={title} src={peer?.avatar} className="mx-auto h-12 w-12" />
                <p className="font-semibold">Escríbele a {title.split(' ')[0]}</p>
                <p className="text-xs text-muted-foreground">Solo ustedes dos ven esta conversación.</p>
              </>
            )}
          </div>
        )}

        {messages.map((m, i) => {
          const mine = m.authorId === me && !m.fromSupport;
          const prev = messages[i - 1];
          const newDay = !prev || dayOf(prev.createdAt) !== dayOf(m.createdAt);
          const showName = !mine && (sel.kind !== 'DIRECT' || m.fromSupport) && (newDay || prev?.authorName !== m.authorName);
          const pending = m.id.startsWith('tmp-');
          const isLastMine = myLast?.id === m.id;
          const seen = !!peerReadAt && peerReadAt >= m.createdAt;
          const tone = mine ? 'text-white/70' : m.fromSupport ? 'text-white/70' : 'text-muted-foreground';
          return (
            <Fragment key={m.id}>
              {newDay && (
                <div className="flex justify-center py-2">
                  <span className="rounded-full bg-card px-2.5 py-0.5 text-[10px] font-medium capitalize text-muted-foreground shadow-sm">{dayLabel(m.createdAt)}</span>
                </div>
              )}
              <div id={`msg-${m.id}`} className={cn('group flex flex-col', mine ? 'items-end' : 'items-start')}>
                {showName && (
                  <span className={cn('mb-0.5 px-1 text-[11px] font-semibold', m.fromSupport ? 'text-violet-600 dark:text-violet-400' : 'text-muted-foreground')}>{m.authorName}</span>
                )}
                <div className={cn('flex max-w-[85%] items-center gap-1', mine && 'flex-row-reverse')}>
                  <div
                    onClick={() => setActionsFor((cur) => (cur === m.id ? null : m.id))}
                    className={cn(
                      'min-w-0 whitespace-pre-wrap break-words rounded-2xl px-3 py-1.5 text-sm shadow-sm',
                      mine ? 'rounded-br-md bg-primary text-primary-foreground' : m.fromSupport ? 'rounded-bl-md bg-violet-600 text-white' : 'rounded-bl-md bg-card',
                      pending && 'opacity-70'
                    )}
                  >
                    {m.replyTo && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          document.getElementById(`msg-${m.replyTo!.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}
                        className={cn('mb-1 block w-full rounded-lg border-l-4 px-2 py-1 text-left text-xs', mine || m.fromSupport ? 'border-white/60 bg-white/15' : 'border-primary/60 bg-muted')}
                      >
                        <span className="block font-semibold">{m.replyTo.authorName}</span>
                        <span className="line-clamp-2 opacity-90">{m.replyTo.body}</span>
                      </button>
                    )}
                    {m.file && <FileBlock file={m.file} pending={pending} light={mine || m.fromSupport} />}
                    <MessageBody body={m.body} mentionNames={m.mentions.map((id) => nameById.get(id)).filter((n): n is string => !!n)} onDark={mine || m.fromSupport} />
                    <span className={cn('ml-2 inline-block translate-y-0.5 text-[10px]', tone)}>{hourOf(m.createdAt)}</span>
                  </div>
                  {/* Acciones: responder y reaccionar (al pasar el mouse o al tocar el mensaje) */}
                  {!pending && sel.kind !== 'SUPPORT' && (
                    <div className={cn('shrink-0 items-center gap-0.5', actionsFor === m.id ? 'flex' : 'hidden group-hover:flex')}>
                      <button type="button" title="Responder" onClick={() => { setReplyTo({ id: m.id, authorName: mine ? 'Tú' : m.authorName, body: m.body.slice(0, 120) || `📎 ${m.file?.name ?? 'Archivo'}` }); setActionsFor(null); inputRef.current?.focus(); }} className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                        <Reply className="h-3.5 w-3.5" />
                      </button>
                      <span className="flex items-center rounded-full border bg-card px-0.5 shadow-sm">
                        {CHAT_REACTIONS.map((e) => (
                          <button key={e} type="button" onClick={() => void react(m.id, e)} className="rounded-full px-0.5 text-sm transition hover:scale-125">
                            {e}
                          </button>
                        ))}
                      </span>
                    </div>
                  )}
                </div>
                {m.reactions.length > 0 && (
                  <div className={cn('-mt-1 flex flex-wrap gap-1 px-1', mine && 'justify-end')}>
                    {m.reactions.map((r) => {
                      const minePick = r.userIds.includes(me);
                      const who = r.userIds.map((id) => (id === me ? 'Tú' : nameById.get(id) ?? 'Alguien')).join(', ');
                      return (
                        <button
                          key={r.emoji}
                          type="button"
                          title={who}
                          onClick={() => void react(m.id, r.emoji)}
                          className={cn('rounded-full border bg-card px-1.5 text-xs shadow-sm', minePick && 'border-primary/60 bg-primary/10')}
                        >
                          {r.emoji} {r.userIds.length > 1 && <span className="text-[10px] font-semibold">{r.userIds.length}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
                {mine && isLastMine && sel.kind !== 'TEAM' && (
                  <span className="mt-0.5 flex items-center gap-0.5 px-1 text-[10px] text-muted-foreground">
                    {pending ? (
                      'Enviando…'
                    ) : seen ? (
                      <>
                        <CheckCheck className="h-3 w-3 text-sky-500" /> Visto
                      </>
                    ) : (
                      <>
                        <Check className="h-3 w-3" /> Enviado
                      </>
                    )}
                  </span>
                )}
              </div>
            </Fragment>
          );
        })}
        {typing && <p className="px-1 text-[11px] italic text-muted-foreground">{typing.split(' ')[0]} está escribiendo…</p>}
      </div>

      {/* Respondiendo a… / referencias por mandar */}
      {(replyTo || refs.length > 0) && (
        <div className="space-y-1.5 border-t bg-muted/40 px-3 py-2">
          {replyTo && (
            <div className="flex items-start gap-2 rounded-lg border-l-4 border-primary bg-card px-2 py-1 text-xs">
              <Reply className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">Respondiendo a {replyTo.authorName}</span>
                <span className="line-clamp-1 text-muted-foreground">{replyTo.body}</span>
              </span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancelar respuesta" className="rounded p-0.5 hover:bg-muted">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {refs.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {refs.map((r) => (
                <span key={`${r.kind}:${r.id}`} className="inline-flex max-w-full items-center gap-1 rounded-full border bg-card px-2 py-0.5 text-xs">
                  <Hash className="h-3 w-3 text-primary" />
                  <span className="truncate">{r.label}</span>
                  <button type="button" onClick={() => setRefs((p) => p.filter((x) => x !== r))} aria-label="Quitar" className="rounded-full hover:bg-muted">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Buscar venta, cotizacion o cliente para compartir */}
      {refOpen && (
        <div className="space-y-1 border-t bg-card p-2">
          <div className="flex items-center gap-2 rounded-lg bg-muted px-2">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input
              autoFocus
              value={refQuery}
              onChange={(e) => setRefQuery(e.target.value)}
              placeholder="Busca una venta, cotización o cliente…"
              className="h-9 flex-1 bg-transparent text-sm outline-none"
            />
            <button type="button" onClick={() => setRefOpen(false)} aria-label="Cerrar búsqueda" className="rounded p-0.5 hover:bg-background">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="max-h-44 overflow-y-auto">
            {refQuery.trim().length >= 2 && refHits.length === 0 && <p className="px-2 py-2 text-xs text-muted-foreground">Sin resultados</p>}
            {refHits.map((h) => (
              <button
                key={`${h.kind}:${h.id}`}
                type="button"
                onClick={() => {
                  setRefs((p) => (p.some((x) => x.id === h.id) ? p : [...p, { kind: h.kind, id: h.id, label: h.title }].slice(0, 5)));
                  setRefOpen(false);
                  setRefQuery('');
                  inputRef.current?.focus();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted"
              >
                <span className="rounded bg-muted px-1.5 text-[10px] font-semibold uppercase text-muted-foreground">{REF_LABELS[h.kind]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{h.title}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{h.subtitle}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* @menciones */}
      {mentionQuery !== null && mentionCandidates.length > 0 && (
        <div className="max-h-44 overflow-y-auto border-t bg-card p-1">
          {mentionCandidates.map((p) => (
            <button
              key={p.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pickMention(p)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted"
            >
              <Avatar name={p.name} src={p.avatar} online={isOnline(p.id)} className="h-7 w-7" />
              <span className="truncate">{p.name}</span>
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="flex items-end gap-1.5 border-t p-2"
      >
        <input
          ref={fileRef}
          type="file"
          hidden
          accept={Object.keys(CHAT_FILE_TYPES).join(',')}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void attach(f);
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          title="Adjuntar foto o documento"
          className="flex h-10 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
        </button>
        {sel.kind !== 'SUPPORT' && (
          <button
            type="button"
            onClick={() => setRefOpen((o) => !o)}
            title="Compartir una venta, cotización o cliente"
            className={cn('flex h-10 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground', refOpen && 'bg-muted text-foreground')}
          >
            <Hash className="h-4 w-4" />
          </button>
        )}
        {sel.kind === 'TEAM' && (
          <button
            type="button"
            onClick={() => {
              onType(`${text}${text && !text.endsWith(' ') ? ' ' : ''}@`);
              inputRef.current?.focus();
            }}
            title="Mencionar a alguien"
            className="hidden h-10 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:flex"
          >
            <AtSign className="h-4 w-4" />
          </button>
        )}
        <textarea
          ref={inputRef}
          value={text}
          onChange={(e) => onType(e.target.value, e.target.selectionStart ?? undefined)}
          onKeyDown={(e) => {
            if (mentionQuery !== null && mentionCandidates.length > 0 && (e.key === 'Enter' || e.key === 'Tab')) {
              e.preventDefault();
              pickMention(mentionCandidates[0]);
              return;
            }
            if (e.key === 'Escape') {
              setMentionQuery(null);
              setReplyTo(null);
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          rows={1}
          maxLength={CHAT_MAX_LENGTH}
          placeholder={sel.kind === 'SUPPORT' ? 'Escribe tu duda…' : sel.kind === 'TEAM' ? 'Escribe… (@ para mencionar)' : 'Escribe un mensaje…'}
          className="max-h-32 min-h-[40px] min-w-0 flex-1 resize-none rounded-xl bg-muted px-3 py-2.5 text-sm outline-none focus:bg-background focus:ring-2 focus:ring-ring"
          style={{ height: Math.min(128, 40 + Math.max(0, text.split('\n').length - 1) * 20) }}
        />
        <button
          type="submit"
          disabled={!text.trim() && refs.length === 0}
          aria-label="Enviar"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
      {text.length > CHAT_MAX_LENGTH - 200 && <p className="px-3 pb-1 text-right text-[10px] text-muted-foreground">{text.length}/{CHAT_MAX_LENGTH}</p>}
    </div>
  );

  if (compact) return <div className="h-full min-h-0">{sel ? threadView : listView}</div>;

  return (
    <div className="grid h-full min-h-0 overflow-hidden rounded-2xl border bg-card md:grid-cols-[300px_1fr]">
      <div className={cn('min-h-0 border-r', sel && 'hidden md:block')}>{listView}</div>
      <div className={cn('min-h-0', !sel && 'hidden md:block')}>
        {threadView || (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">Elige una conversación</div>
        )}
      </div>
    </div>
  );
}
