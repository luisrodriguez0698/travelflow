'use client';

import * as React from 'react';
import { DatePicker } from '@/components/ui/date-picker';

// Fecha como texto "AAAA-MM-DD" (igual que el <input type="date"> que reemplaza),
// con el calendario de la app. Se lee como fecha LOCAL para que no se recorra un dia.

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseDay(v: string | null | undefined): Date | null {
  const m = v ? DAY_RE.exec(v.slice(0, 10)) : null;
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function dayString(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface DayInputProps {
  value: string | null | undefined;
  onChange: (value: string) => void;
  /** "AAAA-MM-DD" */
  min?: string | null;
  max?: string | null;
  placeholder?: string;
  disabled?: boolean;
  /** Campo opcional: deja "Limpiar" (devuelve "") */
  clearable?: boolean;
  compact?: boolean;
  /** Años en el selector (cumpleaños: desde 1930) */
  fromYear?: number;
  toYear?: number;
  className?: string;
  id?: string;
  'aria-label'?: string;
}

export function DayInput({ value, onChange, min, max, placeholder = 'Elige la fecha', clearable = false, ...rest }: DayInputProps) {
  return (
    <DatePicker
      value={parseDay(value)}
      onChange={(d) => onChange(d ? dayString(d) : '')}
      minDate={parseDay(min)}
      maxDate={parseDay(max)}
      placeholder={placeholder}
      clearable={clearable}
      {...rest}
    />
  );
}
