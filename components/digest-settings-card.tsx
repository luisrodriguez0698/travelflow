'use client';

import { useEffect, useState } from 'react';
import { CalendarClock, Clock, Loader2, Mail, Send } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SaveButton } from '@/components/ui/save-button';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DIGEST_SECTIONS, WEEK_DAYS, formatHour, nextDigestSend, type DigestAudience, type DigestSchedule } from '@/lib/digest-sections';

interface Setting extends DigestSchedule {
  enabled: boolean;
  weekly: boolean;
  monthly: boolean;
  sections: string[];
  audience: DigestAudience;
  recipientIds: string[];
}

interface Member {
  id: string;
  name: string;
  email: string;
  roleName: string;
}

const AUDIENCES: { value: DigestAudience; label: string; hint: string }[] = [
  { value: 'ADMINS', label: 'Solo quienes administran', hint: 'Personas con permiso de Configuración' },
  { value: 'ALL', label: 'Todo el equipo', hint: 'Cada quien ve solo lo que su rol permite' },
  { value: 'CUSTOM', label: 'Elegir personas', hint: 'Tú decides quién lo recibe' },
];

// Lunes primero, como en el calendario de Mexico
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const HOURS = Array.from({ length: 24 }, (_, h) => h);

const nextLabel = (d: Date, hour: number) =>
  `${new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Mexico_City' }).format(d)}, ${formatHour(hour)}`;

/** Resumen por correo: activar, cuando sale, que incluye y a quien le llega. */
export function DigestSettingsCard({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void } = {}) {
  const [s, setS] = useState<Setting | null>(null);
  const [snapshot, setSnapshot] = useState('');
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const dirty = !!s && JSON.stringify(s) !== snapshot;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  const [team, setTeam] = useState<Member[]>([]);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    fetch('/api/settings/digest')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setS(d.setting);
        setSnapshot(JSON.stringify(d.setting));
        setTeam(d.team);
      })
      .catch(() => toast.error('No se pudo cargar el resumen por correo'));
  }, []);

  if (!s) {
    return (
      <Card className="flex justify-center p-6">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </Card>
    );
  }

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const save = async (next: Setting) => {
    setSaving(true);
    try {
      const res = await fetch('/api/settings/digest', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      setS(next);
      setSnapshot(JSON.stringify(next));
      setSavedAt(Date.now());
      toast.success('Resumen por correo guardado');
    } finally {
      setSaving(false);
    }
  };

  const preview = async () => {
    setSending(true);
    try {
      const res = await fetch('/api/settings/digest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sections: s.sections }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo enviar');
      toast.success('Te enviamos una prueba a tu correo');
    } finally {
      setSending(false);
    }
  };

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <Mail className="h-5 w-5 text-blue-500" /> Resumen por correo
          </h2>
          <p className="text-sm text-muted-foreground">Un correo con cómo va la agencia: ventas, cobros, salidas y más.</p>
        </div>
        <Switch checked={s.enabled} onCheckedChange={(v) => setS({ ...s, enabled: v })} aria-label="Activar resumen por correo" />
      </div>

      <div className={cn('space-y-5', !s.enabled && 'pointer-events-none opacity-50')}>
        <div className="space-y-3">
          <Label>¿Cuándo sale?</Label>
          <div className="grid gap-3 md:grid-cols-2">
            {/* Semanal: que dia de la semana */}
            <div className={cn('space-y-3 rounded-xl border p-3', s.weekly && 'border-blue-500/50 bg-blue-500/5')}>
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox checked={s.weekly} onCheckedChange={(v) => setS({ ...s, weekly: v === true })} /> Cada semana
              </label>
              <div className={cn('flex flex-wrap gap-1.5', !s.weekly && 'pointer-events-none opacity-40')}>
                {WEEK_ORDER.map((d) => (
                  <button
                    key={d}
                    type="button"
                    title={WEEK_DAYS[d]}
                    onClick={() => setS({ ...s, weekDay: d })}
                    className={cn(
                      'h-9 w-11 rounded-lg border text-xs font-semibold transition',
                      s.weekDay === d ? 'border-blue-500 bg-blue-500 text-white shadow' : 'hover:bg-muted'
                    )}
                  >
                    {WEEK_DAYS[d].slice(0, 3)}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Incluye los 7 días anteriores al envío.</p>
            </div>

            {/* Mensual: que dia del mes (calendario) */}
            <div className={cn('space-y-3 rounded-xl border p-3', s.monthly && 'border-blue-500/50 bg-blue-500/5')}>
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox checked={s.monthly} onCheckedChange={(v) => setS({ ...s, monthly: v === true })} /> Cada mes
              </label>
              <div className={cn('grid grid-cols-7 gap-1', !s.monthly && 'pointer-events-none opacity-40')}>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setS({ ...s, monthDay: d })}
                    className={cn(
                      'h-8 rounded-md text-xs font-medium tabular-nums transition',
                      s.monthDay === d ? 'bg-blue-500 font-bold text-white shadow' : 'hover:bg-muted'
                    )}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Incluye el mes anterior completo. Hasta el día 28 para que salga todos los meses.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5 text-sm">
              <Clock className="h-4 w-4 text-muted-foreground" /> Hora de envío
            </span>
            <Select value={String(s.sendHour)} onValueChange={(v) => setS({ ...s, sendHour: Number(v) })}>
              <SelectTrigger className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {HOURS.map((h) => (
                  <SelectItem key={h} value={String(h)}>
                    {formatHour(h)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">Hora del centro de México</span>
          </div>

          {s.enabled && (s.weekly || s.monthly) && (
            <div className="space-y-1 rounded-lg bg-muted/50 px-3 py-2 text-sm">
              {s.weekly && (
                <p className="flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 shrink-0 text-blue-500" />
                  <span>
                    Próximo semanal: <b className="capitalize">{nextLabel(nextDigestSend('weekly', s), s.sendHour)}</b>
                  </span>
                </p>
              )}
              {s.monthly && (
                <p className="flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 shrink-0 text-blue-500" />
                  <span>
                    Próximo mensual: <b className="capitalize">{nextLabel(nextDigestSend('monthly', s), s.sendHour)}</b>
                  </span>
                </p>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Label>¿Qué incluye?</Label>
          <div className="grid gap-2 sm:grid-cols-2">
            {DIGEST_SECTIONS.map((sec) => (
              <label key={sec.key} className="flex items-start gap-2 rounded-lg border p-2.5 text-sm hover:bg-muted/40">
                <Checkbox className="mt-0.5" checked={s.sections.includes(sec.key)} onCheckedChange={() => setS({ ...s, sections: toggle(s.sections, sec.key) })} />
                <span>
                  <span className="font-medium">{sec.label}</span>
                  <span className="block text-xs text-muted-foreground">{sec.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Label>¿A quién le llega?</Label>
          <div className="grid gap-2 sm:grid-cols-3">
            {AUDIENCES.map((a) => (
              <button
                key={a.value}
                type="button"
                onClick={() => setS({ ...s, audience: a.value })}
                className={cn('rounded-lg border p-2.5 text-left text-sm transition', s.audience === a.value ? 'border-blue-500 bg-blue-500/10' : 'hover:bg-muted/40')}
              >
                <span className="font-medium">{a.label}</span>
                <span className="block text-xs text-muted-foreground">{a.hint}</span>
              </button>
            ))}
          </div>
          {s.audience === 'CUSTOM' && (
            <div className="grid max-h-60 gap-1 overflow-y-auto rounded-lg border p-2 sm:grid-cols-2">
              {team.map((m) => (
                <label key={m.id} className="flex items-center gap-2 rounded p-1.5 text-sm hover:bg-muted/40">
                  <Checkbox checked={s.recipientIds.includes(m.id)} onCheckedChange={() => setS({ ...s, recipientIds: toggle(s.recipientIds, m.id) })} />
                  <span className="min-w-0">
                    <span className="block truncate">{m.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{m.roleName}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Cada persona recibe solo los apartados que su rol puede ver; si su rol es de «solo lo suyo», ve solo sus ventas y prospectos.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <SaveButton onClick={() => save(s)} saving={saving} savedAt={savedAt} disabled={!dirty} />
        <Button variant="outline" onClick={preview} disabled={sending || s.sections.length === 0}>
          {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
          Enviarme una prueba
        </Button>
      </div>
    </Card>
  );
}
