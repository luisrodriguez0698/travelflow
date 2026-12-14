'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { ChevronLeft, ChevronRight, ChevronDown, Lock, Plane } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { useSidebar } from './sidebar-context';
import { destinationFor, menuGroups, visibleGroups, visibleTabs, type MenuItem } from '@/lib/navigation';
import { usePlan } from '@/hooks/use-plan';
import { PlanBadge } from './billing/plan-badge';
import { APP_VERSION_LABEL } from '@/lib/app-version';
import { badgeHint, badgeLabel, useNavBadges, useNavOff } from '@/hooks/use-nav-badges';

// Color de cada numerito: verde = mensajes, rojo = dinero atrasado, ambar = por vencer, azul = por atender
const BADGE_TONE: Record<string, { idle: string; active: string }> = {
  '/bandeja': { idle: 'bg-[#25D366] text-white', active: 'bg-white text-emerald-600' },
  '/sales': { idle: 'bg-rose-500 text-white', active: 'bg-white text-rose-600' },
  '/quotations': { idle: 'bg-amber-500 text-white', active: 'bg-white text-amber-600' },
};
const DEFAULT_TONE = { idle: 'bg-blue-600 text-white', active: 'bg-white text-blue-600' };

// El menu vive en lib/navigation.ts (ordenado por tarea, con pestañas por seccion)
export { menuGroups, type MenuGroup, type MenuItem } from '@/lib/navigation';

export function Sidebar() {
  const { collapsed, setCollapsed, mobileOpen, setMobileOpen } = useSidebar();
  const badges = useNavBadges();
  const pathname = usePathname();
  const { data: session } = useSession();

  const permissions = (session?.user as any)?.permissions as string[] | undefined;

  // Sin permisos cargados todavia (o admin anterior) se muestra todo; el servidor valida
  const canSee = useCallback((module: string) => !permissions || permissions.includes(module), [permissions]);
  // Lo que su plan no incluye (pero su rol si) tambien se muestra, con candado
  const { plan } = usePlan();
  const locked = plan?.locked;
  const canSeeOrLocked = useCallback((module: string) => canSee(module) || Boolean(locked && module in locked), [canSee, locked]);
  const hidden = useNavOff();
  const filteredGroups = visibleGroups(canSeeOrLocked)
    .map((g) => (hidden.length ? { ...g, items: g.items.filter((i) => !hidden.includes(i.href)) } : g))
    .filter((g) => g.items.length > 0);

  /** Modulo bloqueado de un apartado (si TODO lo que tiene esta fuera del plan). */
  const lockedModuleOf = (item: MenuItem): string | null => {
    const mods = item.tabs ? visibleTabs(item, canSeeOrLocked).map((t) => t.module) : [item.module];
    if (!mods.length || mods.some((m) => !m || canSee(m))) return null;
    return mods[0] ?? null;
  };

  // Apartado activo: el de la pagina del menu mas especifica (Metas -> Ventas)
  const activeParent = pathname ? destinationFor(pathname)?.parent : undefined;

  // All labeled groups start open
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(menuGroups.filter((g) => g.label).map((g) => [g.label!, true])),
  );

  // Auto-open group that contains the active route
  useEffect(() => {
    menuGroups.forEach((group) => {
      if (!group.label) return;
      const hasActive = !!activeParent && group.items.some((item) => item.title === activeParent.title);
      if (hasActive) {
        setOpenGroups((prev) => ({ ...prev, [group.label!]: true }));
      }
    });
  }, [pathname, activeParent]);

  // Close mobile menu on navigation
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, setMobileOpen]);

  const toggleGroup = (label: string) =>
    setOpenGroups((prev) => ({ ...prev, [label]: !prev[label] }));

  const isItemActive = (item: MenuItem) => !!activeParent && activeParent.title === item.title;

  // Apartados con subpaginas desplegados a mano (sin entrar). El activo se abre solo.
  const [openItems, setOpenItems] = useState<Record<string, boolean>>({});
  const toggleItem = (title: string, current: boolean) => setOpenItems((prev) => ({ ...prev, [title]: !current }));

  const NavItem = ({ item, isMobile }: { item: MenuItem; isMobile: boolean }) => {
    const lockedModule = lockedModuleOf(item);
    if (lockedModule) {
      const planName = locked?.[lockedModule];
      return (
        <Link
          href={`/mejorar?modulo=${lockedModule}`}
          className={cn(
            'group/locked flex items-center space-x-3 rounded-lg px-3 py-2.5 text-foreground/45 hover:bg-amber-50 hover:text-foreground/80 dark:hover:bg-amber-500/10',
            collapsed && !isMobile && 'justify-center px-2',
          )}
          title={`${item.title}: disponible en ${planName ? `el plan ${planName}` : 'otro plan'}`}
        >
          <span className="relative flex-shrink-0">
            <item.icon className="h-5 w-5" />
            {collapsed && !isMobile && <Lock className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full bg-card text-amber-500" />}
          </span>
          {(!collapsed || isMobile) && (
            <>
              <span className="flex-1 truncate font-medium">{item.title}</span>
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                <Lock className="h-2.5 w-2.5" />
                {planName ? <span className="max-w-[4.5rem] truncate">{planName}</span> : null}
              </span>
            </>
          )}
        </Link>
      );
    }
    const isActive = isItemActive(item);
    const tabs = visibleTabs(item, canSee);
    const iconOnly = collapsed && !isMobile;
    const hasTabs = tabs.length >= 2 && !iconOnly;
    const expanded = hasTabs && (openItems[item.title] ?? isActive);
    const count = badges[item.href] ?? 0;
    const link = (
      <Link
        href={item.href}
        data-tour={`nav-${item.href}`}
        className={cn(
          'flex items-center space-x-3 px-3 py-2.5 rounded-lg',
          isActive
            ? 'bg-gradient-to-r from-blue-500 to-cyan-500 text-white shadow-md'
            : 'text-foreground/80 hover:bg-accent',
          iconOnly && 'justify-center px-2',
          hasTabs && 'pr-10',
        )}
        title={count ? `${item.title} · ${badgeHint(item.href)}` : iconOnly ? item.title : undefined}
      >
        <span className="relative flex-shrink-0">
          <item.icon className="w-5 h-5" />
          {/* Menu angosto: el numero va sobre el icono */}
          {iconOnly && count > 0 && (
            <span className={cn('absolute -right-2 -top-2 min-w-[1.1rem] rounded-full px-1 text-center text-[10px] font-bold leading-[1.1rem] ring-2 ring-card', (BADGE_TONE[item.href] ?? DEFAULT_TONE).idle)}>
              {badgeLabel(count)}
            </span>
          )}
        </span>
        {!iconOnly && <span className="flex-1 truncate font-medium">{item.title}</span>}
        {!iconOnly && count > 0 && (
          <span
            aria-label={badgeHint(item.href)}
            className={cn(
              'min-w-[1.35rem] shrink-0 rounded-full px-1.5 text-center text-[11px] font-bold leading-[1.35rem] tabular-nums',
              isActive ? (BADGE_TONE[item.href] ?? DEFAULT_TONE).active : (BADGE_TONE[item.href] ?? DEFAULT_TONE).idle,
            )}
          >
            {badgeLabel(count)}
          </span>
        )}
      </Link>
    );
    if (!hasTabs) return link;
    // Apartado con varias paginas: la flecha despliega sus paginas sin tener que entrar
    return (
      <div>
        <div className="relative">
          {link}
          <button
            type="button"
            onClick={() => toggleItem(item.title, expanded)}
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Ocultar' : 'Ver'} páginas de ${item.title}`}
            title={expanded ? 'Ocultar páginas' : 'Ver páginas'}
            className={cn(
              'absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md transition-colors',
              isActive ? 'text-white/90 hover:bg-white/20' : 'text-muted-foreground hover:bg-foreground/10 hover:text-foreground',
            )}
          >
            <ChevronDown className={cn('h-4 w-4 transition-transform', !expanded && '-rotate-90')} />
          </button>
        </div>
        {expanded && (
        <div className="ml-5 mt-1 mb-1.5 space-y-0.5 border-l border-border pl-3">
          {tabs.map((t) => {
            const on = pathname === t.href || (pathname?.startsWith(t.href + '/') && !tabs.some((o) => o.href !== t.href && o.href.length > t.href.length && pathname?.startsWith(o.href)));
            return (
              <Link
                key={t.href}
                href={t.href}
                className={cn(
                  'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm',
                  on ? 'font-semibold text-blue-600 dark:text-blue-400' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <t.icon className="h-3.5 w-3.5 shrink-0" />
                {t.title}
              </Link>
            );
          })}
        </div>
        )}
      </div>
    );
  };

  const SidebarContent = ({ isMobile = false }: { isMobile?: boolean }) => {
    const showExpanded = !collapsed || isMobile;

    return (
      <div className="flex flex-col h-full">
        {/* Logo */}
        <div className="flex items-center justify-between h-16 px-4 border-b border-border">
          <div className="flex min-w-0 items-center space-x-2 overflow-x-clip py-1">
            <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-cyan-500 rounded-lg flex items-center justify-center flex-shrink-0">
              <Plane className="w-4 h-4 text-white" />
            </div>
            {showExpanded && (
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="text-lg font-bold text-foreground whitespace-nowrap">
                  NIIX
                </span>
                {plan && (
                  <Link href="/cuenta" title={`Tu plan: ${plan.name}`}>
                    <PlanBadge name={plan.name} badgeStyle={plan.badgeStyle} size="xs" />
                  </Link>
                )}
              </span>
            )}
          </div>
          {!isMobile && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(!collapsed)}
              className="ml-auto flex-shrink-0"
            >
              {collapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </Button>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-4 px-2">
          <div className="space-y-0.5">
            {filteredGroups.map((group, groupIndex) => {
              // Standalone items (no group label — e.g. Dashboard)
              if (!group.label) {
                return (
                  <div key={`standalone-${groupIndex}`} className="space-y-0.5">
                    {group.items.map((item) => (
                      <NavItem key={item.href} item={item} isMobile={isMobile} />
                    ))}
                  </div>
                );
              }

              // Collapsed sidebar: thin separator + flat icon list
              if (!showExpanded) {
                return (
                  <div key={group.label}>
                    <div className="h-px bg-muted mx-1 my-1.5" />
                    <div className="space-y-0.5">
                      {group.items.map((item) => (
                        <NavItem key={item.href} item={item} isMobile={isMobile} />
                      ))}
                    </div>
                  </div>
                );
              }

              // Expanded sidebar: collapsible group
              const isOpen = openGroups[group.label] ?? true;
              return (
                <div key={group.label} data-tour={`nav-group-${group.label}`} className="mt-3 first:mt-0">
                  <button
                    onClick={() => toggleGroup(group.label!)}
                    className="w-full flex items-center justify-between px-3 py-1.5 mb-0.5 rounded-md group/header hover:bg-accent"
                  >
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground group-hover/header:text-gray-700 dark:group-hover/header:text-gray-300">
                      {group.label}
                    </span>
                    <ChevronDown
                      className={cn(
                        'w-3.5 h-3.5 text-muted-foreground group-hover/header:text-gray-600 dark:group-hover/header:text-gray-400',
                        !isOpen && '-rotate-90',
                      )}
                    />
                  </button>

                  {isOpen && (
                    <div className="space-y-0.5">
                      {group.items.map((item) => (
                        <NavItem key={item.href} item={item} isMobile={isMobile} />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </nav>
        {/* Version publicada (cambia con cada push) */}
        {showExpanded && <p className="shrink-0 border-t border-border px-4 py-2 text-[10px] text-muted-foreground">NIIX {APP_VERSION_LABEL}</p>}
      </div>
    );
  };

  return (
    <>
      {/* El boton para abrir el menu en movil vive en la barra superior (Navbar) */}

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Mobile Sidebar */}
      <aside
        className={cn(
          // 100dvh: en iOS, h-screen queda detras de la barra de Safari
          'fixed left-0 top-0 z-50 h-[100dvh] w-72 max-w-[85vw] bg-card border-r border-border lg:hidden shadow-2xl transition-transform duration-300 ease-out',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <SidebarContent isMobile={true} />
      </aside>

      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:block fixed left-0 top-0 z-40 h-screen bg-card border-r border-border',
          collapsed ? 'w-16' : 'w-64',
        )}
      >
        <SidebarContent isMobile={false} />
      </aside>
    </>
  );
}
