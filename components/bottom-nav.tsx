'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { LayoutDashboard, ShoppingCart, Users, FileText, Menu, MessageCircle } from 'lucide-react';
import { CHAT_TOGGLE_EVENT, CHAT_UNREAD_EVENT } from './chat/chat-widget';
import { cn } from '@/lib/utils';
import { useSidebar } from './sidebar-context';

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

  const permissions = (session?.user as any)?.permissions as string[] | undefined;
  const userRole = (session?.user as any)?.role;

  const items = primaryItems.filter((item) => {
    if (!permissions && userRole === 'ADMIN') return true;
    if (!permissions) return true;
    return permissions.includes(item.module);
  });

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

  const pill = 'tf-tab flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-medium';

  return (
    <nav
      className="lg:hidden fixed inset-x-3 z-40 rounded-full border border-border/60 bg-card/85 shadow-lg shadow-black/10 backdrop-blur-xl supports-[backdrop-filter]:bg-card/70"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.5rem)' }}
    >
      <div className="flex h-14 items-stretch justify-around px-1.5 py-1">
        {items.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(pill, active ? 'tf-tab-active bg-primary/10 text-blue-600 dark:text-blue-400' : 'text-muted-foreground')}
            >
              <item.icon className="w-5 h-5" />
              <span>{item.title}</span>
            </Link>
          );
        })}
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
            <span>Chat</span>
          </button>
        ) : (
          <button type="button" onClick={() => setMobileOpen(true)} className={cn(pill, 'text-muted-foreground')}>
            <Menu className="w-5 h-5" />
            <span>Más</span>
          </button>
        )}
      </div>
    </nav>
  );
}
