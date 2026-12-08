'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { toast } from '@/lib/toast';
import {
  AlarmClock,
  Columns3,
  Inbox,
  List,
  MessageCircle,
  MoreVertical,
  Plus,
  Search,
  Target,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { EmptyState } from '@/components/empty-state';
import { RowsSkeleton } from '@/components/skeletons';
import { UserAvatar } from '@/components/user-avatar';
import { cn } from '@/lib/utils';
import { LEAD_SOURCES, LEAD_STAGES, OPEN_STAGES, STAGE_ORDER, type LeadListItem, type LeadSource, type LeadStage, type LostReason } from '@/lib/lead-rules';
import { LeadFormDialog } from '@/components/leads/lead-form-dialog';
import { LeadDetailSheet } from '@/components/leads/lead-detail-sheet';
import { LostDialog, WonDialog } from '@/components/leads/close-dialogs';
import { NextActionChip, SourceChip, StagePill, daysUntil, firstWord, money, relTime, travelSummary, waLink, type LeadAgent } from '@/components/leads/shared';
import { recordFollowUp, useMessageTemplates } from '@/hooks/use-message-templates';

interface ListResponse {
  leads: LeadListItem[];
  agents: LeadAgent[];
  me: string;
  canAssign: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canQuote: boolean;
  canSell: boolean;
}

const VIEW_KEY = 'tf-leads-view';

function LeadsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { data: session } = useSession();
  const agencyName = ((session?.user as { tenantName?: string } | undefined)?.tenantName ?? '').trim();
  const { fill } = useMessageTemplates();

  const [data, setData] = useState<ListResponse | null>(null);
  const [allAgents, setAllAgents] = useState<LeadAgent[]>([]);
  const [destinations, setDestinations] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [agentFilter, setAgentFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | LeadSource>('all');
  const [view, setView] = useState<'board' | 'list'>('board');
  const [refreshKey, setRefreshKey] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<LeadListItem | null>(null);
  const [losing, setLosing] = useState<LeadListItem | null>(null);
  const [winning, setWinning] = useState<LeadListItem | null>(null);
  const [deleting, setDeleting] = useState<LeadListItem | null>(null);
  const [dragOver, setDragOver] = useState<LeadStage | null>(null);

  const selectedId = searchParams.get('id');
  // Desde Ctrl+K "Nuevo prospecto": /leads?new=1
  const wantsNew = searchParams.get('new') === '1';
  useEffect(() => {
    if (!wantsNew) return;
    setEditing(null);
    setFormOpen(true);
    const params = new URLSearchParams(searchParams.toString());
    params.delete('new');
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [wantsNew, searchParams, router, pathname]);
  const openLead = useCallback(
    (id: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (id) params.set('id', id);
      else params.delete('id');
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );
  const closeLead = useCallback(() => openLead(null), [openLead]);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/leads');
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudieron cargar los prospectos');
      setData(d);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
    // Vista guardada (en celular, lista por defecto)
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      if (saved === 'board' || saved === 'list') setView(saved);
      else if (window.matchMedia('(max-width: 767px)').matches) setView('list');
    } catch {
      /* sin almacenamiento */
    }
    fetch('/api/destinations')
      .then((r) => (r.ok ? r.json() : []))
      .then((d: unknown) => {
        const list = Array.isArray(d) ? d : [];
        setDestinations([...new Set(list.map((x: { name?: string }) => x?.name).filter((n): n is string => !!n))].sort());
      })
      .catch(() => {});
  }, [load]);

  // Agentes para asignar (solo quien puede ver todos)
  useEffect(() => {
    if (!data?.canAssign) return;
    fetch('/api/agents?module=prospectos')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.agents) return;
        setAllAgents(d.agents.map((a: { id: string; name: string | null; email: string; avatar: string | null }) => ({ id: a.id, name: a.name?.trim() || a.email.split('@')[0], avatar: a.avatar })));
      })
      .catch(() => {});
  }, [data?.canAssign]);

  const changeView = (v: 'board' | 'list') => {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* sin almacenamiento */
    }
  };

  const agents = useMemo(() => {
    const map = new Map<string, LeadAgent>();
    for (const a of [...(data?.agents ?? []), ...allAgents]) map.set(a.id, a);
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [data?.agents, allAgents]);
  const agentOf = (id: string | null) => (id ? agents.find((a) => a.id === id) : undefined);

  const leads = useMemo(() => data?.leads ?? [], [data?.leads]);
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const digits = term.replace(/\D/g, '');
    return leads.filter((l) => {
      if (sourceFilter !== 'all' && l.source !== sourceFilter) return false;
      if (agentFilter === 'mine' && l.assignedTo !== data?.me) return false;
      if (agentFilter === 'none' && l.assignedTo) return false;
      if (!['all', 'mine', 'none'].includes(agentFilter) && l.assignedTo !== agentFilter) return false;
      if (!term) return true;
      return (
        l.fullName.toLowerCase().includes(term) ||
        (l.destination ?? '').toLowerCase().includes(term) ||
        l.folio.toLowerCase().includes(term) ||
        (digits.length >= 3 && (l.phone ?? '').replace(/\D/g, '').includes(digits))
      );
    });
  }, [leads, q, sourceFilter, agentFilter, data?.me]);

  // ─── Resumen ───
  const kpis = useMemo(() => {
    const open = leads.filter((l) => (OPEN_STAGES as string[]).includes(l.stage));
    const monthKey = new Date().toISOString().slice(0, 7);
    const closedThisMonth = leads.filter((l) => (l.stage === 'WON' || l.stage === 'LOST') && l.stageChangedAt.slice(0, 7) === monthKey);
    const won = closedThisMonth.filter((l) => l.stage === 'WON').length;
    return {
      open: open.length,
      atStake: open.reduce((t, l) => t + (l.amount ?? 0), 0),
      fresh: open.filter((l) => l.stage === 'NEW').length,
      unassigned: open.filter((l) => !l.assignedTo).length,
      overdue: open.filter((l) => l.nextActionAt && daysUntil(l.nextActionAt) < 0).length,
      today: open.filter((l) => l.nextActionAt && daysUntil(l.nextActionAt) === 0).length,
      won,
      rate: closedThisMonth.length ? Math.round((won / closedThisMonth.length) * 100) : null,
    };
  }, [leads]);

  // ─── Acciones ───
  const replaceLead = (l: LeadListItem) => setData((d) => (d ? { ...d, leads: d.leads.map((x) => (x.id === l.id ? l : x)) } : d));

  const patchLead = async (lead: LeadListItem, body: Record<string, unknown>, ok?: string) => {
    const res = await fetch(`/api/leads/${lead.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || 'No se pudo guardar');
    replaceLead(d);
    setRefreshKey((k) => k + 1);
    if (ok) toast.success(ok);
  };

  const requestStage = (lead: LeadListItem, stage: LeadStage) => {
    if (stage === lead.stage) return;
    if (stage === 'LOST') return setLosing(lead);
    if (stage === 'WON') return setWinning(lead);
    // Movimiento optimista
    replaceLead({ ...lead, stage });
    patchLead(lead, { stage }, `${lead.fullName} → ${LEAD_STAGES[stage].label}`).catch((e) => {
      replaceLead(lead);
      toast.error((e as Error).message);
    });
  };

  const startBooking = async (lead: LeadListItem, kind: 'quote' | 'sale') => {
    try {
      const res = await fetch(`/api/leads/${lead.id}/client`, { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo preparar el cliente');
      if (d.created) toast.success(`${lead.fullName} ya está en Clientes`);
      router.push(`/${kind === 'quote' ? 'quotations' : 'sales'}/new?lead=${lead.id}&client=${d.clientId}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const confirmLost = async (reason: LostReason, note: string) => {
    if (!losing) return;
    try {
      await patchLead(losing, { stage: 'LOST', lostReason: reason, lostNote: note || null }, 'Marcado como perdido');
      setLosing(null);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      const res = await fetch(`/api/leads/${deleting.id}`, { method: 'DELETE' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo eliminar');
      setData((x) => (x ? { ...x, leads: x.leads.filter((l) => l.id !== deleting.id) } : x));
      if (selectedId === deleting.id) closeLead();
      toast.success('Prospecto eliminado');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleting(null);
    }
  };

  // WhatsApp rapido de la tarjeta: plantilla de bienvenida o de seguimiento
  const quickKey = (l: LeadListItem): 'LEAD_WELCOME' | 'LEAD_FOLLOWUP' => (l.stage === 'NEW' ? 'LEAD_WELCOME' : 'LEAD_FOLLOWUP');
  const quickWhatsApp = (l: LeadListItem) => waLink(l.phone, fill(quickKey(l), { nombre: firstWord(l.fullName), destino: l.destination }));
  const quickSent = (l: LeadListItem) => {
    if (!data?.canEdit) return;
    recordFollowUp(quickKey(l), l.id).then(() => load());
  };

  const noLeads = data && leads.length === 0;

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Prospectos</h1>
          <p className="text-sm text-muted-foreground">Cada persona que pregunta por un viaje, desde el primer mensaje hasta la venta.</p>
        </div>
        {data?.canCreate && (
          <Button
            variant="gradient"
            data-tour="leads-new"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" /> Nuevo prospecto
          </Button>
        )}
      </div>

      {/* Resumen */}
      <div data-tour="page-summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Abiertos', value: kpis.open, hint: kpis.atStake > 0 ? `${money(kpis.atStake)} cotizado` : 'En seguimiento', icon: Target, cls: 'text-primary' },
          {
            label: 'Nuevos sin contactar',
            value: kpis.fresh,
            hint: data?.canAssign && kpis.unassigned ? `${kpis.unassigned} sin asignar` : 'Escríbeles pronto',
            icon: Inbox,
            cls: 'text-sky-600 dark:text-sky-400',
          },
          {
            label: 'Seguimientos atrasados',
            value: kpis.overdue,
            hint: kpis.today ? `${kpis.today} para hoy` : 'Nada para hoy',
            icon: AlarmClock,
            cls: kpis.overdue ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground',
          },
          {
            label: 'Cierre del mes',
            value: kpis.rate === null ? '—' : `${kpis.rate}%`,
            hint: `${kpis.won} vendido${kpis.won === 1 ? '' : 's'} este mes`,
            icon: TrendingUp,
            cls: 'text-emerald-600 dark:text-emerald-400',
          },
        ].map((k) => (
          <Card key={k.label} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <k.icon className={cn('h-4 w-4', k.cls)} />
            </div>
            <p className={cn('mt-1 text-2xl font-bold tabular-nums', k.cls)}>{data ? k.value : '…'}</p>
            <p className="truncate text-[11px] text-muted-foreground">{k.hint}</p>
          </Card>
        ))}
      </div>

      {/* Filtros */}
      {!noLeads && (
        <div data-tour="leads-filters" className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, destino, teléfono o folio" className="pl-8" />
          </div>
          {data?.canAssign && (
            <Select value={agentFilter} onValueChange={setAgentFilter}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los agentes</SelectItem>
                <SelectItem value="mine">Míos</SelectItem>
                <SelectItem value="none">Sin asignar</SelectItem>
                {agents
                  .filter((a) => a.id !== data.me)
                  .map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          )}
          <Select value={sourceFilter} onValueChange={(v) => setSourceFilter(v as 'all' | LeadSource)}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los orígenes</SelectItem>
              {(Object.keys(LEAD_SOURCES) as LeadSource[]).map((s) => (
                <SelectItem key={s} value={s}>
                  {LEAD_SOURCES[s].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="ml-auto flex rounded-lg border p-0.5">
            {(
              [
                ['board', Columns3, 'Tablero'],
                ['list', List, 'Lista'],
              ] as const
            ).map(([v, Icon, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => changeView(v)}
                className={cn('flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium', view === v ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground')}
                aria-pressed={view === v}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Contenido */}
      {!data ? (
        <RowsSkeleton rows={5} />
      ) : noLeads ? (
        <Card>
          <EmptyState
            icon={UserPlus}
            title="Aún no tienes prospectos"
            description="Agrega aquí a cada persona que te pregunte por un viaje. Los que piden cotización en tu página web llegan solos."
            action={
              data.canCreate ? (
                <Button
                  variant="gradient"
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(true);
                  }}
                >
                  <Plus className="mr-1.5 h-4 w-4" /> Agregar el primero
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : view === 'board' ? (
        <div data-tour="leads-board" className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
          <div className="flex min-w-max snap-x gap-3">
            {STAGE_ORDER.map((stage) => {
              const items = filtered.filter((l) => l.stage === stage);
              const total = items.reduce((t, l) => t + (l.amount ?? 0), 0);
              const s = LEAD_STAGES[stage];
              return (
                <div
                  key={stage}
                  onDragOver={(e) => {
                    if (!data.canEdit) return;
                    e.preventDefault();
                    setDragOver(stage);
                  }}
                  onDragLeave={() => setDragOver((d) => (d === stage ? null : d))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(null);
                    const lead = leads.find((l) => l.id === e.dataTransfer.getData('text/plain'));
                    if (lead) requestStage(lead, stage);
                  }}
                  className={cn(
                    'flex w-[17rem] shrink-0 snap-start flex-col rounded-2xl border bg-muted/30 transition-colors',
                    dragOver === stage && 'border-primary bg-primary/5'
                  )}
                >
                  <div className="flex items-center gap-2 px-3 pb-2 pt-3" title={s.hint}>
                    <span className={cn('h-2 w-2 rounded-full', s.dot)} />
                    <span className="text-sm font-semibold">{s.label}</span>
                    <span className="rounded-full bg-background px-1.5 text-[11px] font-semibold tabular-nums text-muted-foreground">{items.length}</span>
                    {total > 0 && <span className="ml-auto text-[11px] font-medium tabular-nums text-muted-foreground">{money(total)}</span>}
                  </div>
                  <div className="flex max-h-[calc(100dvh-22rem)] min-h-[8rem] flex-col gap-2 overflow-y-auto px-2 pb-2">
                    {items.map((l) => (
                      <LeadCard
                        key={l.id}
                        l={l}
                        agent={agentOf(l.assignedTo)}
                        selected={selectedId === l.id}
                        canEdit={data.canEdit}
                        wa={quickWhatsApp(l)}
                        onWhatsApp={quickSent}
                        onOpen={openLead}
                        onStage={requestStage}
                      />
                    ))}
                    {items.length === 0 && (
                      <p className="rounded-xl border border-dashed px-3 py-6 text-center text-[11px] text-muted-foreground">{data.canEdit ? 'Arrastra aquí' : 'Vacío'}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div data-tour="leads-board" className="space-y-4">
          {filtered.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Ningún prospecto coincide con los filtros.</p>}
          {STAGE_ORDER.map((stage) => {
            const items = filtered.filter((l) => l.stage === stage);
            if (items.length === 0) return null;
            return (
              <section key={stage}>
                <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <span className={cn('h-2 w-2 rounded-full', LEAD_STAGES[stage].dot)} />
                  {LEAD_STAGES[stage].label} · {items.length}
                </p>
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {items.map((l) => (
                    <LeadCard
                      key={l.id}
                      l={l}
                      compact
                      agent={agentOf(l.assignedTo)}
                      selected={selectedId === l.id}
                      canEdit={data.canEdit}
                      wa={quickWhatsApp(l)}
                      onWhatsApp={quickSent}
                      onOpen={openLead}
                      onStage={requestStage}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Detalle */}
      <LeadDetailSheet
        leadId={selectedId}
        refreshKey={refreshKey}
        me={data?.me ?? ''}
        agents={agents}
        canAssign={!!data?.canAssign}
        canEdit={!!data?.canEdit}
        canDelete={!!data?.canDelete}
        canQuote={!!data?.canQuote}
        canSell={!!data?.canSell}
        agencyName={agencyName}
        onClose={closeLead}
        onChanged={(l) => (l ? replaceLead(l) : load())}
        onEdit={(l) => {
          setEditing(l);
          setFormOpen(true);
        }}
        onRequestStage={requestStage}
        onStartBooking={startBooking}
        onDelete={setDeleting}
      />

      <LeadFormDialog
        open={formOpen}
        lead={editing}
        me={data?.me ?? ''}
        canAssign={!!data?.canAssign}
        agents={agents}
        destinations={destinations}
        onClose={() => setFormOpen(false)}
        onSaved={(id) => {
          load();
          setRefreshKey((k) => k + 1);
          if (!editing) openLead(id);
        }}
      />

      <LostDialog lead={losing} onClose={() => setLosing(null)} onConfirm={confirmLost} />

      <WonDialog
        lead={winning}
        canSell={!!data?.canSell}
        onClose={() => setWinning(null)}
        onRegisterSale={async () => {
          if (!winning) return;
          await startBooking(winning, 'sale');
          setWinning(null);
        }}
        onMarkOnly={async () => {
          if (!winning) return;
          try {
            await patchLead(winning, { stage: 'WON' }, '¡Vendido! 🎉');
            setWinning(null);
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar a {deleting?.fullName}?</AlertDialogTitle>
            <AlertDialogDescription>
              Se borra el prospecto y su línea de tiempo. Sus cotizaciones y ventas se conservan. Si solo no compró, mejor márcalo como <b>Perdido</b>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-red-600 hover:bg-red-700">
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ─── Tarjeta de prospecto (tablero y lista) ───
function LeadCard({
  l,
  compact = false,
  agent,
  selected,
  canEdit,
  wa,
  onWhatsApp,
  onOpen,
  onStage,
}: {
  l: LeadListItem;
  compact?: boolean;
  agent: LeadAgent | undefined;
  selected: boolean;
  canEdit: boolean;
  wa: string | null;
  onWhatsApp: (lead: LeadListItem) => void;
  onOpen: (id: string) => void;
  onStage: (lead: LeadListItem, stage: LeadStage) => void;
}) {
  const summary = travelSummary(l);
  const open = (OPEN_STAGES as string[]).includes(l.stage);
  return (
    <div
      role="button"
      tabIndex={0}
      draggable={canEdit && !compact}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', l.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => onOpen(l.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen(l.id);
      }}
      className={cn(
        'group relative cursor-pointer rounded-xl border bg-card p-3 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
        selected && 'border-primary ring-1 ring-primary'
      )}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{l.fullName}</p>
          <p className="truncate text-[11px] text-muted-foreground">{summary || 'Sin datos del viaje'}</p>
        </div>
        {canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                onClick={(e) => e.stopPropagation()}
                className="-mr-1 -mt-1 rounded-md p-1 text-muted-foreground opacity-60 hover:bg-muted hover:opacity-100"
                aria-label="Mover de etapa"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuLabel className="text-xs">Mover a</DropdownMenuLabel>
              {STAGE_ORDER.filter((st) => st !== l.stage).map((st) => (
                <DropdownMenuItem key={st} onClick={() => onStage(l, st)}>
                  <span className={cn('mr-2 h-2 w-2 rounded-full', LEAD_STAGES[st].dot)} />
                  {LEAD_STAGES[st].label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {compact && <StagePill stage={l.stage} />}
        <SourceChip source={l.source} />
        {l.quotes > 0 && <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-700 dark:text-violet-300">{l.quotes} cotiz.</span>}
        {open && <NextActionChip at={l.nextActionAt} note={compact ? l.nextActionNote : null} />}
      </div>
      <div className="mt-2.5 flex items-center gap-2">
        <UserAvatar name={agent?.name ?? '?'} src={agent?.avatar} className={cn('h-6 w-6 text-[10px]', !l.assignedTo && 'opacity-40')} />
        <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
          {l.assignedTo ? (agent?.name ?? '') : 'Sin asignar'} · {relTime(l.lastActivityAt)}
        </span>
        {l.amount != null && <span className="text-xs font-bold tabular-nums">{money(l.amount)}</span>}
        {wa && open && (
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.stopPropagation();
              onWhatsApp(l);
            }}
            title="Escribir por WhatsApp"
            aria-label="Escribir por WhatsApp"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm transition-transform hover:scale-110"
          >
            <MessageCircle className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
    </div>
  );
}

export default function LeadsPageRoute() {
  return (
    <Suspense fallback={<RowsSkeleton rows={5} />}>
      <LeadsPage />
    </Suspense>
  );
}
