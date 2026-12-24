'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { CircleDot } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SectionItem {
  id: string;
  label: string;
  icon: LucideIcon;
  group: string;
  /** Texto corto bajo el nombre (solo en el menu de escritorio). */
  hint?: string;
}

/**
 * Seccion activa leida de ?s=… (o #… para links viejos) y guardada en la URL
 * sin recargar, para poder mandar a alguien directo a una seccion.
 */
export function useActiveSection(ids: string[], fallback: string, aliases: Record<string, string> = {}) {
  const [active, setActiveState] = useState(fallback);
  const key = ids.join('|');

  const resolve = useCallback(
    (raw: string | null | undefined) => {
      const id = raw ? (aliases[raw] ?? raw) : '';
      return ids.includes(id) ? id : null;
    },
    [key],
  );

  useEffect(() => {
    const read = () => {
      const url = new URL(window.location.href);
      const found = resolve(url.searchParams.get('s')) ?? resolve(url.hash.slice(1));
      if (found) setActiveState(found);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [resolve]);

  const setActive = useCallback((id: string) => {
    setActiveState(id);
    const url = new URL(window.location.href);
    url.searchParams.set('s', id);
    url.hash = '';
    window.history.replaceState(window.history.state, '', url.pathname + url.search);
  }, []);

  // Si la seccion guardada deja de existir (p. ej. sin permiso), vuelve a la primera
  useEffect(() => {
    if (!ids.includes(active)) setActiveState(fallback);
  }, [key, active, fallback]);

  return [active, setActive] as const;
}

interface SectionNavProps {
  items: SectionItem[];
  active: string;
  onSelect: (id: string) => void;
  /** Secciones con cambios sin guardar: muestran un punto. */
  dirtyIds?: string[];
  tour?: string;
  /** Contenido arriba del menu en escritorio (p. ej. tarjeta del perfil). */
  header?: React.ReactNode;
  /** Contenido debajo del menu, solo en escritorio (p. ej. una aclaracion). */
  footer?: React.ReactNode;
}

/** Menu de secciones: lateral y fijo en escritorio, pestañas deslizables en celular. */
export function SectionNav({ items, active, onSelect, dirtyIds = [], tour, header, footer }: SectionNavProps) {
  const groups = items.reduce<{ name: string; items: SectionItem[] }[]>((acc, item) => {
    const g = acc.find((x) => x.name === item.group);
    if (g) g.items.push(item);
    else acc.push({ name: item.group, items: [item] });
    return acc;
  }, []);

  // En celular, mantiene visible la pestaña activa dentro de la fila deslizable
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = stripRef.current;
    const btn = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !btn || strip.clientWidth === 0) return;
    const left = btn.offsetLeft - strip.offsetLeft;
    if (left < strip.scrollLeft || left + btn.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: Math.max(0, left - 16), behavior: 'smooth' });
    }
  }, [active]);

  return (
    <nav data-tour={tour} aria-label="Secciones" className="min-w-0 lg:sticky lg:top-20 lg:self-start">
      {header}
      {/* Celular / tableta: fila deslizable */}
      <div
        ref={stripRef}
        className="-mx-4 flex gap-2 overflow-x-auto overscroll-x-contain px-4 pb-1 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden"
      >
        {items.map((item) => {
          const on = item.id === active;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              aria-current={on ? 'page' : undefined}
              className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors',
                on
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm shadow-primary/25'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label}
              {dirtyIds.includes(item.id) && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />}
            </button>
          );
        })}
      </div>

      {/* Escritorio: menu lateral por grupos */}
      <div className="hidden space-y-5 lg:block">
        {groups.map((g) => (
          <div key={g.name}>
            <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">{g.name}</p>
            <ul className="space-y-0.5">
              {g.items.map((item) => {
                const on = item.id === active;
                const Icon = item.icon;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(item.id)}
                      aria-current={on ? 'page' : undefined}
                      className={cn(
                        'group relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition-all',
                        on
                          ? 'bg-primary/10 font-semibold text-primary shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.18)]'
                          : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                      )}
                    >
                      {on && <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-primary" />}
                      <span
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
                          on ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/30' : 'bg-muted text-muted-foreground group-hover:text-foreground',
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{item.label}</span>
                        {item.hint && <span className="block truncate text-[11px] font-normal text-muted-foreground">{item.hint}</span>}
                      </span>
                      {dirtyIds.includes(item.id) && <CircleDot className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="Cambios sin guardar" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {footer}
      </div>
    </nav>
  );
}

export type SectionAccess = 'admin' | 'readonly' | 'owner' | 'personal';

const ACCESS: Record<SectionAccess, { label: string; title: string; className: string }> = {
  admin: {
    label: 'Solo administradores',
    title: 'Lo editan quienes tienen permiso de editar Configuración. Aplica para toda la agencia.',
    className: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300',
  },
  readonly: {
    label: 'Solo lectura',
    title: 'Puedes verlo, pero solo un administrador puede cambiarlo.',
    className: 'border-border bg-muted text-muted-foreground',
  },
  owner: {
    label: 'Solo el propietario',
    title: 'Solo quien creó la agencia ve y usa esta sección.',
    className: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300',
  },
  personal: {
    label: 'Solo para ti',
    title: 'Es tuyo: no afecta a nadie más del equipo.',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
  },
};

/** Franja sobre cada seccion: donde estas y quien puede cambiarla. */
export function SectionStrip({ group, label, access }: { group: string; label: string; access: SectionAccess }) {
  const a = ACCESS[access];
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs font-medium text-muted-foreground">
        {group} <span className="mx-1 text-muted-foreground/50">/</span> <span className="text-foreground">{label}</span>
      </p>
      <span title={a.title} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium', a.className)}>
        <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
        {a.label}
      </span>
    </div>
  );
}
