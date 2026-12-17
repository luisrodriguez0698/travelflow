// Sentry en el runtime edge (middleware).
import * as Sentry from '@sentry/nextjs';
import { SENTRY_IGNORE_ERRORS, scrubEvent, sentryBaseOptions } from './lib/sentry-options';

Sentry.init({
  ...sentryBaseOptions,
  ignoreErrors: SENTRY_IGNORE_ERRORS,
  beforeSend: (event) => scrubEvent(event),
});
