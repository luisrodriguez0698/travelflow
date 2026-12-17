'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, MessageCircle, Send, Sparkles } from 'lucide-react';
import { openChat } from '@/components/chat/chat-open';
import { cn } from '@/lib/utils';

// "Pregúntale a Pilo" dentro del "¿Qué ves aquí?": dudas de como usar el sistema.
// La paga la plataforma (no gasta el Pilo IA de la agencia). Solo texto con
// **negritas** y links internos [texto](/ruta): nunca HTML del modelo.

const RICH_RE = /(\*\*[^*\n]+\*\*|\[[^\]\n]{1,80}\]\(\/[^)\s]{0,200}\))/g;

function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split(RICH_RE).map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        if (part.startsWith('**')) return <strong key={i} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>;
        const m = /^\[([^\]]+)\]\((\/[^)\s]*)\)$/.exec(part);
        if (!m || m[2].startsWith('//')) return <Fragment key={i}>{part}</Fragment>;
        return (
          <Link key={i} href={m[2]} className="font-semibold text-primary underline underline-offset-2">
            {m[1]}
          </Link>
        );
      })}
    </>
  );
}

interface Turn {
  role: 'user' | 'assistant';
  text: string;
  handoff?: boolean;
}

export function PiloAsk({ path, placeholder = '¿Cómo hago…?' }: { path: string; placeholder?: string }) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/help/ask')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d) return;
        setAvailable(!!d.available);
        setRemaining(d.remaining ?? null);
      })
      .catch(() => alive && setAvailable(false));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), [turns.length, busy]);

  const ask = async () => {
    const question = q.trim();
    if (!question || busy) return;
    const history = turns.slice(-6).map(({ role, text }) => ({ role, text }));
    setTurns((t) => [...t, { role: 'user', text: question }]);
    setQ('');
    setBusy(true);
    try {
      const res = await fetch('/api/help/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, path, history }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTurns((t) => [...t, { role: 'assistant', text: d.error || 'No pude contestar. Intenta de nuevo.', handoff: res.status === 429 }]);
        return;
      }
      setTurns((t) => [...t, { role: 'assistant', text: d.text, handoff: d.handoff }]);
      if (typeof d.remaining === 'number') setRemaining(d.remaining);
    } catch {
      setTurns((t) => [...t, { role: 'assistant', text: 'Sin conexión. Intenta de nuevo.' }]);
    } finally {
      setBusy(false);
    }
  };

  if (available === false) return null;

  return (
    <div className="mt-3 rounded-xl border border-primary/15 bg-background/70 p-2.5">
      {turns.length > 0 && (
        <div className="mb-2 max-h-72 space-y-2 overflow-y-auto pr-1">
          {turns.map((t, i) => (
            <div key={i} className={cn('flex', t.role === 'user' ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[90%] whitespace-pre-line rounded-2xl px-3 py-2 text-sm',
                  t.role === 'user' ? 'rounded-br-md bg-primary text-primary-foreground' : 'rounded-bl-md bg-muted text-muted-foreground'
                )}
              >
                {t.role === 'assistant' ? <RichText text={t.text} /> : t.text}
                {t.handoff && (
                  <button
                    type="button"
                    onClick={() => openChat({ kind: 'SUPPORT' })}
                    className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> Hablar con un asesor
                  </button>
                )}
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Pilo está escribiendo…
            </div>
          )}
          <div ref={endRef} />
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
        className="flex items-center gap-2"
      >
        <Sparkles className="ml-1 h-4 w-4 shrink-0 text-primary" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={600}
          placeholder={`Pregúntale a Pilo: ${placeholder}`}
          className="min-w-0 flex-1 bg-transparent py-1.5 text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          aria-label="Pregúntale a Pilo"
        />
        <button
          type="submit"
          disabled={!q.trim() || busy || remaining === 0}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground transition-opacity disabled:opacity-40"
          aria-label="Preguntar"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </form>
      {remaining !== null && remaining <= 5 && (
        <p className="mt-1 px-1 text-[11px] text-muted-foreground">
          {remaining === 0 ? 'Llegaste al límite de preguntas de hoy. Mañana sigo ayudándote.' : `Te quedan ${remaining} preguntas hoy.`}
        </p>
      )}
    </div>
  );
}
