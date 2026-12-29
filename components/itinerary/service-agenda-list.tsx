import { BedDouble, Bus, Compass, DoorOpen, Plane } from 'lucide-react';
import type { AgendaEvent, AgendaKind } from '@/lib/service-agenda';
import { cn } from '@/lib/utils';

// Lo que pasa ese dia segun los servicios (vuelos, traslados, hotel, tours).
// Se arma solo con las fechas de cada servicio: no se escribe a mano.

const ICON: Record<AgendaKind, typeof Plane> = { FLIGHT: Plane, TRANSFER: Bus, CHECK_IN: BedDouble, CHECK_OUT: DoorOpen, TOUR: Compass };

const TONE = {
  app: {
    box: 'bg-sky-500/[0.07] border border-sky-500/15',
    label: 'text-sky-700 dark:text-sky-300',
    icon: 'text-sky-600 dark:text-sky-400',
    time: 'text-foreground',
    text: 'text-muted-foreground',
  },
  portal: { box: 'bg-sky-50 border border-sky-100', label: 'text-sky-700', icon: 'text-sky-600', time: 'text-slate-900', text: 'text-slate-600' },
  dark: { box: 'bg-white/[0.07] border border-white/10', label: 'text-sky-200', icon: 'text-sky-300', time: 'text-white', text: 'text-white/75' },
} as const;

export function ServiceAgendaList({
  events,
  variant = 'app',
  firstDay,
  label = 'Tus servicios este día',
  className,
}: {
  events: AgendaEvent[];
  variant?: keyof typeof TONE;
  /** Si la entrada abarca varios dias, se indica el dia de cada evento (numero del primer dia de la entrada). */
  firstDay?: number;
  label?: string | null;
  className?: string;
}) {
  if (!events.length) return null;
  const t = TONE[variant];
  // En una entrada de varios dias se dice que dia es cada evento (si no es el primero)
  const multi = firstDay !== undefined && events.some((e) => e.day !== firstDay - 1);
  return (
    <div className={cn('rounded-xl px-3 py-2', t.box, className)}>
      {label && <p className={cn('mb-1 text-[10px] font-semibold uppercase tracking-wider', t.label)}>{label}</p>}
      <ul className="space-y-1">
        {events.map((e, i) => {
          const Icon = ICON[e.kind];
          return (
            <li key={i} className="flex items-start gap-2 text-xs leading-snug sm:text-[13px]">
              <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', t.icon)} />
              <span className="min-w-0">
                {multi && <span className={cn('mr-1 font-semibold', t.time)}>Día {e.day + 1}:</span>}
                {e.time && <span className={cn('mr-1 font-semibold tabular-nums', t.time)}>{e.time}</span>}
                <span className={t.text}>{e.text}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
