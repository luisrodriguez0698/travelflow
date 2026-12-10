import Link from 'next/link';
import { ArrowLeft, Plane } from 'lucide-react';

/** Pagina publica de un texto legal. Texto plano: "## " = subtitulo (sin HTML, sin riesgo de XSS). */
export function LegalDocument({ title, text, updatedAt }: { title: string; text: string; updatedAt: Date | null }) {
  const blocks = text.split(/\n{1,}/).map((l) => l.trim()).filter(Boolean);
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-blue-50/40 px-4 py-10 dark:from-slate-950 dark:to-slate-900">
      <article className="mx-auto max-w-3xl rounded-2xl border bg-card p-6 shadow-sm sm:p-10">
        <div className="mb-8 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2 font-bold">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-cyan-500 text-white">
              <Plane className="h-5 w-5" />
            </span>
            TravelFlow
          </Link>
          <Link href="/register" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> Volver
          </Link>
        </div>
        <h1 className="text-3xl font-bold">{title}</h1>
        {updatedAt && (
          <p className="mt-1 text-sm text-muted-foreground">
            Última actualización: {new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }).format(updatedAt)}
          </p>
        )}
        <div className="mt-6 space-y-3 leading-relaxed text-foreground/90">
          {blocks.map((b, i) =>
            b.startsWith('## ') ? (
              <h2 key={i} className="pt-4 text-lg font-semibold text-foreground">
                {b.slice(3)}
              </h2>
            ) : (
              <p key={i}>{b}</p>
            )
          )}
        </div>
      </article>
    </div>
  );
}
