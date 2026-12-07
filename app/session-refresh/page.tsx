'use client';

import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { can, firstAllowedPath, moduleForPath } from '@/lib/permissions';

// El middleware decide con los permisos guardados en la cookie de sesion, que
// pueden ser de antes de un cambio de rol o de un modulo nuevo. Antes de negar
// una pagina manda aqui: /api/auth/session vuelve a leer los permisos de la base
// de datos y reescribe la cookie; luego se entra a la pagina o, si de verdad no
// hay acceso, a la primera permitida.

const GUARD_KEY = 'tf-session-refresh';

/** Solo rutas internas (evita redirecciones a otros sitios). */
function safePath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/dashboard';
  return raw;
}

/** A donde entrar con los permisos actuales. */
function destination(permissions: string[], path: string): string {
  const pathname = path.split(/[?#]/)[0];
  const module = moduleForPath(pathname);
  if (!module) return path;
  if (!can(permissions, module)) return firstAllowedPath(permissions);
  // Formularios: /<seccion>/new exige crear; /<seccion>/<id>/edit exige editar
  const action = /\/new$/.test(pathname) ? 'create' : /\/edit$/.test(pathname) ? 'edit' : null;
  if (action && !can(permissions, module, action)) return pathname.replace(/\/(?:new|[^/]+\/edit)$/, '') || '/dashboard';
  return path;
}

export default function SessionRefreshPage() {
  useEffect(() => {
    const to = safePath(new URLSearchParams(window.location.search).get('to'));

    // Si la cookie no se pudo actualizar, el middleware volveria a mandar aqui: se corta el ciclo
    try {
      const prev = JSON.parse(window.sessionStorage.getItem(GUARD_KEY) ?? 'null') as { to: string; at: number } | null;
      if (prev && prev.to === to && Date.now() - prev.at < 15_000) {
        window.sessionStorage.removeItem(GUARD_KEY);
        window.location.replace('/profile');
        return;
      }
      window.sessionStorage.setItem(GUARD_KEY, JSON.stringify({ to, at: Date.now() }));
    } catch {
      /* sin sessionStorage: se sigue */
    }

    fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((session: { user?: { permissions?: unknown; disabled?: boolean } } | null) => {
        const user = session?.user;
        if (!user) return window.location.replace(`/login?callbackUrl=${encodeURIComponent(to)}`);
        if (user.disabled) return window.location.replace('/login?disabled=1');
        const permissions = Array.isArray(user.permissions) ? (user.permissions as string[]) : [];
        window.location.replace(destination(permissions, to));
      })
      .catch(() => window.location.replace('/dashboard'));
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/50">
      <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Cargando" />
    </div>
  );
}
