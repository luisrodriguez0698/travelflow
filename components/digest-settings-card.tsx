'use client';

import { useEffect, useState } from 'react';
import { Loader2, Mail, Send } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { DIGEST_SECTIONS, type DigestAudience } from '@/lib/digest-sections';

interface Setting {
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

/** Resumen por correo: activar, cada cuanto, que incluye y a quien le llega. */
export function DigestSettingsCard() {
  const [s, setS] = useState<Setting | null>(null);
  const [team, setTeam] = useState<Member[]>([]);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    fetch('/api/settings/digest')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setS(d.setting);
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
        <div className="space-y-2">
          <Label>¿Cada cuánto?</Label>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={s.weekly} onCheckedChange={(v) => setS({ ...s, weekly: v === true })} /> Cada lunes (semana anterior)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={s.monthly} onCheckedChange={(v) => setS({ ...s, monthly: v === true })} /> El día 1 (mes anterior)
            </label>
          </div>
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
        <Button onClick={() => save(s)} disabled={saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Guardar
        </Button>
        <Button variant="outline" onClick={preview} disabled={sending || s.sections.length === 0}>
          {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
          Enviarme una prueba
        </Button>
      </div>
    </Card>
  );
}
