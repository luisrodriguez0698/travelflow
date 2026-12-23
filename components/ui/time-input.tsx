'use client';

import * as React from 'react';
import { Clock } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Hora como texto "HH:MM" (24 h, igual que el <input type="time"> que reemplaza).
// Se muestra en formato de Mexico: "9:30 a. m.".

const TIME_RE = /^(\d{1,2}):(\d{2})/;

export function parseTime(v: string | null | undefined): { h: number; m: number } | null {
  const m = v ? TIME_RE.exec(v) : null;
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h >= 0 && h < 24 && min >= 0 && min < 60 ? { h, m: min } : null;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const timeString = (h: number, m: number) => `${pad(h)}:${pad(m)}`;

export function timeLabel(v: string | null | undefined): string {
  const t = parseTime(v);
  if (!t) return '';
  const h12 = t.h % 12 === 0 ? 12 : t.h % 12;
  return `${h12}:${pad(t.m)} ${t.h < 12 ? 'a. m.' : 'p. m.'}`;
}

const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'a. m.' : 'p. m.'}`;

export interface TimeInputProps {
  value: string | null | undefined;
  onChange: (value: string) => void;
  /** Minutos entre opciones (5 por defecto) */
  step?: number;
  placeholder?: string;
  disabled?: boolean;
  /** Campo opcional: deja "Quitar" (devuelve "") */
  clearable?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
}

export function TimeInput({ value, onChange, step = 5, placeholder = 'Hora', disabled, clearable = false, className, id, 'aria-label': ariaLabel }: TimeInputProps) {
  const [open, setOpen] = React.useState(false);
  const t = parseTime(value);
  const hourRef = React.useRef<HTMLButtonElement | null>(null);
  const minuteRef = React.useRef<HTMLButtonElement | null>(null);

  const minutes = React.useMemo(() => {
    const list: number[] = [];
    for (let m = 0; m < 60; m += Math.max(1, step)) list.push(m);
    // Conserva una hora ya guardada que no cae en el intervalo (ej. 9:07)
    if (t && !list.includes(t.m)) list.push(t.m), list.sort((a, b) => a - b);
    return list;
  }, [step, t]);

  // Al abrir, la hora y los minutos elegidos quedan a la vista
  React.useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      hourRef.current?.scrollIntoView({ block: 'center' });
      minuteRef.current?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(id);
  }, [open]);

  const pickHour = (h: number) => onChange(timeString(h, t?.m ?? 0));
  const pickMinute = (m: number) => {
    onChange(timeString(t?.h ?? 9, m));
    setOpen(false);
  };

  const cell = (selected: boolean) =>
    cn(
      'w-full rounded-md px-3 py-1.5 text-left text-sm tabular-nums transition-colors',
      selected ? 'bg-primary font-semibold text-primary-foreground' : 'hover:bg-accent hover:text-accent-foreground'
    );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          aria-label={ariaLabel}
          variant="outline"
          disabled={disabled}
          className={cn(
            'h-11 w-full justify-start rounded-lg border-transparent bg-muted px-4 text-left font-normal tabular-nums hover:bg-muted/70',
            !t && 'text-muted-foreground',
            className
          )}
        >
          <Clock className="mr-2 h-4 w-4 shrink-0" />
          <span className="truncate">{t ? timeLabel(value) : placeholder}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" align="start">
        <div className="flex gap-2">
          <div className="w-[5.5rem]">
            <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Hora</p>
            <div className="max-h-56 space-y-0.5 overflow-y-auto pr-1">
              {Array.from({ length: 24 }, (_, h) => (
                <button key={h} ref={t?.h === h ? hourRef : undefined} type="button" className={cell(t?.h === h)} onClick={() => pickHour(h)}>
                  {hourLabel(h)}
                </button>
              ))}
            </div>
          </div>
          <div className="w-[4.5rem] border-l pl-2">
            <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Min</p>
            <div className="max-h-56 space-y-0.5 overflow-y-auto pr-1">
              {minutes.map((m) => (
                <button key={m} ref={t?.m === m ? minuteRef : undefined} type="button" className={cell(t?.m === m)} onClick={() => pickMinute(m)}>
                  :{pad(m)}
                </button>
              ))}
            </div>
          </div>
        </div>
        {clearable && t && (
          <div className="mt-2 border-t pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
            >
              Quitar hora
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
