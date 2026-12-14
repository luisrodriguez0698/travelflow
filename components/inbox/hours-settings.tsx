'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Clock, Loader2, Moon, Shuffle, Sun, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { awayMessage, DAY_NAMES, DEFAULT_HOURS, TIMEZONES, type DayHours } from '@/lib/inbox-hours';
import type { InboxSettingsDTO } from '@/lib/inbox-settings';

interface Data {
  settings: InboxSettingsDTO;
  openNow: boolean;
  nextOpening: string | null;
  team: { id: string; name: string }[];
  canManage: boolean;
}

// Lunes primero, como se lee un horario
const ORDER = [1, 2, 3, 4, 5, 6, 0];

export function HoursSettings() {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<InboxSettingsDTO | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/inbox/hours', { cache: 'no-store' })
      .then((r) => r.json().then((b) => ({ ok: r.ok, b })))
      .then(({ ok, b }) => {
        if (!ok) throw new Error(b?.error ?? 'No se pudo cargar el horario');
        setData(b);
        setForm(b.settings);
      })
      .catch((e) => toast.error((e as Error).message));
  }, []);

  const dirty = useMemo(() => !!data && !!form && JSON.stringify(form) !== JSON.stringify(data.settings), [data, form]);
  const preview = useMemo(() => (form ? awayMessage(form.awayText, form.hours, form.timezone) : ''), [form]);

  if (!data || !form) {
    return (
      <Card className="flex h-40 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </Card>
    );
  }

  const ro = !data.canManage;
  const set = (patch: Partial<InboxSettingsDTO>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const setDay = (day: number, patch: Partial<DayHours>) => set({ hours: form.hours.map((h) => (h.day === day ? { ...h, ...patch } : h)) });
  const inPool = (id: string) => form.assignPool.includes(id);
  const move = (id: string, dir: -1 | 1) => {
    const list = [...form.assignPool];
    const i = list.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    set({ assignPool: list });
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/inbox/hours', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const b = await res.json().catch(() => null);
      if (!res.ok) throw new Error(b?.error ?? 'No se pudo guardar');
      setData((d) => (d ? { ...d, settings: b.settings, openNow: b.openNow, nextOpening: b.nextOpening } : d));
      setForm(b.settings);
      toast.success('Horario y reparto guardados');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="space-y-6 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Horario y reparto de chats</h2>
          <p className="text-sm text-muted-foreground">Responde solo fuera de horario y reparte los chats nuevos de Facebook e Instagram entre tu equipo.</p>
        </div>
        {data.settings.hoursEnabled && (
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold',
              data.openNow ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-slate-500/10 text-slate-700 dark:text-slate-300'
            )}
          >
            {data.openNow ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            {data.openNow ? 'Abierto ahora' : `Cerrado · abre ${data.nextOpening ?? '—'}`}
          </span>
        )}
      </div>

      {/* ── Horario ── */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="hours-on" className="flex items-center gap-2 text-sm font-medium">
            <Clock className="h-4 w-4 text-primary" /> Respuesta automática fuera de horario
          </Label>
          <Switch id="hours-on" checked={form.hoursEnabled} onCheckedChange={(v) => set({ hoursEnabled: v })} disabled={ro} />
        </div>

        <div className={cn('space-y-3 transition-opacity', !form.hoursEnabled && 'pointer-events-none opacity-50')}>
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label className="text-xs text-muted-foreground">Zona horaria</Label>
            <Select value={form.timezone} onValueChange={(v) => set({ timezone: v })} disabled={ro}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIMEZONES.map(([tz, label]) => (
                  <SelectItem key={tz} value={tz}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="divide-y rounded-xl border">
            {ORDER.map((d) => {
              const h = form.hours.find((x) => x.day === d) ?? DEFAULT_HOURS[d];
              return (
                <div key={d} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
                  <span className="w-24 text-sm font-medium">{DAY_NAMES[d]}</span>
                  <Switch checked={!h.closed} onCheckedChange={(v) => setDay(d, { closed: !v })} disabled={ro} aria-label={`Abre el ${DAY_NAMES[d]}`} />
                  {h.closed ? (
                    <span className="text-sm text-muted-foreground">Cerrado</span>
                  ) : (
                    <span className="flex items-center gap-1.5 text-sm">
                      <input type="time" value={h.open} onChange={(e) => setDay(d, { open: e.target.value })} disabled={ro} className="h-8 rounded-md border bg-background px-2 text-base tabular-nums sm:text-sm" />
                      <span className="text-muted-foreground">a</span>
                      <input type="time" value={h.close} onChange={(e) => setDay(d, { close: e.target.value })} disabled={ro} className="h-8 rounded-md border bg-background px-2 text-base tabular-nums sm:text-sm" />
                      {h.close <= h.open && <span className="text-xs text-red-600">revisa las horas</span>}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid gap-1.5">
            <Label className="text-xs text-muted-foreground">
              Mensaje fuera de horario · usa <code className="rounded bg-muted px-1">{'{abre}'}</code> para decir cuándo vuelven
            </Label>
            <Textarea value={form.awayText} onChange={(e) => set({ awayText: e.target.value })} maxLength={1000} rows={3} disabled={ro} className="text-base sm:text-sm" />
            <div className="rounded-xl bg-[#dcf8e6] px-3 py-2 text-sm dark:bg-emerald-900/40">
              <p className="mb-0.5 text-[11px] font-semibold text-violet-700 dark:text-violet-300">Así le llega ahora mismo</p>
              <p className="whitespace-pre-wrap">{preview}</p>
            </div>
            <p className="text-[11px] text-muted-foreground">Se manda una sola vez cada 12 h por chat (no en cada mensaje) y en ese caso sustituye a la bienvenida. Aplica a todos los canales.</p>
          </div>
        </div>
      </section>

      {/* ── Reparto ── */}
      <section className="space-y-3 border-t pt-5">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="rr-on" className="flex items-center gap-2 text-sm font-medium">
            <Shuffle className="h-4 w-4 text-primary" /> Repartir chats nuevos por turnos
          </Label>
          <Switch id="rr-on" checked={form.autoAssign === 'ROUND_ROBIN'} onCheckedChange={(v) => set({ autoAssign: v ? 'ROUND_ROBIN' : 'OFF' })} disabled={ro} />
        </div>
        <p className="text-xs text-muted-foreground">
          Cada chat nuevo de Facebook, Instagram o el WhatsApp de la agencia se le asigna al siguiente en la lista, y le llega aviso. Los WhatsApp personales siempre son de su dueño.
        </p>
        <div className={cn('grid gap-3 transition-opacity md:grid-cols-2', form.autoAssign !== 'ROUND_ROBIN' && 'pointer-events-none opacity-50')}>
          <div className="rounded-xl border">
            <p className="border-b px-3 py-2 text-xs font-semibold text-muted-foreground">En el reparto (en este orden)</p>
            {form.assignPool.length === 0 && <p className="px-3 py-4 text-center text-xs text-muted-foreground">Agrega a alguien de la derecha</p>}
            {form.assignPool.map((id, i) => {
              const u = data.team.find((x) => x.id === id);
              if (!u) return null;
              return (
                <div key={id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                  <span className="w-5 text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{u.name}</span>
                  {!ro && (
                    <>
                      <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => move(id, -1)} disabled={i === 0} aria-label="Subir">
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => move(id, 1)} disabled={i === form.assignPool.length - 1} aria-label="Bajar">
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" onClick={() => set({ assignPool: form.assignPool.filter((x) => x !== id) })} aria-label="Quitar">
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <div className="rounded-xl border">
            <p className="border-b px-3 py-2 text-xs font-semibold text-muted-foreground">Equipo</p>
            <div className="max-h-56 overflow-y-auto">
              {data.team
                .filter((u) => !inPool(u.id))
                .map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    disabled={ro}
                    onClick={() => set({ assignPool: [...form.assignPool, u.id] })}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-sm transition hover:bg-muted"
                  >
                    <span className="truncate">{u.name}</span>
                    <span className="text-xs font-medium text-primary">Agregar</span>
                  </button>
                ))}
              {data.team.every((u) => inPool(u.id)) && <p className="px-3 py-4 text-center text-xs text-muted-foreground">Todo el equipo está en el reparto</p>}
            </div>
          </div>
        </div>
      </section>

      {data.canManage ? (
        <div className="flex justify-end gap-2">
          {dirty && (
            <Button variant="ghost" onClick={() => setForm(data.settings)} disabled={saving}>
              Descartar
            </Button>
          )}
          <Button onClick={save} disabled={!dirty || saving}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Guardar
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Solo quien administra la agencia puede cambiar el horario y el reparto.</p>
      )}
    </Card>
  );
}
