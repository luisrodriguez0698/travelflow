import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Encabezado de cada modulo: titulo y descripcion en una linea (la descripcion se
 * oculta en celular) y a la derecha solo lo de esa pantalla (vistas, 1 boton principal,
 * lo demas en iconos). Las paginas del modulo van arriba, en SectionTabs.
 */
export function PageHeader({
  title,
  description,
  badge,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** Junto al titulo (p. ej. "3 sin leer") */
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-3', className)}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          {title}
          {badge}
        </h1>
        {description && <p className="hidden truncate text-sm text-muted-foreground md:block">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
