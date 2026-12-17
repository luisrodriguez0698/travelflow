// Sentry en el navegador: pantallas en blanco, botones que fallan, errores de JS.
// Next carga este archivo solo antes que la app.
import * as Sentry from '@sentry/nextjs';
import { SENTRY_IGNORE_ERRORS, SENTRY_TUNNEL_PATH, scrubEvent, sentryBaseOptions } from './lib/sentry-options';

Sentry.init({
  ...sentryBaseOptions,
  ignoreErrors: SENTRY_IGNORE_ERRORS,
  // Por nuestro propio dominio: los bloqueadores de anuncios no lo tapan
  tunnel: { path: SENTRY_TUNNEL_PATH },
  // Sin grabacion de pantalla (replay): pesa y veria datos de clientes
  beforeSend: (event) => scrubEvent(event),
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
