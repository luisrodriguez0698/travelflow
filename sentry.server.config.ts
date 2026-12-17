// Sentry en el servidor (Node): errores de las APIs, paginas y tareas programadas.
import * as Sentry from '@sentry/nextjs';
import { SENTRY_IGNORE_ERRORS, SENTRY_TUNNEL_PATH, scrubEvent, sentryBaseOptions } from './lib/sentry-options';

Sentry.init({
  ...sentryBaseOptions,
  ignoreErrors: SENTRY_IGNORE_ERRORS,
  integrations: [
    // Recibe los errores del navegador en /monitoring y los reenvia a Sentry
    Sentry.serveTunnelIntegration({ path: SENTRY_TUNNEL_PATH }),
    // Las rutas de la API atrapan sus errores y los escriben con console.error
    // (responden 500 sin romper): asi tambien llegan a Sentry
    Sentry.captureConsoleIntegration({ levels: ['error'] }),
  ],
  beforeSend: (event) => scrubEvent(event),
});
