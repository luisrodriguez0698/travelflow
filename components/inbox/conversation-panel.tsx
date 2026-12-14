'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { format, isSameDay, isToday, isYesterday } from 'date-fns';
import { es } from 'date-fns/locale';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  ExternalLink,
  FileText,
  Hourglass,
  Loader2,
  Paperclip,
  Phone,
  Plus,
  Send,
  ShoppingCart,
  UserRound,
  X,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { LEAD_STAGES, STAGE_ORDER, type LeadStage } from '@/lib/lead-rules';
import {
  CHANNELS,
  DEFAULT_QUICK_REPLIES,
  fillQuickReply,
  SERVICE_WINDOW_MS,
  windowHoursLeft,
  windowOpen,
  type Channel,
  type InboxCardDTO,
  type InboxMessageDTO,
  type QuickReply,
} from '@/lib/inbox-shared';
import { ContactAvatar } from './channel-icon';

export function ChannelBadge({ channel, personal }: { channel: Channel; personal?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold', CHANNELS[channel].chip)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', CHANNELS[channel].dot)} />
      {CHANNELS[channel].label}
      {personal && <span className="font-normal opacity-70">· personal</span>}
    </span>
  );
}

/** Etiqueta de la etapa (o "Cliente" si no hay prospecto). */
export function StagePill({ stage, className }: { stage: string; className?: string }) {
  const s = stage in LEAD_STAGES ? LEAD_STAGES[stage as LeadStage] : null;
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold', s ? `${s.bg} ${s.tone}` : 'bg-teal-500/10 text-teal-700 dark:text-teal-300', className)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', s?.dot ?? 'bg-teal-500')} />
      {s?.label ?? 'Cliente'}
    </span>
  );
}

const ACCEPT = 'image/jpeg,image/png,image/webp,video/mp4,audio/mpeg,audio/mp4,audio/ogg,audio/aac,application/pdf,.doc,.docx,.xls,.xlsx';
const QUICK_KEY = 'tf-inbox-quick-replies';

function useQuickReplies() {
  const [list, setList] = useState<QuickReply[]>(DEFAULT_QUICK_REPLIES);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(QUICK_KEY) ?? 'null');
      if (Array.isArray(saved)) setList(saved.filter((q) => q && typeof q.text === 'string').slice(0, 20));
    } catch {
      /* sin guardadas */
    }
  }, []);
  const save = (next: QuickReply[]) => {
    setList(next);
    localStorage.setItem(QUICK_KEY, JSON.stringify(next));
  };
  return { list, save };
}

const dayLabel = (d: Date) => (isToday(d) ? 'Hoy' : isYesterday(d) ? 'Ayer' : format(d, "EEEE d 'de' MMMM", { locale: es }));

interface Props {
  id: string;
  me: string;
  canAssign: boolean;
  team: { id: string; name: string }[];
  onChanged: () => void;
  /** Celular: regresar a la lista */
  onBack?: () => void;
  /** Ficha del cliente a la derecha (pantallas grandes) */
  details?: boolean;
}

export function ConversationPanel({ id, me, canAssign, team, onChanged, onBack, details = false }: Props) {
  const [card, setCard] = useState<InboxCardDTO | null>(null);
  const [messages, setMessages] = useState<InboxMessageDTO[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const seen = useRef<Set<string>>(new Set());
  const fileInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const quick = useQuickReplies();

  const load = useCallback(async () => {
    const res = await fetch(`/api/inbox/conversations/${id}`, { cache: 'no-store' });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setError(body?.error ?? 'No se pudo abrir la conversación');
      return;
    }
    setError(null);
    setCard(body.card);
    setMessages(body.messages);
    setHasMore(body.hasMore);
  }, [id]);

  useEffect(() => {
    setCard(null);
    setMessages([]);
    setText('');
    setFile(null);
    stick.current = true;
    seen.current = new Set();
    load();
  }, [load]);

  useRealtimeEvent<{ conversationId: string }>('inbox:update', (d) => {
    if (d?.conversationId === id) load();
  });

  // Se queda abajo si ya estaba abajo (no salta mientras lees mensajes viejos)
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTo({ top: el.scrollHeight, behavior: seen.current.size ? 'smooth' : 'auto' });
    messages.forEach((m) => seen.current.add(m.id));
  }, [messages]);

  const loadOlder = async () => {
    const first = messages[0];
    if (!first) return;
    const el = scroller.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const res = await fetch(`/api/inbox/conversations/${id}?before=${encodeURIComponent(first.createdAt)}`, { cache: 'no-store' });
    const body = await res.json().catch(() => null);
    if (!res.ok) return;
    stick.current = false;
    (body.messages as InboxMessageDTO[]).forEach((m) => seen.current.add(m.id));
    setMessages((m) => [...body.messages, ...m]);
    setHasMore(body.hasMore);
    requestAnimationFrame(() => {
      if (el) el.scrollTop = el.scrollHeight - prevHeight;
    });
  };

  const patch = async (data: Record<string, unknown>, ok?: string) => {
    const res = await fetch(`/api/inbox/conversations/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      toast.error(body?.error ?? 'No se pudo guardar');
      return;
    }
    setCard(body.card);
    if (ok) toast.success(ok);
    onChanged();
  };

  const send = async () => {
    if (sending || (!text.trim() && !file)) return;
    setSending(true);
    try {
      let filePayload: { key: string; name: string; type: string; size: number } | undefined;
      if (file) {
        const prep = await fetch('/api/inbox/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileName: file.name, contentType: file.type, size: file.size }),
        });
        const p = await prep.json().catch(() => null);
        if (!prep.ok) throw new Error(p?.error ?? 'No se pudo subir el archivo');
        const up = await fetch(p.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
        if (!up.ok) throw new Error('No se pudo subir el archivo');
        filePayload = { key: p.key, name: file.name, type: file.type, size: file.size };
      }
      const res = await fetch(`/api/inbox/conversations/${id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.trim() || undefined, file: filePayload }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? 'No se pudo enviar');
      stick.current = true;
      setMessages((m) => (m.some((x) => x.id === body.message.id) ? m : [...m, body.message]));
      if (body.message.status === 'FAILED') toast.error(body.message.error ?? 'Meta no aceptó el mensaje');
      setText('');
      setFile(null);
      onChanged();
      input.current?.focus();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  if (error) return <p className="m-auto p-6 text-center text-sm text-muted-foreground">{error}</p>;
  if (!card) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const open = windowOpen(card.lastInboundAt);
  const hours = windowHoursLeft(card.lastInboundAt);
  const canWrite = card.connectionActive && open;

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {/* ── Conversacion ── */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Encabezado */}
        <div className="flex items-center gap-3 border-b bg-background/80 px-4 py-3 backdrop-blur">
          {onBack && (
            <Button size="icon" variant="ghost" className="-ml-2 h-8 w-8 shrink-0 md:hidden" onClick={onBack} aria-label="Regresar">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          )}
          <ContactAvatar name={card.contactName} channel={card.channel} size={40} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold leading-tight">{card.contactName}</p>
            <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
              <UserRound className="h-3 w-3" />
              {card.assignedUserId ? (card.assignedUserId === me ? 'Lo atiendes tú' : `Atiende ${card.assignedName}`) : 'Sin asignar'}
            </p>
          </div>
          <StageMenu stage={card.stage} onPick={(s) => patch({ stage: s }, `Movido a ${LEAD_STAGES[s].label}`)} />
          {card.leadId && (
            <Button asChild size="sm" className="hidden h-8 bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-sm hover:from-emerald-600 hover:to-teal-600 sm:inline-flex">
              <Link href={`/sales/new?lead=${card.leadId}`}>
                <ShoppingCart className="mr-1.5 h-3.5 w-3.5" /> Vender
              </Link>
            </Button>
          )}
        </div>

        {/* Mensajes */}
        <div
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          className="tf-inbox-canvas flex-1 overflow-y-auto px-3 py-4 sm:px-6"
        >
          {hasMore && (
            <div className="flex justify-center pb-3">
              <Button size="sm" variant="secondary" className="h-7 rounded-full text-xs shadow-sm" onClick={loadOlder}>
                Ver mensajes anteriores
              </Button>
            </div>
          )}
          <AnimatePresence initial={false}>
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const day = !prev || !isSameDay(new Date(prev.createdAt), new Date(m.createdAt));
              const grouped = !day && prev && prev.direction === m.direction && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000;
              return (
                <motion.div
                  key={m.id}
                  initial={seen.current.has(m.id) ? false : { opacity: 0, y: 10, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className={grouped ? 'mt-0.5' : 'mt-2.5'}
                >
                  {day && (
                    <div className="my-4 flex justify-center">
                      <span className="rounded-full bg-background/90 px-3 py-1 text-[11px] font-medium capitalize text-muted-foreground shadow-sm ring-1 ring-border/60">{dayLabel(new Date(m.createdAt))}</span>
                    </div>
                  )}
                  <Bubble m={m} />
                </motion.div>
              );
            })}
          </AnimatePresence>
          {messages.length === 0 && <p className="py-16 text-center text-xs text-muted-foreground">Sin mensajes todavía</p>}
        </div>

        {/* Responder */}
        <div className="border-t bg-background p-3">
          {!card.connectionActive ? (
            <Notice tone="muted">Este canal está desconectado: el historial se conserva, pero para responder hay que volver a conectarlo en Conexiones.</Notice>
          ) : !open ? (
            <Notice tone="amber">
              Pasaron más de 24 h desde el último mensaje del cliente. Por reglas de Meta podrás escribirle en cuanto él vuelva a escribir (o con un aviso automático aprobado).
            </Notice>
          ) : (
            <div className="rounded-2xl border bg-card shadow-sm transition-shadow focus-within:shadow-md focus-within:ring-2 focus-within:ring-primary/15">
              {/* Respuestas rapidas */}
              <div className="flex items-center gap-1.5 overflow-x-auto border-b px-3 py-2 [scrollbar-width:none]">
                <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-violet-600 dark:text-violet-300">
                  <Zap className="h-3.5 w-3.5 fill-current" /> Rápidas
                </span>
                {quick.list.map((q) => (
                  <span key={q.id} className="group relative shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setText(fillQuickReply(q.text, card.contactName));
                        input.current?.focus();
                      }}
                      title={q.text}
                      className="rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-700 transition hover:-translate-y-px hover:border-violet-300 hover:bg-violet-100 active:translate-y-0 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-200"
                    >
                      {q.label}
                    </button>
                    <button
                      type="button"
                      aria-label={`Quitar ${q.label}`}
                      onClick={() => quick.save(quick.list.filter((x) => x.id !== q.id))}
                      className="absolute -right-1.5 -top-1.5 hidden h-4 w-4 items-center justify-center rounded-full bg-foreground/70 text-background group-hover:flex"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  disabled={!text.trim()}
                  onClick={() => {
                    const label = window.prompt('Nombre del botón (p. ej. «Datos de pago»)', text.trim().slice(0, 18));
                    if (!label?.trim()) return;
                    quick.save([...quick.list, { id: `${Date.now()}`, label: label.trim().slice(0, 24), text: text.trim() }]);
                    toast.success('Respuesta rápida guardada');
                  }}
                  title={text.trim() ? 'Guardar lo que escribiste como respuesta rápida' : 'Escribe un texto para guardarlo como respuesta rápida'}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-dashed text-muted-foreground transition hover:border-violet-300 hover:text-violet-600 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              {file && (
                <div className="mx-3 mt-2 flex items-center gap-2 rounded-lg bg-muted/60 px-2 py-1.5 text-xs">
                  <Paperclip className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <button type="button" onClick={() => setFile(null)} aria-label="Quitar archivo" className="text-muted-foreground hover:text-foreground">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <Textarea
                ref={input}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                rows={2}
                maxLength={4000}
                placeholder={file ? 'Agrega un texto (opcional)' : 'Escribe un mensaje…'}
                className="max-h-40 min-h-[52px] resize-none border-0 bg-transparent px-3 shadow-none focus-visible:ring-0"
              />
              <div className="flex items-center gap-1 px-2 pb-2">
                <input
                  ref={fileInput}
                  type="file"
                  accept={ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setFile(f);
                    e.target.value = '';
                  }}
                />
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground" onClick={() => fileInput.current?.click()} aria-label="Adjuntar archivo" disabled={!canWrite}>
                  <Paperclip className="h-4 w-4" />
                </Button>
                {hours <= 3 && (
                  <span className="ml-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-600">
                    <Hourglass className="h-3 w-3" /> Quedan {hours} h para responder
                  </span>
                )}
                <Button
                  type="button"
                  onClick={send}
                  disabled={sending || (!text.trim() && !file)}
                  className="ml-auto h-9 gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 text-white shadow-sm transition hover:-translate-y-px hover:from-emerald-600 hover:to-teal-600 hover:shadow active:translate-y-0"
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Enviar
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Ficha del cliente ── */}
      {details && <DetailsAside card={card} me={me} canAssign={canAssign} team={team} patch={patch} />}
    </div>
  );
}

function Notice({ tone, children }: { tone: 'muted' | 'amber'; children: React.ReactNode }) {
  return (
    <p
      className={cn(
        'flex gap-2 rounded-xl px-3 py-2.5 text-xs',
        tone === 'amber' ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300' : 'bg-muted text-muted-foreground'
      )}
    >
      <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {children}
    </p>
  );
}

function StageMenu({ stage, onPick }: { stage: string; onPick: (s: LeadStage) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex items-center gap-0.5 rounded-lg outline-none ring-primary/30 transition hover:opacity-80 focus-visible:ring-2" aria-label="Cambiar etapa">
        <StagePill stage={stage} className="py-1 text-[11px]" />
        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {STAGE_ORDER.map((s) => (
          <DropdownMenuItem key={s} onClick={() => onPick(s)} className="gap-2">
            <span className={cn('h-2 w-2 rounded-full', LEAD_STAGES[s].dot)} />
            {LEAD_STAGES[s].label}
            {s === stage && <Check className="ml-auto h-3.5 w-3.5" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DetailsAside({
  card,
  me,
  canAssign,
  team,
  patch,
}: {
  card: InboxCardDTO;
  me: string;
  canAssign: boolean;
  team: { id: string; name: string }[];
  patch: (data: Record<string, unknown>, ok?: string) => void;
}) {
  const hours = windowHoursLeft(card.lastInboundAt);
  const pct = card.lastInboundAt ? Math.max(0, Math.min(100, ((SERVICE_WINDOW_MS - (Date.now() - new Date(card.lastInboundAt).getTime())) / SERVICE_WINDOW_MS) * 100)) : 0;
  return (
    <aside className="hidden w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l bg-muted/20 p-4 xl:flex">
      <div className="flex flex-col items-center rounded-2xl border bg-card p-4 text-center shadow-sm">
        <ContactAvatar name={card.contactName} channel={card.channel} size={64} />
        <p className="mt-2 font-semibold">{card.contactName}</p>
        {card.contactPhone && (
          <a href={`tel:+${card.contactPhone.replace(/\D/g, '')}`} className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <Phone className="h-3 w-3" /> +{card.contactPhone.replace(/\D/g, '')}
          </a>
        )}
        <div className="mt-2 flex flex-wrap justify-center gap-1">
          <ChannelBadge channel={card.channel} personal={card.personal} />
          {card.connectionLabel && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{card.connectionLabel}</span>}
        </div>
      </div>

      {/* Ventana de 24 h */}
      <div className="rounded-2xl border bg-card p-3 shadow-sm">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium">Ventana para responder</span>
          <span className={cn('font-semibold tabular-nums', hours === 0 ? 'text-muted-foreground' : hours <= 3 ? 'text-amber-600' : 'text-emerald-600')}>{hours > 0 ? `${hours} h` : 'Cerrada'}</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
          <motion.div
            className={cn('h-full rounded-full bg-gradient-to-r', hours <= 3 ? 'from-amber-400 to-orange-500' : 'from-emerald-400 to-teal-500')}
            initial={{ width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          />
        </div>
        <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">Meta deja escribir libre 24 h después del último mensaje del cliente.</p>
      </div>

      {/* Etapa */}
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Etapa</p>
        <div className="grid grid-cols-2 gap-1.5">
          {STAGE_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => s !== card.stage && patch({ stage: s }, `Movido a ${LEAD_STAGES[s].label}`)}
              className={cn(
                'flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition hover:-translate-y-px hover:shadow-sm',
                s === card.stage ? `${LEAD_STAGES[s].bg} ${LEAD_STAGES[s].tone} border-transparent ring-1 ring-current/20` : 'bg-card text-muted-foreground hover:text-foreground'
              )}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', LEAD_STAGES[s].dot)} />
              {LEAD_STAGES[s].label}
            </button>
          ))}
        </div>
      </div>

      {/* Quien atiende */}
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Atiende</p>
        {canAssign ? (
          <Select value={card.assignedUserId ?? 'none'} onValueChange={(v) => patch({ assignedUserId: v === 'none' ? null : v }, 'Chat asignado')}>
            <SelectTrigger className="h-9 bg-card text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sin asignar</SelectItem>
              {team.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.id === me ? `${u.name} (tú)` : u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : !card.assignedUserId ? (
          <Button size="sm" variant="outline" className="w-full" onClick={() => patch({ assignedUserId: me }, 'Ahora atiendes este chat')}>
            <UserRound className="mr-1.5 h-3.5 w-3.5" /> Tomar chat
          </Button>
        ) : (
          <p className="text-sm">{card.assignedUserId === me ? 'Tú' : card.assignedName}</p>
        )}
      </div>

      {/* Acciones */}
      {card.leadId && (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Acciones</p>
          <div className="grid gap-1.5">
            <Button asChild variant="outline" size="sm" className="justify-start bg-card">
              <Link href={`/quotations/new?lead=${card.leadId}`}>
                <FileText className="mr-2 h-3.5 w-3.5 text-violet-500" /> Crear cotización
              </Link>
            </Button>
            <Button asChild size="sm" className="justify-start bg-gradient-to-r from-emerald-500 to-teal-500 text-white hover:from-emerald-600 hover:to-teal-600">
              <Link href={`/sales/new?lead=${card.leadId}`}>
                <ShoppingCart className="mr-2 h-3.5 w-3.5" /> Registrar venta
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="justify-start">
              <Link href={`/leads?id=${card.leadId}`}>
                <ExternalLink className="mr-2 h-3.5 w-3.5" /> Ver prospecto
              </Link>
            </Button>
          </div>
        </div>
      )}
    </aside>
  );
}

function Ticks({ status }: { status: string }) {
  if (status === 'PENDING') return <Clock className="h-3 w-3" />;
  if (status === 'FAILED') return <AlertCircle className="h-3 w-3 text-red-500" />;
  if (status === 'SENT') return <Check className="h-3 w-3" />;
  return <CheckCheck className={cn('h-3 w-3', status === 'READ' && 'text-sky-500')} />;
}

function Bubble({ m }: { m: InboxMessageDTO }) {
  const out = m.direction === 'OUT';
  const auto = m.sender === 'AUTO' || m.sender === 'AI';
  const fileUrl = `/api/inbox/file/${m.id}`;
  return (
    <div className={cn('flex', out ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[78%] rounded-2xl px-3.5 py-2 text-[14px] leading-relaxed shadow-sm ring-1',
          out
            ? auto
              ? 'rounded-br-md bg-violet-100 ring-violet-200/70 dark:bg-violet-500/20 dark:ring-violet-400/20'
              : 'rounded-br-md bg-[#dcf8e6] ring-emerald-200/70 dark:bg-emerald-900/50 dark:ring-emerald-400/10'
            : 'rounded-bl-md bg-background ring-border/60'
        )}
      >
        {m.file && m.type === 'IMAGE' && (
          <a href={fileUrl} target="_blank" rel="noreferrer" className="-mx-1.5 -mt-0.5 mb-1.5 block overflow-hidden rounded-xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fileUrl} alt={m.file.name} loading="lazy" className="max-h-72 w-full object-cover transition hover:scale-[1.02]" />
          </a>
        )}
        {m.file && m.type === 'STICKER' && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={fileUrl} alt="Sticker" loading="lazy" className="h-28 w-28 object-contain" />
        )}
        {m.file && m.type === 'AUDIO' && <audio controls preload="none" src={fileUrl} className="h-10 w-64 max-w-full" />}
        {m.file && m.type === 'VIDEO' && <video controls preload="metadata" src={fileUrl} className="max-h-72 w-full rounded-xl" />}
        {m.file && m.type === 'DOCUMENT' && (
          <a href={`${fileUrl}?download=1`} className="mb-1 flex items-center gap-2.5 rounded-xl bg-black/[0.04] px-2.5 py-2 text-xs font-medium transition hover:bg-black/[0.08] dark:bg-white/5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <FileText className="h-4 w-4 text-primary" />
            </span>
            <span className="min-w-0 truncate">{m.file.name}</span>
          </a>
        )}
        {!m.file && ['IMAGE', 'AUDIO', 'VIDEO', 'DOCUMENT', 'STICKER'].includes(m.type) && <p className="text-xs italic text-muted-foreground">Archivo no disponible</p>}
        {/* Texto plano: React lo escapa (sin HTML del cliente) */}
        {m.body && <p className={cn('whitespace-pre-wrap break-words', m.type === 'UNSUPPORTED' && 'italic text-muted-foreground')}>{m.body}</p>}
        <div className={cn('mt-0.5 flex items-center justify-end gap-1 text-[10px]', auto ? 'text-violet-600 dark:text-violet-300' : 'text-muted-foreground')}>
          {out && (auto || m.senderName) && <span className="mr-1 font-medium">{auto ? (m.type === 'TEMPLATE' ? 'Aviso automático' : 'Automático') : m.senderName} ·</span>}
          {format(new Date(m.createdAt), 'HH:mm')}
          {out && <Ticks status={m.status} />}
        </div>
        {m.status === 'FAILED' && m.error && <p className="mt-1 text-[11px] text-red-600">{m.error}</p>}
      </div>
    </div>
  );
}
