'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
  PanelRightClose,
  PictureInPicture2,
  Settings2,
  PanelRightOpen,
  Lock,
  StickyNote,
  IdCard,
  Package,
  CornerUpLeft,
  SmilePlus,
  Share2,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { PlaneMascot } from '@/components/plane-mascot';
import { setPiloAiStatus, usePiloAi } from '@/lib/use-pilo-ai';
import { PiloSummaryDialog } from './pilo-summary';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { PackagePicker, prefetchPackages } from './package-picker';
import { SnoozeMenu, untilLabel } from './snooze-menu';
import { TagChips, TagMenu } from './tags';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { QuickRepliesManager, useQuickReplies } from './quick-replies';
import { ScheduleButton, ScheduledStrip, useScheduled } from './scheduled-messages';
import { dockConversation, useComposerDraft, useRegisterComposer } from '@/lib/inbox-dock';
import { cacheConversation, getCachedConversation } from '@/lib/inbox-cache';
import { getMemoryDraft, loadTextDraft, saveTextDraft, setMemoryDraft, sweepTextDrafts } from '@/lib/chat-drafts';
import { IDEMPOTENCY_HEADER, newIdempotencyKey, onConnectionBack } from '@/lib/offline-save';
import { useInboxTyping } from '@/lib/inbox-typing';
import { TypingDots } from './typing-preview';
import { ImageViewer } from '@/components/chat/image-viewer';
import { VoicePlayer } from '@/components/chat/voice-player';
import { ClientCard, CLIENT_LINKED_EVENT } from './client-card';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { LEAD_STAGES, STAGE_ORDER, type LeadStage } from '@/lib/lead-rules';
import {
  CHANNELS,
  fillQuickReply,
  previewOf,
  QUICK_REACTIONS,
  SERVICE_WINDOW_MS,
  windowHoursLeft,
  windowOpen,
  type Channel,
  type InboxCardDTO,
  type InboxMessageDTO,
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

const dayLabel = (d: Date) => (isToday(d) ? 'Hoy' : isYesterday(d) ? 'Ayer' : format(d, "EEEE d 'de' MMMM", { locale: es }));

interface Props {
  id: string;
  me: string;
  canAssign: boolean;
  team: { id: string; name: string }[];
  onChanged: () => void;
  /** Celular: regresar a la lista */
  onBack?: () => void;
  /** Boton X en el encabezado (panel lateral del tablero). */
  onClose?: () => void;
  /** Ficha del cliente a la derecha (pantallas grandes) */
  details?: boolean;
  /** Ventana flotante: encabezado compacto, sin "Vender" ni ficha */
  compact?: boolean;
  /** Abrir directo en este mensaje (busqueda). nonce para repetir el mismo. */
  focusMessage?: { id: string; nonce: number } | null;
}

export type DealKind = 'quote' | 'sale';

/** Lo que no se envio de un chat (se guarda al cambiar de chat). */
type InboxDraft = { text: string; file: File | null; replyTo: InboxMessageDTO | null; noteMode: boolean };

/** Precios o montos en un texto ("$69,900", "12,500 MXN", "300 dólares"): Pilo los pide confirmar. */
const PRICE_RE = /\$\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:MXN|USD|pesos|d[oó]lares|dlls))?|\b\d[\d,]*(?:\.\d+)?\s?(?:MXN|USD|pesos|d[oó]lares|dlls)\b/gi;
function findPrices(text: string): string[] {
  return Array.from(new Set((text.match(PRICE_RE) ?? []).map((p) => p.trim()))).slice(0, 4);
}

export function ConversationPanel({ id, me, canAssign, team, onChanged, onBack, onClose, details = false, compact = false, focusMessage = null }: Props) {
  const router = useRouter();
  // Lo ultimo que se vio de este chat se pinta al instante; se actualiza por detras
  const [card, setCard] = useState<InboxCardDTO | null>(() => getCachedConversation(id)?.card ?? null);
  const [starting, setStarting] = useState<DealKind | null>(null);
  const [ficha, setFicha] = useState(false);
  const [pkgOpen, setPkgOpen] = useState(false);
  // Ficha del contacto a la derecha: se puede ocultar para darle mas espacio al chat
  const [showInfo, setShowInfo] = useState(true);
  useEffect(() => {
    if (localStorage.getItem('tf-inbox-info') === '0') setShowInfo(false);
  }, []);
  const toggleInfo = () =>
    setShowInfo((v) => {
      localStorage.setItem('tf-inbox-info', v ? '0' : '1');
      return !v;
    });
  const [messages, setMessages] = useState<InboxMessageDTO[]>(() => getCachedConversation(id)?.messages ?? []);
  const [hasMore, setHasMore] = useState(() => getCachedConversation(id)?.hasMore ?? false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  // Responder citando un mensaje (como WhatsApp)
  const [replyTo, setReplyTo] = useState<InboxMessageDTO | null>(null);
  // Nota interna: solo la ve el equipo (no sale al cliente). Se queda activa hasta cambiarla
  const [noteMode, setNoteMode] = useState(false);
  const [mentionable, setMentionable] = useState<{ id: string; name: string }[] | null>(null);
  const [mention, setMention] = useState<{ query: string; index: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const seen = useRef<Set<string>>(new Set());
  const fileInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // La burbuja del chat interno se hace a la orilla mientras este chat esta abierto (no tapa "Enviar")
  useRegisterComposer(!compact);
  // La caja crece con el texto (hasta ~6 renglones) y vuelve a su tamaño al enviar
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);
  const quick = useQuickReplies();
  // Mensajes programados de este chat (franja arriba de la caja y boton del reloj)
  const scheduled = useScheduled(id);
  const [manage, setManage] = useState<{ text?: string } | null>(null);

  // Pilo IA: sugiere la respuesta (o mejora lo escrito). Nunca envia: el agente revisa y envia.
  const pilo = usePiloAi();
  const [piloBusy, setPiloBusy] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  // Lo que habia antes de la sugerencia (para "Deshacer"); null = no hay sugerencia en la caja
  const [piloPrev, setPiloPrev] = useState<string | null>(null);
  const piloAbort = useRef<AbortController | null>(null);
  const revealRaf = useRef(0);
  useEffect(() => {
    setPiloPrev(null);
    return () => {
      piloAbort.current?.abort();
      piloAbort.current = null;
      cancelAnimationFrame(revealRaf.current);
      setPiloBusy(false);
    };
  }, [id]);
  useEffect(() => {
    if (!text) setPiloPrev(null);
  }, [text]);
  // Precios en la sugerencia de Pilo: hay que confirmarlos antes de enviar (false -> 'asking' -> true)
  const [pricesOk, setPricesOk] = useState<boolean | 'asking'>(false);
  const piloPrices = piloPrev !== null && !piloBusy ? findPrices(text) : [];
  useEffect(() => {
    setPricesOk(false);
  }, [piloPrev, id]);
  // La sugerencia "se escribe" rapido en la caja (se siente vivo, no un pegado de golpe)
  const revealText = (full: string) => {
    cancelAnimationFrame(revealRaf.current);
    const start = performance.now();
    const duration = Math.min(900, 250 + full.length * 4);
    const step = (t: number) => {
      const n = Math.max(1, Math.min(full.length, Math.ceil((full.length * (t - start)) / duration)));
      setText(full.slice(0, n));
      if (n < full.length) revealRaf.current = requestAnimationFrame(step);
      else requestAnimationFrame(() => {
        const el = input.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    };
    revealRaf.current = requestAnimationFrame(step);
  };
  const askPilo = async () => {
    // Otro toque mientras piensa = cancelar
    if (piloAbort.current) {
      piloAbort.current.abort();
      return;
    }
    const before = text;
    const ctrl = new AbortController();
    piloAbort.current = ctrl;
    setPiloBusy(true);
    try {
      const res = await fetch(`/api/inbox/conversations/${id}/suggest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(before.trim() ? { draft: before } : {}),
        signal: ctrl.signal,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || typeof body?.text !== 'string') {
        toast.error(body?.error ?? 'Pilo no pudo sugerir una respuesta');
        return;
      }
      if (body.status) setPiloAiStatus(body.status);
      if (ctrl.signal.aborted) return;
      setPiloPrev(before);
      revealText(body.text);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast.error('Sin conexión: Pilo no pudo responder');
    } finally {
      if (piloAbort.current === ctrl) {
        piloAbort.current = null;
        setPiloBusy(false);
      }
    }
  };
  const piloLimitHit = !!pilo && pilo.limit != null && pilo.used >= pilo.limit;
  const piloTitle = !pilo
    ? ''
    : !pilo.enabled
      ? 'Pilo IA aún no está configurado'
      : piloLimitHit
        ? `Ya usaste los ${pilo.limit} usos de Pilo IA de este mes`
        : `${text.trim() ? 'Pilo mejora lo que escribiste' : 'Pilo te sugiere qué contestar'} (lee el chat y tu catálogo)${pilo.limit != null ? ` · ${pilo.used} de ${pilo.limit} este mes` : ''}`;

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
    const cached = getCachedConversation(id);
    setCard(cached?.card ?? null);
    setMessages(cached?.messages ?? []);
    setHasMore(cached?.hasMore ?? false);
    stick.current = true;
    seen.current = new Set();
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  // Borrador por chat (como WhatsApp): al cambiar de chat se guarda lo escrito, el archivo y
  // la respuesta; al volver se recupera. El texto tambien queda en este navegador por si recargas.
  const draftSrc = useRef({ text, file, replyTo, noteMode });
  draftSrc.current = { text, file, replyTo, noteMode };
  useEffect(() => {
    sweepTextDrafts();
    const key = `inbox:${id}`;
    const d = getMemoryDraft<InboxDraft>(key);
    setMemoryDraft(key, null);
    setText(d?.text ?? loadTextDraft(me, key) ?? '');
    setFile(d?.file ?? null);
    setReplyTo(d?.replyTo ?? null);
    setNoteMode(d?.noteMode ?? false);
    return () => {
      const c = draftSrc.current;
      saveTextDraft(me, key, c.text);
      if (c.text.trim() || c.file) setMemoryDraft<InboxDraft>(key, { ...c });
    };
  }, [id, me]);
  useEffect(() => {
    const t = setTimeout(() => saveTextDraft(me, `inbox:${id}`, text), 400);
    return () => clearTimeout(t);
  }, [text, id, me]);

  // Mensaje listo desde un boton de WhatsApp del sistema (modo NIIX): queda en la caja para revisarlo y enviarlo
  const focusDraft = useRef(false);
  const focusComposer = () =>
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  useComposerDraft(id, (t) => {
    setText(t);
    // Chat ya abierto: enfoca de una vez; si aun carga, al terminar
    if (input.current) focusComposer();
    else focusDraft.current = true;
  });
  useEffect(() => {
    if (!card || !focusDraft.current) return;
    focusDraft.current = false;
    focusComposer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card]);

  // Viendo mensajes viejos (busqueda o cita): no se salta al final con cada mensaje nuevo
  const [detached, setDetached] = useState(false);
  const [newWhileAway, setNewWhileAway] = useState(false);
  const detachedRef = useRef(false);
  detachedRef.current = detached;
  const pendingJump = useRef<string | null>(null);
  useEffect(() => {
    setDetached(false);
    setNewWhileAway(false);
  }, [id]);
  // Se guarda lo que se ve (incluye lo que acabas de enviar) para abrirlo al instante la proxima vez
  useEffect(() => {
    if (card && card.id === id && !detached) cacheConversation(id, { card, messages, hasMore });
  }, [id, card, messages, hasMore, detached]);
  const backToLatest = () => {
    stick.current = true;
    setDetached(false);
    setNewWhileAway(false);
    load();
  };

  useRealtimeEvent<{ conversationId: string }>('inbox:update', (d) => {
    if (d?.conversationId !== id) return;
    if (!detachedRef.current) return void load();
    // Solo la ficha se actualiza; los mensajes esperan a que vuelva al final
    setNewWhileAway(true);
    fetch(`/api/inbox/conversations/${id}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => b?.card && setCard(b.card))
      .catch(() => {});
  });

  // Se queda abajo si ya estaba abajo (no salta mientras lees mensajes viejos)
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTo({ top: el.scrollHeight, behavior: seen.current.size ? 'smooth' : 'auto' });
    messages.forEach((m) => seen.current.add(m.id));
  }, [messages]);

  // Las fotos y videos cargan despues y empujan el chat hacia arriba: si estabas abajo, se queda abajo
  const ready = !!card;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const keepDown = () => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    };
    el.addEventListener('load', keepDown, true);
    el.addEventListener('loadedmetadata', keepDown, true);
    return () => {
      el.removeEventListener('load', keepDown, true);
      el.removeEventListener('loadedmetadata', keepDown, true);
    };
  }, [ready]);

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

  // Recordarmelo: se ve al instante y se guarda atras; con opcion de deshacer
  const snooze = async (until: Date | null) => {
    if (!card) return;
    const prev = card.snoozedUntil;
    setCard({ ...card, snoozedUntil: until?.toISOString() ?? null, snoozedBy: until ? me : null });
    const res = await fetch(`/api/inbox/conversations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ snoozedUntil: until?.toISOString() ?? null }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setCard((c) => (c ? { ...c, snoozedUntil: prev } : c));
      toast.error(body?.error ?? 'No se pudo guardar el recordatorio');
      return;
    }
    setCard(body.card);
    onChanged();
    if (until) {
      toast.success(`Te lo recuerdo ${untilLabel(until.toISOString())}`, {
        description: 'Se oculta de la lista y vuelve arriba a esa hora. Si te escribe antes, regresa solo.',
        action: { label: 'Deshacer', onClick: () => snooze(prev && new Date(prev).getTime() > Date.now() ? new Date(prev) : null) },
      });
    } else toast.success('Recordatorio quitado');
  };

  // Etiquetas: se ven al instante; si falla se regresan
  const setTags = async (tags: string[]) => {
    if (!card) return;
    const prev = card.tags;
    setCard({ ...card, tags });
    const res = await fetch(`/api/inbox/conversations/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tags }) });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setCard((c) => (c ? { ...c, tags: prev } : c));
      toast.error(body?.error ?? 'No se pudieron guardar las etiquetas');
      return;
    }
    setCard(body.card);
    onChanged();
  };

  // Precarga los formularios para que "Cotizar"/"Vender" abra al instante
  useEffect(() => {
    if (compact) return;
    router.prefetch('/quotations/new');
    router.prefetch('/sales/new');
  }, [compact, router]);

  // Cotizar o vender sin perder el chat: se prepara el cliente, el chat queda flotando y se abre el formulario
  const startDeal = async (kind: DealKind) => {
    if (!card || starting) return;
    setStarting(kind);
    try {
      const res = await fetch(`/api/inbox/conversations/${id}/client`, { method: 'POST' });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? 'No se pudo preparar el cliente');
      if (body.created) {
        // Al cotizar aun no es cliente: en Clientes sale como "Cotizando" hasta que compre
        if (kind === 'quote') toast.success(`Datos de ${card.contactName} listos para cotizar`, { description: 'En Clientes aparece como «Cotizando» hasta que le vendas.' });
        else toast.success(`${card.contactName} quedó registrado como cliente`);
      }
      window.dispatchEvent(new CustomEvent(CLIENT_LINKED_EVENT, { detail: id }));
      dockConversation({ id, name: card.contactName, channel: card.channel });
      const sp = new URLSearchParams({ client: body.clientId, conversation: id });
      if (body.leadId) sp.set('lead', body.leadId);
      router.push(`/${kind === 'quote' ? 'quotations' : 'sales'}/new?${sp}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setStarting(null);
    }
  };

  // El modo nota lo restaura el borrador del chat
  useEffect(() => {
    setMentionable(null);
  }, [id]);
  useEffect(() => {
    if (!noteMode || mentionable) return;
    fetch(`/api/inbox/conversations/${id}/notes`)
      .then((r) => (r.ok ? r.json() : { users: [] }))
      .then((d: { users: { id: string; name: string }[] }) => setMentionable(d.users))
      .catch(() => setMentionable([]));
  }, [noteMode, mentionable, id]);

  const mentionMatches = mention && mentionable ? mentionable.filter((u) => u.name.toLowerCase().includes(mention.query.toLowerCase())).slice(0, 6) : [];

  /** Detecta "@texto" justo antes del cursor (solo en notas). */
  const trackMention = (value: string, caret: number) => {
    if (!noteMode) return setMention(null);
    const m = /(^|\s)@([\p{L}\w.]{0,20})$/u.exec(value.slice(0, caret));
    setMention(m ? { query: m[2], index: 0 } : null);
  };

  const pickMention = (u: { id: string; name: string }) => {
    const el = input.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@([\p{L}\w.]{0,20})$/u, `@${u.name} `);
    const next = before + text.slice(caret);
    setText(next);
    setMention(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  };

  const saveNote = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      // Mencionados: los nombres que siguen en el texto
      const mentions = (mentionable ?? []).filter((u) => body.includes(`@${u.name}`)).map((u) => u.id);
      const res = await fetch(`/api/inbox/conversations/${id}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: body, mentions }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? 'No se pudo guardar la nota');
      stick.current = true;
      setMessages((m) => (m.some((x) => x.id === data.message.id) ? m : [...m, data.message]));
      if (mentions.length) toast.success(mentions.length === 1 ? 'Nota guardada: le avisamos' : `Nota guardada: les avisamos a ${mentions.length}`);
      setText('');
      input.current?.focus();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  // "Escribiendo…": aviso a los compañeros y al cliente (a este no en notas internas). Cada 3 s como mucho.
  const lastTyping = useRef(0);
  const pingTyping = (value: string) => {
    if (!value.trim() || Date.now() - lastTyping.current < 3000) return;
    lastTyping.current = Date.now();
    void fetch(`/api/inbox/conversations/${id}/typing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customer: !noteMode }),
    }).catch(() => undefined);
  };
  const teammateTyping = useInboxTyping(id, me);

  // Sin señal al enviar: el mensaje queda en la caja y se envia solo al volver la conexion
  const [queued, setQueued] = useState(false);
  const sendRef = useRef<(() => Promise<void>) | undefined>(undefined);
  useEffect(() => setQueued(false), [id]);
  useEffect(() => {
    if (!queued) return;
    return onConnectionBack(() => {
      setQueued(false);
      void sendRef.current?.();
    });
  }, [queued]);

  // Llave del mensaje en curso: si se reintenta (sin señal), el servidor no lo manda dos veces.
  // Cambia si cambias el texto o el archivo (ya es otro mensaje).
  const sendKey = useRef<string | null>(null);
  useEffect(() => {
    sendKey.current = null;
  }, [text, file, id]);

  const send = async (pricesConfirmed?: unknown) => {
    if (noteMode) return saveNote();
    if (sending || (!text.trim() && !file)) return;
    // Pilo puso precios o montos: el agente los confirma antes de que le lleguen al cliente
    if (piloPrices.length > 0 && pricesOk !== true && pricesConfirmed !== true) {
      setPricesOk('asking');
      return;
    }
    setQueued(false);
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
        headers: { 'Content-Type': 'application/json', [IDEMPOTENCY_HEADER]: (sendKey.current ??= newIdempotencyKey()) },
        body: JSON.stringify({ text: text.trim() || undefined, file: filePayload, replyToId: replyTo?.id }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? 'No se pudo enviar');
      stick.current = true;
      // replayed: ya se habia enviado antes de perder la señal; solo se refresca
      if (body.message) setMessages((m) => (m.some((x) => x.id === body.message.id) ? m : [...m, body.message]));
      else void load();
      sendKey.current = null;
      if (body.message?.status === 'FAILED') toast.error(body.message.error ?? 'Meta no aceptó el mensaje');
      setText('');
      setFile(null);
      setReplyTo(null);
      onChanged();
      input.current?.focus();
    } catch (e) {
      // fetch sin red lanza TypeError: se reintenta solo al reconectar
      if (e instanceof TypeError || !navigator.onLine) {
        setQueued(true);
        toast('Sin conexión', { description: 'Tu mensaje se enviará solo cuando vuelva el internet.' });
      } else toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };
  sendRef.current = send;

  // Responder: queda arriba de la caja y se enfoca para escribir de una vez
  const startReply = (m: InboxMessageDTO) => {
    setNoteMode(false);
    setReplyTo(m);
    requestAnimationFrame(() => input.current?.focus());
  };

  // Reaccionar: se ve al instante; el mismo emoji otra vez la quita
  const react = async (m: InboxMessageDTO, emoji: string) => {
    const next = m.reactionOut === emoji ? null : emoji;
    const prev = m.reactionOut;
    setMessages((ms) => ms.map((x) => (x.id === m.id ? { ...x, reactionOut: next } : x)));
    const res = await fetch(`/api/inbox/conversations/${id}/react`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId: m.id, emoji: next }),
    }).catch(() => null);
    if (!res?.ok) {
      setMessages((ms) => ms.map((x) => (x.id === m.id ? { ...x, reactionOut: prev } : x)));
      toast.error((await res?.json().catch(() => null))?.error ?? 'No se pudo enviar la reacción');
    }
  };

  // Ir al mensaje citado y resaltarlo un momento
  const highlight = (el: HTMLElement, smooth: boolean) => {
    el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
    el.animate([{ backgroundColor: 'rgba(16,185,129,0.25)' }, { backgroundColor: 'rgba(16,185,129,0)' }], { duration: 1600, easing: 'ease-out' });
  };
  const jumpTo = async (messageId: string) => {
    const el = document.getElementById(`msg-${messageId}`);
    stick.current = false;
    if (el) return highlight(el, true);
    // No esta cargado: se traen los mensajes alrededor de ese
    const res = await fetch(`/api/inbox/conversations/${id}?around=${encodeURIComponent(messageId)}`, { cache: 'no-store' });
    const body = await res.json().catch(() => null);
    if (!res.ok) return void toast.error(body?.error ?? 'No se pudo abrir ese mensaje');
    (body.messages as InboxMessageDTO[]).forEach((m) => seen.current.add(m.id));
    pendingJump.current = messageId;
    setMessages(body.messages);
    setHasMore(body.hasMore);
    setDetached(!!body.hasNewer);
  };
  // Al llegar los mensajes de alrededor, se centra y resalta el buscado
  useLayoutEffect(() => {
    const target = pendingJump.current;
    if (!target) return;
    const el = document.getElementById(`msg-${target}`);
    if (!el) return;
    pendingJump.current = null;
    highlight(el, false);
  }, [messages]);

  // Abrir el chat directo en un mensaje (resultado de busqueda)
  const focusDone = useRef<number | null>(null);
  useEffect(() => {
    if (!card || !focusMessage || focusDone.current === focusMessage.nonce) return;
    focusDone.current = focusMessage.nonce;
    jumpTo(focusMessage.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card?.id, focusMessage?.nonce]);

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
        <div className={cn('flex items-center gap-3 border-b bg-background/80 backdrop-blur', compact ? 'px-3 py-2' : 'px-4 py-3')}>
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
              <span className="shrink-0">{card.assignedUserId ? (card.assignedUserId === me ? 'Lo atiendes tú' : `Atiende ${card.assignedName}`) : 'Sin asignar'}</span>
            </p>
          </div>
          {pilo?.included && (
            <button
              type="button"
              onClick={() => setSummaryOpen(true)}
              title="Resumen de Pilo: qué busca, qué falta para cotizar y lo que ha pasado"
              aria-label="Ver resumen de Pilo"
              className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 pl-1 pr-1 text-xs font-semibold text-sky-800 transition hover:-translate-y-px hover:bg-sky-100 hover:shadow-sm active:translate-y-0 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200 sm:pr-2.5"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white">
                <PlaneMascot size={20} />
              </span>
              <span className={cn('hidden', !compact && 'sm:inline')}>Resumen</span>
            </button>
          )}
          <StageMenu stage={card.stage} onPick={(s) => patch({ stage: s }, `Movido a ${LEAD_STAGES[s].label}`)} />
          {!compact && (
            <Button
              size="sm"
              disabled={!!starting}
              onClick={() => startDeal('sale')}
              className="hidden h-8 bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-sm hover:from-emerald-600 hover:to-teal-600 sm:inline-flex"
            >
              {starting === 'sale' ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <ShoppingCart className="mr-1.5 h-3.5 w-3.5" />} Vender
            </Button>
          )}
          {!compact && (
            <Button
              size="icon"
              variant="ghost"
              className="hidden h-8 w-8 shrink-0 text-muted-foreground lg:inline-flex"
              onClick={() => {
                dockConversation({ id, name: card.contactName, channel: card.channel });
                toast.success('Chat flotante listo: te acompaña en cualquier página de NIIX');
              }}
              title="Ventana flotante: el chat te acompaña mientras cotizas o vendes"
            >
              <PictureInPicture2 className="h-4 w-4" />
            </Button>
          )}
          {/* En celular y en el chat flotante viven en la Ficha (no caben aqui) */}
          {!compact && <TagMenu value={card.tags} onChange={setTags} canManage={canAssign} className="hidden sm:inline-flex" />}
          {!compact && <SnoozeMenu snoozedUntil={card.snoozedUntil} onSnooze={snooze} className="hidden sm:inline-flex" />}
          <Button
            size="icon"
            variant="ghost"
            className={cn('h-8 w-8 shrink-0 text-muted-foreground', details && !compact && 'xl:hidden')}
            onClick={() => setFicha(true)}
            title="Ficha del contacto"
            aria-label="Ver ficha del contacto"
          >
            <IdCard className="h-4 w-4" />
          </Button>
          {details && (
            <Button size="icon" variant="ghost" className="hidden h-8 w-8 shrink-0 text-muted-foreground xl:inline-flex" onClick={toggleInfo} title={showInfo ? 'Ocultar ficha del contacto' : 'Ver ficha del contacto'} aria-pressed={showInfo}>
              {showInfo ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
            </Button>
          )}
          {onClose && (
            <Button size="icon" variant="ghost" className="-mr-2 h-8 w-8 shrink-0 text-muted-foreground" onClick={onClose} aria-label="Cerrar chat" title="Cerrar">
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>

        {card.snoozedUntil && new Date(card.snoozedUntil).getTime() > Date.now() && (
          <div className="flex items-center gap-2 border-b bg-violet-50 px-4 py-1.5 text-xs text-violet-800 dark:bg-violet-500/10 dark:text-violet-200">
            <span className="min-w-0 flex-1 truncate">⏰ Te lo recuerdo {untilLabel(card.snoozedUntil)}</span>
            <button type="button" onClick={() => snooze(null)} className="shrink-0 font-semibold hover:underline">
              Quitar
            </button>
          </div>
        )}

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
                  className={grouped ? 'mt-[3px]' : 'mt-3'}
                >
                  {day && (
                    <div className="my-4 flex justify-center">
                      <span className="rounded-full bg-background/90 px-3 py-1 text-[11px] font-medium capitalize text-muted-foreground shadow-sm ring-1 ring-border/60">{dayLabel(new Date(m.createdAt))}</span>
                    </div>
                  )}
                  <Bubble
                    m={m}
                    showName={!grouped || prev?.senderName !== m.senderName || prev?.sender !== m.sender}
                    contactName={card.contactName}
                    onReply={canWrite ? startReply : undefined}
                    onReact={canWrite && card.channel === 'WHATSAPP' ? react : undefined}
                    onJump={jumpTo}
                  />
                </motion.div>
              );
            })}
          </AnimatePresence>
          {messages.length === 0 && <p className="py-16 text-center text-xs text-muted-foreground">Sin mensajes todavía</p>}
          {detached && (
            <div className="sticky bottom-1 z-10 mt-3 flex justify-center">
              <Button size="sm" onClick={backToLatest} className="h-8 gap-1.5 rounded-full shadow-md">
                <ChevronDown className="h-4 w-4" /> {newWhileAway ? 'Hay mensajes nuevos · ir al final' : 'Ir a lo más reciente'}
              </Button>
            </div>
          )}
        </div>

        {/* Responder */}
        <div className="border-t bg-background p-3">
          {!noteMode && !(card.connectionActive && open) && (
            <div className="mb-2 flex justify-end">
              <button type="button" onClick={() => setNoteMode(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-amber-700 transition hover:bg-amber-500/10 dark:text-amber-300">
                <StickyNote className="h-3.5 w-3.5" /> Escribir nota interna
              </button>
            </div>
          )}
          {noteMode ? null : !card.connectionActive ? (
            <Notice tone="muted">Este canal está desconectado: el historial se conserva, pero para responder hay que volver a conectarlo en Conexiones.</Notice>
          ) : !open ? (
            <Notice tone="amber">
              Pasaron más de 24 h desde el último mensaje del cliente. Por reglas de Meta podrás escribirle en cuanto él vuelva a escribir (o con un aviso automático aprobado).
            </Notice>
          ) : null}
          {(noteMode || (card.connectionActive && open)) && (
            <div
              className={cn(
                'relative rounded-2xl border shadow-sm transition-[box-shadow,border-color,background-color] focus-within:shadow-md',
                noteMode ? 'border-amber-300 bg-amber-50 focus-within:border-amber-400 dark:border-amber-500/40 dark:bg-amber-500/10' : 'bg-card focus-within:border-primary/30'
              )}
            >
              {/* @menciones */}
              {noteMode && mention && mentionMatches.length > 0 && (
                <div className="absolute bottom-full left-3 z-20 mb-1 w-56 overflow-hidden rounded-xl border bg-popover p-1 shadow-lg">
                  <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Mencionar</p>
                  {mentionMatches.map((u, i) => (
                    <button
                      key={u.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        pickMention(u);
                      }}
                      className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm', i === mention.index ? 'bg-amber-100 dark:bg-amber-500/20' : 'hover:bg-muted')}
                    >
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-500/20 text-[10px] font-bold text-amber-800 dark:text-amber-200">{u.name.slice(0, 2).toUpperCase()}</span>
                      <span className="truncate">{u.name}</span>
                    </button>
                  ))}
                </div>
              )}
              {noteMode ? (
                <div className="flex items-center gap-1.5 border-b border-amber-200 px-3 py-2 text-xs font-semibold text-amber-800 dark:border-amber-500/30 dark:text-amber-200">
                  <Lock className="h-3.5 w-3.5" /> Nota interna
                  <span className="font-normal text-amber-700/80 dark:text-amber-300/80">· solo la ve tu equipo · escribe @ para avisarle a alguien</span>
                </div>
              ) : (
              /* Respuestas rapidas */
              <div className="flex items-center gap-1.5 overflow-x-auto border-b px-3 py-2 [scrollbar-width:none]">
                {pilo?.included && (
                  <>
                    <button
                      type="button"
                      onClick={askPilo}
                      disabled={!canWrite || (!piloBusy && (!pilo.enabled || piloLimitHit))}
                      title={piloBusy ? 'Cancelar' : piloTitle}
                      aria-label={piloBusy ? 'Cancelar sugerencia de Pilo' : piloTitle}
                      className="relative flex h-7 shrink-0 items-center gap-1 overflow-hidden rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 pl-1 pr-2.5 text-xs font-semibold text-white shadow-sm shadow-sky-500/30 transition hover:-translate-y-px hover:shadow-md hover:shadow-sky-500/40 active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
                    >
                      {piloBusy && <span aria-hidden className="absolute inset-0 animate-pulse bg-white/20" />}
                      <span className="relative flex h-6 w-6 items-center justify-center rounded-md bg-white/90">
                        <PlaneMascot size={20} mood={piloBusy ? 'happy' : 'idle'} />
                      </span>
                      <span className="relative">{piloBusy ? 'Pensando…' : text.trim() ? 'Mejorar' : 'Pilo'}</span>
                      {!piloBusy && <Sparkles className="relative h-3 w-3 opacity-90" />}
                    </button>
                    <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-border" />
                  </>
                )}
                <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-violet-600 dark:text-violet-300">
                  <Zap className="h-3.5 w-3.5 fill-current" /> Rápidas
                </span>
                {quick.list.map((q) => (
                  <span key={q.id} className="shrink-0">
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
                  </span>
                ))}
                {quick.loaded && quick.list.length === 0 && <span className="shrink-0 text-[11px] text-muted-foreground">Sin respuestas guardadas</span>}
                <button
                  type="button"
                  onClick={() => setManage({ text: quick.canEdit ? text : undefined })}
                  title={quick.canEdit ? (text.trim() ? 'Guardar lo que escribiste como respuesta rápida' : 'Administrar respuestas rápidas') : 'Ver respuestas rápidas'}
                  className="ml-auto flex h-6 shrink-0 items-center gap-1 rounded-lg border border-dashed px-1.5 text-[11px] font-medium text-muted-foreground transition hover:border-violet-300 hover:bg-violet-50 hover:text-violet-600 dark:hover:bg-violet-500/10"
                >
                  {quick.canEdit && text.trim() ? <Plus className="h-3.5 w-3.5" /> : <Settings2 className="h-3.5 w-3.5" />}
                  {quick.canEdit && text.trim() ? 'Guardar' : 'Editar'}
                </button>
              </div>
              )}
              {teammateTyping && (
                <div className="flex items-center gap-1.5 border-b bg-emerald-50/70 px-3 py-1 text-xs font-medium text-emerald-800 animate-in fade-in dark:bg-emerald-500/10 dark:text-emerald-200">
                  <TypingDots />
                  {teammateTyping.split(' ')[0]} está respondiendo este chat…
                </div>
              )}
              {!noteMode && (piloBusy || piloPrev !== null) && (
                <div className="flex items-center gap-2 border-b bg-sky-50/80 px-3 py-1.5 text-xs text-sky-900 animate-in fade-in dark:bg-sky-500/10 dark:text-sky-100">
                  {piloBusy ? (
                    <>
                      <TypingDots />
                      <span className="min-w-0 flex-1">Pilo está leyendo el chat y tu catálogo…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      <span className="min-w-0 flex-1">
                        Sugerencia de Pilo · revísala antes de enviar
                        {pilo?.limit != null && pilo.limit - pilo.used <= Math.max(5, pilo.limit * 0.2) && (
                          <span className="font-semibold text-amber-700 dark:text-amber-300"> · {pilo.used >= pilo.limit ? 'ya no quedan usos este mes' : `quedan ${pilo.limit - pilo.used} este mes`}</span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          cancelAnimationFrame(revealRaf.current);
                          setText(piloPrev ?? '');
                          setPiloPrev(null);
                          input.current?.focus();
                        }}
                        className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
                      >
                        <Undo2 className="h-3 w-3" /> Deshacer
                      </button>
                      <Link href="/settings#pilo" title="Tono, políticas y preguntas frecuentes que usa Pilo" className="hidden font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300 sm:inline">
                        Ajustar a Pilo
                      </Link>
                    </>
                  )}
                </div>
              )}
              {/* Precios de Pilo: el agente confirma que estan bien antes de que salgan al cliente */}
              {!noteMode && piloPrices.length > 0 && pricesOk !== true && (
                <div
                  className={cn(
                    'flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b px-3 py-2 text-xs animate-in fade-in',
                    pricesOk === 'asking'
                      ? 'bg-amber-100 text-amber-950 dark:bg-amber-500/20 dark:text-amber-50'
                      : 'bg-amber-50/80 text-amber-900 dark:bg-amber-500/10 dark:text-amber-100'
                  )}
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span className="min-w-0 flex-1">
                    {pricesOk === 'asking' ? '¿Confirmas estos precios antes de enviarlos?' : 'Pilo incluyó precios: confírmalos con tu catálogo antes de enviar'}{' '}
                    {piloPrices.map((p) => (
                      <b key={p} className="mr-1 inline-block rounded bg-white/70 px-1 tabular-nums dark:bg-black/20">
                        {p}
                      </b>
                    ))}
                  </span>
                  {pricesOk === 'asking' && (
                    <span className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPricesOk(false);
                          input.current?.focus();
                        }}
                        className="rounded-md px-2 py-1 font-medium hover:bg-amber-200/60 dark:hover:bg-amber-500/20"
                      >
                        Corregir
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPricesOk(true);
                          void send(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-semibold text-white shadow-sm hover:bg-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" /> Sí, están bien · Enviar
                      </button>
                    </span>
                  )}
                </div>
              )}
              {queued && !noteMode && (
                <div className="flex items-center gap-2 border-b bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">
                  <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-500" />
                  <span className="min-w-0 flex-1">Sin conexión · se enviará solo al volver el internet</span>
                  <button type="button" onClick={() => setQueued(false)} className="font-medium underline-offset-2 hover:underline">
                    No enviar
                  </button>
                </div>
              )}
              {!noteMode && <ScheduledStrip conversationId={id} items={scheduled.items} setItems={scheduled.setItems} me={me} canManageAll={canAssign} />}
              {replyTo && !noteMode && (
                <div className="mx-3 mt-2 flex items-start gap-2 rounded-lg border-l-4 border-emerald-500 bg-muted/60 px-2 py-1.5 text-xs">
                  <CornerUpLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                      Respondiendo a {replyTo.direction === 'OUT' ? (replyTo.senderName ?? 'tu mensaje') : card.contactName}
                    </p>
                    <p className="truncate text-muted-foreground">{previewOf(replyTo.type, replyTo.body, replyTo.file?.name)}</p>
                  </div>
                  <button type="button" onClick={() => setReplyTo(null)} aria-label="No responder a ese mensaje" className="text-muted-foreground hover:text-foreground">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              {file && !noteMode && (
                <div className="mx-3 mt-2 flex items-center gap-2 rounded-lg bg-muted/60 px-2 py-1.5 text-xs">
                  <Paperclip className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <button type="button" onClick={() => setFile(null)} aria-label="Quitar archivo" className="text-muted-foreground hover:text-foreground">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <textarea
                ref={input}
                value={text}
                onChange={(e) => {
                  cancelAnimationFrame(revealRaf.current);
                  setText(e.target.value);
                  pingTyping(e.target.value);
                  trackMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
                }}
                onKeyDown={(e) => {
                  // Lista de menciones abierta: flechas, Enter/Tab para elegir, Esc para cerrar
                  if (mention && mentionMatches.length > 0) {
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      const d = e.key === 'ArrowDown' ? 1 : -1;
                      setMention({ ...mention, index: (mention.index + d + mentionMatches.length) % mentionMatches.length });
                      return;
                    }
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault();
                      pickMention(mentionMatches[mention.index] ?? mentionMatches[0]);
                      return;
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setMention(null);
                      return;
                    }
                  }
                  if (e.key === 'Escape' && replyTo) {
                    e.preventDefault();
                    setReplyTo(null);
                    return;
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                rows={1}
                maxLength={4000}
                placeholder={noteMode ? 'Nota para tu equipo (el cliente no la ve)…' : file ? 'Agrega un texto (opcional)' : 'Escribe un mensaje…'}
                className="block max-h-40 min-h-[44px] w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-base leading-relaxed outline-none sm:text-sm placeholder:text-muted-foreground"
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
                {!noteMode && (
                  <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground" onClick={() => fileInput.current?.click()} aria-label="Adjuntar archivo" disabled={!canWrite}>
                    <Paperclip className="h-4 w-4" />
                  </Button>
                )}
                {!noteMode && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-muted-foreground hover:text-violet-600"
                    onClick={() => setPkgOpen(true)}
                    onPointerEnter={() => prefetchPackages(id)}
                    aria-label="Mandar un paquete"
                    title="Mandar un paquete: foto, precio y lo que incluye"
                    disabled={!canWrite}
                  >
                    <Package className="h-4 w-4" />
                  </Button>
                )}
                {/* Cambiar entre responder al cliente y nota interna */}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setNoteMode((v) => !v);
                    setMention(null);
                    input.current?.focus();
                  }}
                  aria-pressed={noteMode}
                  title={noteMode ? 'Volver a responder al cliente' : 'Nota interna: solo la ve tu equipo'}
                  className={cn('h-8 gap-1 px-2 text-xs', noteMode ? 'bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:text-amber-200' : 'text-muted-foreground')}
                >
                  <StickyNote className="h-4 w-4" />
                  {noteMode ? 'Responder al cliente' : 'Nota'}
                </Button>
                {!noteMode && (
                  <ScheduleButton
                    conversationId={id}
                    text={text}
                    lastInboundAt={card.lastInboundAt}
                    disabled={!canWrite || sending}
                    blockedReason={
                      file
                        ? 'Por ahora solo se programa texto (quita el archivo).'
                        : piloPrices.length > 0 && pricesOk !== true
                          ? 'Primero confirma los precios que puso Pilo.'
                          : null
                    }
                    onScheduled={(items) => {
                      scheduled.setItems(items);
                      setText('');
                      setReplyTo(null);
                      input.current?.focus();
                    }}
                  />
                )}
                {!noteMode && hours <= 3 && (
                  <span className="ml-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-600">
                    <Hourglass className="h-3 w-3" /> Quedan {hours} h para responder
                  </span>
                )}
                <Button
                  type="button"
                  onClick={send}
                  disabled={sending || (!text.trim() && (noteMode || !file))}
                  className={cn(
                    'ml-auto h-9 gap-1.5 rounded-xl px-4 text-white shadow-sm transition hover:-translate-y-px hover:shadow active:translate-y-0',
                    noteMode || (piloPrices.length > 0 && pricesOk !== true)
                      ? 'bg-amber-500 hover:bg-amber-600'
                      : 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600'
                  )}
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : noteMode ? <Lock className="h-4 w-4" /> : <Send className="h-4 w-4" />}{' '}
                  {noteMode ? 'Guardar nota' : piloPrices.length > 0 && pricesOk !== true ? 'Revisar precios' : 'Enviar'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      <PackagePicker
        conversationId={id}
        open={pkgOpen}
        onOpenChange={setPkgOpen}
        onSent={(msgs) => {
          stick.current = true;
          setMessages((m) => [...m, ...msgs.filter((x) => !m.some((y) => y.id === x.id))]);
          onChanged();
        }}
      />
      <QuickRepliesManager open={!!manage} onOpenChange={(v) => !v && setManage(null)} initialText={manage?.text} />
      {pilo?.included && (
        <PiloSummaryDialog
          conversationId={id}
          open={summaryOpen}
          onOpenChange={setSummaryOpen}
          onUseMessage={
            canWrite
              ? (msg) => {
                  // Igual que una sugerencia: se puede deshacer y, si trae precios, se confirman antes de enviar
                  setNoteMode(false);
                  setPiloPrev(text);
                  revealText(msg);
                }
              : undefined
          }
          onQuote={compact ? undefined : () => startDeal('quote')}
        />
      )}

      {/* ── Ficha del cliente ── */}
      {details && showInfo && !compact && <DetailsAside card={card} me={me} canAssign={canAssign} team={team} patch={patch} onStart={startDeal} starting={starting} onTags={setTags} onSnooze={snooze} />}

      {/* Ficha en hoja: celular, tablet y chat flotante */}
      <ResponsiveDialog open={ficha} onOpenChange={setFicha}>
        <ResponsiveDialogContent className="max-h-[85vh] max-w-md overflow-y-auto p-0">
          <ResponsiveDialogTitle className="sr-only">Ficha de {card.contactName}</ResponsiveDialogTitle>
          <DetailsAside
            sheet
            onTags={setTags}
            onSnooze={snooze}
            card={card}
            me={me}
            canAssign={canAssign}
            team={team}
            patch={patch}
            onStart={(k) => {
              setFicha(false);
              startDeal(k);
            }}
            starting={starting}
          />
        </ResponsiveDialogContent>
      </ResponsiveDialog>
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

/** El dueño del WhatsApp comparte este chat con compañeros: lo ven aunque sus chats sean privados. */
function ShareChat({ card, me, team, patch }: { card: InboxCardDTO; me: string; team: { id: string; name: string }[]; patch: (data: Record<string, unknown>, ok?: string) => unknown }) {
  const [open, setOpen] = useState(false);
  const others = team.filter((u) => u.id !== me);
  const shared = others.filter((u) => card.sharedWith.includes(u.id));
  const toggle = (uid: string) => {
    const next = card.sharedWith.includes(uid) ? card.sharedWith.filter((x) => x !== uid) : [...card.sharedWith, uid];
    const name = others.find((u) => u.id === uid)?.name ?? '';
    patch({ sharedWith: next }, card.sharedWith.includes(uid) ? `Ya no lo ve ${name}` : `Compartido con ${name}`);
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Compartido con</p>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-primary hover:bg-primary/10">
              <Share2 className="h-3.5 w-3.5" /> Compartir
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-56 p-1">
            <p className="px-2 py-1.5 text-[11px] text-muted-foreground">Ven este chat aunque tus chats sean privados</p>
            <div className="max-h-60 overflow-y-auto">
              {others.map((u) => {
                const on = card.sharedWith.includes(u.id);
                return (
                  <button key={u.id} type="button" onClick={() => toggle(u.id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent">
                    <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border', on && 'border-primary bg-primary text-primary-foreground')}>{on && <Check className="h-3 w-3" />}</span>
                    <span className="truncate">{u.name}</span>
                  </button>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
      </div>
      {shared.length ? (
        <div className="flex flex-wrap gap-1">
          {shared.map((u) => (
            <span key={u.id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
              {u.name}
              <button type="button" onClick={() => toggle(u.id)} aria-label={`Dejar de compartir con ${u.name}`} className="text-muted-foreground hover:text-foreground">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Solo con quien tú decidas</p>
      )}
    </div>
  );
}

function DetailsAside({
  card,
  me,
  canAssign,
  team,
  patch,
  onStart,
  starting,
  sheet = false,
  onTags,
  onSnooze,
}: {
  sheet?: boolean;
  onTags: (ids: string[]) => void;
  onSnooze: (until: Date | null) => void;
  card: InboxCardDTO;
  me: string;
  canAssign: boolean;
  team: { id: string; name: string }[];
  patch: (data: Record<string, unknown>, ok?: string) => void;
  onStart: (kind: DealKind) => void;
  starting: DealKind | null;
}) {
  const hours = windowHoursLeft(card.lastInboundAt);
  const pct = card.lastInboundAt ? Math.max(0, Math.min(100, ((SERVICE_WINDOW_MS - (Date.now() - new Date(card.lastInboundAt).getTime())) / SERVICE_WINDOW_MS) * 100)) : 0;
  return (
    <aside className={sheet ? 'flex flex-col gap-4 pt-2 sm:p-5' : 'hidden w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l bg-muted/20 p-4 xl:flex'}>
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

      {/* Etiquetas y recordatorio */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Etiquetas</p>
          <TagMenu value={card.tags} onChange={onTags} canManage={canAssign} className="-my-1 h-7 w-7" />
        </div>
        {card.tags.length ? <TagChips ids={card.tags} max={20} className="flex-wrap" /> : <p className="text-xs text-muted-foreground">Sin etiquetas</p>}
        <div className="flex items-center gap-2 rounded-xl border bg-card px-3 py-1.5 text-xs">
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            {card.snoozedUntil && new Date(card.snoozedUntil).getTime() > Date.now() ? `⏰ Te lo recuerdo ${untilLabel(card.snoozedUntil)}` : 'Recordármelo después'}
          </span>
          <SnoozeMenu snoozedUntil={card.snoozedUntil} onSnooze={onSnooze} className="-my-1 h-7 w-7" />
        </div>
      </div>

      {/* Ficha del cliente: viajes, saldo, proximo pago y cotizaciones */}
      <ClientCard conversationId={card.id} />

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
        {/* Reasigna quien supervisa o el dueño de este WhatsApp */}
        {(canAssign || card.ownerUserId === me) && team.length > 0 ? (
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

      {/* Compartir: solo el dueño de este WhatsApp (aunque sus chats sean privados, este lo ven ellos) */}
      {card.ownerUserId === me && team.length > 1 && <ShareChat card={card} me={me} team={team} patch={patch} />}
      {card.ownerUserId && card.ownerUserId !== me && card.sharedWith.includes(me) && (
        <p className="flex items-center gap-1.5 rounded-lg bg-sky-500/10 px-2.5 py-1.5 text-xs text-sky-700 dark:text-sky-300">
          <Share2 className="h-3.5 w-3.5" /> {team.find((u) => u.id === card.ownerUserId)?.name ?? 'Su dueño'} te compartió este chat
        </p>
      )}

      {/* Acciones */}
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Acciones</p>
        <div className="grid gap-1.5">
          <Button variant="outline" size="sm" className="justify-start bg-card" disabled={!!starting} onClick={() => onStart('quote')}>
            {starting === 'quote' ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <FileText className="mr-2 h-3.5 w-3.5 text-violet-500" />} Crear cotización
          </Button>
          <Button size="sm" className="justify-start bg-gradient-to-r from-emerald-500 to-teal-500 text-white hover:from-emerald-600 hover:to-teal-600" disabled={!!starting} onClick={() => onStart('sale')}>
            {starting === 'sale' ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <ShoppingCart className="mr-2 h-3.5 w-3.5" />} Registrar venta
          </Button>
          {card.leadId && (
            <Button asChild variant="ghost" size="sm" className="justify-start">
              <Link href={`/leads?id=${card.leadId}`}>
                <ExternalLink className="mr-2 h-3.5 w-3.5" /> Ver prospecto
              </Link>
            </Button>
          )}
        </div>
        <p className="text-[11px] leading-snug text-muted-foreground">El chat queda en una ventana flotante mientras llenas el formulario.</p>
      </div>
    </aside>
  );
}

function Ticks({ status }: { status: string }) {
  if (status === 'PENDING') return <Clock className="h-3 w-3" />;
  if (status === 'FAILED') return <AlertCircle className="h-3 w-3 text-red-500" />;
  if (status === 'SENT') return <Check className="h-3 w-3" />;
  return <CheckCheck className={cn('h-3 w-3', status === 'READ' && 'text-sky-500')} />;
}

/** Resalta las @menciones (hasta dos palabras: "@Brayan Cigarroa"). */
function withMentions(text: string) {
  return text.split(/(@[\p{L}][\p{L}\w.]*(?: [\p{Lu}][\p{L}\w.]*)?)/u).map((part, i) =>
    part.startsWith('@') ? (
      <b key={i} className="rounded bg-amber-200/70 px-0.5 font-semibold text-amber-900 dark:bg-amber-500/30 dark:text-amber-100">
        {part}
      </b>
    ) : (
      part
    )
  );
}

/** Nota interna del equipo: amarilla, al centro, nunca se envio al cliente. */
function NoteBubble({ m }: { m: InboxMessageDTO }) {
  return (
    <div className="flex justify-center">
      <div className="w-full max-w-[85%] rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] leading-snug shadow-[0_1px_0.5px_rgba(0,0,0,0.06)] dark:border-amber-500/30 dark:bg-amber-500/10">
        <p className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
          <Lock className="h-3 w-3" /> Nota interna{m.senderName ? ` · ${m.senderName}` : ''}
          <span className="ml-auto font-normal tabular-nums text-amber-700/70 dark:text-amber-300/70">{format(new Date(m.createdAt), 'HH:mm')}</span>
        </p>
        <p className="whitespace-pre-wrap break-words text-amber-950 dark:text-amber-50">{withMentions(m.body ?? '')}</p>
      </div>
    </div>
  );
}

interface BubbleProps {
  m: InboxMessageDTO;
  showName?: boolean;
  contactName: string;
  onReply?: (m: InboxMessageDTO) => void;
  onReact?: (m: InboxMessageDTO, emoji: string) => void;
  onJump: (id: string) => void;
}

function Bubble(props: BubbleProps) {
  if (props.m.direction === 'NOTE') return <NoteBubble m={props.m} />;
  return <MessageBubble {...props} />;
}

/** Cita dentro de la burbuja: toca para ir al mensaje original. */
function QuoteBlock({ q, contactName, onJump }: { q: NonNullable<InboxMessageDTO['replyTo']>; contactName: string; onJump: (id: string) => void }) {
  const mine = q.direction === 'OUT';
  return (
    <button
      type="button"
      onClick={() => onJump(q.id)}
      className={cn(
        '-mx-1 mb-1 block w-[calc(100%+0.5rem)] rounded-lg border-l-4 bg-black/[0.05] px-2 py-1 text-left text-xs transition hover:bg-black/[0.08] dark:bg-white/5 dark:hover:bg-white/10',
        mine ? 'border-emerald-500' : 'border-sky-500'
      )}
    >
      <p className={cn('font-semibold', mine ? 'text-emerald-700 dark:text-emerald-300' : 'text-sky-700 dark:text-sky-300')}>{mine ? (q.senderName ?? 'Tú') : contactName}</p>
      <p className="line-clamp-2 text-muted-foreground">{previewOf(q.type, q.body, q.fileName)}</p>
    </button>
  );
}

function MessageBubble({ m, showName = true, contactName, onReply, onReact, onJump }: BubbleProps) {
  // Celular: mantener presionado muestra responder/reaccionar (sin hover)
  const [touchMenu, setTouchMenu] = useState(false);
  // Foto en grande dentro del sistema (como el chat interno), sin abrir otra pestaña
  const [zoom, setZoom] = useState(false);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!touchMenu) return;
    const t = setTimeout(() => setTouchMenu(false), 5000);
    return () => clearTimeout(t);
  }, [touchMenu]);
  const actionable = !!(onReply || onReact) && m.status !== 'FAILED' && m.status !== 'PENDING';
  const startPress = () => {
    if (!actionable) return;
    press.current = setTimeout(() => {
      setTouchMenu(true);
      navigator.vibrate?.(10);
    }, 450);
  };
  const cancelPress = () => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };
  const reactions = [m.reactionIn, m.reactionOut].filter((r): r is string => !!r);
  const out = m.direction === 'OUT';
  const auto = m.sender === 'AUTO' || m.sender === 'AI';
  const fileUrl = `/api/inbox/file/${m.id}`;
  // Hora y palomitas en la misma linea del texto (como WhatsApp): las burbujas cortas quedan de una linea
  const meta = (
    <span className={cn('float-right ml-2.5 mt-[5px] inline-flex translate-y-[3px] items-center gap-1 whitespace-nowrap text-[10px] leading-none', auto ? 'text-violet-600 dark:text-violet-300' : 'text-muted-foreground')}>
      {format(new Date(m.createdAt), 'HH:mm')}
      {out && <Ticks status={m.status} />}
    </span>
  );
  return (
    <div
      id={`msg-${m.id}`}
      className={cn('group/msg -mx-2 flex items-center gap-1 rounded-lg px-2', out ? 'flex-row-reverse' : 'flex-row', reactions.length > 0 && 'mb-3')}
    >
      <div
        onTouchStart={startPress}
        onTouchEnd={cancelPress}
        onTouchMove={cancelPress}
        onContextMenu={(e) => {
          // Clic derecho / mantener presionado: menu propio en lugar del del navegador
          if (!actionable || (e.target as HTMLElement).closest('a,img,video,audio')) return;
          e.preventDefault();
          setTouchMenu(true);
        }}
        className={cn(
          'relative max-w-[72%] select-text rounded-xl px-2.5 py-1.5 text-[13.5px] leading-[1.4] shadow-[0_1px_0.5px_rgba(0,0,0,0.12)]',
          out
            ? auto
              ? 'rounded-tr-sm bg-violet-100 dark:bg-violet-500/20'
              : 'rounded-tr-sm bg-[#dcf8e6] dark:bg-emerald-900/50'
            : 'rounded-tl-sm bg-background'
        )}
      >
        {out && showName && (auto || m.senderName) && (
          <p className={cn('mb-0.5 text-[11px] font-semibold leading-tight', auto ? 'text-violet-600 dark:text-violet-300' : 'text-emerald-700 dark:text-emerald-300')}>
            {auto ? (m.type === 'TEMPLATE' ? 'Aviso automático' : 'Automático') : m.senderName}
          </p>
        )}
        {m.replyTo && <QuoteBlock q={m.replyTo} contactName={contactName} onJump={onJump} />}
        {m.file && m.type === 'IMAGE' && (
          <button type="button" onClick={() => setZoom(true)} aria-label="Ver foto en grande" className="-mx-1.5 -mt-0.5 mb-1.5 block w-[calc(100%+0.75rem)] cursor-zoom-in overflow-hidden rounded-xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fileUrl} alt={m.file.name} loading="lazy" className="max-h-72 w-full object-cover transition hover:scale-[1.02]" />
          </button>
        )}
        {zoom && m.file && <ImageViewer src={fileUrl} name={m.file.name} onClose={() => setZoom(false)} />}
        {m.file && m.type === 'STICKER' && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={fileUrl} alt="Sticker" loading="lazy" className="h-28 w-28 object-contain" />
        )}
        {/* Nota de voz estilo WhatsApp: onda real que se pinta conforme suena, adelantar y velocidad */}
        {m.file && m.type === 'AUDIO' && <VoicePlayer src={fileUrl} light={false} voice={/voice|ptt|\.ogg$|\.opus$|\.webm$/i.test(m.file.name)} />}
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
        {m.body ? (
          <p className={cn('whitespace-pre-wrap break-words', m.type === 'UNSUPPORTED' && 'italic text-muted-foreground')}>
            {m.body}
            {meta}
          </p>
        ) : (
          <div className="flow-root">{meta}</div>
        )}
        {m.status === 'FAILED' && m.error && <p className="mt-1 text-[11px] text-red-600">{m.error}</p>}

        {/* Reacciones (cliente y agencia), pegadas a la orilla como en WhatsApp */}
        {reactions.length > 0 && (
          <span
            title={[m.reactionIn && `${contactName}: ${m.reactionIn}`, m.reactionOut && `Tú: ${m.reactionOut}`].filter(Boolean).join(' · ')}
            className={cn('absolute -bottom-3.5 flex items-center gap-0.5 rounded-full border bg-background px-1.5 py-px text-[13px] leading-5 shadow-sm', out ? 'right-2' : 'left-2')}
          >
            {reactions[0] === reactions[1] ? (
              <>
                {reactions[0]}
                <span className="text-[10px] font-semibold tabular-nums text-muted-foreground">2</span>
              </>
            ) : (
              reactions.map((r, i) => <span key={i}>{r}</span>)
            )}
          </span>
        )}
      </div>

      {/* Acciones: aparecen al pasar el mouse (o al mantener presionado en el celular) */}
      {actionable && (
        <div className={cn('flex shrink-0 items-center gap-0.5 transition-opacity', touchMenu ? 'opacity-100' : 'opacity-0 group-hover/msg:opacity-100 focus-within:opacity-100')}>
          {onReact && (
            <Popover>
              <PopoverTrigger asChild>
                <button type="button" aria-label="Reaccionar" title="Reaccionar" className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition hover:bg-background hover:text-foreground hover:shadow-sm">
                  <SmilePlus className="h-4 w-4" />
                </button>
              </PopoverTrigger>
              <PopoverContent side="top" align={out ? 'end' : 'start'} className="flex w-auto gap-0.5 rounded-full p-1">
                {QUICK_REACTIONS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => {
                      onReact(m, e);
                      setTouchMenu(false);
                    }}
                    className={cn('flex h-9 w-9 items-center justify-center rounded-full text-xl transition hover:scale-125 hover:bg-muted', m.reactionOut === e && 'bg-primary/15')}
                    aria-label={`Reaccionar ${e}`}
                  >
                    {e}
                  </button>
                ))}
              </PopoverContent>
            </Popover>
          )}
          {onReply && (
            <button
              type="button"
              onClick={() => {
                onReply(m);
                setTouchMenu(false);
              }}
              aria-label="Responder"
              title="Responder"
              className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition hover:bg-background hover:text-foreground hover:shadow-sm"
            >
              <CornerUpLeft className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
