import { timingSafeEqual } from 'crypto';

/**
 * Cron externo: la clave solo se acepta en el encabezado x-cron-secret. En la
 * direccion (?secret=) quedaria guardada en los registros del servidor y de
 * los proxys. La comparacion no revela por tiempos cuantos caracteres acerto.
 */
export function cronAuthorized(headers: Headers): boolean {
  const expected = process.env.CRON_SECRET;
  const given = headers.get('x-cron-secret');
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
