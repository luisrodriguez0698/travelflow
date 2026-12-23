'use client';

import * as React from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

// Lista de opciones con el diseño de la app (en lugar del <select> del navegador).
// Con muchas opciones (o searchable) muestra un buscador. Acepta "" como valor
// ("Ninguno", "Todos"...), que el Select de Radix no permite por si solo.

export interface SelectOption {
  value: string;
  label: string;
  /** Texto pequeño a la derecha (ej. "en revisión") */
  hint?: string;
  disabled?: boolean;
}

const EMPTY = '__empty__';
const toInner = (v: string) => (v === '' ? EMPTY : v);
const toOuter = (v: string) => (v === EMPTY ? '' : v);

/** Mas de esto y aparece el buscador */
const SEARCH_FROM = 10;

export interface SelectFieldProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  /** true/false fuerza el buscador; sin definir: solo con muchas opciones */
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  name?: string;
  'aria-label'?: string;
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function SelectField({
  value,
  onChange,
  options,
  placeholder = 'Elige una opción',
  searchable,
  searchPlaceholder = 'Buscar…',
  disabled,
  className,
  id,
  name,
  'aria-label': ariaLabel,
}: SelectFieldProps) {
  const withSearch = searchable ?? options.length > SEARCH_FROM;

  if (!withSearch) {
    return (
      <Select value={toInner(value)} onValueChange={(v) => onChange(toOuter(v))} disabled={disabled} name={name}>
        <SelectTrigger id={id} aria-label={ariaLabel} className={className}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value || EMPTY} value={toInner(o.value)} disabled={o.disabled}>
              {o.label}
              {o.hint && <span className="ml-1.5 text-xs text-muted-foreground">{o.hint}</span>}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  return (
    <SearchableSelect
      value={value}
      onChange={onChange}
      options={options}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      disabled={disabled}
      className={className}
      id={id}
      name={name}
      ariaLabel={ariaLabel}
    />
  );
}

function SearchableSelect({
  value,
  onChange,
  options,
  placeholder,
  searchPlaceholder,
  disabled,
  className,
  id,
  name,
  ariaLabel,
}: Omit<SelectFieldProps, 'searchable' | 'aria-label'> & { ariaLabel?: string; placeholder: string; searchPlaceholder: string }) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const selected = options.find((o) => o.value === value);

  const filtered = React.useMemo(() => {
    const q = norm(query.trim());
    return q ? options.filter((o) => norm(`${o.label} ${o.hint ?? ''}`).includes(q)) : options;
  }, [options, query]);

  React.useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const pick = (o: SelectOption) => {
    if (o.disabled) return;
    onChange(o.value);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = filtered[active];
      if (o) pick(o);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn(
            'flex h-11 w-full items-center justify-between gap-2 rounded-lg border border-transparent bg-muted px-4 py-2.5 text-left text-base ring-offset-background transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm',
            className
          )}
        >
          <span className={cn('truncate', !selected && 'text-muted-foreground')}>{selected ? selected.label : placeholder}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      {name && <input type="hidden" name={name} value={value} />}
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[14rem] p-0" align="start">
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder={searchPlaceholder}
            className="h-10 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          />
        </div>
        <div ref={listRef} role="listbox" className="max-h-64 overflow-y-auto p-1">
          {filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Sin resultados</p>
          ) : (
            filtered.map((o, i) => (
              <button
                key={o.value || EMPTY}
                type="button"
                role="option"
                aria-selected={o.value === value}
                data-index={i}
                disabled={o.disabled}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(o)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md py-1.5 pl-8 pr-2 text-left text-sm outline-none relative',
                  i === active && 'bg-accent text-accent-foreground',
                  o.disabled && 'pointer-events-none opacity-50'
                )}
              >
                {o.value === value && <Check className="absolute left-2 h-4 w-4" />}
                <span className="truncate">{o.label}</span>
                {o.hint && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{o.hint}</span>}
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
