'use client';

import { useEffect, useMemo, useState } from 'react';
import { Copy, ExternalLink, Loader2, Search, Trash2, Video, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
} from '@/components/ui/responsive-dialog';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { EVENT_KINDS, REMIND_OPTIONS, VISIBILITY, type AgendaEventDTO, type EventKind, type Visibility } from '@/lib/agenda';

interface Person {
  id: string;
  name: string;
  avatar: string | null;
  jobTitle: string | null;
}
interface People {
  team: Person[];
  suppliers: { id: string; name: string; phone: string }[];
  canClients: boolean;
}

let peopleCache: People | null = null;

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

interface FormState {
  title: string;
  kind: EventKind;
  allDay: boolean;
  day: string;
  endDay: string;
  start: string;
  end: string;
  meetingUrl: string;
  location: string;
  notes: string;
  visibility: Visibility;
  attendeeIds: string[];
  client: { id: string; name: string } | null;
  supplierId: string;
  remindMinutes: number | null;
}

function initialForm(event: AgendaEventDTO | null, day: string | null): FormState {
  if (event) {
    const s = new Date(event.startsAt);
    const e = new Date(event.endsAt);
    return {
      title: event.title,
      kind: event.kind,
      allDay: event.allDay,
      day: dayOf(s),
      endDay: dayOf(e),
      start: timeOf(s),
      end: timeOf(e),
      meetingUrl: event.meetingUrl ?? '',
      location: event.location ?? '',
      notes: event.notes ?? '',
      visibility: event.visibility,
      attendeeIds: event.attendeeIds,
      client: event.clientId ? { id: event.clientId, name: event.clientName ?? 'Cliente' } : null,
      supplierId: event.supplierId ?? '',
      remindMinutes: event.remindMinutes,
    };
  }
  // Nuevo: la siguiente media hora (o 10:00 si es otro dia)
  const now = new Date();
  const today = dayOf(now);
  const d = day ?? today;
  let startH = 10;
  let startM = 0;
  if (d === today) {
    const next = new Date(now.getTime() + 30 * 60_000);
    startH = next.getHours();
    startM = next.getMinutes() < 30 ? 30 : 0;
    if (startM === 0) startH = Math.min(23, startH + 1);
  }
  const endH = Math.min(23, startH + 1);
  return {
    title: '',
    kind: 'MEETING',
    allDay: false,
    day: d,
    endDay: d,
    start: `${pad(startH)}:${pad(startM)}`,
    end: `${pad(endH)}:${pad(startM)}`,
    meetingUrl: '',
    location: '',
    notes: '',
    visibility: 'INVITED',
    attendeeIds: [],
    client: null,
    supplierId: '',
    remindMinutes: 15,
  };
}

/** Texto de invitacion para mandar por WhatsApp o copiar. */
function inviteText(f: FormState, agency: string) {
  const when = new Date(`${f.day}T${f.allDay ? '12:00' : f.start}`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  return [
    `📅 *${f.title || 'Reunión'}*${agency ? ` · ${agency}` : ''}`,
    `🗓️ ${when[0].toUpperCase()}${when.slice(1)}${f.allDay ? '' : `, ${f.start} a ${f.end} h`}`,
    f.location ? `📍 ${f.location}` : '',
    f.meetingUrl ? `💻 Únete aquí: ${f.meetingUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function AgendaEventDialog({
  open,
  onOpenChange,
  event,
  day,
  isAdmin,
  agency,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** null = nuevo */
  event: AgendaEventDTO | null;
  /** Dia sugerido para uno nuevo (YYYY-MM-DD) */
  day: string | null;
  isAdmin: boolean;
  agency: string;
  onSaved: () => void;
}) {
  const [f, setF] = useState<FormState>(() => initialForm(event, day));
  const [people, setPeople] = useState<People | null>(peopleCache);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [clientQ, setClientQ] = useState('');
  const [clientHits, setClientHits] = useState<{ id: string; fullName: string; phone: string | null }[]>([]);
  const readOnly = !!event && !event.canEdit;
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    if (!open) return;
    setF(initialForm(event, day));
    setClientQ('');
    setClientHits([]);
    if (!peopleCache) {
      fetch('/api/agenda/people')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.team) {
            peopleCache = d;
            setPeople(d);
          }
        })
        .catch(() => {});
    }
  }, [open, event, day]);

  // Buscar cliente (con pausa para no pedir en cada tecla)
  useEffect(() => {
    const q = clientQ.trim();
    if (q.length < 2) return setClientHits([]);
    const t = setTimeout(() => {
      fetch(`/api/agenda/people?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setClientHits(d?.clients ?? []))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [clientQ]);

  const kinds = useMemo(() => (Object.keys(EVENT_KINDS) as EventKind[]).filter((k) => k !== 'DAY_OFF' || isAdmin || f.kind === 'DAY_OFF'), [isAdmin, f.kind]);
  const dayOff = f.kind === 'DAY_OFF';
  const allDay = dayOff || f.allDay;

  const save = async () => {
    const startsAt = new Date(`${f.day}T${allDay ? '00:00' : f.start}`);
    const endsAt = new Date(`${allDay ? f.endDay || f.day : f.day}T${allDay ? '23:59' : f.end}`);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) return toast.error('Revisa la fecha y la hora');
    if (endsAt < startsAt) return toast.error('La hora de fin debe ser después del inicio');
    setBusy('save');
    try {
      const body = {
        title: f.title,
        kind: f.kind,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        allDay,
        location: f.location || null,
        meetingUrl: f.meetingUrl || null,
        notes: f.notes || null,
        visibility: f.visibility,
        attendeeIds: f.attendeeIds,
        clientId: f.client?.id ?? null,
        supplierId: f.supplierId || null,
        remindMinutes: f.remindMinutes,
      };
      const res = await fetch(event ? `/api/agenda/events/${event.id}` : '/api/agenda/events', {
        method: event ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(d.error || 'No se pudo guardar');
      toast.success(event ? 'Evento actualizado' : 'Agregado a la agenda');
      onOpenChange(false);
      onSaved();
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!event) return;
    setBusy('delete');
    try {
      const res = await fetch(`/api/agenda/events/${event.id}`, { method: 'DELETE' });
      if (!res.ok) return toast.error('No se pudo borrar');
      toast.success('Evento borrado');
      onOpenChange(false);
      onSaved();
    } finally {
      setBusy(null);
    }
  };

  const supplier = people?.suppliers.find((s) => s.id === f.supplierId);
  const invite = inviteText(f, agency);
  const waPhone = supplier?.phone ?? clientHits.find((c) => c.id === f.client?.id)?.phone ?? null;
  const waHref = (() => {
    let digits = (waPhone ?? '').replace(/\D/g, '');
    if (digits.length === 10) digits = `52${digits}`;
    return `https://wa.me/${digits}?text=${encodeURIComponent(invite)}`;
  })();

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{event ? (readOnly ? f.title : 'Editar evento') : 'Nuevo en la agenda'}</DialogTitle>
          <DialogDescription>{readOnly ? 'Te invitaron a este evento.' : 'Reunión, evento, desayuno o un asueto de la agencia.'}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={readOnly || !!busy} className="space-y-4">
          <div className="grid gap-1.5">
            <Label htmlFor="ag-title">Título</Label>
            <Input id="ag-title" value={f.title} onChange={(e) => set('title', e.target.value)} maxLength={120} placeholder="Ej. Junta con mayorista" autoFocus={!event} />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {kinds.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => set('kind', k)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  f.kind === k ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'
                )}
              >
                {EVENT_KINDS[k].emoji} {EVENT_KINDS[k].label}
              </button>
            ))}
          </div>

          <div className="space-y-2 rounded-xl border p-3">
            {!dayOff && (
              <div className="flex items-center justify-between">
                <Label htmlFor="ag-allday" className="text-sm">Todo el día</Label>
                <Switch id="ag-allday" checked={f.allDay} onCheckedChange={(v) => set('allDay', v)} />
              </div>
            )}
            <div className={cn('grid gap-2', allDay ? 'grid-cols-2' : 'grid-cols-[1fr_auto_auto]')}>
              <Input type="date" value={f.day} onChange={(e) => setF((p) => ({ ...p, day: e.target.value, endDay: p.endDay < e.target.value ? e.target.value : p.endDay }))} aria-label="Fecha" />
              {allDay ? (
                <Input type="date" value={f.endDay} min={f.day} onChange={(e) => set('endDay', e.target.value)} aria-label="Hasta" />
              ) : (
                <>
                  <Input type="time" value={f.start} onChange={(e) => set('start', e.target.value)} aria-label="Inicio" className="w-[6.5rem]" />
                  <Input type="time" value={f.end} onChange={(e) => set('end', e.target.value)} aria-label="Fin" className="w-[6.5rem]" />
                </>
              )}
            </div>
          </div>

          {!dayOff && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="ag-url" className="flex items-center gap-1.5">
                  <Video className="h-3.5 w-3.5" /> Link de la reunión {f.kind !== 'VIRTUAL' && <span className="font-normal text-muted-foreground">(opcional)</span>}
                </Label>
                <div className="flex gap-2">
                  <Input id="ag-url" value={f.meetingUrl} onChange={(e) => set('meetingUrl', e.target.value)} placeholder="https://meet.google.com/… o Zoom / Teams" inputMode="url" />
                  {/^https:\/\//i.test(f.meetingUrl) && (
                    <Button asChild variant="outline" size="icon" type="button">
                      <a href={f.meetingUrl} target="_blank" rel="noopener noreferrer" aria-label="Abrir reunión">
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="ag-loc">Lugar <span className="font-normal text-muted-foreground">(opcional)</span></Label>
                <Input id="ag-loc" value={f.location} onChange={(e) => set('location', e.target.value)} maxLength={200} placeholder="Oficina, restaurante…" />
              </div>

              {people && people.team.length > 1 && (
                <div className="grid gap-1.5">
                  <Label>Invitar al equipo</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {people.team.map((p) => {
                      const on = f.attendeeIds.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => set('attendeeIds', on ? f.attendeeIds.filter((x) => x !== p.id) : [...f.attendeeIds, p.id])}
                          className={cn('rounded-full border px-3 py-1 text-xs transition-colors', on ? 'border-primary bg-primary/10 font-semibold text-primary' : 'hover:bg-muted')}
                        >
                          {p.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                {people?.canClients && (
                  <div className="relative grid gap-1.5">
                    <Label>Con un cliente</Label>
                    {f.client ? (
                      <div className="flex h-10 items-center justify-between rounded-md border px-3 text-sm">
                        <span className="truncate">{f.client.name}</span>
                        {!readOnly && (
                          <button type="button" onClick={() => set('client', null)} aria-label="Quitar cliente" className="text-muted-foreground hover:text-foreground">
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input value={clientQ} onChange={(e) => setClientQ(e.target.value)} placeholder="Buscar cliente" className="pl-9" />
                        {clientHits.length > 0 && (
                          <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-md">
                            {clientHits.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  set('client', { id: c.id, name: c.fullName });
                                  setClientQ('');
                                }}
                                className="block w-full truncate px-3 py-2 text-left text-sm hover:bg-muted"
                              >
                                {c.fullName}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {people && people.suppliers.length > 0 && (
                  <div className="grid gap-1.5">
                    <Label htmlFor="ag-sup">Con un proveedor</Label>
                    <select
                      id="ag-sup"
                      value={f.supplierId}
                      onChange={(e) => set('supplierId', e.target.value)}
                      className="h-10 rounded-md border bg-background px-3 text-sm"
                    >
                      <option value="">Ninguno</option>
                      {people.suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="ag-vis">Quién lo ve</Label>
                  <select id="ag-vis" value={f.visibility} onChange={(e) => set('visibility', e.target.value as Visibility)} className="h-10 rounded-md border bg-background px-3 text-sm">
                    {(Object.keys(VISIBILITY) as Visibility[]).map((v) => (
                      <option key={v} value={v}>
                        {VISIBILITY[v].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="ag-rem">Avisarme</Label>
                  <select
                    id="ag-rem"
                    value={f.remindMinutes ?? ''}
                    onChange={(e) => set('remindMinutes', e.target.value === '' ? null : Number(e.target.value))}
                    className="h-10 rounded-md border bg-background px-3 text-sm"
                  >
                    {REMIND_OPTIONS.map((o) => (
                      <option key={o.label} value={o.value ?? ''}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          )}

          <div className="grid gap-1.5">
            <Label htmlFor="ag-notes">Notas <span className="font-normal text-muted-foreground">(opcional)</span></Label>
            <Textarea id="ag-notes" value={f.notes} onChange={(e) => set('notes', e.target.value)} maxLength={2000} rows={2} />
          </div>
        </fieldset>

        {!dayOff && (f.client || f.supplierId || f.meetingUrl) && (
          <div className="flex flex-wrap gap-2 rounded-xl bg-muted/50 p-3">
            <p className="w-full text-xs text-muted-foreground">Mándale la invitación:</p>
            <Button asChild size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700">
              <a href={waHref} target="_blank" rel="noopener noreferrer">
                WhatsApp
              </a>
            </Button>
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={() => navigator.clipboard?.writeText(invite).then(() => toast.success('Invitación copiada'))}
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" /> Copiar
            </Button>
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          {event?.canEdit && (
            <Button variant="ghost" className="text-red-600 hover:bg-red-500/10 hover:text-red-700" onClick={remove} disabled={!!busy}>
              {busy === 'delete' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            </Button>
          )}
          {f.meetingUrl && /^https:\/\//i.test(f.meetingUrl) && readOnly && (
            <Button asChild className="flex-1">
              <a href={f.meetingUrl} target="_blank" rel="noopener noreferrer">
                <Video className="mr-1.5 h-4 w-4" /> Entrar a la reunión
              </a>
            </Button>
          )}
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={!!busy}>
              {readOnly ? 'Cerrar' : 'Cancelar'}
            </Button>
            {!readOnly && (
              <Button onClick={save} disabled={!!busy || !f.title.trim()}>
                {busy === 'save' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Guardar
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
