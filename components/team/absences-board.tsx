'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, Loader2, Lock, Plus, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { PageHeader } from '@/components/page-header';
import { useRealtimeEvent } from '@/components/realtime-provider';
import { AbsenceRequestDialog } from '@/components/team/absence-request-dialog';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { ABSENCE_PLAN_ITEM } from '@/lib/plans';
import {
  ABSENCE_KINDS,
  ABSENCE_STATUS,
  WEEKDAY_SHORT,
  daysLabel,
  rangeLabel,
  type AbsenceDTO,
  type AbsenceKind,
  type TeamMemberDTO,
} from '@/lib/team-absence';
import { DayInput } from '@/components/ui/day-input';

interface Summary {
  enabled: boolean;
  isApprover: boolean;
  me: string;
  members?: TeamMemberDTO[];
  outToday?: { id: string; name: string; avatar: string | null; kind: AbsenceKind; label: string; until: string }[];
  workDays?: number[];
  pendingCount?: number;
}
type Tab = 'mine' | 'pending' | 'team' | 'all';

const TONE: Record<string, string> = {
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  red: 'bg-red-500/15 text-red-700 dark:text-red-400',
  slate: 'bg-muted text-muted-foreground',
};
const longDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function AbsencesBoard() {
  const router = useRouter();
  const params = useSearchParams();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [tab, setTab] = useState<Tab>('mine');
  const [lists, setLists] = useState<Partial<Record<Tab, AbsenceDTO[]>>>({});
  const [requestOpen, setRequestOpen] = useState(false);
  const [detail, setDetail] = useState<AbsenceDTO | null>(null);

  const loadSummary = useCallback(async () => {
    const res = await fetch('/api/team');
    if (res.ok) setSummary(await res.json());
  }, []);
  const loadList = useCallback(async (t: Tab) => {
    if (t === 'team') return;
    const res = await fetch(`/api/team/absences?view=${t}`);
    if (res.ok) {
      const d = await res.json();
      setLists((p) => ({ ...p, [t]: d.absences }));
    }
  }, []);
  const reload = useCallback(() => {
    void loadSummary();
    void loadList(tab);
  }, [loadSummary, loadList, tab]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);
  useEffect(() => {
    if (summary?.enabled) void loadList(tab);
  }, [summary?.enabled, tab, loadList]);
  // Quien aprueba entra directo a lo pendiente si hay algo
  useEffect(() => {
    if (summary?.isApprover && (summary.pendingCount ?? 0) > 0) setTab((t) => (t === 'mine' ? 'pending' : t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary?.isApprover]);

  // En vivo: otra persona pidio, aprobo o cancelo
  useRealtimeEvent<{ entity: string }>('data-changed', (e) => {
    if (e.entity === 'absences') reload();
  });

  // Abrir desde un aviso (?ver=ID)
  const ver = params.get('ver');
  useEffect(() => {
    if (!ver) return;
    fetch(`/api/team/absences/${encodeURIComponent(ver)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.absence && setDetail(d.absence))
      .catch(() => {});
    router.replace('/team/absences', { scroll: false });
  }, [ver, router]);

  if (!summary) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!summary.enabled) {
    return (
      <div className="space-y-4">
        <PageHeader title="Vacaciones y permisos" description="Solicitudes, aprobaciones y saldo de vacaciones según la ley" />
        <div className="mx-auto max-w-lg rounded-2xl border bg-card p-8 text-center shadow-sm">
          <Lock className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <h2 className="text-lg font-semibold">No viene en tu plan</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Tu equipo pide vacaciones y permisos desde aquí, tú apruebas con un toque y el sistema lleva el saldo de cada quien según la Ley Federal del Trabajo.
          </p>
          <Button asChild className="mt-4">
            <Link href={`/mejorar?modulo=${ABSENCE_PLAN_ITEM}`}>
              <Sparkles className="mr-1.5 h-4 w-4" /> Mejorar mi plan
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const members = summary.members ?? [];
  const mine = members.find((m) => m.id === summary.me);
  const tabs: { key: Tab; label: string; badge?: number }[] = [
    { key: 'mine', label: 'Mis solicitudes' },
    ...(summary.isApprover
      ? [
          { key: 'pending' as Tab, label: 'Por aprobar', badge: summary.pendingCount },
          { key: 'team' as Tab, label: 'Saldos del equipo' },
          { key: 'all' as Tab, label: 'Historial' },
        ]
      : []),
  ];

  // Cambio inmediato en pantalla; si el servidor no acepta, se regresa
  const decide = async (a: AbsenceDTO, action: 'approve' | 'reject' | 'cancel', note: string | null) => {
    const status = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'CANCELLED';
    const before = lists;
    setLists((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, (v ?? []).map((x) => (x.id === a.id ? { ...x, status, canDecide: false } : x))])));
    setDetail(null);
    const res = await fetch(`/api/team/absences/${a.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, note }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setLists(before);
      return toast.error(d.error || 'No se pudo guardar');
    }
    toast.success(action === 'approve' ? 'Aprobada ✅' : action === 'reject' ? 'Rechazada' : 'Cancelada');
    reload();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Vacaciones y permisos"
        description="Pide días, aprueba y lleva el saldo de vacaciones de cada quien según la ley"
        actions={
          <Button onClick={() => setRequestOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> {summary.isApprover ? 'Nueva' : 'Pedir días'}
          </Button>
        }
      />

      <div className="grid gap-3 md:grid-cols-[1.3fr_1fr]">
        {/* Mi saldo */}
        <section className="rounded-2xl border bg-card p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Mis vacaciones</p>
          {mine?.balance.hasHireDate ? (
            <>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-4xl font-bold tabular-nums">{mine.balance.available % 1 === 0 ? mine.balance.available : mine.balance.available.toFixed(1)}</span>
                <span className="text-sm text-muted-foreground">{mine.balance.available === 1 ? 'día disponible' : 'días disponibles'}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {mine.balance.years < 1
                  ? `Tu primer año se cumple el ${longDate(mine.balance.nextAnniversary!)}: desde ahí te tocan ${mine.balance.nextDays} días.`
                  : `${mine.balance.entitled} por ley (${mine.balance.years} ${mine.balance.years === 1 ? 'año' : 'años'})${mine.balance.adjust ? ` ${mine.balance.adjust > 0 ? '+' : '−'} ${Math.abs(mine.balance.adjust)} de ajuste` : ''} · usados ${mine.balance.used}${mine.balance.pending ? ` · ${mine.balance.pending} por aprobar` : ''}`}
              </p>
              {mine.balance.years >= 1 && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  El {longDate(mine.balance.nextAnniversary!)} te tocarán {mine.balance.nextDays} días.
                </p>
              )}
            </>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Aún no está tu fecha de ingreso. {summary.isApprover ? 'Agrégala en «Saldos del equipo».' : 'Pídele a tu administrador que la registre para ver tu saldo.'}</p>
          )}
          {mine && <MyBirthday member={mine} />}
        </section>

        {/* Fuera hoy */}
        <section className="rounded-2xl border bg-card p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Fuera hoy</p>
          {(summary.outToday ?? []).length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Todo el equipo está en la oficina. 🙌</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {summary.outToday!.map((o) => (
                <li key={o.id} className="flex items-center gap-2 text-sm">
                  <span>{ABSENCE_KINDS[o.kind].emoji}</span>
                  <span className="min-w-0 flex-1 truncate">
                    <b className="font-medium">{o.name}</b> {o.label}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">hasta el {rangeLabel(o.until, o.until)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {tabs.length > 1 && (
        <div className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1 shadow-sm">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition-colors',
                tab === t.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              {t.label}
              {!!t.badge && <span className={cn('rounded-full px-1.5 text-xs font-semibold', tab === t.key ? 'bg-primary-foreground/20' : 'bg-amber-500/20 text-amber-700 dark:text-amber-400')}>{t.badge}</span>}
            </button>
          ))}
        </div>
      )}

      {tab === 'team' ? (
        <TeamBalances members={members} workDays={summary.workDays ?? []} onChanged={reload} />
      ) : (
        <AbsenceList items={lists[tab]} showPerson={tab !== 'mine'} onOpen={setDetail} onDecide={decide} empty={tab === 'pending' ? 'Nada por aprobar. 🎉' : 'Aún no hay solicitudes.'} />
      )}

      <AbsenceRequestDialog
        open={requestOpen}
        onOpenChange={setRequestOpen}
        me={summary.me}
        members={members}
        isApprover={summary.isApprover}
        workDays={summary.workDays ?? []}
        onSaved={reload}
      />
      <AbsenceDetail absence={detail} onClose={() => setDetail(null)} onDecide={decide} />
    </div>
  );
}

/** Cada quien pone su cumpleaños (sale en la Agenda del equipo). */
function MyBirthday({ member }: { member: TeamMemberDTO }) {
  const [value, setValue] = useState(member.birthDate ?? '');
  useEffect(() => setValue(member.birthDate ?? ''), [member.birthDate]);
  const save = async (v: string) => {
    if (v === (member.birthDate ?? '')) return;
    const res = await fetch(`/api/team/members/${member.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ birthDate: v || null }) });
    if (!res.ok) {
      setValue(member.birthDate ?? '');
      return toast.error('No se pudo guardar');
    }
    toast.success(v ? '¡Listo! Tu cumpleaños sale en la Agenda 🎂' : 'Cumpleaños quitado');
  };
  return (
    <div className="mt-3 flex items-center gap-2 border-t pt-3 text-xs text-muted-foreground">
      🎂 Mi cumpleaños
      <DayInput
        compact
        clearable
        fromYear={1930} toYear={new Date().getFullYear()}
        value={value}
        onChange={(v) => {
          setValue(v);
          save(v);
        }}
        className="h-8 w-[10.5rem] px-3 text-xs"
        aria-label="Mi cumpleaños"
      />
    </div>
  );
}

function StatusPill({ status }: { status: AbsenceDTO['status'] }) {
  const s = ABSENCE_STATUS[status];
  return <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', TONE[s.tone])}>{s.label}</span>;
}

function AbsenceList({
  items,
  showPerson,
  onOpen,
  onDecide,
  empty,
}: {
  items: AbsenceDTO[] | undefined;
  showPerson: boolean;
  onOpen: (a: AbsenceDTO) => void;
  onDecide: (a: AbsenceDTO, action: 'approve' | 'reject' | 'cancel', note: string | null) => void;
  empty: string;
}) {
  if (!items) {
    return (
      <div className="flex h-32 items-center justify-center rounded-2xl border bg-card">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (items.length === 0) return <p className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-sm">
      {items.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
          <button type="button" onClick={() => onOpen(a)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <span className="text-xl">{ABSENCE_KINDS[a.kind].emoji}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">
                {showPerson ? `${a.userName} · ` : ''}
                {ABSENCE_KINDS[a.kind].label}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {rangeLabel(a.startDay, a.endDay)} · {a.halfDay ? 'medio día' : daysLabel(a.days)}
                {a.reason ? ` · ${a.reason}` : ''}
              </span>
            </span>
          </button>
          <StatusPill status={a.status} />
          {a.canDecide && (
            <div className="flex gap-1.5">
              <Button size="sm" className="h-8 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => onDecide(a, 'approve', null)}>
                <Check className="mr-1 h-3.5 w-3.5" /> Aprobar
              </Button>
              <Button size="sm" variant="outline" className="h-8" onClick={() => onOpen(a)}>
                <X className="mr-1 h-3.5 w-3.5" /> Rechazar
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function AbsenceDetail({
  absence,
  onClose,
  onDecide,
}: {
  absence: AbsenceDTO | null;
  onClose: () => void;
  onDecide: (a: AbsenceDTO, action: 'approve' | 'reject' | 'cancel', note: string | null) => void;
}) {
  const [note, setNote] = useState('');
  useEffect(() => setNote(''), [absence?.id]);
  const a = absence;
  return (
    <Dialog open={!!a} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        {a && (
          <>
            <DialogHeader>
              <DialogTitle>
                {ABSENCE_KINDS[a.kind].emoji} {a.userName}
              </DialogTitle>
              <DialogDescription>
                {ABSENCE_KINDS[a.kind].label} · {rangeLabel(a.startDay, a.endDay)} · {a.halfDay ? 'medio día' : daysLabel(a.days)}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <StatusPill status={a.status} />
                {a.decidedByName && <span className="text-xs text-muted-foreground">por {a.decidedByName}</span>}
              </div>
              {a.reason && (
                <p className="rounded-xl bg-muted/50 p-3">
                  <span className="mb-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                    <Lock className="h-3 w-3" /> Motivo (privado)
                  </span>
                  {a.reason}
                </p>
              )}
              {a.decisionNote && <p className="text-muted-foreground">Nota: “{a.decisionNote}”</p>}
            </div>
            {a.canDecide && (
              <div className="space-y-2">
                <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Nota para la persona (opcional)" />
                <div className="flex gap-2">
                  <Button className="flex-1 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => onDecide(a, 'approve', note.trim() || null)}>
                    <Check className="mr-1.5 h-4 w-4" /> Aprobar
                  </Button>
                  <Button variant="outline" className="flex-1" onClick={() => onDecide(a, 'reject', note.trim() || null)}>
                    <X className="mr-1.5 h-4 w-4" /> Rechazar
                  </Button>
                </div>
              </div>
            )}
            {a.canCancel && !a.canDecide && (
              <Button variant="ghost" className="text-red-600 hover:bg-red-500/10 hover:text-red-700" onClick={() => onDecide(a, 'cancel', null)}>
                Cancelar solicitud
              </Button>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Saldos de todo el equipo: fecha de ingreso, ajuste y dias laborables (quien aprueba). */
function TeamBalances({ members, workDays, onChanged }: { members: TeamMemberDTO[]; workDays: number[]; onChanged: () => void }) {
  const [days, setDays] = useState(workDays);
  useEffect(() => setDays(workDays), [workDays]);

  const saveDays = async (next: number[]) => {
    if (!next.length) return toast.error('Elige al menos un día laborable');
    const before = days;
    setDays(next);
    const res = await fetch('/api/team', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workDays: next }) });
    if (!res.ok) {
      setDays(before);
      return toast.error('No se pudo guardar');
    }
    toast.success('Días laborables guardados');
  };

  const saveMember = async (id: string, data: Record<string, unknown>) => {
    const res = await fetch(`/api/team/members/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(d.error || 'No se pudo guardar');
    toast.success('Guardado');
    onChanged();
  };

  return (
    <div className="space-y-3">
      <section className="rounded-2xl border bg-card p-4 shadow-sm">
        <p className="text-sm font-medium">Días laborables de la agencia</p>
        <p className="mb-2 text-xs text-muted-foreground">Las vacaciones cuentan solo estos días (y nunca los feriados oficiales).</p>
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = days.includes(d);
            return (
              <button
                key={d}
                type="button"
                onClick={() => saveDays(on ? days.filter((x) => x !== d) : [...days, d].sort())}
                className={cn('w-12 rounded-lg border py-1.5 text-sm transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}
              >
                {WEEKDAY_SHORT[d]}
              </button>
            );
          })}
        </div>
      </section>

      <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-semibold">Persona</th>
              <th className="px-3 py-2 font-semibold">Ingresó</th>
              <th className="px-3 py-2 text-right font-semibold">Por ley</th>
              <th className="px-3 py-2 text-right font-semibold">Ajuste</th>
              <th className="px-3 py-2 text-right font-semibold">Usados</th>
              <th className="px-3 py-2 text-right font-semibold">Disponibles</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {members.map((m) => (
              <tr key={m.id}>
                <td className="px-3 py-2">
                  <p className="font-medium">{m.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {m.outToday ? `${ABSENCE_KINDS[m.outToday.kind].emoji} fuera hoy` : m.jobTitle || '—'}
                  </p>
                </td>
                <td className="px-3 py-2">
                  <DayInput
                    compact
                    clearable
                    fromYear={1980}
                    value={m.hireDate ?? ''}
                    className="h-8 w-[10.5rem] px-3 text-xs"
                    onChange={(v) => v !== (m.hireDate ?? '') && saveMember(m.id, { hireDate: v || null })}
                    aria-label="Ingresó el"
                  />
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{m.balance.hasHireDate ? m.balance.entitled : '—'}</td>
                <td className="px-3 py-2 text-right">
                  <Input
                    type="number"
                    step={0.5}
                    min={-60}
                    max={60}
                    defaultValue={m.vacationAdjust}
                    title="Días pendientes de antes (+) o ya tomados fuera del sistema (−)"
                    className="ml-auto h-8 w-20 text-right"
                    onBlur={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v !== m.vacationAdjust) void saveMember(m.id, { vacationAdjust: v });
                    }}
                  />
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{m.balance.used}{m.balance.pending ? <span className="text-xs text-amber-600"> +{m.balance.pending}</span> : null}</td>
                <td className={cn('px-3 py-2 text-right font-semibold tabular-nums', m.balance.available < 0 && 'text-red-600')}>{m.balance.hasHireDate ? m.balance.available : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Por ley (art. 76 LFT): 12 días al cumplir 1 año, +2 por año hasta 20 días a los 5 años, y después +2 cada 5 años. El saldo se reinicia en cada aniversario; usa el ajuste para días que quedaron pendientes.
      </p>
    </div>
  );
}
