'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useCallback } from 'react';
import { sectionFor, visibleTabs } from '@/lib/navigation';
import { cn } from '@/lib/utils';

// Pestañas de la seccion (p. ej. Ventas · Torre de control · Metas · Márgenes · Calendario).
// Solo en las paginas principales de cada pestaña, no en los detalles.
export function SectionTabs() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const permissions = (session?.user as { permissions?: string[] } | undefined)?.permissions;
  const canSee = useCallback((m: string) => !permissions || permissions.includes(m), [permissions]);

  const section = pathname ? sectionFor(pathname) : undefined;
  if (!section) return null;
  const tabs = visibleTabs(section, canSee);
  if (tabs.length < 2) return null;

  return (
    <div className="-mx-3 mb-4 overflow-x-auto px-3 sm:mx-0 sm:px-0" data-tour="section-tabs">
      <nav aria-label={section.title} className="inline-flex min-w-max items-center gap-1 rounded-xl border bg-card p-1 shadow-sm">
        {tabs.map((t) => {
          const active = t.href === pathname;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                active ? 'bg-gradient-to-r from-blue-500 to-cyan-500 text-white shadow' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <t.icon className="h-4 w-4" />
              {t.title}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
