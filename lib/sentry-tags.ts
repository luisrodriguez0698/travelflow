import * as Sentry from '@sentry/nextjs';

/**
 * Marca la peticion con la agencia y el usuario (solo ids): si algo falla, en
 * Sentry se filtra por agencia ("agencia:<id>") y se ve a cuantos usuarios afecta.
 * Nunca falla ni detiene la peticion.
 */
export function tagSentryRequest(tenantId?: string | null, userId?: string | null): void {
  try {
    const scope = Sentry.getIsolationScope();
    if (tenantId) scope.setTag('agencia', tenantId);
    if (userId) scope.setUser({ id: userId });
  } catch {
    // Sentry apagado o fuera de una peticion
  }
}
