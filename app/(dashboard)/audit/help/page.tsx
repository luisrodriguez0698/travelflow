'use client';

import { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { BookOpen, Info, LifeBuoy, Lightbulb, MessageCircleQuestion, ThumbsDown, ThumbsUp, Users } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyState } from '@/components/empty-state';
import { InfoHint } from '@/components/info-hint';
import { RowsSkeleton } from '@/components/skeletons';
import { pageHelpFor } from '@/lib/page-help';
import { ALL_TOURS } from '@/lib/tours';
import { cn } from '@/lib/utils';

// Equipo › Ayuda: que ayudas usa el equipo, cuales no sirvieron y las dudas que escribieron.

interface Report {
  days: number;
  people: number;
  hints: { key: string; count: number }[];
  pages: { key: string; shown: number; dismissed: number; tour: number }[];
  tours: { key: string; done: number; skipped: number }[];
  votes: { key: string; up: number; down: number }[];
  comments: { id: string; key: string; path: string | null; comment: string; helpful: boolean | null; userName: string; createdAt: string }[];
}

const pageTitle = (key: string) => pageHelpFor(key)?.help.title ?? key;
const tourTitle = (id: string) => ALL_TOURS.find((t) => t.id === id)?.title ?? id;

function Block({ icon, title, hint, children }: { icon: React.ReactNode; title: string; hint: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="mb-3 flex items-center gap-2 font-semibold">
        {icon}
        {title}
        <InfoHint title={title}>{hint}</InfoHint>
      </h2>
      {children}
    </Card>
  );
}

function Bar({ value, max, className }: { value: number; max: number; className?: string }) {
  return (
    <div className="h-1.5 w-full rounded-full bg-muted">
      <div className={cn('h-full rounded-full', className)} style={{ width: `${max > 0 ? Math.max(4, (value / max) * 100) : 0}%` }} />
    </div>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;

export default function HelpReportPage() {
  const [days, setDays] = useState('30');
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/help-events?days=${days}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'No se pudo cargar el reporte');
      setData(d);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  const nothing = data && !data.hints.length && !data.pages.length && !data.tours.length && !data.votes.length && !data.comments.length;
  const maxHint = Math.max(0, ...(data?.hints.map((h) => h.count) ?? []));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <LifeBuoy className="h-6 w-6 text-blue-500" />
            Ayuda del equipo
          </h1>
          <p className="text-muted-foreground">Qué ayudas usa tu equipo, cuáles no le sirvieron y las dudas que te escribió.</p>
        </div>
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7">Últimos 7 días</SelectItem>
            <SelectItem value="30">Últimos 30 días</SelectItem>
            <SelectItem value="90">Últimos 90 días</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {error ? (
        <Card className="p-6 text-center text-sm text-red-600 dark:text-red-400">{error}</Card>
      ) : !data ? (
        <Card className="p-4">
          <RowsSkeleton rows={6} />
        </Card>
      ) : nothing ? (
        <Card>
          <EmptyState
            icon={LifeBuoy}
            title="Aún no hay datos"
            description="Cuando tu equipo abra los ⓘ, vea los globos de Pilo, haga guías o escriba dudas, aquí verás qué les cuesta más trabajo entender."
          />
        </Card>
      ) : (
        <>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Users className="h-4 w-4" /> {data.people} persona{data.people === 1 ? '' : 's'} usaron la ayuda en los últimos {data.days} días.
          </p>

          {/* Lo mas valioso primero: lo que escribieron */}
          <Block
            icon={<MessageCircleQuestion className="h-4 w-4 text-rose-500" />}
            title="Dudas que te escribieron"
            hint={<p>Lo que tu equipo escribió desde «¿No quedó claro?», el 👎 o Pilo › «Escríbenos una duda». También te llega como aviso.</p>}
          >
            {data.comments.length === 0 ? (
              <Empty>Nadie ha escrito dudas en este periodo.</Empty>
            ) : (
              <ul className="divide-y">
                {data.comments.map((c) => (
                  <li key={c.id} className="py-3">
                    <p className="whitespace-pre-wrap text-sm">{c.comment}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      <b className="font-medium text-foreground">{c.userName}</b> · {c.key}
                      {c.path ? ` · en ${c.path}` : ''} · {format(new Date(c.createdAt), "d MMM, HH:mm", { locale: es })}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Block>

          <div className="grid gap-6 lg:grid-cols-2">
            <Block
              icon={<ThumbsDown className="h-4 w-4 text-amber-500" />}
              title="¿Les sirvió?"
              hint={<p>Votos 👍/👎 al final de los globos de Pilo, las guías y los ⓘ. Arriba las que más 👎 tienen: son las que conviene mejorar.</p>}
            >
              {data.votes.length === 0 ? (
                <Empty>Sin votos todavía.</Empty>
              ) : (
                <ul className="space-y-2">
                  {data.votes.map((v) => (
                    <li key={v.key} className="flex items-center justify-between gap-3 text-sm">
                      <span className="truncate">{v.key}</span>
                      <span className="flex shrink-0 items-center gap-3 tabular-nums">
                        <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <ThumbsUp className="h-3.5 w-3.5" /> {v.up}
                        </span>
                        <span className={cn('flex items-center gap-1', v.down > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')}>
                          <ThumbsDown className="h-3.5 w-3.5" /> {v.down}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Block>

            <Block
              icon={<Info className="h-4 w-4 text-primary" />}
              title="ⓘ más consultados"
              hint={
                <p>
                  Cuántas veces se abrió cada ⓘ (una vez por persona y pantalla por sesión). Si uno sale mucho, ese dato confunde: quizá conviene
                  explicarlo en persona o cambiarle el nombre.
                </p>
              }
            >
              {data.hints.length === 0 ? (
                <Empty>Nadie ha abierto un ⓘ todavía.</Empty>
              ) : (
                <ul className="space-y-2.5">
                  {data.hints.map((h) => (
                    <li key={h.key}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span className="truncate">{h.key}</span>
                        <span className="font-semibold tabular-nums">{h.count}</span>
                      </div>
                      <Bar value={h.count} max={maxHint} className="bg-primary" />
                    </li>
                  ))}
                </ul>
              )}
            </Block>

            <Block
              icon={<Lightbulb className="h-4 w-4 text-amber-500" />}
              title="«¿Qué ves aquí?» por pantalla"
              hint={
                <p>
                  Cuántas veces se mostró el globo de Pilo en cada pantalla, cuántas lo cerraron con «Entendido» y cuántas pidieron la guía paso a
                  paso (señal de que la pantalla no se entiende sola).
                </p>
              }
            >
              {data.pages.length === 0 ? (
                <Empty>Sin datos todavía.</Empty>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="pb-2 font-medium">Pantalla</th>
                      <th className="pb-2 text-right font-medium">Vistos</th>
                      <th className="pb-2 text-right font-medium">Entendido</th>
                      <th className="pb-2 text-right font-medium">Pidió guía</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.pages.map((p) => (
                      <tr key={p.key} className="border-t">
                        <td className="py-1.5">{pageTitle(p.key)}</td>
                        <td className="py-1.5 text-right tabular-nums">{p.shown}</td>
                        <td className="py-1.5 text-right tabular-nums">{p.dismissed}</td>
                        <td className="py-1.5 text-right tabular-nums">{p.tour}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Block>

            <Block
              icon={<BookOpen className="h-4 w-4 text-blue-500" />}
              title="Guías de Pilo"
              hint={<p>Cuántas veces se terminó cada guía y cuántas se cerró antes del final. Si muchas se abandonan, quizá es muy larga.</p>}
            >
              {data.tours.length === 0 ? (
                <Empty>Nadie ha hecho una guía todavía.</Empty>
              ) : (
                <ul className="space-y-2.5">
                  {data.tours.map((t) => {
                    const total = t.done + t.skipped;
                    return (
                      <li key={t.key}>
                        <div className="mb-1 flex justify-between gap-3 text-sm">
                          <span className="truncate">{tourTitle(t.key)}</span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {t.done} terminada{t.done === 1 ? '' : 's'} · {t.skipped} sin terminar
                          </span>
                        </div>
                        <Bar value={t.done} max={total} className="bg-emerald-500" />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Block>
          </div>
        </>
      )}
    </div>
  );
}
