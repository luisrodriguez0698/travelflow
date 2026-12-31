'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { LayoutDashboard, ShoppingCart, Users, FileText, Menu, MessageCircle, Plus } from 'lucide-react';
import { CHAT_TOGGLE_EVENT, CHAT_UNREAD_EVENT } from './chat/chat-widget';
import { cn } from '@/lib/utils';
import { useSidebar } from './sidebar-context';
import { badgeTotal, useNavBadges } from '@/hooks/use-nav-badges';
import { QuickCreateSheet, useQuickActions } from './quick-create';

type NavItem = {
  title: string;
  icon: React.ElementType;
  href: string;
  module: string;
};

const primaryItems: NavItem[] = [
  { title: 'Inicio', icon: LayoutDashboard, href: '/dashboard', module: 'dashboard' },
  { title: 'Ventas', icon: ShoppingCart, href: '/sales', module: 'ventas' },
  { title: 'Clientes', icon: Users, href: '/clients', module: 'clientes' },
  { title: 'Cotizar', icon: FileText, href: '/quotations', module: 'cotizaciones' },
];

export function BottomNav() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const { setMobileOpen } = useSidebar();
  const pending = badgeTotal(useNavBadges());

  const permissions = (session?.user as any)?.permissions as string[] | undefined;
  const userRole = (session?.user as any)?.role;

  const items = primaryItems.filter((item) => {
    if (!permissions && userRole === 'ADMIN') return true;
    if (!permissions) return true;
    return permissions.includes(item.module);
  });

  // Boton '+' al centro (crear rapido). Clientes pasa a la hoja del '+'; sin permisos para crear, se queda Clientes
  const { create } = useQuickActions();
  const showPlus = create.length > 0;
  const [quickOpen, setQuickOpen] = useState(false);
  const navItems = showPlus ? items.filter((i) => i.href !== '/clients') : items;
  const plusAt = Math.min(2, navItems.length);

  const isActive = (href: string) => pathname === href || pathname?.startsWith(href + '/');

  // Chat: mismo permiso que la burbuja (no en "ver como" ni en la demo)
  const user = session?.user as { tenantId?: string; viewAs?: string | null; demo?: boolean } | undefined;
  const hasChat = !!user?.tenantId && !user.viewAs && !user.demo;
  const [chatUnread, setChatUnread] = useState(0);
  useEffect(() => {
    const onUnread = (e: Event) => setChatUnread(Number((e as CustomEvent<number>).detail) || 0);
    window.addEventListener(CHAT_UNREAD_EVENT, onUnread);
    return () => window.removeEventListener(CHAT_UNREAD_EVENT, onUnread);
  }, []);

  // Como Instagram: al bajar (leer) la barra se hace pequeña; al subir o tocarla vuelve con un rebote
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY;
        const delta = y - last;
        const nearBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 40;
        if (y < 60 || nearBottom) setCompact(false);
        else if (delta > 8) setCompact(true);
        else if (delta < -8) setCompact(false);
        if (Math.abs(delta) > 8) last = y;
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  // Al cambiar de pagina vuelve a su tamaño normal
  useEffect(() => setCompact(false), [pathname]);

  const pill = 'tf-tab flex flex-1 flex-col items-center justify-center rounded-full text-[10px] font-medium';
  const label = cn('tf-nav-label', compact && 'tf-nav-label-hidden');

  const plusButton = (
    <div className="flex flex-1 items-center justify-center">
      <button
        type="button"
        onClick={() => setQuickOpen(true)}
        aria-label="Crear"
        className={cn(
          'flex items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-lg shadow-blue-600/30 transition-all duration-300 active:scale-90',
          compact ? 'h-8 w-8' : 'h-11 w-11'
        )}
      >
        <Plus className={cn('transition-transform duration-300', compact ? 'h-4 w-4' : 'h-5 w-5', quickOpen && 'rotate-45')} strokeWidth={2.5} />
      </button>
    </div>
  );

  return (
    <>
      <nav
        onPointerDown={() => setCompact(false)}
        className={cn(
          'tf-bottom-nav tf-enter-bottom lg:hidden fixed z-40 rounded-full border border-white/60 bg-card/90 backdrop-blur-2xl supports-[backdrop-filter]:bg-card/75 dark:border-white/10',
          compact ? 'tf-bottom-nav-compact' : 'inset-x-3'
        )}
        style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.5rem)' }}
      >
        <div className={cn('flex items-stretch justify-around px-1.5 py-1 transition-[height] duration-300', compact ? 'h-11' : 'h-14')}>
          {navItems.map((item, i) => {
            const active = isActive(item.href);
            return (
              <Fragment key={item.href}>
                {showPlus && i === plusAt && plusButton}
                <Link
                  href={item.href}
                  className={cn(pill, active ? 'tf-tab-active bg-primary/10 text-blue-600 dark:text-blue-400' : 'text-muted-foreground')}
                >
                  <item.icon className="w-5 h-5" />
                  <span className={label}>{item.title}</span>
                </Link>
              </Fragment>
            );
          })}
          {showPlus && plusAt >= navItems.length && plusButton}
          {hasChat ? (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(CHAT_TOGGLE_EVENT))}
              className={cn(pill, 'text-muted-foreground')}
              aria-label={chatUnread > 0 ? `Chat, ${chatUnread} sin leer` : 'Chat'}
            >
              <span className="relative">
                <MessageCircle className="w-5 h-5" />
                {chatUnread > 0 && (
                  <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white ring-2 ring-card">
                    {chatUnread > 99 ? '99+' : chatUnread}
                  </span>
                )}
              </span>
              <span className={label}>Chat</span>
            </button>
          ) : (
            <button type="button" onClick={() => setMobileOpen(true)} className={cn(pill, 'text-muted-foreground')}>
              <span className="relative">
                <Menu className="w-5 h-5" />
                {pending > 0 && <span className="absolute -right-1.5 -top-1 h-2.5 w-2.5 rounded-full bg-[#25D366] ring-2 ring-card" />}
              </span>
              <span className={label}>Más</span>
            </button>
          )}
        </div>
      </nav>
      {showPlus && <QuickCreateSheet open={quickOpen} onOpenChange={setQuickOpen} />}
    </>
  );
}
