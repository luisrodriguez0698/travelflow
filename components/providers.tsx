'use client';

import { usePathname } from 'next/navigation';
import { SessionProvider } from 'next-auth/react';
import { ThemeProvider } from './theme-provider';
import { Toaster as SonnerToaster } from './ui/sonner';
import { PointerEventsGuard } from './pointer-events-guard';
import { ConnectionStatus } from './connection-status';

export function Providers({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  // Portal del cliente (/v/...): es publico y puede abrirse en el dominio de la
  // agencia, donde no existen /api/auth ni /api/health. Sin sesion ni indicador
  // de conexion (evita errores en consola y un falso "servidor caido").
  // Igual las invitaciones a eventos (/evento/...).
  if (pathname?.startsWith('/v/') || pathname?.startsWith('/evento/')) {
    return (
      <ThemeProvider attribute="class" forcedTheme="light" disableTransitionOnChange>
        {children}
        <SonnerToaster />
      </ThemeProvider>
    );
  }

  return (
    <SessionProvider>
      <ThemeProvider
        attribute="class"
        defaultTheme="light"
        enableSystem
        disableTransitionOnChange
      >
        {children}
        {/* Avisos de toda la app (toast de '@/lib/toast'): salen debajo de la barra de arriba */}
        <SonnerToaster belowHeader />
        <PointerEventsGuard />
        {/* Sin internet / servidor caido / conexion restablecida */}
        <ConnectionStatus />
      </ThemeProvider>
    </SessionProvider>
  );
}
