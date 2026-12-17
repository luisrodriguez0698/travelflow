// Opciones de Sentry compartidas por navegador, servidor y edge.
//
// Privacidad: Sentry recibe el error (mensaje, archivo y linea) y la ruta,
// nunca datos de las agencias ni de sus clientes. Sin cookies, sin cuerpos de
// peticiones, sin variables locales (podrian traer nombres, telefonos o montos),
// sin parametros de la URL (links del portal) y sin datos de usuario automaticos:
// solo el id de usuario y de agencia que pone la app (para filtrar por agencia).

const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;

/** Sentry solo se activa en produccion y con DSN configurado. */
export const sentryEnabled = Boolean(DSN) && process.env.NODE_ENV === 'production';

/** Ruta propia por la que el navegador manda los errores (los bloqueadores de anuncios no la tapan). */
export const SENTRY_TUNNEL_PATH = '/monitoring';

export const sentryBaseOptions = {
  dsn: DSN,
  enabled: sentryEnabled,
  environment: process.env.NEXT_PUBLIC_SENTRY_ENV || 'production',
  release: process.env.NEXT_PUBLIC_APP_VERSION,
  // Solo errores: sin medicion de rendimiento (menos peso y dentro del plan gratis)
  tracesSampleRate: 0,
  sendDefaultPii: false,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: { request: { allow: ['user-agent', 'referer', 'accept-language', 'content-type'] }, response: false },
    httpBodies: [],
    urlQueryParams: false,
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: false,
    genAI: { inputs: false, outputs: false },
  },
};

// Ruido que no es un fallo de NIIX: extensiones del navegador, red caida,
// pestañas viejas despues de publicar (el aviso "nueva version" lo resuelve).
export const SENTRY_IGNORE_ERRORS: (string | RegExp)[] = [
  'ResizeObserver loop limit exceeded',
  'ResizeObserver loop completed with undelivered notifications',
  'Non-Error promise rejection captured',
  /Loading chunk [\d]+ failed/,
  /ChunkLoadError/,
  /Failed to fetch dynamically imported module/,
  /NetworkError when attempting to fetch resource/,
  /^Failed to fetch$/,
  /^Load failed$/,
  /AbortError/,
  'NEXT_REDIRECT',
  'NEXT_NOT_FOUND',
];

/** Correos y telefonos dentro de un mensaje de error se tapan antes de salir. */
export function scrubText(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[correo]')
    // Solo 10+ digitos (telefono): fechas, horas y montos se quedan
    .replace(/\+?\d[\d\s().-]{8,}\d/g, (m) => (m.replace(/\D/g, '').length >= 10 ? '[número]' : m));
}

interface ScrubbableEvent {
  message?: string;
  exception?: { values?: Array<{ value?: string }> };
  request?: { cookies?: unknown; data?: unknown; query_string?: unknown };
  breadcrumbs?: Array<{ message?: string }>;
}

/** Ultimo filtro antes de mandar: sin correos/telefonos en los textos ni datos de la peticion. */
export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  if (event.message) event.message = scrubText(event.message);
  for (const v of event.exception?.values ?? []) if (v.value) v.value = scrubText(v.value);
  for (const b of event.breadcrumbs ?? []) if (b.message) b.message = scrubText(b.message);
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.query_string;
  }
  return event;
}
