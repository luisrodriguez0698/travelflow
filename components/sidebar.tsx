'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { ChevronDown, Crown, Lock, PanelLeftClose, PanelLeftOpen, Plane } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSidebar } from './sidebar-context';
import { destinationFor, menuGroups, visibleGroups, visibleTabs, type MenuItem } from '@/lib/navigation';
import { usePlan } from '@/hooks/use-plan';
import { PlanBadge } from './billing/plan-badge';
import { APP_VERSION_LABEL } from '@/lib/app-version';
import { badgeHint, badgeLabel, useNavBadges, useNavOff } from '@/hooks/use-nav-badges';

// Color de cada numerito: verde = mensajes, rojo = dinero atrasado, ambar = por vencer, azul = por atender
const BADGE_TONE: Record<string, string> = {
  '/bandeja': 'bg-[#25D366] text-white',
  '/sales': 'bg-rose-500 text-white',
  '/quotations': 'bg-amber-500 text-white',
};
const DEFAULT_TONE = 'bg-blue-600 text-white';
const tone = (href: string) => BADGE_TONE[href] ?? DEFAULT_TONE;

/** Ancho del menu angosto (solo iconos). Debe coincidir con app/(dashboard)/dashboard-content.tsx */
const RAIL_PX = 72;

// El menu vive en lib/navigation.ts (ordenado por tarea, con pestañas por seccion)
export { menuGroups, type MenuGroup, type MenuItem } from '@/lib/navigation';

type Fly = { item: MenuItem; top: number };

/**
 * Menu lateral. En PC el apartado activo queda "conectado" con la pagina (mismo fondo y
 * esquinas curvas). Angosto: solo iconos y, al pasar el mouse, su nombre y sus paginas.
 */
export function Sidebar() {
  const { collapsed, setCollapsed, mobileOpen, setMobileOpen } = useSidebar();
  const badges = useNavBadges();
  const pathname = usePathname();
  const { data: session } = useSession();

  const permissions = (session?.user as { permissions?: string[] } | undefined)?.permissions;

  // Sin permisos cargados todavia (o admin anterior) se muestra todo; el servidor valida
  const canSee = useCallback((module: string) => !permissions || permissions.includes(module), [permissions]);
  // Lo que su plan no incluye (pero su rol si) tambien se muestra, con candado
  const { plan } = usePlan();
  const locked = plan?.locked;
  // Plan con insignia dorada (Primera Clase): logo dorado
  const gold = plan?.badgeStyle === 'gold';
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
  const isItemActive = (item: MenuItem) => !!activeParent && activeParent.title === item.title;

  // Grupos abiertos (todos al inicio); el del apartado activo se abre solo
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(menuGroups.filter((g) => g.label).map((g) => [g.label!, true])),
  );
  useEffect(() => {
    menuGroups.forEach((group) => {
      if (!group.label) return;
      if (activeParent && group.items.some((item) => item.title === activeParent.title)) {
        setOpenGroups((prev) => ({ ...prev, [group.label!]: true }));
      }
    });
  }, [pathname, activeParent]);
  const toggleGroup = (label: string) => setOpenGroups((prev) => ({ ...prev, [label]: !prev[label] }));

  // Close mobile menu on navigation
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, setMobileOpen]);

  // Apartados con subpaginas desplegados a mano (sin entrar). El activo se abre solo.
  const [openItems, setOpenItems] = useState<Record<string, boolean>>({});
  const toggleItem = (title: string, current: boolean) => setOpenItems((prev) => ({ ...prev, [title]: !current }));

  // ── Menu angosto: nombre y paginas al pasar el mouse ──
  const [fly, setFly] = useState<Fly | null>(null);
  const flyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const openFly = (item: MenuItem, el: HTMLElement) => {
    clearTimeout(flyTimer.current);
    const r = el.getBoundingClientRect();
    const rows = Math.max(1, visibleTabs(item, canSee).length + 1);
    // Que no se salga por abajo de la pantalla
    const top = Math.max(8, Math.min(r.top - 6, window.innerHeight - 24 - rows * 36));
    setFly({ item, top });
  };
  const closeFly = () => {
    clearTimeout(flyTimer.current);
    flyTimer.current = setTimeout(() => setFly(null), 160);
  };
  const keepFly = () => clearTimeout(flyTimer.current);
  useEffect(() => setFly(null), [pathname, collapsed]);
  useEffect(() => () => clearTimeout(flyTimer.current), []);

  /** Numerito del apartado. */
  const badge = (href: string, className?: string) => {
    const count = badges[href] ?? 0;
    if (!count) return null;
    return (
      <span
        aria-label={badgeHint(href)}
        className={cn('tf-badge-pop min-w-[1.3rem] shrink-0 rounded-full px-1.5 text-center text-[11px] font-bold leading-[1.3rem] tabular-nums', tone(href), className)}
      >
        {badgeLabel(count)}
      </span>
    );
  };

  /** Paginas de un apartado (debajo, en el menu ancho; en el flotante, en el angosto). */
  const tabList = (item: MenuItem, className?: string) => {
    const tabs = visibleTabs(item, canSee);
    return (
      <div className={className}>
        {tabs.map((t) => {
          const on =
            pathname === t.href ||
            (pathname?.startsWith(t.href + '/') && !tabs.some((o) => o.href !== t.href && o.href.length > t.href.length && pathname?.startsWith(o.href)));
          return (
            <Link
              key={t.href}
              href={t.href}
              className={cn(
                'group/nav flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/50',
                on ? 'bg-primary/10 font-semibold text-primary' : 'text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground',
              )}
            >
              <t.icon className="tf-nav-icon h-4 w-4 shrink-0" />
              <span className="tf-side-label">{t.title}</span>
            </Link>
          );
        })}
      </div>
    );
  };

  // ── Un apartado del menu ──
  // Funcion (no componente) para que React no lo vuelva a crear en cada cambio (scroll y foco se conservan)
  const renderItem = (item: MenuItem, mode: 'rail' | 'wide' | 'mobile') => {
    const lockedModule = lockedModuleOf(item);
    const active = !lockedModule && isItemActive(item);
    const connected = active && mode !== 'mobile';
    const tabs = visibleTabs(item, canSee);
    const count = badges[item.href] ?? 0;
    const hover =
      mode === 'rail'
        ? {
            onMouseEnter: (e: React.MouseEvent<HTMLElement>) => openFly(item, e.currentTarget),
            onMouseLeave: closeFly,
            onFocus: (e: React.FocusEvent<HTMLElement>) => openFly(item, e.currentTarget),
            onBlur: closeFly,
          }
        : {};

    if (lockedModule) {
      const planName = locked?.[lockedModule];
      return (
        <Link
          key={item.href}
          href={`/mejorar?modulo=${lockedModule}`}
          {...hover}
          aria-label={`${item.title}: disponible en ${planName ? `el plan ${planName}` : 'otro plan'}`}
          className={cn(
            'flex h-11 items-center rounded-xl text-foreground/40 transition-colors hover:bg-amber-500/10 hover:text-foreground/80',
            mode === 'rail' ? 'mx-2 justify-center' : 'mr-3 gap-3 pl-2.5 pr-2',
          )}
        >
          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center">
            <item.icon className="h-[18px] w-[18px]" />
            {mode === 'rail' && <Lock className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-card text-amber-500" />}
          </span>
          {mode !== 'rail' && (
            <>
              <span className="flex-1 truncate text-sm font-medium">{item.title}</span>
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                <Lock className="h-2.5 w-2.5" />
                {planName ? <span className="max-w-[4.5rem] truncate">{planName}</span> : null}
              </span>
            </>
          )}
        </Link>
      );
    }

    const icon = (
      <span
        className={cn(
          'relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-all duration-200',
          active
            ? 'tf-nav-pop bg-gradient-to-br from-blue-500 to-cyan-500 text-white shadow-md shadow-blue-500/30'
            : 'text-foreground/55 group-hover/nav:text-foreground',
          mode === 'rail' && active && 'h-9 w-9 rounded-xl',
        )}
      >
        <item.icon className="tf-nav-icon h-[18px] w-[18px]" />
        {mode === 'rail' && count > 0 && (
          <span className={cn('tf-badge-pop absolute -right-1.5 -top-1.5 min-w-[1.1rem] rounded-full px-1 text-center text-[10px] font-bold leading-[1.1rem] ring-2 ring-card', tone(item.href))}>
            {badgeLabel(count)}
          </span>
        )}
      </span>
    );

    if (mode === 'rail') {
      return (
        <Link
          key={item.href}
          href={item.href}
          data-tour={`nav-${item.href}`}
          aria-label={count ? `${item.title} · ${badgeHint(item.href)}` : item.title}
          {...hover}
          className={cn(
            'group/nav flex h-12 items-center justify-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/50',
            connected ? 'tf-nav-active ml-2 rounded-l-2xl pr-2' : 'mx-2 rounded-xl hover:bg-foreground/[0.05]',
          )}
        >
          {icon}
        </Link>
      );
    }

    // Menu ancho (PC) o celular
    const hasTabs = tabs.length >= 2;
    const expanded = hasTabs && (openItems[item.title] ?? active);
    return (
      <div key={item.href}>
        <div className="relative">
          <Link
            href={item.href}
            data-tour={`nav-${item.href}`}
            title={count ? `${item.title} · ${badgeHint(item.href)}` : undefined}
            className={cn(
              'group/nav flex h-11 items-center gap-3 pl-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/50',
              connected
                ? 'tf-nav-active rounded-l-xl pr-3 font-semibold text-foreground'
                : active
                  ? 'mr-3 rounded-xl bg-primary/10 pr-3 font-semibold text-foreground'
                  : 'mr-3 rounded-xl pr-3 font-medium text-foreground/75 hover:bg-foreground/[0.05] hover:text-foreground',
              hasTabs && 'pr-10',
              hasTabs && connected && 'pr-[3.25rem]',
            )}
          >
            {icon}
            <span className="tf-side-label flex-1 truncate">{item.title}</span>
            {badge(item.href)}
          </Link>
          {hasTabs && (
            // Apartado con varias paginas: la flecha despliega sus paginas sin tener que entrar
            <button
              type="button"
              onClick={() => toggleItem(item.title, expanded)}
              aria-expanded={expanded}
              aria-label={`${expanded ? 'Ocultar' : 'Ver'} páginas de ${item.title}`}
              title={expanded ? 'Ocultar páginas' : 'Ver páginas'}
              className={cn(
                'absolute right-4 top-1/2 z-[2] flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground',
              )}
            >
              <ChevronDown className={cn('h-4 w-4 transition-transform duration-200', !expanded && '-rotate-90')} />
            </button>
          )}
        </div>
        {expanded && tabList(item, 'tf-tabs-in mb-1.5 ml-[1.6rem] mr-3 mt-1 space-y-0.5 border-l border-border/60 pl-2.5')}
      </div>
    );
  };

  // ── Contenido del menu ──
  const content = (mode: 'rail' | 'wide' | 'mobile') => {
    const rail = mode === 'rail';
    return (
      <div className="flex h-full flex-col">
        {/* Logo */}
        <div className={cn('flex h-16 shrink-0 items-center border-b border-border/60', rail ? 'justify-center' : 'px-4')}>
          <Link href="/dashboard" className="tf-logo flex min-w-0 items-center gap-2 py-1" aria-label="Inicio">
            {gold ? (
              // Primera Clase: logo dorado con corona y brillo
              <span className="relative flex h-9 w-9 shrink-0 items-center justify-center" title={`Plan ${plan?.name}`}>
                <span className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-600 shadow-md shadow-amber-500/40 ring-1 ring-amber-300/70">
                  <Plane className="tf-logo-plane h-4 w-4 text-amber-950" />
                  <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 animate-[plan-shine_3.5s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/70 to-transparent" />
                </span>
                <Crown className="absolute -right-1.5 -top-2 h-4 w-4 rotate-12 fill-amber-400 text-amber-600 drop-shadow" />
              </span>
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-blue-500 to-cyan-500 shadow-md shadow-blue-500/25">
                <Plane className="tf-logo-plane h-4 w-4 text-white" />
              </span>
            )}
            {!rail && <span className="whitespace-nowrap text-lg font-bold tracking-tight text-foreground">NIIX</span>}
          </Link>
          {!rail && plan && !gold && (
            <Link href="/cuenta" title={`Tu plan: ${plan.name}`} className="ml-1.5 min-w-0">
              <PlanBadge name={plan.name} badgeStyle={plan.badgeStyle} size="xs" />
            </Link>
          )}
        </div>

        {/* Apartados */}
        <nav className={cn('relative flex-1 overflow-y-auto overflow-x-hidden py-4', rail ? 'space-y-1' : 'pl-3')}>
          {filteredGroups.map((group, groupIndex) => {
            if (!group.label) {
              return (
                <div key={`standalone-${groupIndex}`} className="space-y-1">
                  {group.items.map((item) => renderItem(item, mode))}
                </div>
              );
            }
            if (rail) {
              return (
                <div key={group.label} className="space-y-1">
                  <div className="mx-5 my-2 h-px bg-border/60" aria-hidden />
                  {group.items.map((item) => renderItem(item, mode))}
                </div>
              );
            }
            const isOpen = openGroups[group.label] ?? true;
            return (
              <div key={group.label} data-tour={`nav-group-${group.label}`} className="mt-4 first:mt-0">
                <button
                  onClick={() => toggleGroup(group.label!)}
                  className="group/header mb-1 mr-3 flex w-[calc(100%-0.75rem)] items-center justify-between rounded-md px-2.5 py-1"
                >
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70 transition-colors group-hover/header:text-foreground">{group.label}</span>
                  <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground/60 transition-[transform,color] duration-200 group-hover/header:text-foreground', !isOpen && '-rotate-90')} />
                </button>
                {isOpen && <div className="tf-tabs-in space-y-1">{group.items.map((item) => renderItem(item, mode))}</div>}
              </div>
            );
          })}
        </nav>

        {/* Pie: contraer / expandir (solo PC) y version publicada */}
        {mode !== 'mobile' ? (
          <div className={cn('flex shrink-0 items-center border-t border-border/60 py-2', rail ? 'justify-center' : 'justify-between pl-4 pr-2')}>
            {!rail && <span className="text-[10px] text-muted-foreground">NIIX {APP_VERSION_LABEL}</span>}
            <button
              type="button"
              onClick={() => setCollapsed(!collapsed)}
              className="tf-top-btn flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
              aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
              title={collapsed ? 'Expandir menú' : 'Solo iconos'}
            >
              {collapsed ? <PanelLeftOpen className="h-[18px] w-[18px]" /> : <PanelLeftClose className="h-[18px] w-[18px]" />}
            </button>
          </div>
        ) : (
          <p className="shrink-0 border-t border-border/60 px-4 py-2 text-[10px] text-muted-foreground">NIIX {APP_VERSION_LABEL}</p>
        )}
      </div>
    );
  };

  // ── Flotante del menu angosto ──
  const flyout = () => {
    if (!collapsed || !fly) return null;
    const { item } = fly;
    const lockedModule = lockedModuleOf(item);
    const planName = lockedModule ? locked?.[lockedModule] : undefined;
    const tabs = lockedModule ? [] : visibleTabs(item, canSee);
    return (
      <div
        onMouseEnter={keepFly}
        onMouseLeave={closeFly}
        className="fixed z-50 duration-150 animate-in fade-in-0 slide-in-from-left-1"
        style={{ left: RAIL_PX + 6, top: fly.top }}
      >
        <div className="min-w-[12rem] rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl">
          <Link
            href={lockedModule ? `/mejorar?modulo=${lockedModule}` : item.href}
            className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-sm font-semibold hover:bg-accent"
          >
            {item.title}
            {!lockedModule && badge(item.href)}
            {lockedModule && <Lock className="h-3.5 w-3.5 text-amber-500" />}
          </Link>
          {lockedModule && <p className="px-2.5 pb-1.5 text-xs text-muted-foreground">Disponible en {planName ? `el plan ${planName}` : 'otro plan'}</p>}
          {!lockedModule && (badges[item.href] ?? 0) > 0 && <p className="px-2.5 pb-1 text-xs text-muted-foreground">{badgeHint(item.href)}</p>}
          {tabs.length >= 2 && tabList(item, 'mt-1 space-y-0.5 border-t border-border pt-1')}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* El boton para abrir el menu en movil vive en la barra superior (Navbar) */}
      {mobileOpen && <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setMobileOpen(false)} />}

      {/* Celular */}
      <aside
        className={cn(
          // 100dvh: en iOS, h-screen queda detras de la barra de Safari
          'fixed left-0 top-0 z-50 h-[100dvh] w-72 max-w-[85vw] border-r border-border/60 bg-card shadow-2xl transition-transform duration-300 ease-out lg:hidden',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        {content('mobile')}
      </aside>

      {/* PC: la linea de la derecha queda detras del apartado activo (asi se "conecta" con la pagina) */}
      <aside
        className={cn('tf-enter-side fixed left-0 top-0 z-40 hidden h-screen bg-card transition-[width] duration-300 ease-out lg:block', collapsed ? 'w-[4.5rem]' : 'w-64')}
      >
        <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-px bg-border" />
        {content(collapsed ? 'rail' : 'wide')}
        {flyout()}
      </aside>
    </>
  );
}
