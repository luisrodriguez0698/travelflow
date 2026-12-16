'use client';

import { AlarmClock, Archive, ArchiveRestore, CheckCheck, Mail, MailOpen, Tag as TagIcon, UserRound, UserX, X } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { presets } from './snooze-menu';
import { TAG_STYLE, useInboxTags } from './tags';

export type BulkAction =
  | { action: 'read' | 'unread' | 'archive' | 'unarchive' }
  | { action: 'assign'; userId: string | null; name: string | null }
  | { action: 'tagAdd' | 'tagRemove'; tagId: string; name: string }
  | { action: 'snooze'; until: string; label: string };

const iconBtn = 'inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-40';

/** Barra que reemplaza los filtros mientras se eligen varios chats. */
export function BulkBar({
  count,
  total,
  allSelected,
  archivedView,
  canAssign,
  me,
  team,
  onToggleAll,
  onCancel,
  onRun,
}: {
  count: number;
  total: number;
  allSelected: boolean;
  archivedView: boolean;
  canAssign: boolean;
  me: string;
  team: { id: string; name: string }[];
  onToggleAll: () => void;
  onCancel: () => void;
  onRun: (a: BulkAction) => void;
}) {
  const { tags } = useInboxTags();
  const none = count === 0;
  return (
    <div className="flex flex-wrap items-center gap-1 border-b bg-primary/[0.04] px-2 py-2">
      <button type="button" onClick={onCancel} className={iconBtn} aria-label="Salir de la selección" title="Salir (Esc)">
        <X className="h-4 w-4" />
      </button>
      <span className="mr-auto text-sm font-semibold tabular-nums">{count === 0 ? 'Elige chats' : `${count} ${count === 1 ? 'chat' : 'chats'}`}</span>
      <button type="button" onClick={onToggleAll} className="rounded-lg px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10" disabled={total === 0}>
        {allSelected ? 'Ninguno' : `Todos (${total})`}
      </button>

      <div className="flex w-full items-center gap-0.5 sm:w-auto">
        <button type="button" disabled={none} onClick={() => onRun({ action: 'read' })} className={iconBtn} title="Marcar como leídos" aria-label="Marcar como leídos">
          <MailOpen className="h-4 w-4" />
        </button>
        <button type="button" disabled={none} onClick={() => onRun({ action: 'unread' })} className={iconBtn} title="Marcar como no leídos" aria-label="Marcar como no leídos">
          <Mail className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={none}
          onClick={() => onRun({ action: archivedView ? 'unarchive' : 'archive' })}
          className={iconBtn}
          title={archivedView ? 'Sacar de archivados' : 'Archivar'}
          aria-label={archivedView ? 'Sacar de archivados' : 'Archivar'}
        >
          {archivedView ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger disabled={none} className={iconBtn} title="Etiquetas" aria-label="Etiquetas">
            <TagIcon className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-80 w-56 overflow-y-auto">
            {tags.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">Aún no hay etiquetas. Créalas desde un chat.</p>}
            {tags.length > 0 && <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Poner etiqueta</DropdownMenuLabel>}
            {tags.map((t) => (
              <DropdownMenuItem key={`a${t.id}`} className="gap-2" onClick={() => onRun({ action: 'tagAdd', tagId: t.id, name: t.name })}>
                <span className={cn('h-2 w-2 shrink-0 rounded-full', TAG_STYLE[t.color].dot)} />
                <span className="truncate">{t.name}</span>
              </DropdownMenuItem>
            ))}
            {tags.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Quitar etiqueta</DropdownMenuLabel>
                {tags.map((t) => (
                  <DropdownMenuItem key={`r${t.id}`} className="gap-2 text-muted-foreground" onClick={() => onRun({ action: 'tagRemove', tagId: t.id, name: t.name })}>
                    <span className={cn('h-2 w-2 shrink-0 rounded-full opacity-50', TAG_STYLE[t.color].dot)} />
                    <span className="truncate line-through decoration-muted-foreground/50">{t.name}</span>
                  </DropdownMenuItem>
                ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger disabled={none} className={iconBtn} title="Recordármelos" aria-label="Recordármelos">
            <AlarmClock className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Recordármelos</DropdownMenuLabel>
            {presets().map((p) => (
              <DropdownMenuItem key={p.label} onClick={() => onRun({ action: 'snooze', until: p.date.toISOString(), label: p.label.toLowerCase() })}>
                {p.label}
                <span className="ml-auto text-[11px] text-muted-foreground">{p.hint}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {canAssign ? (
          <DropdownMenu>
            <DropdownMenuTrigger disabled={none} className={iconBtn} title="Asignar" aria-label="Asignar">
              <UserRound className="h-4 w-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 w-52 overflow-y-auto">
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Asignar a</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => onRun({ action: 'assign', userId: me, name: null })}>Mí</DropdownMenuItem>
              {team
                .filter((u) => u.id !== me)
                .map((u) => (
                  <DropdownMenuItem key={u.id} onClick={() => onRun({ action: 'assign', userId: u.id, name: u.name })}>
                    <span className="truncate">{u.name}</span>
                  </DropdownMenuItem>
                ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem className="gap-2 text-muted-foreground" onClick={() => onRun({ action: 'assign', userId: null, name: null })}>
                <UserX className="h-3.5 w-3.5" /> Sin asignar
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <button type="button" disabled={none} onClick={() => onRun({ action: 'assign', userId: me, name: null })} className={iconBtn} title="Atenderlos yo (los que no tienen a nadie)" aria-label="Atenderlos yo">
            <CheckCheck className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
