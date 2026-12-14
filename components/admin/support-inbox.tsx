'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Check, CheckCheck, CheckCircle2, Headset, Loader2, Mail, MapPin, MessageCircle, RotateCcw, Send } from 'lucide-react';
import { toast } from '@/lib/toast';
import { ImageViewer } from '@/components/chat/image-viewer';
import { cn } from '@/lib/utils';
import { playChatSound } from '@/lib/chat-sound';
import { useStaffEvent } from './use-staff-events';
import { ViewAsButton } from './view-as-button';
import { ACCESS_REQUEST_TEXT, CHAT_MAX_LENGTH, chatPreviewText, chatTime, isImageType, type ChatMessageDTO } from '@/lib/chat-shared';

// Bandeja de Soporte NIIX en el panel: dudas de todas las agencias.
// En vivo por /api/admin/stream; el sondeo (60 s lista, 15 s conversacion) solo es respaldo.

interface InboxItem {
  id: string;
  tenant: { id: string; name: string };
  person: { name: string; email: string | null; phone: string | null; avatar: string | null };
  lastMessage: { body: string; authorName: string; createdAt: string } | null;
  lastMessageAt: string;
  resolved: boolean;
  /** true = ya pidio asesor (o le contestamos); false = lo atiende Pilo */
  handoff: boolean;
  unread: number;
}

const hourOf = (iso: string) => new Intl.DateTimeFormat('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Mexico_City' }).format(new Date(iso));
const dayOf = (iso: string) => new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' }).format(new Date(iso));
const waLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, '').replace(/^(\d{10})$/, '52$1')}`;

export function SupportInbox() {
  const router = useRouter();
  const params = useSearchParams();
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [filter, setFilter] = useState<'open' | 'bot' | 'resolved'>('open');
  const [activeId, setActiveId] = useState<string | null>(params.get('c'));
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [viewer, setViewer] = useState<{ url: string; name: string } | null>(null);
  const [resolved, setResolved] = useState(false);
  const [clientReadAt, setClientReadAt] = useState<string | null>(null);
  // Permiso vigente de la agencia para "ver como" (solo lectura)
  const [accessUntil, setAccessUntil] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const loadInbox = useCallback(async () => {
    const d = await fetch('/api/admin/chats', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (d) setItems(d.conversations);
  }, []);

  const loadThread = useCallback(async (id: string) => {
    const d = await fetch(`/api/admin/chats/${id}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!d) return;
    setMessages(d.messages);
    setResolved(d.resolved);
    setClientReadAt(d.clientReadAt ?? null);
    setAccessUntil(d.accessUntil ?? null);
  }, []);

  useEffect(() => {
    void loadInbox();
    const t = setInterval(() => document.visibilityState === 'visible' && void loadInbox(), 60_000);
    return () => clearInterval(t);
  }, [loadInbox]);

  // Tiempo real: el mensaje y el contador llegan juntos
  const activeRef = useRef(activeId);
  activeRef.current = activeId;
  useStaffEvent<{ conversationId: string; handoff?: boolean }>('support-message', ({ conversationId, handoff }) => {
    void loadInbox();
    if (activeRef.current === conversationId) void loadThread(conversationId);
    if (handoff !== false) playChatSound('mention');
  });
  useStaffEvent('ready', () => {
    void loadInbox();
    if (activeRef.current) void loadThread(activeRef.current);
  });

  useEffect(() => {
    if (!activeId) return;
    lastCount.current = 0;
    setMessages([]);
    setAccessUntil(null);
    void loadThread(activeId).then(loadInbox);
    const t = setInterval(() => document.visibilityState === 'visible' && void loadThread(activeId), 15_000);
    return () => clearInterval(t);
  }, [activeId, loadThread, loadInbox]);

  useLayoutEffect(() => {
    // Baja al final solo cuando llegan mensajes nuevos
    if (messages.length !== lastCount.current && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    lastCount.current = messages.length;
  }, [messages]);

  const select = (id: string | null) => {
    setActiveId(id);
    router.replace(id ? `/admin/chats?c=${id}` : '/admin/chats');
  };

  const send = async (override?: string) => {
    const body = (override ?? text).trim();
    if (!body || !activeId) return;
    setSending(true);
    try {
      const res = await fetch(`/api/admin/chats/${activeId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body }) });
      const d = await res.json().catch(() => null);
      if (!res.ok) return toast.error(d?.error ?? 'No se pudo enviar');
      if (override === undefined) setText('');
      setMessages((p) => [...p, d.message]);
      void loadInbox();
    } finally {
      setSending(false);
    }
  };

  const toggleResolved = async () => {
    if (!activeId) return;
    const next = !resolved;
    const res = await fetch(`/api/admin/chats/${activeId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ resolved: next }) });
    if (!res.ok) return toast.error('No se pudo guardar');
    setResolved(next);
    toast.success(next ? 'Marcada como resuelta' : 'Reabierta');
    void loadInbox();
  };

  const shown = (items ?? []).filter((i) => (filter === 'resolved' ? i.resolved : !i.resolved && (filter === 'open' ? i.handoff : !i.handoff)));
  const active = items?.find((i) => i.id === activeId);

  return (
    <div className="grid h-[calc(100dvh-9rem)] min-h-[420px] sm:h-[calc(100dvh-11rem)] sm:min-h-[480px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:grid-cols-[320px_1fr] dark:border-slate-800 dark:bg-slate-900">
      {/* Lista */}
      <div className={cn('flex min-h-0 flex-col border-r border-slate-200 dark:border-slate-800', activeId && 'hidden md:flex')}>
        <div className="flex gap-1 border-b border-slate-200 p-2 dark:border-slate-800">
          {(['open', 'bot', 'resolved'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn('flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-medium', filter === f ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800')}
            >
              {f === 'open' ? 'Pendientes' : f === 'bot' ? '🤖 Pilo' : 'Resueltas'}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {!items && (
            <div className="flex justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
            </div>
          )}
          {items && shown.length === 0 && (
            <div className="px-4 py-10 text-center text-sm text-slate-500">
              <MessageCircle className="mx-auto mb-2 h-8 w-8 text-slate-300" />
              {filter === 'open' ? 'Sin dudas pendientes 🎉' : filter === 'bot' ? 'Pilo no está atendiendo a nadie ahorita' : 'Nada resuelto en los últimos 7 días'}
            </div>
          )}
          {shown.map((i) => (
            <button
              key={i.id}
              type="button"
              onClick={() => select(i.id)}
              className={cn('flex w-full items-start gap-3 rounded-xl px-2.5 py-2 text-left', i.id === activeId ? 'bg-indigo-50 dark:bg-indigo-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60')}
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-xs font-bold text-white">
                {i.person.avatar ? <img src={i.person.avatar} alt="" className="h-full w-full rounded-full object-cover" /> : i.person.name.slice(0, 2).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className={cn('truncate text-sm', i.unread ? 'font-bold' : 'font-medium')}>{i.person.name}</span>
                  <span className="shrink-0 text-[10px] text-slate-400">{chatTime(i.lastMessageAt)}</span>
                </span>
                <span className="block truncate text-[11px] font-medium text-indigo-600 dark:text-indigo-400">{i.tenant.name}</span>
                <span className="flex items-center justify-between gap-2">
                  <span className={cn('truncate text-xs', i.unread ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-500')}>
                    {i.lastMessage ? `${i.lastMessage.authorName.startsWith('Soporte NIIX') ? 'Tú: ' : ''}${i.lastMessage.body}` : ''}
                  </span>
                  {i.unread > 0 && <span className="shrink-0 rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">{i.unread}</span>}
                </span>
              </span>
            </button>
          ))}
        </div>
        <p className="border-t border-slate-200 px-3 py-2 text-[11px] text-slate-500 dark:border-slate-800">Cada conversación se borra a los 7 días sin mensajes.</p>
      </div>

      {/* Conversacion */}
      <div className={cn('flex min-h-0 flex-col', !activeId && 'hidden md:flex')}>
        {!activeId || !active ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-slate-500">{activeId && !items ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Elige una conversación'}</div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-800">
              <button type="button" onClick={() => select(null)} aria-label="Volver" className="rounded-lg p-1.5 hover:bg-slate-100 md:hidden dark:hover:bg-slate-800">
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{active.person.name}</p>
                <a href={`/admin/agencias/${active.tenant.id}`} className="truncate text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                  {active.tenant.name}
                </a>
              </div>
              {active.person.phone && (
                <a href={waLink(active.person.phone)} target="_blank" rel="noreferrer" className="rounded-full border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                  WhatsApp
                </a>
              )}
              {active.person.email && (
                <a href={`mailto:${active.person.email}`} title={active.person.email} className="rounded-full border border-slate-200 p-1.5 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                  <Mail className="h-3.5 w-3.5" />
                </a>
              )}
              {accessUntil ? (
                <ViewAsButton compact tenantId={active.tenant.id} allowedUntil={accessUntil} />
              ) : (
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void send(ACCESS_REQUEST_TEXT)}
                  title="Le pide a la agencia permiso para ver su cuenta en modo solo lectura (1 hora)"
                  className="rounded-full border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  🔐 Pedir acceso
                </button>
              )}
              <button
                type="button"
                onClick={toggleResolved}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold',
                  resolved ? 'border border-slate-200 hover:bg-slate-50 dark:border-slate-700' : 'bg-emerald-600 text-white hover:bg-emerald-700'
                )}
              >
                {resolved ? <RotateCcw className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                {resolved ? 'Reabrir' : 'Resuelta'}
              </button>
            </div>

            {viewer && <ImageViewer src={viewer.url} name={viewer.name} onClose={() => setViewer(null)} />}
            <div ref={scrollRef} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto bg-slate-50 px-3 py-3 dark:bg-slate-950/40">
              {messages.map((m, idx) => {
                const prev = messages[idx - 1];
                const showPath = !m.fromSupport && m.path && m.path !== prev?.path;
                return (
                  <Fragment key={m.id}>
                    {(!prev || dayOf(prev.createdAt) !== dayOf(m.createdAt)) && (
                      <p className="py-1 text-center text-[10px] font-medium capitalize text-slate-400">{dayOf(m.createdAt)}</p>
                    )}
                    {showPath && (
                      <p className="flex items-center gap-1 text-[10px] text-slate-400">
                        <MapPin className="h-3 w-3" /> Escribió desde {m.path}
                      </p>
                    )}
                    <div className={cn('flex', m.fromSupport ? 'justify-end' : 'justify-start')}>
                      <div
                        className={cn(
                          'max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-3 py-1.5 text-sm shadow-sm',
                          m.fromSupport ? 'rounded-br-md bg-indigo-600 text-white' : 'rounded-bl-md bg-white dark:bg-slate-800'
                        )}
                      >
                        {m.file &&
                          (isImageType(m.file.type) ? (
                            <button type="button" onClick={() => setViewer({ url: m.file!.url, name: m.file!.name })} className="mb-1 block cursor-zoom-in">
                              <img src={m.file.url} alt={m.file.name} loading="lazy" className="max-h-60 max-w-full rounded-lg object-cover" />
                            </button>
                          ) : (
                            <a href={m.file.url} target="_blank" rel="noreferrer" className="mb-1 block rounded-lg bg-slate-100 px-2 py-1.5 text-xs font-medium underline dark:bg-slate-700">
                              📎 {m.file.name}
                            </a>
                          ))}
                        {m.fromSupport && m.authorName.startsWith('Pilo') && <span className="mb-0.5 block text-[10px] font-semibold opacity-80">🤖 Pilo (automático)</span>}
                        {m.deleted ? <span className="italic opacity-70">🚫 Mensaje eliminado</span> : chatPreviewText(m.body)}
                        {m.editedAt && !m.deleted && <span className="ml-1 text-[10px] italic opacity-70">Editado</span>}
                        <span className={cn('ml-2 inline-flex items-center gap-0.5 text-[10px]', m.fromSupport ? 'text-white/70' : 'text-slate-400')}>
                          {hourOf(m.createdAt)}
                          {m.fromSupport &&
                            (clientReadAt && clientReadAt >= m.createdAt ? (
                              <CheckCheck className="h-3.5 w-3.5 text-sky-300" aria-label="Visto" />
                            ) : (
                              <Check className="h-3.5 w-3.5" aria-label="Enviado" />
                            ))}
                        </span>
                      </div>
                    </div>
                  </Fragment>
                );
              })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
              className="flex items-end gap-2 border-t border-slate-200 p-2 dark:border-slate-800"
            >
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={2}
                maxLength={CHAT_MAX_LENGTH}
                placeholder="Responder como Soporte NIIX…"
                className="min-h-[44px] flex-1 resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-base outline-none sm:text-sm focus:ring-2 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900"
              />
              <button type="submit" disabled={sending || !text.trim()} aria-label="Enviar" className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white disabled:opacity-40">
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

export function SupportInboxHeader() {
  return (
    <div className="mb-4">
      <h1 className="flex items-center gap-2 text-2xl font-bold">
        <Headset className="h-6 w-6 text-indigo-500" /> Chats de soporte
      </h1>
      <p className="text-sm text-slate-500">Dudas que te escriben las agencias desde el chat. Te avisamos por correo cuando llega una nueva.</p>
    </div>
  );
}
