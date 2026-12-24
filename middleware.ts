import { NextRequest, NextResponse, NextFetchEvent } from 'next/server';
import { withAuth } from 'next-auth/middleware';
import { getToken } from 'next-auth/jwt';
import { moduleForPath, can } from '@/lib/permissions';

// ─── Dominio principal del SaaS ─────────────────────────────────────────────
// Configura NEXT_PUBLIC_APP_HOSTNAME en Railway con el hostname real,
// sin protocolo ni barra final (e.g. "travelflow.up.railway.app")
const APP_HOSTNAME = process.env.NEXT_PUBLIC_APP_HOSTNAME ?? 'localhost';

/**
 * Retorna true si el hostname pertenece al dominio principal del SaaS.
 * Cubre: dominio exacto, www., subdominio *.travelflow…, y localhost/127.0.0.1.
 */
function isAppDomain(hostname: string): boolean {
  return (
    hostname === APP_HOSTNAME ||
    hostname === `www.${APP_HOSTNAME}` ||
    hostname.endsWith(`.${APP_HOSTNAME}`) ||
    hostname.startsWith('localhost') ||
    hostname.startsWith('127.0.0.1')
  );
}

/** Rutas SaaS que no requieren autenticación (públicas). */
const PUBLIC_PATHS = [
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/auth/accept-invite', // el invitado aun no tiene cuenta
  '/api/auth',
  '/api/signup',
  '/manifest.json', // el navegador lo pide sin cookies; si redirige al login la app no es instalable
  '/api/health', // indicador de conexion (tambien en login)
  '/~offline', // pantalla sin conexion que guarda el service worker
  '/v/', // portal del cliente (link unico por venta, protegido con token + PIN)
  '/api/portal/',
  '/evento/', // invitacion a eventos especiales (link personal o telefono del invitado)
  '/api/evento/',
  '/api/public/', // formulario de la pagina web de la agencia (prospectos)
  '/c/', // cotizacion para el cliente (link unico por cotizacion)
  '/api/quote/',
  '/verificar-correo', // link del correo de confirmacion
  '/api/ical/', // calendario personal (link secreto de cada persona)
  '/api/billing/webhook', // Stripe avisa de pagos (lo protege su firma)
  '/api/meta/webhook', // WhatsApp, Messenger e Instagram (lo protege la firma de Meta)
  '/api/cron/', // cron externo opcional (lo protege la clave x-cron-secret)
  '/monitoring', // errores del navegador hacia Sentry (solo reenvia a nuestro proyecto)
  '/terminos', // textos legales de NIIX
  '/privacidad',
  '/demo', // entra a la agencia de demostracion (solo lectura)
];

/** APIs que siguen respondiendo en el dominio viejo de Railway (el resto da 403). */
const RAILWAY_DOMAIN_API_ALLOWED = ['/api/billing/webhook', '/api/meta/webhook', '/api/health'];

/** Lo unico que se puede abrir con la cuenta de la agencia bloqueada (pausada, sin pago). */
const BLOCKED_ALLOWED = ['/cuenta', '/api/billing/', '/admin', '/api/admin/', '/session-refresh', '/api/version', '/profile', '/api/profile', '/api/account/export'];

/**
 * Archivo estatico (imagen, css, js...) que no pide sesion. Nunca una ruta de
 * la API: /api/lo-que-sea.png se saltaria el inicio de sesion. La excepcion es
 * /api/files (logos y fotos de las paginas web); esa ruta revisa por su cuenta
 * los archivos privados.
 */
function isStaticAsset(pathname: string, pattern: RegExp): boolean {
  if (pathname.startsWith('/api/') && !pathname.startsWith('/api/files/')) return false;
  return pattern.test(pathname);
}

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname.startsWith(p));
}

// Middleware de autenticación reutilizado para las rutas del SaaS
const authMiddleware = withAuth({
  pages: { signIn: '/login' },
});

// ─── Middleware principal ─────────────────────────────────────────────────────
export async function middleware(req: NextRequest, event: NextFetchEvent) {
  const hostname = (req.headers.get('host') ?? '').split(':')[0]; // strip port
  const { pathname } = req.nextUrl;

  // ── Dominio viejo de Railway (*.up.railway.app): no pasa por Cloudflare, asi que
  // no debe servir la app. Las paginas redirigen a niix.mx (los links ya enviados
  // llegan al nuevo) y las APIs se rechazan, para que nadie se salte la proteccion
  // de Cloudflare entrando directo. Solo quedan los webhooks (los protege su firma,
  // por si alguno sigue apuntando aqui) y el indicador de salud.
  if (
    hostname.endsWith('.up.railway.app') &&
    hostname !== APP_HOSTNAME &&
    APP_HOSTNAME !== 'localhost' &&
    !APP_HOSTNAME.endsWith('.up.railway.app')
  ) {
    if (pathname.startsWith('/_next/')) return NextResponse.next();
    if (pathname.startsWith('/api/')) {
      const allowed = RAILWAY_DOMAIN_API_ALLOWED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
      if (allowed) return NextResponse.next();
      return NextResponse.json({ error: `Usa https://${APP_HOSTNAME}` }, { status: 403 });
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const url = new URL(`${pathname}${req.nextUrl.search}`, `https://${APP_HOSTNAME}`);
      return NextResponse.redirect(url, 308);
    }
    return new NextResponse(null, { status: 403 });
  }

  // ── 0. Portal del cliente: funciona en el dominio del SaaS y en el de la agencia
  // (viajaentrenubes.com/v/...). Lo protege su token + PIN, no la sesion.
  // Igual las invitaciones a eventos y sus APIs publicas.
  if (
    pathname.startsWith('/v/') ||
    pathname.startsWith('/api/portal/') ||
    pathname.startsWith('/evento/') ||
    pathname.startsWith('/api/evento/') ||
    pathname.startsWith('/api/public/') ||
    pathname.startsWith('/c/') ||
    pathname.startsWith('/api/quote/')
  ) {
    return NextResponse.next();
  }

  // ── 1. Dominio personalizado → rewrite a la landing del tenant ──────────────
  // Para dominios de tenant: favicon.ico pasa al route handler (sirve el logo).
  // El resto de estáticos se dejan pasar sin rewrite.
  if (!isAppDomain(hostname)) {
    if (pathname.startsWith('/_next/') || isStaticAsset(pathname, /\.(?:png|jpg|jpeg|svg|webp|css|js|woff2?)$/)) {
      return NextResponse.next();
    }
    // favicon.ico y todas las rutas → rewrite a /landings/[hostname]/...
    const url = req.nextUrl.clone();
    url.pathname = `/landings/${hostname}${pathname === '/' ? '' : pathname}`;
    return NextResponse.rewrite(url);
  }

  // Para el dominio principal: saltar todos los activos estáticos
  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/favicon') ||
    isStaticAsset(pathname, /\.(?:ico|png|jpg|jpeg|svg|webp|css|js|woff2?)$/)
  ) {
    return NextResponse.next();
  }

  // ── 2. Subdominio interno (agenciapato.travelflow…) → rewrite a landing ─────
  // Un subdominio válido contiene exactamente un nivel antes del APP_HOSTNAME.
  const subdomain = hostname.replace(`.${APP_HOSTNAME}`, '');
  const isSubdomain =
    hostname !== APP_HOSTNAME &&
    hostname !== `www.${APP_HOSTNAME}` &&
    subdomain.length > 0 &&
    !subdomain.includes('.'); // evitar falsos positivos

  if (isSubdomain) {
    const url = req.nextUrl.clone();
    url.pathname = `/landings/${subdomain}${pathname === '/' ? '' : pathname}`;
    return NextResponse.rewrite(url);
  }

  // ── 3. Dominio principal del SaaS → aplicar auth de next-auth ───────────────
  // Las rutas /landings/* son públicas (ya se llegó aquí sólo si es el dominio principal)
  // La portada (/) es la pagina publica de NIIX: si hay sesion, la propia
  // pagina redirige al dashboard; sin sesion se muestra (antes mandaba al login)
  if (pathname === '/' || pathname.startsWith('/landings') || isPublicPath(pathname)) {
    return NextResponse.next();
  }

  // ── 4. Cuenta de la agencia bloqueada (pausada, prueba terminada, sin pago):
  // solo puede ver su plan y pagar. La pagina /cuenta vuelve a revisar con la base de datos.
  const sessionToken = await getToken({ req });
  const allowedWhileBlocked = BLOCKED_ALLOWED.some((p) => (p.endsWith('/') ? pathname.startsWith(p) : pathname === p || pathname.startsWith(`${p}/`)));
  if (sessionToken?.accountBlocked && !allowedWhileBlocked) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'La cuenta de tu agencia está pausada o tiene un pago pendiente. Revisa «Mi plan».' },
        { status: 402 }
      );
    }
    const url = req.nextUrl.clone();
    url.pathname = '/cuenta';
    url.search = '';
    return NextResponse.redirect(url);
  }

  // ── 4a. Soporte viendo una agencia: solo lectura (APIs y server actions).
  //        /api/cobrowse solo pasa la posicion del cursor (no guarda nada).
  if (
    sessionToken?.viewAs &&
    !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
    !pathname.startsWith('/api/auth/') &&
    !pathname.startsWith('/api/admin/') &&
    pathname !== '/api/cobrowse'
  ) {
    return NextResponse.json({ error: 'Estás viendo la cuenta de una agencia en modo solo lectura: no se puede guardar nada.' }, { status: 403 });
  }

  // ── 4b. Agencia de demostracion: se ve todo, pero no se guarda nada
  if (sessionToken?.demo === true && (pathname.startsWith('/api/') || req.headers.has('next-action')) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !pathname.startsWith('/api/help-events')) {
    return NextResponse.json(
      { error: 'Estás en la demostración: puedes ver todo, pero los cambios no se guardan. Registra tu agencia para empezar.' },
      { status: 403 }
    );
  }

  // ── 5. Permiso por pagina: sin el modulo del rol, redirige a una pagina permitida.
  // (Las APIs validan por su cuenta y responden 403; aqui solo paginas.)
  // Los permisos de la cookie pueden ser viejos (rol editado, modulo nuevo): antes
  // de negar se pasa por /session-refresh, que los relee de la base de datos y
  // decide con los actuales.
  if (!pathname.startsWith('/api/')) {
    const requiredModule = moduleForPath(pathname);
    if (requiredModule) {
      const permissions = sessionToken?.permissions as string[] | undefined;
      if (Array.isArray(permissions)) {
        // Formularios: /<seccion>/new exige crear; /<seccion>/<id>/edit exige editar
        const action = /\/new$/.test(pathname) ? 'create' : /\/edit$/.test(pathname) ? 'edit' : null;
        const denied = !permissions.includes(requiredModule) || (action !== null && !can(permissions, requiredModule, action));
        // No viene en su plan: pantalla "disponible en el plan X"
        const locked = (sessionToken?.plan as { locked?: Record<string, unknown> } | null | undefined)?.locked;
        if (denied && locked && requiredModule in locked) {
          const url = req.nextUrl.clone();
          url.pathname = '/mejorar';
          url.search = '';
          url.searchParams.set('modulo', requiredModule);
          return NextResponse.redirect(url);
        }
        if (denied) {
          const url = req.nextUrl.clone();
          url.pathname = '/session-refresh';
          url.search = '';
          url.searchParams.set('to', `${pathname}${req.nextUrl.search}`);
          return NextResponse.redirect(url);
        }
      }
    }
  }

  return authMiddleware(req as Parameters<typeof authMiddleware>[0], event);
}

export const config = {
  // Ejecutar en todas las rutas excepto activos estáticos compilados
  matcher: ['/((?!_next/static|_next/image).*)'],
};
