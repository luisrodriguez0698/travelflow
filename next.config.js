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
    ],
  },
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  output: process.env.NEXT_OUTPUT_MODE,
  experimental: {
    outputFileTracingRoot: path.join(__dirname, '../'),
    // instrumentation.ts: programador de recordatorios (gastos fijos)
    instrumentationHook: true,
  },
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

module.exports = withPWA(nextConfig);
