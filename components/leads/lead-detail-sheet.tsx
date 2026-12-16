'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from '@/lib/toast';
import {
  ArrowRightLeft,
  CalendarClock,
  ChevronDown,
  Eye,
  HandHeart,
  FileText,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  NotebookPen,
  Pencil,
  Phone,
  RotateCcw,
  ShoppingCart,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { UserAvatar } from '@/components/user-avatar';
import { cn } from '@/lib/utils';
import { MESSAGE_TEMPLATES, type TemplateKey } from '@/lib/message-templates';
import { recordFollowUp, useMessageTemplates } from '@/hooks/use-message-templates';
import {
  LEAD_STAGES,
  LOST_REASONS,
  OPEN_STAGES,
  type LeadActivityType,
  type LeadDetail,
  type LeadListItem,
  type LeadStage,
} from '@/lib/lead-rules';
import {
  NextActionChip,
  SourceChip,
  StagePill,
  addDaysKey,
  dateToKey,
  dayKey,
  firstWord,
  keyToDate,
  money,
  relTime,
  shortDate,
  travelSummary,
  waLink,
  type LeadAgent,
} from './shared';
import { openWhatsApp } from '@/lib/whatsapp-open';
import { InfoHint } from '@/components/info-hint';
import { EntityLink } from '@/components/entity-link';
import { useCan } from '@/hooks/use-can';

const ACTIVITY_ICON: Record<LeadActivityType, { icon: typeof Phone; cls: string }> = {
  CREATED: { icon: UserPlus, cls: 'bg-sky-500/15 text-sky-600' },
  NOTE: { icon: NotebookPen, cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' },
  CALL: { icon: Phone, cls: 'bg-indigo-500/15 text-indigo-600' },
  WHATSAPP: { icon: MessageCircle, cls: 'bg-emerald-500/15 text-emerald-600' },
  STAGE: { icon: ArrowRightLeft, cls: 'bg-violet-500/15 text-violet-600' },
  ASSIGN: { icon: UserCheck, cls: 'bg-amber-500/15 text-amber-600' },
  QUOTE: { icon: FileText, cls: 'bg-violet-500/15 text-violet-600' },
  SALE: { icon: ShoppingCart, cls: 'bg-emerald-500/15 text-emerald-600' },
  VIEW: { icon: Eye, cls: 'bg-violet-500/15 text-violet-600' },
  ACCEPT: { icon: HandHeart, cls: 'bg-amber-500/15 text-amber-600' },
};

const QUICK_DAYS = [
  { label: 'Hoy', days: 0 },
  { label: 'Mañana', days: 1 },
  { label: 'En 3 días', days: 3 },
  { label: 'En 1 semana', days: 7 },
];

export function LeadDetailSheet({
  leadId,
  refreshKey,
  me,
  agents,
  canAssign,
  canEdit,
  canDelete,
  canQuote,
  canSell,
  onClose,
  onChanged,
  onEdit,
  onRequestStage,
  onStartBooking,
  onDelete,
}: {
  leadId: string | null;
  refreshKey: number;
  me: string;
  agents: LeadAgent[];
  canAssign: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canQuote: boolean;
  canSell: boolean;
  agencyName: string;
  onClose: () => void;
  onChanged: (lead?: LeadListItem) => void;
  onEdit: (lead: LeadListItem) => void;
  onRequestStage: (lead: LeadListItem, stage: LeadStage) => void;
  onStartBooking: (lead: LeadListItem, kind: 'quote' | 'sale') => Promise<void>;
  onDelete: (lead: LeadListItem) => void;
}) {
  const [lead, setLead] = useState<LeadDetail | null>(null);
  const can = useCan();
  const [savingClient, setSavingClient] = useState(false);
  const [loading, setLoading] = useState(false);
  const [composerType, setComposerType] = useState<'NOTE' | 'CALL' | 'WHATSAPP'>('NOTE');
  const [composer, setComposer] = useState('');
  const [posting, setPosting] = useState(false);
  const [nextAt, setNextAt] = useState('');
  const [nextNote, setNextNote] = useState('');
  const [savingNext, setSavingNext] = useState(false);
  const [starting, setStarting] = useState<'quote' | 'sale' | null>(null);
  const { data: templates, fill } = useMessageTemplates();

  const load = useCallback(async () => {
    if (!leadId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/leads/${leadId}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo cargar');
      setLead(data);
      setNextAt(data.nextActionAt ? dayKey(data.nextActionAt) : '');
      setNextNote(data.nextActionNote ?? '');
    } catch (e) {
      toast.error((e as Error).message);
      onClose();
    } finally {
      setLoading(false);
    }
  }, [leadId, onClose]);

  useEffect(() => {
    if (leadId) load();
    else setLead(null);
  }, [leadId, refreshKey, load]);

  const patch = async (body: Record<string, unknown>, ok?: string) => {
    if (!lead) return;
    const res = await fetch(`/api/leads/${lead.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo guardar');
    if (ok) toast.success(ok);
    onChanged(data);
    await load();
  };

  const addActivity = async (type: 'NOTE' | 'CALL' | 'WHATSAPP', body: string, silent = false) => {
    if (!lead) return;
    const res = await fetch(`/api/leads/${lead.id}/activities`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, body }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo guardar');
    if (!silent) toast.success('Guardado en la línea de tiempo');
    onChanged();
    await load();
  };

  const post = async () => {
    if (!composer.trim()) return;
    setPosting(true);
    try {
      await addActivity(composerType, composer.trim());
      setComposer('');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPosting(false);
    }
  };

  const saveNext = async (at: string, note: string) => {
    setSavingNext(true);
    try {
      await patch({ nextActionAt: at || null, nextActionNote: note || null }, at ? 'Siguiente paso guardado' : 'Siguiente paso quitado');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSavingNext(false);
    }
  };

  const saveAsClient = async () => {
    if (!lead) return;
    setSavingClient(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}/client`, { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo guardar en Clientes');
      toast.success(d.created ? `${lead.fullName} ya está en Clientes` : `Ligado a un cliente que ya existía (mismo teléfono)`);
      onChanged();
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSavingClient(false);
    }
  };

  const start = async (kind: 'quote' | 'sale') => {
    if (!lead) return;
    setStarting(kind);
    try {
      await onStartBooking(lead, kind);
    } finally {
      setStarting(null);
    }
  };

  // ─── WhatsApp con plantillas ───
  const quote = lead?.bookings.find((b) => b.type === 'QUOTATION' && b.status !== 'CANCELLED') ?? null;
  const waVars = lead
    ? {
        nombre: firstWord(lead.fullName),
        destino: quote?.destination ?? lead.destination,
        link: quote?.shareUrl ?? null,
        fecha: quote?.expirationDate ? shortDate(quote.expirationDate) : null,
      }
    : {};
  const waKeys: TemplateKey[] = lead
    ? [
        'LEAD_WELCOME',
        'LEAD_FOLLOWUP',
        ...(quote
          ? ([
              ...(quote.shareUrl ? ['QUOTE_SEND'] : []),
              'QUOTE_NO_REPLY',
              ...(quote.views > 0 ? ['QUOTE_VIEWED'] : []),
              ...(quote.expirationDate ? ['QUOTE_EXPIRING'] : []),
              ...(quote.acceptedAt ? ['QUOTE_ACCEPTED'] : []),
            ] as TemplateKey[])
          : []),
      ]
    : [];
  // El mensaje sugerido segun donde va el prospecto
  const suggested: TemplateKey = !lead
    ? 'LEAD_FOLLOWUP'
    : quote?.acceptedAt
      ? 'QUOTE_ACCEPTED'
      : quote && quote.views >= 3
        ? 'QUOTE_VIEWED'
        : quote
          ? 'QUOTE_NO_REPLY'
          : lead.stage === 'NEW'
            ? 'LEAD_WELCOME'
            : 'LEAD_FOLLOWUP';
  const wa = lead ? waLink(lead.phone, fill(suggested, waVars)) : null;
  const sendWhatsApp = (key: TemplateKey) => {
    if (!lead) return;
    const url = waLink(lead.phone, fill(key, waVars));
    if (!url) return;
    // Si el chat se abre aqui mismo (Bandeja), se cierra la ficha para que no lo tape
    const inApp = openWhatsApp(url);
    if (inApp) onClose();
    if (!canEdit) return;
    // Los de cotizacion se registran en la cotizacion (asi el Dashboard no lo vuelve a sugerir)
    const refId = key.startsWith('QUOTE_') && quote && canQuote ? quote.id : lead.id;
    recordFollowUp(key, refId).then(() => {
      onChanged();
      load();
    });
  };
  const assignee = lead?.assignedTo ? agents.find((a) => a.id === lead.assignedTo) : null;
  const isOpen = lead ? (OPEN_STAGES as string[]).includes(lead.stage) : false;

  return (
    <Sheet open={!!leadId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        {!lead ? (
          <div className="flex flex-1 items-center justify-center">
            <SheetHeader className="sr-only">
              <SheetTitle>Prospecto</SheetTitle>
              <SheetDescription>Cargando</SheetDescription>
            </SheetHeader>
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            {/* Encabezado */}
            <div className="border-b bg-gradient-to-br from-primary/10 via-transparent to-transparent p-5 pr-12">
              <SheetHeader className="space-y-1 text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <StagePill stage={lead.stage} />
                  <SourceChip source={lead.source} />
                  <span className="text-[11px] text-muted-foreground">
                    {lead.folio} · desde {shortDate(lead.createdAt)}
                  </span>
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                </div>
                <SheetTitle className="flex flex-wrap items-center gap-2 text-xl">
                  {lead.fullName}
                  {lead.clientId && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/15 px-2 py-0.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                      {can('clientes') ? (
                        <EntityLink kind="client" id={lead.clientId}>
                          Ya es cliente ✓
                        </EntityLink>
                      ) : (
                        'Ya es cliente ✓'
                      )}
                    </span>
                  )}
                </SheetTitle>
                <SheetDescription className="text-sm">{travelSummary(lead) || 'Aún sin datos del viaje'}</SheetDescription>
              </SheetHeader>

              <div className="mt-4 flex flex-wrap gap-2">
                {wa && (
                  <div className="flex">
                    <Button
                      size="sm"
                      className="rounded-r-none bg-emerald-500 text-white hover:bg-emerald-600"
                      onClick={() => sendWhatsApp(suggested)}
                      title={`Mensaje: ${MESSAGE_TEMPLATES[suggested].label}`}
                    >
                      <MessageCircle className="mr-1.5 h-4 w-4" /> WhatsApp
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          size="sm"
                          className="rounded-l-none border-l border-emerald-600 bg-emerald-500 px-2 text-white hover:bg-emerald-600"
                          aria-label="Elegir mensaje"
                        >
                          <ChevronDown className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-72">
                        <DropdownMenuLabel className="text-xs text-muted-foreground">Elige el mensaje</DropdownMenuLabel>
                        {waKeys.map((k) => (
                          <DropdownMenuItem key={k} onClick={() => sendWhatsApp(k)} className="flex-col items-start gap-0.5">
                            <span className="flex items-center gap-1.5 font-medium">
                              {MESSAGE_TEMPLATES[k].label}
                              {k === suggested && (
                                <span className="rounded-full bg-emerald-500/15 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300">sugerido</span>
                              )}
                            </span>
                            <span className="line-clamp-2 whitespace-pre-line text-[11px] text-muted-foreground">{fill(k, waVars)}</span>
                          </DropdownMenuItem>
                        ))}
                        {templates?.canEdit && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem asChild>
                              <Link href="/settings#mensajes" className="text-xs">
                                Editar mensajes…
                              </Link>
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}
                {lead.phone && (
                  <Button size="sm" variant="outline" asChild>
                    <a href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`}>
                      <Phone className="mr-1.5 h-4 w-4" /> Llamar
                    </a>
                  </Button>
                )}
                {canQuote && isOpen && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => start('quote')}
                    disabled={!!starting}
                    title="Lo pasa a Clientes (si aún no está) y abre una cotización con sus datos. El prospecto pasa a Cotizado."
                  >
                    {starting === 'quote' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileText className="mr-1.5 h-4 w-4" />}
                    Cotizar
                  </Button>
                )}
                {canSell && lead.stage !== 'WON' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => start('sale')}
                    disabled={!!starting}
                    title="Lo pasa a Clientes (si aún no está) y abre una venta nueva. Al guardarla, el prospecto pasa a Vendido."
                  >
                    {starting === 'sale' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ShoppingCart className="mr-1.5 h-4 w-4" />}
                    Registrar venta
                  </Button>
                )}
                {(canEdit || canDelete) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" variant="ghost" aria-label="Más opciones">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {canEdit && (
                        <DropdownMenuItem onClick={() => onEdit(lead)}>
                          <Pencil className="mr-2 h-4 w-4" /> Editar datos
                        </DropdownMenuItem>
                      )}
                      {canEdit && !lead.clientId && (
                        <DropdownMenuItem onClick={saveAsClient} disabled={savingClient} className="flex-col items-start gap-0.5">
                          <span className="flex items-center">
                            <UserCheck className="mr-2 h-4 w-4" /> Guardar en Clientes
                          </span>
                          <span className="pl-6 text-[11px] text-muted-foreground">Sin cotizar ni vender todavía</span>
                        </DropdownMenuItem>
                      )}
                      {canDelete && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => onDelete(lead)}>
                            <Trash2 className="mr-2 h-4 w-4" /> Eliminar
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <InfoHint title="¿Qué hace cada botón?" side="bottom" className="self-center">
                  <p>
                    <b>WhatsApp</b>: abre el chat con un mensaje listo (la flecha deja elegir otro). Queda en la línea de tiempo y, si era Nuevo, pasa a
                    Contactado.
                  </p>
                  <p>
                    <b>Cotizar</b> / <b>Registrar venta</b>: lo pasa a <b>Clientes</b> (si aún no está; no se duplica si ya existe con el mismo teléfono) y abre el
                    formulario con sus datos.
                  </p>
                  <p>
                    En <b>⋯</b> puedes editar sus datos o <b>guardarlo en Clientes</b> sin cotizar todavía.
                  </p>
                </InfoHint>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain p-5">
              {/* Etapa */}
              <section>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Etapa
                  <InfoHint title="Etapas del prospecto">
                    <p>
                      En qué punto va: <b>Nuevo</b> (aún no le escribes) → <b>Contactado</b> → <b>Cotizado</b> → <b>Por apartar</b> (ya dijo que sí) →{' '}
                      <b>Vendido</b>.
                    </p>
                    <p>Muchas cambian solas: al escribirle por WhatsApp, al cotizarle o cuando se registra su venta. También puedes tocarlas.</p>
                    <p>
                      <b>Perdido</b> pide el motivo (precio, fechas, se fue con otra agencia…) para que veas en qué mejorar.
                    </p>
                  </InfoHint>
                </p>
                <div className="grid grid-cols-4 gap-1">
                  {OPEN_STAGES.map((s, i) => {
                    const reached = OPEN_STAGES.indexOf(lead.stage as (typeof OPEN_STAGES)[number]) >= i || lead.stage === 'WON';
                    return (
                      <button
                        key={s}
                        type="button"
                        disabled={!canEdit || lead.stage === s}
                        onClick={() => onRequestStage(lead, s)}
                        className={cn(
                          'group flex flex-col items-start gap-1 rounded-lg border px-2 py-1.5 text-left transition-colors disabled:cursor-default',
                          lead.stage === s ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-muted/60'
                        )}
                        title={LEAD_STAGES[s].hint}
                      >
                        <span className={cn('h-1 w-full rounded-full', reached ? LEAD_STAGES[s].dot : 'bg-muted')} />
                        <span className="text-[11px] font-medium leading-tight">{LEAD_STAGES[s].label}</span>
                      </button>
                    );
                  })}
                </div>
                {canEdit && (
                  <div className="mt-2 flex gap-2">
                    {lead.stage !== 'WON' && (
                      <Button size="sm" variant="outline" className="flex-1 border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/40 dark:text-emerald-300 dark:hover:bg-emerald-500/10" onClick={() => onRequestStage(lead, 'WON')}>
                        🎉 Vendido
                      </Button>
                    )}
                    {lead.stage !== 'LOST' ? (
                      <Button size="sm" variant="outline" className="flex-1" onClick={() => onRequestStage(lead, 'LOST')}>
                        Perdido
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" className="flex-1" onClick={() => onRequestStage(lead, 'CONTACTED')}>
                        <RotateCcw className="mr-1.5 h-4 w-4" /> Reabrir
                      </Button>
                    )}
                  </div>
                )}
                {lead.stage === 'LOST' && lead.lostReason && (
                  <p className="mt-2 rounded-lg bg-muted p-2.5 text-xs">
                    <b>Motivo:</b> {LOST_REASONS[lead.lostReason].label}
                    {lead.lostNote && ` · ${lead.lostNote}`}
                  </p>
                )}
              </section>

              {/* Agente */}
              <section className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <UserAvatar name={assignee?.name ?? '?'} src={assignee?.avatar} className="h-8 w-8" />
                  <div className="min-w-0">
                    <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      Agente
                      <InfoHint title="Agente">
                        <p>Quién atiende a este prospecto. Le llegan los avisos y lo ve en su «Qué hago hoy».</p>
                        <p>Solo quien tiene el permiso <b>Asignar</b> puede cambiarlo; sin ese permiso, cada agente ve solo los suyos.</p>
                      </InfoHint>
                    </p>
                    <p className="truncate text-sm font-medium">{assignee ? `${assignee.name}${assignee.id === me ? ' (yo)' : ''}` : lead.assignedTo === me ? 'Yo' : 'Sin asignar'}</p>
                  </div>
                </div>
                {canAssign && canEdit && (
                  <Select
                    value={lead.assignedTo ?? 'none'}
                    onValueChange={(v) => patch({ assignedTo: v === 'none' ? null : v }, 'Agente actualizado').catch((e) => toast.error((e as Error).message))}
                  >
                    <SelectTrigger className="h-8 w-44 text-xs">
                      <SelectValue placeholder="Asignar" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sin asignar</SelectItem>
                      {agents.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.name}
                          {a.id === me ? ' (yo)' : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </section>

              {/* Siguiente paso */}
              {isOpen && (
                <section className="rounded-xl border p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <CalendarClock className="h-3.5 w-3.5" /> Siguiente paso
                      <InfoHint title="Siguiente paso">
                        <p>Lo próximo que harás con este prospecto y cuándo (p. ej. «mandar cotización con 2 hoteles», mañana).</p>
                        <p>
                          Ese día aparece en tu <b>Inicio › Qué hago hoy</b>. Si se pasa la fecha, se marca como <b>atrasado</b>.
                        </p>
                      </InfoHint>
                    </p>
                    <NextActionChip at={lead.nextActionAt} />
                  </div>
                  {canEdit ? (
                    <>
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {QUICK_DAYS.map((q) => (
                          <button
                            key={q.label}
                            type="button"
                            onClick={() => setNextAt(addDaysKey(q.days))}
                            className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-medium', nextAt === addDaysKey(q.days) ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-muted')}
                          >
                            {q.label}
                          </button>
                        ))}
                      </div>
                      <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
                        <DatePicker value={nextAt ? keyToDate(nextAt) : null} onChange={(d) => setNextAt(d ? dateToKey(d) : '')} placeholder="Sin fecha" />
                        <Input value={nextNote} onChange={(e) => setNextNote(e.target.value)} placeholder="Ej: mandar cotización con 2 hoteles" />
                      </div>
                      <div className="mt-2 flex justify-end gap-2">
                        {lead.nextActionAt && (
                          <Button size="sm" variant="ghost" onClick={() => saveNext('', '')} disabled={savingNext}>
                            Quitar
                          </Button>
                        )}
                        <Button size="sm" onClick={() => saveNext(nextAt, nextNote)} disabled={savingNext || !nextAt}>
                          {savingNext && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                          Guardar
                        </Button>
                      </div>
                    </>
                  ) : (
                    <p className="text-sm">{lead.nextActionNote || (lead.nextActionAt ? 'Seguimiento' : 'Sin siguiente paso')}</p>
                  )}
                </section>
              )}

              {/* Datos */}
              <section className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <Field label="WhatsApp / teléfono" value={lead.phone} />
                <Field label="Promociones por WhatsApp" value={lead.whatsappOptIn ? 'Sí acepta' : 'No (actívalo en Editar)'} />
                <Field label="Correo" value={lead.email} />
                <Field label="Destino" value={lead.destination} />
                <Field label="Fechas" value={lead.travelFrom ? `${shortDate(lead.travelFrom)}${lead.travelTo ? ` – ${shortDate(lead.travelTo)}` : ''}` : null} />
                <Field label="Personas" value={lead.adults || lead.children ? `${lead.adults ?? 0} adultos · ${lead.children ?? 0} menores` : null} />
                <Field label="Presupuesto" value={lead.budget != null ? money(lead.budget) : null} />
                {lead.notes && (
                  <div className="col-span-2">
                    <p className="text-[11px] text-muted-foreground">Notas</p>
                    <p className="whitespace-pre-wrap">{lead.notes}</p>
                  </div>
                )}
              </section>

              {/* Cotizaciones y ventas */}
              {lead.bookings.length > 0 && (
                <section>
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Cotizaciones y ventas
                    <InfoHint title="Cotizaciones y ventas">
                      <p>Lo que ya le cotizaste o vendiste a este prospecto. Toca una para abrirla.</p>
                      <p>
                        <b>Vista N veces</b>: cuántas veces abrió el link de su cotización. <b>Quiere apartar</b>: presionó el botón en su link. ¡Escríbele!
                      </p>
                    </InfoHint>
                  </p>
                  <ul className="space-y-1.5">
                    {lead.bookings.map((b) => (
                      <li key={b.id}>
                        <Link
                          href={b.type === 'SALE' ? `/sales/${b.id}` : `/quotations/${b.id}`}
                          className="flex items-center gap-3 rounded-lg border p-2.5 text-sm transition-colors hover:bg-muted/60"
                        >
                          {b.type === 'SALE' ? <ShoppingCart className="h-4 w-4 text-emerald-600" /> : <FileText className="h-4 w-4 text-violet-600" />}
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium">
                              {b.type === 'SALE' ? 'Venta' : 'Cotización'} {b.folio}
                              {b.status === 'CANCELLED' && <span className="ml-1.5 text-xs text-red-600">cancelada</span>}
                            </span>
                            <span className="block text-[11px] text-muted-foreground">
                              {b.destination ?? 'Sin destino'} · {shortDate(b.createdAt)}
                            </span>
                            {b.type === 'QUOTATION' && (b.views > 0 || b.acceptedAt) && (
                              <span className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                                {b.acceptedAt && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300">
                                    <HandHeart className="h-3 w-3" /> Quiere apartar
                                  </span>
                                )}
                                {b.views > 0 && (
                                  <span
                                    className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-violet-700 dark:text-violet-300"
                                    title={b.lastViewedAt ? `Última vez: ${new Date(b.lastViewedAt).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}` : undefined}
                                  >
                                    <Eye className="h-3 w-3" /> Vista {b.views} {b.views === 1 ? 'vez' : 'veces'}
                                  </span>
                                )}
                              </span>
                            )}
                          </span>
                          <span className="font-semibold tabular-nums">{money(b.totalPrice)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Linea de tiempo */}
              <section>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Línea de tiempo
                  <InfoHint title="Línea de tiempo">
                    <p>Todo lo que ha pasado con este prospecto: mensajes, llamadas, notas, cambios de etapa y cotizaciones.</p>
                    <p>Anota aquí lo que platicaron: así cualquiera del equipo puede retomarlo.</p>
                  </InfoHint>
                </p>
                {canEdit && (
                  <div className="mb-4 rounded-xl border p-2.5">
                    <div className="mb-2 flex gap-1">
                      {(['NOTE', 'CALL', 'WHATSAPP'] as const).map((t) => {
                        const Icon = ACTIVITY_ICON[t].icon;
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setComposerType(t)}
                            className={cn('flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium', composerType === t ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted')}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            {t === 'NOTE' ? 'Nota' : t === 'CALL' ? 'Llamada' : 'WhatsApp'}
                          </button>
                        );
                      })}
                    </div>
                    <Textarea
                      rows={2}
                      value={composer}
                      onChange={(e) => setComposer(e.target.value)}
                      placeholder={composerType === 'CALL' ? '¿Qué platicaron?' : composerType === 'WHATSAPP' ? '¿Qué le escribiste o qué respondió?' : 'Escribe una nota…'}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) post();
                      }}
                    />
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-[10px] text-muted-foreground">
                        {lead.stage === 'NEW' && composerType !== 'NOTE' ? 'Pasará a «Contactado»' : 'Ctrl + Enter para guardar'}
                      </span>
                      <Button size="sm" onClick={post} disabled={posting || !composer.trim()}>
                        {posting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                        Guardar
                      </Button>
                    </div>
                  </div>
                )}
                <ol className="relative space-y-4 border-l border-dashed pl-5">
                  {lead.activities.map((a) => {
                    const k = ACTIVITY_ICON[a.type];
                    return (
                      <li key={a.id} className="relative">
                        <span className={cn('absolute -left-[33px] flex h-6 w-6 items-center justify-center rounded-full ring-4 ring-background', k.cls)}>
                          <k.icon className="h-3 w-3" />
                        </span>
                        <p className="whitespace-pre-wrap text-sm">{a.body}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {a.actorName ?? 'Página web'} · {relTime(a.createdAt)}
                        </p>
                      </li>
                    );
                  })}
                  {lead.activities.length === 0 && (
                    <li className="text-sm text-muted-foreground">
                      <Sparkles className="mr-1 inline h-3.5 w-3.5" /> Aún no hay actividad.
                    </li>
                  )}
                </ol>
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={cn('truncate', !value && 'text-muted-foreground')}>{value || '—'}</p>
    </div>
  );
}
