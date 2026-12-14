'use client';

import { useState } from 'react';
import { addDays, addHours, format, isToday, isTomorrow, nextMonday, setHours, setMinutes, startOfHour } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlarmClock, AlarmClockOff, CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog';
import { cn } from '@/lib/utils';

const at9 = (d: Date) => setMinutes(setHours(d, 9), 0);

export function presets(now = new Date()) {
  const list: { label: string; hint: string; date: Date }[] = [
    { label: 'En 1 hora', hint: format(addHours(now, 1), 'HH:mm'), date: addHours(now, 1) },
    { label: 'En 3 horas', hint: format(addHours(now, 3), 'HH:mm'), date: addHours(now, 3) },
  ];
  // Hoy en la tarde solo si aun no pasa
  const evening = startOfHour(setHours(now, 18));
  if (evening.getTime() - now.getTime() > 60 * 60_000) list.push({ label: 'Hoy en la tarde', hint: '18:00', date: evening });
  list.push({ label: 'Mañana', hint: 'mañana 9:00', date: at9(addDays(now, 1)) });
  const monday = at9(nextMonday(now));
  if (monday.getTime() - now.getTime() > 2 * 24 * 60 * 60_000) list.push({ label: 'El lunes', hint: format(monday, "d MMM, 9:00", { locale: es }), date: monday });
  list.push({ label: 'En una semana', hint: format(at9(addDays(now, 7)), 'EEE d MMM', { locale: es }), date: at9(addDays(now, 7)) });
  return list;
}

export function untilLabel(iso: string) {
  const d = new Date(iso);
  const time = format(d, 'HH:mm');
  if (isToday(d)) return `hoy a las ${time}`;
  if (isTomorrow(d)) return `mañana a las ${time}`;
  return format(d, "EEEE d 'de' MMMM, HH:mm", { locale: es });
}

/** "Recuérdamelo": esconde el chat y lo regresa arriba a la hora elegida. */
export function SnoozeMenu({ snoozedUntil, onSnooze, className }: { snoozedUntil: string | null; onSnooze: (until: Date | null) => void; className?: string }) {
  const [custom, setCustom] = useState(false);
  const [value, setValue] = useState('');
  const active = !!snoozedUntil && new Date(snoozedUntil).getTime() > Date.now();

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            className={cn('h-8 w-8 shrink-0', active ? 'text-violet-600 dark:text-violet-300' : 'text-muted-foreground', className)}
            title={active ? `Pospuesto hasta ${untilLabel(snoozedUntil!)}` : 'Recordármelo después'}
            aria-label="Recordármelo después"
          >
            <AlarmClock className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Ocultar y recordármelo…</DropdownMenuLabel>
          {presets().map((p) => (
            <DropdownMenuItem key={p.label} onClick={() => onSnooze(p.date)} className="gap-2">
              {p.label}
              <span className="ml-auto text-[11px] capitalize text-muted-foreground">{p.hint}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem
            onClick={() => {
              setValue(format(at9(addDays(new Date(), 1)), "yyyy-MM-dd'T'HH:mm"));
              setCustom(true);
            }}
            className="gap-2"
          >
            <CalendarClock className="h-3.5 w-3.5" /> Elegir fecha y hora…
          </DropdownMenuItem>
          {active && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onSnooze(null)} className="gap-2 text-violet-700 dark:text-violet-300">
                <AlarmClockOff className="h-3.5 w-3.5" /> Quitar recordatorio
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <ResponsiveDialog open={custom} onOpenChange={setCustom}>
        <ResponsiveDialogContent className="max-w-sm">
          <ResponsiveDialogTitle className="text-base">¿Cuándo te lo recuerdo?</ResponsiveDialogTitle>
          <form
            className="mt-3 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const d = new Date(value);
              if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) return;
              setCustom(false);
              onSnooze(d);
            }}
          >
            <input
              type="datetime-local"
              value={value}
              min={format(new Date(), "yyyy-MM-dd'T'HH:mm")}
              max={format(addDays(new Date(), 89), "yyyy-MM-dd'T'HH:mm")}
              onChange={(e) => setValue(e.target.value)}
              className="h-11 w-full rounded-xl border bg-muted/40 px-3 text-base outline-none ring-primary/30 focus:ring-2 sm:text-sm"
            />
            <p className="text-xs text-muted-foreground">El chat se oculta y vuelve arriba con un aviso a esa hora. Si el cliente escribe antes, regresa solo.</p>
            <Button type="submit" className="w-full" disabled={!value || new Date(value).getTime() <= Date.now()}>
              <AlarmClock className="mr-1.5 h-4 w-4" /> Recordármelo
            </Button>
          </form>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}
