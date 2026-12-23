'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Activity, ArrowLeft, LogOut, UserCog, Building2, LayoutDashboard, Link2, Menu, MessagesSquare, Receipt, Package, ScrollText, Settings, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { SignOutDialog } from '@/components/sign-out-dialog';
import { useStaffEvent } from './use-staff-events';

// Marco del panel de la plataforma: menu lateral (cajon en celular) y datos "en vivo".

const LINKS = [
  { href: '/admin', label: 'Resumen', icon: LayoutDashboard, exact: true },
  { href: '/admin/agencias', label: 'Agencias', icon: Building2 },
  { href: '/admin/chats', label: 'Chats', icon: MessagesSquare },
  { href: '/admin/planes', label: 'Planes', icon: Package },
  { href: '/admin/ia', label: 'Consumo de IA', icon: Sparkles },
  { href: '/admin/enlaces', label: 'Enlaces', icon: Link2 },
  { href: '/admin/facturas', label: 'Facturas', icon: Receipt },
  { href: '/admin/ajustes', label: 'Ajustes', icon: Settings },
  { href: '/admin/monitoreo', label: 'Monitoreo', icon: Activity },
  { href: '/admin/seguridad', label: 'Seguridad', icon: ShieldAlert },
  { href: '/admin/bitacora', label: 'Bitácora', icon: ScrollText },
  { href: '/admin/cuenta', label: 'Mi cuenta', icon: UserCog },
];

const REFRESH_MS = 30_000;

/** Recarga los datos del servidor cada 30 s (solo con la pestaña visible). */
function useLiveRefresh() {
  const router = useRouter();
  const [updatedAt, setUpdatedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      router.refresh();
      setUpdatedAt(Date.now());
    };
    const t = setInterval(refresh, REFRESH_MS);
    const tick = setInterval(() => setNow(Date.now()), 5_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(t);
      clearInterval(tick);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router]);

  const secs = Math.max(0, Math.round((now - updatedAt) / 1000));
  return secs < 10 ? 'ahora' : `hace ${secs} s`;
}

function LiveBadge({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
      </span>
      En vivo · {label}
    </span>
  );
}

function Brand() {
  return (
    <Link href="/admin" className="flex items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-blue-500 to-cyan-400 shadow-lg shadow-indigo-500/30">
        <ShieldCheck className="h-5 w-5 text-white" />
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-bold text-white">NIIX</span>
        <span className="block text-[11px] font-medium uppercase tracking-wider text-indigo-300">Plataforma</span>
      </span>
    </Link>
  );
}

/** Dudas sin leer del chat de soporte (cada 30 s, solo con la pestaña visible). */
const loadSupportUnread = (set: (n: number) => void) =>
  fetch('/api/admin/chats?count=1', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => d && set(d.unread ?? 0))
    .catch(() => undefined);

function useSupportUnread() {
  const [unread, setUnread] = useState(0);
  // En vivo: llega un mensaje o alguien lo lee
  useStaffEvent('support-message', () => void loadSupportUnread(setUnread));
  useStaffEvent('support-read', () => void loadSupportUnread(setUnread));
  useEffect(() => {
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      fetch('/api/admin/chats?count=1', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setUnread(d.unread ?? 0))
        .catch(() => undefined);
    };
    load();
    const t = setInterval(load, 30_000);
    document.addEventListener('visibilitychange', load);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);
  return unread;
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const unread = useSupportUnread();
  return (
    <nav className="space-y-1">
      {LINKS.map(({ href, label, icon: Icon, exact }) => {
        const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            className={cn('relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors', active ? 'text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white')}
          >
            {active && (
              <motion.span
                layoutId="admin-nav-active"
                className="absolute inset-0 rounded-xl bg-gradient-to-r from-indigo-500/25 to-blue-500/10 ring-1 ring-inset ring-indigo-400/30"
                transition={{ type: 'spring', stiffness: 400, damping: 32 }}
              />
            )}
            <Icon className={cn('relative h-[18px] w-[18px]', active && 'text-indigo-300')} />
            <span className="relative">{label}</span>
            {href === '/admin/chats' && unread > 0 && (
              <span className="relative ml-auto rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function SidebarFooter({ email, live, platformOnly }: { email: string; live: string; platformOnly: boolean }) {
  const [signOutOpen, setSignOutOpen] = useState(false);
  return (
    <div className="space-y-3 border-t border-white/10 pt-4">
      <LiveBadge label={live} />
      <p className="truncate text-xs text-slate-500" title={email}>
        {email}
      </p>
      {platformOnly ? (
        <button type="button" onClick={() => setSignOutOpen(true)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-400 hover:bg-white/5 hover:text-white">
          <LogOut className="h-3.5 w-3.5" /> Cerrar sesión
        </button>
      ) : (
        <Link href="/dashboard" className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-400 hover:bg-white/5 hover:text-white">
          <ArrowLeft className="h-3.5 w-3.5" /> Volver a mi agencia
        </Link>
      )}
      <SignOutDialog open={signOutOpen} onOpenChange={setSignOutOpen} />
    </div>
  );
}

export function AdminShell({ email, platformOnly = false, children }: { email: string; platformOnly?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const live = useLiveRefresh();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Menu lateral (escritorio) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col justify-between bg-gradient-to-b from-slate-950 via-slate-900 to-indigo-950 p-5 lg:flex">
        <div className="space-y-8">
          <Brand />
          <NavLinks />
        </div>
        <SidebarFooter email={email} live={live} platformOnly={platformOnly} />
      </aside>

      {/* Barra superior (celular) */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-slate-950 px-4 py-3 lg:hidden">
        <Brand />
        <div className="flex items-center gap-2">
          <LiveBadge label={live} />
          <button type="button" onClick={() => setOpen(true)} className="rounded-lg p-2 text-slate-300 hover:bg-white/10" aria-label="Abrir menú">
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </header>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="flex w-72 flex-col justify-between border-none bg-gradient-to-b from-slate-950 via-slate-900 to-indigo-950 p-5 text-white">
          <SheetTitle className="sr-only">Menú de la plataforma</SheetTitle>
          <div className="space-y-8">
            <Brand />
            <NavLinks onNavigate={() => setOpen(false)} />
          </div>
          <SidebarFooter email={email} live={live} platformOnly={platformOnly} />
        </SheetContent>
      </Sheet>

      <main className="px-3 py-5 sm:px-6 sm:py-8 lg:ml-64 lg:px-10">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
