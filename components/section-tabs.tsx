'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useCallback } from 'react';
import { motion } from 'framer-motion';
import { sectionFor, visibleTabs } from '@/lib/navigation';
import { cn } from '@/lib/utils';

// Paginas de la seccion (p. ej. Ventas · Torre de control · Metas · Márgenes · Calendario).
// Pestañas subrayadas y discretas, arriba del encabezado. Solo en las paginas principales, no en los detalles.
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
    <div className="-mx-3 mb-5 overflow-x-auto px-3 sm:mx-0 sm:px-0" data-tour="section-tabs">
      <nav aria-label={section.title} className="flex min-w-max items-center gap-1 border-b border-border">
        {tabs.map((t) => {
          const active = t.href === pathname;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative inline-flex items-center gap-1.5 rounded-t-md px-3 pb-2.5 pt-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/50',
                active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <t.icon className={cn('h-4 w-4', active && 'text-primary')} />
              {t.title}
              {active && (
                <motion.span
                  layoutId={`section-tab-${section.title}`}
                  className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-gradient-to-r from-blue-500 to-cyan-500"
                  transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                />
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
