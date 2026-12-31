'use client';

import { useSession } from 'next-auth/react';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { Moon, Sun, UserCircle, LogOut, Building2, CalendarDays, Menu, CreditCard, ShieldCheck } from 'lucide-react';
import { useTheme } from 'next-themes';
import { NotificationPanel } from './notification-panel';
import { TripStatusPanel } from './trip-status-panel';
import Link from 'next/link';
import { HelpMenu } from './help-tour';
import { useSidebar } from './sidebar-context';
import { badgeTotal, useNavBadges } from '@/hooks/use-nav-badges';
import { useCan } from '@/hooks/use-can';
import { UserAvatar } from './user-avatar';
import { switchTheme } from '@/lib/theme-switch';
import { OnlineStack } from './online-stack';
import { CommandTrigger } from './command-palette';
import { AccountSheet } from './account-sheet';
import { APP_VERSION_LABEL } from '@/lib/app-version';
import { useState } from 'react';
import { SignOutDialog } from '@/components/sign-out-dialog';
import { usePlan } from '@/hooks/use-plan';
import { PlanBadge } from './billing/plan-badge';

export function Navbar() {
  const { data: session } = useSession() || {};
  const { theme, setTheme } = useTheme();
  const { setMobileOpen } = useSidebar();
  const pending = badgeTotal(useNavBadges());
  const can = useCan();
  const userName = session?.user?.name || session?.user?.email || '';
  const isDark = theme === 'dark';
  // Celular/tablet: el avatar abre el panel de la derecha (no el menu apretado)
  const [accountOpen, setAccountOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const { plan } = usePlan();
  const gold = plan?.badgeStyle === 'gold';

  return (
    // Barra fija tipo app; en iPhone instalado respeta la zona de la hora/bateria
    <header
      className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      {/* Primera Clase: un hilo dorado en la orilla de abajo de la barra */}
      {gold && (
        <span aria-hidden className="pointer-events-none absolute inset-x-0 -bottom-px h-[2px] bg-gradient-to-r from-amber-200/0 via-amber-400 to-amber-200/0" />
      )}
      <div className="flex items-center justify-between gap-2 h-14 lg:h-16 px-2 sm:px-4 lg:px-6">
        <div className="flex items-center gap-1 min-w-0">
          {/* Menu lateral (solo movil/tablet) */}
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden shrink-0"
            onClick={() => setMobileOpen(true)}
            aria-label={pending ? `Abrir menú, ${pending} pendientes` : 'Abrir menú'}
          >
            <span className="relative">
              <Menu className="h-5 w-5" />
              {pending > 0 && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[#25D366] ring-2 ring-background" />}
            </span>
          </Button>
          <h2 className="text-base sm:text-lg lg:text-xl font-semibold text-foreground truncate">
            {(session?.user as any)?.tenantName || 'NIIX'}
          </h2>
          {/* Primera Clase: su insignia dorada junto al nombre de la agencia */}
          {gold && plan && (
            <Link href="/cuenta" title={`Tu plan: ${plan.name}`} className="ml-2 hidden shrink-0 sm:inline-flex">
              <PlanBadge name={plan.name} badgeStyle="gold" size="sm" />
            </Link>
          )}
        </div>

        <div className="flex items-center gap-0.5 sm:gap-2 lg:gap-3 shrink-0">
          {/* Buscador global (Ctrl+K) */}
          <CommandTrigger />

          {/* Compañeros conectados ahora (presencia en tiempo real) */}
          <OnlineStack />

          {/* Agenda (reuniones, cumpleaños, feriados): en movil vive dentro del menu de perfil */}
          <Link href="/agenda" className="hidden sm:inline-flex">
            <Button data-tour="navbar-calendar" variant="ghost" size="icon" className="tf-top-btn tf-top-cal" aria-label="Agenda" title="Agenda">
              <CalendarDays className="h-5 w-5" />
            </Button>
          </Link>

          <span data-tour="navbar-trips"><TripStatusPanel /></span>

          <span data-tour="navbar-notifications"><NotificationPanel /></span>

          {/* Tema: en movil vive dentro del menu de perfil */}
          <Button
            data-tour="navbar-theme"
            variant="ghost"
            size="icon"
            className="tf-top-btn tf-top-theme hidden sm:inline-flex"
            onClick={(e) => switchTheme(setTheme, isDark ? 'light' : 'dark', e.currentTarget)}
            aria-label={isDark ? 'Modo claro' : 'Modo oscuro'}
          >
            <Sun className="tf-theme-icon h-5 w-5 rotate-0 scale-100 dark:-rotate-180 dark:scale-0" />
            <Moon className="tf-theme-icon absolute h-5 w-5 rotate-180 scale-0 dark:rotate-0 dark:scale-100" />
          </Button>

          <HelpMenu />

          {/* Perfil en celular: panel lateral derecho */}
          <Button variant="ghost" size="icon" className="tf-top-btn tf-top-avatar rounded-full lg:hidden" data-state={accountOpen ? 'open' : 'closed'} aria-label="Mi cuenta" onClick={() => setAccountOpen(true)}>
            <UserAvatar name={userName} src={(session?.user as any)?.avatar} className="w-8 h-8" />
          </Button>
          <AccountSheet open={accountOpen} onOpenChange={setAccountOpen} />

          {/* Perfil en computadora. modal={false}: no bloquea el scroll ni "empuja" la pagina al abrir */}
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button data-tour="navbar-user" variant="ghost" size="icon" className="tf-top-btn tf-top-avatar hidden rounded-full lg:inline-flex" aria-label="Mi cuenta">
                <UserAvatar name={userName} src={(session?.user as any)?.avatar} className="w-8 h-8" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" collisionPadding={12} className="w-64 max-w-[calc(100vw-24px)]">
              <DropdownMenuLabel className="flex items-center gap-3">
                <UserAvatar name={userName} src={(session?.user as any)?.avatar} className="w-10 h-10 text-sm" />
                <div className="flex flex-col space-y-1 min-w-0">
                  <p className="text-sm font-medium truncate">{userName}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {session?.user?.email}
                  </p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild className="cursor-pointer">
                <Link href="/profile">
                  <UserCircle className="mr-2 h-4 w-4" />
                  <span>Mi perfil</span>
                </Link>
              </DropdownMenuItem>
              {can('configuracion') && (
                <DropdownMenuItem asChild className="cursor-pointer">
                  <Link href="/cuenta">
                    <CreditCard className="mr-2 h-4 w-4" />
                    <span>Mi plan</span>
                  </Link>
                </DropdownMenuItem>
              )}
              {/* Solo el dueño de NIIX (PLATFORM_ADMINS) */}
              {(session?.user as any)?.platformAdmin && (
                <DropdownMenuItem asChild className="cursor-pointer">
                  <Link href="/admin">
                    <ShieldCheck className="mr-2 h-4 w-4 text-indigo-600" />
                    <span>Panel de plataforma</span>
                  </Link>
                </DropdownMenuItem>
              )}
              {/* En movil: lo que no cabe en la barra */}
              <DropdownMenuItem asChild className="cursor-pointer sm:hidden">
                <Link href="/agenda">
                  <CalendarDays className="mr-2 h-4 w-4" />
                  <span>Agenda</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer sm:hidden"
                onClick={(e) => switchTheme(setTheme, isDark ? 'light' : 'dark', e.currentTarget)}
              >
                {isDark ? <Sun className="mr-2 h-4 w-4" /> : <Moon className="mr-2 h-4 w-4" />}
                <span>{isDark ? 'Modo claro' : 'Modo oscuro'}</span>
              </DropdownMenuItem>
              <DropdownMenuItem disabled className="opacity-100">
                <Building2 className="mr-2 h-4 w-4" />
                <span className="truncate">{(session?.user as any)?.tenantName}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-red-600 dark:text-red-400 cursor-pointer"
                onSelect={() => setSignOutOpen(true)}
              >
                <LogOut className="mr-2 h-4 w-4" />
                <span>Cerrar sesión</span>
              </DropdownMenuItem>
              <p className="px-2 pb-1 pt-1.5 text-[10px] text-muted-foreground">NIIX {APP_VERSION_LABEL}</p>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <SignOutDialog open={signOutOpen} onOpenChange={setSignOutOpen} />
    </header>
  );
}
