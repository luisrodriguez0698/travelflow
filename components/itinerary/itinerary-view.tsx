'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, CalendarDays, Check, ChevronDown, MapPinned, ScrollText, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { dayDate, dayRanges, isShoutLine, policyBlocks, rangeNumber, totalDays, type Itinerary } from '@/lib/itinerary';
import { eventsForRange, type AgendaEvent } from '@/lib/service-agenda';
import { ServiceAgendaList } from './service-agenda-list';

// Itinerario para leer: linea de tiempo por dia, que incluye / que no y politicas.
// variant 'app': colores del tema (claro/oscuro) dentro del sistema.
// variant 'portal': colores fijos claros (link del cliente).

type Variant = 'app' | 'portal';

const C = {
  app: {
    card: 'bg-card border border-border',
    ink: 'text-foreground',
    muted: 'text-muted-foreground',
    soft: 'bg-muted/40',
    line: 'from-blue-500/60 via-cyan-400/40 to-transparent',
  },
  portal: {
    card: 'bg-white border border-slate-200/80 shadow-sm',
    ink: 'text-slate-900',
    muted: 'text-slate-500',
    soft: 'bg-slate-50',
    line: 'from-sky-500/60 via-cyan-400/40 to-transparent',
  },
} as const;

const shortDay = (d: Date) => format(d, "EEE d 'de' MMM", { locale: es }).replace(/\./g, '');

export function ItineraryView({
  itinerary,
  departureDate,
  returnDate,
  destination,
  agencyPolicies,
  agenda = [],
  variant = 'app',
  className,
}: {
  itinerary: Itinerary;
  departureDate?: string | null;
  returnDate?: string | null;
  destination?: string | null;
  /** Politicas generales de la agencia (si el itinerario no trae las suyas). */
  agencyPolicies?: string | null;
  /** Agenda de los servicios (vuelos, hotel, tours) por dia (lib/service-agenda). */
  agenda?: AgendaEvent[];
  variant?: Variant;
  className?: string;
}) {
  const c = C[variant];
  const it = itinerary;
  const policies = it.policies || agencyPolicies || '';
  const start = departureDate ? dayDate(departureDate, 0) : null;
  const end = returnDate ? dayDate(returnDate, 0) : null;
  const total = totalDays(it);
  const nights = total > 1 ? total - 1 : 0;
  const ranges = dayRanges(it.days);

  return (
    <div className={cn('space-y-5', className)}>
      {/* Portada */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0b1b3f] via-[#1e3a8a] to-[#0ea5e9] p-6 text-white shadow-lg sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-cyan-300/20 blur-3xl" />
        <svg aria-hidden viewBox="0 0 400 120" className="pointer-events-none absolute inset-x-0 bottom-0 h-24 w-full opacity-30">
          <path d="M-10 100 C 80 40, 160 120, 240 60 S 380 10, 420 30" fill="none" stroke="white" strokeWidth="1.5" strokeDasharray="4 7" />
        </svg>
        <p className="relative text-[11px] font-semibold uppercase tracking-[0.2em] text-sky-200">Itinerario de viaje</p>
        <h2 className="relative mt-2 text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">{it.title || destination || 'Tu viaje'}</h2>
        <div className="relative mt-4 flex flex-wrap gap-2 text-xs font-medium">
          {it.days.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 backdrop-blur">
              <MapPinned className="h-3.5 w-3.5" />
              {total} {total === 1 ? 'día' : 'días'}
              {nights > 0 && ` · ${nights} ${nights === 1 ? 'noche' : 'noches'}`}
            </span>
          )}
          {start && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 backdrop-blur">
              <CalendarDays className="h-3.5 w-3.5" />
              {format(start, "d 'de' MMMM", { locale: es })}
              {end && ` – ${format(end, "d 'de' MMMM yyyy", { locale: es })}`}
            </span>
          )}
          {destination && it.title && <span className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 backdrop-blur">{destination}</span>}
        </div>
      </div>

      {/* Dia por dia */}
      {it.days.length > 0 && (
        <ol className="relative space-y-4">
          <span aria-hidden className={cn('absolute bottom-4 left-[19px] top-4 w-0.5 rounded-full bg-gradient-to-b sm:left-[23px]', c.line)} />
          {it.days.map((day, i) => {
            const r = ranges[i];
            const multi = r.to > r.from;
            const date = start ? dayDate(departureDate, r.from - 1) : null;
            const endDate = start && multi ? dayDate(departureDate, r.to - 1) : null;
            const last = i === it.days.length - 1;
            return (
              <li key={i} className="relative flex gap-3 sm:gap-4">
                <span
                  className={cn(
                    'relative z-10 flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-2xl text-white shadow-md sm:h-12 sm:w-12',
                    last
                      ? 'bg-gradient-to-br from-emerald-500 to-teal-500 shadow-emerald-500/30'
                      : 'bg-gradient-to-br from-blue-600 to-cyan-500 shadow-blue-500/30',
                  )}
                >
                  <span className="text-[8px] font-semibold uppercase leading-none tracking-wider opacity-80 sm:text-[9px]">{multi ? 'Días' : 'Día'}</span>
                  <span className={cn('font-extrabold leading-none', multi ? 'text-[11px] sm:text-sm' : 'text-base sm:text-lg')}>{rangeNumber(r)}</span>
                </span>
                <div className={cn('min-w-0 flex-1 rounded-2xl p-4 sm:p-5', c.card)}>
                  {date && (
                    <p className={cn('text-[11px] font-semibold uppercase tracking-wider', c.muted)}>
                      {shortDay(date)}
                      {endDate && ` – ${shortDay(endDate)}`}
                    </p>
                  )}
                  {day.title && <h3 className={cn('text-base font-bold leading-snug sm:text-lg', c.ink, date && 'mt-0.5')}>{day.title}</h3>}
                  <ServiceAgendaList events={eventsForRange(agenda, r.from, r.to)} variant={variant} firstDay={r.from} label={null} className="mt-2" />
                  {day.description && (
                    <p className={cn('mt-2 whitespace-pre-line text-sm leading-relaxed', variant === 'portal' ? 'text-slate-600' : 'text-muted-foreground')}>
                      {day.description}
                    </p>
                  )}
                  {day.note && (
                    <div className="mt-3 flex gap-2.5 rounded-xl border border-amber-300/50 bg-amber-50 px-3 py-2.5 text-[13px] leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                      <p className="whitespace-pre-line">
                        <span className="font-semibold">Importante: </span>
                        {day.note}
                      </p>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {/* Incluye / No incluye */}
      {(it.includes.length > 0 || it.excludes.length > 0) && (
        <div className={cn('grid gap-4', it.includes.length > 0 && it.excludes.length > 0 && 'md:grid-cols-2')}>
          {it.includes.length > 0 && <ListCard title="Incluye" items={it.includes} tone="include" variant={variant} />}
          {it.excludes.length > 0 && <ListCard title="No incluye" items={it.excludes} tone="exclude" variant={variant} />}
        </div>
      )}

      {policies && <PoliciesCard text={policies} variant={variant} />}
    </div>
  );
}

function ListCard({ title, items, tone, variant }: { title: string; items: string[]; tone: 'include' | 'exclude'; variant: Variant }) {
  const c = C[variant];
  const include = tone === 'include';
  const Icon = include ? Check : X;
  return (
    <div className={cn('rounded-2xl p-5', c.card)}>
      <p
        className={cn(
          'flex items-center gap-2 text-sm font-bold uppercase tracking-wider',
          include ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400',
        )}
      >
        <span className={cn('flex h-6 w-6 items-center justify-center rounded-lg', include ? 'bg-emerald-500/15' : 'bg-rose-500/15')}>
          <Icon className="h-3.5 w-3.5" strokeWidth={3} />
        </span>
        {title}
      </p>
      <ul className="mt-3 space-y-2">
        {items.map((item, i) => (
          <li key={i} className={cn('flex gap-2.5 text-sm leading-snug', c.ink)}>
            <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', include ? 'text-emerald-500' : 'text-rose-400')} strokeWidth={2.5} />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PoliciesCard({ text, variant }: { text: string; variant: Variant }) {
  const c = C[variant];
  const [open, setOpen] = useState(variant === 'app');
  const blocks = policyBlocks(text);
  return (
    <div className={cn('overflow-hidden rounded-2xl', c.card)}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-3 p-5 text-left">
        <span className={cn('flex items-center gap-2 text-sm font-bold uppercase tracking-wider', c.ink)}>
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400">
            <ScrollText className="h-3.5 w-3.5" />
          </span>
          Políticas y condiciones
        </span>
        <ChevronDown className={cn('h-5 w-5 transition-transform', c.muted, open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-4 px-5 pb-5">
          {blocks.map((b, i) => (
            <div key={i} className={cn('rounded-xl p-4', c.soft)}>
              {b.heading && <p className={cn('mb-2 text-sm font-semibold', c.ink)}>{b.heading}</p>}
              <ul className="space-y-1.5">
                {b.lines.map((line, j) => (
                  <li key={j} className={cn('flex gap-2 text-[13px] leading-relaxed', isShoutLine(line) ? cn('font-semibold', c.ink) : c.muted)}>
                    <span aria-hidden className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-current opacity-60" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
