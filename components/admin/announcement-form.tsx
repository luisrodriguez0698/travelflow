'use client';

import { useState } from 'react';
import { Loader2, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/lib/toast';
import type { Announcement, AnnouncementLevel } from '@/lib/announcement';
import { AnnouncementBar } from '@/components/announcement-banner';

/** "2026-12-10T22:00" en hora local para <input type="datetime-local"> */
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Aviso que ven todas las agencias arriba del sistema (mantenimiento, novedades). */
export function AnnouncementForm({ initial }: { initial: Announcement | null }) {
  const [text, setText] = useState(initial?.text ?? '');
  const [level, setLevel] = useState<AnnouncementLevel>(initial?.level ?? 'info');
  const [endsAt, setEndsAt] = useState(toLocalInput(initial?.endsAt ?? null));
  const [live, setLive] = useState(Boolean(initial));
  const [saving, setSaving] = useState(false);

  const save = async (clear = false) => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/announcement', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clear ? null : text.trim() || null, level, endsAt: !clear && endsAt ? new Date(endsAt).toISOString() : null }),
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
            <Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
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
