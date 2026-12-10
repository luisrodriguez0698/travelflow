'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { moduleForPath } from '@/lib/permissions';
import { ArrowRight, ChevronDown, LifeBuoy, Mail, MessageCircleQuestion, Search } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { PlaneMascot } from '@/components/plane-mascot';
import { FAQ_GROUPS, type Faq } from '@/lib/help-faq';
import { allPageHelp } from '@/lib/page-help';
import { openHelpFeedback } from '@/lib/help-track';
import { cn } from '@/lib/utils';

// Centro de ayuda: preguntas frecuentes y que hace cada pantalla, con buscador.
// Los textos son fijos del codigo (lib/help-faq, lib/page-help): seguro pintarlos como HTML.

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/<[^>]+>/g, ' ');

const SUPPORT_EMAIL = 'soporte@travelflow.app';

function FaqItem({ faq, open, onToggle }: { faq: Faq; open: boolean; onToggle: () => void }) {
  return (
    <div className="border-b last:border-0">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left font-medium hover:bg-accent/50">
        <span className="flex-1">{faq.q}</span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-2 px-4 pb-4 text-sm text-muted-foreground">
          <p>{faq.a}</p>
          {faq.href && (
            <Link href={faq.href} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
              Ir ahí <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

export default function HelpCenterPage() {
  const [query, setQuery] = useState('');
  const [openQ, setOpenQ] = useState<string | null>(null);
  const q = norm(query.trim());
  const { data: session } = useSession();
  const permissions = (session?.user as { permissions?: string[] } | undefined)?.permissions;
  // Solo las pantallas que su rol puede abrir
  const screens = useMemo(
    () => allPageHelp().filter(({ path }) => {
      const mod = moduleForPath(path);
      return !mod || !permissions || permissions.includes(mod);
    }),
    [permissions],
  );

  const groups = FAQ_GROUPS.map((g) => ({
    ...g,
    items: q ? g.items.filter((f) => norm(`${f.q} ${f.a} ${f.tags ?? ''}`).includes(q)) : g.items,
  })).filter((g) => g.items.length > 0);
  const shownScreens = q ? screens.filter(({ help }) => norm(`${help.title} ${help.intro} ${help.points.join(' ')}`).includes(q)) : screens;
  const nothing = q && groups.length === 0 && shownScreens.length === 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-blue-500 to-cyan-500 p-6 text-white shadow-lg sm:p-8">
        <div className="flex items-center gap-4">
          <div className="hidden shrink-0 sm:block">
            <PlaneMascot size={64} mood="wave" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-2 text-2xl font-bold sm:text-3xl">
              <LifeBuoy className="h-7 w-7" /> Centro de ayuda
            </h1>
            <p className="mt-1 text-white/85">Busca lo que necesitas o revisa cómo funciona cada pantalla.</p>
          </div>
        </div>
        <div className="relative mt-5">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ej.: importar clientes, dólares, respaldo, pasaporte…"
            className="h-12 border-0 bg-white pl-9 text-base text-foreground shadow-md"
            autoFocus
          />
        </div>
      </div>

      {nothing && (
        <Card className="p-6 text-center">
          <p className="font-semibold">No encontramos «{query}»</p>
          <p className="mt-1 text-sm text-muted-foreground">Escríbenos tu duda y te respondemos.</p>
          <Button className="mt-4" onClick={() => openHelpFeedback({ key: `Centro de ayuda: ${query.slice(0, 80)}` })}>
            <MessageCircleQuestion className="mr-2 h-4 w-4" /> Escribir mi duda
          </Button>
        </Card>
      )}

      {groups.map((g) => (
        <section key={g.title} className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{g.title}</h2>
          <Card className="overflow-hidden p-0">
            {g.items.map((f) => (
              <FaqItem key={f.q} faq={f} open={openQ === f.q || (Boolean(q) && g.items.length === 1)} onToggle={() => setOpenQ(openQ === f.q ? null : f.q)} />
            ))}
          </Card>
        </section>
      ))}

      {shownScreens.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Qué hace cada pantalla</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {shownScreens.map(({ path, help }) => (
              <Card key={path} className="flex flex-col p-4">
                <p className="font-semibold">{help.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{help.intro}</p>
                <ul className="mt-2 flex-1 list-disc space-y-1 pl-5 text-sm text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground">
                  {help.points.map((p) => (
                    <li key={p} dangerouslySetInnerHTML={{ __html: p }} />
                  ))}
                </ul>
                <Link href={path} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
                  Abrir {help.title} <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Card>
            ))}
          </div>
        </section>
      )}

      <Card className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">¿No encontraste lo que buscabas?</p>
          <p className="text-sm text-muted-foreground">Escríbenos desde aquí o al correo {SUPPORT_EMAIL}.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <a href={`mailto:${SUPPORT_EMAIL}`}>
              <Mail className="mr-2 h-4 w-4" /> Correo
            </a>
          </Button>
          <Button onClick={() => openHelpFeedback({ key: 'Centro de ayuda' })}>
            <MessageCircleQuestion className="mr-2 h-4 w-4" /> Escribir mi duda
          </Button>
        </div>
      </Card>
    </div>
  );
}
