'use client';

import { AlarmClock, AlarmClockOff, Archive, ArchiveRestore, Check, CheckSquare, MoreHorizontal, Pin, PinOff, Tag as TagIcon, UserRound, UserX, Workflow } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { LEAD_STAGES, STAGE_ORDER, type LeadStage } from '@/lib/lead-rules';
import { MAX_TAGS_PER_CHAT, isSnoozed, type InboxCardDTO } from '@/lib/inbox-shared';
import { presets } from './snooze-menu';
import { TAG_STYLE, useInboxTags } from './tags';

/** Cambio desde la lista: lo que se manda al servidor y como se ve la tarjeta mientras tanto. */
export interface RowChange {
  body: { stage?: LeadStage; tags?: string[]; snoozedUntil?: string | null; assignedUserId?: string | null; unread?: boolean; pinned?: boolean; status?: 'OPEN' | 'CLOSED' };
  card: Partial<InboxCardDTO>;
  done?: string;
  /** Para el boton "Deshacer" del aviso */
  undo?: RowChange;
}

interface Props {
  c: InboxCardDTO;
  me: string;
  canAssign: boolean;
  team: { id: string; name: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (change: RowChange) => void;
  className?: string;
  /** Empezar a elegir varios chats con este */
  onSelect?: () => void;
}

/** Fijar / quitar de fijados (personal) */
export function pinChange(c: InboxCardDTO, me: string): RowChange {
  const on = c.pinnedBy.includes(me);
  return { body: { pinned: !on }, card: { pinnedBy: on ? c.pinnedBy.filter((u) => u !== me) : [...c.pinnedBy, me] } };
}

/** Archivar / desarchivar, con su deshacer */
export function archiveChange(c: InboxCardDTO): RowChange {
  const archive = c.status !== 'CLOSED';
  const back: RowChange = { body: { status: archive ? 'OPEN' : 'CLOSED' }, card: { status: archive ? 'OPEN' : 'CLOSED' } };
  return { body: { status: archive ? 'CLOSED' : 'OPEN' }, card: { status: archive ? 'CLOSED' : 'OPEN' }, done: archive ? 'Chat archivado' : 'Chat desarchivado', undo: back };
}

/** Acciones rapidas de un chat sin abrirlo: etapa, etiquetas, recordatorio y quien lo atiende. */
export function ChatRowMenu({ c, me, canAssign, team, open, onOpenChange, onChange, className, onSelect }: Props) {
  const { tags } = useInboxTags();
  const snoozed = isSnoozed(c, Date.now());
  const full = c.tags.length >= MAX_TAGS_PER_CHAT;
  const assignTo = (id: string | null, name: string | null) =>
    onChange({ body: { assignedUserId: id }, card: { assignedUserId: id, assignedName: name }, done: id ? (id === me ? 'Ahora lo atiendes tú' : `Asignado a ${name}`) : 'Chat sin asignar' });

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        aria-label="Opciones del chat"
        className={cn('inline-flex h-7 w-7 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm outline-none transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/30', className)}
      >
        <MoreHorizontal className="h-4 w-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuLabel className="truncate text-xs font-medium text-muted-foreground">{c.contactName}</DropdownMenuLabel>
        <DropdownMenuItem className="gap-2" onClick={() => onChange(pinChange(c, me))}>
          {c.pinnedBy.includes(me) ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
          {c.pinnedBy.includes(me) ? 'Desfijar' : 'Fijar arriba'}
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2" onClick={() => onChange(archiveChange(c))}>
          {c.status === 'CLOSED' ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
          {c.status === 'CLOSED' ? 'Desarchivar' : 'Archivar'}
        </DropdownMenuItem>
        {onSelect && (
          <DropdownMenuItem className="gap-2" onClick={onSelect}>
            <CheckSquare className="h-4 w-4" /> Seleccionar varios
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />

        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2">
            <Workflow className="h-4 w-4" /> Etapa
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-44">
            {STAGE_ORDER.map((s) => (
              <DropdownMenuItem key={s} className="gap-2" onClick={() => s !== c.stage && onChange({ body: { stage: s }, card: { stage: s }, done: `Movido a ${LEAD_STAGES[s].label}` })}>
                <span className={cn('h-2 w-2 rounded-full', LEAD_STAGES[s].dot)} />
                {LEAD_STAGES[s].label}
                {s === c.stage && <Check className="ml-auto h-3.5 w-3.5" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2">
            <TagIcon className="h-4 w-4" /> Etiquetas
            {c.tags.length > 0 && <span className="ml-auto text-[10px] text-muted-foreground">{c.tags.length}</span>}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-72 w-48 overflow-y-auto">
            {tags.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">Aún no hay etiquetas. Créalas desde un chat.</p>}
            {tags.map((t) => {
              const on = c.tags.includes(t.id);
              const next = on ? c.tags.filter((x) => x !== t.id) : [...c.tags, t.id];
              return (
                <DropdownMenuItem
                  key={t.id}
                  disabled={!on && full}
                  // Se queda abierto para poner varias seguidas
                  onSelect={(e) => e.preventDefault()}
                  onClick={() => onChange({ body: { tags: next }, card: { tags: next } })}
                  className="gap-2"
                >
                  <span className={cn('h-2 w-2 shrink-0 rounded-full', TAG_STYLE[t.color].dot)} />
                  <span className="truncate">{t.name}</span>
                  {on && <Check className="ml-auto h-3.5 w-3.5 shrink-0" />}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2">
            <AlarmClock className="h-4 w-4" /> Recordármelo
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-52">
            {presets().map((p) => (
              <DropdownMenuItem
                key={p.label}
                onClick={() => onChange({ body: { snoozedUntil: p.date.toISOString() }, card: { snoozedUntil: p.date.toISOString(), snoozedBy: me }, done: `Te lo recuerdo ${p.label.toLowerCase()}` })}
              >
                {p.label}
                <span className="ml-auto text-[11px] text-muted-foreground">{p.hint}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {snoozed && (
          <DropdownMenuItem className="gap-2" onClick={() => onChange({ body: { snoozedUntil: null }, card: { snoozedUntil: null, snoozedBy: null }, done: 'Recordatorio quitado' })}>
            <AlarmClockOff className="h-4 w-4" /> Quitar recordatorio
          </DropdownMenuItem>
        )}

        {(canAssign || !c.assignedUserId) && <DropdownMenuSeparator />}
        {!canAssign && !c.assignedUserId && (
          <DropdownMenuItem className="gap-2" onClick={() => assignTo(me, null)}>
            <UserRound className="h-4 w-4" /> Atenderlo yo
          </DropdownMenuItem>
        )}
        {canAssign && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2">
              <UserRound className="h-4 w-4" /> Asignar a
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-72 w-48 overflow-y-auto">
              <DropdownMenuItem onClick={() => c.assignedUserId !== me && assignTo(me, null)}>
                Mí
                {c.assignedUserId === me && <Check className="ml-auto h-3.5 w-3.5" />}
              </DropdownMenuItem>
              {team
                .filter((u) => u.id !== me)
                .map((u) => (
                  <DropdownMenuItem key={u.id} onClick={() => c.assignedUserId !== u.id && assignTo(u.id, u.name)}>
                    <span className="truncate">{u.name}</span>
                    {c.assignedUserId === u.id && <Check className="ml-auto h-3.5 w-3.5" />}
                  </DropdownMenuItem>
                ))}
              {c.assignedUserId && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="gap-2 text-muted-foreground" onClick={() => assignTo(null, null)}>
                    <UserX className="h-3.5 w-3.5" /> Sin asignar
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
