'use client';

import { useState } from 'react';
import { Loader2, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/lib/toast';
import type { Announcement, AnnouncementLevel } from '@/lib/announcement';
import { AnnouncementBar } from '@/components/announcement-banner';

// Horas para quitar el aviso, cada 30 minutos ("23:30" -> "11:30 p. m.")
const pad = (n: number) => String(n).padStart(2, '0');
const TIMES = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  const m = i % 2 ? 30 : 0;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return { value: `${pad(h)}:${pad(m)}`, label: `${h12}:${pad(m)} ${h < 12 ? 'a. m.' : 'p. m.'}` };
});

/** Fecha (dia) + hora local -> ISO */
function combine(day: Date | null, time: string): string | null {
  if (!day) return null;
  const [h, m] = time.split(':').map(Number);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}

/** Aviso que ven todas las agencias arriba del sistema (mantenimiento, novedades). */
export function AnnouncementForm({ initial }: { initial: Announcement | null }) {
  const [text, setText] = useState(initial?.text ?? '');
  const [level, setLevel] = useState<AnnouncementLevel>(initial?.level ?? 'info');
  const initialEnd = initial?.endsAt ? new Date(initial.endsAt) : null;
  const [endDay, setEndDay] = useState<Date | null>(initialEnd);
  const [endTime, setEndTime] = useState(initialEnd ? `${pad(initialEnd.getHours())}:${initialEnd.getMinutes() >= 30 ? '30' : '00'}` : '23:30');
  const [live, setLive] = useState(Boolean(initial));
  const [saving, setSaving] = useState(false);

  const save = async (clear = false) => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/announcement', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clear ? null : text.trim() || null, level, endsAt: clear ? null : combine(endDay, endTime) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      if (clear) setText('');
      setLive(!clear && Boolean(text.trim()));
      toast.success(clear || !text.trim() ? 'Aviso quitado' : 'Aviso publicado para todas las agencias');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-3">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Megaphone className="h-5 w-5 text-primary" /> Aviso para todas las agencias
        </h2>
        <p className="text-sm text-muted-foreground">Sale arriba en el sistema de cada agencia. Úsalo para mantenimientos o novedades importantes. Cada quien lo puede cerrar.</p>
      </div>
      <div className="space-y-4 rounded-2xl border bg-card p-5">
        <div className="space-y-1.5">
          <Label>Texto</Label>
          <Textarea rows={2} maxLength={280} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ej.: Hoy a las 11 p. m. haremos mantenimiento de 10 minutos. Guarda tu trabajo antes." />
          <p className="text-right text-xs text-muted-foreground">{text.length}/280</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Tipo</Label>
            <div className="flex gap-2">
              {(['info', 'warning'] as const).map((l) => (
                <Button key={l} type="button" size="sm" variant={level === l ? 'default' : 'outline'} onClick={() => setLevel(l)}>
                  {l === 'info' ? 'Informativo (azul)' : 'Importante (ámbar)'}
                </Button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Se quita solo el (opcional)</Label>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <DatePicker value={endDay} onChange={(d) => setEndDay(d ?? null)} placeholder="Sin fecha" minDate={new Date(new Date().setHours(0, 0, 0, 0))} />
              </div>
              <Select value={endTime} onValueChange={setEndTime} disabled={!endDay}>
                <SelectTrigger className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {TIMES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {endDay && (
              <button type="button" onClick={() => setEndDay(null)} className="text-xs text-muted-foreground hover:text-foreground">
                Quitar fecha (que no se quite solo)
              </button>
            )}
          </div>
        </div>
        {text.trim() && (
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Así se verá</p>
            <AnnouncementBar text={text.trim()} level={level} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => save(false)} disabled={saving || !text.trim()}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Publicar aviso
          </Button>
          {live && (
            <Button variant="outline" onClick={() => save(true)} disabled={saving}>
              Quitar aviso
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
