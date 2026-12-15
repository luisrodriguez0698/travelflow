/**
 * IP del cliente detras del proxy de Railway (para limitar intentos).
 * El edge de Railway reescribe X-Forwarded-For; la primera entrada es el cliente.
 */
type HeaderBag = Headers | Record<string, string | string[] | undefined> | undefined;

function read(headers: HeaderBag, name: string): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(name) ?? undefined;
  const v = (headers as Record<string, string | string[] | undefined>)[name];
  return Array.isArray(v) ? v[0] : v;
}

export function clientIp(headers: HeaderBag): string {
  const forwarded = read(headers, 'x-forwarded-for')?.split(',')[0]?.trim();
  const ip = forwarded || read(headers, 'x-real-ip')?.trim() || 'local';
  return ip.slice(0, 64);
}
