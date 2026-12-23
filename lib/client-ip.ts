/**
 * IP real del cliente (para limitar intentos, seguridad y sesiones).
 *
 * Camino normal: navegador → Cloudflare → Railway → app.
 * El edge de Railway reescribe X-Forwarded-For: la primera entrada es quien se
 * conecto a Railway. Detras de Cloudflare esa es una IP de Cloudflare, y la del
 * visitante viene en CF-Connecting-IP. Esa cabecera solo se cree si la conexion
 * de verdad viene de Cloudflare (sus rangos publicados): si alguien entra directo
 * a Railway y la inventa, se ignora.
 */
type HeaderBag = Headers | Record<string, string | string[] | undefined> | undefined;

function read(headers: HeaderBag, name: string): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(name) ?? undefined;
  const v = (headers as Record<string, string | string[] | undefined>)[name];
  return Array.isArray(v) ? v[0] : v;
}

// https://www.cloudflare.com/ips/ (cambian muy rara vez)
const CF_V4 = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
];
const CF_V6 = ['2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32'];

function v4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

function v6ToBigInt(ip: string): bigint | null {
  const clean = ip.split('%')[0].toLowerCase();
  if (!/^[0-9a-f:]+$/.test(clean) || (clean.match(/::/g) ?? []).length > 1) return null;
  const [head, tail] = clean.includes('::') ? clean.split('::') : [clean, null];
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const missing = 8 - h.length - t.length;
  if (tail === null ? h.length !== 8 : missing < 0) return null;
  const groups = [...h, ...Array(tail === null ? 0 : missing).fill('0'), ...t];
  let n = BigInt(0);
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    n = (n << BigInt(16)) + BigInt(parseInt(g, 16));
  }
  return n;
}

function inV4(ip: string, cidr: string): boolean {
  const [base, bits] = cidr.split('/');
  const a = v4ToInt(ip);
  const b = v4ToInt(base);
  if (a === null || b === null) return false;
  const shift = 32 - Number(bits);
  return Math.floor(a / 2 ** shift) === Math.floor(b / 2 ** shift);
}

function inV6(ip: string, cidr: string): boolean {
  const [base, bits] = cidr.split('/');
  const a = v6ToBigInt(ip);
  const b = v6ToBigInt(base);
  if (a === null || b === null) return false;
  const shift = BigInt(128 - Number(bits));
  return a >> shift === b >> shift;
}

/** ¿La conexion viene de un servidor de Cloudflare? */
export function isCloudflareIp(ip: string): boolean {
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (v4.includes('.')) return CF_V4.some((c) => inV4(v4, c));
  if (ip.includes(':')) return CF_V6.some((c) => inV6(ip, c));
  return false;
}

export function clientIp(headers: HeaderBag): string {
  const forwarded = read(headers, 'x-forwarded-for')?.split(',')[0]?.trim();
  const peer = forwarded || read(headers, 'x-real-ip')?.trim() || '';
  const cf = read(headers, 'cf-connecting-ip')?.trim();
  const ip = cf && peer && isCloudflareIp(peer) ? cf : peer || 'local';
  return ip.slice(0, 64);
}
