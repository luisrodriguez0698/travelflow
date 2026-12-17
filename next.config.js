const path = require('path');
const { execSync } = require('child_process');

// Version de esta compilacion: el commit que se publico. La app la compara con
// /api/version para avisar "Hay una nueva version" a quien la tiene abierta.
// (Debe ser la misma en todo el build, por eso no se usa la hora.)
function appVersion() {
  const fromEnv = process.env.RAILWAY_GIT_COMMIT_SHA || process.env.SOURCE_VERSION || process.env.APP_VERSION;
  if (fromEnv) return fromEnv.slice(0, 12);
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().slice(0, 12);
  } catch {
    return 'dev';
  }
}
const APP_VERSION = process.env.NODE_ENV === 'development' ? 'dev' : appVersion();
// Lo que se muestra en el menu: fecha del build (hora de Mexico) + commit corto.
// Cambia con cada push: "v2026.12.11 · a1b2c3d"
const BUILD_DATE = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }).replace(/-/g, '.');
const APP_VERSION_LABEL = APP_VERSION === 'dev' ? 'desarrollo' : `v${BUILD_DATE} · ${APP_VERSION.slice(0, 7)}`;
const withPWA = require('@ducanh2912/next-pwa').default({
  dest: 'public',
  disable: process.env.NODE_ENV === 'development',
  register: true,
  cacheOnFrontEndNav: true,
  // Las reglas propias van ANTES que las de fabrica (que cachean todo GET /api/*)
  extendDefaultRuntimeCaching: true,
  workboxOptions: {
    skipWaiting: true,
    runtimeCaching: [
      {
        // Stream SSE de avisos: conexion abierta que nunca termina; el service
        // worker no debe interceptarla ni intentar guardarla en cache.
        urlPattern: ({ url }) => url.pathname.startsWith('/api/activity/stream'),
        handler: 'NetworkOnly',
        method: 'GET',
      },
      {
        // Version publicada: siempre la del servidor (si no, nunca avisaria de la nueva)
        urlPattern: ({ url }) => url.pathname === '/api/version',
        handler: 'NetworkOnly',
        method: 'GET',
      },
      {
        // Indicador de conexion: nunca desde cache (si no, sin internet diria "todo bien")
        urlPattern: ({ url }) => url.pathname === '/api/health',
        handler: 'NetworkOnly',
        method: 'GET',
      },
      {
        // Manifest de la app: siempre el del servidor (una copia vieja en cache
        // provocaba "Manifest: Line 1, column 1, Syntax error")
        urlPattern: ({ url }) => url.pathname === '/manifest.json',
        handler: 'NetworkOnly',
        method: 'GET',
      },
      {
        // Datos de la API: nunca en la cache del navegador. Son privados de la
        // agencia y en un equipo compartido quedarian al alcance del siguiente.
        // (Las pantallas guardan en memoria lo que necesitan para ir rapido.)
        urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/api/'),
        handler: 'NetworkOnly',
        method: 'GET',
      },
    ],
  },
});

// Encabezados de seguridad para todas las respuestas
const SECURITY_HEADERS = [
  // Nadie puede mostrar NIIX dentro de un iframe en otra pagina (clickjacking:
  // engañar al usuario para que haga clics sin saberlo)
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self' https://checkout.stripe.com" },
  // El navegador no "adivina" el tipo de archivo (un archivo disfrazado no se ejecuta)
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // A otros sitios solo se les dice el dominio, nunca la ruta (que puede llevar ids)
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Camara (escaner de pases) y microfono (notas de voz) solo para NIIX
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), browsing-topics=()' },
  // Siempre HTTPS (solo en produccion; sin includeSubDomains para no afectar
  // otros subdominios de los dominios propios de las agencias)
  ...(process.env.NODE_ENV === 'production' ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }] : []),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
  distDir: process.env.NEXT_DIST_DIR || '.next',
  output: process.env.NEXT_OUTPUT_MODE,
  // (Next 15: ya no es experimental; instrumentation.ts, el programador de
  // recordatorios, se carga solo sin necesidad de activarlo)
  outputFileTracingRoot: path.join(__dirname, '../'),
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: { unoptimized: true },
  env: {
    NEXT_PUBLIC_APP_VERSION: APP_VERSION,
    NEXT_PUBLIC_APP_VERSION_LABEL: APP_VERSION_LABEL,
  },
};

// Sentry: reporte de errores. Sin NEXT_PUBLIC_SENTRY_DSN queda apagado.
// Con SENTRY_AUTH_TOKEN (+ SENTRY_ORG y SENTRY_PROJECT) sube los mapas del codigo
// para ver el archivo y la linea exacta; despues los borra (no quedan publicos).
const { withSentryConfig } = require('@sentry/nextjs/config');
const hasSentryUpload = Boolean(process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT);

module.exports = withSentryConfig(withPWA(nextConfig), {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
  telemetry: false,
  widenClientFileUpload: true,
  sourcemaps: hasSentryUpload ? { delete: true } : { disable: true },
  // Solo errores: fuera rendimiento, grabacion de pantalla y mensajes de depuracion (menos peso)
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
    excludeTracing: true,
    excludeReplayCanvas: true,
    excludeReplayShadowDom: true,
    excludeReplayIframe: true,
    excludeReplayWorker: true,
  },
});
