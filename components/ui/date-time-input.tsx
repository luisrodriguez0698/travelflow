'use client';

import { DayInput } from '@/components/ui/day-input';
import { TimeInput } from '@/components/ui/time-input';
import { cn } from '@/lib/utils';

// Fecha y hora como texto "AAAA-MM-DDTHH:MM" (hora local, igual que el
// <input type="datetime-local"> que reemplaza), con el calendario y el reloj de la app.

export interface DateTimeInputProps {
  value: string | null | undefined;
  onChange: (value: string) => void;
  /** "AAAA-MM-DDTHH:MM" o "AAAA-MM-DD": solo se usa el dia */
  min?: string | null;
  max?: string | null;
  /** Hora que se pone al elegir solo el dia */
  defaultTime?: string;
  step?: number;
  disabled?: boolean;
  className?: string;
}

export function DateTimeInput({ value, onChange, min, max, defaultTime = '09:00', step = 5, disabled, className }: DateTimeInputProps) {
  const day = value?.slice(0, 10) ?? '';
  const time = value && value.length >= 16 ? value.slice(11, 16) : '';
  return (
    <div className={cn('grid grid-cols-[minmax(0,1fr)_minmax(0,9rem)] gap-2', className)}>
      <DayInput
        value={day}
        min={min?.slice(0, 10)}
        max={max?.slice(0, 10)}
        compact
        disabled={disabled}
        aria-label="Fecha"
        onChange={(d) => onChange(d ? `${d}T${time || defaultTime}` : '')}
      />
      <TimeInput
        value={time}
        step={step}
        disabled={disabled || !day}
        aria-label="Hora"
        onChange={(t) => day && onChange(`${day}T${t || defaultTime}`)}
      />
    </div>
  );
}
