'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeft, Building2, LayoutDashboard, Package, ScrollText, Settings, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/admin', label: 'Resumen', icon: LayoutDashboard, exact: true },
  { href: '/admin/agencias', label: 'Agencias', icon: Building2 },
  { href: '/admin/planes', label: 'Planes', icon: Package },
  { href: '/admin/ajustes', label: 'Ajustes', icon: Settings },
  { href: '/admin/bitacora', label: 'Bitácora', icon: ScrollText },
];

export function AdminNav({ email }: { email: string }) {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900 text-slate-100">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-3 sm:px-6">
        <Link href="/admin" className="flex shrink-0 items-center gap-2 py-3 font-semibold">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-blue-600">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <span className="hidden sm:inline">TravelFlow · Plataforma</span>
        </Link>
        <nav className="flex min-w-0 flex-1 gap-1 overflow-x-auto py-2">
          {LINKS.map(({ href, label, icon: Icon, exact }) => {
            const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  'flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors',
                  active ? 'bg-white/15 font-medium text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="hidden shrink-0 text-right text-xs text-slate-400 lg:block">{email}</div>
        <Link href="/dashboard" className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-xs text-slate-300 hover:bg-white/10 hover:text-white" title="Volver a mi agencia">
          <ArrowLeft className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Mi agencia</span>
        </Link>
      </div>
    </header>
  );
}
