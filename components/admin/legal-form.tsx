'use client';

import { useState } from 'react';
import { ExternalLink, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/lib/toast';

/** Editor de terminos y aviso de privacidad (los acepta cada agencia al registrarse). */
export function LegalForm({ terms, privacy, defaults }: { terms: string; privacy: string; defaults: { terms: string; privacy: string } }) {
  const [t, setT] = useState(terms);
  const [p, setP] = useState(privacy);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/legal', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ termsText: t.trim() === defaults.terms.trim() ? null : t, privacyText: p.trim() === defaults.privacy.trim() ? null : p }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.error || 'No se pudo guardar');
      toast.success('Textos legales guardados');
    } finally {
      setSaving(false);
    }
  };

  const field = (label: string, href: string, value: string, set: (v: string) => void, base: string) => (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label>{label}</Label>
        <span className="flex items-center gap-3 text-xs">
          <button type="button" onClick={() => set(base)} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
            <RotateCcw className="h-3 w-3" /> Texto base
          </button>
          <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
            Ver página <ExternalLink className="h-3 w-3" />
          </a>
        </span>
      </div>
      <Textarea rows={12} value={value} onChange={(e) => set(e.target.value)} className="font-mono text-xs" />
    </div>
  );

  return (
    <section className="space-y-3">
      <h2 className="font-semibold">Términos y aviso de privacidad</h2>
      <p className="text-sm text-muted-foreground">
        Cada agencia los acepta al registrarse. El texto base es un punto de partida: revísalo con un abogado y pon tu razón social y tu correo. Las líneas que empiezan con
        «## » se ven como subtítulos.
      </p>
      {field('Términos y condiciones', '/terminos', t, setT, defaults.terms)}
      {field('Aviso de privacidad', '/privacidad', p, setP, defaults.privacy)}
      <div className="flex justify-end">
        <Button onClick={save} disabled={saving} variant="outline">
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar textos legales
        </Button>
      </div>
    </section>
  );
}
