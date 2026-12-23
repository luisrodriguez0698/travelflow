'use client';

import * as React from 'react';
import { MapPin } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

// Texto libre con sugerencias (en lugar del <datalist> del navegador): se puede
// escribir cualquier cosa o elegir una sugerencia de la lista.

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export interface SuggestInputProps {
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
  placeholder?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
  /** Maximo de sugerencias visibles */
  limit?: number;
}

export function SuggestInput({ value, onChange, suggestions, placeholder, id, className, disabled, limit = 8 }: SuggestInputProps) {
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  const listId = React.useId();

  const matches = React.useMemo(() => {
    const q = norm(value.trim());
    const list = q ? suggestions.filter((s) => norm(s).includes(q) && norm(s) !== q) : suggestions;
    return list.slice(0, limit);
  }, [suggestions, value, limit]);

  const show = open && matches.length > 0;

  const pick = (s: string) => {
    onChange(s);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className="relative">
      <Input
        id={id}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        className={className}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        // Deja terminar el clic en una sugerencia antes de cerrar
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((i) => Math.min(matches.length - 1, i + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          } else if (e.key === 'Enter' && active >= 0) {
            e.preventDefault();
            pick(matches[active]);
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {show && (
        <div id={listId} role="listbox" className="niix-float absolute left-0 right-0 top-full z-50 mt-1 max-h-56 overflow-y-auto border bg-popover p-1 text-popover-foreground">
          {matches.map((s, i) => (
            <button
              key={s}
              type="button"
              role="option"
              aria-selected={i === active}
              data-highlighted={i === active ? '' : undefined}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(s)}
              className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none')}
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{s}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
